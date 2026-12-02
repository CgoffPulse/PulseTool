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
pnpm test                 # vitest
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

Every variable the app, its scripts and `packages/db/scripts` read. Never commit values. Meta page tokens are also read from env var names stored in the database (`access_token_ref`).

**Core**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `PG_URL` | Required | Direct Postgres connection string. Nothing that reads the database works without it |
| `NEXT_PUBLIC_SUPABASE_URL` | Required | Supabase API URL. Sign in, storage and signed URLs fail without it |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Required | Supabase anon key. Browser and session clients fail without it |
| `SUPABASE_SERVICE_ROLE_KEY` | Required | Service role key. Signing and uploads degrade without it |
| `NEXT_PUBLIC_APP_URL` | Required | Base URL every review link is built from. Links point at the wrong host without it |
| `CRON_SECRET` | Required | Bearer secret for `/api/cron/*`. If unset the cron routes accept any request, so production must set it |

**Auth**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `DEV_AUTH_EMAIL` | Local only | Stands in for a Google session on localhost. Ignored in production and on any non-localhost host |

**Social and review**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `LINEAR_API_KEY` | Required | Personal Linear API key. Without it calendar comments are skipped with a warning |

**Voice gateway and AI**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `VOICE_GATEWAY_URL` | Optional | Voice gateway base URL. Without it AI output falls back to stub text |
| `VOICE_GATEWAY_TOKEN` | Optional | Token the app sends to the gateway. Without it AI output falls back to stub text |
| `VOICE_GATEWAY_INTERNAL_TOKEN` | Optional | Service token guarding `/api/llm/run` and `/api/llm/structured`. Without it those routes are unconfigured |
| `ANTHROPIC_API_KEY` | Optional | Anthropic key for direct model calls. Features that call Claude directly fail without it |

**Analytics and Meta**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `GA4_SERVICE_ACCOUNT_B64` | Optional | Base64 service account JSON. The GA4 ingest cron skips without it |
| `META_APP_ID` | Optional | Meta app id. The Meta connect flow fails without it |
| `META_APP_SECRET` | Optional | Meta app secret. The Meta connect flow fails without it |
| `META_REDIRECT_URI` | Optional | Meta OAuth callback URL. The Meta connect flow fails without it |

**Dev monitor, GitHub and Vercel**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `DEV_PROJECTS_ROOT` | Local only | Folder the dev project discovery page scans. The page shows setup help without it |
| `GITHUB_TOKEN` | Optional | GitHub API token. GitHub polling and monitors fail without it |
| `GITHUB_WEBHOOK_SECRET` | Optional | Verifies GitHub webhooks. Webhook deliveries are rejected without it |
| `VERCEL_TOKEN` | Optional | Vercel API token. Deploy monitors fail without it |
| `VERCEL_TEAM_ID` | Optional | Vercel team scope for API calls. Team-scoped lookups fail without it |
| `VERCEL_WEBHOOK_SECRET` | Optional | Verifies Vercel webhooks. Webhook deliveries are rejected without it |

**Sister-tool URLs**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `NEXT_PUBLIC_SOCIAL_URL` | Optional | Outbound link and health ping for the social tool. Link and ping are skipped without it |
| `NEXT_PUBLIC_DEV_URL` | Optional | Outbound link and health ping for the dev tool. Link and ping are skipped without it |
| `NEXT_PUBLIC_CRM_URL` | Optional | Outbound link and health ping for the CRM. Link and ping are skipped without it |
| `NEXT_PUBLIC_VOICE_URL` | Optional | Outbound link and health ping for voice. Link and ping are skipped without it |
| `NEXT_PUBLIC_ANALYTICS_URL` | Optional | Outbound link and health ping for analytics. Link and ping are skipped without it |

**Scripts and tests**

| Variable | Status | What breaks without it |
| --- | --- | --- |
| `SUPABASE_DB_PASSWORD` | Optional | Used with the Supabase URL by `packages/db` apply-migrations when `PG_URL` is unset |
| `TZ` | Local only | Read only by tests that pin a time zone. Nothing in production needs it |

## Auth and public paths

Internal auth is Google, restricted to `pulsecommunityagency.com`. Everything else redirects to `/sign-in`. The public paths are:

- `/review/<token>` for client review links
- `/sign-in` and `/auth/callback` for the sign in flow itself
- `/api/cron/*`
- `/api/webhooks/*`
- `/api/health`
- `/api/llm/run` and `/api/llm/structured`, each guarded by its own service token

Every other route needs a signed in Pulse account, `/api` included. That covers `/api/monitor/*`, `/api/tasks`, `/api/projects`, `/api/approvals/*` and `/api/import/csv`, which were open before sign in landed: a caller outside the app now gets a redirect to `/sign-in` instead of a response.

## Production hostname

`NEXT_PUBLIC_APP_URL` in production must be `https://calendar.pulsecommunityagency.com`, attached to the Vercel project before the first real send. Every review link is built from it and a link in a client's text thread cannot be changed later.

## Seeding clients and contacts

```
pnpm --filter @pulse/pulse seed:calendars
```

The script creates or updates El Pueblito, Michelle Brock and Dough Nation Pizza with the `content` service line, adds one contact each (Agustin Olivarez, Michelle Brock, Larry Lundeen, no email), archives any Ozark Natural Steak Co client and backfills `post_platforms` from the legacy `posts.platform` column. It runs in one transaction and a second run changes nothing. It never renames an existing slug and prints anything that needs a hand fix.

`--dry-run` runs the same transaction and prints the same report, then rolls everything back and ends with "Dry run, nothing written". It works with or without `--remote`.

It prints the resolved target host and port first (never credentials) and refuses to run unless that host is `127.0.0.1` or `localhost`. A `PG_URL` with a `host`, `hostaddr` or `port` query parameter is always refused without `--remote`, because the driver lets those override the URL host. To seed a remote database, pass `--remote`:

```
pnpm --filter @pulse/pulse seed:calendars -- --remote --dry-run
pnpm --filter @pulse/pulse seed:calendars -- --remote
```

Run the dry run first and read its report. Only do the real run with the owner's go.

### Scale data (local only)

```
pnpm --filter @pulse/pulse seed:scale
pnpm --filter @pulse/pulse seed:scale -- --tokens-out <file outside git>
```

Creates 15 content clients (`Scale Client 01` to `15`) with two contacts, 24 monthly calendars and two campaigns each, 18 to 24 posts per calendar, platforms, assets and review links with verdicts, then uploads one small image or video per calendar to the `creative` bucket. A client whose slug already exists is skipped, so a rerun adds nothing. It has no remote option: it refuses unless both `PG_URL` and `NEXT_PUBLIC_SUPABASE_URL` point at `127.0.0.1` or `localhost`. `--tokens-out` reissues the tokens of the active scale review links and writes the raw tokens to the file, so the review page can be opened. It needs `ffmpeg` for the sample files; without it every asset shows the placeholder.

## Before first production use

- [ ] Configure Google in production Supabase Auth: enable the Google provider with the Google OAuth client id and secret, set the Site URL to `https://calendar.pulsecommunityagency.com` and add `https://calendar.pulsecommunityagency.com/auth/callback` to the redirect allow list. The Google client's authorized redirect URI is the project's own `https://<project-ref>.supabase.co/auth/v1/callback`. Without this step nobody can sign in, because the local dev sign in fallback is off in production.
- [ ] Apply migrations `0018` to `0021` (with the owner's go)
- [ ] Create the private `creative` bucket with the 200 MiB limit and the allowed types
- [ ] Set `SUPABASE_SERVICE_ROLE_KEY` (signing and uploads degrade without it)
- [ ] Check Data API exposure. The app reads and writes tables only on the server, through `PG_URL` or the service role key, and both bypass RLS. So once `SUPABASE_SERVICE_ROLE_KEY` is set the steps below change nothing for the app. Without that key the server client falls back to the anon key, so do this after the step above:
  - In production run the query below. It must return no rows. If it returns any, revoke those grants from `anon` and `authenticated` or enable RLS with no policies on those tables (which denies both roles everything).
    ```sql
    select grantee, table_schema, table_name, privilege_type
      from information_schema.role_table_grants
     where grantee in ('anon', 'authenticated')
       and table_schema in ('public', 'command');
    ```
  - In the Supabase dashboard under API settings, confirm `command` is not in the exposed schemas list.
- [ ] Set `CRON_SECRET` (without it the cron routes accept any request)
- [ ] Set `NEXT_PUBLIC_APP_URL` to `https://calendar.pulsecommunityagency.com` and attach the domain
- [ ] Set `LINEAR_API_KEY`
- [ ] Tell anyone who calls `/api/monitor/*`, `/api/tasks`, `/api/projects`, `/api/approvals/*` or `/api/import/csv` from outside the app that those routes now redirect to sign in
- [ ] Confirm `PG_URL` points at the intended database before `--remote`
- [ ] Run the seed with `--remote --dry-run` and read the report
- [ ] Run the seed with `--remote`

## Legacy directories

`apps/{huddle,social,voice,crm,analytics,dev}/` still exist on disk for safe rollback. They are not deployed and not referenced by the root scripts. Once the consolidated deploy is verified in production, those directories will be removed in a follow-up commit.
