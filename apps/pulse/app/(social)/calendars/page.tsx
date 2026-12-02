import Link from 'next/link';
import { buildOverview, calendarHref, REVIEW_WINDOW_BUSINESS_DAYS, type OverviewRow } from '@/lib/social/overview';
import { listOverviewInput } from '@/lib/social/review-queries';
import type { CalendarState } from '@/lib/social/review';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const STATE_LABEL: Record<CalendarState, string> = {
  draft: 'Draft',
  sent_for_review: 'Waiting on client',
  approved: 'Approved',
  changes_requested: 'Changes requested',
};

function Outstanding({ row }: { row: OverviewRow }) {
  if (row.businessDaysOutstanding === null) return <span className="text-stone-400">None</span>;
  const n = row.businessDaysOutstanding;
  return (
    <span className={cn('font-medium', row.overdue ? 'text-bad' : 'text-charcoal')}>
      {n} business {n === 1 ? 'day' : 'days'}
      {row.overdue && <span className="ml-2 uppercase tracking-[0.08em]">Overdue</span>}
    </span>
  );
}

export default async function CalendarsPage() {
  const today = new Date();
  const rows = buildOverview(await listOverviewInput(today), today);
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

      <div className="mt-8 overflow-x-auto rounded-lg border border-stone-200 bg-cream-lt">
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
                    <Outstanding row={row} />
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
