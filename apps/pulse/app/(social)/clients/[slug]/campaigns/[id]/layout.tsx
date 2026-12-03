import { notFound } from 'next/navigation';
import { getCampaign, getClientBySlug } from '@/lib/social/queries';
import { calendarLabel } from '@/lib/social/review';
import { CampaignTabs } from '@/components/social/campaign-tabs';
import { CalendarHeading } from '@/components/social/calendar-heading';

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
      <CalendarHeading
        clientName={client.name}
        clientSlug={slug}
        label={`Campaign · ${calendarLabel(campaign)}`}
        tabs={<CampaignTabs base={`/clients/${slug}/campaigns/${id}`} />}
      />
      {children}
    </div>
  );
}
