import { describe, expect, it } from 'vitest';
import {
  CREATIVE_BUCKET,
  MAX_UPLOAD_BYTES,
  SIGNED_URL_SECONDS,
  creativeKind,
  snapshotRef,
  storagePathForRef,
  storagePathFor,
  storageRef,
  validateUpload,
} from './storage';

const MB = 1024 * 1024;

describe('constants', () => {
  it('names the private bucket, the size cap and the link lifetime', () => {
    expect(CREATIVE_BUCKET).toBe('creative');
    expect(MAX_UPLOAD_BYTES).toBe(200 * MB);
    expect(SIGNED_URL_SECONDS).toBe(3600);
  });
});

describe('validateUpload', () => {
  it('accepts jpeg, png, webp, mp4 and mov', () => {
    const files = [
      { name: 'a.jpg', type: 'image/jpeg' },
      { name: 'a.JPEG', type: 'image/jpeg' },
      { name: 'a.png', type: 'image/png' },
      { name: 'a.webp', type: 'image/webp' },
      { name: 'a.mp4', type: 'video/mp4' },
      { name: 'a.mov', type: 'video/quicktime' },
    ];
    for (const f of files) expect(validateUpload({ ...f, size: 5 * MB })).toEqual({ ok: true });
  });

  it('rejects a pdf with a reason naming what is allowed', () => {
    const r = validateUpload({ name: 'brief.pdf', type: 'application/pdf', size: MB });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      for (const kind of ['JPG', 'PNG', 'WebP', 'MP4', 'MOV']) expect(r.reason).toContain(kind);
    }
  });

  it('rejects a file whose name and type disagree', () => {
    expect(validateUpload({ name: 'a.pdf', type: 'image/jpeg', size: MB }).ok).toBe(false);
    expect(validateUpload({ name: 'a.jpg', type: 'application/pdf', size: MB }).ok).toBe(false);
    expect(validateUpload({ name: 'noext', type: 'image/jpeg', size: MB }).ok).toBe(false);
  });

  it('rejects a file over 200 MB before any upload starts', () => {
    const r = validateUpload({ name: 'reel.mp4', type: 'video/mp4', size: 200 * MB + 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('200 MB');
    expect(validateUpload({ name: 'reel.mp4', type: 'video/mp4', size: 200 * MB })).toEqual({ ok: true });
  });

  it('rejects a zero byte file', () => {
    const r = validateUpload({ name: 'a.jpg', type: 'image/jpeg', size: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/empty/i);
  });
});

describe('storagePathFor', () => {
  const base = {
    clientSlug: 'michelle-brock',
    monthId: '11111111-1111-4111-8111-111111111111',
    postId: '22222222-2222-4222-8222-222222222222',
    fileName: 'Kitchen Reel.MP4',
  };

  it('namespaces by client slug, month id and post id', () => {
    expect(storagePathFor(base).startsWith(`michelle-brock/${base.monthId}/${base.postId}/`)).toBe(true);
    expect(storagePathFor(base).split('/')).toHaveLength(4);
  });

  it('strips traversal from the file name', () => {
    expect(storagePathFor({ ...base, fileName: '../../evil.mp4' })).not.toContain('..');
    expect(storagePathFor({ ...base, fileName: '..\\..\\evil.mp4' })).not.toContain('..');
    expect(storagePathFor({ ...base, fileName: '/etc/passwd.jpg' }).split('/')).toHaveLength(4);
  });

  it('keeps the extension and makes the name unique per upload', () => {
    const a = storagePathFor(base);
    const b = storagePathFor(base);
    expect(a).toMatch(/\.mp4$/);
    expect(a).toContain('kitchen-reel');
    expect(a).not.toBe(b);
  });

  it('refuses a slug or id that could escape its folder', () => {
    expect(() => storagePathFor({ ...base, clientSlug: '../other' })).toThrow();
    expect(() => storagePathFor({ ...base, monthId: 'x/..' })).toThrow();
    expect(() => storagePathFor({ ...base, postId: '' })).toThrow();
  });
});

describe('storage refs', () => {
  const path = 'michelle-brock/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/a-x.mp4';

  it('round-trips a path through a storage ref for its own client', () => {
    expect(storageRef(path)).toBe(`storage:${path}`);
    expect(storagePathForRef(storageRef(path), 'michelle-brock')).toBe(path);
  });

  it('ignores refs that are not storage refs', () => {
    expect(storagePathForRef('https://example.com/a.jpg', 'michelle-brock')).toBeNull();
    expect(storagePathForRef(path, 'michelle-brock')).toBeNull();
  });

  it("refuses another client's path", () => {
    expect(storagePathForRef(storageRef(path), 'someone-else')).toBeNull();
    expect(storagePathForRef('storage:michelle-brockx/a.jpg', 'michelle-brock')).toBeNull();
  });

  it('refuses traversal, absolute paths and empty paths', () => {
    expect(storagePathForRef('storage:michelle-brock/../other/a.jpg', 'michelle-brock')).toBeNull();
    expect(storagePathForRef('storage:/michelle-brock/a.jpg', 'michelle-brock')).toBeNull();
    expect(storagePathForRef('storage:michelle-brock/a\\..\\b.jpg', 'michelle-brock')).toBeNull();
    expect(storagePathForRef('storage:michelle-brock/', 'michelle-brock')).toBeNull();
    expect(storagePathForRef('storage:', 'michelle-brock')).toBeNull();
    expect(storagePathForRef(storageRef(path), '')).toBeNull();
  });
});

describe('creativeKind', () => {
  it('reads image or video from the extension', () => {
    expect(creativeKind('a/b/c.JPG')).toBe('image');
    expect(creativeKind('a/b/c.webp')).toBe('image');
    expect(creativeKind('a/b/c.mov')).toBe('video');
    expect(creativeKind('a/b/c.mp4')).toBe('video');
    expect(creativeKind('a/b/c.pdf')).toBeNull();
  });
});

describe('snapshotRef', () => {
  it('writes a Storage asset as a storage ref and other providers unchanged', () => {
    expect(snapshotRef({ provider: 'supabase', provider_ref: 'acme/m/p/a.jpg' })).toBe('storage:acme/m/p/a.jpg');
    expect(snapshotRef({ provider: 'drive', provider_ref: 'https://drive.google.com/x' })).toBe(
      'https://drive.google.com/x',
    );
    expect(snapshotRef({ provider: 'dam', provider_ref: '/Volumes/DAM/a.mov' })).toBe('/Volumes/DAM/a.mov');
  });
});
