import Link from 'next/link';
import {
  buildOverview,
  calendarHref,
  contentClients,
  overviewView,
  REVIEW_WINDOW_BUSINESS_DAYS,
  splitNotStarted,
  type OverviewRow,
} from '@/lib/social/overview';
import { listOverviewInput } from '@/lib/social/review-queries';
import { sendByCopy } from '@/lib/social/send-by';
import { chicagoToday } from '@/lib/social/format-date';
import type { CalendarState } from '@/lib/social/review';
import { cn } from '@/lib/utils';
import { NewCampaignForm } from '@/components/social/new-campaign-form';

export const dynamic = 'force-dynamic';

const STATE_LABEL: Record<CalendarState, string> = {
  draft: 'Draft',
  sent_for_review: 'Waiting on client',
  approved: 'Approved',
  changes_requested: 'Changes requested',
};

function Outstanding({ row, today }: { row: OverviewRow; today: string }) {
  if (row.linkExpired) return <span className="font-medium text-charcoal">Link expired</span>;
  if (row.businessDaysOutstanding === null) {
    const copy = sendByCopy(row.state, row.sendBy, today);
    if (!copy) return <span className="text-stone-400">None</span>;
    return (
      <span
        className={cn(
          copy.status === 'late' && 'font-semibold text-warn',
          copy.status === 'due_soon' && 'font-medium text-charcoal',
          copy.status === 'on_track' && 'text-stone-600',
        )}
      >
        {copy.short}
      </span>
    );
  }
  const n = row.businessDaysOutstanding;
  return (
    <span className={cn('font-medium', row.overdue ? 'text-bad' : 'text-charcoal')}>
      {n} business {n === 1 ? 'day' : 'days'}
      {row.overdue && <span className="ml-2 uppercase tracking-[0.08em]">Overdue</span>}
    </span>
  );
}

export default async function CalendarsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const view = overviewView((await searchParams).view);
  const today = new Date();
  const todayIso = chicagoToday(today);
  const input = await listOverviewInput(today, view);
  const all = buildOverview(input, today, view);
  const { rows, notStarted } = splitNotStarted(all);
  const waiting = rows.filter((r) => r.businessDaysOutstanding !== null);
  const overdue = waiting.filter((r) => r.overdue).length;

  return (
    <main className="mx-auto w-full max-w-[1100px] px-6 py-10">
      <h1 className="font-display text-3xl font-semibold text-green-deep">Calendars</h1>
      <p className="mt-2 text-sm text-stone-600">
        {waiting.length === 0
          ? 'No client owes an answer right now.'
          : `${waiting.length} waiting on a client${overdue > 0 ? `, ${overdue} overdue` : ''}. Clients have ${REVIEW_WINDOW_BUSINESS_DAYS} business days to answer.`}
      </p>

      <section className="mt-6">
        <h2 className="text-[11px] font-medium uppercase tracking-[0.08em] text-stone-500">New campaign calendar</h2>
        <p className="mt-1 text-sm text-stone-600">
          A launch package with a date range and an anchor date. Moving the anchor moves every post.
        </p>
        <div className="mt-3">
          <NewCampaignForm clients={contentClients(input.clients).map(c => ({ id: c.id, slug: c.slug, name: c.name }))} />
        </div>
      </section>

      <div className="mt-8 flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-sm text-stone-600">
          {view === 'all'
            ? 'Every month from this one on, plus any calendar waiting on a client or sent back with changes.'
            : 'This month and next, plus any calendar waiting on a client, and any sent back with changes in the last two months.'}
        </p>
        <Link
          href={view === 'all' ? '/calendars' : '/calendars?view=all'}
          className="text-sm text-green-deep underline underline-offset-2 hover:text-green-mid"
        >
          {view === 'all' ? 'Show this month and next' : 'Show all months'}
        </Link>
      </div>

      {notStarted.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm text-stone-600">
          {notStarted.map((line) => (
            <li key={line.monthSlug}>
              <span className="font-medium text-charcoal">Not started for {line.monthLabel}:</span>{' '}
              {line.clients.map((c, i) => (
                <span key={c.slug}>
                  {i > 0 ? ', ' : ''}
                  <Link href={c.href} className="text-green-deep underline underline-offset-2 hover:text-green-mid">
                    {c.name}
                  </Link>
                  {c.late ? <span className="font-semibold text-warn"> (late)</span> : null}
                </span>
              ))}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 overflow-x-auto rounded-lg border border-stone-200 bg-cream-lt">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-[11px] uppercase tracking-[0.08em] text-stone-500">
            <tr>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Calendar</th>
              <th className="px-4 py-3 font-medium">State</th>
              <th className="px-4 py-3 text-right font-medium">Posts</th>
              <th className="px-4 py-3 text-right font-medium">Posted</th>
              <th className="px-4 py-3 font-medium">Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-stone-500">
                  No calendars in progress for these months.
                </td>
              </tr>
            ) : null}
            {rows.map((row) => {
              const isWaiting = row.businessDaysOutstanding !== null;
              return (
                <tr
                  key={`${row.clientSlug}:${row.monthId || row.monthSlug}`}
                  className={cn('border-b border-stone-100 last:border-0', isWaiting && 'bg-amber-light/20')}
                >
                  <td className="px-4 py-3 font-medium text-charcoal">{row.clientName}</td>
                  <td className="px-4 py-3">
                    <Link href={calendarHref(row)} className="text-green-deep underline underline-offset-2 hover:text-green-mid">
                      {row.calendarLabel}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn(isWaiting && 'font-semibold text-warn')}>{STATE_LABEL[row.state]}</span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{row.posts}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{row.posted}</td>
                  <td className="px-4 py-3">
                    <Outstanding row={row} today={todayIso} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
