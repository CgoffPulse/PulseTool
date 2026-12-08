'use server';

import { revalidatePath } from 'next/cache';
import { supabaseServer } from './supabase/server';
import { q, qOne, tx } from '@/lib/db';
import {
  anchorMonthStart,
  anchorShiftDays,
  validDay,
  validateCampaignInput,
} from './campaign';
import { currentUser, requireUser } from '@/lib/session';
import { AGENCY_CLIENT_SLUG } from './overview';
import {
  statusAfterPlatformSet,
  statusAfterPostedTick,
  ticksAfterStatusChange,
} from './posted-sync';
import { PLATFORMS } from './platforms';
import {
  ALLOWED_MIME_TYPES,
  CREATIVE_BUCKET,
  creativeKind,
  storagePathFor,
  validateUpload,
} from './storage';
import type {
  ContentType,
  Pillar,
  PostStatus,
  ShootAssetStatus,
} from './types';

function revalidateMonth(slug: string, month: string) {
  revalidatePath('/');
  revalidatePath(`/clients/${slug}`);
  revalidatePath(`/clients/${slug}/months/${month}/planning`);
  revalidatePath(`/clients/${slug}/months/${month}/production`);
  revalidatePath(`/clients/${slug}/months/${month}/calendar`);
  // Campaign pages live under /campaigns/<id>, which this helper cannot name.
  revalidatePath(`/clients/${slug}/campaigns`, 'layout');
}

/**
 * Record who built the calendar: the first signed in person to touch it.
 * Never overwrites an existing value, and never throws, so no edit flow breaks.
 */
async function stampBuiltBy(month_id: string): Promise<void> {
  try {
    const user = await currentUser();
    if (!user) return;
    const sb = supabaseServer();
    await sb.from('months').update({ built_by: user.email }).eq('id', month_id).is('built_by', null);
  } catch {
    // The stamp is best effort.
  }
}

// ============================================================================
// Posts
// ============================================================================

export async function createPost(input: {
  month_id: string;
  post_date: string;
  content_type: ContentType;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  const { error } = await sb.from('posts').insert({
    month_id: input.month_id,
    post_date: input.post_date,
    content_type: input.content_type,
  });
  if (error) throw error;
  await stampBuiltBy(input.month_id);
  revalidateMonth(input.client_slug, input.month_slug);
}

const POST_PATCH_COLUMNS = [
  'post_date',
  'post_time',
  'platform',
  'pillar',
  'content_type',
  'description',
  'shoot_id',
  'status',
  'asset_ready',
  'asset_url',
  'dam_path',
] as const;

export async function updatePost(input: {
  id: string;
  client_slug: string;
  month_slug: string;
  patch: Partial<{
    post_date: string;
    post_time: string | null;
    platform: string | null;
    pillar: Pillar | null;
    content_type: ContentType;
    description: string | null;
    shoot_id: string | null;
    status: PostStatus;
    asset_ready: boolean;
    asset_url: string | null;
    /** Path to the original on the Pulse DAM. Internal; never on the review page. */
    dam_path: string | null;
  }>;
}) {
  await requireUser();
  const sb = supabaseServer();
  // A status change moves the platform ticks with it, in one transaction with the
  // whole patch: choosing Posted ticks every platform, and moving a Posted post
  // back to an earlier stage clears every tick (R43). The post row is locked
  // first, as markPlatformPosted and setPostPlatforms do.
  if (input.patch.status !== undefined) {
    const patch = input.patch;
    const to = patch.status as PostStatus;
    const month_id = await tx(async c => {
      const cur = await c.query<{ status: PostStatus }>(
        'select status from public.posts where id = $1 for update',
        [input.id],
      );
      const from = cur.rows[0]?.status;
      if (!from) throw new Error('That post could not be found.');
      // Column names come from this fixed list, never from the caller.
      const cols = POST_PATCH_COLUMNS.filter(k => patch[k] !== undefined);
      const updated = await c.query<{ month_id: string }>(
        `update public.posts set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}
          where id = $1 returning month_id`,
        [input.id, ...cols.map(k => patch[k])],
      );
      const ticks = ticksAfterStatusChange(from, to);
      if (ticks === 'mark_all') {
        await c.query(
          'update public.post_platforms set posted_at = now() where post_id = $1 and posted_at is null',
          [input.id],
        );
      } else if (ticks === 'clear_all') {
        await c.query('update public.post_platforms set posted_at = null where post_id = $1', [
          input.id,
        ]);
      }
      return updated.rows[0]?.month_id ?? null;
    });
    if (month_id) await stampBuiltBy(month_id);
    revalidateMonth(input.client_slug, input.month_slug);
    return;
  }
  // If asset_url is being set for the first time and status is still planned/captured,
  // auto-advance to `edited` so the pipeline reflects reality without a separate click.
  let patch = { ...input.patch };
  if (
    typeof patch.asset_url === 'string' &&
    patch.asset_url.trim().length > 0 &&
    patch.status == null
  ) {
    const { data: cur } = await sb
      .from('posts')
      .select('status')
      .eq('id', input.id)
      .maybeSingle();
    const s = cur?.status as PostStatus | undefined;
    if (s === 'planned' || s === 'captured') patch.status = 'edited';
  }
  const { data: updated, error } = await sb
    .from('posts')
    .update(patch)
    .eq('id', input.id)
    .select('month_id')
    .maybeSingle();
  if (error) throw error;
  if (updated?.month_id) await stampBuiltBy(updated.month_id as string);
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function setPostPlatforms(input: {
  post_id: string;
  platforms: string[];
  client_slug: string;
  month_slug: string;
}): Promise<void> {
  await requireUser();
  const allowed: readonly string[] = PLATFORMS;
  for (const name of input.platforms) {
    if (!allowed.includes(name)) throw new Error(`Unknown platform: ${name}`);
  }
  const wanted = Array.from(new Set(input.platforms));
  // One transaction: the platform list and the post status move together. The
  // post row is locked first, as markPlatformPosted does, so the two never interleave.
  await tx(async c => {
    const post = await c.query<{ status: PostStatus }>(
      'select status from public.posts where id = $1 for update',
      [input.post_id],
    );
    const status = post.rows[0]?.status;
    if (!status) throw new Error('That post could not be found.');
    const existing = await c.query<{ platform: string }>(
      'select platform from public.post_platforms where post_id = $1',
      [input.post_id],
    );
    const have = new Set(existing.rows.map(r => r.platform));
    const dropped = [...have].filter(name => !wanted.includes(name));
    const added = wanted.filter(name => !have.has(name));
    if (dropped.length > 0) {
      await c.query(
        'delete from public.post_platforms where post_id = $1 and platform = any($2::text[])',
        [input.post_id, dropped],
      );
    }
    if (added.length > 0) {
      await c.query(
        'insert into public.post_platforms (post_id, platform) select $1, unnest($2::text[])',
        [input.post_id, added],
      );
    }
    const flags = await c.query<{ posted: boolean }>(
      'select posted_at is not null as posted from public.post_platforms where post_id = $1',
      [input.post_id],
    );
    const next = statusAfterPlatformSet(status, flags.rows.map(r => r.posted));
    if (next !== status) {
      await c.query('update public.posts set status = $2 where id = $1', [input.post_id, next]);
    }
  });
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function markPlatformPosted(input: {
  post_id: string;
  platform: string;
  posted: boolean;
  client_slug: string;
  month_slug: string;
}): Promise<void> {
  await requireUser();
  // One transaction: the tick and the post status move together. The post row
  // is locked first so two ticks on the same post cannot both miss the last one.
  await tx(async c => {
    const post = await c.query<{ status: PostStatus }>(
      'select status from public.posts where id = $1 for update',
      [input.post_id],
    );
    const status = post.rows[0]?.status;
    if (!status) throw new Error('That post could not be found.');
    const updated = await c.query(
      `update public.post_platforms
          set posted_at = case when $3::boolean then coalesce(posted_at, now()) else null end
        where post_id = $1 and platform = $2
        returning id`,
      [input.post_id, input.platform, input.posted],
    );
    if ((updated.rowCount ?? 0) === 0) {
      throw new Error(`Post is not on platform: ${input.platform}`);
    }
    const flags = await c.query<{ posted: boolean }>(
      'select posted_at is not null as posted from public.post_platforms where post_id = $1',
      [input.post_id],
    );
    const next = statusAfterPostedTick(
      status,
      flags.rows.map(r => r.posted),
      input.posted,
    );
    if (next !== status) {
      await c.query('update public.posts set status = $2 where id = $1', [input.post_id, next]);
    }
  });
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function deletePost(input: {
  id: string;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  const { error } = await sb.from('posts').delete().eq('id', input.id);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function bulkCreatePosts(input: {
  month_id: string;
  client_slug: string;
  month_slug: string;
  drafts: Array<{
    post_date: string;
    content_type: ContentType;
    pillar: Pillar | null;
    description: string | null;
  }>;
}) {
  if (input.drafts.length === 0) return { inserted: 0 };
  const sb = supabaseServer();
  const rows = input.drafts.map(d => ({
    month_id: input.month_id,
    post_date: d.post_date,
    content_type: d.content_type,
    pillar: d.pillar,
    description: d.description,
  }));
  const { error, count } = await sb.from('posts').insert(rows, { count: 'exact' });
  if (error) throw error;
  await stampBuiltBy(input.month_id);
  revalidateMonth(input.client_slug, input.month_slug);
  return { inserted: count ?? rows.length };
}

// ============================================================================
// Shoots
// ============================================================================

export async function createShoot(input: {
  month_id: string;
  bundle_number: number;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('shoots')
    .insert({ month_id: input.month_id, bundle_number: input.bundle_number });
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function updateShoot(input: {
  id: string;
  client_slug: string;
  month_slug: string;
  patch: Partial<{
    shoot_template_id: string | null;
    scheduled_date: string | null;
    scheduled_time: string | null;
    location: string | null;
    assigned_to: string | null;
    asset_status: ShootAssetStatus;
    drive_folder_url: string | null;
    notes: string | null;
    piggyback_on_shoot_id: string | null;
  }>;
}) {
  const sb = supabaseServer();
  const { error } = await sb.from('shoots').update(input.patch).eq('id', input.id);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function deleteShoot(input: {
  id: string;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  // Detach posts first (set shoot_id null) so the foreign key doesn't cascade-orphan them
  await sb.from('posts').update({ shoot_id: null }).eq('shoot_id', input.id);
  const { error } = await sb.from('shoots').delete().eq('id', input.id);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

// ============================================================================
// Strategic frame & quotas
// ============================================================================

export async function upsertStrategicFrame(input: {
  client_slug: string;
  client_id: string;
  quarter: string;
  patch: Record<string, any>;
}) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('strategic_frames')
    .upsert(
      { client_id: input.client_id, quarter: input.quarter, ...input.patch },
      { onConflict: 'client_id,quarter' }
    );
  if (error) throw error;
  revalidatePath(`/clients/${input.client_slug}/strategy`);
  revalidatePath(`/clients/${input.client_slug}`);
}

export async function upsertQuota(input: {
  client_slug: string;
  client_id: string;
  month: string; // ISO first-of-month
  patch: Record<string, any>;
}) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('content_quotas')
    .upsert(
      { client_id: input.client_id, month: input.month, ...input.patch },
      { onConflict: 'client_id,month' }
    );
  if (error) throw error;
  const slug = input.month.slice(0, 7);
  revalidatePath(`/clients/${input.client_slug}/strategy`);
  revalidatePath(`/clients/${input.client_slug}/months/${slug}/production`);
  revalidatePath(`/clients/${input.client_slug}/months/${slug}/planning`);
}

// ============================================================================
// Clients
// ============================================================================

export async function createClient(input: { name: string; slug: string; color?: string }) {
  const sb = supabaseServer();
  const { error } = await sb.from('clients').insert({
    name: input.name,
    slug: input.slug,
    color: input.color ?? '#0ea5e9',
  });
  if (error) throw error;
  revalidatePath('/');
}

// ============================================================================
// Shoot templates
// ============================================================================

export async function upsertShootTemplate(input: { id?: string; patch: Record<string, any> }) {
  const sb = supabaseServer();
  if (input.id) {
    const { error } = await sb.from('shoot_templates').update(input.patch).eq('id', input.id);
    if (error) throw error;
  } else {
    const { error } = await sb.from('shoot_templates').insert(input.patch);
    if (error) throw error;
  }
  revalidatePath('/shoot-templates');
}

export async function deleteShootTemplate(id: string) {
  const sb = supabaseServer();
  const { error } = await sb.from('shoot_templates').delete().eq('id', id);
  if (error) throw error;
  revalidatePath('/shoot-templates');
}

// ============================================================================
// Capture items (per-shoot checklist + extras)
// ============================================================================

export async function seedCaptureItemsFromTemplate(input: {
  shoot_id: string;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  const existing = await sb
    .from('capture_items')
    .select('id')
    .eq('shoot_id', input.shoot_id);
  if ((existing.data?.length ?? 0) > 0) return; // idempotent

  const { data: shoot } = await sb
    .from('shoots')
    .select('shoot_template_id')
    .eq('id', input.shoot_id)
    .maybeSingle();
  const tplId = shoot?.shoot_template_id as string | null | undefined;
  if (!tplId) return;
  const { data: tpl } = await sb
    .from('shoot_templates')
    .select('required_capture_list')
    .eq('id', tplId)
    .maybeSingle();
  const list = tpl?.required_capture_list as string | null | undefined;
  if (!list) return;
  const lines = list
    .split(/\n+/)
    .map(s => s.trim())
    .filter(Boolean);
  if (!lines.length) return;
  const rows = lines.map((label, i) => ({
    shoot_id: input.shoot_id,
    label,
    is_required: true,
    is_captured: false,
    sort_index: i,
  }));
  await sb.from('capture_items').insert(rows);
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function markAllRequiredCaptured(input: {
  shoot_id: string;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  const now = new Date().toISOString();
  const { data, error } = await sb
    .from('capture_items')
    .update({ is_captured: true, captured_at: now })
    .eq('shoot_id', input.shoot_id)
    .eq('is_required', true)
    .eq('is_captured', false)
    .select('id, linked_post_id');
  if (error) throw error;
  // Cascade: any linked posts in `planned` advance to `captured`.
  const postIds = (data ?? []).map(r => r.linked_post_id).filter((x): x is string => !!x);
  if (postIds.length > 0) {
    const { data: planned } = await sb
      .from('posts')
      .select('id')
      .in('id', postIds)
      .eq('status', 'planned');
    const ids = (planned ?? []).map(p => p.id);
    if (ids.length > 0) {
      await sb.from('posts').update({ status: 'captured' }).in('id', ids);
    }
  }
  revalidateMonth(input.client_slug, input.month_slug);
  return { swept: data?.length ?? 0 };
}

export async function bulkAddDriveUrlsAsExtras(input: {
  shoot_id: string;
  client_slug: string;
  month_slug: string;
  urls: string[];
}) {
  const cleaned = input.urls
    .map(u => u.trim())
    .filter(u => /^https?:\/\//i.test(u));
  if (cleaned.length === 0) return { added: 0 };
  const sb = supabaseServer();
  const max = await sb
    .from('capture_items')
    .select('sort_index')
    .eq('shoot_id', input.shoot_id)
    .order('sort_index', { ascending: false })
    .limit(1);
  let next = ((max.data?.[0]?.sort_index as number) ?? -1) + 1;
  const rows = cleaned.map(url => {
    const label = labelForDriveUrl(url);
    const row = {
      shoot_id: input.shoot_id,
      label,
      is_required: false,
      is_captured: true,
      captured_at: new Date().toISOString(),
      sort_index: next++,
      notes: url,
    };
    return row;
  });
  const { error } = await sb.from('capture_items').insert(rows);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
  return { added: rows.length };
}

function labelForDriveUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.includes('drive.google.com')) {
      const last = u.pathname.split('/').filter(Boolean).pop();
      return `Drive · ${last?.slice(0, 24) ?? 'asset'}`;
    }
    return `${u.hostname.replace(/^www\./, '')} · ${u.pathname.split('/').filter(Boolean).pop()?.slice(0, 24) ?? 'asset'}`;
  } catch {
    return 'Bonus capture';
  }
}

export async function addCaptureItem(input: {
  shoot_id: string;
  client_slug: string;
  month_slug: string;
  label: string;
  is_required?: boolean;
  linked_post_id?: string | null;
}) {
  const sb = supabaseServer();
  const max = await sb
    .from('capture_items')
    .select('sort_index')
    .eq('shoot_id', input.shoot_id)
    .order('sort_index', { ascending: false })
    .limit(1);
  const next = ((max.data?.[0]?.sort_index as number) ?? -1) + 1;
  const { error } = await sb.from('capture_items').insert({
    shoot_id: input.shoot_id,
    label: input.label,
    is_required: input.is_required ?? false,
    is_captured: false,
    sort_index: next,
    linked_post_id: input.linked_post_id ?? null,
  });
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function updateCaptureItem(input: {
  id: string;
  client_slug: string;
  month_slug: string;
  patch: Partial<{
    label: string;
    is_required: boolean;
    is_captured: boolean;
    captured_at: string | null;
    linked_post_id: string | null;
    notes: string | null;
  }>;
}) {
  const sb = supabaseServer();
  const patch: Record<string, any> = { ...input.patch };
  // When marking captured, stamp the time. When unmarking, clear it.
  if ('is_captured' in patch) {
    patch.captured_at = patch.is_captured ? new Date().toISOString() : null;
  }
  const { data: row, error } = await sb
    .from('capture_items')
    .update(patch)
    .eq('id', input.id)
    .select('*')
    .maybeSingle();
  if (error) throw error;

  // Post status auto-advance: if a capture item just got marked captured and it's
  // linked to a post, move that post to `captured` (only if it's still `planned`).
  if (
    row &&
    patch.is_captured === true &&
    row.linked_post_id &&
    typeof row.linked_post_id === 'string'
  ) {
    const cur = await sb
      .from('posts')
      .select('status')
      .eq('id', row.linked_post_id)
      .maybeSingle();
    if (cur.data?.status === 'planned') {
      await sb
        .from('posts')
        .update({ status: 'captured' })
        .eq('id', row.linked_post_id);
    }
  }

  revalidateMonth(input.client_slug, input.month_slug);
}

export async function deleteCaptureItem(input: {
  id: string;
  client_slug: string;
  month_slug: string;
}) {
  const sb = supabaseServer();
  const { error } = await sb.from('capture_items').delete().eq('id', input.id);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

// ============================================================================
// People + notifications (Phase 2.1)
// ============================================================================

/**
 * Run the action engine and reconcile the notifications table. Same logic as
 * the cron route, exposed as a Server Action so the in-app "Recompute now"
 * button works without needing the CRON_SECRET (which the cron route requires
 * in production).
 */
export async function regenerateNotifications(): Promise<{
  upserted: number;
  resolved: number;
}> {
  const { runDetectors } = await import('./action-engine');
  const { loadEngineSnapshot } = await import('./queries');
  const sb = supabaseServer();
  const snapshot = await loadEngineSnapshot(new Date());
  const drafts = runDetectors(snapshot);

  let upserted = 0;
  if (drafts.length > 0) {
    const rows = drafts.map(d => ({
      kind: d.kind,
      severity: d.severity,
      dedup_key: d.dedup_key,
      title: d.title,
      detail: d.detail ?? null,
      link_url: d.link_url ?? null,
      audience_role: d.audience_role ?? null,
      audience_person_id: d.audience_person_id ?? null,
      related_post_id: d.related_post_id ?? null,
      related_shoot_id: d.related_shoot_id ?? null,
      related_client_id: d.related_client_id ?? null,
      related_month_id: d.related_month_id ?? null,
      resolved_at: null,
    }));
    const { error } = await sb
      .from('notifications')
      .upsert(rows, { onConflict: 'dedup_key' });
    if (error) throw error;
    upserted = rows.length;
  }

  const newKeys = new Set(drafts.map(d => d.dedup_key));
  const { data: openRows } = await sb
    .from('notifications')
    .select('id, dedup_key')
    .is('dismissed_at', null)
    .is('resolved_at', null);
  const stale = (openRows ?? []).filter(r => !newKeys.has(r.dedup_key));
  let resolved = 0;
  if (stale.length) {
    const ids = stale.map(r => r.id);
    const { error } = await sb
      .from('notifications')
      .update({ resolved_at: new Date().toISOString() })
      .in('id', ids);
    if (error) throw error;
    resolved = ids.length;
  }

  revalidatePath('/notifications');
  revalidatePath('/today');
  revalidatePath('/');
  return { upserted, resolved };
}

export async function dismissNotification(id: string) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('notifications')
    .update({ dismissed_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
  revalidatePath('/notifications');
  revalidatePath('/today');
  revalidatePath('/');
}

export async function dismissAllNotifications() {
  const sb = supabaseServer();
  const { error } = await sb
    .from('notifications')
    .update({ dismissed_at: new Date().toISOString() })
    .is('dismissed_at', null)
    .is('resolved_at', null);
  if (error) throw error;
  revalidatePath('/notifications');
  revalidatePath('/today');
  revalidatePath('/');
}

export async function assignShootToPerson(input: {
  shoot_id: string;
  client_slug: string;
  month_slug: string;
  person_id: string | null;
}) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('shoots')
    .update({ assigned_person_id: input.person_id })
    .eq('id', input.shoot_id);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function setPostOwner(input: {
  post_id: string;
  client_slug: string;
  month_slug: string;
  person_id: string | null;
}) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('posts')
    .update({ owner_person_id: input.person_id })
    .eq('id', input.post_id);
  if (error) throw error;
  revalidateMonth(input.client_slug, input.month_slug);
}

export async function upsertPerson(input: {
  id?: string;
  patch: Record<string, any>;
}) {
  const sb = supabaseServer();
  if (input.id) {
    const { error } = await sb.from('people').update(input.patch).eq('id', input.id);
    if (error) throw error;
  } else {
    const { error } = await sb.from('people').insert(input.patch);
    if (error) throw error;
  }
  revalidatePath('/');
  revalidatePath('/today');
  revalidatePath('/people');
  revalidatePath('/admin');
}

// ============================================================================
// Recurring expectations (admin command center)
// ============================================================================

export async function upsertRecurringExpectation(input: {
  id?: string;
  patch: Record<string, any>;
}) {
  const sb = supabaseServer();
  if (input.id) {
    const { error } = await sb
      .from('recurring_expectations')
      .update(input.patch)
      .eq('id', input.id);
    if (error) throw error;
  } else {
    const { error } = await sb.from('recurring_expectations').insert(input.patch);
    if (error) throw error;
  }
  revalidatePath('/admin');
  revalidatePath('/notifications');
}

export async function deleteRecurringExpectation(id: string) {
  const sb = supabaseServer();
  const { error } = await sb.from('recurring_expectations').delete().eq('id', id);
  if (error) throw error;
  revalidatePath('/admin');
  revalidatePath('/notifications');
}

export async function markExpectationComplete(input: {
  expectation_id: string;
  period_key: string;
  completed_by?: string | null;
  notes?: string | null;
}) {
  const sb = supabaseServer();
  // Idempotent — same period_key shouldn't double-record. Use upsert by the
  // (expectation_id, period_key) unique pair.
  const { error } = await sb.from('expectation_completions').upsert(
    {
      expectation_id: input.expectation_id,
      period_key: input.period_key,
      completed_by: input.completed_by ?? null,
      notes: input.notes ?? null,
      completed_at: new Date().toISOString(),
    },
    { onConflict: 'expectation_id,period_key' }
  );
  if (error) throw error;
  // Resolve any open notification for this period so it disappears from the bell.
  await sb
    .from('notifications')
    .update({ resolved_at: new Date().toISOString() })
    .eq('kind', 'expectation_due')
    .like('dedup_key', `expectation:${input.expectation_id}:${input.period_key}%`)
    .is('resolved_at', null);
  revalidatePath('/admin');
  revalidatePath('/notifications');
}

export async function unmarkExpectationComplete(input: {
  expectation_id: string;
  period_key: string;
}) {
  const sb = supabaseServer();
  const { error } = await sb
    .from('expectation_completions')
    .delete()
    .eq('expectation_id', input.expectation_id)
    .eq('period_key', input.period_key);
  if (error) throw error;
  revalidatePath('/admin');
  revalidatePath('/notifications');
}

// ============================================================================
// Holidays
// ============================================================================

export async function upsertHoliday(input: { id?: string; patch: Record<string, any> }) {
  const sb = supabaseServer();
  if (input.id) {
    const { error } = await sb.from('holidays').update(input.patch).eq('id', input.id);
    if (error) throw error;
  } else {
    const { error } = await sb.from('holidays').insert(input.patch);
    if (error) throw error;
  }
  revalidatePath('/holidays');
}

export async function deleteHoliday(id: string) {
  const sb = supabaseServer();
  const { error } = await sb.from('holidays').delete().eq('id', id);
  if (error) throw error;
  revalidatePath('/holidays');
}


// ============================================================================
// Campaign calendars
// ============================================================================

export type CampaignResult = { ok: true; month_id: string } | { ok: false; reason: string };
export type AnchorResult = { ok: true; moved_days: number } | { ok: false; reason: string };

/**
 * Create a campaign calendar. Every refusal is a returned value: production
 * redacts thrown messages, so the reason would never reach the person.
 */
export async function createCampaignCalendar(input: {
  client_id: string;
  client_slug: string;
  name: string;
  anchor_date: string;
  range_start: string;
  range_end: string;
}): Promise<CampaignResult> {
  await requireUser();
  const name = input.name.trim();
  const refusal = validateCampaignInput({ ...input, name });
  if (refusal) return { ok: false, reason: refusal };

  const client = await qOne<{ id: string; slug: string }>(
    `select id, slug from public.clients
      where id = $1 and archived = false and 'content' = any(service_lines)`,
    [input.client_id],
  );
  if (!client || client.slug !== input.client_slug || client.slug === AGENCY_CLIENT_SLUG) {
    return { ok: false, reason: 'Campaign calendars are for content clients.' };
  }

  const row = await qOne<{ id: string }>(
    `insert into public.months (client_id, month, kind, name, range_start, range_end, anchor_date)
     values ($1, $2::date, 'campaign', $3, $4::date, $5::date, $6::date)
     returning id`,
    [client.id, anchorMonthStart(input.range_start), name, input.range_start, input.range_end, input.anchor_date],
  );
  if (!row) return { ok: false, reason: 'The campaign could not be saved. Try again.' };
  revalidatePath('/calendars');
  revalidatePath(`/clients/${client.slug}`);
  return { ok: true, month_id: row.id };
}

/**
 * Move a campaign's anchor and everything with it: every post date, the range
 * and the anchor shift by the same number of days, and `months.month` follows
 * the new range start (a campaign keeps the first day of that month there).
 * One transaction, two statements, however many posts there are.
 * Allowed after the client answered: the review snapshot keeps the dates they saw.
 */
export async function setCampaignAnchor(input: {
  month_id: string;
  client_slug: string;
  new_anchor: string;
  /** The anchor the person saw. A different stored anchor means someone moved it meanwhile. */
  expected_anchor?: string;
}): Promise<AnchorResult> {
  await requireUser();
  if (!validDay(input.new_anchor)) {
    return { ok: false, reason: 'Enter a valid anchor date.' };
  }
  const result = await tx<AnchorResult>(async (c) => {
    const found = await c.query<{ anchor_date: string }>(
      `select m.anchor_date::text as anchor_date
         from public.months m
         join public.clients cl on cl.id = m.client_id
        where m.id = $1 and m.kind = 'campaign' and cl.slug = $2
        for update of m`,
      [input.month_id, input.client_slug],
    );
    const current = found.rows[0]?.anchor_date;
    if (!current) return { ok: false, reason: 'That campaign could not be found.' };
    if (input.expected_anchor !== undefined && input.expected_anchor !== current) {
      return { ok: false, reason: 'This campaign changed. Reload and try again.' };
    }
    const delta = anchorShiftDays(current, input.new_anchor);
    if (!Number.isFinite(delta)) return { ok: false, reason: 'Enter a valid anchor date.' };
    if (delta === 0) return { ok: true, moved_days: 0 };
    await c.query(`update public.posts set post_date = post_date + $2::int where month_id = $1`, [
      input.month_id,
      delta,
    ]);
    await c.query(
      `update public.months
          set range_start = range_start + $2::int,
              range_end = range_end + $2::int,
              anchor_date = anchor_date + $2::int,
              month = date_trunc('month', range_start + $2::int)::date
        where id = $1`,
      [input.month_id, delta],
    );
    return { ok: true, moved_days: delta };
  });
  if (result.ok) {
    revalidatePath('/calendars');
    revalidatePath(`/clients/${input.client_slug}/campaigns/${input.month_id}`, 'layout');
  }
  return result;
}


// ============================================================================
// Creative uploads
// ============================================================================
//
// The browser uploads straight to the private `creative` bucket through a
// single-use signed upload URL, so no file bytes pass through a server action.
// The `assets` row is written only after the upload succeeded and the object
// is confirmed in the bucket, so a failed or abandoned upload leaves no row.

const UPLOAD_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CreativePost {
  id: string;
  month_id: string;
  content_type: ContentType;
  client_slug: string;
}

async function findCreativePost(post_id: string): Promise<CreativePost | null> {
  if (!UPLOAD_UUID.test(post_id)) return null;
  return qOne<CreativePost>(
    `select p.id, p.month_id, p.content_type, c.slug as client_slug
       from public.posts p
       join public.months m on m.id = p.month_id
       join public.clients c on c.id = m.client_id
      where p.id = $1`,
    [post_id],
  );
}

export type PrepareUploadResult =
  | { ok: true; path: string; token: string }
  | { ok: false; reason: string };

/** A single-use signed upload URL for one file on one post. */
export async function prepareCreativeUpload(input: {
  post_id: string;
  file_name: string;
  size: number;
  type: string;
}): Promise<PrepareUploadResult> {
  await requireUser();
  const valid = validateUpload({ name: input.file_name, size: input.size, type: input.type });
  if (!valid.ok) return valid;
  const post = await findCreativePost(input.post_id);
  if (!post) return { ok: false, reason: 'That post could not be found.' };

  let path: string;
  try {
    path = storagePathFor({
      clientSlug: post.client_slug,
      monthId: post.month_id,
      postId: post.id,
      fileName: input.file_name,
    });
  } catch {
    // The client slug or an id failed the storage pattern.
    return { ok: false, reason: 'This client cannot take uploads yet. Check its slug.' };
  }
  const { data, error } = await supabaseServer().storage.from(CREATIVE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error('prepareCreativeUpload: signed upload url failed:', error?.message ?? 'no data');
    return { ok: false, reason: 'The upload could not start. Try again.' };
  }
  return { ok: true, path: data.path, token: data.token };
}

/**
 * Record an uploaded file as the post's creative. `content_type` is the file's
 * MIME type; the row takes the post's content type. Refuses, with a reason, if the path
 * is not this post's folder or the object is not in the bucket.
 */
export async function attachCreative(input: {
  post_id: string;
  path: string;
  content_type: string;
  client_slug: string;
  month_slug: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  await requireUser();
  const post = await findCreativePost(input.post_id);
  if (!post) return { ok: false, reason: 'That post could not be found.' };

  const prefix = `${post.client_slug}/${post.month_id}/${post.id}/`;
  const name = input.path.startsWith(prefix) ? input.path.slice(prefix.length) : '';
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
    return { ok: false, reason: 'That file does not belong to this post.' };
  }
  const kind = creativeKind(name);
  if (!ALLOWED_MIME_TYPES.includes(input.content_type) || !kind || !input.content_type.startsWith(`${kind}/`)) {
    return { ok: false, reason: 'That file type is not supported.' };
  }

  const { data: exists, error } = await supabaseServer().storage.from(CREATIVE_BUCKET).exists(input.path);
  if (error || !exists) return { ok: false, reason: 'The upload did not finish. Try again.' };

  // Idempotent: a retried attach for the same object adds no second row.
  await q(
    `insert into public.assets (post_id, content_type, provider, provider_ref, label)
     select $1, $2::content_type, 'supabase', $3, $4
      where not exists (
        select 1 from public.assets where provider = 'supabase' and provider_ref = $3
      )`,
    [post.id, post.content_type, input.path, name.replace(/^[0-9a-f-]{36}-?/i, '') || name],
  );
  revalidateMonth(input.client_slug, input.month_slug);
  return { ok: true };
}
