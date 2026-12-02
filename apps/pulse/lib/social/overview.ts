import { differenceInBusinessDays, format, parseISO } from 'date-fns';
import { chicagoMonthStart, chicagoToday } from './format-date';
import { calendarLabel, calendarState, type CalendarState } from './review';
import type { CalendarKind, MonthRow, ReviewLink, ReviewVerdict } from './types';

export const REVIEW_WINDOW_BUSINESS_DAYS = 3;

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
export function buildOverview(input: OverviewInput, today: Date): OverviewRow[] {
  const thisMonth = chicagoMonthStart(today);
  const thisMonthSlug = thisMonth.slice(0, 7);
  const todayIso = chicagoToday(today);

  const clients = input.clients.filter((c) => c.service_lines.includes('content'));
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

      const current =
        month.kind === 'campaign'
          ? month.range_end === null || month.range_end >= todayIso
          : month.month >= thisMonth;
      // A late answer from the past must stay visible until it arrives.
      if (!current && !waiting) continue;

      const counts = countsByMonth.get(month.id) ?? { posts: 0, posted: 0 };
      const linkExpired = waiting && link !== null && Date.parse(link.expires_at) <= today.getTime();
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
      });
    }

    if (!hasThisMonth) {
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
      });
    }
  }

  // Waiting rows first, then expired rows (a stalled calendar must not sink
  // out of sight), then everything else.
  const tier = (r: OverviewRow): number =>
    r.businessDaysOutstanding !== null ? 0 : r.linkExpired ? 1 : 2;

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
    return (
      a.clientName.localeCompare(b.clientName) ||
      a.monthSlug.localeCompare(b.monthSlug) ||
      a.calendarLabel.localeCompare(b.calendarLabel)
    );
  });
}
