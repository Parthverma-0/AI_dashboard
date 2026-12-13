-- Authorization helpers, RLS and table grants.
-- Helpers live in schema "app", which is not exposed through the Data API.

create schema if not exists app;

-- NULL for anonymous, unprovisioned or deactivated users, so every policy fails closed.
create function app.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and is_active
$$;

create function app.is_admin() returns boolean language sql stable as $$
  select coalesce(app.my_role() = 'admin', false)
$$;

create function app.my_section_id() returns uuid
language sql stable security definer set search_path = public as $$
  select e.section_id from class_enrollments e
  join profiles p on p.id = e.student_id and p.is_active
  where e.student_id = auth.uid() and e.is_active
$$;

create function app.teaches_section(p_section uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.my_role() = 'teacher' and exists (
    select 1 from teacher_assignments
    where teacher_id = auth.uid() and section_id = p_section and is_active)
$$;

create function app.owns_assignment(p_assignment uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.my_role() = 'teacher' and exists (
    select 1 from teacher_assignments
    where id = p_assignment and teacher_id = auth.uid() and is_active)
$$;

create function app.can_read_subject(p_subject uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case app.my_role()
    when 'admin' then true
    when 'teacher' then exists (
      select 1 from teacher_assignments
      where teacher_id = auth.uid() and subject_id = p_subject and is_active)
    when 'student' then exists (
      select 1 from class_subjects cs join sections s on s.class_id = cs.class_id
      where s.id = app.my_section_id() and cs.subject_id = p_subject)
    else false
  end
$$;

create function app.module_subject(p_module uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select u.subject_id from modules m join units u on u.id = m.unit_id where m.id = p_module
$$;

create function app.owns_session(p_session uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from classroom_sessions cs
    where cs.id = p_session and app.owns_assignment(cs.assignment_id))
$$;

create function app.in_session(p_session uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.my_role() = 'student' and exists (
    select 1 from classroom_sessions cs
    join teacher_assignments ta on ta.id = cs.assignment_id
    where cs.id = p_session and ta.section_id = app.my_section_id())
$$;

create function app.owns_activity(p_activity uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from activities a where a.id = p_activity and app.owns_session(a.session_id))
$$;

create function app.can_see_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user = auth.uid() or case app.my_role()
    when 'admin' then true
    when 'teacher' then exists (
      select 1 from class_enrollments e
      join teacher_assignments ta on ta.section_id = e.section_id and ta.is_active
      where e.student_id = p_user and e.is_active and ta.teacher_id = auth.uid())
    when 'student' then exists (
      select 1 from teacher_assignments ta
      where ta.teacher_id = p_user and ta.is_active and ta.section_id = app.my_section_id())
    else false
  end
$$;

-- Nobody can change a role after provisioning; admins cannot lock themselves out.
create function app.protect_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role <> old.role then raise exception 'A user''s role cannot be changed'; end if;
  if new.id = auth.uid() and not new.is_active then
    raise exception 'You cannot deactivate your own account';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger protect_profile before update on public.profiles
for each row execute function app.protect_profile();

-- ── Enable RLS on every table and start from zero privileges ───────────────
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon, authenticated', t.tablename);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t.tablename);
    execute format('grant all on public.%I to service_role', t.tablename);
  end loop;
end $$;

-- ── Admin-managed reference data: admins write, scoped users read ──────────
do $$
declare t text;
begin
  foreach t in array array[
    'departments','academic_years','semesters','classes','sections','subjects','class_subjects',
    'class_enrollments','teacher_assignments','units','modules','learning_materials',
    'question_banks','questions','question_variants','question_keys','coding_problems',
    'coding_test_cases','placement_tracks','placement_assessments'] loop
    execute format(
      'create policy admin_all on public.%I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
  end loop;
  -- Institution structure carries no personal data.
  foreach t in array array['departments','academic_years','semesters','classes','sections','subjects','class_subjects'] loop
    execute format('create policy member_read on public.%I for select to authenticated using (app.my_role() is not null)', t);
  end loop;
end $$;

create policy scoped_read on public.units for select to authenticated
  using (app.can_read_subject(subject_id));
create policy scoped_read on public.modules for select to authenticated
  using (app.can_read_subject(app.module_subject(id)));
create policy scoped_read on public.learning_materials for select to authenticated
  using (app.can_read_subject(app.module_subject(module_id)));
create policy scoped_read on public.class_enrollments for select to authenticated
  using (student_id = auth.uid() or app.teaches_section(section_id));
create policy scoped_read on public.teacher_assignments for select to authenticated
  using (teacher_id = auth.uid() or section_id = app.my_section_id());
create policy scoped_read on public.placement_tracks for select to authenticated
  using (is_active and app.my_role() is not null);
create policy scoped_read on public.placement_assessments for select to authenticated
  using (is_active and app.my_role() is not null);
-- Questions, variants, keys, coding problems and test cases are served to
-- non-admins only through functions that strip answers.

-- ── People ─────────────────────────────────────────────────────────────────
create policy read_visible on public.profiles for select to authenticated
  using (app.can_see_profile(id));
create policy admin_update on public.profiles for update to authenticated
  using (app.is_admin()) with check (app.is_admin());
create policy read_visible on public.student_profiles for select to authenticated
  using (app.can_see_profile(user_id));
create policy admin_update on public.student_profiles for update to authenticated
  using (app.is_admin()) with check (app.is_admin());
create policy read_visible on public.teacher_profiles for select to authenticated
  using (app.can_see_profile(user_id));
create policy admin_update on public.teacher_profiles for update to authenticated
  using (app.is_admin()) with check (app.is_admin());
create policy read_own on public.admin_profiles for select to authenticated
  using (user_id = auth.uid() or app.is_admin());

-- ── Classroom data (writes only through functions) ─────────────────────────
create policy read_sessions on public.classroom_sessions for select to authenticated
  using (app.is_admin() or app.owns_assignment(assignment_id) or app.in_session(id));
create policy read_session_modules on public.session_modules for select to authenticated
  using (app.owns_session(session_id) or app.in_session(session_id));
create policy read_activities on public.activities for select to authenticated
  using (app.owns_session(session_id) or app.in_session(session_id));
create policy read_session_participants on public.session_participants for select to authenticated
  using (student_id = auth.uid() or app.owns_session(session_id));
create policy read_activity_participants on public.activity_participants for select to authenticated
  using (app.owns_activity(activity_id));
create policy read_session_questions on public.session_questions for select to authenticated
  using (app.owns_activity(activity_id));
create policy read_answers on public.student_answers for select to authenticated
  using (exists (select 1 from public.session_questions q
                 where q.id = session_question_id and app.owns_activity(q.activity_id)));
create policy read_submissions on public.coding_submissions for select to authenticated
  using (student_id = auth.uid() or (activity_id is not null and app.owns_activity(activity_id)));
create policy read_teaching on public.teaching_progress for select to authenticated
  using (app.is_admin() or app.owns_assignment(assignment_id)
         or exists (select 1 from public.teacher_assignments ta
                    where ta.id = assignment_id and ta.section_id = app.my_section_id()));
create policy read_own on public.module_progress for select to authenticated
  using (student_id = auth.uid());
create policy read_logs on public.student_activity_logs for select to authenticated
  using (student_id = auth.uid() or app.owns_session(session_id));
create policy read_own on public.notifications for select to authenticated
  using (user_id = auth.uid() and app.my_role() is not null);
create policy update_own on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Only the read marker is user-writable.
revoke update, insert, delete on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy read_audit on public.audit_logs for select to authenticated using (app.is_admin());
-- placement_attempts and placement_attempt_questions: no policies, functions only.
