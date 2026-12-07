import {
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  max,
  min,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
  eachDayOfInterval,
} from 'date-fns';
import { Camera } from 'lucide-react';
import { CONTENT_TYPE_LABEL, type ContentType, type MonthContext } from '@/lib/social/types';
import { cn } from '@/lib/social/utils';
import { visibleShoots } from '@/lib/social/shoot-support';
import { DAY_POST_LIMIT, overflowLabel } from '@/lib/social/day-overflow';
import { currentUser } from '@/lib/session';
import { calendarState, canSendForReview, isAddedAfterReview } from '@/lib/social/review';
import {
  getClientContact,
  getLatestAnsweredReviewLink,
  getLatestReviewLinkForRender,
  listClientContacts,
} from '@/lib/social/review-queries';
import { contactDisplayName, reviewSentLine } from '@/lib/social/send-copy';
import { SendForReview } from '@/components/social/send-for-review';
import { chicagoToday } from '@/lib/social/format-date';
import { sendByCopy, sendByDate } from '@/lib/social/send-by';

const TYPE_DOT: Record<ContentType, string> = {
  reel: 'bg-rust-300',
  photo: 'bg-green-light',
  carousel: 'bg-amber-mid',
  story: 'bg-green-mid',
  video: 'bg-rust-200',
  graphic: 'bg-amber-deep',
};

const TYPE_BG: Record<ContentType, string> = {
  reel: 'bg-rust-100/15 text-rust-300 border-rust-100/40',
  photo: 'bg-green-light/15 text-green-deep border-green-light/40',
  carousel: 'bg-amber-mid/15 text-amber-deep border-amber-mid/40',
  story: 'bg-green-mid/15 text-green-deep border-green-mid/40',
  video: 'bg-rust-200/15 text-rust-300 border-rust-200/40',
  graphic: 'bg-amber-deep/10 text-amber-deep border-amber-deep/30',
};

/**
 * The calendar grid and the send panel, shared by the monthly page and the
 * campaign page. A month shows its own weeks; a campaign shows its date range,
 * widened to take in any post that sits outside it.
 */
export async function CalendarView({
  ctx,
  clientSlug,
  monthSlug,
  mode,
}: {
  ctx: MonthContext;
  clientSlug: string;
  /** yyyy-mm. For a campaign this is the month its range starts in. */
  monthSlug: string;
  mode: 'month' | 'campaign';
}) {
  const client = ctx.client;
  const slug = clientSlug;
  const month = monthSlug;

  const [contacts, latest, answered, user] = await Promise.all([
    listClientContacts(client.id),
    getLatestReviewLinkForRender(ctx.month.id),
    getLatestAnsweredReviewLink(ctx.month.id),
    currentUser(),
  ]);
  // Posts missing from the snapshot the client last answered were never seen by them.
  const reviewedLink = answered?.link ?? null;
  const reviewState = calendarState(latest?.link ?? null, latest?.verdict ?? null);
  const check = canSendForReview(ctx.posts, reviewState);
  const sameMaker = Boolean(user && ctx.month.built_by && user.email === ctx.month.built_by);
  // Who the newest live link went to, and the answer once there is one.
  const sentTo = latest
    ? contactDisplayName(
        contacts.find(c => c.id === latest.link.client_user_id) ??
          (await getClientContact(latest.link.client_user_id)),
      )
    : null;
  const sentLine =
    latest && sentTo ? reviewSentLine(sentTo, latest.link.created_at, latest.verdict ?? null) : null;

  let rangeStart: Date;
  let rangeEnd: Date;
  if (mode === 'campaign' && ctx.month.range_start && ctx.month.range_end) {
    rangeStart = parseISO(ctx.month.range_start);
    rangeEnd = parseISO(ctx.month.range_end);
    for (const p of ctx.posts) {
      rangeStart = min([rangeStart, parseISO(p.post_date)]);
      rangeEnd = max([rangeEnd, parseISO(p.post_date)]);
    }
  } else {
    rangeStart = startOfMonth(parseISO(ctx.month.month));
    rangeEnd = endOfMonth(rangeStart);
  }
  const campaignStart = mode === 'campaign' && ctx.month.range_start ? parseISO(ctx.month.range_start) : null;
  const campaignEnd = mode === 'campaign' && ctx.month.range_end ? parseISO(ctx.month.range_end) : null;
  const monthStart = rangeStart;
  const gridStart = startOfWeek(rangeStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(rangeEnd, { weekStartsOn: 0 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });
  const inRange = (d: Date): boolean =>
    campaignStart && campaignEnd
      ? d >= campaignStart && d <= campaignEnd
      : isSameMonth(d, monthStart);

  const postsByDay = new Map<string, typeof ctx.posts>();
  for (const p of ctx.posts) {
    const arr = postsByDay.get(p.post_date) ?? [];
    arr.push(p);
    postsByDay.set(p.post_date, arr);
  }
  const shootsByDay = new Map<string, typeof ctx.shoots>();
  for (const s of visibleShoots(mode, ctx.shoots)) {
    if (!s.scheduled_date) continue;
    const arr = shootsByDay.get(s.scheduled_date) ?? [];
    arr.push(s);
    shootsByDay.set(s.scheduled_date, arr);
  }

  const sendBy = sendByCopy(reviewState, sendByDate(ctx.month), chicagoToday(new Date()));

  return (
    <>
    <SendForReview
      monthId={ctx.month.id}
      clientId={client.id}
      clientSlug={slug}
      monthSlug={month}
      state={reviewState}
      refusal={check.ok ? null : check.reason}
      contacts={contacts}
      activeLinkId={reviewState === 'sent_for_review' && latest ? latest.link.id : null}
      activeLinkExpires={reviewState === 'sent_for_review' && latest ? latest.link.expires_at : null}
      activeLinkExpired={
        reviewState === 'sent_for_review' && latest
          ? Date.parse(latest.link.expires_at) <= Date.now()
          : false
      }
      activeLinkContactId={reviewState === 'sent_for_review' && latest ? latest.link.client_user_id : null}
      activeLinkContactName={sentTo}
      sentLine={sentLine}
      sameMaker={sameMaker}
      linearWarning={ctx.month.linear_warning}
      sendByLine={sendBy?.panel ?? null}
      sendLate={sendBy?.status === 'late'}
    />
    <div className="overflow-hidden rounded-2xl border border-cream-dk/60 bg-white shadow-card">
      <div className="grid grid-cols-7 border-b border-cream-dk/60 bg-cream-lt/60">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
          <div
            key={d}
            className="border-r border-cream-dk/60 px-4 py-3 text-[10px] uppercase tracking-eyebrow text-charcoal/55 last:border-r-0"
          >
            {d}
          </div>
        ))}
      </div>

      <div className={`grid grid-cols-7 ${mode === 'month' ? 'grid-rows-[repeat(6,minmax(140px,auto))]' : 'auto-rows-[minmax(140px,auto)]'}`}>
        {days.map((d, i) => {
          const isoDay = format(d, 'yyyy-MM-dd');
          const inMonth = inRange(d);
          const today = isToday(d);
          const posts = postsByDay.get(isoDay) ?? [];
          const shoots = shootsByDay.get(isoDay) ?? [];
          const overflow = overflowLabel(posts, p => isAddedAfterReview(p, reviewedLink));
          return (
            <div
              key={isoDay}
              className={cn(
                'border-b border-r border-cream-dk/60 p-2.5 last:border-r-0',
                (i + 1) % 7 === 0 && 'border-r-0',
                !inMonth && 'bg-cream-lt/40'
              )}
            >
              <div className="mb-2 flex items-start justify-between">
                <span
                  className={cn(
                    'font-display font-bold tabular-nums leading-none',
                    today && inMonth
                      ? 'grid h-7 w-7 place-items-center rounded-full bg-green-deep text-cream'
                      : !inMonth
                      ? 'text-charcoal/35'
                      : 'text-green-deep'
                  )}
                >
                  {format(d, 'd')}
                </span>
                {shoots.length > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-mid/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-label text-amber-deep ring-1 ring-amber-mid/40">
                    <Camera size={10} />
                    {shoots.map(s => `S${s.bundle_number}`).join(' ')}
                  </span>
                ) : null}
              </div>
              {posts.length === 0 ? null : (
                <ul className="space-y-1">
                  {posts.slice(0, DAY_POST_LIMIT).map(p => {
                    const added = isAddedAfterReview(p, reviewedLink);
                    return (
                    <li
                      key={p.id}
                      title={added ? `Added after review. ${p.description ?? ''}`.trim() : p.description ?? ''}
                      className={cn(
                        'flex items-center gap-1.5 truncate rounded border px-1.5 py-1 text-[11px]',
                        added && 'flex-wrap',
                        TYPE_BG[p.content_type]
                      )}
                    >
                      <span
                        className={cn(
                          'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
                          TYPE_DOT[p.content_type]
                        )}
                      />
                      <span className="truncate">
                        <span className="font-semibold">
                          {CONTENT_TYPE_LABEL[p.content_type].slice(0, -1)}
                        </span>
                        {p.description ? ` · ${p.description.slice(0, 36)}` : ''}
                      </span>
                      {added ? (
                        <span className="basis-full">
                          <span className="inline-block max-w-full truncate align-bottom rounded-full bg-amber-mid/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-label text-amber-deep ring-1 ring-amber-mid/40">
                            Added after review
                          </span>
                        </span>
                      ) : null}
                    </li>
                    );
                  })}
                  {overflow ? (
                    <li className="text-[10px] italic text-charcoal/55">{overflow}</li>
                  ) : null}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <Legend />
    </div>
    </>
  );
}

function Legend() {
  const types: ContentType[] = ['reel', 'photo', 'carousel', 'story', 'video', 'graphic'];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-cream-dk/60 bg-cream-lt/40 px-5 py-3 text-[10px] uppercase tracking-eyebrow text-charcoal/55">
      <span className="font-semibold">Legend</span>
      {types.map(t => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <span className={cn('inline-block h-2 w-2 rounded-full', TYPE_DOT[t])} />
          {CONTENT_TYPE_LABEL[t]}
        </span>
      ))}
    </div>
  );
}
