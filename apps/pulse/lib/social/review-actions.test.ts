import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ query: vi.fn() }));
const db = vi.hoisted(() => ({
  q: vi.fn(),
  qOne: vi.fn(),
  tx: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(client)),
}));
vi.mock('@/lib/db', () => db);

const session = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock('@/lib/session', () => session);

const next = vi.hoisted(() => ({ revalidatePath: vi.fn(), cbs: [] as Array<() => Promise<void> | void> }));
vi.mock('next/cache', () => ({ revalidatePath: next.revalidatePath }));
vi.mock('next/server', () => ({ after: (cb: () => Promise<void> | void) => void next.cbs.push(cb) }));

const queries = vi.hoisted(() => ({ listPosts: vi.fn(), listPostPlatforms: vi.fn() }));
vi.mock('./queries', () => queries);

const rq = vi.hoisted(() => ({ getLatestReviewLink: vi.fn() }));
vi.mock('./review-queries', async (orig) => ({
  ...(await orig<typeof import('./review-queries')>()),
  getLatestReviewLink: rq.getLatestReviewLink,
}));

const linear = vi.hoisted(() => ({ commentAndRecord: vi.fn() }));
vi.mock('./linear', async (orig) => ({
  ...(await orig<typeof import('./linear')>()),
  commentAndRecord: linear.commentAndRecord,
}));

import { createClientContact, retryLinearComment, revokeReviewLink, sendForReview } from './review-actions';

const MONTH_ID = '11111111-1111-4111-8111-111111111111';
const CONTACT_ID = '22222222-2222-4222-8222-222222222222';
const MONTH = {
  id: MONTH_ID,
  client_id: 'c1',
  month: '2026-12-01',
  kind: 'monthly',
  name: null,
  range_start: null,
  range_end: null,
  sent_at: null,
  built_by: null,
};
const POST = {
  id: 'p1', month_id: MONTH_ID, post_date: '2026-12-03', post_time: null, platform: null, pillar: null,
  content_type: 'photo', description: 'A post', shoot_id: null, status: 'planned', asset_ready: false,
  asset_url: null, owner_person_id: null, sort_index: 0,
};
const SEND = { month_id: MONTH_ID, client_user_id: CONTACT_ID, client_slug: 'acme', month_slug: '2026-12' };
const RETRY = { month_id: MONTH_ID, client_slug: 'acme', month_slug: '2026-12' };
const runAfter = async () => { for (const cb of next.cbs.splice(0)) await cb(); };
const sqls = () => client.query.mock.calls.map(([s]) => String(s));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://pulse.example.com/');
  for (const m of [client.query, db.q, db.qOne, db.tx, session.requireUser, next.revalidatePath,
    queries.listPosts, queries.listPostPlatforms, rq.getLatestReviewLink, linear.commentAndRecord]) m.mockClear();
  next.cbs.length = 0;
  session.requireUser.mockReset();
  session.requireUser.mockResolvedValue({ email: 'sam@pulsecommunityagency.com' });
  db.q.mockReset();
  db.q.mockResolvedValue([]);
  db.qOne.mockReset();
  db.qOne.mockImplementation(async (sql: string) => {
    if (/from public\.months/.test(sql)) return MONTH;
    if (/from public\.clients/.test(sql)) return { name: 'Michelle Brock' };
    if (/from command\.client_users/.test(sql)) return { name: 'Michelle' };
    return null;
  });
  queries.listPosts.mockResolvedValue([POST]);
  queries.listPostPlatforms.mockResolvedValue([]);
  rq.getLatestReviewLink.mockResolvedValue(null);
  linear.commentAndRecord.mockReset();
  linear.commentAndRecord.mockResolvedValue({ ok: true });
  client.query.mockReset();
  client.query.mockImplementation(async (sql: string) => {
    if (/from command\.client_users/.test(sql)) return { rows: [{}], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sendForReview and Linear', () => {
  it('requires a user first: signed out, it throws and does no database work', async () => {
    session.requireUser.mockRejectedValue(new Error('Not signed in'));
    await expect(sendForReview(SEND)).rejects.toThrow('Not signed in');
    expect(db.q).not.toHaveBeenCalled();
    expect(db.qOne).not.toHaveBeenCalled();
    expect(db.tx).not.toHaveBeenCalled();
    expect(next.cbs).toHaveLength(0);
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
  });

  it('returns the review url without waiting on Linear, and schedules the comment after the commit', async () => {
    let committed = false;
    db.tx.mockImplementationOnce(async (fn: (c: unknown) => Promise<unknown>) => {
      const r = await fn(client);
      committed = true;
      return r;
    });
    let committedWhenPosted: boolean | null = null;
    linear.commentAndRecord.mockImplementationOnce(async () => {
      committedWhenPosted = committed;
      return { ok: true };
    });
    const res = await sendForReview(SEND);
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('unreachable');
    expect(res.reviewUrl).toMatch(/^https:\/\/pulse\.example\.com\/review\/[A-Za-z0-9_-]{43}$/);
    // Scheduled with after(), not run yet.
    expect(next.cbs).toHaveLength(1);
    expect(linear.commentAndRecord).not.toHaveBeenCalled();

    await runAfter();
    expect(committedWhenPosted).toBe(true);
    expect(linear.commentAndRecord).toHaveBeenCalledTimes(1);
    const [monthId, arg] = linear.commentAndRecord.mock.calls[0];
    expect(monthId).toBe(MONTH_ID);
    expect(arg.clientName).toBe('Michelle Brock');
    expect(arg.calendarLabel).toBe('December 2026');
    expect(arg.body).toContain(res.reviewUrl);
    expect(arg.body).toContain('Sent to: Michelle');
    expect(arg.body).toContain('Sent by: sam@pulsecommunityagency.com');
  });

  it('still returns ok when Linear rejects, and swallows the failure by message only', async () => {
    linear.commentAndRecord.mockRejectedValue(new Error('linear exploded'));
    const res = await sendForReview(SEND);
    expect(res).toMatchObject({ ok: true });
    await expect(runAfter()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith('linear comment on send skipped:', 'linear exploded');
  });

  it('does not schedule Linear when the send is refused or fails', async () => {
    queries.listPosts.mockResolvedValue([]);
    expect(await sendForReview(SEND)).toEqual({ ok: false, reason: 'This calendar has no posts yet.' });
    queries.listPosts.mockResolvedValue([POST]);
    db.tx.mockRejectedValueOnce(Object.assign(new Error('db'), { code: '40001' }));
    expect((await sendForReview(SEND)).ok).toBe(false);
    expect(next.cbs).toHaveLength(0);
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
  });

  it('never writes the Linear warning inside the transaction', async () => {
    await sendForReview(SEND);
    expect(sqls().some((s) => /linear_warning/.test(s))).toBe(false);
  });
});

const LINK = {
  id: 't1', client_user_id: CONTACT_ID, artifact_id: MONTH_ID,
  snapshot: { calendar_kind: 'monthly', label: 'December 2026', posts: [], taken_at: '2026-12-03T00:00:00.000Z' },
  minted_by: 'sam@pulsecommunityagency.com', built_by: null,
  expires_at: '2027-03-01T00:00:00.000Z', consumed_at: null, revoked_at: null,
  created_at: '2026-12-03T22:12:00.000Z',
};

describe('sendForReview snapshot creative', () => {
  it('writes Storage assets as storage refs and other providers unchanged', async () => {
    db.q.mockImplementation(async (sql: string) =>
      /from public\.assets/.test(sql)
        ? [
            { post_id: 'p1', provider: 'supabase', provider_ref: 'acme/m/p1/a.mp4' },
            { post_id: 'p1', provider: 'drive', provider_ref: 'https://drive.google.com/x' },
          ]
        : [],
    );
    const res = await sendForReview(SEND);
    expect(res.ok).toBe(true);
    const insert = client.query.mock.calls.find(([sql]) => /insert into command\.portal_tokens/.test(String(sql)));
    const snapshot = JSON.parse(insert![1][3]);
    expect(snapshot.posts[0].asset_refs).toEqual(['storage:acme/m/p1/a.mp4', 'https://drive.google.com/x']);
  });
});

describe('retryLinearComment', () => {
  it('requires a user first: signed out, it throws and does no database work', async () => {
    session.requireUser.mockRejectedValue(new Error('Not signed in'));
    await expect(retryLinearComment(RETRY)).rejects.toThrow('Not signed in');
    expect(db.q).not.toHaveBeenCalled();
    expect(db.qOne).not.toHaveBeenCalled();
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
  });

  it('rejects a malformed month id before any query', async () => {
    await expect(retryLinearComment({ ...RETRY, month_id: 'nope' })).rejects.toThrow('Calendar not found.');
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it('draft: posts nothing and clears the warning with an update on public.months', async () => {
    rq.getLatestReviewLink.mockResolvedValue(null);
    await retryLinearComment(RETRY);
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
    expect(db.q).toHaveBeenCalledTimes(1);
    expect(db.q).toHaveBeenCalledWith('update public.months set linear_warning = null where id = $1', [MONTH_ID]);
    expect(next.revalidatePath).toHaveBeenCalledWith('/clients/acme/months/2026-12/calendar');
  });

  it('sent and unanswered: posts the sent comment without the url, naming the contact', async () => {
    rq.getLatestReviewLink.mockResolvedValue({ link: LINK, verdict: null });
    await retryLinearComment(RETRY);
    expect(linear.commentAndRecord).toHaveBeenCalledTimes(1);
    const [monthId, arg] = linear.commentAndRecord.mock.calls[0];
    expect(monthId).toBe(MONTH_ID);
    expect(arg.clientName).toBe('Michelle Brock');
    expect(arg.calendarLabel).toBe('December 2026');
    expect(arg.body).toContain('Calendar sent for client review: December 2026');
    expect(arg.body).toContain('The review link was sent to Michelle.');
    expect(arg.body).toContain('Sent: Dec 3, 2026, 4:12 PM CST');
    expect(arg.body).not.toMatch(/https?:\/\//);
    expect(db.q).not.toHaveBeenCalled();
  });

  it('answered: posts the verdict comment with the note quoted', async () => {
    rq.getLatestReviewLink.mockResolvedValue({
      link: LINK,
      verdict: {
        id: 'v1', portal_token_id: 't1', verdict: 'changes_requested', responder_name: 'Michelle',
        note: 'Swap the 12th', responded_at: '2026-12-04T16:00:00.000Z',
      },
    });
    await retryLinearComment(RETRY);
    expect(linear.commentAndRecord).toHaveBeenCalledTimes(1);
    const [monthId, arg] = linear.commentAndRecord.mock.calls[0];
    expect(monthId).toBe(MONTH_ID);
    expect(arg.body).toContain('Michelle Brock requested changes to the calendar: December 2026');
    expect(arg.body).toContain('Answered by: Michelle');
    expect(arg.body).toContain('> Swap the 12th');
    expect(arg.body).toContain('Answered: Dec 4, 2026, 10:00 AM CST');
  });

  it('answered with approval and no note: says so', async () => {
    rq.getLatestReviewLink.mockResolvedValue({
      link: LINK,
      verdict: {
        id: 'v1', portal_token_id: 't1', verdict: 'approved', responder_name: 'Michelle',
        note: null, responded_at: '2026-12-04T16:00:00.000Z',
      },
    });
    await retryLinearComment(RETRY);
    const [, arg] = linear.commentAndRecord.mock.calls[0];
    expect(arg.body).toContain('Michelle Brock approved the calendar: December 2026');
    expect(arg.body).toContain('No note was left.');
  });

  it('awaits the result, so a Linear failure from commentAndRecord is not thrown at the caller', async () => {
    rq.getLatestReviewLink.mockResolvedValue({ link: LINK, verdict: null });
    linear.commentAndRecord.mockResolvedValue({ ok: false, reason: 'LINEAR_API_KEY is not set.' });
    await expect(retryLinearComment(RETRY)).resolves.toBeUndefined();
    expect(next.revalidatePath).toHaveBeenCalledTimes(2);
  });

  it('throws for an unknown calendar without posting', async () => {
    db.qOne.mockImplementation(async () => null);
    await expect(retryLinearComment(RETRY)).rejects.toThrow('Calendar not found.');
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
  });
});

const CLIENT_ID = '33333333-3333-4333-8333-333333333333';
const LINK_ID = '44444444-4444-4444-8444-444444444444';
const REVOKE = { link_id: LINK_ID, month_id: MONTH_ID, client_slug: 'acme', month_slug: '2026-12' };

describe('createClientContact', () => {
  it('requires a user first: signed out, it throws and does no database work', async () => {
    session.requireUser.mockRejectedValue(new Error('Not signed in'));
    await expect(createClientContact({ client_id: CLIENT_ID, name: 'Mo' })).rejects.toThrow('Not signed in');
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it('returns each refusal as a reason and writes nothing', async () => {
    const cases: Array<[Parameters<typeof createClientContact>[0], string]> = [
      [{ client_id: CLIENT_ID, name: '   ' }, 'Add a name for the contact.'],
      [{ client_id: CLIENT_ID, name: 'Mo', email: 'nope' }, 'That email address does not look right.'],
      [{ client_id: 'bad', name: 'Mo' }, 'Unknown client.'],
    ];
    for (const [input, reason] of cases) {
      expect(await createClientContact(input)).toEqual({ ok: false, reason });
    }
    db.qOne.mockResolvedValue(null);
    expect(await createClientContact({ client_id: CLIENT_ID, name: 'Mo' })).toEqual({
      ok: false,
      reason: 'Unknown client.',
    });
    const inserts = db.qOne.mock.calls.filter(([sql]) => /insert into/.test(String(sql)));
    expect(inserts).toHaveLength(0);
  });

  it('returns a reason when the insert fails or returns no row', async () => {
    db.qOne.mockImplementation(async (sql: string) => {
      if (/insert into/.test(sql)) throw new Error('duplicate');
      return { id: CLIENT_ID };
    });
    expect(await createClientContact({ client_id: CLIENT_ID, name: 'Mo' })).toEqual({
      ok: false,
      reason: 'Could not add that contact. Check whether they are already listed.',
    });
    db.qOne.mockImplementation(async (sql: string) => (/insert into/.test(sql) ? null : { id: CLIENT_ID }));
    expect(await createClientContact({ client_id: CLIENT_ID, name: 'Mo' })).toEqual({
      ok: false,
      reason: 'Could not add that contact.',
    });
  });

  it('returns the contact on success, with the trimmed values inserted', async () => {
    const contact = { id: 'u1', client_id: CLIENT_ID, name: 'Mo', email: 'mo@x.com', archived: false };
    db.qOne.mockImplementation(async (sql: string) => (/insert into/.test(sql) ? contact : { id: CLIENT_ID }));
    expect(await createClientContact({ client_id: CLIENT_ID, name: ' Mo ', email: ' mo@x.com ' })).toEqual({
      ok: true,
      contact,
    });
    const insert = db.qOne.mock.calls.find(([sql]) => /insert into/.test(String(sql)));
    expect(insert![1]).toEqual([CLIENT_ID, 'Mo', 'mo@x.com']);
  });
});

describe('revokeReviewLink', () => {
  const updates = () => sqls().filter((s) => /update command\.portal_tokens/.test(s));
  const respond = (opts: { link?: { revoked_at: unknown } | null; answered?: boolean }) => {
    client.query.mockImplementation(async (sql: string) => {
      if (/for update/.test(sql)) {
        return opts.link === null || opts.link === undefined
          ? { rows: [], rowCount: 0 }
          : { rows: [opts.link], rowCount: 1 };
      }
      if (/from command\.review_verdicts/.test(sql)) {
        return { rows: opts.answered ? [{}] : [], rowCount: opts.answered ? 1 : 0 };
      }
      return { rows: [], rowCount: 1 };
    });
  };

  it('requires a user first: signed out, it throws and does no database work', async () => {
    session.requireUser.mockRejectedValue(new Error('Not signed in'));
    await expect(revokeReviewLink(REVOKE)).rejects.toThrow('Not signed in');
    expect(db.tx).not.toHaveBeenCalled();
    expect(client.query).not.toHaveBeenCalled();
  });

  it('refuses malformed ids before touching the database', async () => {
    expect(await revokeReviewLink({ ...REVOKE, link_id: 'x' })).toEqual({ ok: false, reason: 'That link could not be found.' });
    expect(await revokeReviewLink({ ...REVOKE, month_id: 'x' })).toEqual({ ok: false, reason: 'That link could not be found.' });
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('locks the link scoped to this calendar, reads the verdict after the lock, then updates', async () => {
    respond({ link: { revoked_at: null } });
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: true, state: 'draft' });
    const all = sqls();
    // Lock, verdict check, revoke, then the newest live link left (none here).
    expect(all).toHaveLength(4);
    expect(all[0]).toMatch(/for update/);
    expect(all[0]).toMatch(/purpose = 'approval'/);
    expect(all[0]).toMatch(/artifact_kind = 'calendar'/);
    expect(all[0]).toMatch(/artifact_id = \$2/);
    expect(client.query.mock.calls[0][1]).toEqual([LINK_ID, MONTH_ID]);
    expect(all[1]).toMatch(/from command\.review_verdicts/);
    expect(client.query.mock.calls[1][1]).toEqual([LINK_ID]);
    expect(all[2]).toMatch(/update command\.portal_tokens set revoked_at = now\(\)/);
    expect(client.query.mock.calls[2][1]).toEqual([LINK_ID]);
    expect(next.revalidatePath).toHaveBeenCalledWith('/clients/acme/months/2026-12/calendar');
  });

  it('reports the state an older answered link leaves the calendar in', async () => {
    const older = {
      id: '55555555-5555-4555-8555-555555555555',
      client_user_id: CONTACT_ID,
      artifact_id: MONTH_ID,
      snapshot: {},
      minted_by: 'p',
      built_by: null,
      expires_at: new Date('2027-01-01T00:00:00Z'),
      consumed_at: null,
      revoked_at: null,
      created_at: new Date('2026-11-01T00:00:00Z'),
    };
    client.query.mockImplementation(async (sql: string, params: unknown[]) => {
      if (/for update/.test(sql)) return { rows: [{ revoked_at: null }], rowCount: 1 };
      if (/from command\.review_verdicts/.test(sql)) {
        // The revoked link has no answer; the older one asked for changes.
        if (params[0] === LINK_ID) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              id: 'v1',
              portal_token_id: older.id,
              verdict: 'changes_requested',
              responder_name: 'Ana',
              note: null,
              responded_at: new Date('2026-11-02T00:00:00Z'),
            },
          ],
          rowCount: 1,
        };
      }
      if (/order by created_at desc/.test(sql)) return { rows: [older], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    });
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: true, state: 'changes_requested' });
  });

  it('answered: returns the reason and does not update', async () => {
    respond({ link: { revoked_at: null }, answered: true });
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: false, reason: 'The client already answered this calendar.' });
    expect(updates()).toHaveLength(0);
  });

  it('answered wins over already revoked', async () => {
    respond({ link: { revoked_at: new Date() }, answered: true });
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: false, reason: 'The client already answered this calendar.' });
  });

  it('already revoked: returns the reason and does not update', async () => {
    respond({ link: { revoked_at: new Date() } });
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: false, reason: 'That link was already revoked.' });
    expect(updates()).toHaveLength(0);
  });

  it('missing or another calendar: returns the reason, reads no verdict and does not update', async () => {
    respond({ link: null });
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: false, reason: 'That link could not be found.' });
    expect(sqls()).toHaveLength(1);
    expect(updates()).toHaveLength(0);
  });

  it('returns a reason when the transaction fails, logging only a code', async () => {
    db.tx.mockRejectedValueOnce(Object.assign(new Error('secret detail'), { code: '40001' }));
    expect(await revokeReviewLink(REVOKE)).toEqual({ ok: false, reason: 'Could not revoke that link. Nothing was changed.' });
    expect(console.error).toHaveBeenCalledWith('revokeReviewLink failed (40001)');
  });
});
