-- Classroom commands. Every public function checks the caller itself.

create function app.session_ttl() returns interval language sql immutable as $$ select interval '4 hours' $$;

create function app.fail(p_message text) returns void language plpgsql as $$
begin
  raise exception '%', p_message using errcode = 'P0001';
end $$;

create function app.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_key text default null)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, type, title, body, link, dedupe_key)
  values (p_user, p_type, p_title, p_body, p_link, p_key)
  on conflict (user_id, dedupe_key) do update
    set title = excluded.title, body = excluded.body, read_at = null, created_at = now()
$$;

create function app.notify_section(p_section uuid, p_type text, p_title text, p_body text, p_link text, p_key text)
returns void language sql security definer set search_path = public as $$
  select app.notify(e.student_id, p_type, p_title, p_body, p_link, p_key)
  from class_enrollments e join profiles p on p.id = e.student_id and p.is_active
  where e.section_id = p_section and e.is_active
$$;

-- Returns the caller's live session or raises.
create function app.require_live_session(p_session uuid) returns public.classroom_sessions
language plpgsql security definer set search_path = public as $$
declare s classroom_sessions;
begin
  select * into s from classroom_sessions where id = p_session for update;
  if not found or not app.owns_assignment(s.assignment_id) then perform app.fail('Session not found'); end if;
  if s.status <> 'live' or s.started_at < now() - app.session_ttl() then
    perform app.fail('This session has ended');
  end if;
  return s;
end $$;

create function app.check_module_in_assignment(p_assignment uuid, p_module uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from teacher_assignments where id = p_assignment
                 and subject_id = app.module_subject(p_module)) then
    perform app.fail('That module does not belong to this subject');
  end if;
end $$;

create function app.open_module(p_assignment uuid, p_session uuid, p_module uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into session_modules (session_id, module_id) values (p_session, p_module);
  insert into teaching_progress (assignment_id, module_id) values (p_assignment, p_module)
  on conflict (assignment_id, module_id) do nothing;
end $$;

-- ── Grading ────────────────────────────────────────────────────────────────
create function app.normalize_answer(p text) returns text language sql immutable as $$
  select lower(regexp_replace(trim(p), '\s+', ' ', 'g'))
$$;

create function app.is_correct(p_type public.question_type, p_variant uuid, p_selected int[], p_text text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_type = 'short' then exists (
      select 1 from unnest(k.accepted_answers) a where app.normalize_answer(a) = app.normalize_answer(p_text))
    else coalesce((select array_agg(distinct x order by x) from unnest(p_selected) x), '{}')
       = coalesce((select array_agg(distinct x order by x) from unnest(k.correct_options) x), '{}')
  end
  from question_keys k where k.variant_id = p_variant
$$;

create function app.finalize_quiz(p_activity uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- Teacher overrides (graded_by) are preserved.
  update student_answers a
  set is_correct = app.is_correct(q.type, sq.variant_id, a.selected, a.text_answer),
      score = case when app.is_correct(q.type, sq.variant_id, a.selected, a.text_answer) then sq.marks else 0 end
  from session_questions sq join questions q on q.id = sq.question_id
  where a.session_question_id = sq.id and sq.activity_id = p_activity and sq.student_id = p_student
    and a.graded_by is null;

  update activity_participants
  set status = 'submitted', submitted_at = coalesce(submitted_at, now()),
      score = coalesce((select sum(a.score) from student_answers a
                        join session_questions sq on sq.id = a.session_question_id
                        where sq.activity_id = p_activity and sq.student_id = p_student), 0)
  where activity_id = p_activity and student_id = p_student;
end $$;

create function app.close_activity(p_activity uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a activities; r record;
begin
  select * into a from activities where id = p_activity for update;
  if a.status = 'ended' then return; end if;
  -- Saved answers of students who never pressed submit still count.
  if a.kind = 'quiz' then
    for r in select student_id from activity_participants
             where activity_id = p_activity and status = 'in_progress' loop
      perform app.finalize_quiz(p_activity, r.student_id);
    end loop;
  end if;
  update activities set status = 'ended', ended_at = now(), paused_at = null where id = p_activity;
end $$;

create function app.close_session(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from activities where session_id = p_session and status <> 'ended' loop
    perform app.close_activity(r.id);
  end loop;
  update session_modules set ended_at = now() where session_id = p_session and ended_at is null;
  update classroom_sessions set status = 'ended', ended_at = now() where id = p_session and status = 'live';
end $$;

-- ── Question assignment ────────────────────────────────────────────────────
-- Each student gets the same number of questions per difficulty, each worth the
-- same marks. Rule: within one activity no two students ever see the same question
-- text. Drawing from the question with the most unused versions keeps enough
-- different ones for the last students.
create function app.assign_questions(p_activity uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  a activities; bucket record; pick record;
  v_position int := 0; v_max numeric := 0; i int;
begin
  select * into a from activities where id = p_activity;
  if exists (select 1 from activity_participants where activity_id = p_activity and student_id = p_student) then
    return;
  end if;

  for bucket in
    select * from (values
      ('easy'::difficulty, a.easy_count, a.marks_easy),
      ('medium'::difficulty, a.medium_count, a.marks_medium),
      ('hard'::difficulty, a.hard_count, a.marks_hard)) as b(level, wanted, marks)
  loop
    for i in 1..bucket.wanted loop
      select q.id as question_id, v.id as variant_id,
             coalesce(array_length(v.options, 1), 0) as option_count
      into pick
      from questions q
      join question_banks b on b.id = q.bank_id and b.kind = 'course'
      join question_variants v on v.question_id = q.id
      join question_keys k on k.variant_id = v.id
      where q.module_id = a.module_id and q.is_active and q.difficulty = bucket.level
        and not exists (select 1 from session_questions s
                        where s.activity_id = p_activity and s.student_id = p_student and s.question_id = q.id)
        and not exists (select 1 from session_questions s join question_variants used on used.id = s.variant_id
                        where s.activity_id = p_activity and used.prompt = v.prompt)
      order by
        (select count(distinct u.prompt) from question_variants u where u.question_id = q.id)
          - (select count(*) from session_questions s where s.activity_id = p_activity and s.question_id = q.id) desc,
        random()
      limit 1;

      if not found then
        perform app.fail('There are not enough different questions to give every student their own. Ask for fewer questions or add to the bank.');
      end if;

      v_position := v_position + 1;
      v_max := v_max + bucket.marks;
      insert into session_questions (activity_id, student_id, question_id, variant_id, position, option_order, marks)
      values (p_activity, p_student, pick.question_id, pick.variant_id, v_position,
              array(select g from generate_series(0, pick.option_count - 1) g order by random()),
              bucket.marks);
    end loop;
  end loop;

  insert into activity_participants (activity_id, student_id, max_score) values (p_activity, p_student, v_max);
end $$;

create function app.add_participant(p_activity uuid, p_student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a activities;
begin
  select * into a from activities where id = p_activity;
  if a.kind = 'quiz' then
    perform app.assign_questions(p_activity, p_student);
  else
    insert into activity_participants (activity_id, student_id, max_score)
    select p_activity, p_student, marks from coding_problems where id = a.coding_problem_id
    on conflict do nothing;
  end if;
end $$;

-- ── Teacher commands ───────────────────────────────────────────────────────
create function public.start_session(p_assignment uuid, p_module uuid, p_focus_monitoring boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_section uuid; v_subject text; v_module text; r record;
begin
  if not app.owns_assignment(p_assignment) then perform app.fail('You are not assigned to this class'); end if;
  perform app.check_module_in_assignment(p_assignment, p_module);

  for r in select id from classroom_sessions
           where assignment_id = p_assignment and status = 'live' and started_at < now() - app.session_ttl() loop
    perform app.close_session(r.id);
  end loop;
  if exists (select 1 from classroom_sessions where assignment_id = p_assignment and status = 'live') then
    perform app.fail('A session is already live for this class. Open it or end it first.');
  end if;

  insert into classroom_sessions (assignment_id, module_id, focus_monitoring)
  values (p_assignment, p_module, p_focus_monitoring) returning id into v_id;
  perform app.open_module(p_assignment, v_id, p_module);

  select ta.section_id, s.name into v_section, v_subject
  from teacher_assignments ta join subjects s on s.id = ta.subject_id where ta.id = p_assignment;
  select title into v_module from modules where id = p_module;
  perform app.notify_section(v_section, 'session_started', v_subject || ' class is live',
    'Now teaching: ' || v_module, '/student/classroom/' || v_id, 'session:' || v_id);
  return v_id;
end $$;

create function public.set_session_module(p_session uuid, p_module uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s classroom_sessions; r record;
begin
  s := app.require_live_session(p_session);
  perform app.check_module_in_assignment(s.assignment_id, p_module);
  if s.module_id = p_module then return; end if;
  for r in select id from activities where session_id = p_session and status <> 'ended' loop
    perform app.close_activity(r.id);
  end loop;
  update session_modules set ended_at = now() where session_id = p_session and ended_at is null;
  update classroom_sessions set module_id = p_module, material_id = null where id = p_session;
  perform app.open_module(s.assignment_id, p_session, p_module);
end $$;

create function public.set_session_material(p_session uuid, p_material uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s classroom_sessions;
begin
  s := app.require_live_session(p_session);
  if not exists (select 1 from learning_materials where id = p_material and module_id = s.module_id) then
    perform app.fail('That material is not part of the current module');
  end if;
  update classroom_sessions set material_id = p_material where id = p_session;
end $$;

create function public.set_focus_monitoring(p_session uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require_live_session(p_session);
  update classroom_sessions set focus_monitoring = p_enabled where id = p_session;
end $$;

create function public.complete_module(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s classroom_sessions; v_section uuid; v_title text;
begin
  s := app.require_live_session(p_session);
  update teaching_progress set status = 'completed', completed_at = now()
  where assignment_id = s.assignment_id and module_id = s.module_id and status <> 'completed';
  if not found then return; end if;
  select section_id into v_section from teacher_assignments where id = s.assignment_id;
  select title into v_title from modules where id = s.module_id;
  perform app.notify_section(v_section, 'module_completed', 'Module completed', v_title,
    '/student/modules/' || s.module_id, 'module:' || s.assignment_id || ':' || s.module_id);
end $$;

create function public.end_session(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.owns_session(p_session) then perform app.fail('Session not found'); end if;
  perform app.close_session(p_session);
end $$;

-- How many questions/variants the current module can supply, per difficulty.
create function public.question_pool(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_module uuid; v_students int; v_section uuid;
begin
  if not app.owns_session(p_session) then perform app.fail('Session not found'); end if;
  select cs.module_id, ta.section_id into v_module, v_section
  from classroom_sessions cs join teacher_assignments ta on ta.id = cs.assignment_id where cs.id = p_session;
  select count(*) into v_students from class_enrollments e join profiles p on p.id = e.student_id and p.is_active
  where e.section_id = v_section and e.is_active;

  return jsonb_build_object('students', v_students, 'levels', (
    select jsonb_object_agg(l.level, jsonb_build_object(
      'questions', (select count(distinct q.id) from questions q
          join question_banks b on b.id = q.bank_id and b.kind = 'course'
          join question_variants v on v.question_id = q.id join question_keys k on k.variant_id = v.id
          where q.module_id = v_module and q.is_active and q.difficulty = l.level),
      'variants', (select count(distinct v.prompt) from questions q
          join question_banks b on b.id = q.bank_id and b.kind = 'course'
          join question_variants v on v.question_id = q.id join question_keys k on k.variant_id = v.id
          where q.module_id = v_module and q.is_active and q.difficulty = l.level)))
    from unnest(enum_range(null::difficulty)) as l(level)));
end $$;

create function public.launch_quiz(
  p_session uuid, p_title text, p_easy int, p_medium int, p_hard int,
  p_time_limit_seconds int default null, p_show_feedback boolean default true,
  p_marks_easy numeric default 1, p_marks_medium numeric default 2, p_marks_hard numeric default 3)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s classroom_sessions; v_pool jsonb; v_id uuid; v_section uuid; r record;
  v_warnings jsonb := '[]'; v_level record; v_students int;
begin
  s := app.require_live_session(p_session);
  if exists (select 1 from activities where session_id = p_session and status <> 'ended') then
    perform app.fail('End the current activity before launching another');
  end if;
  if coalesce(p_easy, 0) + coalesce(p_medium, 0) + coalesce(p_hard, 0) < 1 then
    perform app.fail('Choose at least one question');
  end if;

  v_pool := public.question_pool(p_session);
  v_students := (v_pool->>'students')::int;
  for v_level in select * from (values ('easy', p_easy), ('medium', p_medium), ('hard', p_hard)) x(name, wanted) loop
    if v_level.wanted > (v_pool->'levels'->v_level.name->>'questions')::int then
      perform app.fail(format('Not enough %s questions for this module: %s requested, %s available',
        v_level.name, v_level.wanted, v_pool->'levels'->v_level.name->>'questions'));
    end if;
    if v_level.wanted * v_students > (v_pool->'levels'->v_level.name->>'variants')::int then
      perform app.fail(format('Only %s different %s questions for %s students: no two students may get the same question',
        v_pool->'levels'->v_level.name->>'variants', v_level.name, v_students));
    end if;
  end loop;

  insert into activities (session_id, module_id, kind, title, easy_count, medium_count, hard_count,
    marks_easy, marks_medium, marks_hard, time_limit_seconds, show_feedback)
  values (p_session, s.module_id, 'quiz', coalesce(nullif(trim(p_title), ''), 'Questionnaire'),
    p_easy, p_medium, p_hard, p_marks_easy, p_marks_medium, p_marks_hard, p_time_limit_seconds, p_show_feedback)
  returning id into v_id;

  select section_id into v_section from teacher_assignments where id = s.assignment_id;
  for r in select e.student_id from class_enrollments e join profiles p on p.id = e.student_id and p.is_active
           where e.section_id = v_section and e.is_active order by random() loop
    perform app.add_participant(v_id, r.student_id);
  end loop;
  perform app.notify_section(v_section, 'activity', 'New learning activity', 'A questionnaire is ready',
    '/student/classroom/' || p_session, 'activity:' || v_id);
  return jsonb_build_object('activity_id', v_id, 'warnings', v_warnings);
end $$;

create function public.launch_coding(p_session uuid, p_problem uuid, p_time_limit_seconds int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare s classroom_sessions; v_id uuid; v_section uuid; v_title text; r record;
begin
  s := app.require_live_session(p_session);
  if exists (select 1 from activities where session_id = p_session and status <> 'ended') then
    perform app.fail('End the current activity before launching another');
  end if;
  select title into v_title from coding_problems
  where id = p_problem and is_active
    and app.module_subject(module_id) = app.module_subject(s.module_id);
  if not found then perform app.fail('That coding problem is not part of this subject'); end if;
  if not exists (select 1 from coding_test_cases where problem_id = p_problem) then
    perform app.fail('That coding problem has no test cases yet');
  end if;

  insert into activities (session_id, module_id, kind, title, coding_problem_id, time_limit_seconds)
  values (p_session, s.module_id, 'coding', v_title, p_problem, p_time_limit_seconds) returning id into v_id;

  select section_id into v_section from teacher_assignments where id = s.assignment_id;
  for r in select e.student_id from class_enrollments e join profiles p on p.id = e.student_id and p.is_active
           where e.section_id = v_section and e.is_active loop
    perform app.add_participant(v_id, r.student_id);
  end loop;
  perform app.notify_section(v_section, 'activity', 'New coding exercise', v_title,
    '/student/classroom/' || p_session, 'activity:' || v_id);
  return v_id;
end $$;

create function public.set_activity_status(p_activity uuid, p_status public.activity_status)
returns void language plpgsql security definer set search_path = public as $$
declare a activities; v_teacher uuid; v_count int;
begin
  select * into a from activities where id = p_activity for update;
  if not found or not app.owns_session(a.session_id) then perform app.fail('Activity not found'); end if;
  if a.status = 'ended' then perform app.fail('This activity has already ended'); end if;

  if p_status = 'paused' and a.status = 'active' then
    update activities set status = 'paused', paused_at = now() where id = p_activity;
  elsif p_status = 'active' and a.status = 'paused' then
    update activities set status = 'active', paused_at = null,
      paused_seconds = paused_seconds + extract(epoch from now() - paused_at)::int where id = p_activity;
  elsif p_status = 'ended' then
    perform app.close_activity(p_activity);
    select count(*) into v_count from activity_participants where activity_id = p_activity and status = 'submitted';
    select auth.uid() into v_teacher;
    perform app.notify(v_teacher, 'activity_completed', 'Activity completed',
      a.title || ': ' || v_count || ' submitted', '/teacher/sessions/' || a.session_id, 'ended:' || p_activity);
  end if;
end $$;

create function public.grade_answer(p_session_question uuid, p_score numeric)
returns void language plpgsql security definer set search_path = public as $$
declare q session_questions;
begin
  select * into q from session_questions where id = p_session_question;
  if not found or not app.owns_activity(q.activity_id) then perform app.fail('Answer not found'); end if;
  if p_score < 0 or p_score > q.marks then perform app.fail('Score must be between 0 and ' || q.marks); end if;
  update student_answers set score = p_score, is_correct = p_score = q.marks, graded_by = auth.uid()
  where session_question_id = p_session_question;
  if not found then perform app.fail('The student has not answered this question'); end if;
  update activity_participants set score = (
    select coalesce(sum(a.score), 0) from student_answers a join session_questions s on s.id = a.session_question_id
    where s.activity_id = q.activity_id and s.student_id = q.student_id)
  where activity_id = q.activity_id and student_id = q.student_id;
end $$;

create function public.review_submission(p_submission uuid, p_score numeric)
returns void language plpgsql security definer set search_path = public as $$
declare s coding_submissions; v_max numeric;
begin
  select * into s from coding_submissions where id = p_submission;
  if not found or s.activity_id is null or not app.owns_activity(s.activity_id) then
    perform app.fail('Submission not found');
  end if;
  select marks into v_max from coding_problems where id = s.problem_id;
  if p_score < 0 or p_score > v_max then perform app.fail('Score must be between 0 and ' || v_max); end if;
  update coding_submissions set score = p_score, reviewed_by = auth.uid() where id = p_submission;
  update activity_participants set score = p_score
  where activity_id = s.activity_id and student_id = s.student_id;
end $$;

-- ── Student commands ───────────────────────────────────────────────────────
create function app.require_joinable(p_session uuid) returns public.classroom_sessions
language plpgsql security definer set search_path = public as $$
declare s classroom_sessions;
begin
  if not app.in_session(p_session) then perform app.fail('This class session is not available to you'); end if;
  select * into s from classroom_sessions where id = p_session;
  if s.status <> 'live' or s.started_at < now() - app.session_ttl() then perform app.fail('This session has ended'); end if;
  return s;
end $$;

create function public.join_session(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record; v_new boolean;
begin
  perform app.require_joinable(p_session);
  insert into session_participants (session_id, student_id) values (p_session, auth.uid())
  on conflict (session_id, student_id) do update set last_seen_at = now()
  returning (xmax = 0) into v_new;
  if v_new then
    insert into student_activity_logs (session_id, student_id, event) values (p_session, auth.uid(), 'joined');
  end if;
  -- Late joiners get their assignment now.
  for r in select id from activities where session_id = p_session and status <> 'ended' loop
    perform app.add_participant(r.id, auth.uid());
  end loop;
end $$;

create function public.heartbeat(p_session uuid)
returns void language sql security definer set search_path = public as $$
  update session_participants set last_seen_at = now()
  where session_id = p_session and student_id = auth.uid() and app.in_session(p_session)
$$;

-- Records only that the learning tab was hidden or shown. Nothing else is collected.
create function public.record_focus_event(p_session uuid, p_focused boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s classroom_sessions; p session_participants; v_name text; v_teacher uuid; v_count int;
begin
  s := app.require_joinable(p_session);
  if not s.focus_monitoring then return; end if;
  select * into p from session_participants where session_id = p_session and student_id = auth.uid() for update;
  if not found or p.is_focused = p_focused then return; end if;  -- duplicates are ignored

  v_count := p.focus_changes + case when p_focused then 0 else 1 end;
  update session_participants set is_focused = p_focused, last_seen_at = now(), focus_changes = v_count
  where session_id = p_session and student_id = auth.uid();
  insert into student_activity_logs (session_id, student_id, event)
  values (p_session, auth.uid(), case when p_focused then 'returned' else 'left_tab' end);

  if not p_focused then
    select full_name into v_name from profiles where id = auth.uid();
    select teacher_id into v_teacher from teacher_assignments where id = s.assignment_id;
    perform app.notify(v_teacher, 'focus', v_name || ' left the learning tab',
      v_count || ' focus change(s) this session', '/teacher/live/' || p_session,
      'focus:' || p_session || ':' || auth.uid());
  end if;
end $$;

create function app.deadline(a public.activities, p_started timestamptz) returns timestamptz
language sql immutable as $$
  select case when a.time_limit_seconds is null or p_started is null then null
    else greatest(p_started, a.launched_at) + make_interval(secs => a.time_limit_seconds + a.paused_seconds) end
$$;

-- Raises unless the caller may still change their work on this activity.
create function app.require_open_work(p_activity uuid) returns public.activities
language plpgsql security definer set search_path = public as $$
declare a activities; p activity_participants;
begin
  select * into a from activities where id = p_activity;
  if not found or not app.in_session(a.session_id) then perform app.fail('Activity not found'); end if;
  if a.status = 'paused' then perform app.fail('The activity is paused'); end if;
  if a.status = 'ended' then perform app.fail('The activity has ended'); end if;
  perform app.require_joinable(a.session_id);
  select * into p from activity_participants where activity_id = p_activity and student_id = auth.uid() for update;
  if not found then perform app.fail('Join the session first'); end if;
  if app.deadline(a, p.started_at) + interval '5 seconds' < now() then perform app.fail('Time is up'); end if;
  return a;
end $$;

create function public.open_activity(p_activity uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a activities; p activity_participants; v_reveal boolean;
begin
  select * into a from activities where id = p_activity;
  if not found or not app.in_session(a.session_id) then perform app.fail('Activity not found'); end if;

  if a.status = 'active' then
    update activity_participants set status = 'in_progress', started_at = now()
    where activity_id = p_activity and student_id = auth.uid() and status = 'not_started';
  end if;
  select * into p from activity_participants where activity_id = p_activity and student_id = auth.uid();
  if not found then return null; end if;

  v_reveal := p.status = 'submitted' and (a.show_feedback or a.status = 'ended');

  return jsonb_build_object(
    'id', a.id, 'kind', a.kind, 'title', a.title, 'status', a.status,
    'coding_problem_id', a.coding_problem_id, 'my_status', p.status,
    'deadline', app.deadline(a, p.started_at), 'server_time', now(),
    'max_score', p.max_score,
    'score', case when v_reveal or a.kind = 'coding' then p.score end,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sq.id, 'position', sq.position, 'type', q.type, 'difficulty', q.difficulty,
        'marks', sq.marks, 'prompt', v.prompt,
        'options', coalesce((select jsonb_agg(jsonb_build_object('key', o.idx, 'text', v.options[o.idx + 1]) order by o.ord)
                             from unnest(sq.option_order) with ordinality o(idx, ord)), '[]'::jsonb),
        'selected', coalesce(to_jsonb(ans.selected), '[]'::jsonb),
        'text_answer', coalesce(ans.text_answer, ''),
        'feedback', case when v_reveal then jsonb_build_object(
            'is_correct', coalesce(ans.is_correct, false), 'score', coalesce(ans.score, 0),
            'correct_options', k.correct_options, 'accepted_answers', k.accepted_answers,
            'explanation', k.explanation) end
      ) order by sq.position)
      from session_questions sq
      join questions q on q.id = sq.question_id
      join question_variants v on v.id = sq.variant_id
      join question_keys k on k.variant_id = v.id
      left join student_answers ans on ans.session_question_id = sq.id
      where sq.activity_id = p_activity and sq.student_id = auth.uid()
        -- A locked assignment shows no questions until the teacher unlocks it.
        and (a.status <> 'paused' or p.status = 'submitted')), '[]'::jsonb));
end $$;

create function public.save_answer(p_session_question uuid, p_selected int[], p_text text)
returns void language plpgsql security definer set search_path = public as $$
declare q session_questions;
begin
  select * into q from session_questions where id = p_session_question and student_id = auth.uid();
  if not found then perform app.fail('Question not found'); end if;
  perform app.require_open_work(q.activity_id);
  if exists (select 1 from activity_participants where activity_id = q.activity_id
             and student_id = auth.uid() and status = 'submitted') then
    perform app.fail('You have already submitted this activity');
  end if;
  if exists (select 1 from unnest(p_selected) x where not x = any(q.option_order)) then
    perform app.fail('Invalid option');
  end if;
  insert into student_answers (session_question_id, selected, text_answer)
  values (p_session_question, coalesce(p_selected, '{}'), coalesce(p_text, ''))
  on conflict (session_question_id) do update
    set selected = excluded.selected, text_answer = excluded.text_answer, answered_at = now();
  update activity_participants set status = 'in_progress', started_at = coalesce(started_at, now())
  where activity_id = q.activity_id and student_id = auth.uid();
end $$;

create function app.notify_submission(p_activity uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_teacher uuid; v_session uuid; v_title text; v_done int; v_all int;
begin
  select ta.teacher_id, a.session_id, a.title into v_teacher, v_session, v_title
  from activities a join classroom_sessions cs on cs.id = a.session_id
  join teacher_assignments ta on ta.id = cs.assignment_id where a.id = p_activity;
  select count(*) filter (where status = 'submitted'), count(*) into v_done, v_all
  from activity_participants where activity_id = p_activity;
  perform app.notify(v_teacher, 'submission', v_title, v_done || ' of ' || v_all || ' students have submitted',
    '/teacher/live/' || v_session, 'submissions:' || p_activity);
end $$;

create function public.submit_activity(p_activity uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a activities;
begin
  -- Retrying a submit that already succeeded is not an error.
  if exists (select 1 from activity_participants where activity_id = p_activity
             and student_id = auth.uid() and status = 'submitted') then return; end if;
  a := app.require_open_work(p_activity);
  if a.kind <> 'quiz' then perform app.fail('Submit your code from the editor'); end if;
  perform app.finalize_quiz(p_activity, auth.uid());
  insert into student_activity_logs (session_id, student_id, event) values (a.session_id, auth.uid(), 'submitted');
  perform app.notify(auth.uid(), 'submitted', 'Assessment submitted', a.title,
    '/student/classroom/' || a.session_id, 'submitted:' || p_activity);
  perform app.notify_submission(p_activity);
end $$;

-- ── Coding ─────────────────────────────────────────────────────────────────
create function app.can_solve(p_problem uuid, p_activity uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.my_role() = 'student' and exists (
    select 1 from coding_problems p where p.id = p_problem and p.is_active and (
      p.category <> 'course'
      or app.can_read_subject(app.module_subject(p.module_id))
    )) and (p_activity is null or exists (
      select 1 from activities a where a.id = p_activity and a.coding_problem_id = p_problem
        and app.in_session(a.session_id)))
$$;

-- Hidden tests are sent as input only. Expected output never leaves the server.
create function public.get_coding_problem(p_problem uuid, p_activity uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not app.can_solve(p_problem, p_activity) then perform app.fail('Problem not available'); end if;
  return (select jsonb_build_object(
    'id', p.id, 'title', p.title, 'statement_md', p.statement_md, 'difficulty', p.difficulty,
    'topic', p.topic, 'marks', p.marks, 'time_limit_ms', p.time_limit_ms,
    'starter_javascript', p.starter_javascript, 'starter_python', p.starter_python,
    'tests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'stdin', t.stdin, 'hidden', t.is_hidden,
        'expected', case when not t.is_hidden then t.expected end) order by t.position)
      from coding_test_cases t where t.problem_id = p.id), '[]'::jsonb),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'language', s.language, 'passed', s.passed, 'total', s.total, 'score', s.score,
        'source', s.source, 'created_at', s.created_at) order by s.created_at desc)
      from (select * from coding_submissions where problem_id = p.id and student_id = auth.uid()
            order by created_at desc limit 10) s), '[]'::jsonb))
    from coding_problems p where p.id = p_problem);
end $$;

create function app.normalize_output(p text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(replace(coalesce(p, ''), E'\r', ''), E'[ \t]+(\n|$)', E'\\1', 'g'), E'\n+$', '')
$$;

-- p_outputs: [{"test_id": "...", "output": "...", "error": null}]
create function public.submit_code(p_problem uuid, p_activity uuid, p_language text, p_source text, p_outputs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_total int; v_passed int; v_score numeric; v_results jsonb; a activities;
begin
  if not app.can_solve(p_problem, p_activity) then perform app.fail('Problem not available'); end if;
  if p_activity is not null then a := app.require_open_work(p_activity); end if;
  if (select count(*) from coding_submissions where student_id = auth.uid()
      and created_at > now() - interval '1 minute') >= 10 then
    perform app.fail('Too many submissions. Wait a minute and try again.');
  end if;

  with graded as (
    select t.id, t.position, t.is_hidden,
      o.value->>'error' is null and o.value is not null
        and app.normalize_output(o.value->>'output') = app.normalize_output(t.expected) as ok
    from coding_test_cases t
    left join lateral (select value from jsonb_array_elements(p_outputs)
                       where value->>'test_id' = t.id::text limit 1) o on true
    where t.problem_id = p_problem)
  select count(*), count(*) filter (where ok),
    jsonb_agg(jsonb_build_object('test_id', id, 'passed', coalesce(ok, false), 'hidden', is_hidden) order by position)
  into v_total, v_passed, v_results from graded;
  if v_total = 0 then perform app.fail('This problem has no test cases'); end if;

  select round(marks * v_passed / v_total, 2) into v_score from coding_problems where id = p_problem;
  insert into coding_submissions (problem_id, student_id, activity_id, language, source, passed, total, score)
  values (p_problem, auth.uid(), p_activity, p_language, p_source, v_passed, v_total, v_score);

  if p_activity is not null then
    update activity_participants
    set status = 'submitted', submitted_at = now(), started_at = coalesce(started_at, now()),
        score = greatest(coalesce(score, 0), v_score)
    where activity_id = p_activity and student_id = auth.uid();
    insert into student_activity_logs (session_id, student_id, event) values (a.session_id, auth.uid(), 'submitted');
    perform app.notify_submission(p_activity);
  end if;
  return jsonb_build_object('passed', v_passed, 'total', v_total, 'score', v_score, 'results', v_results);
end $$;

-- ── Misc self-service ──────────────────────────────────────────────────────
-- Records that a student opened a module. Completion belongs to the teacher alone.
create function public.mark_module(p_module uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if app.my_role() is distinct from 'student' or not app.can_read_subject(app.module_subject(p_module)) then
    return;
  end if;
  insert into module_progress (student_id, module_id) values (auth.uid(), p_module)
  on conflict (student_id, module_id) do update set viewed_at = now();
end $$;

-- Which slide or question the student has in front of them, for the teacher's observation screen.
create function public.report_position(p_session uuid, p_material uuid default null, p_question int default null)
returns void language plpgsql security definer set search_path = public as $$
declare s classroom_sessions;
begin
  s := app.require_joinable(p_session);
  if p_material is not null and not exists (
    select 1 from learning_materials where id = p_material and module_id = s.module_id) then
    return;
  end if;
  update session_participants set current_material = p_material, current_question = p_question, last_seen_at = now()
  where session_id = p_session and student_id = auth.uid();
end $$;

create function public.complete_password_change()
returns void language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid()
$$;
