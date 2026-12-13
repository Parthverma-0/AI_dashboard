# Testing

| Layer | Location | Covers |
| --- | --- | --- |
| Database | `tests/db` | authorization boundaries for all roles, session lifecycle, question assignment, saving, grading, pause, focus events, coding grading, per-class progress, admin operations, realtime topic access, placement |
| Unit | `tests/unit` | CSV parsing, account service |
| Browser | `tests/e2e` | the classroom demonstration with several users, offline recovery, sandbox isolation and time limit, admin authoring |
| Load | `tests/load` | concurrent classroom activity |

Set `E2E_PREVIEW=1` to run the browser tests against the production bundle (then run `npm run build` again before deploying, because that bundle points at the test gateway).

`tests/db/harness.ts` runs the real migrations in PGlite with stubs for Supabase's `auth`, `realtime` and `storage`. The browser tests use `tests/gateway`, built on the same database. Neither replaces a check against hosted Supabase: websocket delivery, real Auth, Storage and the Deno entry point are not covered.

## Load plan

Run against a staging project on the same plan and region as production. Never against live classes.

| Stage | Load | Pass criteria |
| --- | --- | --- |
| 1 | 30 students, one class (`npm run load`) | no failed calls, p95 under 1 s |
| 2 | 60 students | same |
| 3 | 5 simultaneous classes (300) | p95 under 1.5 s, database CPU under 60% |
| 4 | 20 classes (1,200), with Realtime connections | realtime delivery under 2 s; connection count within plan |
| 5 | 2,000 to 3,000 concurrent, the plausible peak for 8,000 enrolled | as above, plus a 30-minute soak |

The script covers stages 1 and 2 with up to 30 seeded students. For later stages, extend the seed with more sections and use a distributed generator (k6, or several machines), because hosted Auth limits sign-ins per IP: create sessions ahead of the test and reuse tokens.

Watch: database CPU, connections, slowest queries (`pg_stat_statements`), API errors, Realtime concurrent clients and messages, and Edge Function errors.

Likely first limits, in order: auth rate limits, Realtime connection quota, heartbeat write volume (one update per student every 20 s), `live_monitor` cost for very large sections.
