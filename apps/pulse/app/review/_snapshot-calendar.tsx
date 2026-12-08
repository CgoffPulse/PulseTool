import { format, getDay, getDaysInMonth, parseISO } from 'date-fns';
import type { CalendarSnapshot, SnapshotPost } from '@/lib/social/types';
import { Creative } from './_creative';

// Read-only rendering of a frozen calendar snapshot, shared by the review page
// and the archive. Renders exactly the snapshot and nothing current. Keys are
// positions, never post ids or asset refs, because React keys are sent to the
// browser. Storage refs arrive here already signed (`signSnapshots`).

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
          {post.asset_refs.map((ref, i) => (
            <Creative key={i} url={ref} contentType={post.content_type} />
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
                {dayPosts.map((p, n) => (
                  <GridPost key={n} post={p} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** A snapshot as a list of days on small screens and a month grid on larger ones. */
export function SnapshotCalendar({ snapshot }: { snapshot: CalendarSnapshot }) {
  if (snapshot.posts.length === 0) {
    return <p className="text-sm text-charcoal/70">This calendar has no posts.</p>;
  }
  const months = byMonth(snapshot.posts);
  return (
    <>
      <ol className="space-y-6 md:hidden">
        {byDate(snapshot.posts).map(([date, posts]) => (
          <li key={date}>
            <h2 className="mb-2 font-display text-lg font-bold text-green-deep">
              {format(parseISO(date), 'EEEE, MMMM d')}
            </h2>
            <div className="space-y-3">
              {posts.map((p, i) => (
                <PostCard key={i} post={p} />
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
  );
}
