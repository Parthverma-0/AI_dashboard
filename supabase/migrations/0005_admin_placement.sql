-- Administration, provisioning, audit and placement preparation.

create function public.admin_sections() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('admin');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'class_id', c.id, 'label', c.code || '-' || s.name, 'semester', sm.number,
      'year_label', y.label, 'department_id', c.department_id,
      'students', (select count(*) from class_enrollments e where e.section_id = s.id and e.is_active)
    ) order by c.code, sm.number, s.name)
    from sections s join classes c on c.id = s.class_id join semesters sm on sm.id = c.semester_id
    join academic_years y on y.id = sm.academic_year_id), '[]'::jsonb);
end $$;

create function public.admin_students(p_search text default '', p_section uuid default null,
  p_limit int default 25, p_offset int default 0, p_sort text default 'roll_no')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('admin');
  return (
    with f as (
      select p.id, p.full_name, p.email, p.is_active, sp.roll_no, sp.department_id, d.code as department, e.section_id
      from profiles p join student_profiles sp on sp.user_id = p.id
      join departments d on d.id = sp.department_id
      left join class_enrollments e on e.student_id = p.id and e.is_active
      where (p_section is null or e.section_id = p_section)
        and (coalesce(p_search, '') = '' or p.full_name ilike '%' || p_search || '%'
             or sp.roll_no ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%')),
    page as (
      select * from f
      order by case when p_sort = 'name' then full_name else roll_no end, id
      limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0))
    select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'email', email, 'is_active', is_active,
        'roll_no', roll_no, 'department_id', department_id, 'department', department, 'section_id', section_id,
        'section', app.section_label(section_id), 'semester', app.section_semester(section_id))
        order by case when p_sort = 'name' then full_name else roll_no end, id)
      from page), '[]'::jsonb)));
end $$;

create function public.admin_teachers(p_search text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('admin');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'email', p.email, 'is_active', p.is_active,
      'employee_id', tp.employee_id, 'department_id', tp.department_id, 'department', d.code,
      'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', ta.id,
          'section', app.section_label(ta.section_id), 'subject', s.name,
          'sessions', (select count(*) from classroom_sessions where assignment_id = ta.id),
          'completed_modules', (select count(*) from teaching_progress where assignment_id = ta.id and status = 'completed'),
          'total_modules', (select count(*) from modules m join units u on u.id = m.unit_id where u.subject_id = s.id),
          'avg_percent', (select app.percent(sum(ap.score), sum(ap.max_score)) from activity_participants ap
              join activities a on a.id = ap.activity_id join classroom_sessions cs on cs.id = a.session_id
              where cs.assignment_id = ta.id and ap.status = 'submitted')
        ) order by app.section_label(ta.section_id), s.name)
        from teacher_assignments ta join subjects s on s.id = ta.subject_id
        where ta.teacher_id = p.id and ta.is_active), '[]'::jsonb)
    ) order by p.full_name)
    from profiles p join teacher_profiles tp on tp.user_id = p.id join departments d on d.id = tp.department_id
    where coalesce(p_search, '') = '' or p.full_name ilike '%' || p_search || '%'
       or tp.employee_id ilike '%' || p_search || '%'), '[]'::jsonb);
end $$;

-- Aggregates only: administrators do not read individual answers or source code.
create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('admin');
  return jsonb_build_object(
    'students', (select count(*) from profiles where role = 'student' and is_active),
    'teachers', (select count(*) from profiles where role = 'teacher' and is_active),
    'departments', (select count(*) from departments),
    'classes', (select count(*) from sections),
    'live_sessions', (select count(*) from classroom_sessions where status = 'live' and started_at > now() - app.session_ttl()),
    'sessions_total', (select count(*) from classroom_sessions),
    'engagement', (select app.percent(count(*) filter (where status = 'submitted'), count(*)) from activity_participants),
    'completed_modules', (select count(*) from teaching_progress where status = 'completed'),
    'planned_modules', (select count(*) from teacher_assignments ta join units u on u.subject_id = ta.subject_id
                        join modules m on m.unit_id = u.id where ta.is_active),
    'placement', jsonb_build_object(
      'attempts', (select count(*) from placement_attempts where submitted_at is not null),
      'students', (select count(distinct student_id) from placement_attempts),
      'avg_percent', (select app.percent(sum(score), sum(max_score)) from placement_attempts where submitted_at is not null),
      'coding_solved', (select count(distinct (student_id, problem_id)) from coding_submissions where passed = total)),
    'daily_sessions', (select jsonb_agg(jsonb_build_object('day', d::date,
          'sessions', (select count(*) from classroom_sessions where started_at >= d and started_at < d + interval '1 day'))
          order by d)
        from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d),
    'by_department', coalesce((select jsonb_agg(jsonb_build_object(
          'id', d.id, 'code', d.code, 'name', d.name,
          'students', (select count(*) from student_profiles where department_id = d.id),
          'teachers', (select count(*) from teacher_profiles where department_id = d.id),
          'avg_percent', (select app.percent(sum(ap.score), sum(ap.max_score)) from activity_participants ap
              join student_profiles sp on sp.user_id = ap.student_id
              where sp.department_id = d.id and ap.status = 'submitted')
        ) order by d.code) from departments d), '[]'::jsonb),
    'by_class', coalesce((select jsonb_agg(jsonb_build_object(
          'assignment_id', ta.id, 'section', app.section_label(ta.section_id), 'subject', s.name,
          'teacher', app.full_name(ta.teacher_id),
          'sessions', (select count(*) from classroom_sessions where assignment_id = ta.id),
          'completed', (select count(*) from teaching_progress where assignment_id = ta.id and status = 'completed'),
          'total', (select count(*) from modules m join units u on u.id = m.unit_id where u.subject_id = s.id),
          'avg_percent', (select app.percent(sum(ap.score), sum(ap.max_score)) from activity_participants ap
              join activities a on a.id = ap.activity_id join classroom_sessions cs on cs.id = a.session_id
              where cs.assignment_id = ta.id and ap.status = 'submitted')
        ) order by app.section_label(ta.section_id), s.name)
        from teacher_assignments ta join subjects s on s.id = ta.subject_id where ta.is_active), '[]'::jsonb),
    'recent_sessions', coalesce((select jsonb_agg(x.row order by x.started_at desc) from (
        select cs.started_at, jsonb_build_object('id', cs.id, 'status', cs.status, 'started_at', cs.started_at,
          'teacher', app.full_name(ta.teacher_id), 'section', app.section_label(ta.section_id), 'subject', s.name,
          'module', m.title,
          'participants', (select count(*) from session_participants where session_id = cs.id)) as row
        from classroom_sessions cs join teacher_assignments ta on ta.id = cs.assignment_id
        join subjects s on s.id = ta.subject_id join modules m on m.id = cs.module_id
        order by cs.started_at desc limit 20) x), '[]'::jsonb));
end $$;

create function public.admin_student_progress(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('admin');
  return jsonb_build_object(
    'name', app.full_name(p_student),
    'sessions_attended', (select count(*) from session_participants where student_id = p_student),
    'coding_solved', (select count(distinct problem_id) from coding_submissions where student_id = p_student and passed = total),
    'placement_attempts', (select count(*) from placement_attempts where student_id = p_student and submitted_at is not null),
    'subjects', coalesce((select jsonb_agg(x.row order by x.name) from (
        select s.name, jsonb_build_object('subject', s.name,
          'assigned', count(*), 'submitted', count(*) filter (where ap.status = 'submitted'),
          'percent', app.percent(sum(ap.score) filter (where ap.status = 'submitted'),
                                 sum(ap.max_score) filter (where ap.status = 'submitted'))) as row
        from activity_participants ap join activities a on a.id = ap.activity_id
        join classroom_sessions cs on cs.id = a.session_id join teacher_assignments ta on ta.id = cs.assignment_id
        join subjects s on s.id = ta.subject_id where ap.student_id = p_student group by s.id, s.name) x), '[]'::jsonb));
end $$;

-- Called only by the server (service role) after it has created the auth user.
create function public.admin_provision_user(
  p_actor uuid, p_user uuid, p_role public.user_role, p_full_name text, p_email text,
  p_identifier text, p_department uuid, p_section uuid default null, p_must_change boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_actor is not null and not exists (select 1 from profiles where id = p_actor and role = 'admin' and is_active) then
    perform app.fail('Administrator access required');
  end if;
  insert into profiles (id, role, full_name, email, must_change_password)
  values (p_user, p_role, trim(p_full_name), lower(trim(p_email)), p_must_change);

  if p_role = 'student' then
    insert into student_profiles (user_id, roll_no, department_id) values (p_user, trim(p_identifier), p_department);
    if p_section is not null then
      insert into class_enrollments (student_id, section_id) values (p_user, p_section);
    end if;
  elsif p_role = 'teacher' then
    insert into teacher_profiles (user_id, employee_id, department_id) values (p_user, trim(p_identifier), p_department);
    perform app.notify(a.id, 'new_teacher', 'New teacher account', trim(p_full_name), '/admin/teachers', 'teacher:' || p_user)
    from profiles a where a.role = 'admin' and a.is_active;
  else
    insert into admin_profiles (user_id) values (p_user);
  end if;
  insert into audit_logs (actor_id, action, entity, entity_id, details)
  values (p_actor, 'create_user', 'profiles', p_user::text, jsonb_build_object('role', p_role, 'email', lower(p_email)));
end $$;

create function public.admin_record_import(p_actor uuid, p_created int, p_failed int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.notify(a.id, 'import', 'Student import finished',
    p_created || ' created, ' || p_failed || ' failed', '/admin/students', null)
  from profiles a where a.role = 'admin' and a.is_active;
  insert into audit_logs (actor_id, action, entity, details)
  values (p_actor, 'import_students', 'profiles', jsonb_build_object('created', p_created, 'failed', p_failed));
end $$;

create function public.admin_set_enrollment(p_student uuid, p_section uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform app.require_role('admin');
  update class_enrollments set is_active = false
  where student_id = p_student and is_active and section_id is distinct from p_section;
  if p_section is not null then
    insert into class_enrollments (student_id, section_id) values (p_student, p_section)
    on conflict (student_id, section_id) do update set is_active = true;
  end if;
end $$;

create function app.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if app.my_role() = 'admin' then
    insert into audit_logs (actor_id, action, entity, entity_id)
    values (auth.uid(), lower(tg_op), tg_table_name,
            coalesce(v_row->>'id', v_row->>'user_id', v_row->>'variant_id', v_row->>'class_id'));
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['departments','academic_years','semesters','classes','sections','subjects','class_subjects',
    'class_enrollments','teacher_assignments','units','modules','learning_materials','question_banks','questions',
    'question_variants','question_keys','coding_problems','coding_test_cases','placement_tracks',
    'placement_assessments','profiles','student_profiles','teacher_profiles'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
      for each row execute function app.audit()', t);
  end loop;
end $$;

-- ── Placement preparation ──────────────────────────────────────────────────
create function app.placement_available(p_category text) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from questions q join question_banks b on b.id = q.bank_id
  where b.kind = 'placement' and b.category = p_category and q.is_active
    and exists (select 1 from question_variants v join question_keys k on k.variant_id = v.id where v.question_id = q.id)
$$;

create function app.add_attempt_questions(p_attempt uuid, p_category text, p_count int) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_position int; v_student uuid;
begin
  select student_id into v_student from placement_attempts where id = p_attempt;
  select coalesce(max(position), 0) into v_position from placement_attempt_questions where attempt_id = p_attempt;
  -- Questions this student has seen least come first.
  for r in
    select q.id as question_id, v.id as variant_id, coalesce(array_length(v.options, 1), 0) as n
    from questions q join question_banks b on b.id = q.bank_id and b.kind = 'placement' and b.category = p_category
    cross join lateral (select qv.id, qv.options from question_variants qv join question_keys k on k.variant_id = qv.id
                        where qv.question_id = q.id order by random() limit 1) v
    where q.is_active
    order by (select count(*) from placement_attempt_questions aq join placement_attempts a on a.id = aq.attempt_id
              where a.student_id = v_student and aq.question_id = q.id), random()
    limit p_count
  loop
    v_position := v_position + 1;
    insert into placement_attempt_questions (attempt_id, question_id, variant_id, position, option_order)
    values (p_attempt, r.question_id, r.variant_id, v_position,
            array(select g from generate_series(0, r.n - 1) g order by random()));
  end loop;
  update placement_attempts set max_score = v_position where id = p_attempt;
end $$;

create function public.start_practice(p_category text, p_count int default 5) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform app.require_role('student');
  if app.placement_available(p_category) = 0 then perform app.fail('No questions are available in this category yet'); end if;
  insert into placement_attempts (student_id, category, expires_at)
  values (auth.uid(), p_category, now() + interval '2 hours') returning id into v_id;
  perform app.add_attempt_questions(v_id, p_category, least(greatest(p_count, 1), 25));
  return v_id;
end $$;

create function public.start_assessment(p_assessment uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a placement_assessments; v_id uuid; r record;
begin
  perform app.require_role('student');
  select * into a from placement_assessments where id = p_assessment and is_active;
  if not found then perform app.fail('Assessment not found'); end if;
  select id into v_id from placement_attempts
  where student_id = auth.uid() and assessment_id = p_assessment and submitted_at is null and expires_at > now();
  if found then return v_id; end if;  -- resume, do not reshuffle

  for r in select * from (values ('aptitude', a.aptitude_count), ('logical', a.logical_count),
      ('quantitative', a.quantitative_count), ('technical', a.technical_count)) x(category, wanted) loop
    if r.wanted > app.placement_available(r.category) then
      perform app.fail(format('This assessment needs %s %s questions but the bank has %s',
        r.wanted, r.category, app.placement_available(r.category)));
    end if;
  end loop;
  insert into placement_attempts (student_id, assessment_id, expires_at)
  values (auth.uid(), p_assessment, now() + make_interval(mins => a.duration_minutes)) returning id into v_id;
  perform app.add_attempt_questions(v_id, 'aptitude', a.aptitude_count);
  perform app.add_attempt_questions(v_id, 'logical', a.logical_count);
  perform app.add_attempt_questions(v_id, 'quantitative', a.quantitative_count);
  perform app.add_attempt_questions(v_id, 'technical', a.technical_count);
  return v_id;
end $$;

create function public.get_attempt(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a placement_attempts; v_done boolean;
begin
  select * into a from placement_attempts where id = p_attempt and student_id = auth.uid();
  if not found then perform app.fail('Attempt not found'); end if;
  v_done := a.submitted_at is not null;
  return jsonb_build_object(
    'id', a.id, 'title', coalesce((select title from placement_assessments where id = a.assessment_id),
                                   initcap(a.category) || ' practice'),
    'expires_at', a.expires_at, 'server_time', now(), 'submitted', v_done,
    'score', a.score, 'max_score', a.max_score,
    'questions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', aq.id, 'position', aq.position, 'type', q.type, 'difficulty', q.difficulty, 'marks', 1, 'prompt', v.prompt,
        'options', coalesce((select jsonb_agg(jsonb_build_object('key', o.idx, 'text', v.options[o.idx + 1]) order by o.ord)
                             from unnest(aq.option_order) with ordinality o(idx, ord)), '[]'::jsonb),
        'selected', to_jsonb(aq.selected), 'text_answer', aq.text_answer,
        'feedback', case when v_done then jsonb_build_object('is_correct', coalesce(aq.is_correct, false),
            'score', case when aq.is_correct then 1 else 0 end, 'correct_options', k.correct_options,
            'accepted_answers', k.accepted_answers, 'explanation', k.explanation) end
      ) order by aq.position)
      from placement_attempt_questions aq join questions q on q.id = aq.question_id
      join question_variants v on v.id = aq.variant_id join question_keys k on k.variant_id = v.id
      where aq.attempt_id = a.id), '[]'::jsonb));
end $$;

create function public.save_placement_answer(p_question uuid, p_selected int[], p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update placement_attempt_questions aq set selected = coalesce(p_selected, '{}'), text_answer = coalesce(p_text, '')
  from placement_attempts a
  where aq.id = p_question and a.id = aq.attempt_id and a.student_id = auth.uid()
    and a.submitted_at is null and a.expires_at + interval '5 seconds' > now();
  if not found then perform app.fail('This attempt is closed'); end if;
end $$;

create function public.submit_attempt(p_attempt uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from placement_attempts where id = p_attempt and student_id = auth.uid() and submitted_at is null for update;
  if not found then return; end if;
  update placement_attempt_questions aq
  set is_correct = app.is_correct(q.type, aq.variant_id, aq.selected, aq.text_answer)
  from questions q where q.id = aq.question_id and aq.attempt_id = p_attempt;
  update placement_attempts set submitted_at = now(),
    score = (select count(*) from placement_attempt_questions where attempt_id = p_attempt and is_correct)
  where id = p_attempt;
end $$;

create function public.placement_home() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app.require_role('student');
  return jsonb_build_object(
    'categories', (select jsonb_agg(jsonb_build_object('category', c,
          'available', app.placement_available(c),
          'attempted', t.attempted, 'correct', t.correct) order by c)
        from unnest(array['aptitude','logical','quantitative','technical']) c
        cross join lateral (
          select count(*) as attempted, count(*) filter (where aq.is_correct) as correct
          from placement_attempt_questions aq join placement_attempts a on a.id = aq.attempt_id
          join questions q on q.id = aq.question_id join question_banks b on b.id = q.bank_id
          where a.student_id = auth.uid() and a.submitted_at is not null and b.category = c) t),
    'topics', coalesce((select jsonb_agg(x.row order by x.percent) from (
        select app.percent(count(*) filter (where aq.is_correct), count(*)) as percent,
          jsonb_build_object('topic', q.topic, 'attempted', count(*),
            'percent', app.percent(count(*) filter (where aq.is_correct), count(*))) as row
        from placement_attempt_questions aq join placement_attempts a on a.id = aq.attempt_id
        join questions q on q.id = aq.question_id
        where a.student_id = auth.uid() and a.submitted_at is not null and q.topic <> ''
        group by q.topic) x), '[]'::jsonb),
    'difficulty', (select jsonb_agg(jsonb_build_object('difficulty', d,
          'solved', (select count(distinct s.problem_id) from coding_submissions s join coding_problems p on p.id = s.problem_id
                     where s.student_id = auth.uid() and p.difficulty = d and s.passed = s.total),
          'attempted', (select count(distinct s.problem_id) from coding_submissions s join coding_problems p on p.id = s.problem_id
                     where s.student_id = auth.uid() and p.difficulty = d)) order by d)
        from unnest(enum_range(null::difficulty)) d),
    'tracks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'company', t.company,
          'guide_md', t.guide_md,
          'assessments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title,
              'duration_minutes', a.duration_minutes,
              'questions', a.aptitude_count + a.logical_count + a.quantitative_count + a.technical_count,
              'best_percent', (select max(app.percent(score, max_score)) from placement_attempts
                  where student_id = auth.uid() and assessment_id = a.id and submitted_at is not null))
              order by a.title)
            from placement_assessments a where a.track_id = t.id and a.is_active), '[]'::jsonb)) order by t.name)
        from placement_tracks t where t.is_active), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(x.row order by x.started_at desc) from (
        select a.started_at, jsonb_build_object('id', a.id,
          'title', coalesce(pa.title, initcap(a.category) || ' practice'), 'started_at', a.started_at,
          'submitted', a.submitted_at is not null, 'percent', app.percent(a.score, a.max_score)) as row
        from placement_attempts a left join placement_assessments pa on pa.id = a.assessment_id
        where a.student_id = auth.uid() order by a.started_at desc limit 20) x), '[]'::jsonb));
end $$;
