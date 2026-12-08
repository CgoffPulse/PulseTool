#!/usr/bin/env tsx
/**
 * Local only: seeds scale data so the calendar pages can be measured at volume.
 * 15 content clients (`Scale Client 01` to `15`, slugs `scale-client-01` and
 * up), each with two contacts, 24 monthly calendars and two campaigns, 18 to 24
 * posts per calendar on 1 to 3 platforms, 1 to 3 assets per post, and review
 * links with verdicts for every past calendar (some superseded, some revoked).
 *
 * Idempotent on the slugs: a client that already exists is skipped, so a rerun
 * adds nothing. One transaction for the database rows. Afterwards one small
 * image and one short video (made with ffmpeg) are uploaded to one asset path
 * per calendar so signing is exercised for real; every other asset row points
 * at a path with no object and renders as the placeholder.
 *
 * There is no remote option. It refuses unless PG_URL and
 * NEXT_PUBLIC_SUPABASE_URL are both on 127.0.0.1 or localhost.
 *
 * Usage:
 *   pnpm --filter @pulse/pulse seed:scale
 *   pnpm --filter @pulse/pulse seed:scale -- --tokens-out <file>
 *     Also gives every active scale review link (no verdict, not revoked) a
 *     fresh token and writes the raw tokens to <file>, so the review page can be
 *     opened. Only the hashes are stored. Keep <file> out of git.
 */
import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hostOf, isLocalHost } from '../lib/social/seed-calendars';
import {
  SCALE_CLIENT_COUNT,
  SCALE_MINTED_BY,
  isLocalHttpUrl,
  planScaleClient,
  scaleSlug,
  type ScalePlan,
} from '../lib/social/seed-scale';
import { mintToken } from '../lib/social/tokens';

function argValue(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  return i === -1 ? null : process.argv[i + 1] ?? null;
}

function findFfmpeg(): string | null {
  for (const p of [process.env.FFMPEG, '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

/** A 320x320 JPEG and a one second 320x320 MP4, made fresh in a temp folder. */
function makeMedia(ffmpeg: string): { image: Buffer; video: Buffer } {
  const dir = mkdtempSync(path.join(tmpdir(), 'pulse-scale-'));
  const jpg = path.join(dir, 'photo.jpg');
  const mp4 = path.join(dir, 'clip.mp4');
  const quiet = ['-hide_banner', '-loglevel', 'error', '-y'];
  execFileSync(ffmpeg, [...quiet, '-f', 'lavfi', '-i', 'testsrc=size=320x320:rate=1', '-frames:v', '1', jpg]);
  execFileSync(ffmpeg, [
    ...quiet, '-f', 'lavfi', '-i', 'testsrc=size=320x320:rate=24', '-t', '1',
    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-movflags', '+faststart', mp4,
  ]);
  return { image: readFileSync(jpg), video: readFileSync(mp4) };
}

async function main() {
  const pgUrl = process.env.PG_URL;
  if (!pgUrl) throw new Error('PG_URL is not set. Add it to apps/pulse/.env.local.');
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  console.log(`Target database host: ${hostOf(pgUrl)}`);
  if (!isLocalHost(pgUrl)) {
    console.error('Refusing to run: PG_URL is not 127.0.0.1 or localhost. This seed is local only.');
    process.exit(1);
  }
  if (!isLocalHttpUrl(supabaseUrl)) {
    console.error('Refusing to run: NEXT_PUBLIC_SUPABASE_URL is not 127.0.0.1 or localhost. This seed is local only.');
    process.exit(1);
  }
  const args = process.argv.slice(2);
  const tokensOut = argValue('--tokens-out');
  const unknown = args.filter((a, i) => !(a === '--tokens-out' || (i > 0 && args[i - 1] === '--tokens-out')));
  if (unknown.length > 0 || (args.includes('--tokens-out') && !tokensOut)) {
    console.error(`Refusing to run: unknown arguments ${unknown.join(' ')}. The only option is --tokens-out <file>.`);
    process.exit(1);
  }

  // Imported after the guards so a refused run never builds a connection pool.
  const { tx, q } = await import('../lib/db');

  const today = new Date();
  const plans: ScalePlan[] = [];

  await tx(async (c) => {
    const { rows } = await c.query<{ slug: string }>(
      `select slug from public.clients where slug like 'scale-client-%'`,
    );
    const existing = new Set(rows.map((r) => r.slug));
    for (let n = 1; n <= SCALE_CLIENT_COUNT; n++) {
      if (existing.has(scaleSlug(n))) {
        console.log(`found ${scaleSlug(n)}, skipped`);
        continue;
      }
      plans.push(planScaleClient({ n, today, uuid: randomUUID, mint: mintToken }));
    }
    if (plans.length === 0) return;

    const all = <T,>(f: (p: ScalePlan) => T[]) => plans.flatMap(f);
    const clients = plans.map((p) => p.client);
    const contacts = all((p) => p.contacts);
    const months = all((p) => p.months);
    const posts = all((p) => p.posts);
    const platforms = all((p) => p.platforms);
    const assets = all((p) => p.assets);
    const links = all((p) => p.links);
    const verdicts = all((p) => p.verdicts);
    const col = <T, K extends keyof T>(xs: T[], k: K) => xs.map((x) => x[k]);

    await c.query(
      `insert into public.clients (id, name, slug, service_lines)
       select id, name, slug, array['content'] from unnest($1::uuid[], $2::text[], $3::text[]) as t(id, name, slug)`,
      [col(clients, 'id'), col(clients, 'name'), col(clients, 'slug')],
    );
    await c.query(
      `insert into command.client_users (id, client_id, name, email)
       select * from unnest($1::uuid[], $2::uuid[], $3::text[], $4::citext[])`,
      [col(contacts, 'id'), col(contacts, 'client_id'), col(contacts, 'name'), col(contacts, 'email')],
    );
    await c.query(
      `insert into public.months
         (id, client_id, month, kind, name, range_start, range_end, anchor_date, status, sent_at, built_by)
       select * from unnest($1::uuid[], $2::uuid[], $3::date[], $4::public.calendar_kind[], $5::text[],
                            $6::date[], $7::date[], $8::date[], $9::public.month_status[], $10::timestamptz[], $11::text[])`,
      [
        col(months, 'id'), col(months, 'client_id'), col(months, 'month'), col(months, 'kind'),
        col(months, 'name'), col(months, 'range_start'), col(months, 'range_end'),
        col(months, 'anchor_date'), col(months, 'status'), col(months, 'sent_at'), col(months, 'built_by'),
      ],
    );
    await c.query(
      `insert into public.posts
         (id, month_id, post_date, post_time, pillar, content_type, description, status, sort_index, created_at, updated_at)
       select id, month_id, post_date, post_time, pillar, content_type, description, status, sort_index, created_at, created_at
         from unnest($1::uuid[], $2::uuid[], $3::date[], $4::text[], $5::public.pillar[], $6::public.content_type[],
                     $7::text[], $8::public.post_status[], $9::int[], $10::timestamptz[])
           as t(id, month_id, post_date, post_time, pillar, content_type, description, status, sort_index, created_at)`,
      [
        col(posts, 'id'), col(posts, 'month_id'), col(posts, 'post_date'), col(posts, 'post_time'),
        col(posts, 'pillar'), col(posts, 'content_type'), col(posts, 'description'), col(posts, 'status'),
        col(posts, 'sort_index'), col(posts, 'created_at'),
      ],
    );
    await c.query(
      `insert into public.post_platforms (post_id, platform, posted_at, created_at)
       select * from unnest($1::uuid[], $2::text[], $3::timestamptz[], $4::timestamptz[])`,
      [col(platforms, 'post_id'), col(platforms, 'platform'), col(platforms, 'posted_at'), col(platforms, 'created_at')],
    );
    await c.query(
      `insert into public.assets (post_id, content_type, provider, provider_ref, label, created_at)
       select post_id, content_type, 'supabase', provider_ref, label, created_at
         from unnest($1::uuid[], $2::public.content_type[], $3::text[], $4::text[], $5::timestamptz[])
           as t(post_id, content_type, provider_ref, label, created_at)`,
      [col(assets, 'post_id'), col(assets, 'content_type'), col(assets, 'provider_ref'), col(assets, 'label'), col(assets, 'created_at')],
    );
    // The snapshot is built from the rows just written, in the shape buildSnapshot makes.
    await c.query(
      `insert into command.portal_tokens
         (id, client_user_id, token_hash, purpose, artifact_kind, artifact_id, snapshot,
          minted_by, built_by, expires_at, revoked_at, created_at)
       select l.id, l.client_user_id, l.token_hash, 'approval', 'calendar', l.artifact_id,
              jsonb_build_object(
                'calendar_kind', m.kind,
                'label', l.label,
                'taken_at', to_char(l.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'posts', coalesce((
                  select jsonb_agg(jsonb_build_object(
                           'post_id', p.id,
                           'post_date', p.post_date,
                           'post_time', p.post_time,
                           'platforms', coalesce((select jsonb_agg(pp.platform order by pp.created_at)
                                                    from public.post_platforms pp where pp.post_id = p.id), '[]'::jsonb),
                           'content_type', p.content_type,
                           'caption', p.description,
                           'asset_refs', coalesce((select jsonb_agg('storage:' || a.provider_ref order by a.created_at)
                                                     from public.assets a where a.post_id = p.id), '[]'::jsonb)
                         ) order by p.post_date, p.sort_index)
                    from public.posts p where p.month_id = m.id), '[]'::jsonb)
              ),
              $8, l.built_by, l.expires_at, l.revoked_at, l.created_at
         from unnest($1::uuid[], $2::uuid[], $3::text[], $4::uuid[], $5::text[], $6::timestamptz[],
                     $7::timestamptz[], $9::timestamptz[], $10::text[])
           as l(id, client_user_id, token_hash, artifact_id, label, created_at, expires_at, revoked_at, built_by)
         join public.months m on m.id = l.artifact_id`,
      [
        col(links, 'id'), col(links, 'client_user_id'), col(links, 'token_hash'), col(links, 'artifact_id'),
        col(links, 'label'), col(links, 'created_at'), col(links, 'expires_at'), SCALE_MINTED_BY,
        col(links, 'revoked_at'), col(links, 'built_by'),
      ],
    );
    await c.query(
      `insert into command.review_verdicts (portal_token_id, verdict, responder_name, note, responded_at)
       select * from unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::timestamptz[])`,
      [
        col(verdicts, 'portal_token_id'), col(verdicts, 'verdict'), col(verdicts, 'responder_name'),
        col(verdicts, 'note'), col(verdicts, 'responded_at'),
      ],
    );
    for (const p of plans) {
      console.log(
        `created ${p.client.slug}: ${p.months.length} calendars, ${p.posts.length} posts, ` +
          `${p.platforms.length} platforms, ${p.assets.length} assets, ${p.links.length} links`,
      );
    }
  });

  if (tokensOut) {
    // Fresh tokens for the active scale links. Updates hashes in place, adds no rows.
    const active = await q<{ id: string; slug: string; label: string }>(
      `select t.id, c.slug, t.snapshot->>'label' as label
         from command.portal_tokens t
         join command.client_users cu on cu.id = t.client_user_id
         join public.clients c on c.id = cu.client_id
        where t.purpose = 'approval' and t.minted_by = $1 and t.revoked_at is null
          and c.slug like 'scale-client-%'
          and not exists (select 1 from command.review_verdicts v where v.portal_token_id = t.id)
        order by c.slug, t.created_at`,
      [SCALE_MINTED_BY],
    );
    const minted = active.map((a) => ({ ...a, ...mintToken() }));
    await q(
      `update command.portal_tokens t set token_hash = u.hash
         from unnest($1::uuid[], $2::text[]) as u(id, hash) where t.id = u.id`,
      [minted.map((m) => m.id), minted.map((m) => m.tokenHash)],
    );
    const out = minted.map((m) => ({ client: m.slug, calendar: m.label, token: m.token }));
    writeFileSync(tokensOut, JSON.stringify(out, null, 2) + '\n', { mode: 0o600 });
    console.log(`wrote ${out.length} active review tokens to ${tokensOut}`);
  }

  // Real files for one asset per calendar. An object that already exists is left alone.
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) {
    console.log('ffmpeg not found: no files uploaded, every asset renders as the placeholder.');
  } else {
    const media = makeMedia(ffmpeg);
    const { supabaseServer } = await import('../lib/social/supabase/server');
    const { CREATIVE_BUCKET } = await import('../lib/social/storage');
    const bucket = supabaseServer().storage.from(CREATIVE_BUCKET);
    const real = await q<{ provider_ref: string; label: string }>(
      `select provider_ref, label from public.assets
        where provider = 'supabase' and provider_ref like 'scale-client-%'
          and label in ('Sample photo', 'Sample video')`,
    );
    let uploaded = 0;
    let present = 0;
    for (let i = 0; i < real.length; i += 10) {
      await Promise.all(
        real.slice(i, i + 10).map(async (r) => {
          const video = r.label === 'Sample video';
          const { error } = await bucket.upload(r.provider_ref, video ? media.video : media.image, {
            contentType: video ? 'video/mp4' : 'image/jpeg',
            upsert: false,
          });
          if (!error) uploaded += 1;
          else if (/exists|duplicate/i.test(error.message)) present += 1;
          else throw new Error(`upload failed: ${error.message}`);
        }),
      );
    }
    console.log(`files: ${uploaded} uploaded, ${present} already there.`);
  }

  console.log(`\nDone. ${plans.length} client${plans.length === 1 ? '' : 's'} created.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
