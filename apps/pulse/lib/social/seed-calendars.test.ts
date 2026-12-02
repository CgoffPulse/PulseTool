import { describe, expect, it } from 'vitest';
import {
  SEED_CLIENTS,
  decideClientMatch,
  isLocalHost,
  isOzarkName,
  isStorageSlug,
  mapLegacyPlatform,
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
  it('accepts only 127.0.0.1 and localhost', () => {
    expect(isLocalHost('postgresql://a:b@127.0.0.1:56322/postgres')).toBe(true);
    expect(isLocalHost('postgresql://a:b@localhost:5432/db')).toBe(true);
    expect(isLocalHost('postgresql://x:y@example.invalid:5432/db')).toBe(false);
    expect(isLocalHost('postgresql://a:b@db.localhost.evil.com:5432/db')).toBe(false);
    expect(isLocalHost('not a url')).toBe(false);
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
