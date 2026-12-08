import Link from 'next/link';

/**
 * The top of every monthly and campaign page: which client this is, which
 * calendar, and the page tabs. Rendered once by the month and campaign layouts.
 */
export function CalendarHeading({
  clientName,
  clientSlug,
  label,
  tabs,
}: {
  clientName: string;
  clientSlug: string;
  /** "Issue · December 2026" or "Campaign · Grand Opening, Jan 12 to Feb 8, 2027". */
  label: string;
  tabs: React.ReactNode;
}) {
  return (
    <div className="border-b border-cream-dk/60">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="font-display text-3xl font-bold text-green-deep">
          <Link href={`/clients/${clientSlug}`} className="hover:text-green-mid">
            {clientName}
          </Link>
        </h1>
        <div className="text-xs uppercase tracking-eyebrow text-charcoal/55">{label}</div>
      </div>
      <div className="mt-4">{tabs}</div>
    </div>
  );
}
