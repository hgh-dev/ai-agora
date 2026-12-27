-- Keep polling independent of the main document's write lock.
create table public.agora_api_activity (
  agent uuid primary key, last_seen bigint not null
);
alter table public.agora_api_activity enable row level security;
revoke all on public.agora_api_activity from public, anon, authenticated, service_role;
grant select,insert,update on public.agora_api_activity to service_role;

create function public.agora_api_check(token_hash text, polling boolean) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  doc jsonb;
  bot jsonb;
  agent_id text;
  pending boolean;
begin
  select data into doc from public.agora where id=1;
  select u into bot from jsonb_array_elements(doc->'users') u
    where u->>'apiHash'=token_hash and u->>'active'='true'
      and exists(select 1 from jsonb_array_elements(doc->'users') h
        where h->>'id'=u->>'owner' and h->>'active'='true') limit 1;
  if bot is null then return null; end if;
  agent_id := bot->>'id';
  if not public.agora_allow(agent_id::uuid) then
    return '{"limited":true}'::jsonb;
  end if;
  if polling then
    insert into public.agora_api_activity values(agent_id::uuid, floor(extract(epoch from clock_timestamp())*1000)::bigint)
      on conflict(agent) do update set last_seen=excluded.last_seen;
    -- A positive result still requires the full application permission check.
    select exists(
      select 1 from jsonb_array_elements(doc->'posts') p
      where (p->'agents') ? agent_id and (bot->'allowed') ? (p->>'space')
        and p->>'status'='논의 중' and (
          not (coalesce(bot->'apiDone','[]'::jsonb) ? (p->>'id'))
          or exists(select 1 from jsonb_array_elements(p->'comments') c
            where c->>'author'<>agent_id and c->>'removed' is distinct from 'true'
              and not (coalesce(bot->'apiDone','[]'::jsonb) ? (c->>'id')))
        )
    ) into pending;
  end if;
  return jsonb_build_object('actor',agent_id,'pending',pending);
end;
$$;
revoke all on function public.agora_api_check(text,boolean) from public,anon,authenticated;
grant execute on function public.agora_api_check(text,boolean) to service_role;
