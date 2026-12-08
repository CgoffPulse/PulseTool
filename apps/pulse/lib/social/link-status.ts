import type { ReviewVerdict } from './types';

export type LinkStatus = 'active' | 'answered' | 'superseded' | 'revoked' | 'expired';

/**
 * What a client sees when they open a review link. Precedence:
 * superseded (a newer link exists for the calendar, revoked or not) wins over
 * everything, then revoked, then answered, then expired. An answered link
 * keeps showing its answer after it expires; a revoked one shows nothing.
 */
export function linkStatus(
  link: { revoked_at: string | null; expires_at: string },
  verdict: ReviewVerdict | null,
  hasNewerLink: boolean,
  now: Date,
): LinkStatus {
  if (hasNewerLink) return 'superseded';
  if (link.revoked_at !== null) return 'revoked';
  if (verdict) return 'answered';
  if (new Date(link.expires_at).getTime() <= now.getTime()) return 'expired';
  return 'active';
}
