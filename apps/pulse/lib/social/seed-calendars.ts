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

/** The script only writes to a local database unless told otherwise. */
export function isLocalHost(pgUrl: string): boolean {
  try {
    const host = new URL(pgUrl).hostname;
    return host === '127.0.0.1' || host === 'localhost';
  } catch {
    return false;
  }
}

export function hostOf(pgUrl: string): string {
  try {
    return new URL(pgUrl).host;
  } catch {
    return '(unparseable PG_URL)';
  }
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
