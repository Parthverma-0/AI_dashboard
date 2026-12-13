# Deployment (demonstration tier)

Supabase for the backend, Cloudflare Pages for the site, GitHub for source and CI. Use synthetic data only.

## 1. Supabase project

Create a project at supabase.com in the region nearest the college. From Project Settings, note the project reference, URL, anon (publishable) key and service-role (secret) key.

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
npx supabase functions deploy admin-users --use-api
npx supabase secrets set APP_ORIGIN=https://YOUR-SITE.pages.dev
```

## 2. Dashboard settings

- **Authentication → Sign In / Providers:** disable new user sign-ups.
- **Authentication → URL Configuration:** set the Site URL to your site and add `https://YOUR-SITE.pages.dev/reset-password` to the redirect URLs.
- **Authentication → Rate Limits:** a classroom shares one public IP address. Raise the sign-in and token-refresh limits enough for your whole class to sign in within a few minutes.
- **Authentication → SMTP:** the built-in mailer is heavily restricted. Configure your own SMTP server or password-reset emails will not reach students. Administrators can reset passwords without email.
- **Realtime settings:** turn off public channel access; the app uses private channels only.
- **Database → Backups:** confirm what your plan includes before storing anything you cannot lose.

## 3. Seed demo data

Create `.env.seed` (ignored by git; never commit it):

```
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
SEED_PASSWORD=a-long-password-for-the-demo
```

```bash
npm run seed
```

The seed refuses to run on a database that already has data. `npx supabase db reset --linked` wipes the linked database completely; run it only on a demo project.

For a real college, do not seed. Create the first administrator instead: add a user under Authentication → Users, then run this once in the SQL editor:

```sql
select public.admin_provision_user(null, 'AUTH-USER-UUID', 'admin', 'Full Name',
  'admin@college.example', 'ADM001', null, null, false);
```

## 4. Cloudflare Pages

Either connect the GitHub repository in the Cloudflare dashboard (build command `npm run build`, output `dist`, variable `NODE_VERSION=24`), or deploy from your machine:

```bash
npm run build          # reads .env.local
npx wrangler pages deploy dist --project-name=YOUR-SITE
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. These are public values. **Never** give a `VITE_` name to the service-role key.

To have CI deploy only passing builds, use the `deploy` job in `.github/workflows/ci.yml` instead of the dashboard integration (which builds every push regardless of tests). Set repository variables `CLOUDFLARE_PAGES_PROJECT`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.

## 5. Check the deployment

These paths have not been exercised against hosted Supabase, so check each one before a class:

1. Sign in as each role.
2. Administrator: add one student. This proves the Edge Function works.
3. Teacher starts a session; a student on another device sees it. **No "reconnecting" badge should remain** on the live screens; if it does, Realtime is not connected and the app is only polling.
4. Launch a questionnaire and a coding exercise; run Python on a phone.
5. Attach a PDF to a material and open it as a student.
6. Request a password reset and follow the email link.
7. `LOAD_USERS=30 npm run load` (starts a real session for CSE-A), then look at the Supabase database and API reports.
