import { notFound } from 'next/navigation';
import { getClientBySlug } from '@/lib/social/queries';
import { format, isValid, parseISO } from 'date-fns';
import { MonthTabs } from '@/components/social/month-tabs';
import { CalendarHeading } from '@/components/social/calendar-heading';

export default async function MonthLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string; month: string }>;
  children: React.ReactNode;
}) {
  const { slug, month } = await params;
  const client = await getClientBySlug(slug);
  if (!client) notFound();
  const base = `/clients/${slug}/months/${month}`;
  const first = parseISO(`${month}-01`);
  const monthName = isValid(first) ? format(first, 'MMMM yyyy') : month;

  return (
    <div className="space-y-8">
      <CalendarHeading
        clientName={client.name}
        clientSlug={slug}
        label={`Issue · ${monthName}`}
        tabs={<MonthTabs base={base} />}
      />
      {children}
    </div>
  );
}
