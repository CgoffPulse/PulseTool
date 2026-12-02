import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ q: vi.fn(), qOne: vi.fn(), tx: vi.fn() }));
vi.mock('@/lib/db', () => db);

const bucket = vi.hoisted(() => ({ createSignedUploadUrl: vi.fn(), exists: vi.fn() }));
const from = vi.hoisted(() => vi.fn());
vi.mock('./supabase/server', () => ({ supabaseServer: () => ({ storage: { from } }) }));

const session = vi.hoisted(() => ({ requireUser: vi.fn(), currentUser: vi.fn() }));
vi.mock('@/lib/session', () => session);
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { attachCreative, prepareCreativeUpload } from './actions';

const POST_ID = '22222222-2222-4222-8222-222222222222';
const MONTH_ID = '11111111-1111-4111-8111-111111111111';
const POST = { id: POST_ID, month_id: MONTH_ID, content_type: 'reel', client_slug: 'acme' };
const PREFIX = `acme/${MONTH_ID}/${POST_ID}/`;
const FILE = { post_id: POST_ID, file_name: 'Reel.mp4', size: 1024, type: 'video/mp4' };
const ATTACH = {
  post_id: POST_ID,
  path: `${PREFIX}33333333-3333-4333-8333-333333333333-reel.mp4`,
  content_type: 'video/mp4',
  client_slug: 'acme',
  month_slug: '2026-12',
};

beforeEach(() => {
  db.q.mockReset().mockResolvedValue([]);
  db.qOne.mockReset().mockResolvedValue(POST);
  from.mockReset().mockReturnValue(bucket);
  bucket.createSignedUploadUrl.mockReset().mockImplementation(async (path: string) => ({
    data: { path, token: 'tok', signedUrl: 'http://x' },
    error: null,
  }));
  bucket.exists.mockReset().mockResolvedValue({ data: true, error: null });
  session.requireUser.mockReset().mockResolvedValue({ email: 'christian@pulsecommunityagency.com' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('prepareCreativeUpload', () => {
  it('requires a user before anything else', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(prepareCreativeUpload(FILE)).rejects.toThrow('Not signed in');
    expect(db.qOne).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('refuses a pdf and an oversized file without touching the bucket', async () => {
    expect((await prepareCreativeUpload({ ...FILE, file_name: 'a.pdf', type: 'application/pdf' })).ok).toBe(false);
    expect((await prepareCreativeUpload({ ...FILE, size: 201 * 1024 * 1024 })).ok).toBe(false);
    expect(from).not.toHaveBeenCalled();
  });

  it('refuses an unknown post', async () => {
    db.qOne.mockResolvedValueOnce(null);
    expect(await prepareCreativeUpload(FILE)).toEqual({ ok: false, reason: 'That post could not be found.' });
    expect(await prepareCreativeUpload({ ...FILE, post_id: 'nope' })).toEqual({
      ok: false,
      reason: 'That post could not be found.',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('returns a reason, not a throw, when the client slug fails the storage pattern', async () => {
    db.qOne.mockResolvedValueOnce({ ...POST, client_slug: 'Bad Slug/..' });
    expect(await prepareCreativeUpload(FILE)).toEqual({
      ok: false,
      reason: 'This client cannot take uploads yet. Check its slug.',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('returns a reason when the signed url cannot be made', async () => {
    bucket.createSignedUploadUrl.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect(await prepareCreativeUpload(FILE)).toEqual({
      ok: false,
      reason: 'The upload could not start. Try again.',
    });
  });

  it("returns a signed upload for a path in the post's own folder of the creative bucket", async () => {
    const res = await prepareCreativeUpload(FILE);
    expect(from).toHaveBeenCalledWith('creative');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.path.startsWith(PREFIX)).toBe(true);
    expect(res.path).toMatch(/-reel\.mp4$/);
    expect(res.token).toBe('tok');
  });
});

describe('attachCreative', () => {
  it('requires a user before anything else', async () => {
    session.requireUser.mockRejectedValueOnce(new Error('Not signed in'));
    await expect(attachCreative(ATTACH)).rejects.toThrow('Not signed in');
    expect(db.qOne).not.toHaveBeenCalled();
  });

  it("refuses a path outside the post's folder", async () => {
    for (const path of ['other/x.mp4', `${PREFIX}../x.mp4`, `${PREFIX}a/b.mp4`, PREFIX]) {
      expect(await attachCreative({ ...ATTACH, path })).toEqual({
        ok: false,
        reason: 'That file does not belong to this post.',
      });
    }
    expect(bucket.exists).not.toHaveBeenCalled();
    expect(db.q).not.toHaveBeenCalled();
  });

  it('refuses a type that does not match the file', async () => {
    const unsupported = { ok: false, reason: 'That file type is not supported.' };
    expect(await attachCreative({ ...ATTACH, content_type: 'image/jpeg' })).toEqual(unsupported);
    expect(await attachCreative({ ...ATTACH, content_type: 'application/pdf' })).toEqual(unsupported);
    expect(db.q).not.toHaveBeenCalled();
  });

  it('writes no row when the object is not in the bucket', async () => {
    bucket.exists.mockResolvedValueOnce({ data: false, error: null });
    expect(await attachCreative(ATTACH)).toEqual({
      ok: false,
      reason: 'The upload did not finish. Try again.',
    });
    expect(db.q).not.toHaveBeenCalled();
  });

  it('returns a reason for an unknown post and writes nothing', async () => {
    db.qOne.mockResolvedValueOnce(null);
    expect(await attachCreative(ATTACH)).toEqual({ ok: false, reason: 'That post could not be found.' });
    expect(bucket.exists).not.toHaveBeenCalled();
    expect(db.q).not.toHaveBeenCalled();
  });

  it('inserts one supabase asset with the path and the post id', async () => {
    expect(await attachCreative(ATTACH)).toEqual({ ok: true });
    expect(bucket.exists).toHaveBeenCalledWith(ATTACH.path);
    expect(db.q).toHaveBeenCalledTimes(1);
    const [sql, params] = db.q.mock.calls[0];
    expect(sql).toMatch(/insert into public\.assets/);
    expect(sql).toContain("'supabase'");
    expect(params).toEqual([POST_ID, 'reel', ATTACH.path, 'reel.mp4']);
  });
});
