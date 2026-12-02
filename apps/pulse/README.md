# Pulse

The agency operating engine. One Next.js app, one deploy, one nav — covering everything from morning brief through brand voice, CRM, analytics, and internal tools.

## What's here

This is the consolidated Pulse app. Six former apps (`huddle`, `social`, `voice`, `crm`, `analytics`, `dev`) were merged into this single Next.js workspace during the Wave 0–2 consolidation.

Route groups under `app/` keep the boundaries readable without splitting deploys:

- `(command)` — Today, Projects, Tasks, Calendar, People, Clients, Approvals
- `(social)` — Workbench, Notifications, Holidays, Shoot templates, Admin
- `(voice)` — Library hub, Templates, Briefs, Playground, Runs, Glossary, Service tokens
- `(crm)` — Pipeline, Inbox, Reports, Sources, Lost reasons
- `(analytics)` — Agency overview, Recommendations, Integrations, Import, Settings
- `(dev)` — Dev home, Monitors, Discover

All cross-cutting code lives in `lib/<domain>/`. One set of env vars, one Supabase project, one nav. The unified top bar surfaces the 7 primary command routes with a departmental "More" dropdown for the rest.

## Develop

From the repo root:

```
pnpm dev                  # runs @pulse/pulse on :3000
pnpm test                 # vitest, 57 tests
pnpm build                # builds every workspace
```

Or scoped:

```
pnpm --filter @pulse/pulse dev
pnpm --filter @pulse/pulse build
pnpm --filter @pulse/pulse test
```

## Deploy

Single Vercel project pointed at `apps/pulse`. All 12 scheduled jobs are registered in `apps/pulse/vercel.json` — regenerate-notifications, crm-followups, refresh-monitors, ingest-meta, ingest-ga4, generate-insights, generate-recommendations, tag-posts, signals-ingest, signals-auto-close, digest-weekly, digest-monthly-client.

### Creative bucket

Client creative (photos, graphics and reels for review links) lives in a private Supabase Storage bucket named `creative`. Locally, `supabase/config.toml` declares it. Production needs the same bucket created once by hand in the Supabase dashboard (Storage, New bucket):

- Name: `creative`
- Public: off
- File size limit: 200 MiB (the project's global upload limit must allow it too)
- Allowed MIME types: `image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/quicktime`

No Storage policies are needed. Pulse uploads through single-use signed upload URLs and serves files to the review page through signed URLs that last an hour, both minted server side with the service role key.

## Local setup

From the worktree root:

```
supabase start
```

The local stack uses the port block 56320 to 56329 (API on 56321, database on 56322). Copy `.env.example` to `.env.local` and fill it from the `supabase start` output.

`supabase/config.toml` declares the `creative` bucket but does not apply it to a running stack. Create it once through the Storage API (private, 200 MiB limit, the MIME types listed under Creative bucket above).

Google sign in needs credentials the local stack lacks. Set `DEV_AUTH_EMAIL` to a `pulsecommunityagency.com` address in `.env.local` and the dev server at localhost treats it as a signed in session.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PG_URL` | Direct Postgres connection string |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase API URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key. Signing and uploads degrade without it |
| `NEXT_PUBLIC_APP_URL` | Base URL every review link is built from |
| `LINEAR_API_KEY` | Personal Linear API key. Unset means calendar comments are skipped with a warning |
| `CRON_SECRET` | Shared secret for `/api/cron/*` |
| `DEV_AUTH_EMAIL` | Local only. Stands in for a Google session on localhost and is ignored everywhere else |

## Auth and public paths

Internal auth is Google, restricted to `pulsecommunityagency.com`. Everything else redirects to `/sign-in`. The public paths are:

- `/review/<token>` for client review links
- `/api/cron/*`
- `/api/webhooks/*`
- `/api/health`
- `/api/llm/run` and `/api/llm/structured`, each guarded by its own service token

## Production hostname

`NEXT_PUBLIC_APP_URL` in production must be `https://calendar.pulsecommunityagency.com`, attached to the Vercel project before the first real send. Every review link is built from it and a link in a client's text thread cannot be changed later.

## Seeding clients and contacts

```
pnpm --filter @pulse/pulse seed:calendars
```

The script creates or updates El Pueblito, Michelle Brock and Dough Nation Pizza with the `content` service line, adds one contact each (Agustin Olivarez, Michelle Brock, Larry Lundeen, no email), archives any Ozark Natural Steak Co client and backfills `post_platforms` from the legacy `posts.platform` column. It runs in one transaction and a second run changes nothing. It never renames an existing slug and prints anything that needs a hand fix.

It prints the target database host first and refuses to run unless that host is `127.0.0.1` or `localhost`. To seed a remote database, pass `--remote`:

```
pnpm --filter @pulse/pulse seed:calendars -- --remote
```

Only do that with the owner's go.

## Before first production use

- [ ] Apply migrations `0018` to `0020` (with the owner's go)
- [ ] Create the private `creative` bucket with the 200 MiB limit and the allowed types
- [ ] Set `SUPABASE_SERVICE_ROLE_KEY` (signing and uploads degrade without it)
- [ ] Set `NEXT_PUBLIC_APP_URL` to `https://calendar.pulsecommunityagency.com` and attach the domain
- [ ] Set `LINEAR_API_KEY`
- [ ] Run the seed with `--remote`

## Legacy directories

`apps/{huddle,social,voice,crm,analytics,dev}/` still exist on disk for safe rollback. They are not deployed and not referenced by the root scripts. Once the consolidated deploy is verified in production, those directories will be removed in a follow-up commit.
