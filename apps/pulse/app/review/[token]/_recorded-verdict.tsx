import { formatDisplayDate } from '@/lib/social/format-date';
import type { ReviewVerdict } from '@/lib/social/types';

/** The answer already on record for this link, shown in place of the form. */
export function RecordedVerdict({ verdict }: { verdict: ReviewVerdict }) {
  // Read in Chicago: the server runs in UTC, so a 7pm Central answer is the next UTC day.
  const when = formatDisplayDate(verdict.responded_at);
  const approved = verdict.verdict === 'approved';
  return (
    <section className="mt-10 rounded-lg bg-cream-lt p-5 shadow-card">
      <p className="font-display text-xl font-bold text-green-deep">
        {approved ? 'You approved this calendar.' : 'You asked for changes.'}
      </p>
      <p className="mt-1 text-sm text-charcoal/70">
        {verdict.responder_name} answered on {when}. Thank you.
      </p>
      {verdict.note && (
        <p className="mt-3 whitespace-pre-line border-l-2 border-green-deep pl-3 text-sm text-charcoal">
          {verdict.note}
        </p>
      )}
    </section>
  );
}
