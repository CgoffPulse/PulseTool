import { addMonths, differenceInCalendarDays, format, getDaysInMonth, parseISO } from 'date-fns';
import type { CalendarState } from './review';
import type { MonthRow } from './types';

/** The day of the month before a calendar's month it goes to the client by, when none is stored. */
export const DEFAULT_REVIEW_DUE_DAY = 20;

/** A send-by date this many calendar days away, or fewer, is due soon. */
export const DUE_SOON_DAYS = 3;

export type SendStatus = 'late' | 'due_soon' | 'on_track';

/**
 * The yyyy-mm-dd a monthly calendar should go to the client by: day
 * `review_due_day` of the month before its month, clamped to that month's last
 * day. December 2026 is due Nov 20, 2026. Campaigns have no send-by date.
 * Dates are date-only strings throughout, so no zone shifts a day.
 */
export function sendByDate(month: Pick<MonthRow, 'kind' | 'month' | 'review_due_day'>): string | null {
  if (month.kind !== 'monthly') return null;
  const prev = addMonths(parseISO(month.month.slice(0, 7) + '-01'), -1);
  const day = Math.min(Math.max(1, Math.trunc(month.review_due_day)), getDaysInMonth(prev));
  return format(new Date(prev.getFullYear(), prev.getMonth(), day), 'yyyy-MM-dd');
}

/**
 * Whether a calendar not yet with the client is on time to send. `today` is
 * the Chicago date (yyyy-mm-dd, from `chicagoToday`). Null for a calendar with
 * the client or approved, and for one with no send-by date.
 */
export function sendStatus(state: CalendarState, sendBy: string | null, today: string): SendStatus | null {
  if (state !== 'draft' && state !== 'changes_requested') return null;
  if (sendBy === null) return null;
  const days = differenceInCalendarDays(parseISO(sendBy), parseISO(today));
  if (days < 0) return 'late';
  if (days <= DUE_SOON_DAYS) return 'due_soon';
  return 'on_track';
}

/** A send-by date as "Nov 20". */
export function sendByLabel(sendBy: string): string {
  return format(parseISO(sendBy), 'MMM d');
}
