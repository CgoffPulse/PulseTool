import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarSnapshot, SnapshotPost } from './types';

vi.mock('server-only', () => ({}));

const storage = vi.hoisted(() => ({ from: vi.fn(), createSignedUrls: vi.fn() }));
vi.mock('./supabase/server', () => ({
  supabaseServer: () => ({ storage: { from: storage.from } }),
}));

import { signSnapshots } from './creative-urls';

const A = 'acme/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/x-a.jpg';
const B = 'acme/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/y-b.mp4';

function post(refs: string[]): SnapshotPost {
  return {
    post_id: 'p', post_date: '2026-12-03', post_time: null, platforms: [], content_type: 'reel',
    caption: null, asset_refs: refs,
  };
}
function snap(...posts: SnapshotPost[]): CalendarSnapshot {
  return { calendar_kind: 'monthly', label: 'December 2026', posts, taken_at: '2026-12-01T00:00:00.000Z' };
}

beforeEach(() => {
  storage.from.mockReset();
  storage.createSignedUrls.mockReset();
  storage.from.mockReturnValue({ createSignedUrls: storage.createSignedUrls });
  storage.createSignedUrls.mockImplementation(async (paths: string[]) => ({
    data: paths.map((p) => ({ path: p, signedUrl: `http://127.0.0.1:56321/storage/v1/object/sign/creative/${p}?token=t`, error: null })),
    error: null,
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('signSnapshots', () => {
  it('signs every storage ref across every snapshot in one batch call for an hour', async () => {
    const out = await signSnapshots([snap(post([`storage:${A}`]), post([`storage:${B}`, `storage:${A}`])), snap(post([`storage:${B}`]))], 'acme');
    expect(storage.from).toHaveBeenCalledWith('creative');
    expect(storage.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(storage.createSignedUrls).toHaveBeenCalledWith([A, B], 3600);
    expect(out[0].posts[0].asset_refs[0]).toMatch(/^http:\/\/127\.0\.0\.1:56321\/.*x-a\.jpg\?token=t$/);
    expect(out[0].posts[1].asset_refs).toHaveLength(2);
    expect(out[1].posts[0].asset_refs[0]).toContain('y-b.mp4?token=t');
  });

  it('passes http(s) refs through and makes no call when nothing needs signing', async () => {
    const out = await signSnapshots([snap(post(['https://cdn.example.com/a.jpg', 'drive-id-123']))], 'acme');
    expect(storage.createSignedUrls).not.toHaveBeenCalled();
    expect(out[0].posts[0].asset_refs).toEqual(['https://cdn.example.com/a.jpg', 'drive-id-123']);
  });

  it("never signs another client's path or a traversal, and drops them from the page", async () => {
    const out = await signSnapshots(
      [snap(post(['storage:other/a.jpg', 'storage:acme/../other/a.jpg', 'storage:/acme/a.jpg', `storage:${A}`]))],
      'acme',
    );
    expect(storage.createSignedUrls).toHaveBeenCalledWith([A], 3600);
    const refs = out[0].posts[0].asset_refs;
    expect(refs.slice(0, 3)).toEqual(['', '', '']);
    expect(refs[3]).toContain('x-a.jpg?token=t');
    expect(JSON.stringify(out)).not.toContain('storage:');
  });

  it('shows placeholders, and no paths, when signing fails', async () => {
    storage.createSignedUrls.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    const out = await signSnapshots([snap(post([`storage:${A}`]))], 'acme');
    expect(out[0].posts[0].asset_refs).toEqual(['']);
    storage.createSignedUrls.mockRejectedValueOnce(new Error('network'));
    const out2 = await signSnapshots([snap(post([`storage:${A}`]))], 'acme');
    expect(out2[0].posts[0].asset_refs).toEqual(['']);
  });

  it('leaves the input snapshot untouched', async () => {
    const input = snap(post([`storage:${A}`]));
    await signSnapshots([input], 'acme');
    expect(input.posts[0].asset_refs).toEqual([`storage:${A}`]);
  });
});

describe('creative-urls module', () => {
  it('is marked server only, so it can never be bundled for the browser', () => {
    const src = readFileSync(new URL('./creative-urls.ts', import.meta.url), 'utf8');
    expect(src.split('\n')[0]).toBe("import 'server-only';");
  });
});
