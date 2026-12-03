import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ query: vi.fn() }));
const db = vi.hoisted(() => ({
  q: vi.fn(),
  qOne: vi.fn(),
  tx: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(client)),
}));
vi.mock('@/lib/db', () => db);
const sb = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('./supabase/server', () => ({ supabaseServer: () => sb }));

const session = vi.hoisted(() => ({ requireUser: vi.fn(), currentUser: vi.fn() }));
vi.mock('@/lib/session', () => session);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { markPlatformPosted, updatePost } from './actions';

const POST = '22222222-2222-4222-8222-222222222222';
const base = { post_id: POST, client_slug: 'alpha', month_slug: '2026-12' };

/** Queue the transaction's answers: post status, the tick update, the flags after. */
function tickAnswers(status: string, updated: number, flags: boolean[]) {
  client.query
    .mockResolvedValueOnce({ rows: [{ status }] })
    .mockResolvedValueOnce({ rowCount: updated, rows: [] })
    .mockResolvedValueOnce({ rows: flags.map((posted) => ({ posted })) })
    .mockResolvedValue({ rows: [], rowCount: 1 });
}

beforeEach(() => {
  client.query.mockReset();
  db.tx.mockClear();
  session.requireUser.mockReset().mockResolvedValue({ email: 'christian@pulsecommunityagency.com' });
  session.currentUser.mockReset().mockResolvedValue(null);
});

describe('markPlatformPosted', () => {
  it('checks the session first', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(markPlatformPosted({ ...base, platform: 'IG', posted: true })).rejects.toThrow('Not signed in');
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('sets the post to Posted when the last platform is ticked, in the same transaction', async () => {
    tickAnswers('scheduled', 1, [true, true]);
    await markPlatformPosted({ ...base, platform: 'IG', posted: true });
    expect(db.tx).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).toMatch(/for update/);
    const last = client.query.mock.calls[3];
    expect(last[0]).toMatch(/update public\.posts set status/);
    expect(last[1]).toEqual([POST, 'posted']);
  });

  it('moves a Posted post back to Scheduled when a platform is unticked', async () => {
    tickAnswers('posted', 1, [false, true]);
    await markPlatformPosted({ ...base, platform: 'IG', posted: false });
    expect(client.query.mock.calls[3][1]).toEqual([POST, 'scheduled']);
  });

  it('leaves the status alone while another platform is unposted', async () => {
    tickAnswers('scheduled', 1, [true, false]);
    await markPlatformPosted({ ...base, platform: 'IG', posted: true });
    expect(client.query).toHaveBeenCalledTimes(3);
  });

  it('throws, so the transaction rolls back, when the post is not on that platform', async () => {
    tickAnswers('scheduled', 0, []);
    await expect(markPlatformPosted({ ...base, platform: 'TikTok', posted: true })).rejects.toThrow(
      'Post is not on platform: TikTok',
    );
  });
});

describe('updatePost to Posted', () => {
  it('marks every unposted platform posted in the same transaction', async () => {
    client.query.mockResolvedValueOnce({ rows: [{ month_id: 'm1' }] }).mockResolvedValue({ rows: [] });
    await updatePost({ id: POST, client_slug: 'alpha', month_slug: '2026-12', patch: { status: 'posted' } });
    expect(db.tx).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).toMatch(/set status = 'posted'/);
    expect(client.query.mock.calls[1][0]).toMatch(/update public\.post_platforms set posted_at = now\(\) where post_id = \$1 and posted_at is null/);
    expect(sb.from).not.toHaveBeenCalled();
  });

  it('checks the session first', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(
      updatePost({ id: POST, client_slug: 'alpha', month_slug: '2026-12', patch: { status: 'posted' } }),
    ).rejects.toThrow('Not signed in');
    expect(db.tx).not.toHaveBeenCalled();
  });
});
