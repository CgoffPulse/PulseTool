import { parse } from 'pg-connection-string';
import { PLATFORMS } from './platforms';

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

export type SeedClient = {
  name: string;
  slug: string;
  contact: string;
};

export const SEED_CLIENTS: SeedClient[] = [
  { name: 'El Pueblito', slug: 'el-pueblito', contact: 'Agustin Olivarez' },
  { name: 'Michelle Brock', slug: 'michelle-brock', contact: 'Michelle Brock' },
  { name: 'Dough Nation Pizza', slug: 'dough-nation-pizza', contact: 'Larry Lundeen' },
];

/** Names an Ozark Natural Steak Co client may be stored under. */
export const OZARK_NAMES = ['ozark natural steak co', 'ozark natural steak', 'onsc'];

export function isOzarkName(name: string): boolean {
  return OZARK_NAMES.includes(name.trim().toLowerCase());
}

/** True when a slug can be used in a Storage path. */
export function isStorageSlug(slug: string): boolean {
  return SLUG.test(slug);
}

/** Query keys that make the driver connect somewhere other than the URL host. */
const OVERRIDE_KEYS = ['host', 'hostaddr', 'port'];

function hasOverride(pgUrl: string): boolean {
  const q = pgUrl.indexOf('?');
  if (q === -1) return false;
  const keys = Array.from(new URLSearchParams(pgUrl.slice(q + 1)).keys());
  return keys.some(k => OVERRIDE_KEYS.includes(k.toLowerCase()));
}

/** Resolves the target exactly as the pg driver does, or null if it cannot. */
function resolveTarget(pgUrl: string): { host: string; port: string } | null {
  if (!/^postgres(ql)?:\/\//i.test(pgUrl)) return null;
  try {
    const cfg = parse(pgUrl);
    if (!cfg.host) return null;
    return { host: String(cfg.host), port: cfg.port ? String(cfg.port) : '5432' };
  } catch {
    return null;
  }
}

/**
 * The script only writes to a local database unless told otherwise. A URL with
 * a host, hostaddr or port query parameter is refused outright: the driver lets
 * those override the URL host.
 */
export function isLocalHost(pgUrl: string): boolean {
  if (hasOverride(pgUrl)) return false;
  const t = resolveTarget(pgUrl);
  return t !== null && (t.host === '127.0.0.1' || t.host === 'localhost');
}

/** Resolved host and port for display. Never includes credentials. */
export function hostOf(pgUrl: string): string {
  const t = resolveTarget(pgUrl);
  return t ? `${t.host}:${t.port}` : '(unparseable PG_URL)';
}

const PLATFORM_ALIASES: Record<string, (typeof PLATFORMS)[number]> = {
  ig: 'Instagram',
  fb: 'Facebook',
  gbp: 'Google Business',
  google: 'Google Business',
};

/** Maps a legacy posts.platform value onto PLATFORMS, or null when unknown. */
export function mapLegacyPlatform(value: string | null | undefined): (typeof PLATFORMS)[number] | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  const exact = PLATFORMS.find(p => p.toLowerCase() === key);
  return exact ?? PLATFORM_ALIASES[key] ?? null;
}

export type ClientRow = { id: string; name: string; slug: string; archived: boolean };

export type ClientDecision =
  | { action: 'create' }
  | { action: 'use'; row: ClientRow; via: 'name' | 'slug' }
  | { action: 'error'; message: string };

/** Name first (case-insensitive), then slug. Two name matches is an error. */
export function decideClientMatch(target: SeedClient, rows: ClientRow[]): ClientDecision {
  const byName = rows.filter(r => r.name.trim().toLowerCase() === target.name.toLowerCase());
  if (byName.length > 1) {
    return {
      action: 'error',
      message: `${byName.length} clients match the name "${target.name}" (${byName
        .map(r => r.slug)
        .join(', ')}). Resolve by hand.`,
    };
  }
  if (byName.length === 1) return { action: 'use', row: byName[0], via: 'name' };
  const bySlug = rows.filter(r => r.slug === target.slug);
  if (bySlug.length === 1) return { action: 'use', row: bySlug[0], via: 'slug' };
  return { action: 'create' };
}

/** `--remote` allows a non-local database; `--dry-run` rolls everything back. */
export function parseSeedArgs(argv: string[]): { remote: boolean; dryRun: boolean } {
  return { remote: argv.includes('--remote'), dryRun: argv.includes('--dry-run') };
}

class DryRunRollback<T> extends Error {
  constructor(readonly report: T) {
    super('dry run rollback');
  }
}

/**
 * Runs `body` in one transaction. A dry run makes exactly the same writes and
 * reads, then rolls back by throwing past the transaction, and still returns
 * the report. A real failure is passed through either way.
 */
export async function runSeed<C, T>(
  tx: <R>(fn: (c: C) => Promise<R>) => Promise<R>,
  dryRun: boolean,
  body: (c: C) => Promise<T>,
): Promise<T> {
  try {
    return await tx(async (c) => {
      const report = await body(c);
      if (dryRun) throw new DryRunRollback(report);
      return report;
    });
  } catch (err) {
    if (err instanceof DryRunRollback) return err.report as T;
    throw err;
  }
}

/** The last line of the seed output. */
export function summaryLine(changes: number, dryRun: boolean): string {
  const n = `${changes} change${changes === 1 ? '' : 's'}`;
  return dryRun ? `Dry run, nothing written. ${n} would be made.` : `Done. ${n}.`;
}
