import { addDays, differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import type { Post } from './types';
import { campaignRangeText } from './review';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function day(iso: string): Date {
  return parseISO(iso);
}

/** Signed whole calendar days from `oldAnchor` to `newAnchor`. */
export function anchorShiftDays(oldAnchor: string, newAnchor: string): number {
  return differenceInCalendarDays(day(newAnchor), day(oldAnchor));
}

/** Move a yyyy-mm-dd date by whole days. */
export function shiftDate(iso: string, days: number): string {
  return format(addDays(day(iso), days), 'yyyy-MM-dd');
}

/**
 * The `months.month` value for a campaign: the first day of the month its
 * range starts in. The column is NOT NULL and campaigns have no month of their own.
 */
export function anchorMonthStart(rangeStart: string): string {
  return `${rangeStart.slice(0, 7)}-01`;
}

/**
 * Where each post lands when the campaign anchor moves. Every post moves by the
 * same number of days, so the gaps between posts hold. Returns nothing when the
 * anchor has not moved.
 */
export function shiftCampaign(
  posts: Array<Pick<Post, 'id' | 'post_date'>>,
  oldAnchor: string,
  newAnchor: string,
): Array<{ id: string; post_date: string }> {
  const delta = anchorShiftDays(oldAnchor, newAnchor);
  if (delta === 0) return [];
  return posts.map((p) => ({ id: p.id, post_date: shiftDate(p.post_date, delta) }));
}

/** A real calendar day written yyyy-mm-dd. Rejects 2027-02-30. */
export function validDay(iso: string): boolean {
  return ISO_DAY.test(iso) && isValid(day(iso));
}

/** A refusal in house style, or null when the campaign is sound. */
export function validateCampaignInput(input: {
  name: string;
  range_start: string;
  range_end: string;
  anchor_date: string;
}): string | null {
  if (!input.name.trim()) return 'Give the campaign a name.';
  if (!validDay(input.range_start) || !validDay(input.range_end) || !validDay(input.anchor_date)) {
    return 'Enter the start, end and anchor dates.';
  }
  if (input.range_end < input.range_start) return 'The end date cannot be before the start date.';
  if (input.anchor_date < input.range_start || input.anchor_date > input.range_end) {
    return 'The anchor date must fall inside the date range.';
  }
  return null;
}

export interface AnchorMovePreview {
  /** Signed days; 0 when the anchor does not move. */
  days: number;
  rangeStart: string;
  rangeEnd: string;
  /** "Moves 2 posts and the range 7 days later: Jan 19 to Feb 15, 2027" */
  text: string;
}

/**
 * What moving the anchor will do, before it is done: how many posts move, by
 * how many days, and where the range lands. Mirrors setCampaignAnchor, which
 * shifts every post, the range and the anchor by the same number of days.
 */
export function anchorMovePreview(input: {
  anchor: string;
  newAnchor: string;
  rangeStart: string;
  rangeEnd: string;
  postCount: number;
}): AnchorMovePreview {
  const days = anchorShiftDays(input.anchor, input.newAnchor);
  const rangeStart = shiftDate(input.rangeStart, days);
  const rangeEnd = shiftDate(input.rangeEnd, days);
  const n = Math.abs(days);
  const what =
    input.postCount > 0
      ? `${input.postCount} ${input.postCount === 1 ? 'post' : 'posts'} and the range`
      : 'the range';
  const when = `${n} ${n === 1 ? 'day' : 'days'} ${days < 0 ? 'earlier' : 'later'}`;
  return {
    days,
    rangeStart,
    rangeEnd,
    text: `Moves ${what} ${when}: ${campaignRangeText(rangeStart, rangeEnd)}`,
  };
}
