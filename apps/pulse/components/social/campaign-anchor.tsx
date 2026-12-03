'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setCampaignAnchor } from '@/lib/social/actions';
import { anchorMovePreview, shiftDate } from '@/lib/social/campaign';
import { campaignRangeText } from '@/lib/social/review';
import { formatDisplayDate } from '@/lib/social/format-date';

/**
 * The campaign anchor date. Changing it moves every post and the whole range by
 * the same number of days, so it shows what will move and asks before it does,
 * then offers to undo.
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
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** The last move that worked, so it can be undone through the same action. */
  const [moved, setMoved] = useState<{ from: string; to: string; text: string } | null>(null);
  const [undone, setUndone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  /** Where the server last put the anchor, until refreshed props catch up. */
  const [landedAnchor, setLandedAnchor] = useState<string | null>(null);
  useEffect(() => setLandedAnchor(null), [anchorDate]);
  const currentAnchor = landedAnchor ?? anchorDate;
  const changed = value !== currentAnchor && value !== '';
  const preview = changed
    ? anchorMovePreview({ anchor: currentAnchor, newAnchor: value, rangeStart, rangeEnd, postCount })
    : null;

  const cancelRef = useRef<HTMLButtonElement>(null);
  // The question is inline, not modal: put focus on its safe answer.
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  const move = (to: string, after: (from: string, days: number) => void) => {
    const from = currentAnchor;
    setMessage(null);
    setUndone(null);
    startTransition(async () => {
      const out = await setCampaignAnchor({
        month_id: monthId,
        client_slug: clientSlug,
        new_anchor: to,
        expected_anchor: from,
      });
      if (!out.ok) {
        setMessage(out.reason);
        return;
      }
      setLandedAnchor(shiftDate(from, out.moved_days));
      after(from, out.moved_days);
      router.refresh();
    });
  };

  const confirm = () => {
    if (!preview) return;
    setConfirming(false);
    move(value, (from, days) => {
      // Built from what the server moved, not from what was previewed.
      const landed = shiftDate(from, days);
      const done = anchorMovePreview({ anchor: from, newAnchor: landed, rangeStart, rangeEnd, postCount });
      setMoved({ from, to: landed, text: done.text.replace(/^Moves /, 'Moved ') });
    });
  };

  const undo = () => {
    if (!moved) return;
    const back = moved.from;
    move(back, () => {
      setValue(back);
      setMoved(null);
      setUndone(`Anchor moved back to ${formatDisplayDate(back)}.`);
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
            onChange={e => {
              setValue(e.target.value);
              setConfirming(false);
            }}
            className="mt-1 rounded-md border border-cream-dk bg-white px-3 py-2 text-sm text-charcoal"
          />
        </label>
        <button
          type="button"
          onClick={() => {
            setMoved(null);
            setConfirming(true);
          }}
          disabled={!changed || pending || confirming}
          className="rounded-md bg-green-deep px-4 py-2 text-xs uppercase tracking-label text-cream transition-colors duration-fast hover:bg-charcoal disabled:opacity-40"
        >
          {pending ? 'Moving' : 'Move anchor'}
        </button>
        <p className="text-xs text-charcoal/60">Runs {campaignRangeText(rangeStart, rangeEnd)}.</p>
      </div>
      <p className="mt-3 text-xs text-charcoal/70">
        Moving the anchor moves every post date and the whole range by the same number of days
        {postCount > 0 ? ` (${postCount} ${postCount === 1 ? 'post' : 'posts'})` : ''}.
      </p>
      {confirming && preview ? (
        <div
          role="group"
          aria-label="Confirm the anchor move"
          className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-amber-mid/40 bg-amber-light/30 px-3 py-2 text-sm text-amber-deep"
        >
          <span>{preview.text}.</span>
          <button
            ref={cancelRef}
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-md border border-cream-dk bg-white px-3 py-1.5 text-xs uppercase tracking-label text-charcoal hover:border-amber-mid"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className="rounded-md bg-green-deep px-3 py-1.5 text-xs uppercase tracking-label text-cream hover:bg-charcoal disabled:opacity-40"
          >
            Confirm
          </button>
        </div>
      ) : null}
      {moved ? (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold text-green-deep">
          <span>
            Anchor moved to {formatDisplayDate(moved.to)}. {moved.text}.
          </span>
          <button
            type="button"
            onClick={undo}
            disabled={pending}
            className="rounded-md border border-cream-dk bg-white px-3 py-1.5 text-xs uppercase tracking-label text-charcoal hover:border-amber-mid disabled:opacity-40"
          >
            Undo
          </button>
        </div>
      ) : null}
      {undone ? (
        <p role="status" className="mt-3 text-sm font-semibold text-green-deep">
          {undone}
        </p>
      ) : null}
      {reviewedAs ? (
        <p className="mt-2 text-xs font-semibold text-amber-deep">
          The client reviewed this calendar as {reviewedAs}. Their review keeps those dates.
        </p>
      ) : null}
      {message ? <p className="mt-2 text-xs font-semibold text-bad">{message}</p> : null}
    </section>
  );
}
