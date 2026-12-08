import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ q: vi.fn(), qOne: vi.fn() }));
vi.mock('@/lib/db', () => db);

import { NOT_ACTIVE_MESSAGE, REVISED_MESSAGE, UNAVAILABLE_MESSAGE } from './review-messages';
import { loadReviewView } from './review-view';

const TOKEN = 'B'.repeat(43);
const NOW = new Date('2026-12-10T12:00:00.000Z');
const ROW = {
  id: 't1',
  client_user_id: 'u1',
  artifact_id: 'm1',
  snapshot: { calendar_kind: 'monthly', label: 'December 2026', posts: [], taken_at: '2026-12-01T00:00:00.000Z' },
  minted_by: 'christian@pulsecommunityagency.com',
  built_by: null,
  expires_at: '2027-03-01T00:00:00.000Z',
  consumed_at: null,
  revoked_at: null,
  created_at: '2026-12-01T00:00:00.000Z',
  has_newer_link: false,
  client_name: 'Brock Realty',
  client_slug: 'brock-realty',
  contact_name: 'Michelle',
};

beforeEach(() => {
  db.q.mockReset();
  db.qOne.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('loadReviewView', () => {
  it('shows the temporary message when the lookup throws, and logs no token', async () => {
    db.qOne.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:1'));
    expect(await loadReviewView(TOKEN, NOW)).toEqual({ kind: 'message', message: UNAVAILABLE_MESSAGE });
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).toContain('ECONNREFUSED');
    expect(logged).not.toContain(TOKEN);
  });

  it('shows the temporary message when the verdict lookup throws', async () => {
    db.qOne.mockResolvedValueOnce(ROW).mockRejectedValueOnce(new Error('timeout'));
    expect(await loadReviewView(TOKEN, NOW)).toEqual({ kind: 'message', message: UNAVAILABLE_MESSAGE });
  });

  it('shows the not-active message for an unknown token', async () => {
    db.qOne.mockResolvedValueOnce(null);
    expect(await loadReviewView(TOKEN, NOW)).toEqual({ kind: 'message', message: NOT_ACTIVE_MESSAGE });
  });

  it('shows the not-active message for a malformed token without a query', async () => {
    expect(await loadReviewView('not-a-token', NOW)).toEqual({ kind: 'message', message: NOT_ACTIVE_MESSAGE });
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it('shows not-active for revoked and expired links, and the revised message when superseded', async () => {
    db.qOne.mockResolvedValueOnce({ ...ROW, revoked_at: '2026-12-02T00:00:00.000Z' }).mockResolvedValueOnce(null);
    expect(await loadReviewView(TOKEN, NOW)).toEqual({ kind: 'message', message: NOT_ACTIVE_MESSAGE });
    db.qOne.mockResolvedValueOnce({ ...ROW, expires_at: '2026-12-01T00:00:00.000Z' }).mockResolvedValueOnce(null);
    expect(await loadReviewView(TOKEN, NOW)).toEqual({ kind: 'message', message: NOT_ACTIVE_MESSAGE });
    db.qOne.mockResolvedValueOnce({ ...ROW, has_newer_link: true }).mockResolvedValueOnce(null);
    expect(await loadReviewView(TOKEN, NOW)).toEqual({ kind: 'message', message: REVISED_MESSAGE });
  });

  it('shows the calendar for an active link', async () => {
    db.qOne.mockResolvedValueOnce(ROW).mockResolvedValueOnce(null);
    const view = await loadReviewView(TOKEN, NOW);
    expect(view.kind).toBe('calendar');
    if (view.kind === 'calendar') {
      expect(view.status).toBe('active');
      expect(view.clientName).toBe('Brock Realty');
      expect(view.clientSlug).toBe('brock-realty');
      expect(view.link.snapshot.label).toBe('December 2026');
      expect(view.contactName).toBe(ROW.contact_name);
    }
  });
});
