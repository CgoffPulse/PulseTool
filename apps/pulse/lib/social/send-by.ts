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
  const stored = month.review_due_day;
  // A missing or out of range day falls back to the default instead of throwing.
  const due = Number.isFinite(stored) && stored >= 1 ? Math.trunc(stored) : DEFAULT_REVIEW_DUE_DAY;
  const day = Math.min(due, getDaysInMonth(prev));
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

/**
 * A send-by date as "Nov 20", or "Oct 20, 2025" when it falls outside the
 * Chicago year of `today` (yyyy-mm-dd).
 */
export function sendByLabel(sendBy: string, today: string): string {
  return format(parseISO(sendBy), sendBy.slice(0, 4) === today.slice(0, 4) ? 'MMM d' : 'MMM d, yyyy');
}

export interface SendByCopy {
  status: SendStatus;
  /** Overview cell: "Send by Nov 20", "Late to resend, due Nov 20". */
  short: string;
  /** Send panel: "Send to the client by Nov 20." */
  panel: string;
}

/**
 * The send-by wording for a calendar not yet with the client. A calendar sent
 * back with changes went out once already, so it is "resend". Null whenever
 * `sendStatus` is null.
 */
export function sendByCopy(state: CalendarState, sendBy: string | null, today: string): SendByCopy | null {
  const status = sendStatus(state, sendBy, today);
  if (status === null || sendBy === null) return null;
  const verb = state === 'changes_requested' ? 'resend' : 'send';
  const Verb = verb === 'send' ? 'Send' : 'Resend';
  const date = sendByLabel(sendBy, today);
  return {
    status,
    short: status === 'late' ? `Late to ${verb}, due ${date}` : `${Verb} by ${date}`,
    panel:
      status === 'late'
        ? `${Verb} to the client by ${date}. This calendar is late.`
        : `${Verb} to the client by ${date}.`,
  };
}
