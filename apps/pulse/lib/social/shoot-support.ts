import { shiftDate } from './campaign';

export type CalendarMode = 'month' | 'campaign';

export const CAMPAIGN_SHOOT_NOTE = 'Shoots on campaign calendars are coming.';

/**
 * Campaigns are post only for now: shoot bundles, shot-list links and shoot
 * badges all resolve through the monthly calendar, which a campaign is not.
 */
export function shootSupport(mode: CalendarMode): { allowShoots: boolean; note: string | null } {
  return mode === 'campaign'
    ? { allowShoots: false, note: CAMPAIGN_SHOOT_NOTE }
    : { allowShoots: true, note: null };
}

/** The shoots a view may show or link to. Always empty for a campaign. */
export function visibleShoots<T>(mode: CalendarMode, shoots: T[]): T[] {
  return shootSupport(mode).allowShoots ? shoots : [];
}

/**
 * Planning grid column headings, in order. The Shoot column is inert on a
 * campaign, so it goes away with the per-post shoot select.
 */
export function planningColumns(allowShoots: boolean): string[] {
  return [
    'Date',
    'Time',
    'Pillar',
    'Type',
    'Description / hook',
    'Platforms',
    ...(allowShoots ? ['Shoot'] : []),
    'Status',
  ];
}

/**
 * The date a new post lands on for a campaign: the first day in its range with
 * no post yet, so new posts spread across the range instead of stacking on one
 * day. When every day has a post, or the range is unknown, it is the anchor,
 * else the range start. Null means the caller keeps its own default (today),
 * which is what a monthly calendar always does.
 */
export function newPostAnchorDate(
  mode: CalendarMode,
  campaign: { anchor_date: string | null; range_start: string | null; range_end?: string | null },
  postDates: string[] = [],
): string | null {
  if (mode !== 'campaign') return null;
  const fallback = campaign.anchor_date ?? campaign.range_start ?? null;
  const { range_start: start, range_end: end } = campaign;
  if (!start || !end || end < start) return fallback;
  const taken = new Set(postDates);
  // A campaign is weeks long; the cap only guards against a malformed range.
  for (let day = start, i = 0; day <= end && i < 366; day = shiftDate(day, 1), i++) {
    if (!taken.has(day)) return day;
  }
  return fallback;
}
