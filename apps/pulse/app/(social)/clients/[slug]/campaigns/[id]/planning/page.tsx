import { notFound } from 'next/navigation';
import { buildCampaignContext, getCampaign, getClientBySlug } from '@/lib/social/queries';
import { PlanningView } from '@/components/social/planning-view';

export const dynamic = 'force-dynamic';

export default async function CampaignPlanningPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const client = await getClientBySlug(slug);
  if (!client) notFound();
  const campaign = await getCampaign(client.id, id);
  if (!campaign) notFound();
  const ctx = await buildCampaignContext(client, campaign);
  return <PlanningView ctx={ctx} clientSlug={slug} monthSlug={campaign.month.slice(0, 7)} mode="campaign" />;
}
