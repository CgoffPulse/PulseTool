import { linkStatus } from './link-status';
import { NOT_ACTIVE_MESSAGE, REVISED_MESSAGE, UNAVAILABLE_MESSAGE } from './review-messages';
import { resolveReviewToken } from './review-queries';
import type { ReviewLink, ReviewVerdict } from './types';

export type ReviewView =
  | { kind: 'message'; message: string }
  | {
      kind: 'calendar';
      status: 'active' | 'answered';
      link: ReviewLink;
      verdict: ReviewVerdict | null;
      clientName: string;
      /** Only for prefix-checking `storage:` refs before signing. Never rendered. */
      clientSlug: string;
      contactName: string | null;
    };

/**
 * What `/review/<token>` shows. A failed lookup is temporary and says so; only
 * a malformed, unknown, revoked or expired link is "no longer active".
 * Logs the error message only, never the token.
 */
export async function loadReviewView(token: string, now: Date): Promise<ReviewView> {
  let resolved: Awaited<ReturnType<typeof resolveReviewToken>>;
  try {
    resolved = await resolveReviewToken(token);
  } catch (err) {
    console.error('review page: link lookup failed:', err instanceof Error ? err.message : 'unknown error');
    return { kind: 'message', message: UNAVAILABLE_MESSAGE };
  }
  if (!resolved) return { kind: 'message', message: NOT_ACTIVE_MESSAGE };

  const { link, verdict, hasNewerLink, clientName, clientSlug, contactName } = resolved;
  const status = linkStatus(link, verdict, hasNewerLink, now);
  if (status === 'superseded') return { kind: 'message', message: REVISED_MESSAGE };
  if (status === 'revoked' || status === 'expired') return { kind: 'message', message: NOT_ACTIVE_MESSAGE };
  return { kind: 'calendar', status, link, verdict, clientName, clientSlug, contactName };
}
