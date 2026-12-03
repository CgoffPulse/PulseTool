import { describe, expect, it } from 'vitest';
import { PLATFORMS, platformShortName, postPostedState, postedCounts } from './platforms';
import type { Post, PostPlatform } from './types';

const post = (id: string) => ({ id }) as Post;
const pp = (post_id: string, platform: string, posted: boolean): PostPlatform => ({
  id: `${post_id}-${platform}`,
  post_id,
  platform,
  posted_at: posted ? '2026-12-01T10:00:00Z' : null,
});

describe('PLATFORMS', () => {
  it('lists the five platforms in order', () => {
    expect([...PLATFORMS]).toEqual([
      'Instagram',
      'Facebook',
      'TikTok',
      'Google Business',
      'LinkedIn',
    ]);
  });
});

describe('postPostedState', () => {
  it('is not_posted when no platform has posted_at', () => {
    expect(postPostedState([pp('a', 'Instagram', false), pp('a', 'Facebook', false)])).toBe('not_posted');
  });
  it('is partially_posted when some do', () => {
    expect(postPostedState([pp('a', 'Instagram', true), pp('a', 'Facebook', false)])).toBe('partially_posted');
  });
  it('is posted when all do', () => {
    expect(postPostedState([pp('a', 'Instagram', true), pp('a', 'Facebook', true)])).toBe('posted');
  });
  it('is not_posted with no platforms', () => {
    expect(postPostedState([])).toBe('not_posted');
  });
});

describe('postedCounts', () => {
  it('counts posts, not platform rows', () => {
    const rows = [pp('a', 'Instagram', true), pp('a', 'Facebook', true)];
    expect(postedCounts([post('a')], rows)).toEqual({ posts: 1, posted: 1, partially: 0 });
  });
  it('counts a partially posted post under partially, not posted', () => {
    const rows = [pp('a', 'Instagram', true), pp('a', 'Facebook', false)];
    expect(postedCounts([post('a')], rows)).toEqual({ posts: 1, posted: 0, partially: 1 });
  });
  it('reports twenty posts on two platforms as twenty', () => {
    const posts = Array.from({ length: 20 }, (_, i) => post(`p${i}`));
    const rows = posts.flatMap(p => [pp(p.id, 'Instagram', true), pp(p.id, 'Facebook', true)]);
    expect(postedCounts(posts, rows)).toEqual({ posts: 20, posted: 20, partially: 0 });
  });
  it('ignores platform rows of posts not in the list and counts posts without rows as not posted', () => {
    const rows = [pp('x', 'Instagram', true)];
    expect(postedCounts([post('a')], rows)).toEqual({ posts: 1, posted: 0, partially: 0 });
  });
});

describe('platformShortName', () => {
  it('shortens every known platform and passes unknown names through', () => {
    expect(PLATFORMS.map(platformShortName)).toEqual(['IG', 'FB', 'TT', 'GBP', 'LI']);
    expect(platformShortName('Pinterest')).toBe('Pinterest');
  });
});
