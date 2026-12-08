'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Film, Image as ImageIcon, Upload } from 'lucide-react';
import { attachCreative, prepareCreativeUpload } from '@/lib/social/actions';
import { supabaseBrowser } from '@/lib/social/supabase/browser';
import { ACCEPT_ATTRIBUTE, CREATIVE_BUCKET, creativeKind, validateUpload } from '@/lib/social/storage';

export interface UploadedCreative {
  post_id: string;
  label: string | null;
}

/**
 * Upload photos, graphics and reels for one post. Each file is checked here,
 * then goes straight from the browser to the private bucket through a
 * single-use signed upload URL; only after that succeeds is it attached to the
 * post. A file that fails anywhere leaves no record behind.
 */
export function CreativeUpload({
  postId,
  clientSlug,
  monthSlug,
  uploaded,
}: {
  postId: string;
  clientSlug: string;
  monthSlug: string;
  uploaded: UploadedCreative[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function uploadOne(file: File): Promise<string | null> {
    const valid = validateUpload(file);
    if (!valid.ok) return `${file.name}: ${valid.reason}`;

    const prepared = await prepareCreativeUpload({
      post_id: postId,
      file_name: file.name,
      size: file.size,
      type: file.type,
    });
    if (!prepared.ok) return `${file.name}: ${prepared.reason}`;

    const { error: uploadError } = await supabaseBrowser()
      .storage.from(CREATIVE_BUCKET)
      .uploadToSignedUrl(prepared.path, prepared.token, file, { contentType: file.type });
    if (uploadError) return `${file.name}: The upload failed. Try again.`;

    try {
      const attached = await attachCreative({
        post_id: postId,
        path: prepared.path,
        content_type: file.type,
        client_slug: clientSlug,
        month_slug: monthSlug,
      });
      if (!attached.ok) return `${file.name}: ${attached.reason}`;
    } catch {
      return `${file.name}: The file uploaded but could not be added to this post. Try again.`;
    }
    return null;
  }

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    const errors: string[] = [];
    let added = 0;
    for (const file of Array.from(files)) {
      setBusy(file.name);
      const problem = await uploadOne(file);
      if (problem) errors.push(problem);
      else added += 1;
    }
    setBusy(null);
    if (input.current) input.current.value = '';
    if (errors.length > 0) setError(errors.join(' '));
    if (added > 0) router.refresh();
  }

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-[11px] text-charcoal/55">
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => input.current?.click()}
        title="Upload photos, graphics or reels"
        className="inline-flex items-center gap-1 rounded-md border border-cream-dk px-1.5 py-0.5 hover:border-amber-mid hover:text-charcoal disabled:opacity-60"
      >
        <Upload size={11} className="shrink-0 text-amber-deep" />
        {busy ? `Uploading ${busy}` : 'Upload'}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="hidden"
        onChange={e => void onFiles(e.target.files)}
      />
      {uploaded.length > 0 ? (
        // Files fold into a count so the row stays one line; the names are in the title.
        <span
          className="inline-flex items-center gap-1"
          title={uploaded.map(u => u.label ?? 'File').join('\n')}
        >
          {uploaded.every(u => creativeKind(u.label ?? 'File') === 'video') ? (
            <Film size={11} className="shrink-0" />
          ) : (
            <ImageIcon size={11} className="shrink-0" />
          )}
          {uploaded.length} {uploaded.length === 1 ? 'file' : 'files'}
        </span>
      ) : null}
      {error && (
        <p role="alert" className="basis-full text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
