import { format, parseISO } from 'date-fns';
import type {
  CalendarSnapshot,
  MonthRow,
  Post,
  PostPlatform,
  ReviewLink,
  ReviewVerdict,
  SnapshotPost,
} from './types';

export type CalendarState = 'draft' | 'sent_for_review' | 'approved' | 'changes_requested';

/**
 * The single source of a calendar's display name.
 * Dates are yyyy-mm-dd strings; parseISO reads a date-only string as local
 * midnight, so nothing shifts a day under a non-UTC timezone.
 */
export function calendarLabel(month: MonthRow): string {
  if (month.kind === 'campaign' && month.range_start && month.range_end) {
    const start = parseISO(month.range_start);
    const end = parseISO(month.range_end);
    const sameYear = start.getFullYear() === end.getFullYear();
    const startText = format(start, sameYear ? 'MMM d' : 'MMM d, yyyy');
    const endText = format(end, 'MMM d, yyyy');
    return `${month.name ?? 'Campaign'}, ${startText} to ${endText}`;
  }
  return format(parseISO(month.month), 'MMMM yyyy');
}

/** `link` is the newest non revoked link for the calendar. */
export function calendarState(link: ReviewLink | null, verdict: ReviewVerdict | null): CalendarState {
  if (!link) return 'draft';
  if (!verdict) return 'sent_for_review';
  return verdict.verdict === 'approved' ? 'approved' : 'changes_requested';
}

export function canSendForReview(
  posts: Post[],
  state: CalendarState,
): { ok: true } | { ok: false; reason: string } {
  if (posts.length === 0) return { ok: false, reason: 'This calendar has no posts yet.' };
  if (state === 'sent_for_review') {
    return { ok: false, reason: 'This calendar is already with the client.' };
  }
  if (state === 'approved') return { ok: false, reason: 'This calendar is already approved.' };
  return { ok: true };
}

export function buildSnapshot(
  month: MonthRow,
  posts: Post[],
  platforms: PostPlatform[],
  assetRefsByPost: Record<string, string[]>,
  takenAt: Date,
): CalendarSnapshot {
  const ordered = [...posts].sort((a, b) =>
    a.post_date === b.post_date ? a.sort_index - b.sort_index : a.post_date < b.post_date ? -1 : 1,
  );
  const snapshotPosts: SnapshotPost[] = ordered.map((p) => ({
    post_id: p.id,
    post_date: p.post_date,
    post_time: p.post_time,
    platforms: platforms.filter((pp) => pp.post_id === p.id).map((pp) => pp.platform),
    content_type: p.content_type,
    caption: p.description,
    asset_refs: assetRefsByPost[p.id] ?? [],
  }));
  return {
    calendar_kind: month.kind,
    label: calendarLabel(month),
    posts: snapshotPosts,
    taken_at: takenAt.toISOString(),
  };
}

export function isAddedAfterReview(post: Post, link: ReviewLink | null): boolean {
  if (!link) return false;
  return !link.snapshot.posts.some((p) => p.post_id === post.id);
}
