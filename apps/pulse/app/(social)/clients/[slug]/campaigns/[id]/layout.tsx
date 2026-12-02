import { notFound } from 'next/navigation';
import { getCampaign, getClientBySlug } from '@/lib/social/queries';
import { calendarLabel } from '@/lib/social/review';
import { CampaignTabs } from '@/components/social/campaign-tabs';

export default async function CampaignLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string; id: string }>;
  children: React.ReactNode;
}) {
  const { slug, id } = await params;
  const client = await getClientBySlug(slug);
  if (!client) notFound();
  const campaign = await getCampaign(client.id, id);
  if (!campaign) notFound();

  return (
    <div className="space-y-8">
      <div className="flex items-end justify-between border-b border-cream-dk/60">
        <CampaignTabs base={`/clients/${slug}/campaigns/${id}`} />
        <div className="pb-3 text-xs uppercase tracking-eyebrow text-charcoal/45">
          Campaign · {calendarLabel(campaign)}
        </div>
      </div>
      {children}
    </div>
  );
}
