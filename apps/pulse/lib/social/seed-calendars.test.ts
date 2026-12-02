import { describe, expect, it } from 'vitest';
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
} from './seed-calendars';

const target = SEED_CLIENTS[0];
const row = (over: Partial<ClientRow>): ClientRow => ({
  id: '1',
  name: 'Other',
  slug: 'other',
  archived: false,
  ...over,
});

describe('mapLegacyPlatform', () => {
  it('maps case-insensitively and by alias', () => {
    expect(mapLegacyPlatform('instagram')).toBe('Instagram');
    expect(mapLegacyPlatform(' TIKTOK ')).toBe('TikTok');
    expect(mapLegacyPlatform('IG')).toBe('Instagram');
    expect(mapLegacyPlatform('fb')).toBe('Facebook');
    expect(mapLegacyPlatform('GBP')).toBe('Google Business');
    expect(mapLegacyPlatform('google')).toBe('Google Business');
    expect(mapLegacyPlatform('google business')).toBe('Google Business');
  });
  it('returns null for unknown or empty values', () => {
    expect(mapLegacyPlatform('Snapchat')).toBeNull();
    expect(mapLegacyPlatform('')).toBeNull();
    expect(mapLegacyPlatform(null)).toBeNull();
  });
});

describe('isLocalHost', () => {
  it('accepts plain 127.0.0.1 and localhost', () => {
    expect(isLocalHost('postgresql://a:b@127.0.0.1:56322/postgres')).toBe(true);
    expect(isLocalHost('postgresql://a:b@localhost:5432/db')).toBe(true);
    expect(isLocalHost('postgresql://a:b@localhost/db?sslmode=disable')).toBe(true);
  });
  it('refuses remote and lookalike hosts', () => {
    expect(isLocalHost('postgresql://x:y@example.invalid:5432/db')).toBe(false);
    expect(isLocalHost('postgresql://a:b@localhost.attacker/db')).toBe(false);
    expect(isLocalHost('postgresql://a:b@db.localhost.evil.com:5432/db')).toBe(false);
  });
  it('refuses a host, hostaddr or port override in the query', () => {
    expect(isLocalHost('postgresql://u:p@localhost/db?host=prod.example.com')).toBe(false);
    expect(isLocalHost('postgresql://u:p@localhost/db?hostaddr=10.0.0.5')).toBe(false);
    expect(isLocalHost('postgresql://u:p@localhost/db?port=6543')).toBe(false);
    expect(isLocalHost('postgresql://u:p@localhost/db?sslmode=disable&HOST=x')).toBe(false);
  });
  it('refuses userinfo tricks, IPv6 and unparseable values', () => {
    expect(isLocalHost('postgresql://a@localhost:x@evil.com/db')).toBe(false);
    expect(isLocalHost('postgresql://a:b@[::1]:5432/db')).toBe(false);
    expect(isLocalHost('not a url')).toBe(false);
    expect(isLocalHost('')).toBe(false);
  });
});

describe('hostOf', () => {
  it('prints the resolved host and port without credentials', () => {
    const out = hostOf('postgresql://secretuser:secretpw@127.0.0.1:56322/postgres');
    expect(out).toBe('127.0.0.1:56322');
    expect(out).not.toContain('secret');
  });
  it('prints the resolved host when the query overrides it', () => {
    expect(hostOf('postgresql://u:p@localhost/db?host=prod.example.com&port=6543')).toBe(
      'prod.example.com:6543'
    );
  });
  it('does not echo an unparseable value', () => {
    expect(hostOf('not a url with secret')).toBe('(unparseable PG_URL)');
  });
});

describe('decideClientMatch', () => {
  it('creates when nothing matches', () => {
    expect(decideClientMatch(target, [row({})])).toEqual({ action: 'create' });
  });
  it('matches by name case-insensitively and keeps the slug', () => {
    const r = row({ name: 'EL PUEBLITO', slug: 'El Pueblito' });
    expect(decideClientMatch(target, [r])).toEqual({ action: 'use', row: r, via: 'name' });
  });
  it('falls back to slug', () => {
    const r = row({ name: 'Pueblito', slug: 'el-pueblito' });
    expect(decideClientMatch(target, [r])).toEqual({ action: 'use', row: r, via: 'slug' });
  });
  it('errors on two name matches', () => {
    const d = decideClientMatch(target, [
      row({ id: '1', name: 'El Pueblito', slug: 'a' }),
      row({ id: '2', name: 'el pueblito', slug: 'b' }),
    ]);
    expect(d.action).toBe('error');
  });
});

describe('helpers', () => {
  it('flags slugs unusable in Storage paths', () => {
    expect(isStorageSlug('el-pueblito')).toBe(true);
    expect(isStorageSlug('El Pueblito')).toBe(false);
    expect(isStorageSlug('-x')).toBe(false);
  });
  it('recognizes Ozark names', () => {
    expect(isOzarkName('Ozark Natural Steak Co')).toBe(true);
    expect(isOzarkName('ozark natural steak')).toBe(true);
    expect(isOzarkName('ONSC')).toBe(true);
    expect(isOzarkName('El Pueblito')).toBe(false);
  });
});

describe('parseSeedArgs', () => {
  it('reads --dry-run and --remote in any order and alone', () => {
    expect(parseSeedArgs([])).toEqual({ remote: false, dryRun: false });
    expect(parseSeedArgs(['--dry-run'])).toEqual({ remote: false, dryRun: true });
    expect(parseSeedArgs(['--remote', '--dry-run'])).toEqual({ remote: true, dryRun: true });
    expect(parseSeedArgs(['--dry-run', '--remote'])).toEqual({ remote: true, dryRun: true });
  });
});

describe('runSeed', () => {
  /** A stand-in for lib/db tx: records what it did, rolls back when the body throws. */
  function fakeTx() {
    const log: string[] = [];
    const tx = async <T,>(fn: (c: string) => Promise<T>): Promise<T> => {
      log.push('begin');
      try {
        const out = await fn('client');
        log.push('commit');
        return out;
      } catch (err) {
        log.push('rollback');
        throw err;
      }
    };
    return { tx, log };
  }

  it('commits and returns the report on a real run', async () => {
    const { tx, log } = fakeTx();
    const report = await runSeed(tx, false, async (c) => {
      log.push(`write with ${c}`);
      return 3;
    });
    expect(report).toBe(3);
    expect(log).toEqual(['begin', 'write with client', 'commit']);
  });

  it('runs the same writes on a dry run, then rolls back and still returns the report', async () => {
    const { tx, log } = fakeTx();
    const report = await runSeed(tx, true, async (c) => {
      log.push(`write with ${c}`);
      return 3;
    });
    expect(report).toBe(3);
    expect(log).toEqual(['begin', 'write with client', 'rollback']);
  });

  it('passes a real failure through on a dry run', async () => {
    const { tx, log } = fakeTx();
    await expect(
      runSeed(tx, true, async () => {
        throw new Error('duplicate slug');
      }),
    ).rejects.toThrow('duplicate slug');
    expect(log).toEqual(['begin', 'rollback']);
  });
});

describe('summaryLine', () => {
  it('says what was written on a real run', () => {
    expect(summaryLine(0, false)).toBe('Done. 0 changes.');
    expect(summaryLine(1, false)).toBe('Done. 1 change.');
  });

  it('says nothing was written on a dry run', () => {
    expect(summaryLine(4, true)).toBe('Dry run, nothing written. 4 changes would be made.');
    expect(summaryLine(1, true)).toBe('Dry run, nothing written. 1 change would be made.');
  });
});
