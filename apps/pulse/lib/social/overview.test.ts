import { afterEach, describe, expect, it } from 'vitest';
import {
  AGENCY_CLIENT_SLUG,
  REVIEW_WINDOW_BUSINESS_DAYS,
  buildOverview,
  businessDaysBetween,
  calendarHref,
  contentClients,
  overviewView,
  overviewWindow,
  showInOverview,
  splitNotStarted,
  type OverviewInput,
  type OverviewRow,
} from './overview';
import type { MonthRow, ReviewLink, ReviewVerdict } from './types';

// 2026-12-03 is a Thursday. Fri 4, Mon 7, Tue 8, Wed 9.
const THU = new Date(2026, 11, 3, 10, 0, 0);
const FRI = new Date(2026, 11, 4, 10, 0, 0);
const MON = new Date(2026, 11, 7, 10, 0, 0);
const NEXT_WED = new Date(2026, 11, 9, 10, 0, 0);

function month(over: Partial<MonthRow> = {}): MonthRow {
  return {
    id: 'm1',
    client_id: 'c1',
    month: '2026-12-01',
    cadence_override: null,
    status: 'draft',
    kind: 'monthly',
    name: null,
    range_start: null,
    range_end: null,
    anchor_date: null,
    sent_at: null,
    built_by: null,
    review_due_day: 20,
    linear_warning: null,
    ...over,
  };
}

function link(over: Partial<ReviewLink> = {}): ReviewLink {
  return {
    id: 'l1',
    client_user_id: 'u1',
    artifact_id: 'm1',
    snapshot: {} as ReviewLink['snapshot'],
    minted_by: 'p1',
    built_by: null,
    expires_at: '2027-01-01T00:00:00.000Z',
    consumed_at: null,
    revoked_at: null,
    created_at: THU.toISOString(),
    ...over,
  };
}

function input(over: Partial<OverviewInput> = {}): OverviewInput {
  return {
    clients: [{ id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] }],
    months: [month()],
    counts: [],
    links: [],
    verdicts: [],
    ...over,
  };
}

describe('businessDaysBetween', () => {
  it('counts Friday to Monday as one business day', () => {
    expect(businessDaysBetween(FRI, MON)).toBe(1);
  });
  it('counts Thursday to the next Wednesday as four', () => {
    expect(businessDaysBetween(THU, NEXT_WED)).toBe(4);
  });
});

describe('buildOverview', () => {
  it('includes only clients whose service_lines contain content', () => {
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content', 'web'] },
          { id: 'c2', name: 'Beta', slug: 'beta', service_lines: ['web'] },
        ],
        months: [month(), month({ id: 'm2', client_id: 'c2' })],
      }),
      MON,
    );
    expect(rows.map((r) => r.clientSlug)).toEqual(['alpha']);
  });

  it('lists calendars waiting on a client first, longest outstanding at the top', () => {
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] },
          { id: 'c2', name: 'Beta', slug: 'beta', service_lines: ['content'] },
          { id: 'c3', name: 'Gamma', slug: 'gamma', service_lines: ['content'] },
        ],
        months: [
          month({ id: 'm1', client_id: 'c1' }),
          month({ id: 'm2', client_id: 'c2' }),
          month({ id: 'm3', client_id: 'c3' }),
        ],
        links: [
          link({ id: 'l2', artifact_id: 'm2', created_at: FRI.toISOString() }),
          link({ id: 'l3', artifact_id: 'm3', created_at: THU.toISOString() }),
        ],
      }),
      NEXT_WED,
    );
    expect(rows.map((r) => r.clientSlug)).toEqual(['gamma', 'beta', 'alpha']);
    expect(rows.map((r) => r.state)).toEqual(['sent_for_review', 'sent_for_review', 'draft']);
  });

  it('sorts an expired row right after the waiting rows and ahead of drafts and approved rows', () => {
    const verdict: ReviewVerdict = {
      id: 'v1',
      portal_token_id: 'l4',
      verdict: 'approved',
      responder_name: 'Pat',
      note: null,
      responded_at: FRI.toISOString(),
    };
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] },
          { id: 'c2', name: 'Beta', slug: 'beta', service_lines: ['content'] },
          { id: 'c3', name: 'Gamma', slug: 'gamma', service_lines: ['content'] },
          { id: 'c4', name: 'Delta', slug: 'delta', service_lines: ['content'] },
        ],
        months: [
          month({ id: 'm1', client_id: 'c1' }),
          month({ id: 'm2', client_id: 'c2' }),
          month({ id: 'm3', client_id: 'c3' }),
          month({ id: 'm4', client_id: 'c4' }),
        ],
        links: [
          // Beta: expired and unanswered.
          link({ id: 'l2', artifact_id: 'm2', created_at: THU.toISOString(), expires_at: FRI.toISOString() }),
          // Gamma: waiting, still live.
          link({ id: 'l3', artifact_id: 'm3', created_at: FRI.toISOString() }),
          // Delta: approved.
          link({ id: 'l4', artifact_id: 'm4', created_at: THU.toISOString() }),
        ],
        verdicts: [verdict],
      }),
      NEXT_WED,
    );
    expect(rows.map((r) => r.clientSlug)).toEqual(['gamma', 'beta', 'alpha', 'delta']);
    expect(rows[1].linkExpired).toBe(true);
    expect(rows[1].state).toBe('sent_for_review');
  });

  it('orders several expired rows oldest send first', () => {
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] },
          { id: 'c2', name: 'Beta', slug: 'beta', service_lines: ['content'] },
        ],
        months: [month({ id: 'm1', client_id: 'c1' }), month({ id: 'm2', client_id: 'c2' })],
        links: [
          link({ id: 'l1', artifact_id: 'm1', created_at: FRI.toISOString(), expires_at: MON.toISOString() }),
          link({ id: 'l2', artifact_id: 'm2', created_at: THU.toISOString(), expires_at: FRI.toISOString() }),
        ],
      }),
      NEXT_WED,
    );
    expect(rows.map((r) => r.clientSlug)).toEqual(['beta', 'alpha']);
    expect(rows.every((r) => r.linkExpired)).toBe(true);
  });

  it('flags overdue past three business days', () => {
    const [row] = buildOverview(
      input({ links: [link({ created_at: THU.toISOString() })] }),
      NEXT_WED,
    );
    expect(REVIEW_WINDOW_BUSINESS_DAYS).toBe(3);
    expect(row.businessDaysOutstanding).toBe(4);
    expect(row.overdue).toBe(true);
  });

  it('labels an unanswered link past expires_at as expired, with no outstanding days and no overdue flag', () => {
    const [row] = buildOverview(
      input({
        links: [link({ created_at: THU.toISOString(), expires_at: FRI.toISOString() })],
      }),
      NEXT_WED,
    );
    expect(row.state).toBe('sent_for_review');
    expect(row.linkExpired).toBe(true);
    expect(row.businessDaysOutstanding).toBeNull();
    expect(row.overdue).toBe(false);
  });

  it('leaves an unexpired outstanding link unchanged', () => {
    const [row] = buildOverview(
      input({ links: [link({ created_at: THU.toISOString(), expires_at: '2027-01-01T00:00:00.000Z' })] }),
      NEXT_WED,
    );
    expect(row.linkExpired).toBe(false);
    expect(row.businessDaysOutstanding).toBe(4);
    expect(row.overdue).toBe(true);
  });

  it('does not call an answered link expired, and a draft is never expired', () => {
    const verdict: ReviewVerdict = {
      id: 'v1',
      portal_token_id: 'l1',
      verdict: 'approved',
      responder_name: 'Pat',
      note: null,
      responded_at: FRI.toISOString(),
    };
    const [answered] = buildOverview(
      input({ links: [link({ expires_at: FRI.toISOString() })], verdicts: [verdict] }),
      NEXT_WED,
    );
    expect(answered.state).toBe('approved');
    expect(answered.linkExpired).toBe(false);
    const [draft] = buildOverview(input(), NEXT_WED);
    expect(draft.linkExpired).toBe(false);
  });

  it('does not flag across a weekend inside the window', () => {
    const [row] = buildOverview(
      input({ links: [link({ created_at: FRI.toISOString() })] }),
      MON,
    );
    expect(row.businessDaysOutstanding).toBe(1);
    expect(row.overdue).toBe(false);
  });

  it('has null outstanding when never sent or already answered', () => {
    const verdict: ReviewVerdict = {
      id: 'v1',
      portal_token_id: 'l2',
      verdict: 'approved',
      responder_name: 'Pat',
      note: null,
      responded_at: FRI.toISOString(),
    };
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] },
          { id: 'c2', name: 'Beta', slug: 'beta', service_lines: ['content'] },
        ],
        months: [month({ id: 'm1', client_id: 'c1' }), month({ id: 'm2', client_id: 'c2' })],
        links: [link({ id: 'l2', artifact_id: 'm2', created_at: THU.toISOString() })],
        verdicts: [verdict],
      }),
      NEXT_WED,
    );
    const alpha = rows.find((r) => r.clientSlug === 'alpha')!;
    const beta = rows.find((r) => r.clientSlug === 'beta')!;
    expect(alpha.state).toBe('draft');
    expect(alpha.businessDaysOutstanding).toBeNull();
    expect(alpha.overdue).toBe(false);
    expect(beta.state).toBe('approved');
    expect(beta.businessDaysOutstanding).toBeNull();
    expect(beta.overdue).toBe(false);
  });

  it('reads post and posted counts for the calendar from its own counts row', () => {
    const [row] = buildOverview(
      input({
        counts: [
          { month_id: 'm1', posts: 2, posted: 1, partially: 1 },
          { month_id: 'other', posts: 9, posted: 9, partially: 0 },
        ],
      }),
      MON,
    );
    expect(row.posts).toBe(2);
    expect(row.posted).toBe(1);
  });

  it('gives a content client with no calendar this month one draft row with zero posts', () => {
    const rows = buildOverview(input({ months: [] }), MON);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      clientSlug: 'alpha',
      state: 'draft',
      posts: 0,
      posted: 0,
      monthSlug: '2026-12',
      monthId: '',
    });
  });

  it('hides past months unless still waiting on the client', () => {
    const rows = buildOverview(
      input({
        months: [
          month({ id: 'old1', month: '2026-09-01' }),
          month({ id: 'old2', month: '2026-10-01' }),
          month({ id: 'cur', month: '2026-12-01' }),
        ],
        links: [link({ id: 'lo', artifact_id: 'old2', created_at: THU.toISOString() })],
      }),
      MON,
    );
    expect(rows.map((r) => r.monthId)).toEqual(['old2', 'cur']);
  });

  it('uses the newest non revoked link for state', () => {
    const [row] = buildOverview(
      input({
        links: [
          link({ id: 'l1', created_at: THU.toISOString() }),
          link({ id: 'l2', created_at: FRI.toISOString() }),
          link({ id: 'l3', created_at: MON.toISOString(), revoked_at: MON.toISOString() }),
        ],
      }),
      NEXT_WED,
    );
    expect(row.businessDaysOutstanding).toBe(3);
  });
});

describe('buildOverview visibility', () => {
  const camp = (over: Partial<MonthRow>) =>
    month({ id: 'camp', kind: 'campaign', name: 'Push', range_start: '2026-11-01', ...over });

  it('shows a campaign still in range', () => {
    const rows = buildOverview(input({ months: [camp({ range_end: '2026-12-20' })] }), MON);
    expect(rows.some((r) => r.monthId === 'camp')).toBe(true);
  });
  it('hides an ended campaign that is not waiting', () => {
    const rows = buildOverview(input({ months: [camp({ range_end: '2026-11-30' })] }), MON);
    expect(rows.some((r) => r.monthId === 'camp')).toBe(false);
  });
  it('shows an ended campaign still waiting on the client', () => {
    const rows = buildOverview(
      input({
        months: [camp({ range_end: '2026-11-30' })],
        links: [link({ artifact_id: 'camp' })],
      }),
      MON,
    );
    expect(rows.find((r) => r.monthId === 'camp')?.state).toBe('sent_for_review');
  });
});

describe('calendarHref', () => {
  it('sends a monthly calendar to its month page', () => {
    const [row] = buildOverview(input(), MON);
    expect(calendarHref(row)).toBe('/clients/alpha/months/2026-12/calendar');
  });
  it('sends a campaign calendar to its campaign page', () => {
    const [row] = buildOverview(
      input({
        months: [
          month({
            id: 'camp-1',
            kind: 'campaign',
            name: 'Spring push',
            range_start: '2026-12-01',
            range_end: '2026-12-31',
          }),
        ],
        links: [link({ artifact_id: 'camp-1' })],
      }),
      MON,
    );
    expect(row.kind).toBe('campaign');
    expect(calendarHref(row)).toBe('/clients/alpha/campaigns/camp-1/calendar');
  });
});

describe('buildOverview in Central time on a UTC server', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  // 03:00Z Tue Dec 1 is 9pm Mon Nov 30 in Chicago.
  const NOV_30_EVENING = new Date('2026-12-01T03:00:00Z');

  it('keeps this month as November until Chicago reaches Dec 1', () => {
    process.env.TZ = 'UTC';
    const rows = buildOverview(
      input({ months: [month({ id: 'nov', month: '2026-11-01' })] }),
      NOV_30_EVENING,
    );
    expect(rows.map((r) => [r.monthId, r.monthSlug])).toEqual([['nov', '2026-11']]);
  });

  it('shows a campaign ending Nov 30 until Chicago midnight', () => {
    process.env.TZ = 'UTC';
    const rows = buildOverview(
      input({
        months: [
          month({ id: 'nov', month: '2026-11-01' }),
          month({ id: 'camp', kind: 'campaign', name: 'Push', range_start: '2026-11-01', range_end: '2026-11-30' }),
        ],
      }),
      NOV_30_EVENING,
    );
    expect(rows.some((r) => r.monthId === 'camp')).toBe(true);
  });

  it('ages a link by Chicago business days: Thursday morning to Monday evening is two', () => {
    process.env.TZ = 'UTC';
    const [row] = buildOverview(
      input({
        months: [month({ id: 'nov', month: '2026-11-01' })],
        // 16:00Z Thu Nov 26 is 10am Thursday in Chicago.
        links: [link({ artifact_id: 'nov', created_at: '2026-11-26T16:00:00.000Z' })],
      }),
      NOV_30_EVENING,
    );
    expect(row.businessDaysOutstanding).toBe(2);
  });
});

describe('contentClients', () => {
  it('keeps content clients and drops the agency record', () => {
    const out = contentClients([
      { id: 'a', slug: 'alpha', service_lines: ['content'] },
      { id: 'p', slug: AGENCY_CLIENT_SLUG, service_lines: ['content', 'web'] },
      { id: 'w', slug: 'webonly', service_lines: ['web'] },
    ]);
    expect(out.map((c) => c.id)).toEqual(['a']);
  });

  it('leaves the agency out of the overview rows', () => {
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] },
          { id: 'c9', name: 'Pulse Community Agency', slug: 'pulse', service_lines: ['content'] },
        ],
        months: [month(), month({ id: 'pm', client_id: 'c9' })],
      }),
      THU,
    );
    expect(rows.map((r) => r.clientSlug)).toEqual(['alpha']);
  });
});

describe('overviewView', () => {
  it('reads all only from view=all', () => {
    expect(overviewView('all')).toBe('all');
    expect(overviewView(undefined)).toBe('current');
    expect(overviewView('ALL')).toBe('current');
    expect(overviewView(['all'])).toBe('current');
  });
});

describe('overviewWindow', () => {
  it('spans this month and next by default', () => {
    expect(overviewWindow(THU, 'current')).toEqual({
      today: '2026-12-03',
      thisMonth: '2026-12-01',
      nextMonth: '2027-01-01',
      lastMonth: '2027-01-01',
      campaignStartBy: '2027-01-31',
      sentBackSince: '2026-10-01',
    });
  });
  it('has no upper bound for all months', () => {
    const w = overviewWindow(THU, 'all');
    expect(w.lastMonth).toBeNull();
    expect(w.campaignStartBy).toBeNull();
    expect(w.sentBackSince).toBeNull();
  });
  it('reads the month in Chicago on a UTC instant past midnight', () => {
    // 03:00Z Fri Jan 1 is still Dec 31 in Chicago.
    const w = overviewWindow(new Date('2027-01-01T03:00:00Z'), 'current');
    expect(w.thisMonth).toBe('2026-12-01');
    expect(w.campaignStartBy).toBe('2027-01-31');
  });
});

describe('showInOverview', () => {
  const win = overviewWindow(THU, 'current');
  const all = overviewWindow(THU, 'all');
  const m = (over: Partial<MonthRow>) => month(over);

  it('shows this month and next, and hides the month after by default', () => {
    expect(showInOverview(m({ month: '2026-12-01' }), 'draft', win)).toBe(true);
    expect(showInOverview(m({ month: '2027-01-01' }), 'approved', win)).toBe(true);
    expect(showInOverview(m({ month: '2027-02-01' }), 'draft', win)).toBe(false);
    expect(showInOverview(m({ month: '2027-02-01' }), 'draft', all)).toBe(true);
  });
  it('shows a calendar waiting on the client, of any month', () => {
    expect(showInOverview(m({ month: '2026-09-01' }), 'sent_for_review', win)).toBe(true);
    expect(showInOverview(m({ month: '2027-05-01' }), 'changes_requested', win)).toBe(true);
    expect(showInOverview(m({ month: '2026-09-01' }), 'approved', win)).toBe(false);
  });
  it('shows a calendar sent back with changes only from two months back by default', () => {
    expect(showInOverview(m({ month: '2026-10-01' }), 'changes_requested', win)).toBe(true);
    expect(showInOverview(m({ month: '2026-09-01' }), 'changes_requested', win)).toBe(false);
    expect(showInOverview(m({ month: '2026-09-01' }), 'changes_requested', all)).toBe(true);
    const c = m({ kind: 'campaign', month: '2026-08-01', range_start: '2026-08-20', range_end: '2026-10-05' });
    expect(showInOverview(c, 'changes_requested', win)).toBe(true);
    const old = m({ kind: 'campaign', month: '2026-08-01', range_start: '2026-08-20', range_end: '2026-09-25' });
    expect(showInOverview(old, 'changes_requested', win)).toBe(false);
  });
  it('shows a campaign that has not ended and starts by the end of next month', () => {
    const c = (range_start: string, range_end: string) =>
      m({ kind: 'campaign', month: `${range_start.slice(0, 7)}-01`, range_start, range_end });
    expect(showInOverview(c('2027-01-12', '2027-02-08'), 'draft', win)).toBe(true);
    expect(showInOverview(c('2027-02-01', '2027-02-20'), 'draft', win)).toBe(false);
    expect(showInOverview(c('2027-02-01', '2027-02-20'), 'draft', all)).toBe(true);
    expect(showInOverview(c('2026-11-01', '2026-12-02'), 'draft', win)).toBe(false);
  });
});

describe('buildOverview default view', () => {
  it('drops months after next unless they need attention', () => {
    const rows = buildOverview(
      input({
        months: [
          month({ id: 'dec', month: '2026-12-01' }),
          month({ id: 'jan', month: '2027-01-01' }),
          month({ id: 'feb', month: '2027-02-01' }),
          month({ id: 'mar', month: '2027-03-01' }),
        ],
        links: [link({ id: 'lm', artifact_id: 'mar' })],
        verdicts: [
          {
            id: 'v1',
            portal_token_id: 'lm',
            verdict: 'changes_requested',
            responder_name: 'Ana',
            note: null,
            responded_at: THU.toISOString(),
          },
        ],
      }),
      THU,
      'current',
    );
    expect(rows.map((r) => r.monthId).sort()).toEqual(['dec', 'jan', 'mar']);
  });
});

describe('splitNotStarted', () => {
  const row = (over: Partial<OverviewRow>): OverviewRow => ({
    clientName: 'Alpha',
    clientSlug: 'alpha',
    monthId: 'm',
    kind: 'monthly',
    monthSlug: '2026-12',
    calendarLabel: 'December 2026',
    state: 'draft',
    posts: 0,
    posted: 0,
    sentAt: null,
    businessDaysOutstanding: null,
    overdue: false,
    linkExpired: false,
    sendBy: '2026-11-20',
    sendStatus: 'late',
    ...over,
  });

  it('collapses empty monthly drafts into one line per month, names in order', () => {
    const out = splitNotStarted([
      row({ clientName: 'Michelle Brock', clientSlug: 'brock', monthId: '' }),
      row({ clientName: 'El Pueblito', clientSlug: 'pueblito' }),
      row({
        clientName: 'Zeta',
        clientSlug: 'zeta',
        monthSlug: '2027-01',
        calendarLabel: 'January 2027',
        sendBy: '2026-12-20',
        sendStatus: 'on_track',
      }),
      row({ clientName: 'Busy', clientSlug: 'busy', posts: 3 }),
    ]);
    expect(out.rows.map((r) => r.clientSlug)).toEqual(['busy']);
    expect(out.notStarted).toEqual([
      {
        monthSlug: '2026-12',
        monthLabel: 'December 2026',
        clients: [
          { name: 'El Pueblito', slug: 'pueblito', href: '/clients/pueblito/months/2026-12/planning', late: true },
          { name: 'Michelle Brock', slug: 'brock', href: '/clients/brock/months/2026-12/planning', late: true },
        ],
      },
      {
        monthSlug: '2027-01',
        monthLabel: 'January 2027',
        clients: [{ name: 'Zeta', slug: 'zeta', href: '/clients/zeta/months/2027-01/planning', late: false }],
      },
    ]);
  });

  it('keeps empty campaigns and empty calendars that are not drafts as rows', () => {
    const out = splitNotStarted([
      row({ kind: 'campaign', monthId: 'c' }),
      row({ state: 'changes_requested' }),
    ]);
    expect(out.rows).toHaveLength(2);
    expect(out.notStarted).toEqual([]);
  });
});

describe('buildOverview send-by', () => {
  const sentBack = (id: string, artifact: string): { links: ReviewLink[]; verdicts: ReviewVerdict[] } => ({
    links: [link({ id, artifact_id: artifact })],
    verdicts: [
      {
        id: `v-${id}`,
        portal_token_id: id,
        verdict: 'changes_requested',
        responder_name: 'Ana',
        note: null,
        responded_at: THU.toISOString(),
      },
    ],
  });

  it('gives drafts and sent back calendars a send-by date and status', () => {
    const back = sentBack('lj', 'jan');
    const rows = buildOverview(
      input({
        months: [month({ id: 'dec', month: '2026-12-01' }), month({ id: 'jan', month: '2027-01-01', review_due_day: 5 })],
        ...back,
      }),
      MON,
      'current',
    );
    const dec = rows.find((r) => r.monthId === 'dec');
    const jan = rows.find((r) => r.monthId === 'jan');
    expect(dec).toMatchObject({ state: 'draft', sendBy: '2026-11-20', sendStatus: 'late' });
    // Dec 5 is before Monday Dec 7.
    expect(jan).toMatchObject({ state: 'changes_requested', sendBy: '2026-12-05', sendStatus: 'late' });
  });

  it('marks due soon and on track by calendar days', () => {
    const rows = buildOverview(
      input({
        months: [
          month({ id: 'dec', month: '2026-12-01', review_due_day: 31 }),
          month({ id: 'jan', month: '2027-01-01', review_due_day: 9 }),
        ],
      }),
      MON,
      'current',
    );
    // A due day of 31 clamps to Nov 30: late.
    expect(rows.find((r) => r.monthId === 'dec')).toMatchObject({ sendBy: '2026-11-30', sendStatus: 'late' });
    expect(rows.find((r) => r.monthId === 'jan')).toMatchObject({ sendBy: '2026-12-09', sendStatus: 'due_soon' });
    const later = buildOverview(input({ months: [month({ id: 'jan', month: '2027-01-01' })] }), MON, 'current');
    expect(later.find((r) => r.monthId === 'jan')).toMatchObject({ sendBy: '2026-12-20', sendStatus: 'on_track' });
  });

  it('leaves waiting, approved and campaign rows without a status', () => {
    const rows = buildOverview(
      input({
        months: [
          month({ id: 'dec', month: '2026-12-01' }),
          month({ id: 'jan', month: '2027-01-01' }),
          month({ id: 'camp', kind: 'campaign', range_start: '2026-12-10', range_end: '2026-12-20' }),
        ],
        links: [link({ id: 'ld', artifact_id: 'dec' }), link({ id: 'lj', artifact_id: 'jan' })],
        verdicts: [
          {
            id: 'vj',
            portal_token_id: 'lj',
            verdict: 'approved',
            responder_name: 'Ana',
            note: null,
            responded_at: THU.toISOString(),
          },
        ],
      }),
      MON,
      'current',
    );
    expect(rows.find((r) => r.monthId === 'dec')).toMatchObject({ state: 'sent_for_review', sendStatus: null });
    expect(rows.find((r) => r.monthId === 'jan')).toMatchObject({ state: 'approved', sendStatus: null });
    expect(rows.find((r) => r.monthId === 'camp')).toMatchObject({ sendBy: null, sendStatus: null });
  });

  it('marks the empty placeholder for this month late after the 20th of last month', () => {
    const rows = buildOverview(input({ months: [] }), MON, 'current');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ monthId: '', sendBy: '2026-11-20', sendStatus: 'late' });
  });

  it('sorts late rows after rows waiting on a client and before the rest', () => {
    const rows = buildOverview(
      input({
        clients: [
          { id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] },
          { id: 'c2', name: 'Beta', slug: 'beta', service_lines: ['content'] },
          { id: 'c3', name: 'Gamma', slug: 'gamma', service_lines: ['content'] },
        ],
        months: [
          month({ id: 'a-dec', client_id: 'c1', month: '2026-12-01' }),
          month({ id: 'a-jan', client_id: 'c1', month: '2027-01-01' }),
          month({ id: 'b-dec', client_id: 'c2', month: '2026-12-01', review_due_day: 10 }),
          month({ id: 'g-dec', client_id: 'c3', month: '2026-12-01' }),
        ],
        links: [link({ id: 'lg', artifact_id: 'g-dec' })],
      }),
      MON,
      'current',
    );
    expect(rows.map((r) => r.monthId)).toEqual(['g-dec', 'b-dec', 'a-dec', 'a-jan']);
  });
});
