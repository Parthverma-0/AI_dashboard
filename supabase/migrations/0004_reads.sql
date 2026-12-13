-- Read models. All figures are computed from stored records.

create function app.section_label(p_section uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.code || '-' || s.name from sections s join classes c on c.id = s.class_id where s.id = p_section
$$;

create function app.section_semester(p_section uuid) returns int
language sql stable security definer set search_path = public as $$
  select sm.number from sections s join classes c on c.id = s.class_id
  join semesters sm on sm.id = c.semester_id where s.id = p_section
$$;

create function app.full_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select full_name from profiles where id = p_user
$$;

create function app.percent(p_num numeric, p_den numeric) returns numeric
language sql immutable as $$ select case when coalesce(p_den, 0) = 0 then null else round(100 * p_num / p_den, 1) end $$;

create function public.get_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'role', p.role, 'full_name', p.full_name, 'email', p.email,
    'is_active', p.is_active, 'must_change_password', p.must_change_password,
    'roll_no', sp.roll_no, 'employee_id', tp.employee_id,
    'department', coalesce(d1.name, d2.name),
    'section', app.section_label(e.section_id),
    'semester', app.section_semester(e.section_id),
    'year', ceil(app.section_semester(e.section_id) / 2.0))
  from profiles p
  left join student_profiles sp on sp.user_id = p.id
  left join teacher_profiles tp on tp.user_id = p.id
  left join departments d1 on d1.id = sp.department_id
  left join departments d2 on d2.id = tp.department_id
  left join class_enrollments e on e.student_id = p.id and e.is_active
  where p.id = auth.uid()
$$;

create function app.require_role(p_role public.user_role) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app.my_role() is distinct from p_role then perform app.fail('You do not have access to this'); end if;
end $$;

-- ── Student ────────────────────────────────────────────────────────────────
create function public.student_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_section uuid;
begin
  perform app.require_role('student');
  v_section := app.my_section_id();
  return jsonb_build_object(
    'subjects', coalesce((
      with subj as (
        select s.id, s.code, s.name, ta.id as assignment_id, app.full_name(ta.teacher_id) as teacher
        from sections sec
        join class_subjects cs on cs.class_id = sec.class_id
        join subjects s on s.id = cs.subject_id
        left join teacher_assignments ta on ta.section_id = sec.id and ta.subject_id = s.id and ta.is_active
        where sec.id = v_section),
      mods as (
        select subj.id as subject_id, u.id as unit_id, m.id as module_id, coalesce(tp.status, 'pending') as status
        from subj join units u on u.subject_id = subj.id join modules m on m.unit_id = u.id
        left join teaching_progress tp on tp.assignment_id = subj.assignment_id and tp.module_id = m.id),
      per_unit as (
        select subject_id, unit_id, bool_and(status = 'completed') as done from mods group by 1, 2)
      select jsonb_agg(jsonb_build_object(
        'id', subj.id, 'code', subj.code, 'name', subj.name, 'teacher', subj.teacher,
        'total_units', (select count(*) from units where subject_id = subj.id),
        'completed_units', (select count(*) from per_unit where subject_id = subj.id and done),
        'total_modules', (select count(*) from mods where subject_id = subj.id),
        'completed_modules', (select count(*) from mods where subject_id = subj.id and status = 'completed'),
        'in_progress_modules', (select count(*) from mods where subject_id = subj.id and status = 'in_progress'),
        'sessions_held', (select count(*) from classroom_sessions where assignment_id = subj.assignment_id),
        'sessions_attended', (select count(*) from session_participants sp
            join classroom_sessions cs on cs.id = sp.session_id
            where cs.assignment_id = subj.assignment_id and sp.student_id = v_me),
        'score_percent', (select app.percent(sum(ap.score), sum(ap.max_score))
            from activity_participants ap join activities a on a.id = ap.activity_id
            join classroom_sessions cs on cs.id = a.session_id
            where cs.assignment_id = subj.assignment_id and ap.student_id = v_me and ap.status = 'submitted' and a.status = 'ended'),
        'next_module', (select jsonb_build_object('id', m.id, 'title', m.title)
            from mods x join modules m on m.id = x.module_id join units u on u.id = x.unit_id
            where x.subject_id = subj.id and x.status <> 'completed' order by u.position, m.position limit 1)
      ) order by subj.name) from subj), '[]'::jsonb),
    'live_sessions', coalesce((
      select jsonb_agg(jsonb_build_object('id', cs.id, 'subject', s.name, 'module', m.title,
        'teacher', app.full_name(ta.teacher_id), 'started_at', cs.started_at) order by cs.started_at desc)
      from classroom_sessions cs
      join teacher_assignments ta on ta.id = cs.assignment_id
      join subjects s on s.id = ta.subject_id join modules m on m.id = cs.module_id
      where ta.section_id = v_section and cs.status = 'live' and cs.started_at > now() - app.session_ttl()), '[]'::jsonb),
    'recent_activities', coalesce((
      select jsonb_agg(x.row order by x.at desc) from (
        select a.launched_at as at, jsonb_build_object('id', a.id, 'session_id', a.session_id, 'title', a.title,
          'kind', a.kind, 'subject', s.name, 'module', m.title, 'launched_at', a.launched_at, 'status', ap.status,
          'percent', case when a.status = 'ended' or a.show_feedback then app.percent(ap.score, ap.max_score) end) as row
        from activity_participants ap join activities a on a.id = ap.activity_id
        join classroom_sessions cs on cs.id = a.session_id
        join teacher_assignments ta on ta.id = cs.assignment_id
        join subjects s on s.id = ta.subject_id join modules m on m.id = a.module_id
        where ap.student_id = v_me order by a.launched_at desc limit 10) x), '[]'::jsonb),
    'coding', (select jsonb_build_object(
        'attempted', count(distinct problem_id),
        'solved', count(distinct problem_id) filter (where passed = total))
      from coding_submissions where student_id = v_me));
end $$;

create function public.student_subject(p_subject uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_assignment uuid;
begin
  perform app.require_role('student');
  if not app.can_read_subject(p_subject) then perform app.fail('Subject not found'); end if;
  select id into v_assignment from teacher_assignments
  where subject_id = p_subject and section_id = app.my_section_id() and is_active;
  return (select jsonb_build_object(
    'id', s.id, 'code', s.code, 'name', s.name,
    'teacher', (select app.full_name(teacher_id) from teacher_assignments where id = v_assignment),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'position', u.position, 'title', u.title,
      'modules', coalesce((select jsonb_agg(jsonb_build_object(
          'id', m.id, 'position', m.position, 'title', m.title, 'summary', m.summary,
          'status', coalesce(tp.status, 'pending'),
          'viewed', mp.student_id is not null) order by m.position)
        from modules m
        left join teaching_progress tp on tp.module_id = m.id and tp.assignment_id = v_assignment
        left join module_progress mp on mp.module_id = m.id and mp.student_id = auth.uid()
        where m.unit_id = u.id), '[]'::jsonb)) order by u.position)
      from units u where u.subject_id = s.id), '[]'::jsonb))
    from subjects s where s.id = p_subject);
end $$;

create function public.get_module(p_module uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.can_read_subject(app.module_subject(p_module)) then perform app.fail('Module not found'); end if;
  return (select jsonb_build_object(
    'id', m.id, 'title', m.title, 'summary', m.summary, 'unit', u.title,
    'subject_id', s.id, 'subject', s.name,
    'materials', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title,
        'body_md', l.body_md, 'file_path', l.file_path) order by l.position)
      from learning_materials l where l.module_id = m.id), '[]'::jsonb),
    'problems', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title,
        'difficulty', p.difficulty) order by p.title)
      from coding_problems p where p.module_id = m.id and p.is_active), '[]'::jsonb))
    from modules m join units u on u.id = m.unit_id join subjects s on s.id = u.subject_id
    where m.id = p_module);
end $$;

create function public.coding_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('student');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'difficulty', p.difficulty, 'category', p.category, 'topic', p.topic,
      'attempts', (select count(*) from coding_submissions s where s.problem_id = p.id and s.student_id = auth.uid()),
      'solved', exists (select 1 from coding_submissions s where s.problem_id = p.id
                        and s.student_id = auth.uid() and s.passed = s.total)
    ) order by p.category, p.difficulty, p.title)
    from coding_problems p
    where p.is_active and (p.category <> 'course' or app.can_read_subject(app.module_subject(p.module_id)))), '[]'::jsonb);
end $$;

-- ── Shared live view (student in the class, or the owning teacher) ─────────
create function public.session_view(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (app.in_session(p_session) or app.owns_session(p_session)) then perform app.fail('Session not found'); end if;
  return (select jsonb_build_object(
    'id', cs.id,
    'status', case when cs.started_at < now() - app.session_ttl() then 'ended' else cs.status::text end,
    'assignment_id', cs.assignment_id, 'started_at', cs.started_at,
    'subject', s.name, 'subject_id', s.id, 'section', app.section_label(ta.section_id),
    'teacher', app.full_name(ta.teacher_id),
    'unit', u.title, 'module_id', m.id, 'module', m.title,
    'focus_monitoring', cs.focus_monitoring, 'material_id', cs.material_id,
    'module_completed', exists (select 1 from teaching_progress
        where assignment_id = cs.assignment_id and module_id = m.id and status = 'completed'),
    'materials', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title,
        'body_md', l.body_md, 'file_path', l.file_path) order by l.position)
      from learning_materials l where l.module_id = m.id), '[]'::jsonb),
    'activity', (select jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'status', a.status,
        'coding_problem_id', a.coding_problem_id, 'show_feedback', a.show_feedback)
      from activities a where a.session_id = cs.id and a.module_id = cs.module_id
      order by a.launched_at desc limit 1))
    from classroom_sessions cs
    join teacher_assignments ta on ta.id = cs.assignment_id
    join subjects s on s.id = ta.subject_id
    join modules m on m.id = cs.module_id join units u on u.id = m.unit_id
    where cs.id = p_session);
end $$;

-- ── Teacher ────────────────────────────────────────────────────────────────
create function public.teacher_classes() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('teacher');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'assignment_id', ta.id, 'section', app.section_label(ta.section_id),
      'semester', app.section_semester(ta.section_id),
      'subject_id', s.id, 'subject', s.name, 'code', s.code,
      'students', (select count(*) from class_enrollments e join profiles p on p.id = e.student_id and p.is_active
                   where e.section_id = ta.section_id and e.is_active),
      'total_modules', (select count(*) from modules m join units u on u.id = m.unit_id where u.subject_id = s.id),
      'completed_modules', (select count(*) from teaching_progress where assignment_id = ta.id and status = 'completed'),
      'sessions', (select count(*) from classroom_sessions where assignment_id = ta.id),
      'avg_percent', (select app.percent(sum(ap.score), sum(ap.max_score)) from activity_participants ap
          join activities a on a.id = ap.activity_id join classroom_sessions cs on cs.id = a.session_id
          where cs.assignment_id = ta.id and ap.status = 'submitted'),
      'live_session_id', (select id from classroom_sessions where assignment_id = ta.id and status = 'live'
                          and started_at > now() - app.session_ttl())
    ) order by app.section_label(ta.section_id), s.name)
    from teacher_assignments ta join subjects s on s.id = ta.subject_id
    where ta.teacher_id = auth.uid() and ta.is_active), '[]'::jsonb);
end $$;

create function app.session_summaries(p_assignment uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.row order by x.started_at desc), '[]'::jsonb) from (
    select cs.started_at, jsonb_build_object(
      'id', cs.id, 'status', cs.status, 'started_at', cs.started_at, 'ended_at', cs.ended_at,
      'section', app.section_label(ta.section_id), 'subject', s.name,
      'modules', (select coalesce(string_agg(m.title, ', ' order by sm.started_at), '')
                  from session_modules sm join modules m on m.id = sm.module_id where sm.session_id = cs.id),
      'participants', (select count(*) from session_participants where session_id = cs.id),
      'activities', (select count(*) from activities where session_id = cs.id)) as row
    from classroom_sessions cs
    join teacher_assignments ta on ta.id = cs.assignment_id join subjects s on s.id = ta.subject_id
    where (p_assignment is null and ta.teacher_id = auth.uid()) or cs.assignment_id = p_assignment
    order by cs.started_at desc limit p_limit) x
$$;

create function public.teacher_sessions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('teacher');
  return app.session_summaries(null, 30);
end $$;

create function public.assignment_detail(p_assignment uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_section uuid; v_subject uuid;
begin
  if not app.owns_assignment(p_assignment) then perform app.fail('Class not found'); end if;
  select section_id, subject_id into v_section, v_subject from teacher_assignments where id = p_assignment;
  return jsonb_build_object(
    'assignment_id', p_assignment, 'section', app.section_label(v_section),
    'semester', app.section_semester(v_section),
    'subject', (select name from subjects where id = v_subject),
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'roll_no', sp.roll_no,
        'attended', (select count(*) from session_participants x join classroom_sessions cs on cs.id = x.session_id
                     where cs.assignment_id = p_assignment and x.student_id = p.id),
        'assigned', t.assigned, 'submitted', t.submitted, 'percent', app.percent(t.score, t.max_score)
      ) order by sp.roll_no)
      from class_enrollments e
      join profiles p on p.id = e.student_id and p.is_active
      join student_profiles sp on sp.user_id = p.id
      cross join lateral (
        select count(*) as assigned, count(*) filter (where ap.status = 'submitted') as submitted,
          sum(ap.score) filter (where ap.status = 'submitted') as score,
          sum(ap.max_score) filter (where ap.status = 'submitted') as max_score
        from activity_participants ap join activities a on a.id = ap.activity_id
        join classroom_sessions cs on cs.id = a.session_id
        where cs.assignment_id = p_assignment and ap.student_id = p.id) t
      where e.section_id = v_section and e.is_active), '[]'::jsonb),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'position', u.position, 'title', u.title,
        'modules', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'position', m.position,
            'title', m.title, 'summary', m.summary, 'status', coalesce(tp.status, 'pending'), 'completed_at', tp.completed_at,
            'problems', (select coalesce(jsonb_agg(jsonb_build_object('id', cp.id, 'title', cp.title)), '[]'::jsonb)
                         from coding_problems cp where cp.module_id = m.id and cp.is_active)
          ) order by m.position)
          from modules m left join teaching_progress tp on tp.module_id = m.id and tp.assignment_id = p_assignment
          where m.unit_id = u.id), '[]'::jsonb)) order by u.position)
      from units u where u.subject_id = v_subject), '[]'::jsonb),
    'sessions', app.session_summaries(p_assignment, 50));
end $$;

create function public.live_monitor(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_section uuid; v_activity activities;
begin
  if not app.owns_session(p_session) then perform app.fail('Session not found'); end if;
  select ta.section_id into v_section from classroom_sessions cs
  join teacher_assignments ta on ta.id = cs.assignment_id where cs.id = p_session;
  select * into v_activity from activities where session_id = p_session order by launched_at desc limit 1;
  return jsonb_build_object(
    'activity', case when v_activity.id is not null then (
      select jsonb_build_object('id', v_activity.id, 'title', v_activity.title, 'kind', v_activity.kind,
        'status', v_activity.status,
        'not_started', count(*) filter (where status = 'not_started'),
        'in_progress', count(*) filter (where status = 'in_progress'),
        'submitted', count(*) filter (where status = 'submitted'),
        'avg_percent', app.percent(sum(score) filter (where status = 'submitted'),
                                   sum(max_score) filter (where status = 'submitted')))
      from activity_participants where activity_id = v_activity.id) end,
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'roll_no', sp.roll_no,
        'joined', x.student_id is not null,
        'online', coalesce(x.last_seen_at > now() - interval '45 seconds', false),
        'focused', x.is_focused, 'focus_changes', coalesce(x.focus_changes, 0),
        'slide', (select l.position || '. ' || l.title from learning_materials l
                  join classroom_sessions cs on cs.id = p_session and cs.module_id = l.module_id
                  where l.id = x.current_material),
        'question', x.current_question,
        'answers', (select coalesce(jsonb_agg(coalesce(a.selected <> '{}' or a.text_answer <> '', false) order by q.position), '[]'::jsonb)
                    from session_questions q left join student_answers a on a.session_question_id = q.id
                    where q.activity_id = v_activity.id and q.student_id = p.id),
        'status', ap.status, 'score', ap.score, 'max_score', ap.max_score,
        'answered', (select count(*) from student_answers a join session_questions q on q.id = a.session_question_id
                     where q.activity_id = v_activity.id and q.student_id = p.id
                       and (a.selected <> '{}' or a.text_answer <> '')),
        'questions', (select count(*) from session_questions q
                      where q.activity_id = v_activity.id and q.student_id = p.id)
      ) order by sp.roll_no)
      from class_enrollments e
      join profiles p on p.id = e.student_id and p.is_active
      join student_profiles sp on sp.user_id = p.id
      left join session_participants x on x.session_id = p_session and x.student_id = p.id
      left join activity_participants ap on ap.activity_id = v_activity.id and ap.student_id = p.id
      where e.section_id = v_section and e.is_active), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', app.full_name(l.student_id),
        'event', l.event, 'at', l.occurred_at) order by l.id desc)
      from (select * from student_activity_logs where session_id = p_session order by id desc limit 40) l), '[]'::jsonb));
end $$;

create function public.session_report(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.owns_session(p_session) then perform app.fail('Session not found'); end if;
  return jsonb_build_object(
    'activities', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'title', a.title, 'kind', a.kind, 'status', a.status, 'module', m.title,
        'launched_at', a.launched_at,
        'students', (select count(*) from activity_participants where activity_id = a.id),
        'submitted', (select count(*) from activity_participants where activity_id = a.id and status = 'submitted'),
        'avg_percent', (select app.percent(sum(score), sum(max_score)) from activity_participants
                        where activity_id = a.id and status = 'submitted')
      ) order by a.launched_at)
      from activities a join modules m on m.id = a.module_id where a.session_id = p_session), '[]'::jsonb));
end $$;

create function public.activity_report(p_activity uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.owns_activity(p_activity) then perform app.fail('Activity not found'); end if;
  return jsonb_build_object(
    'questions', coalesce((select jsonb_agg(x.row order by x.difficulty, x.prompt) from (
      select q.difficulty, min(v.prompt) as prompt, jsonb_build_object(
        'question_id', q.id, 'prompt', min(v.prompt), 'topic', q.topic, 'type', q.type, 'difficulty', q.difficulty,
        'assigned', count(*),
        'answered', count(a.session_question_id),
        'correct', count(*) filter (where a.is_correct),
        'graded', count(a.is_correct)) as row
      from session_questions sq join questions q on q.id = sq.question_id
      join question_variants v on v.id = sq.variant_id
      left join student_answers a on a.session_question_id = sq.id
      where sq.activity_id = p_activity group by q.id) x), '[]'::jsonb),
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'id', ap.student_id, 'name', app.full_name(ap.student_id), 'roll_no', sp.roll_no,
        'status', ap.status, 'score', ap.score, 'max_score', ap.max_score) order by sp.roll_no)
      from activity_participants ap join student_profiles sp on sp.user_id = ap.student_id
      where ap.activity_id = p_activity), '[]'::jsonb));
end $$;

create function public.student_work(p_activity uuid, p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.owns_activity(p_activity) then perform app.fail('Activity not found'); end if;
  return jsonb_build_object(
    'name', app.full_name(p_student),
    'answers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', sq.id, 'prompt', v.prompt, 'type', q.type, 'marks', sq.marks,
        'response', case when q.type = 'short' then coalesce(a.text_answer, '')
          else coalesce((select string_agg(v.options[i + 1], ', ') from unnest(a.selected) i), '') end,
        'expected', case when q.type = 'short' then array_to_string(k.accepted_answers, ' / ')
          else (select string_agg(v.options[i + 1], ', ') from unnest(k.correct_options) i) end,
        'answered', a.session_question_id is not null, 'score', a.score, 'overridden', a.graded_by is not null
      ) order by sq.position)
      from session_questions sq join questions q on q.id = sq.question_id
      join question_variants v on v.id = sq.variant_id join question_keys k on k.variant_id = v.id
      left join student_answers a on a.session_question_id = sq.id
      where sq.activity_id = p_activity and sq.student_id = p_student), '[]'::jsonb),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'language', s.language, 'source', s.source, 'passed', s.passed, 'total', s.total,
        'score', s.score, 'reviewed', s.reviewed_by is not null, 'created_at', s.created_at) order by s.created_at desc)
      from coding_submissions s where s.activity_id = p_activity and s.student_id = p_student), '[]'::jsonb));
end $$;

create function public.teacher_analytics(
  p_assignment uuid default null, p_unit uuid default null, p_module uuid default null,
  p_session uuid default null, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('teacher');
  return (
    with acts as (
      select a.*, ta.id as assignment_id, app.section_label(ta.section_id) as section
      from activities a
      join classroom_sessions cs on cs.id = a.session_id
      join teacher_assignments ta on ta.id = cs.assignment_id and ta.teacher_id = auth.uid() and ta.is_active
      join modules m on m.id = a.module_id
      where (p_assignment is null or ta.id = p_assignment)
        and (p_unit is null or m.unit_id = p_unit)
        and (p_module is null or a.module_id = p_module)
        and (p_session is null or a.session_id = p_session)
        and (p_from is null or a.launched_at >= p_from)
        and (p_to is null or a.launched_at < p_to + 1)),
    parts as (select acts.assignment_id, ap.* from acts join activity_participants ap on ap.activity_id = acts.id)
    select jsonb_build_object(
      'activities', coalesce((select jsonb_agg(jsonb_build_object(
          'id', a.id, 'session_id', a.session_id, 'title', a.title, 'kind', a.kind, 'section', a.section,
          'module', m.title, 'launched_at', a.launched_at,
          'students', (select count(*) from parts p where p.activity_id = a.id),
          'submitted', (select count(*) from parts p where p.activity_id = a.id and p.status = 'submitted'),
          'avg_percent', (select app.percent(sum(score), sum(max_score)) from parts p
                          where p.activity_id = a.id and p.status = 'submitted')
        ) order by a.launched_at) from acts a join modules m on m.id = a.module_id), '[]'::jsonb),
      'students', coalesce((select jsonb_agg(jsonb_build_object(
          'id', t.student_id, 'name', app.full_name(t.student_id), 'roll_no', sp.roll_no,
          'assigned', t.assigned, 'submitted', t.submitted, 'percent', t.percent) order by sp.roll_no)
        from (select student_id, count(*) as assigned, count(*) filter (where status = 'submitted') as submitted,
                app.percent(sum(score) filter (where status = 'submitted'),
                            sum(max_score) filter (where status = 'submitted')) as percent
              from parts group by student_id) t
        join student_profiles sp on sp.user_id = t.student_id), '[]'::jsonb),
      'avg_percent', (select app.percent(sum(score), sum(max_score)) from parts where status = 'submitted'),
      'submission_rate', (select app.percent(count(*) filter (where status = 'submitted'), count(*)) from parts)));
end $$;
