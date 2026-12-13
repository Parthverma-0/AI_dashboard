# Architecture

A modular monolith: one React application, one Postgres database that owns the business rules, one server function for privileged account work.

```
Browser ── Supabase Auth
   │
   ├── rpc(...)            classroom commands and read models (Postgres functions)
   ├── table CRUD          administrator screens, guarded by RLS
   ├── Realtime broadcast  "something changed" pings on private topics
   ├── Storage             private learning-material attachments
   ├── admin-users         Edge Function: create, import, deactivate, reset
   └── sandbox iframe      student code (never sent anywhere to run)
```

## Why the rules live in the database

Every classroom write is a `security definer` function that checks the caller, so a modified client cannot bypass a rule. Route guards in React are for navigation only. Answer keys and hidden expected outputs are never selectable by students.

## Authorization

- Role comes from `profiles.role`, set only at provisioning and immutable (trigger). Users cannot change it.
- A missing or inactive profile resolves to no role, so every policy fails closed. Public sign-up is disabled, and would grant nothing anyway.
- Internal helpers are in schema `app`, which the API does not expose.
- Functions are not executable by default. `0006` revokes all and grants deliberately. **Any new migration that adds a function must do the same**, because Supabase grants execute to `anon` by default.

| Data | Student | Teacher | Administrator |
| --- | --- | --- | --- |
| Curriculum and material | own class subjects | assigned subjects | all |
| Profiles | self, own teachers | self, own students | all |
| Session, participation, scores | own | own sessions | aggregates, per-student totals |
| Individual answers and source code | own | own sessions | **no access** |
| Question keys | no (feedback after submit) | through review screens | all (authoring) |
| Audit log | no | no | read |

## Data model

```
departments ─< classes >─ semesters >─ academic_years
classes ─< sections ─< class_enrollments >─ student_profiles ─ profiles
classes ─< class_subjects >─ subjects ─< units ─< modules ─< learning_materials
teacher_profiles ─< teacher_assignments (section + subject)
teacher_assignments ─< classroom_sessions ─< session_modules
                    ─< teaching_progress (per module)
classroom_sessions ─< activities ─< activity_participants
                                 ─< session_questions ─ student_answers
                   ─< session_participants, student_activity_logs
question_banks ─< questions ─< question_variants ─ question_keys
coding_problems ─< coding_test_cases, coding_submissions
placement_tracks ─< placement_assessments ─< placement_attempts ─< placement_attempt_questions
notifications, audit_logs, module_progress
```

Names that differ from the brief: `users` is `profiles` (Supabase owns `auth.users`); `admin_profiles` exists; `session_questions` holds each student's assignment.

`teaching_progress` is keyed on `(assignment_id, module_id)`, and an assignment is teacher + section + subject. That is what keeps CSE-A and CSE-B independent. If a class is reassigned to a new teacher, the new assignment starts its own progress record; the old history is retained.

## Individualised assessment

- A **question** is one idea with a type and difficulty; **variants** are interchangeable versions.
- The teacher chooses how many of each difficulty. Every student gets the same counts and the same marks per difficulty, so totals are equal.
- **No two students in one assignment ever see the same question text.** A launch that could not keep this is refused.
- A student never gets the same question twice, and option order is shuffled.
- Assignments are rows, so a refresh shows the same paper.
- Too few questions is an error. So are too few different versions for the class size.

## Realtime

Triggers call `realtime.send` with an empty payload on private topics:

| Topic | Readers | Fired by |
| --- | --- | --- |
| `session:{id}` | the class and its teacher | module, material, activity, progress |
| `session:{id}:teacher` | owning teacher | joins, focus changes, submissions |
| `user:{id}` | that user | notifications |

Clients refetch through RLS on each ping. Consequences: duplicates are harmless, nothing is leaked through a channel, a reconnect is just one refetch, and Postgres is the only source of truth. Every live screen also polls (slowly when connected, every few seconds when not). Heartbeats do not broadcast.

Broadcast is used rather than `postgres_changes`, which evaluates RLS per subscriber per change and scales poorly for a class submitting at once.

## Reliability

- Each answer is saved as it changes; offline saves queue and resume.
- Ending an activity grades saved answers, including from students who never pressed submit.
- Submit is idempotent.
- Code drafts are kept in the browser.
- Sessions expire after four hours.

## Focus signal

Only the Page Visibility API: hidden or visible, with a timestamp and a count. The teacher can switch it off. It triggers no penalty.

## Classroom position

While in a live class, the app records which lesson slide or assignment question a student has on screen (only the latest one, no history). The teacher sees it on the observation screen. Students are told so on the live class page.

## Assignment locking

Nothing exists to open until the teacher opens an assignment. Locking it pauses the activity: the server returns no questions and rejects saves. Module completion can only be recorded by the teacher.

## Code execution

`CodeRunner` (`src/features/execution/runner.ts`) has one implementation today:

- An iframe with `sandbox="allow-scripts"` and no same-origin access, so student code cannot reach the session or app storage.
- A content security policy that blocks all network access except the self-hosted Python runtime.
- A fresh Web Worker per JavaScript test, Pyodide for Python, a time limit enforced by terminating the worker, and an output cap.

**Trust limit:** code runs on the student's device. The server holds hidden expected outputs and does the grading, but a determined student could compute outputs by hand. Scores are labelled provisional and teachers can review source and override. Do not use them for high-stakes examinations.

**Java and C++ (design, not built).** A separate service behind a queue: one disposable microVM or gVisor container per run, no network, read-only root filesystem with a small tmpfs, non-root user, seccomp, hard CPU, memory, process-count, output and wall-clock limits, and no credentials in the environment. It would take `{language, source, inputs, limits}` and return the same `RunResult[]`, then report to the grading function itself, which also removes the trust limit above.

## Retention (policy to adopt with the college)

| Data | Suggested retention |
| --- | --- |
| `student_activity_logs` (focus events) | 1 semester |
| `notifications` | 90 days |
| Answers and submissions | programme duration plus the college's records requirement |
| `audit_logs` | 3 years |

## Known limits

- A user can clear the "change your temporary password" flag by calling the API directly; it affects only their own account.
- With instant feedback on, early submitters can see answers while others are still working. Turn it off for graded work.
- Hidden test **inputs** are visible in browser developer tools; expected outputs are not.
