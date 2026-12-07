import type { Metadata } from 'next';
import { formatDisplayDate } from '@/lib/social/format-date';
import { BrandMark } from '@/components/brand-mark';
import { UNAVAILABLE_MESSAGE } from '@/lib/social/review-messages';
import {
  archivePage,
  listApprovedCalendarsForContact,
  type ArchivedCalendar,
} from '@/lib/social/review-queries';
import { signSnapshots } from '@/lib/social/creative-urls';
import { loadReviewView } from '@/lib/social/review-view';
import { LinkStatusMessage } from '../../_link-status';
import { SnapshotCalendar } from '../../_snapshot-calendar';

// Unauthenticated and read only. Resolved through the same token as the review
// page, so a malformed, unknown, revoked, expired or superseded link shows its
// message and nothing else. Lists only the approved calendars of the client the
// link's contact belongs to, and renders no ids, emails or secrets.
// Paged, ARCHIVE_PAGE_SIZE calendars at a time, newest first: every calendar
// renders in full and has its creative signed, so the work per page is bounded.

export const metadata: Metadata = {
  title: 'Your approved calendars from Pulse',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ReviewArchivePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { token } = await params;
  const page = archivePage((await searchParams).page);

  const view = await loadReviewView(token, new Date());
  if (view.kind === 'message') return <LinkStatusMessage message={view.message} />;

  let calendars: ArchivedCalendar[];
  let hasOlder: boolean;
  try {
    ({ calendars, hasOlder } = await listApprovedCalendarsForContact(view.link.client_user_id, view.link.id, page));
  } catch (err) {
    console.error('review archive: lookup failed:', err instanceof Error ? err.message : 'unknown error');
    return <LinkStatusMessage message={UNAVAILABLE_MESSAGE} />;
  }
  // This page's creative in one batch signing call.
  const signed = await signSnapshots(
    calendars.map((c) => c.snapshot),
    view.clientSlug,
  );
  calendars = calendars.map((c, i) => ({ ...c, snapshot: signed[i] }));

  return (
    <main className="min-h-screen bg-cream-lt px-4 pb-16 pt-8 text-charcoal md:px-8">
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-8 flex items-center gap-3">
          <BrandMark size={32} tone="cream" />
          <div>
            {view.clientName && (
              <p className="text-xs font-semibold uppercase tracking-eyebrow text-charcoal/60">{view.clientName}</p>
            )}
            <h1 className="font-display text-3xl font-bold leading-tight text-green-deep">Approved calendars</h1>
          </div>
        </header>

        {calendars.length === 0 ? (
          <p className="text-sm text-charcoal/70">
            {page === 1 ? 'You have no approved calendars yet.' : 'There are no older approved calendars.'}
          </p>
        ) : (
          <ol className="space-y-4">
            {calendars.map((c, i) => (
              <li key={i}>
                <details className="rounded-lg bg-cream-lt p-4 shadow-card" open={page === 1 && i === 0}>
                  <summary className="cursor-pointer">
                    <span className="font-display text-xl font-bold text-green-deep">{c.snapshot.label}</span>
                    <span className="ml-3 text-sm text-charcoal/70">
                      Approved on {formatDisplayDate(c.approvedAt)}
                    </span>
                  </summary>
                  <div className="mt-4">
                    <SnapshotCalendar snapshot={c.snapshot} />
                  </div>
                </details>
              </li>
            ))}
          </ol>
        )}

        {(hasOlder || page > 1) && (
          <nav className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-label="Approved calendars pages">
            {page > 1 && (
              <a
                href={page === 2 ? `/review/${token}/archive` : `/review/${token}/archive?page=${page - 1}`}
                className="font-semibold text-green-deep underline underline-offset-4"
              >
                Newer approved calendars
              </a>
            )}
            {hasOlder && (
              <a
                href={`/review/${token}/archive?page=${page + 1}`}
                className="font-semibold text-green-deep underline underline-offset-4"
              >
                Show older approved calendars
              </a>
            )}
          </nav>
        )}

        <p className="mt-10 text-sm">
          <a href={`/review/${token}`} className="font-semibold text-green-deep underline underline-offset-4">
            Back to your calendar
          </a>
        </p>
      </div>
    </main>
  );
}
