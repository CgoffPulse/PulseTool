import 'server-only';
import { supabaseServer } from './supabase/server';
import { CREATIVE_BUCKET, SIGNED_URL_SECONDS, STORAGE_REF_PREFIX, storagePathForRef } from './storage';
import type { CalendarSnapshot } from './types';

// Server only, and deliberately not a 'use server' module: the public review
// page and its archive import it, and it must add no server action to them.

/**
 * The snapshots with every `storage:` ref swapped for a signed URL that lasts
 * `SIGNED_URL_SECONDS`, in one batch call however many there are. A ref that is
 * not under `<clientSlug>/`, or that climbs or starts at the root, is never
 * signed. It and any ref that fails to sign become '' (the placeholder), so
 * no bucket path reaches the page except inside a signed URL. Other refs pass
 * through unchanged.
 */
export async function signSnapshots(
  snapshots: CalendarSnapshot[],
  clientSlug: string,
): Promise<CalendarSnapshot[]> {
  const paths = new Set<string>();
  for (const s of snapshots) {
    for (const p of s.posts) {
      for (const ref of p.asset_refs) {
        const path = storagePathForRef(ref, clientSlug);
        if (path) paths.add(path);
      }
    }
  }

  const signed = new Map<string, string>();
  if (paths.size > 0) {
    try {
      const { data, error } = await supabaseServer()
        .storage.from(CREATIVE_BUCKET)
        .createSignedUrls([...paths], SIGNED_URL_SECONDS);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        if (row.path && row.signedUrl && !row.error) signed.set(row.path, row.signedUrl);
      }
    } catch (err) {
      // The message only, never the paths.
      console.error('review page: signing creative failed:', err instanceof Error ? err.message : 'unknown error');
    }
  }

  const swap = (ref: string): string => {
    if (!ref.startsWith(STORAGE_REF_PREFIX)) return ref;
    const path = storagePathForRef(ref, clientSlug);
    return (path && signed.get(path)) || '';
  };
  return snapshots.map((s) => ({
    ...s,
    posts: s.posts.map((p) => ({ ...p, asset_refs: p.asset_refs.map(swap) })),
  }));
}
