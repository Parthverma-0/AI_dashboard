# Production roadmap

The demonstration setup (Cloudflare Pages and Supabase, especially on a free tier) is **not** sized for 8,000 students. Nothing here is implemented; it is the path.

## Stage 1: managed, production-grade

The smallest change and probably enough for one college.

- Paid Supabase plan with compute sized from the load test, point-in-time recovery, custom SMTP, custom domain.
- Separate staging and production projects; migrations applied by CI with approval.
- Error tracking in the browser, database and API dashboards, uptime checks, on-call owner.
- Connection pooling is provided for external clients; the web app uses the HTTP API.
- Scheduled jobs for retention and for closing expired sessions.
- Presence kept out of the main tables (Realtime Presence or an unlogged table) if heartbeat writes show up in profiling.
- Summary tables for admin analytics once live aggregation gets slow.

## Stage 2: self-managed on AWS

Only if cost, data residency or control require it.

| Concern | Service |
| --- | --- |
| Static site and CDN | S3 + CloudFront |
| API | Docker containers on ECS Fargate behind an Application Load Balancer, autoscaled |
| Database | RDS or Aurora PostgreSQL, multi-AZ, RDS Proxy, read replica for analytics |
| Cache and pub/sub | ElastiCache (Redis): read models, rate limits, presence, websocket fan-out |
| Files | S3 with pre-signed URLs |
| Background work | SQS with workers: imports, notifications, analytics roll-ups |
| Code execution | isolated runner fleet fed by SQS, in its own account and network |
| Observability | CloudWatch logs, metrics, alarms, tracing |
| Delivery | GitHub Actions → ECR → blue/green ECS deploys; infrastructure as code |
| Backups | automated snapshots with point-in-time recovery, tested restores |

What moves: the schema and SQL functions carry over to any PostgreSQL. Supabase-specific parts to replace are Auth (`auth.uid()` can be supplied by a session variable, as the test harness does), `realtime.send`, Storage policies and the Edge Function. The frontend's data access is in `src/services` and `src/features/realtime`.

## Splitting modules later

Candidates, in order: code execution (different security and scaling profile), notifications, analytics. Classroom and identity should stay together with the database that enforces their rules.
