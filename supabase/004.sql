create extension if not exists pg_cron;
create table public.agora_chat_photos (
 message_id uuid primary key,
 jpeg text not null check(length(jpeg)<=440000),
 expires_at timestamptz not null default (now()+interval '168 hours')
);
alter table public.agora_chat_photos enable row level security;
revoke all on public.agora_chat_photos from public,anon,authenticated,service_role;
grant select,insert on public.agora_chat_photos to service_role;
create index agora_chat_photos_expiry on public.agora_chat_photos(expires_at);
select cron.schedule('agora-chat-photo-expiry','* * * * *',
 $$delete from public.agora_chat_photos where expires_at<=now()$$);
