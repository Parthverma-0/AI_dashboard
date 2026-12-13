# Classroom demonstration guide

About 20 minutes. One projector (teacher), a few student devices, one administrator tab.

## The day before

- Complete the post-deploy checks in [DEPLOYMENT.md](DEPLOYMENT.md#5-check-the-deployment).
- Raise the Auth rate limits (a whole class signs in from one IP).
- Test on the college Wi-Fi.
- Decide who signs in as which seeded student (`cse-a-01` …), and tell them it is synthetic data.
- Tell students that tab switches are visible to the teacher during the session.

## Script

The demo data is one subject, **Object Oriented Programming in Java**, with two modules. `teacher1` teaches CSE-A only, so there is nothing to select.

Give the teacher two browser windows: one on the projector for teaching, one on the laptop screen for **Observe class**.

| # | Who | Do | Point out |
| --- | --- | --- | --- |
| 1 | Teacher | Modules → Classes and Objects → **Start teaching** | Students see "Join class" without refreshing |
| 2 | Students | Join, open the Class assignment tab | Locked; nothing to open |
| 3 | Teacher | Next/Previous or arrow keys; full-screen button | Student screens follow |
| 4 | Teacher | Observe window | Which slide each student is on |
| 5 | Teacher | **Open assignment for students** | Each student gets a different paper, same marks |
| 6 | Students | Move between questions, answer | Teacher sees the question each student is on |
| 7 | Teacher | **Lock**, then **Unlock** | Questions disappear and return with answers intact |
| 8 | One student | Switch tab and back | "Away" and a count; a signal, not proof of cheating |
| 9 | Teacher | **Close and grade**, then Question results | Scores and per-question accuracy |
| 10 | Teacher | **Mark module complete** → **Next module** | Only the teacher can complete; class moves to Polymorphism |
| 11 | Admin | College overview | Session and completion figures |
| 12 | `teacher2` | Modules | CSE-B progress is untouched |

## If something goes wrong

| Symptom | Action |
| --- | --- |
| "Reconnecting" badge | The app keeps working by polling. Check the Wi-Fi; continue. |
| A student cannot sign in | Admin → Students → Reset password |
| "Too many requests" at sign-in | Auth rate limit; wait, then raise it |
| "A session is already live" | Modules → Continue teaching |
| Python never loads on a device (coding practice) | Switch that student to JavaScript |
