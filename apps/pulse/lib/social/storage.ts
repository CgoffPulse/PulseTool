// Creative uploads: validation, bucket paths and `storage:` refs.
// Pure. No network call in this module; it is safe in the browser and on the server.

export const CREATIVE_BUCKET = 'creative';
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const SIGNED_URL_SECONDS = 3600;

/** Prefix a snapshot uses for a file in the private bucket. Never rendered. */
export const STORAGE_REF_PREFIX = 'storage:';

/** MIME type to the extensions a file of that type may carry. */
const ALLOWED: Record<string, { exts: string[]; kind: 'image' | 'video' }> = {
  'image/jpeg': { exts: ['jpg', 'jpeg'], kind: 'image' },
  'image/png': { exts: ['png'], kind: 'image' },
  'image/webp': { exts: ['webp'], kind: 'image' },
  'video/mp4': { exts: ['mp4'], kind: 'video' },
  'video/quicktime': { exts: ['mov'], kind: 'video' },
};

/** The MIME types the bucket accepts. `supabase/config.toml` lists the same set. */
export const ALLOWED_MIME_TYPES = Object.keys(ALLOWED);

/** For the file picker's `accept` attribute. */
export const ACCEPT_ATTRIBUTE = [
  ...ALLOWED_MIME_TYPES,
  ...Object.values(ALLOWED).flatMap((a) => a.exts.map((e) => `.${e}`)),
].join(',');

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extensionOf(name: string): string | null {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : null;
}

export function validateUpload(file: {
  name: string;
  size: number;
  type: string;
}): { ok: true } | { ok: false; reason: string } {
  const allowed = ALLOWED[file.type];
  const ext = extensionOf(file.name);
  if (!allowed || !ext || !allowed.exts.includes(ext)) {
    return { ok: false, reason: 'That file type is not supported. Upload a JPG, PNG, WebP, MP4 or MOV.' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: 'That file is empty.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, reason: 'That file is over 200 MB. Export a smaller version and try again.' };
  }
  return { ok: true };
}

function randomId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * `<client-slug>/<month-id>/<post-id>/<random>-<name>.<ext>`. Only the last
 * segment comes from the uploaded file, reduced to a lowercase slug, so it can
 * never add a folder or climb out of one.
 */
export function storagePathFor(input: {
  clientSlug: string;
  monthId: string;
  postId: string;
  fileName: string;
}): string {
  if (!SLUG.test(input.clientSlug)) throw new Error('Unknown client.');
  if (!UUID.test(input.monthId)) throw new Error('Unknown calendar.');
  if (!UUID.test(input.postId)) throw new Error('Unknown post.');

  const base = input.fileName.split(/[\\/]/).pop() ?? '';
  const ext = extensionOf(base);
  const stem = (ext ? base.slice(0, -(ext.length + 1)) : base)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const name = `${randomId()}${stem ? `-${stem}` : ''}${ext ? `.${ext}` : ''}`;
  return `${input.clientSlug}/${input.monthId.toLowerCase()}/${input.postId.toLowerCase()}/${name}`;
}

export function storageRef(path: string): string {
  return `${STORAGE_REF_PREFIX}${path}`;
}

/** How an asset is written into a review snapshot: Storage paths as `storage:` refs, anything else as is. */
export function snapshotRef(asset: { provider: string; provider_ref: string }): string {
  return asset.provider === 'supabase' ? storageRef(asset.provider_ref) : asset.provider_ref;
}

/**
 * The bucket path behind a `storage:` ref, or null. Null for any other ref, and
 * for a path that climbs (`..`), starts at the root, uses a backslash, or does
 * not sit under `<clientSlug>/`. A crafted snapshot cannot sign another
 * client's files or arbitrary bucket paths.
 */
export function storagePathForRef(ref: string, clientSlug: string): string | null {
  if (!ref.startsWith(STORAGE_REF_PREFIX)) return null;
  if (!SLUG.test(clientSlug)) return null;
  const path = ref.slice(STORAGE_REF_PREFIX.length);
  if (path.includes('..') || path.startsWith('/') || path.includes('\\')) return null;
  if (!path.startsWith(`${clientSlug}/`)) return null;
  if (path.length <= clientSlug.length + 1 || path.endsWith('/')) return null;
  return path;
}

/** Image or video, from the file extension. */
export function creativeKind(pathOrName: string): 'image' | 'video' | null {
  const ext = extensionOf(pathOrName);
  if (!ext) return null;
  for (const a of Object.values(ALLOWED)) if (a.exts.includes(ext)) return a.kind;
  return null;
}
