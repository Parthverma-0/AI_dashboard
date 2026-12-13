# Campus Intelligence

Classroom, academic-progress and placement-preparation platform with three workspaces: student, teacher and administrator.

React, Vite, TypeScript, Tailwind, TanStack Query and Recharts on the front end; Supabase (Postgres, Auth, Realtime, Storage, one Edge Function) behind it.

## Verification status

| Area | How it has been checked |
| --- | --- |
| Migrations, row-level security, classroom logic | Real SQL run in PGlite (`npm test`) |
| The 12-step classroom demonstration | Real browsers against a local test gateway (`npm run test:e2e`) |
| 30 students working at once | `npm run load` against the local gateway: correctness only, not performance |
| Hosted Supabase: Auth, Realtime websockets, Storage, Edge Function, reset emails | **Not yet run.** Follow [the post-deploy checks](docs/DEPLOYMENT.md#5-check-the-deployment) |

## Requirements

Node 22 or newer. A Supabase project for real use. Docker is not required.

## Try it locally without a Supabase project

```bash
npm install
npm run gateway                # terminal 1: test stand-in, seeds itself in memory
```

```bash
# terminal 2 (bash)
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=local npm run dev
```

```powershell
# terminal 2 (PowerShell)
$env:VITE_SUPABASE_URL='http://localhost:54321'; $env:VITE_SUPABASE_ANON_KEY='local'; npm run dev
```

Open http://localhost:5173. Password for every seeded account: `local-demo-password`.

| Role | Email |
| --- | --- |
| Administrator | `admin@demo.example.com` |
| Teachers | `teacher1@…`, `teacher2@…`, `teacher3@demo.example.com` |
| Students | `cse-a-01` … `cse-a-30`, `cse-b-01` … `cse-b-24`, `aiml-a-01` … `aiml-a-20` |

The default data is a focused classroom demo (Java: Classes and Objects, Polymorphism). `teacher1` teaches CSE-A, `teacher2` teaches CSE-B. Set `SEED_FULL=1` when seeding a hosted project to get several subjects and classes per teacher.

The gateway is for testing only. It keeps data in memory, has no real security and no websockets, so the app shows "reconnecting" and polls every few seconds.

## Use a real Supabase project

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` / `build` / `preview` | Develop, build, preview |
| `npm run typecheck` / `lint` | Static checks |
| `npm test` | Database and unit tests |
| `npm run test:e2e` | Browser tests (first run: `npx playwright install chromium`) |
| `npm run seed` | Seed a hosted project from `.env.seed` |
| `npm run load` | Classroom load test |

## Layout

```
src/
  components/        shared UI, table, chart, app shell
  features/          auth, student, teacher, admin, coding, execution,
                     placement, realtime, notifications
  services/ lib/     data access and utilities
supabase/
  migrations/        schema, RLS, classroom commands, read models, realtime
  functions/         account management (holds the service key)
seed/                synthetic demo data
tests/               database, unit, browser, load, local gateway
docs/
```

## Not implemented

- Java and C++ execution. The Java module assignments are questions, including predicting output. Python and JavaScript run in the browser; see the isolated-runner design in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#code-execution).
- Teachers cannot author materials or questions; administrators do.
- Placement ships one sample company track; interview preparation is guide text only.
- Administrator alerts cover new teacher accounts and student imports, not platform health.
- Data retention is a documented policy, not an automated job.
- Email addresses cannot be changed from the app.
- Admin lists other than students are not server-paginated (capped at 500 rows).

## Documentation

- [Architecture and database](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Classroom demonstration guide](docs/DEMO_GUIDE.md)
- [Testing and load plan](docs/TESTING.md)
- [Production scaling roadmap](docs/SCALING.md)
