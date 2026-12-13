-- Core relational schema. Security (RLS, grants) is in 0002.

create type public.user_role as enum ('student', 'teacher', 'admin');
create type public.difficulty as enum ('easy', 'medium', 'hard');
create type public.question_type as enum ('mcq', 'msq', 'short');
create type public.session_status as enum ('live', 'ended');
create type public.activity_kind as enum ('quiz', 'coding');
create type public.activity_status as enum ('active', 'paused', 'ended');
create type public.participation_status as enum ('not_started', 'in_progress', 'submitted');

-- ── Institution ────────────────────────────────────────────────────────────
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9&-]{2,12}$'),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  label text not null unique,
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on),
  is_current boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.semesters (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years on delete restrict,
  number int not null check (number between 1 and 12),
  created_at timestamptz not null default now(),
  unique (academic_year_id, number)
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments on delete restrict,
  semester_id uuid not null references public.semesters on delete restrict,
  code text not null check (length(trim(code)) > 0),
  created_at timestamptz not null default now(),
  unique (semester_id, code)
);

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes on delete restrict,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now(),
  unique (class_id, name)
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments on delete restrict,
  code text not null unique,
  name text not null,
  semester_number int not null check (semester_number between 1 and 12),
  created_at timestamptz not null default now()
);

create table public.class_subjects (
  class_id uuid not null references public.classes on delete cascade,
  subject_id uuid not null references public.subjects on delete cascade,
  primary key (class_id, subject_id)
);

-- ── People ─────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role public.user_role not null,
  full_name text not null check (length(trim(full_name)) > 0),
  email text not null unique,
  is_active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.student_profiles (
  user_id uuid primary key references public.profiles on delete cascade,
  roll_no text not null unique,
  department_id uuid not null references public.departments on delete restrict
);

create table public.teacher_profiles (
  user_id uuid primary key references public.profiles on delete cascade,
  employee_id text not null unique,
  department_id uuid not null references public.departments on delete restrict
);

create table public.admin_profiles (
  user_id uuid primary key references public.profiles on delete cascade,
  title text not null default 'Administrator'
);

create table public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles on delete cascade,
  section_id uuid not null references public.sections on delete restrict,
  is_active boolean not null default true,
  enrolled_at timestamptz not null default now(),
  unique (student_id, section_id)
);
create unique index class_enrollments_one_active on public.class_enrollments (student_id) where is_active;
create index class_enrollments_section on public.class_enrollments (section_id) where is_active;

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher_profiles on delete restrict,
  section_id uuid not null references public.sections on delete restrict,
  subject_id uuid not null references public.subjects on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (teacher_id, section_id, subject_id)
);
create unique index teacher_assignments_one_active on public.teacher_assignments (section_id, subject_id) where is_active;
create index teacher_assignments_teacher on public.teacher_assignments (teacher_id);

-- ── Curriculum ─────────────────────────────────────────────────────────────
create table public.units (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects on delete cascade,
  position int not null check (position > 0),
  title text not null,
  created_at timestamptz not null default now()
);
create index units_subject on public.units (subject_id, position);

create table public.modules (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units on delete cascade,
  position int not null check (position > 0),
  title text not null,
  summary text not null default '',
  created_at timestamptz not null default now()
);
create index modules_unit on public.modules (unit_id, position);

create table public.learning_materials (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.modules on delete cascade,
  position int not null check (position > 0),
  title text not null,
  body_md text not null default '',
  file_path text,
  created_at timestamptz not null default now()
);
create index learning_materials_module on public.learning_materials (module_id, position);

-- ── Question bank ──────────────────────────────────────────────────────────
create table public.question_banks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('course', 'placement')),
  subject_id uuid references public.subjects on delete cascade,
  category text check (category in ('aptitude', 'logical', 'quantitative', 'technical')),
  created_at timestamptz not null default now(),
  check ((kind = 'course' and subject_id is not null) or (kind = 'placement' and category is not null))
);

-- A question is one assessable idea; its variants are interchangeable wordings/values.
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references public.question_banks on delete cascade,
  module_id uuid references public.modules on delete cascade,
  type public.question_type not null,
  difficulty public.difficulty not null,
  topic text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index questions_module on public.questions (module_id, difficulty) where is_active;
create index questions_bank on public.questions (bank_id);

create table public.question_variants (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions on delete cascade,
  prompt text not null check (length(trim(prompt)) > 0),
  options text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index question_variants_question on public.question_variants (question_id);

-- Kept apart from the prompt so students can never read it.
create table public.question_keys (
  variant_id uuid primary key references public.question_variants on delete cascade,
  correct_options int[] not null default '{}',  -- zero-based indexes into options
  accepted_answers text[] not null default '{}',
  explanation text not null default ''
);

create table public.coding_problems (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  statement_md text not null,
  difficulty public.difficulty not null,
  category text not null default 'course' check (category in ('course', 'dsa', 'programming')),
  topic text not null default '',
  module_id uuid references public.modules on delete set null,
  starter_javascript text not null default '',
  starter_python text not null default '',
  marks numeric(6,2) not null default 10 check (marks > 0),
  time_limit_ms int not null default 3000 check (time_limit_ms between 500 and 20000),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.coding_test_cases (
  id uuid primary key default gen_random_uuid(),
  problem_id uuid not null references public.coding_problems on delete cascade,
  position int not null,
  stdin text not null default '',
  expected text not null,
  is_hidden boolean not null default false
);
create index coding_test_cases_problem on public.coding_test_cases (problem_id, position);

-- ── Classroom ──────────────────────────────────────────────────────────────
create table public.classroom_sessions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.teacher_assignments on delete restrict,
  module_id uuid not null references public.modules on delete restrict,
  material_id uuid references public.learning_materials on delete set null,
  status public.session_status not null default 'live',
  focus_monitoring boolean not null default true,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index classroom_sessions_one_live on public.classroom_sessions (assignment_id) where status = 'live';
create index classroom_sessions_assignment on public.classroom_sessions (assignment_id, started_at desc);
create index classroom_sessions_started on public.classroom_sessions (started_at desc);

create table public.session_modules (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.classroom_sessions on delete cascade,
  module_id uuid not null references public.modules on delete restrict,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index session_modules_session on public.session_modules (session_id);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.classroom_sessions on delete cascade,
  module_id uuid not null references public.modules on delete restrict,
  kind public.activity_kind not null,
  title text not null,
  status public.activity_status not null default 'active',
  easy_count int not null default 0 check (easy_count >= 0),
  medium_count int not null default 0 check (medium_count >= 0),
  hard_count int not null default 0 check (hard_count >= 0),
  marks_easy numeric(6,2) not null default 1 check (marks_easy > 0),
  marks_medium numeric(6,2) not null default 2 check (marks_medium > 0),
  marks_hard numeric(6,2) not null default 3 check (marks_hard > 0),
  coding_problem_id uuid references public.coding_problems on delete restrict,
  time_limit_seconds int check (time_limit_seconds between 30 and 14400),
  show_feedback boolean not null default true,
  launched_at timestamptz not null default now(),
  paused_at timestamptz,
  paused_seconds int not null default 0,
  ended_at timestamptz,
  check ((kind = 'coding') = (coding_problem_id is not null))
);
create unique index activities_one_open on public.activities (session_id) where status <> 'ended';
create index activities_session on public.activities (session_id, launched_at);

create table public.session_participants (
  session_id uuid not null references public.classroom_sessions on delete cascade,
  student_id uuid not null references public.student_profiles on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  is_focused boolean not null default true,
  focus_changes int not null default 0,
  -- Where the student is inside this class: a lesson slide or an assignment question.
  current_material uuid references public.learning_materials on delete set null,
  current_question int,
  primary key (session_id, student_id)
);
create index session_participants_student on public.session_participants (student_id);

create table public.activity_participants (
  activity_id uuid not null references public.activities on delete cascade,
  student_id uuid not null references public.student_profiles on delete cascade,
  status public.participation_status not null default 'not_started',
  started_at timestamptz,
  submitted_at timestamptz,
  score numeric(8,2),
  max_score numeric(8,2) not null default 0,
  primary key (activity_id, student_id)
);
create index activity_participants_student on public.activity_participants (student_id);

create table public.session_questions (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities on delete cascade,
  student_id uuid not null references public.student_profiles on delete cascade,
  question_id uuid not null references public.questions on delete restrict,
  variant_id uuid not null references public.question_variants on delete restrict,
  position int not null,
  option_order int[] not null default '{}',
  marks numeric(6,2) not null,
  unique (activity_id, student_id, question_id)
);
create index session_questions_student on public.session_questions (student_id, activity_id);
create index session_questions_variant on public.session_questions (activity_id, variant_id);

create table public.student_answers (
  session_question_id uuid primary key references public.session_questions on delete cascade,
  selected int[] not null default '{}',
  text_answer text not null default '' check (length(text_answer) <= 2000),
  is_correct boolean,
  score numeric(6,2),
  graded_by uuid references public.profiles,
  answered_at timestamptz not null default now()
);

create table public.coding_submissions (
  id uuid primary key default gen_random_uuid(),
  problem_id uuid not null references public.coding_problems on delete restrict,
  student_id uuid not null references public.student_profiles on delete cascade,
  activity_id uuid references public.activities on delete cascade,
  language text not null check (language in ('javascript', 'python')),
  source text not null check (length(source) <= 50000),
  passed int not null,
  total int not null,
  score numeric(6,2) not null,
  reviewed_by uuid references public.profiles,
  created_at timestamptz not null default now()
);
create index coding_submissions_student on public.coding_submissions (student_id, created_at desc);
create index coding_submissions_activity on public.coding_submissions (activity_id, student_id);

-- ── Progress, logs, notifications ──────────────────────────────────────────
create table public.teaching_progress (
  assignment_id uuid not null references public.teacher_assignments on delete cascade,
  module_id uuid not null references public.modules on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (assignment_id, module_id)
);

create table public.module_progress (
  student_id uuid not null references public.student_profiles on delete cascade,
  module_id uuid not null references public.modules on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (student_id, module_id)
);

create table public.student_activity_logs (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.classroom_sessions on delete cascade,
  student_id uuid not null references public.student_profiles on delete cascade,
  event text not null check (event in ('joined', 'left_tab', 'returned', 'submitted')),
  occurred_at timestamptz not null default now()
);
create index student_activity_logs_session on public.student_activity_logs (session_id, occurred_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  link text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user on public.notifications (user_id, created_at desc);

-- ── Placement ──────────────────────────────────────────────────────────────
create table public.placement_tracks (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  company text,
  guide_md text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.placement_assessments (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.placement_tracks on delete cascade,
  title text not null,
  duration_minutes int not null check (duration_minutes between 1 and 240),
  aptitude_count int not null default 0 check (aptitude_count >= 0),
  logical_count int not null default 0 check (logical_count >= 0),
  quantitative_count int not null default 0 check (quantitative_count >= 0),
  technical_count int not null default 0 check (technical_count >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (aptitude_count + logical_count + quantitative_count + technical_count > 0)
);

create table public.placement_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles on delete cascade,
  assessment_id uuid references public.placement_assessments on delete cascade,
  category text,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  submitted_at timestamptz,
  score numeric(8,2),
  max_score numeric(8,2) not null default 0
);
create index placement_attempts_student on public.placement_attempts (student_id, started_at desc);

create table public.placement_attempt_questions (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.placement_attempts on delete cascade,
  question_id uuid not null references public.questions on delete restrict,
  variant_id uuid not null references public.question_variants on delete restrict,
  position int not null,
  option_order int[] not null default '{}',
  selected int[] not null default '{}',
  text_answer text not null default '',
  is_correct boolean,
  unique (attempt_id, question_id)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_created on public.audit_logs (created_at desc);
