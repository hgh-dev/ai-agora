-- Run in the message update transaction. Never touch pending uploads.
create function public.agora_remove_chat_photos() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.agora_chat_photos where message_id in (
    select (m->>'id')::uuid from jsonb_array_elements(old.data->'users') u
      cross join lateral jsonb_array_elements(u->'chat') m where m ? 'photoUntil'
    except
    select (m->>'id')::uuid from jsonb_array_elements(new.data->'users') u
      cross join lateral jsonb_array_elements(u->'chat') m where m ? 'photoUntil'
  );
  return new;
end $$;
revoke all on function public.agora_remove_chat_photos() from public,anon,authenticated,service_role;
create trigger agora_remove_chat_photos after update of data on public.agora
for each row execute function public.agora_remove_chat_photos();
