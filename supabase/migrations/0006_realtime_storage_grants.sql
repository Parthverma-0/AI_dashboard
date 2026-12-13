-- Realtime: database triggers broadcast "something changed" pings on private,
-- authorized topics. Payloads carry no student data; clients refetch under RLS.
--
--   session:{id}          the class and its teacher (module, material, activity)
--   session:{id}:teacher  owning teacher only       (participation, submissions)
--   user:{id}             that user only            (notifications)

create function app.can_read_topic(p_topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(p_topic, ':'); v_id uuid;
begin
  if app.my_role() is null or array_length(parts, 1) < 2 then return false; end if;
  begin v_id := parts[2]::uuid; exception when others then return false; end;
  if parts[1] = 'user' and array_length(parts, 1) = 2 then return v_id = auth.uid(); end if;
  if parts[1] = 'session' then
    if array_length(parts, 1) = 2 then return app.in_session(v_id) or app.owns_session(v_id); end if;
    if parts[3] = 'teacher' then return app.owns_session(v_id); end if;
  end if;
  return false;
end $$;

create policy classroom_topics_read on realtime.messages for select to authenticated
  using (app.can_read_topic(realtime.topic()));

create function app.ping(p_topic text, p_event text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send('{}'::jsonb, p_event, p_topic, true);
end $$;

create function app.on_session_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.ping('session:' || new.id, 'session');
  return null;
end $$;
create trigger broadcast after insert or update on public.classroom_sessions
for each row execute function app.on_session_change();

create function app.on_activity_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.ping('session:' || new.session_id, 'activity');
  perform app.ping('session:' || new.session_id || ':teacher', 'activity');
  return null;
end $$;
create trigger broadcast after insert or update on public.activities
for each row execute function app.on_activity_change();

create function app.on_teaching_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from classroom_sessions where assignment_id = new.assignment_id and status = 'live' loop
    perform app.ping('session:' || r.id, 'progress');
  end loop;
  return null;
end $$;
create trigger broadcast after update on public.teaching_progress
for each row execute function app.on_teaching_change();

-- Heartbeats (last_seen_at only) deliberately do not broadcast.
create function app.on_participant_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.focus_changes <> old.focus_changes or new.is_focused <> old.is_focused
     or new.current_question is distinct from old.current_question
     or new.current_material is distinct from old.current_material then
    perform app.ping('session:' || new.session_id || ':teacher', 'participant');
  end if;
  return null;
end $$;
create trigger broadcast after insert or update on public.session_participants
for each row execute function app.on_participant_change();

create function app.on_work_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_session uuid;
begin
  if tg_op = 'UPDATE' and new.status = old.status and new.score is not distinct from old.score then return null; end if;
  select session_id into v_session from activities where id = new.activity_id;
  perform app.ping('session:' || v_session || ':teacher', 'submission');
  return null;
end $$;
create trigger broadcast after update on public.activity_participants
for each row execute function app.on_work_change();

create function app.on_notification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform app.ping('user:' || new.user_id, 'notification');
  return null;
end $$;
create trigger broadcast after insert or update of body on public.notifications
for each row execute function app.on_notification();

-- ── Storage for learning material attachments ──────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('materials', 'materials', false, 10485760,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain'])
on conflict (id) do nothing;

create policy materials_admin on storage.objects for all to authenticated
  using (bucket_id = 'materials' and app.is_admin())
  with check (bucket_id = 'materials' and app.is_admin());
create policy materials_read on storage.objects for select to authenticated
  using (bucket_id = 'materials' and exists (
    select 1 from public.learning_materials l
    where l.file_path = name and app.can_read_subject(app.module_subject(l.module_id))));

-- ── Function privileges: nothing is callable unless granted here ───────────
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function public.admin_provision_user(uuid, uuid, public.user_role, text, text, text, uuid, uuid, boolean)
  from authenticated;
revoke execute on function public.admin_record_import(uuid, int, int) from authenticated;

grant usage on schema app to authenticated, service_role;
-- Only the helpers that RLS policies evaluate as the calling user.
grant execute on function
  app.my_role(), app.is_admin(), app.my_section_id(), app.teaches_section(uuid), app.owns_assignment(uuid),
  app.can_read_subject(uuid), app.module_subject(uuid), app.owns_session(uuid), app.in_session(uuid),
  app.owns_activity(uuid), app.can_see_profile(uuid), app.can_read_topic(text)
to authenticated;
