import { notFound } from 'next/navigation';
import { buildMonthContext, getClientBySlug } from '@/lib/social/queries';
import { monthSlugToIso } from '@/lib/social/utils';
import { PlanningView } from '@/components/social/planning-view';

export const dynamic = 'force-dynamic';

export default async function PlanningPage({
  params,
}: {
  params: Promise<{ slug: string; month: string }>;
}) {
  const { slug, month } = await params;
  const client = await getClientBySlug(slug);
  if (!client) notFound();
  const ctx = await buildMonthContext(client, monthSlugToIso(month));
  return <PlanningView ctx={ctx} clientSlug={slug} monthSlug={month} mode="month" />;
}
