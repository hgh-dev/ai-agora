-- Negative part numbers hold original bytes, positive numbers hold page previews.
create table public.agora_pdf_parts (
 file_id uuid not null, part integer not null, payload text not null,
 expires_at timestamptz default now()+interval '24 hours',
 primary key(file_id,part)
);
alter table public.agora_pdf_parts enable row level security;
revoke all on public.agora_pdf_parts from public,anon,authenticated,service_role;
grant select,insert,delete on public.agora_pdf_parts to service_role;
create index agora_pdf_expiry on public.agora_pdf_parts(expires_at);
create function public.agora_bind_pdf() returns trigger
language plpgsql security definer set search_path='' as $$
declare item record;
begin
  if old.data->'files' is not distinct from new.data->'files' then return new; end if;
  for item in
    with prior as (select f->>'id' id, f from jsonb_array_elements(old.data->'files') f where f ? 'pdfParts'),
    current_files as (select f->>'id' id, f from jsonb_array_elements(new.data->'files') f where f ? 'pdfParts')
    select coalesce(a.id,b.id)::uuid id,b.f f from prior a full join current_files b using(id)
    where a.f is distinct from b.f
  loop
    if item.f is null then
      delete from public.agora_pdf_parts where file_id=item.id;
    elsif item.f ? 'source' then
      update public.agora_pdf_parts set expires_at=to_timestamp((item.f->>'until')::double precision/1000)
        where file_id=item.id and expires_at>now();
      if not found then raise exception 'expired PDF'; end if;
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.agora_bind_pdf() from public,anon,authenticated,service_role;
create trigger agora_bind_pdf after update of data on public.agora for each row execute function public.agora_bind_pdf();
select cron.schedule('agora-pdf-expiry','* * * * *',
 $$delete from public.agora_pdf_parts where expires_at<=now()$$);
