import type { Metadata } from 'next';
import { format, getDay, getDaysInMonth, parseISO } from 'date-fns';
import { BrandMark } from '@/components/brand-mark';
import { linkStatus } from '@/lib/social/link-status';
import { resolveReviewToken } from '@/lib/social/review-queries';
import type { ReviewVerdict, SnapshotPost } from '@/lib/social/types';
import { Creative } from '../_creative';
import { LinkStatusMessage, NOT_ACTIVE_MESSAGE, REVISED_MESSAGE } from '../_link-status';

// The only unauthenticated page. It imports no module holding internal server
// actions and no internal chrome, and passes no token or token hash to React.

export const metadata: Metadata = {
  title: 'Your calendar from Pulse',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function timeText(t: string | null): string | null {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return format(new Date(2000, 0, 1, h, m), 'h:mm a');
}

function byDate(posts: SnapshotPost[]): Array<[string, SnapshotPost[]]> {
  const map = new Map<string, SnapshotPost[]>();
  for (const p of posts) {
    const list = map.get(p.post_date);
    if (list) list.push(p);
    else map.set(p.post_date, [p]);
  }
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function byMonth(posts: SnapshotPost[]): Array<[string, SnapshotPost[]]> {
  const map = new Map<string, SnapshotPost[]>();
  for (const p of posts) {
    const key = p.post_date.slice(0, 7);
    const list = map.get(key);
    if (list) list.push(p);
    else map.set(key, [p]);
  }
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function Platforms({ platforms }: { platforms: string[] }) {
  if (platforms.length === 0) return null;
  return (
    <p className="text-2xs font-semibold uppercase tracking-label text-green-deep">
      {platforms.join(' · ')}
    </p>
  );
}

function PostCard({ post }: { post: SnapshotPost }) {
  const time = timeText(post.post_time);
  return (
    <article className="rounded-lg bg-cream-lt p-4 shadow-card">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <Platforms platforms={post.platforms} />
        {time && <p className="text-xs text-charcoal/60">{time}</p>}
      </div>
      {post.asset_refs.length > 0 && (
        <div className={post.asset_refs.length > 1 ? 'mb-3 grid grid-cols-2 gap-2' : 'mb-3'}>
          {post.asset_refs.map((ref) => (
            <Creative key={ref} url={ref} contentType={post.content_type} />
          ))}
        </div>
      )}
      {post.caption && <p className="whitespace-pre-line text-sm text-charcoal">{post.caption}</p>}
    </article>
  );
}

function GridPost({ post }: { post: SnapshotPost }) {
  const time = timeText(post.post_time);
  const [first, ...rest] = post.asset_refs;
  return (
    <article className="rounded-md bg-cream-lt p-2 shadow-card">
      <Platforms platforms={post.platforms} />
      {time && <p className="text-2xs text-charcoal/60">{time}</p>}
      {first && (
        <div className="mt-1.5">
          <Creative url={first} contentType={post.content_type} />
          {rest.length > 0 && (
            <p className="mt-1 text-2xs text-charcoal/60">+{rest.length} more</p>
          )}
        </div>
      )}
      {post.caption && (
        <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-2xs text-charcoal">{post.caption}</p>
      )}
    </article>
  );
}

function MonthGrid({
  monthKey,
  posts,
  showHeading,
}: {
  monthKey: string;
  posts: SnapshotPost[];
  showHeading: boolean;
}) {
  const first = parseISO(`${monthKey}-01`);
  const lead = getDay(first);
  const days = getDaysInMonth(first);
  const postsByDay = new Map(byDate(posts));
  const cells: Array<number | null> = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <section className="mb-10">
      {showHeading && (
        <h2 className="mb-3 font-display text-xl font-bold text-green-deep">{format(first, 'MMMM yyyy')}</h2>
      )}
      <div className="grid grid-cols-7 gap-2">
        {WEEKDAYS.map((d) => (
          <p key={d} className="text-center text-2xs font-semibold uppercase tracking-label text-charcoal/60">
            {d}
          </p>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`blank-${i}`} />;
          const key = `${monthKey}-${String(day).padStart(2, '0')}`;
          const dayPosts = postsByDay.get(key) ?? [];
          return (
            <div
              key={key}
              className={`min-h-24 rounded-md border p-1.5 ${dayPosts.length > 0 ? 'border-green-deep/30' : 'border-charcoal/10'}`}
            >
              <p className="mb-1 text-xs font-semibold text-charcoal/70">{day}</p>
              <div className="space-y-2">
                {dayPosts.map((p) => (
                  <GridPost key={p.post_id} post={p} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RecordedVerdict({ verdict }: { verdict: ReviewVerdict }) {
  const when = format(new Date(verdict.responded_at), 'MMMM d, yyyy');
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

export default async function ReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  let resolved: Awaited<ReturnType<typeof resolveReviewToken>>;
  try {
    resolved = await resolveReviewToken(token);
  } catch (err) {
    console.error('review page: could not resolve link', err instanceof Error ? err.message : err);
    resolved = null;
  }
  if (!resolved) return <LinkStatusMessage message={NOT_ACTIVE_MESSAGE} />;

  const { link, verdict, hasNewerLink, clientName } = resolved;
  const status = linkStatus(link, verdict, hasNewerLink, new Date());
  if (status === 'superseded') return <LinkStatusMessage message={REVISED_MESSAGE} />;
  if (status === 'revoked' || status === 'expired') {
    return <LinkStatusMessage message={NOT_ACTIVE_MESSAGE} />;
  }

  const { snapshot } = link;
  const months = byMonth(snapshot.posts);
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

        {snapshot.posts.length === 0 ? (
          <p className="text-sm text-charcoal/70">This calendar has no posts.</p>
        ) : (
          <>
            <ol className="space-y-6 md:hidden">
              {byDate(snapshot.posts).map(([date, posts]) => (
                <li key={date}>
                  <h2 className="mb-2 font-display text-lg font-bold text-green-deep">
                    {format(parseISO(date), 'EEEE, MMMM d')}
                  </h2>
                  <div className="space-y-3">
                    {posts.map((p) => (
                      <PostCard key={p.post_id} post={p} />
                    ))}
                  </div>
                </li>
              ))}
            </ol>
            <div className="hidden md:block">
              {months.map(([monthKey, posts]) => (
                <MonthGrid key={monthKey} monthKey={monthKey} posts={posts} showHeading={months.length > 1} />
              ))}
            </div>
          </>
        )}

        {status === 'answered' && verdict && <RecordedVerdict verdict={verdict} />}
      </div>
    </main>
  );
}
