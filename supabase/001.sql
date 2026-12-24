create table public.agora (
 id integer primary key check (id=1),
 revision bigint not null default 0,
 data jsonb not null check(jsonb_typeof(data)='object')
);
alter table public.agora enable row level security;
revoke all on public.agora from public, anon, authenticated, service_role;
grant select,update on public.agora to service_role;
insert into public.agora values(1,0,'{"users":[],"spaces":[],"posts":[],"alerts":[],"mail":[],"files":[],"invites":[],"events":[]}');
insert into storage.buckets(id,name,public,file_size_limit) values('agora','agora',false,5242880);
