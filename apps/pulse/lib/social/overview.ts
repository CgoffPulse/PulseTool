import { addMonths, differenceInBusinessDays, endOfMonth, format, parseISO } from 'date-fns';
import { chicagoMonthStart, chicagoToday } from './format-date';
import { calendarLabel, calendarState, type CalendarState } from './review';
import { DEFAULT_REVIEW_DUE_DAY, sendByDate, sendStatus, type SendStatus } from './send-by';
import { PULSE_HOUSE_SLUG, type CalendarKind, type MonthRow, type ReviewLink, type ReviewVerdict } from './types';

export const REVIEW_WINDOW_BUSINESS_DAYS = 3;

/**
 * The agency's own client record. It holds Pulse's internal work, not a
 * content calendar, so the overview and the campaign form leave it out.
 */
export const AGENCY_CLIENT_SLUG = PULSE_HOUSE_SLUG;

/** Clients with content calendars: the content service line, never the agency itself. */
export function contentClients<T extends { slug: string; service_lines: string[] }>(clients: T[]): T[] {
  return clients.filter((c) => c.service_lines.includes('content') && c.slug !== AGENCY_CLIENT_SLUG);
}

/** `current` is this month and next; `all` is every month from this one on. */
export type OverviewView = 'current' | 'all';

/** The view from `?view=`. Anything but `all` is the default. */
export function overviewView(value: string | string[] | undefined): OverviewView {
  return value === 'all' ? 'all' : 'current';
}

export interface OverviewWindow {
  /** Chicago today, yyyy-mm-dd. */
  today: string;
  /** First day of this Chicago month. */
  thisMonth: string;
  /** First day of next month. */
  nextMonth: string;
  /** Monthly calendars up to this month start, or null for no upper bound. */
  lastMonth: string | null;
  /** Campaigns starting on or before this day, or null for no bound. */
  campaignStartBy: string | null;
  /**
   * Sent back calendars show from this month start on (monthly by month,
   * campaigns by their end), or null for every month. Waiting calendars
   * always show.
   */
  sentBackSince: string | null;
}

/** How many months back a calendar sent back with changes stays in the default view. */
export const SENT_BACK_MONTHS = 2;

/** The months and days a view shows, in Chicago time whatever the server zone. */
export function overviewWindow(now: Date, view: OverviewView): OverviewWindow {
  const thisMonth = chicagoMonthStart(now);
  const next = addMonths(parseISO(thisMonth), 1);
  const nextMonth = format(next, 'yyyy-MM-dd');
  return {
    today: chicagoToday(now),
    thisMonth,
    nextMonth,
    lastMonth: view === 'all' ? null : nextMonth,
    campaignStartBy: view === 'all' ? null : format(endOfMonth(next), 'yyyy-MM-dd'),
    sentBackSince:
      view === 'all' ? null : format(addMonths(parseISO(thisMonth), -SENT_BACK_MONTHS), 'yyyy-MM-dd'),
  };
}

/**
 * Whether a calendar belongs in the overview. A calendar waiting on the client
 * (overdue or expired included) shows in every view, whatever its month. One
 * sent back with changes shows in every view from `sentBackSince` on, judged by
 * its month, or by its end for a campaign. Otherwise a monthly calendar shows inside the window and
 * a campaign shows while it has not ended and, in the default view, once it
 * starts by the end of next month.
 */
export function showInOverview(
  month: Pick<MonthRow, 'kind' | 'month' | 'range_start' | 'range_end'>,
  state: CalendarState,
  win: OverviewWindow,
): boolean {
  if (state === 'sent_for_review') return true;
  if (state === 'changes_requested') {
    const last = month.kind === 'campaign' ? (month.range_end ?? month.month) : month.month;
    if (win.sentBackSince === null || last >= win.sentBackSince) return true;
  }
  if (month.kind === 'campaign') {
    if (month.range_end !== null && month.range_end < win.today) return false;
    return win.campaignStartBy === null || month.range_start === null || month.range_start <= win.campaignStartBy;
  }
  return month.month >= win.thisMonth && (win.lastMonth === null || month.month <= win.lastMonth);
}

export interface OverviewInput {
  clients: Array<{ id: string; name: string; slug: string; service_lines: string[] }>;
  months: MonthRow[];
  /** Per month, grouped in SQL with the same rules as `postedCounts`. */
  counts: Array<{ month_id: string; posts: number; posted: number; partially: number }>;
  links: ReviewLink[];
  verdicts: ReviewVerdict[];
}

export interface OverviewRow {
  clientName: string;
  clientSlug: string;
  /** Empty for a client with no calendar row yet this month. */
  monthId: string;
  kind: CalendarKind;
  /** yyyy-mm, the month page segment. */
  monthSlug: string;
  calendarLabel: string;
  state: CalendarState;
  posts: number;
  posted: number;
  /** Set only while the calendar waits on the client. */
  sentAt: string | null;
  /** Null while the link is expired: an expired link no longer ages. */
  businessDaysOutstanding: number | null;
  overdue: boolean;
  /** The calendar is unanswered and its newest link is past `expires_at`. */
  linkExpired: boolean;
  /** yyyy-mm-dd the calendar should go to the client by; null for a campaign. */
  sendBy: string | null;
  /** Set only for a draft or sent back calendar with a send-by date. */
  sendStatus: SendStatus | null;
}

/** Whole business days after `from`, up to and including `to`. Never negative. */
export function businessDaysBetween(from: Date, to: Date): number {
  return Math.max(0, differenceInBusinessDays(to, from));
}

export function calendarHref(row: Pick<OverviewRow, 'clientSlug' | 'kind' | 'monthId' | 'monthSlug'>): string {
  return row.kind === 'campaign'
    ? `/clients/${row.clientSlug}/campaigns/${row.monthId}/calendar`
    : `/clients/${row.clientSlug}/months/${row.monthSlug}/calendar`;
}

function newestByCreated(links: ReviewLink[]): ReviewLink | null {
  let best: ReviewLink | null = null;
  for (const l of links) {
    if (l.revoked_at) continue;
    if (!best || Date.parse(l.created_at) > Date.parse(best.created_at)) best = l;
  }
  return best;
}

function group<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = out.get(k);
    if (list) list.push(it);
    else out.set(k, [it]);
  }
  return out;
}

/**
 * Pure: every date comes from `today`, the current instant. Calendar days
 * (this month, today, business days waited) are Chicago days whatever the
 * server zone.
 */
export function buildOverview(input: OverviewInput, today: Date, view: OverviewView = 'all'): OverviewRow[] {
  const win = overviewWindow(today, view);
  const thisMonth = win.thisMonth;
  const thisMonthSlug = thisMonth.slice(0, 7);
  const todayIso = win.today;

  const clients = contentClients(input.clients);
  const linksByMonth = group(input.links, (l) => l.artifact_id);
  const countsByMonth = new Map(input.counts.map((c) => [c.month_id, c]));
  const verdictByLink = new Map<string, ReviewVerdict>();
  for (const v of input.verdicts) {
    const cur = verdictByLink.get(v.portal_token_id);
    if (!cur || Date.parse(v.responded_at) > Date.parse(cur.responded_at)) {
      verdictByLink.set(v.portal_token_id, v);
    }
  }

  const rows: OverviewRow[] = [];

  for (const client of clients) {
    let hasThisMonth = false;
    for (const month of input.months.filter((m) => m.client_id === client.id)) {
      const link = newestByCreated(linksByMonth.get(month.id) ?? []);
      const verdict = link ? (verdictByLink.get(link.id) ?? null) : null;
      const state = calendarState(link, verdict);
      const waiting = state === 'sent_for_review';

      if (month.kind === 'monthly' && month.month === thisMonth) hasThisMonth = true;

      // A late answer from the past must stay visible until it arrives.
      if (!showInOverview(month, state, win)) continue;

      const counts = countsByMonth.get(month.id) ?? { posts: 0, posted: 0 };
      const linkExpired = waiting && link !== null && Date.parse(link.expires_at) <= today.getTime();
      const sendBy = sendByDate(month);
      const outstanding =
        waiting && link && !linkExpired
          ? businessDaysBetween(parseISO(chicagoToday(new Date(link.created_at))), parseISO(todayIso))
          : null;

      rows.push({
        clientName: client.name,
        clientSlug: client.slug,
        monthId: month.id,
        kind: month.kind,
        monthSlug: month.month.slice(0, 7),
        calendarLabel: calendarLabel(month),
        state,
        posts: counts.posts,
        posted: counts.posted,
        sentAt: waiting && link ? link.created_at : null,
        businessDaysOutstanding: outstanding,
        overdue: outstanding !== null && outstanding > REVIEW_WINDOW_BUSINESS_DAYS,
        linkExpired,
        sendBy,
        sendStatus: sendStatus(state, sendBy, todayIso),
      });
    }

    if (!hasThisMonth) {
      const sendBy = sendByDate({ kind: 'monthly', month: thisMonth, review_due_day: DEFAULT_REVIEW_DUE_DAY });
      rows.push({
        clientName: client.name,
        clientSlug: client.slug,
        monthId: '',
        kind: 'monthly',
        monthSlug: thisMonthSlug,
        calendarLabel: format(parseISO(thisMonth), 'MMMM yyyy'),
        state: 'draft',
        posts: 0,
        posted: 0,
        sentAt: null,
        businessDaysOutstanding: null,
        overdue: false,
        linkExpired: false,
        sendBy,
        sendStatus: sendStatus('draft', sendBy, todayIso),
      });
    }
  }

  // Waiting rows first, then expired rows (a stalled calendar must not sink
  // out of sight), then calendars late to send, then everything else.
  const tier = (r: OverviewRow): number =>
    r.businessDaysOutstanding !== null ? 0 : r.linkExpired ? 1 : r.sendStatus === 'late' ? 2 : 3;

  return rows.sort((a, b) => {
    const ta = tier(a);
    const tb = tier(b);
    if (ta !== tb) return ta - tb;
    if (ta === 0) {
      const d = (b.businessDaysOutstanding as number) - (a.businessDaysOutstanding as number);
      if (d !== 0) return d;
    }
    if (ta <= 1) {
      const t = Date.parse(a.sentAt as string) - Date.parse(b.sentAt as string);
      if (t !== 0) return t;
    }
    if (ta === 2) {
      // Earliest send-by first: the one most overdue to send.
      const d = (a.sendBy as string).localeCompare(b.sendBy as string);
      if (d !== 0) return d;
    }
    return (
      a.clientName.localeCompare(b.clientName) ||
      a.monthSlug.localeCompare(b.monthSlug) ||
      a.calendarLabel.localeCompare(b.calendarLabel)
    );
  });
}

export interface NotStartedLine {
  /** yyyy-mm */
  monthSlug: string;
  /** "December 2026" */
  monthLabel: string;
  /** `late`: the client's calendar for this month is past its send-by date. */
  clients: Array<{ name: string; slug: string; href: string; late: boolean }>;
}

/**
 * Monthly drafts with no posts are not worth a table row each. They come out
 * of the table as one "Not started" line per month, oldest month first, each
 * client linking to its planning page. Campaigns always keep their row.
 */
export function splitNotStarted(rows: OverviewRow[]): { rows: OverviewRow[]; notStarted: NotStartedLine[] } {
  const kept: OverviewRow[] = [];
  const byMonth = new Map<string, NotStartedLine>();
  for (const r of rows) {
    if (r.kind !== 'monthly' || r.state !== 'draft' || r.posts > 0) {
      kept.push(r);
      continue;
    }
    let line = byMonth.get(r.monthSlug);
    if (!line) {
      line = { monthSlug: r.monthSlug, monthLabel: r.calendarLabel, clients: [] };
      byMonth.set(r.monthSlug, line);
    }
    line.clients.push({
      name: r.clientName,
      slug: r.clientSlug,
      href: `/clients/${r.clientSlug}/months/${r.monthSlug}/planning`,
      late: r.sendStatus === 'late',
    });
  }
  const notStarted = [...byMonth.values()].sort((a, b) => a.monthSlug.localeCompare(b.monthSlug));
  for (const line of notStarted) line.clients.sort((a, b) => a.name.localeCompare(b.name));
  return { rows: kept, notStarted };
}
