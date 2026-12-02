import { notFound } from 'next/navigation';
import { buildCampaignContext, getCampaign, getClientBySlug } from '@/lib/social/queries';
import { getLatestReviewLinkForRender } from '@/lib/social/review-queries';
import { calendarLabel } from '@/lib/social/review';
import { CalendarView } from '@/components/social/calendar-view';
import { CampaignAnchor } from '@/components/social/campaign-anchor';

export const dynamic = 'force-dynamic';

export default async function CampaignCalendarPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const client = await getClientBySlug(slug);
  if (!client) notFound();
  const campaign = await getCampaign(client.id, id);
  if (!campaign || !campaign.anchor_date || !campaign.range_start || !campaign.range_end) notFound();
  const ctx = await buildCampaignContext(client, campaign);

  // The review snapshot keeps the dates the client saw. Say so when they differ.
  // Deduped with the same lookup in CalendarView.
  const latest = await getLatestReviewLinkForRender(campaign.id);
  const seen = latest?.link.snapshot.label ?? null;
  const reviewedAs = seen && seen !== calendarLabel(campaign) ? seen : null;

  return (
    <div className="space-y-6">
      <CampaignAnchor
        monthId={campaign.id}
        clientSlug={slug}
        anchorDate={campaign.anchor_date}
        rangeStart={campaign.range_start}
        rangeEnd={campaign.range_end}
        postCount={ctx.posts.length}
        reviewedAs={reviewedAs}
      />
      <CalendarView ctx={ctx} clientSlug={slug} monthSlug={campaign.month.slice(0, 7)} mode="campaign" />
    </div>
  );
}
