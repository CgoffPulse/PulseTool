import { describe, expect, it } from 'vitest';
import { storagePathForRef, storageRef } from './storage';
import { mintToken } from './tokens';
import { linkStatus } from './link-status';
import {
  SCALE_CLIENT_COUNT,
  isLocalHttpUrl,
  planScaleClient,
  scaleName,
  scaleSlug,
} from './seed-scale';

let i = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++i).padStart(12, '0')}`;
const today = new Date(2026, 11, 2);
const plan = (n: number) => planScaleClient({ n, today, uuid, mint: mintToken });

describe('scale seed marker', () => {
  it('names fifteen clients with padded slugs', () => {
    expect(SCALE_CLIENT_COUNT).toBe(15);
    expect(scaleSlug(1)).toBe('scale-client-01');
    expect(scaleSlug(15)).toBe('scale-client-15');
    expect(scaleName(7)).toBe('Scale Client 07');
  });
});

describe('isLocalHttpUrl', () => {
  it('accepts local Supabase URLs only', () => {
    expect(isLocalHttpUrl('http://127.0.0.1:56321')).toBe(true);
    expect(isLocalHttpUrl('http://localhost:54321')).toBe(true);
    expect(isLocalHttpUrl('https://abc.supabase.co')).toBe(false);
    expect(isLocalHttpUrl('http://localhost.evil.com')).toBe(false);
    expect(isLocalHttpUrl('http://a@evil.com')).toBe(false);
    expect(isLocalHttpUrl('http://u:p@localhost')).toBe(false);
    expect(isLocalHttpUrl(undefined)).toBe(false);
    expect(isLocalHttpUrl('not a url')).toBe(false);
  });
});

describe('planScaleClient', () => {
  const p = plan(3);

  it('makes two contacts, 24 monthly calendars and two campaigns', () => {
    expect(p.contacts).toHaveLength(2);
    expect(p.months.filter((m) => m.kind === 'monthly')).toHaveLength(24);
    expect(p.months.filter((m) => m.kind === 'campaign')).toHaveLength(2);
  });

  it('puts 18 to 24 posts in every calendar on 1 to 3 platforms with 1 to 3 assets', () => {
    for (const m of p.months) {
      const n = p.posts.filter((x) => x.month_id === m.id).length;
      expect(n).toBeGreaterThanOrEqual(18);
      expect(n).toBeLessThanOrEqual(24);
    }
    for (const post of p.posts) {
      const plats = p.platforms.filter((x) => x.post_id === post.id);
      const assets = p.assets.filter((x) => x.post_id === post.id);
      expect(plats.length).toBeGreaterThanOrEqual(1);
      expect(plats.length).toBeLessThanOrEqual(3);
      expect(new Set(plats.map((x) => x.platform)).size).toBe(plats.length);
      expect(assets.length).toBeGreaterThanOrEqual(1);
      expect(assets.length).toBeLessThanOrEqual(3);
    }
  });

  it('keeps every asset path under the client, calendar and post prefix', () => {
    const monthOf = new Map(p.posts.map((x) => [x.id, x.month_id]));
    for (const a of p.assets) {
      expect(a.provider_ref.startsWith(`${p.client.slug}/${monthOf.get(a.post_id)}/${a.post_id}/`)).toBe(true);
      expect(storagePathForRef(storageRef(a.provider_ref), p.client.slug)).toBe(a.provider_ref);
    }
    expect(p.assets.filter((a) => a.real).length).toBe(p.months.length);
  });

  it('answers every past calendar, with some superseded and some revoked links', () => {
    const past = p.months.filter((m) =>
      m.kind === 'monthly' ? m.month < '2026-12-01' : (m.range_end as string) < '2026-12-02',
    );
    expect(past).toHaveLength(19);
    const verdictOf = new Map(p.verdicts.map((v) => [v.portal_token_id, v]));
    for (const m of past) {
      const links = p.links.filter((l) => l.artifact_id === m.id);
      const newest = links[links.length - 1];
      expect(newest.revoked_at).toBeNull();
      expect(verdictOf.get(newest.id)).toBeDefined();
    }
    expect(p.links.some((l) => l.revoked_at && verdictOf.has(l.id))).toBe(true);
    expect(p.links.some((l) => l.revoked_at && !verdictOf.has(l.id))).toBe(true);
    expect(p.verdicts.some((v) => v.verdict === 'changes_requested')).toBe(true);
  });

  it('gives an odd client an active link on the current month', () => {
    const unanswered = (x: ReturnType<typeof plan>) =>
      x.links.filter((l) => !x.verdicts.some((v) => v.portal_token_id === l.id) && !l.revoked_at);
    // Client 3: the current month and the running campaign.
    expect(unanswered(p)).toHaveLength(2);
    for (const l of unanswered(p)) expect(linkStatus(l, null, false, today)).toBe('active');
    expect(unanswered(plan(2))).toHaveLength(0);
    for (const l of p.links) expect(l.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
