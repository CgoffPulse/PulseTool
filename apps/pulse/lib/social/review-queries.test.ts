import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ q: vi.fn(), qOne: vi.fn() }));
vi.mock('@/lib/db', () => db);

import { resolveReviewToken } from './review-queries';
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
