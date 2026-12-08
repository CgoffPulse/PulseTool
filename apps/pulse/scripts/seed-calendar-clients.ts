#!/usr/bin/env tsx
/**
 * Seeds the live social clients and their contacts, archives an old Ozark
 * Natural Steak Co client and backfills public.post_platforms from the legacy
 * posts.platform column.
 *
 * Idempotent: a second run reports zero changes. One transaction, so a failure
 * writes nothing. Refuses to run against a non-local database unless run with
 * --remote. --dry-run runs the same transaction and report, then rolls back.
 *
 * Usage:
 *   pnpm --filter @pulse/pulse seed:calendars
 *   pnpm --filter @pulse/pulse seed:calendars -- --dry-run
 *   pnpm --filter @pulse/pulse seed:calendars -- --remote --dry-run   (production preview)
 *   pnpm --filter @pulse/pulse seed:calendars -- --remote   (production, with the owner's go)
 */
import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });
import {
  PLATFORMS,
} from '../lib/social/platforms';
import {
  SEED_CLIENTS,
  decideClientMatch,
  hostOf,
  isLocalHost,
  isOzarkName,
  isStorageSlug,
  mapLegacyPlatform,
  parseSeedArgs,
  runSeed,
  summaryLine,
  type ClientRow,
} from '../lib/social/seed-calendars';

async function main() {
  const { remote, dryRun } = parseSeedArgs(process.argv.slice(2));
  const pgUrl = process.env.PG_URL;
  if (!pgUrl) throw new Error('PG_URL is not set. Add it to apps/pulse/.env.local.');

  console.log(`Target database host: ${hostOf(pgUrl)}`);
  if (dryRun) console.log('Dry run: every change below is rolled back at the end.');
  if (!isLocalHost(pgUrl) && !remote) {
    console.error(
      'Refusing to run: PG_URL is not 127.0.0.1 or localhost. Pass --remote to seed a remote database.'
    );
    process.exit(1);
  }

  // Imported after the guard so a refused run never builds a connection pool.
  const { tx } = await import('../lib/db');

  let changes = 0;
  const attention: string[] = [];

  await runSeed(tx, dryRun, async c => {
    const { rows: all } = await c.query<ClientRow>(
      'select id, name, slug, archived from public.clients'
    );

    for (const target of SEED_CLIENTS) {
      const decision = decideClientMatch(target, all);
      if (decision.action === 'error') throw new Error(decision.message);

      let clientId: string;
      if (decision.action === 'create') {
        const { rows } = await c.query<{ id: string }>(
          `insert into public.clients (name, slug, service_lines)
           values ($1, $2, array['content']) returning id`,
          [target.name, target.slug]
        );
        clientId = rows[0].id;
        changes += 1;
        console.log(`created client ${target.name} (${target.slug})`);
      } else {
        const row = decision.row;
        clientId = row.id;
        console.log(`found client ${row.name} (${row.slug}) by ${decision.via}`);
        const upd = await c.query(
          `update public.clients
              set service_lines = array_append(coalesce(service_lines, '{}'), 'content')
            where id = $1 and not ('content' = any(coalesce(service_lines, '{}')))`,
          [row.id]
        );
        if (upd.rowCount) {
          changes += 1;
          console.log(`  added 'content' to service_lines`);
        }
        if (!isStorageSlug(row.slug)) {
          attention.push(
            `${row.name}: slug "${row.slug}" does not match ^[a-z0-9][a-z0-9-]*$. Not renamed, because that would break URLs and Storage paths. Fix by hand.`
          );
        }
        if (row.archived) {
          attention.push(`${row.name}: client is archived. Left as is.`);
        }
      }

      const ins = await c.query(
        `insert into command.client_users (client_id, email, name, role)
         select $1, null, $2, 'viewer'
          where not exists (
            select 1 from command.client_users
             where client_id = $1 and lower(name) = lower($2)
          )`,
        [clientId, target.contact]
      );
      if (ins.rowCount) {
        changes += 1;
        console.log(`  created contact ${target.contact}`);
      }
    }

    // Archive, never delete, an Ozark Natural Steak Co client.
    for (const row of all) {
      if (!isOzarkName(row.name)) continue;
      if (row.archived) {
        console.log(`Ozark client ${row.name} already archived`);
        continue;
      }
      await c.query('update public.clients set archived = true where id = $1', [row.id]);
      changes += 1;
      console.log(`archived client ${row.name}`);
    }

    // Backfill post_platforms from posts.platform, set-based.
    const { rows: counts } = await c.query<{ platform: string; n: string }>(
      `select platform, count(*)::text as n from public.posts
        where platform is not null group by platform`
    );
    const mapping: { raw: string; mapped: string }[] = [];
    const unknown: { raw: string; n: string }[] = [];
    for (const { platform, n } of counts) {
      const mapped = mapLegacyPlatform(platform);
      if (mapped) mapping.push({ raw: platform, mapped });
      else unknown.push({ raw: platform, n });
    }
    let inserted = 0;
    if (mapping.length > 0) {
      const res = await c.query(
        `insert into public.post_platforms (post_id, platform)
         select p.id, m.mapped
           from public.posts p
           join unnest($1::text[], $2::text[]) as m(raw, mapped) on m.raw = p.platform
          where p.platform is not null
         on conflict (post_id, platform) do nothing`,
        [mapping.map(m => m.raw), mapping.map(m => m.mapped)]
      );
      inserted = res.rowCount ?? 0;
    }
    changes += inserted;
    console.log(
      `backfill: ${inserted} post_platforms rows inserted (known platforms: ${PLATFORMS.join(', ')})`
    );
    if (unknown.length > 0) {
      console.log('backfill skipped unknown platform values:');
      for (const u of unknown) console.log(`  "${u.raw}": ${u.n} posts`);
    } else {
      console.log('backfill skipped unknown platform values: none');
    }
  });

  if (attention.length > 0) {
    console.log('\nNeeds attention:');
    for (const a of attention) console.log(`  - ${a}`);
  }
  console.log(`\n${summaryLine(changes, dryRun)}`);
  process.exit(0);
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
