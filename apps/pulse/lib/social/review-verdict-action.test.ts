import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ query: vi.fn() }));
const db = vi.hoisted(() => ({
  q: vi.fn(),
  qOne: vi.fn(),
  tx: vi.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(client)),
}));
vi.mock('@/lib/db', () => db);
const hdrs = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('next/headers', () => ({
  headers: async () => ({ get: (k: string) => hdrs.map.get(k.toLowerCase()) ?? null }),
}));

const afterQ = vi.hoisted(() => ({ cbs: [] as Array<() => Promise<void> | void> }));
vi.mock('next/server', () => ({ after: (cb: () => Promise<void> | void) => void afterQ.cbs.push(cb) }));
const runAfter = async () => { for (const cb of afterQ.cbs.splice(0)) await cb(); };
const linear = vi.hoisted(() => ({ commentAndRecord: vi.fn(async () => ({ ok: true })), calls: [] as string[] }));
vi.mock('./linear', async (orig) => ({ ...(await orig<typeof import('./linear')>()), commentAndRecord: linear.commentAndRecord }));

import { NOT_ACTIVE_MESSAGE, REVISED_MESSAGE, UNAVAILABLE_MESSAGE } from './review-messages';
import { submitReviewVerdict } from './review-verdict-action';
import { hashToken } from './tokens';

const TOKEN = 'C'.repeat(43);
const HASH = hashToken(TOKEN);
const LINK = {
  id: 't1',
  client_user_id: 'u1',
  artifact_id: 'm1',
  snapshot: { calendar_kind: 'monthly', label: 'December 2026', posts: [], taken_at: '2026-12-01T00:00:00.000Z' },
  minted_by: 'staff@example.com',
  built_by: null,
  expires_at: '2099-03-01T00:00:00.000Z',
  consumed_at: null,
  revoked_at: null,
  created_at: '2026-12-01T00:00:00.000Z',
  has_newer_link: false,
  client_name: 'Example Client',
  contact_name: 'Sam',
};

/** Script the transaction: lock row, resolved link, verdict, then writes. */
function script(opts: { locked?: boolean; link?: Partial<Omit<typeof LINK, 'revoked_at'>> & { revoked_at?: string | null }; verdict?: object | null; insertError?: Error }) {
  client.query.mockImplementation(async (sql: string) => {
    if (/for update/.test(sql)) return { rows: opts.locked === false ? [] : [{ id: 't1' }], rowCount: opts.locked === false ? 0 : 1 };
    if (/from command\.portal_tokens pt/.test(sql)) return { rows: [{ ...LINK, ...opts.link }], rowCount: 1 };
    if (/from command\.review_verdicts/.test(sql)) return { rows: opts.verdict ? [opts.verdict] : [], rowCount: opts.verdict ? 1 : 0 };
    if (/insert into command\.review_verdicts/.test(sql)) {
      if (opts.insertError) throw opts.insertError;
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });
}

const WRITE = /insert into|update command\.|update public\./;
const sqls = () => client.query.mock.calls.map(([sql]) => String(sql));
const submit = (verdict: string, note = '', responderName = 'Sam') =>
  submitReviewVerdict({ token: TOKEN, verdict, responderName, note });

beforeEach(() => {
  client.query.mockReset();
  db.tx.mockClear();
  afterQ.cbs.length = 0;
  linear.commentAndRecord.mockReset();
  linear.commentAndRecord.mockResolvedValue({ ok: true });
  hdrs.map = new Map();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('submitReviewVerdict', () => {
  it('refuses a malformed token without opening a transaction', async () => {
    expect(await submitReviewVerdict({ token: 'nope', verdict: 'approved', responderName: 'Sam', note: '' }))
      .toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('refuses a payload that is not four strings', async () => {
    expect(await submitReviewVerdict(null as never)).toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
    expect(await submitReviewVerdict({ token: TOKEN, verdict: 1, responderName: 'Sam', note: '' } as never))
      .toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
    expect(db.tx).not.toHaveBeenCalled();
  });

  it('locks the token row by hash before reading, then records the approval', async () => {
    script({});
    hdrs.map.set('x-forwarded-for', ' 203.0.113.7 , 10.0.0.1');
    hdrs.map.set('user-agent', 'U'.repeat(600));
    expect(await submit('approved', '', ' Sam ')).toEqual({ ok: true });

    const [lockSql, lockParams] = client.query.mock.calls[0];
    expect(lockSql).toMatch(/for update/);
    expect(lockParams).toEqual([HASH]);
    expect(JSON.stringify(client.query.mock.calls)).not.toContain(TOKEN);

    const insert = client.query.mock.calls.find(([s]) => /insert into command\.review_verdicts/.test(String(s)));
    expect(insert?.[1]).toEqual(['t1', 'approved', 'Sam', null, '203.0.113.7', 'U'.repeat(512)]);
    expect(sqls().some((s) => /set consumed_at/.test(s))).toBe(true);
    expect(sqls().some((s) => /public\.months/.test(s))).toBe(false);
    const order = sqls().map((s) => (/for update/.test(s) ? 'lock' : WRITE.test(s) ? 'write' : 'read'));
    expect(order[0]).toBe('lock');
    expect(order.indexOf('write')).toBeGreaterThan(order.lastIndexOf('read'));
  });

  it('falls back to x-real-ip, and stores null with no headers', async () => {
    script({});
    hdrs.map.set('x-real-ip', '198.51.100.2');
    await submit('approved');
    let insert = client.query.mock.calls.find(([s]) => /insert into/.test(String(s)));
    expect(insert?.[1].slice(4)).toEqual(['198.51.100.2', null]);

    client.query.mockReset();
    script({});
    hdrs.map = new Map();
    await submit('approved');
    insert = client.query.mock.calls.find(([s]) => /insert into/.test(String(s)));
    expect(insert?.[1].slice(4)).toEqual([null, null]);
  });

  it('clears the calendar sent_at on a change request', async () => {
    script({});
    expect(await submit('changes_requested', 'Swap the 12th')).toEqual({ ok: true });
    const months = client.query.mock.calls.find(([s]) => /update public\.months/.test(String(s)));
    expect(months?.[0]).toMatch(/sent_at = null/);
    expect(months?.[1]).toEqual(['m1']);
  });

  it('refuses a link revoked while the client was answering, and writes nothing', async () => {
    script({ link: { revoked_at: '2026-12-05T00:00:00.000Z' } });
    expect(await submit('approved')).toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
    expect(sqls().some((s) => WRITE.test(s))).toBe(false);
  });

  it('refuses a superseded or already answered link', async () => {
    script({ link: { has_newer_link: true } });
    expect(await submit('approved')).toEqual({ ok: false, reason: REVISED_MESSAGE });
    client.query.mockReset();
    script({
      verdict: { id: 'v1', portal_token_id: 't1', verdict: 'approved', responder_name: 'Sam', note: null, responded_at: '2026-12-02T00:00:00.000Z' },
    });
    expect(await submit('approved')).toEqual({ ok: false, reason: 'This calendar already has an answer.' });
    expect(sqls().some((s) => /insert/.test(s))).toBe(false);
  });

  it('refuses an unknown token', async () => {
    script({ locked: false });
    expect(await submit('approved')).toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
  });

  it('refuses an invalid submission after the status check', async () => {
    script({});
    expect(await submit('changes_requested', ' ')).toEqual({ ok: false, reason: 'Please tell us what to change.' });
    expect(sqls().some((s) => /insert/.test(s))).toBe(false);
  });

  it('maps a unique violation to the already answered refusal', async () => {
    script({ insertError: Object.assign(new Error('duplicate key value'), { code: '23505' }) });
    expect(await submit('approved')).toEqual({ ok: false, reason: 'This calendar already has an answer.' });
  });

  it('returns the temporary message on a database failure and logs neither token nor hash', async () => {
    script({ insertError: new Error(`boom near ${HASH}`) });
    expect(await submit('approved')).toEqual({ ok: false, reason: UNAVAILABLE_MESSAGE });
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).toContain('boom');
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain(HASH);
  });

  it('comments on Linear only after the transaction commits, and quotes the note', async () => {
    script({});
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
    expect(await submit('changes_requested', 'Swap the 12th')).toEqual({ ok: true });
    // Scheduled, not run: the client's response does not wait on Linear.
    expect(afterQ.cbs).toHaveLength(1);
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
    await runAfter();
    expect(committedWhenPosted).toBe(true);
    const [monthId, arg] = linear.commentAndRecord.mock.calls[0] as unknown as [string, { clientName: string; calendarLabel: string; body: string }];
    expect(monthId).toBe('m1');
    expect(arg.clientName).toBe('Example Client');
    expect(arg.calendarLabel).toBe('December 2026');
    expect(arg.body).toContain('> Swap the 12th');
    expect(arg.body).not.toContain(TOKEN);
    expect(arg.body).not.toContain(HASH);
  });

  it('still returns ok when the Linear step throws', async () => {
    script({});
    linear.commentAndRecord.mockRejectedValueOnce(new Error('boom'));
    expect(await submit('approved')).toEqual({ ok: true });
    await expect(runAfter()).resolves.toBeUndefined();
    expect(linear.commentAndRecord).toHaveBeenCalledTimes(1);
  });

  it('does not call Linear when the answer is refused', async () => {
    script({ locked: false });
    await submit('approved');
    expect(afterQ.cbs).toHaveLength(0);
    await runAfter();
    expect(linear.commentAndRecord).not.toHaveBeenCalled();
  });
});
