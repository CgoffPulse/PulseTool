'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setCampaignAnchor } from '@/lib/social/actions';

/**
 * The campaign anchor date. Changing it moves every post and the whole range by
 * the same number of days, so it says so before it does.
 */
export function CampaignAnchor({
  monthId,
  clientSlug,
  anchorDate,
  rangeStart,
  rangeEnd,
  postCount,
  reviewedAs,
}: {
  monthId: string;
  clientSlug: string;
  anchorDate: string;
  rangeStart: string;
  rangeEnd: string;
  postCount: number;
  /** Label the client's review was built from, when it differs from today's dates. */
  reviewedAs: string | null;
}) {
  const router = useRouter();
  const [value, setValue] = useState(anchorDate);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const changed = value !== anchorDate && value !== '';

  const apply = () => {
    setMessage(null);
    startTransition(async () => {
      const out = await setCampaignAnchor({ month_id: monthId, client_slug: clientSlug, new_anchor: value });
      if (!out.ok) {
        setMessage(out.reason);
        return;
      }
      router.refresh();
    });
  };

  return (
    <section className="rounded-xl border border-cream-dk/60 bg-cream-lt/60 p-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="block text-[10px] font-semibold uppercase tracking-eyebrow text-charcoal/55">
            Anchor date
          </span>
          <input
            type="date"
            value={value}
            onChange={e => setValue(e.target.value)}
            className="mt-1 rounded-md border border-cream-dk bg-white px-3 py-2 text-sm text-charcoal"
          />
        </label>
        <button
          type="button"
          onClick={apply}
          disabled={!changed || pending}
          className="rounded-md bg-green-deep px-4 py-2 text-xs uppercase tracking-label text-cream transition-colors duration-fast hover:bg-charcoal disabled:opacity-40"
        >
          {pending ? 'Moving' : 'Move anchor'}
        </button>
        <p className="text-xs text-charcoal/60">
          Runs {rangeStart} to {rangeEnd}.
        </p>
      </div>
      <p className="mt-3 text-xs text-charcoal/70">
        Moving the anchor moves every post date and the whole range by the same number of days
        {postCount > 0 ? ` (${postCount} ${postCount === 1 ? 'post' : 'posts'})` : ''}.
      </p>
      {reviewedAs ? (
        <p className="mt-2 text-xs font-semibold text-amber-deep">
          The client reviewed this calendar as {reviewedAs}. Their review keeps those dates.
        </p>
      ) : null}
      {message ? <p className="mt-2 text-xs font-semibold text-bad">{message}</p> : null}
    </section>
  );
}
