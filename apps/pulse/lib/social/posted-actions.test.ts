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

import { markPlatformPosted, setPostPlatforms, updatePost } from './actions';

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

  it('keeps the original posted time when an already posted platform is ticked again', async () => {
    tickAnswers('scheduled', 1, [true, false]);
    await markPlatformPosted({ ...base, platform: 'IG', posted: true });
    expect(client.query.mock.calls[1][0]).toMatch(/coalesce\(posted_at, now\(\)\)/);
  });

  it('throws, so the transaction rolls back, when the post is not on that platform', async () => {
    tickAnswers('scheduled', 0, []);
    await expect(markPlatformPosted({ ...base, platform: 'TikTok', posted: true })).rejects.toThrow(
      'Post is not on platform: TikTok',
    );
  });
});

describe('updatePost with a status', () => {
  const upd = (patch: Parameters<typeof updatePost>[0]['patch']) =>
    updatePost({ id: POST, client_slug: 'alpha', month_slug: '2026-12', patch });

  /** Queue the transaction's answers: the locked status, then the update. */
  function statusAnswers(from: string) {
    client.query
      .mockResolvedValueOnce({ rows: [{ status: from }] })
      .mockResolvedValueOnce({ rows: [{ month_id: 'm1' }] })
      .mockResolvedValue({ rows: [], rowCount: 1 });
  }

  it('locks the post, sets Posted and ticks every unposted platform in one transaction', async () => {
    statusAnswers('scheduled');
    await upd({ status: 'posted' });
    expect(db.tx).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).toMatch(/select status from public\.posts where id = \$1 for update/);
    expect(client.query.mock.calls[1][0]).toMatch(/update public\.posts set status = \$2/);
    expect(client.query.mock.calls[1][1]).toEqual([POST, 'posted']);
    expect(client.query.mock.calls[2][0]).toMatch(
      /update public\.post_platforms set posted_at = now\(\) where post_id = \$1 and posted_at is null/,
    );
    expect(sb.from).not.toHaveBeenCalled();
  });

  it('clears every platform tick when a Posted post moves back to an earlier stage (R43)', async () => {
    statusAnswers('posted');
    await upd({ status: 'edited' });
    expect(client.query.mock.calls[1][1]).toEqual([POST, 'edited']);
    expect(client.query.mock.calls[2][0]).toMatch(
      /update public\.post_platforms set posted_at = null where post_id = \$1/,
    );
    expect(client.query).toHaveBeenCalledTimes(3);
  });

  it('leaves the ticks alone between two stages before Posted', async () => {
    statusAnswers('planned');
    await upd({ status: 'captured' });
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  it('applies the other patch fields inside the same transaction', async () => {
    statusAnswers('scheduled');
    await upd({ status: 'posted', description: 'Final cut', asset_ready: true });
    expect(db.tx).toHaveBeenCalledTimes(1);
    const [sql, params] = client.query.mock.calls[1];
    expect(sql).toMatch(/set description = \$2, status = \$3, asset_ready = \$4/);
    expect(params).toEqual([POST, 'Final cut', 'posted', true]);
    expect(sb.from).not.toHaveBeenCalled();
  });

  it('throws, so nothing changes, when the post is gone', async () => {
    client.query.mockResolvedValueOnce({ rows: [] });
    await expect(upd({ status: 'posted' })).rejects.toThrow('That post could not be found.');
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('checks the session first', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(upd({ status: 'posted' })).rejects.toThrow('Not signed in');
    expect(db.tx).not.toHaveBeenCalled();
  });
});

describe('setPostPlatforms', () => {
  const set = (platforms: string[]) => setPostPlatforms({ ...base, platforms });

  /** Queue the transaction's answers: status, current platforms, then the flags after. */
  function platformAnswers(status: string, have: string[], flags: boolean[]) {
    client.query.mockImplementation(async (sql: string) => {
      if (/for update/.test(sql)) return { rows: [{ status }] };
      if (/select platform from/.test(sql)) return { rows: have.map((platform) => ({ platform })) };
      if (/posted_at is not null as posted/.test(sql)) return { rows: flags.map((posted) => ({ posted })) };
      return { rows: [], rowCount: 1 };
    });
  }
  const statusWrites = () =>
    client.query.mock.calls.filter(([sql]) => /update public\.posts set status/.test(sql));

  it('checks the session first', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(set(['Instagram'])).rejects.toThrow('Not signed in');
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('locks the post first and changes the platforms in one transaction', async () => {
    platformAnswers('scheduled', ['Instagram', 'Facebook'], [false, false]);
    await set(['Instagram', 'LinkedIn']);
    expect(db.tx).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).toMatch(/select status from public\.posts where id = \$1 for update/);
    const del = client.query.mock.calls.find(([sql]) => /delete from public\.post_platforms/.test(sql));
    expect(del?.[1]).toEqual([POST, ['Facebook']]);
    const ins = client.query.mock.calls.find(([sql]) => /insert into public\.post_platforms/.test(sql));
    expect(ins?.[1]).toEqual([POST, ['LinkedIn']]);
    expect(statusWrites()).toHaveLength(0);
    expect(sb.from).not.toHaveBeenCalled();
  });

  it('moves a Posted post back to Scheduled when an unposted platform is added', async () => {
    platformAnswers('posted', ['Instagram'], [true, false]);
    await set(['Instagram', 'Facebook']);
    expect(statusWrites()[0][1]).toEqual([POST, 'scheduled']);
  });

  it('sets the post to Posted when removing the last unposted platform leaves every tick on', async () => {
    platformAnswers('scheduled', ['Instagram', 'Facebook'], [true]);
    await set(['Instagram']);
    expect(statusWrites()[0][1]).toEqual([POST, 'posted']);
  });

  it('leaves the status alone when no platforms are left', async () => {
    platformAnswers('scheduled', ['Instagram'], []);
    await set([]);
    expect(statusWrites()).toHaveLength(0);
  });

  it('refuses an unknown platform before touching the database', async () => {
    await expect(set(['Myspace'])).rejects.toThrow('Unknown platform: Myspace');
    expect(db.tx).not.toHaveBeenCalled();
  });
});
