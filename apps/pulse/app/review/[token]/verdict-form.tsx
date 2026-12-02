'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { UNAVAILABLE_MESSAGE } from '@/lib/social/review-messages';
import { submitReviewVerdict } from '@/lib/social/review-verdict-action';
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH, validateVerdictSubmission } from '@/lib/social/verdicts';
import type { Verdict } from '@/lib/social/types';

/**
 * The client's answer on an active review link. `token` is the raw token from
 * the URL, passed so the form can call the action; it is never the hash.
 */
export function VerdictForm({ token, contactName }: { token: string; contactName: string }) {
  const router = useRouter();
  const [name, setName] = useState(contactName);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<{ verdict: Verdict; name: string; note: string | null } | null>(null);
  const [pending, startTransition] = useTransition();

  function answer(verdict: Verdict) {
    setError(null);
    const check = validateVerdictSubmission({ verdict, responderName: name, note });
    if (!check.ok) {
      setError(check.reason);
      return;
    }
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof submitReviewVerdict>>;
      try {
        res = await submitReviewVerdict({ token, verdict, responderName: name, note });
      } catch {
        setError(UNAVAILABLE_MESSAGE);
        return;
      }
      if (!res.ok) {
        // Keep the form and the reason on screen; reloading shows the link's new state.
        setError(res.reason);
        return;
      }
      setRecorded({ verdict, name: check.value.responderName, note: check.value.note });
      router.refresh();
    });
  }

  if (recorded) {
    return (
      <section className="mt-10 rounded-lg bg-cream-lt p-5 shadow-card" aria-live="polite">
        <p className="font-display text-xl font-bold text-green-deep">
          {recorded.verdict === 'approved' ? 'You approved this calendar.' : 'You asked for changes.'}
        </p>
        <p className="mt-1 text-sm text-charcoal/70">We recorded this answer from {recorded.name}. Thank you.</p>
        {recorded.note && (
          <p className="mt-3 whitespace-pre-line border-l-2 border-green-deep pl-3 text-sm text-charcoal">
            {recorded.note}
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="mt-10 rounded-lg bg-cream-lt p-5 shadow-card">
      <h2 className="font-display text-xl font-bold text-green-deep">Your answer</h2>
      <p className="mt-1 text-sm text-charcoal/70">
        Approve the calendar as shown or tell us what to change. Your answer is saved as final.
      </p>

      <label className="mt-4 block text-xs font-semibold uppercase tracking-label text-charcoal/70" htmlFor="verdict-name">
        Your name
      </label>
      <input
        id="verdict-name"
        type="text"
        value={name}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="name"
        onChange={(e) => setName(e.target.value)}
        className="mt-1 w-full max-w-sm rounded-md border border-charcoal/20 bg-white px-3 py-2 text-sm text-charcoal focus:border-green-deep focus:outline-none"
      />

      <label className="mt-4 block text-xs font-semibold uppercase tracking-label text-charcoal/70" htmlFor="verdict-note">
        Notes for Pulse
      </label>
      <p className="text-xs text-charcoal/60">Optional when you approve. Needed when you request changes.</p>
      <textarea
        id="verdict-note"
        value={note}
        rows={4}
        maxLength={MAX_NOTE_LENGTH}
        onChange={(e) => setNote(e.target.value)}
        className="mt-1 w-full rounded-md border border-charcoal/20 bg-white px-3 py-2 text-sm text-charcoal focus:border-green-deep focus:outline-none"
      />

      {error && (
        <p className="mt-3 text-sm font-semibold text-bad" role="alert">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => answer('approved')}
          className="rounded-md bg-green-deep px-4 py-2 text-sm font-semibold text-cream disabled:opacity-60"
        >
          Approve
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => answer('changes_requested')}
          className="rounded-md border border-green-deep px-4 py-2 text-sm font-semibold text-green-deep disabled:opacity-60"
        >
          Request changes
        </button>
      </div>
    </section>
  );
}
