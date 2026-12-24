create schema if not exists agora_private;
revoke all on schema agora_private from public, anon, authenticated;
create function agora_private.require_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if new.email is null or not exists (
   select 1 from public.agora a, lateral jsonb_array_elements(a.data->'invites') i
   where a.id=1 and lower(i->>'email')=lower(new.email)
 ) then raise exception 'Invitation required'; end if;
 return new;
end;
$$;
revoke all on function agora_private.require_invite() from public, anon, authenticated;
create trigger agora_invitation before insert on auth.users
for each row execute function agora_private.require_invite();
create table public.agora_limits (actor uuid primary key, minute bigint not null, hits int not null);
alter table public.agora_limits enable row level security;
revoke all on public.agora_limits from public,anon,authenticated,service_role;
grant select,insert,update on public.agora_limits to service_role;
create function public.agora_allow(actor_id uuid) returns boolean
language sql security invoker set search_path='' as $$
 insert into public.agora_limits as l values(actor_id,floor(extract(epoch from now())/60)::bigint,1)
 on conflict(actor) do update set minute=excluded.minute,
 hits=case when l.minute=excluded.minute then l.hits+1 else 1 end
 returning hits<=120;
$$;
revoke all on function public.agora_allow(uuid) from public,anon,authenticated;
grant execute on function public.agora_allow(uuid) to service_role;
