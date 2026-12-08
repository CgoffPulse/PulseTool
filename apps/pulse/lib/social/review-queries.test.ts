import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ q: vi.fn(), qOne: vi.fn() }));
vi.mock('@/lib/db', () => db);

import {
  APPROVED_ARCHIVE_SQL,
  ARCHIVE_PAGE_SIZE,
  archivePage,
  getLatestAnsweredReviewLink,
  listApprovedCalendarsForContact,
  listOverviewInput,
  resolveReviewToken,
} from './review-queries';
import { hashToken } from './tokens';

const TOKEN = 'A'.repeat(43);
const LINK_ROW = {
  id: 't1',
  client_user_id: 'u1',
  artifact_id: 'm1',
  snapshot: { calendar_kind: 'monthly', label: 'December 2026', posts: [], taken_at: '2026-12-01T00:00:00.000Z' },
  minted_by: 'christian@pulsecommunityagency.com',
  built_by: null,
  expires_at: new Date('2027-03-01T00:00:00.000Z'),
  consumed_at: null,
  revoked_at: null,
  created_at: new Date('2026-12-01T00:00:00.000Z'),
  has_newer_link: false,
  client_name: 'Brock Realty',
  client_slug: 'brock-realty',
  contact_name: 'Michelle',
};

beforeEach(() => {
  db.q.mockReset();
  db.qOne.mockReset();
});

describe('resolveReviewToken', () => {
  it('returns null without any query for a malformed token', async () => {
    for (const bad of ['not-a-token', '', 'A'.repeat(42), 'A'.repeat(44), `${'A'.repeat(42)}!`]) {
      expect(await resolveReviewToken(bad)).toBeNull();
    }
    expect(db.q).not.toHaveBeenCalled();
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it('looks the link up by hash, never by the raw token, and selects neither secret', async () => {
    db.qOne.mockResolvedValueOnce(null);
    expect(await resolveReviewToken(TOKEN)).toBeNull();
    const [sql, params] = db.qOne.mock.calls[0];
    expect(params).toEqual([hashToken(TOKEN)]);
    expect(sql).toMatch(/purpose = 'approval'/);
    const selectList = sql.slice(0, sql.indexOf('from command.portal_tokens pt'));
    expect(selectList).not.toMatch(/\btoken\b|token_hash/);
    expect(sql).toMatch(/pt\.token_hash = \$1/);
  });

  it('returns the link, verdict, newer-link flag and names, with no secrets', async () => {
    db.qOne
      .mockResolvedValueOnce({ ...LINK_ROW, revoked_at: new Date('2026-12-02T00:00:00.000Z'), has_newer_link: true })
      .mockResolvedValueOnce({
        id: 'v1',
        portal_token_id: 't1',
        verdict: 'changes_requested',
        responder_name: 'Michelle',
        note: 'Swap the 12th',
        responded_at: new Date('2026-12-03T00:00:00.000Z'),
      });
    const out = await resolveReviewToken(TOKEN);
    expect(out).toEqual({
      link: {
        id: 't1',
        client_user_id: 'u1',
        artifact_id: 'm1',
        snapshot: LINK_ROW.snapshot,
        minted_by: 'christian@pulsecommunityagency.com',
        built_by: null,
        expires_at: '2027-03-01T00:00:00.000Z',
        consumed_at: null,
        revoked_at: '2026-12-02T00:00:00.000Z',
        created_at: '2026-12-01T00:00:00.000Z',
      },
      verdict: {
        id: 'v1',
        portal_token_id: 't1',
        verdict: 'changes_requested',
        responder_name: 'Michelle',
        note: 'Swap the 12th',
        responded_at: '2026-12-03T00:00:00.000Z',
      },
      hasNewerLink: true,
      clientName: 'Brock Realty',
      clientSlug: 'brock-realty',
      contactName: 'Michelle',
    });
    expect(db.qOne.mock.calls[1][1]).toEqual(['t1']);
    expect(JSON.stringify(out)).not.toContain(hashToken(TOKEN));
    expect(JSON.stringify(out)).not.toContain(TOKEN);
  });

  it('returns a null verdict and contact name when there are none', async () => {
    db.qOne.mockResolvedValueOnce({ ...LINK_ROW, contact_name: null }).mockResolvedValueOnce(null);
    const out = await resolveReviewToken(TOKEN);
    expect(out?.verdict).toBeNull();
    expect(out?.contactName).toBeNull();
    expect(out?.hasNewerLink).toBe(false);
  });
});

describe('getLatestAnsweredReviewLink', () => {
  it('takes the newest link with a verdict, revoked or not, and returns it with that verdict', async () => {
    const { has_newer_link: _a, client_name: _b, client_slug: _s, contact_name: _c, ...row } = LINK_ROW;
    db.qOne.mockResolvedValueOnce({ ...row, revoked_at: new Date('2026-12-04T00:00:00.000Z') }).mockResolvedValueOnce({
      id: 'v1',
      portal_token_id: 't1',
      verdict: 'approved',
      responder_name: 'Sam',
      note: null,
      responded_at: new Date('2026-12-03T00:00:00.000Z'),
    });
    const out = await getLatestAnsweredReviewLink('m1');
    expect(out?.link.id).toBe('t1');
    expect(out?.verdict.verdict).toBe('approved');
    const [sql, params] = db.qOne.mock.calls[0];
    expect(params).toEqual(['m1']);
    expect(sql).toMatch(/exists \(select 1 from command\.review_verdicts/);
    expect(sql).not.toMatch(/revoked_at is null/);
    expect(sql.slice(0, sql.indexOf('from'))).not.toMatch(/\btoken\b|token_hash/);
  });

  it('returns null when no link was answered', async () => {
    db.qOne.mockResolvedValueOnce(null);
    expect(await getLatestAnsweredReviewLink('m1')).toBeNull();
  });
});

describe('listApprovedCalendarsForContact', () => {
  it('scopes to the contact client, approved only, newest first, selecting no ids or emails', async () => {
    db.q.mockResolvedValueOnce([
      { snapshot: LINK_ROW.snapshot, responded_at: new Date('2026-12-03T00:00:00.000Z') },
    ]);
    expect(await listApprovedCalendarsForContact('u1', 't1')).toEqual({
      calendars: [{ snapshot: LINK_ROW.snapshot, approvedAt: '2026-12-03T00:00:00.000Z' }],
      hasOlder: false,
    });
    const [sql, params] = db.q.mock.calls[0];
    expect(params).toEqual(['u1', ARCHIVE_PAGE_SIZE + 1, 0, 't1']);
    expect(sql).toMatch(/pt\.id = \$4\s+or v\.responded_at <= \(select s\.created_at from command\.portal_tokens s where s\.id = \$4\)/);
    expect(sql).toMatch(/limit \$2 offset \$3/);
    expect(sql).toMatch(/v\.verdict = 'approved'/);
    expect(sql).toMatch(/cu\.client_id = \(select o\.client_id from command\.client_users o where o\.id = \$1\)/);
    expect(sql).toMatch(/order by v\.responded_at desc/);
    const selectList = sql.slice(0, sql.indexOf('from'));
    expect(selectList).not.toMatch(/\bid\b|email|minted_by|token/);
  });
});

describe('archive paging', () => {
  const row = (d: number) => ({
    snapshot: LINK_ROW.snapshot,
    responded_at: new Date(Date.UTC(2026, 0, d)),
  });

  it('returns one page and says whether older calendars exist', async () => {
    db.q.mockResolvedValueOnce(Array.from({ length: ARCHIVE_PAGE_SIZE + 1 }, (_, i) => row(i + 1)));
    const out = await listApprovedCalendarsForContact('u1', 't1', 2);
    expect(out.calendars).toHaveLength(ARCHIVE_PAGE_SIZE);
    expect(out.hasOlder).toBe(true);
    expect(db.q.mock.calls[0][1]).toEqual(['u1', ARCHIVE_PAGE_SIZE + 1, ARCHIVE_PAGE_SIZE, 't1']);
  });

  it('orders by a unique tiebreaker last, so pages never repeat or skip a calendar', () => {
    expect(APPROVED_ARCHIVE_SQL).toMatch(/order by v\.responded_at desc, pt\.created_at desc, pt\.id desc\s+limit/);
  });

  it('treats a bad page number as page 1', async () => {
    db.q.mockResolvedValueOnce([]);
    expect(await listApprovedCalendarsForContact('u1', 't1', 0)).toEqual({ calendars: [], hasOlder: false });
    expect(db.q.mock.calls[0][1]).toEqual(['u1', ARCHIVE_PAGE_SIZE + 1, 0, 't1']);
  });

  it('reads ?page= strictly', () => {
    expect(archivePage(undefined)).toBe(1);
    expect(archivePage('2')).toBe(2);
    expect(archivePage('1000')).toBe(1000);
    expect(archivePage('1001')).toBe(1);
    expect(archivePage('0')).toBe(1);
    expect(archivePage('-1')).toBe(1);
    expect(archivePage('2.5')).toBe(1);
    expect(archivePage('02')).toBe(1);
    expect(archivePage(['2', '3'])).toBe(1);
    expect(archivePage('1e3')).toBe(1);
  });
});

describe('listOverviewInput', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('bounds months by the Chicago month and day, not the server zone', async () => {
    process.env.TZ = 'UTC';
    db.q.mockResolvedValue([]);
    db.q.mockResolvedValueOnce([{ id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] }]);
    // 03:00Z Tue Dec 1 is 9pm Mon Nov 30 in Chicago.
    await listOverviewInput(new Date('2026-12-01T03:00:00Z'));
    const [sql, params] = db.q.mock.calls[1];
    expect(sql).toMatch(/from public\.months m/);
    expect(params).toEqual([['c1'], '2026-11-01', '2026-11-30', null, null, null]);
  });

  it('bounds the default view to this month and next, in Chicago', async () => {
    process.env.TZ = 'UTC';
    db.q.mockResolvedValue([]);
    db.q.mockResolvedValueOnce([{ id: 'c1', name: 'Alpha', slug: 'alpha', service_lines: ['content'] }]);
    await listOverviewInput(new Date('2026-12-01T03:00:00Z'), 'current');
    const [sql, params] = db.q.mock.calls[1];
    expect(params).toEqual([['c1'], '2026-11-01', '2026-11-30', '2026-12-01', '2026-12-31', '2026-09-01']);
    // Calendars answered with changes requested stay loaded whatever their month.
    expect(sql).toMatch(/s.state = 'changes_requested'[\s\S]*\$6::date/);
  });

  it('never loads the agency record as a client', async () => {
    db.q.mockResolvedValue([]);
    await listOverviewInput(new Date('2026-12-03T15:00:00Z'));
    const [sql, params] = db.q.mock.calls[0];
    expect(sql).toMatch(/slug <> \$1/);
    expect(params).toEqual(['pulse']);
  });
});
