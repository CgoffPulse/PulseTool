import type { Metadata } from 'next';
import { BrandMark } from '@/components/brand-mark';
import { signSnapshots } from '@/lib/social/creative-urls';
import { loadReviewView } from '@/lib/social/review-view';
import { LinkStatusMessage } from '../_link-status';
import { SnapshotCalendar } from '../_snapshot-calendar';
import { RecordedVerdict } from './_recorded-verdict';
import { VerdictForm } from './verdict-form';

// Unauthenticated. It imports no internal server actions and no internal chrome.
// Creative in the private bucket is signed server side for this render only.
// The raw token goes only to the verdict form (it is already in the URL) and
// the archive link; the token hash never leaves the server.

export const metadata: Metadata = {
  title: 'Your calendar from Pulse',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const view = await loadReviewView(token, new Date());
  if (view.kind === 'message') return <LinkStatusMessage message={view.message} />;

  const { status, link, verdict, clientName, clientSlug, contactName } = view;
  // One batch signing call per render. Signed URLs last SIGNED_URL_SECONDS.
  const [snapshot] = await signSnapshots([link.snapshot], clientSlug);
  return (
    <main className="min-h-screen bg-cream-lt px-4 pb-16 pt-8 text-charcoal md:px-8">
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-8 flex items-center gap-3">
          <BrandMark size={32} tone="cream" />
          <div>
            {clientName && (
              <p className="text-xs font-semibold uppercase tracking-eyebrow text-charcoal/60">{clientName}</p>
            )}
            <h1 className="font-display text-3xl font-bold leading-tight text-green-deep">{snapshot.label}</h1>
          </div>
        </header>

        <SnapshotCalendar snapshot={snapshot} />

        {status === 'active' && <VerdictForm token={token} contactName={contactName ?? ''} />}
        {status === 'answered' && verdict && <RecordedVerdict verdict={verdict} />}

        <p className="mt-10 text-sm">
          <a href={`/review/${token}/archive`} className="font-semibold text-green-deep underline underline-offset-4">
            See your approved calendars
          </a>
        </p>
      </div>
    </main>
  );
}
