import type { Post, PostPlatform } from './types';

export const PLATFORMS = [
  'Instagram',
  'Facebook',
  'TikTok',
  'Google Business',
  'LinkedIn',
] as const;

const SHORT_NAME: Record<(typeof PLATFORMS)[number], string> = {
  Instagram: 'IG',
  Facebook: 'FB',
  TikTok: 'TT',
  'Google Business': 'GBP',
  LinkedIn: 'LI',
};

/** A short chip label for the planning grid. The full name goes in the title and aria-label. */
export function platformShortName(name: string): string {
  return (SHORT_NAME as Record<string, string>)[name] ?? name;
}

export type PostedState = 'not_posted' | 'partially_posted' | 'posted';

export function postPostedState(platforms: PostPlatform[]): PostedState {
  if (platforms.length === 0) return 'not_posted';
  const posted = platforms.filter(p => p.posted_at !== null).length;
  if (posted === 0) return 'not_posted';
  return posted === platforms.length ? 'posted' : 'partially_posted';
}

export function postedCounts(
  posts: Post[],
  platforms: PostPlatform[]
): { posts: number; posted: number; partially: number } {
  const byPost = new Map<string, PostPlatform[]>();
  for (const row of platforms) {
    const list = byPost.get(row.post_id);
    if (list) list.push(row);
    else byPost.set(row.post_id, [row]);
  }
  let posted = 0;
  let partially = 0;
  for (const p of posts) {
    const state = postPostedState(byPost.get(p.id) ?? []);
    if (state === 'posted') posted += 1;
    else if (state === 'partially_posted') partially += 1;
  }
  return { posts: posts.length, posted, partially };
}
