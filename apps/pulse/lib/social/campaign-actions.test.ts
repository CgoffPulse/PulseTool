import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ query: vi.fn() }));
const db = vi.hoisted(() => ({
  q: vi.fn(),
  qOne: vi.fn(),
  tx: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(client)),
}));
vi.mock('@/lib/db', () => db);
vi.mock('./supabase/server', () => ({ supabaseServer: vi.fn() }));

const session = vi.hoisted(() => ({ requireUser: vi.fn(), currentUser: vi.fn() }));
vi.mock('@/lib/session', () => session);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { createCampaignCalendar, setCampaignAnchor } from './actions';

const INPUT = {
  client_id: 'c1',
  client_slug: 'dough-nation-pizza',
  name: 'Grand Opening',
  range_start: '2027-01-05',
  range_end: '2027-02-13',
  anchor_date: '2027-02-13',
};
const MONTH_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  client.query.mockReset();
  db.qOne.mockReset();
  db.tx.mockClear();
  session.requireUser.mockReset().mockResolvedValue({ email: 'christian@pulsecommunityagency.com' });
});

describe('createCampaignCalendar', () => {
  it('checks the session first and returns without querying when signed out', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(createCampaignCalendar(INPUT)).rejects.toThrow('Not signed in');
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it('returns a reason, not a throw, for each invalid input and never touches the database', async () => {
    const cases: Array<[Partial<typeof INPUT>, string]> = [
      [{ name: '  ' }, 'Give the campaign a name.'],
      [{ range_end: '2027-01-04' }, 'The end date cannot be before the start date.'],
      [{ anchor_date: '2027-03-01' }, 'The anchor date must fall inside the date range.'],
    ];
    for (const [patch, reason] of cases) {
      expect(await createCampaignCalendar({ ...INPUT, ...patch })).toEqual({ ok: false, reason });
    }
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it('refuses a client that is not a content client', async () => {
    db.qOne.mockResolvedValueOnce(null);
    expect(await createCampaignCalendar(INPUT)).toEqual({
      ok: false,
      reason: 'Campaign calendars are for content clients.',
    });
    expect(db.qOne).toHaveBeenCalledTimes(1);
    expect(db.qOne.mock.calls[0][0]).toMatch(/'content' = any\(service_lines\)/);
  });

  it('refuses the agency record', async () => {
    db.qOne.mockResolvedValueOnce({ id: 'c9', slug: 'pulse' });
    expect(await createCampaignCalendar({ ...INPUT, client_id: 'c9', client_slug: 'pulse' })).toEqual({
      ok: false,
      reason: 'Campaign calendars are for content clients.',
    });
    expect(db.qOne).toHaveBeenCalledTimes(1);
  });

  it('refuses a slug that does not match the client id', async () => {
    db.qOne.mockResolvedValueOnce({ id: 'c1', slug: 'someone-else' });
    const out = await createCampaignCalendar(INPUT);
    expect(out.ok).toBe(false);
  });

  it('inserts a campaign with month set to the first day of the range start month', async () => {
    db.qOne.mockResolvedValueOnce({ id: 'c1', slug: 'dough-nation-pizza' }).mockResolvedValueOnce({ id: MONTH_ID });
    expect(await createCampaignCalendar(INPUT)).toEqual({ ok: true, month_id: MONTH_ID });
    const [sql, params] = db.qOne.mock.calls[1];
    expect(sql).toMatch(/insert into public\.months/);
    expect(sql).toMatch(/'campaign'/);
    expect(params).toEqual(['c1', '2027-01-01', 'Grand Opening', '2027-01-05', '2027-02-13', '2027-02-13']);
  });

  it('writes its refusals without dashes', async () => {
    const reasons = [
      (await createCampaignCalendar({ ...INPUT, name: '' }))!,
      (await createCampaignCalendar({ ...INPUT, range_end: '2000-01-01' }))!,
      (await createCampaignCalendar({ ...INPUT, anchor_date: '2030-01-01' }))!,
    ].map((r) => (r.ok ? '' : r.reason));
    for (const r of reasons) {
      expect(r.length).toBeGreaterThan(0);
      expect(r).not.toMatch(/[–—]/);
    }
  });
});

describe('setCampaignAnchor', () => {
  it('checks the session first', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(
      setCampaignAnchor({ month_id: MONTH_ID, client_slug: 'dough-nation-pizza', new_anchor: '2027-02-22' }),
    ).rejects.toThrow('Not signed in');
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('returns a reason for a malformed date without opening a transaction', async () => {
    const out = await setCampaignAnchor({ month_id: MONTH_ID, client_slug: 's', new_anchor: 'tomorrow' });
    expect(out).toEqual({ ok: false, reason: 'Enter a valid anchor date.' });
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('returns a reason for an impossible date or a non-date without touching the database', async () => {
    for (const bad of ['2027-02-30', '2027-13-01', 'not a date', '']) {
      const out = await setCampaignAnchor({ month_id: MONTH_ID, client_slug: 's', new_anchor: bad });
      expect(out).toEqual({ ok: false, reason: 'Enter a valid anchor date.' });
    }
    expect(db.tx).not.toHaveBeenCalled();
    expect(client.query).not.toHaveBeenCalled();
  });

  it('returns a reason when the campaign is not found for that client slug', async () => {
    client.query.mockResolvedValueOnce({ rows: [] });
    const out = await setCampaignAnchor({ month_id: MONTH_ID, client_slug: 'other', new_anchor: '2027-02-22' });
    expect(out).toEqual({ ok: false, reason: 'That campaign could not be found.' });
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).toMatch(/m\.kind = 'campaign'/);
    expect(client.query.mock.calls[0][1]).toEqual([MONTH_ID, 'other']);
  });

  it('shifts all posts and the range in one transaction with two statements, forward 9 days', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [{ anchor_date: '2027-02-13' }] })
      .mockResolvedValue({ rows: [] });
    const out = await setCampaignAnchor({
      month_id: MONTH_ID,
      client_slug: 'dough-nation-pizza',
      new_anchor: '2027-02-22',
    });
    expect(out).toEqual({ ok: true, moved_days: 9 });
    expect(db.tx).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(3);
    const [postsSql, postsParams] = client.query.mock.calls[1];
    expect(postsSql).toMatch(/update public\.posts set post_date = post_date \+ \$2::int where month_id = \$1/);
    expect(postsParams).toEqual([MONTH_ID, 9]);
    const [monthSql, monthParams] = client.query.mock.calls[2];
    expect(monthSql).toMatch(/range_start = range_start \+ \$2::int/);
    expect(monthSql).toMatch(/range_end = range_end \+ \$2::int/);
    expect(monthSql).toMatch(/anchor_date = anchor_date \+ \$2::int/);
    expect(monthSql).toMatch(/month = date_trunc\('month', range_start \+ \$2::int\)::date/);
    expect(monthParams).toEqual([MONTH_ID, 9]);
  });

  it('shifts backward with a negative delta', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [{ anchor_date: '2027-02-22' }] })
      .mockResolvedValue({ rows: [] });
    const out = await setCampaignAnchor({
      month_id: MONTH_ID,
      client_slug: 'dough-nation-pizza',
      new_anchor: '2027-02-13',
    });
    expect(out).toEqual({ ok: true, moved_days: -9 });
    expect(client.query.mock.calls[1][1]).toEqual([MONTH_ID, -9]);
  });

  it('does nothing when the anchor has not moved', async () => {
    client.query.mockResolvedValueOnce({ rows: [{ anchor_date: '2027-02-13' }] });
    const out = await setCampaignAnchor({
      month_id: MONTH_ID,
      client_slug: 'dough-nation-pizza',
      new_anchor: '2027-02-13',
    });
    expect(out).toEqual({ ok: true, moved_days: 0 });
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('refuses when the stored anchor is not the one the person saw', async () => {
    client.query.mockResolvedValueOnce({ rows: [{ anchor_date: '2027-01-30' }] });
    const out = await setCampaignAnchor({
      month_id: MONTH_ID,
      client_slug: 'dough-nation-pizza',
      new_anchor: '2027-02-06',
      expected_anchor: '2027-01-23',
    });
    expect(out).toEqual({ ok: false, reason: 'This campaign changed. Reload and try again.' });
    expect(client.query).toHaveBeenCalledTimes(1);
  });
});
