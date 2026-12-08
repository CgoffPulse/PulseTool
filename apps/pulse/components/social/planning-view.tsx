import {
  listHolidays,
  listPeople,
  listPostPlatforms,
  listShootTemplates,
  listUploadedCreative,
} from '@/lib/social/queries';
import { PlanningGrid } from '@/components/social/planning-grid';
import { CoveragePanel } from '@/components/social/coverage-panel';
import { AiMonthDrafter } from '@/components/social/ai-month-drafter';
import { NotificationBanner } from '@/components/social/notification-banner';
import { CONTENT_TYPE_LABEL, type MonthContext } from '@/lib/social/types';
import { newPostAnchorDate, shootSupport, visibleShoots } from '@/lib/social/shoot-support';

/**
 * The planning grid, coverage rail and notifications, shared by the monthly page
 * and the campaign page. The month drafter asks Voice for one calendar month of
 * posts, so a campaign does not offer it.
 */
export async function PlanningView({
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
  const { allowShoots, note: shootNote } = shootSupport(mode);
  const client = ctx.client;
  const slug = clientSlug;
  const month = monthSlug;
  const [templates, holidays, people, postPlatforms, creative] = await Promise.all([
    listShootTemplates(),
    listHolidays(),
    listPeople(),
    listPostPlatforms(ctx.month.id),
    listUploadedCreative(ctx.month.id),
  ]);

  // Build the var bundles the month drafter sends to Voice.
  const pillarMix = formatPillarMix(ctx.strategic_frame);
  const quotas = formatQuotas(ctx.quota);
  const holidaysFor = formatHolidays(holidays, month, client.slug);
  const monthNotes = formatNotes(ctx.posts.length, ctx.shoots.length);

  return (
    <div className="space-y-6">
      <NotificationBanner clientId={client.id} monthId={ctx.month.id} />
      {mode === 'month' ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <AiMonthDrafter
            monthId={ctx.month.id}
            monthSlug={month}
            clientSlug={slug}
            clientId={client.id}
            month={month}
            pillarMix={pillarMix}
            quotas={quotas}
            holidays={holidaysFor}
            notes={monthNotes}
            hasExistingPosts={ctx.posts.length > 0}
          />
        </div>
      ) : null}
      {/* The grid takes the full width so it never pushes the page sideways; the
          coverage panel sits under it, all three blocks visible at once. */}
      <div className="min-w-0">
        <PlanningGrid
          clientSlug={slug}
          monthSlug={month}
          monthId={ctx.month.id}
          posts={ctx.posts}
          postPlatforms={postPlatforms}
          creative={creative}
          shoots={visibleShoots(mode, ctx.shoots)}
          allowShoots={allowShoots}
          shootNote={shootNote}
          newPostDate={newPostAnchorDate(mode, ctx.month, ctx.posts.map(p => p.post_date))}
          templates={templates}
          clientId={client.id}
          people={people}
        />
      </div>
      <section aria-label="Coverage and gates">
        <CoveragePanel ctx={ctx} variant="rail" layout="row" />
      </section>
    </div>
  );
}

function formatPillarMix(frame: MonthContext['strategic_frame']): string {
  if (!frame) return '(no strategic frame yet — Voice will draft a balanced default)';
  const lines: string[] = [];
  if (frame.pillar_1_name) {
    lines.push(`p1 (${frame.pillar_1_name}) — ${frame.pillar_mix.p1}%${frame.pillar_1_desc ? ` · ${frame.pillar_1_desc}` : ''}`);
  }
  if (frame.pillar_2_name) {
    lines.push(`p2 (${frame.pillar_2_name}) — ${frame.pillar_mix.p2}%${frame.pillar_2_desc ? ` · ${frame.pillar_2_desc}` : ''}`);
  }
  if (frame.pillar_3_name) {
    lines.push(`p3 (${frame.pillar_3_name}) — ${frame.pillar_mix.p3}%${frame.pillar_3_desc ? ` · ${frame.pillar_3_desc}` : ''}`);
  }
  return lines.length > 0 ? lines.join('\n') : '(pillars defined but unnamed)';
}

function formatQuotas(quota: MonthContext['quota']): string {
  if (!quota) return '(no monthly quota set)';
  const targets: Array<[keyof typeof CONTENT_TYPE_LABEL, number | null]> = [
    ['reel', quota.reels_target],
    ['photo', quota.photos_target],
    ['carousel', quota.carousels_target],
    ['story', quota.stories_target],
    ['video', quota.videos_target],
    ['graphic', quota.graphics_target],
  ];
  return targets
    .filter(([, n]) => n != null && n > 0)
    .map(([t, n]) => `${CONTENT_TYPE_LABEL[t]}: ${n}`)
    .join(', ');
}

function formatHolidays(
  holidays: Awaited<ReturnType<typeof listHolidays>>,
  monthSlug: string,
  _clientSlug: string
): string {
  // monthSlug is like "2026-05"; date_label is free-form text in the source data.
  // We can't reliably filter by date in the schema, so pass them all and let
  // Voice decide what's relevant for the month.
  if (holidays.length === 0) return '(no holidays in the global table)';
  return holidays
    .slice(0, 30)
    .map(h => `${h.date_label} — ${h.event}${h.content_angle ? ` (${h.content_angle})` : ''}`)
    .join('\n');
}

function formatNotes(postCount: number, shootCount: number): string {
  if (postCount === 0 && shootCount === 0) return 'Empty month — no posts or shoots planned yet.';
  return `${postCount} post${postCount === 1 ? '' : 's'} already drafted, ${shootCount} shoot bundle${shootCount === 1 ? '' : 's'} scheduled.`;
}
