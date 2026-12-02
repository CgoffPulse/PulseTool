import { q, qOne } from '@/lib/db';
import { hashToken, isWellFormedToken } from './tokens';
import type {
  CalendarSnapshot,
  ClientContact,
  MonthRow,
  Post,
  PostPlatform,
  ReviewLink,
  ReviewVerdict,
} from './types';
import type { OverviewInput } from './overview';

// Neither `token` nor `token_hash` is ever selected here. They must not reach a component.
const LINK_COLUMNS = `id, client_user_id, artifact_id, snapshot, minted_by, built_by,
         expires_at, consumed_at, revoked_at, created_at`;

export const LATEST_LINK_SQL = `
  select ${LINK_COLUMNS}
    from command.portal_tokens
   where purpose = 'approval'
     and artifact_kind = 'calendar'
     and artifact_id = $1
     and revoked_at is null
   order by created_at desc
   limit 1`;

// Revoked rows count: resending a calendar revokes the answered link it replaces.
export const LATEST_ANSWERED_LINK_SQL = `
  select ${LINK_COLUMNS}
    from command.portal_tokens t
   where t.purpose = 'approval'
     and t.artifact_kind = 'calendar'
     and t.artifact_id = $1
     and exists (select 1 from command.review_verdicts v where v.portal_token_id = t.id)
   order by t.created_at desc
   limit 1`;

export const LATEST_VERDICT_SQL = `
  select id, portal_token_id, verdict, responder_name, note, responded_at
    from command.review_verdicts
   where portal_token_id = $1
   order by responded_at desc
   limit 1`;

type Stamp = Date | string | null;

interface LinkRow {
  id: string;
  client_user_id: string;
  artifact_id: string;
  snapshot: CalendarSnapshot;
  minted_by: string;
  built_by: string | null;
  expires_at: Stamp;
  consumed_at: Stamp;
  revoked_at: Stamp;
  created_at: Stamp;
}

interface VerdictRow {
  id: string;
  portal_token_id: string;
  verdict: ReviewVerdict['verdict'];
  responder_name: string;
  note: string | null;
  responded_at: Stamp;
}

function iso(v: Stamp): string | null {
  if (v === null) return null;
  return v instanceof Date ? v.toISOString() : v;
}

export function toReviewLink(r: LinkRow): ReviewLink {
  return {
    id: r.id,
    client_user_id: r.client_user_id,
    artifact_id: r.artifact_id,
    snapshot: r.snapshot,
    minted_by: r.minted_by,
    built_by: r.built_by,
    expires_at: iso(r.expires_at) as string,
    consumed_at: iso(r.consumed_at),
    revoked_at: iso(r.revoked_at),
    created_at: iso(r.created_at) as string,
  };
}

export function toReviewVerdict(r: VerdictRow): ReviewVerdict {
  return {
    id: r.id,
    portal_token_id: r.portal_token_id,
    verdict: r.verdict,
    responder_name: r.responder_name,
    note: r.note,
    responded_at: iso(r.responded_at) as string,
  };
}

export async function listClientContacts(client_id: string): Promise<ClientContact[]> {
  return q<ClientContact>(
    `select id, client_id, name, email::text as email, archived
       from command.client_users
      where client_id = $1 and archived = false
      order by lower(coalesce(name, email::text, ''))`,
    [client_id],
  );
}

/** Newest non revoked review link for the calendar, with its verdict if the client answered. */
export async function getLatestReviewLink(
  month_id: string,
): Promise<{ link: ReviewLink; verdict: ReviewVerdict | null } | null> {
  const row = await qOne<LinkRow>(LATEST_LINK_SQL, [month_id]);
  if (!row) return null;
  const link = toReviewLink(row);
  const v = await qOne<VerdictRow>(LATEST_VERDICT_SQL, [link.id]);
  return { link, verdict: v ? toReviewVerdict(v) : null };
}

/**
 * Newest review link for the calendar that the client answered, revoked or not,
 * with that answer. Pulse's calendar page marks posts missing from its snapshot.
 */
export async function getLatestAnsweredReviewLink(
  month_id: string,
): Promise<{ link: ReviewLink; verdict: ReviewVerdict } | null> {
  const row = await qOne<LinkRow>(LATEST_ANSWERED_LINK_SQL, [month_id]);
  if (!row) return null;
  const link = toReviewLink(row);
  const v = await qOne<VerdictRow>(LATEST_VERDICT_SQL, [link.id]);
  return v ? { link, verdict: toReviewVerdict(v) } : null;
}

// Selects neither `token` nor `token_hash`; the hash is only compared in the where clause.
// Revoked and expired rows are returned too: `linkStatus` decides what the client sees.
export const RESOLVE_LINK_SQL = `
  select pt.id, pt.client_user_id, pt.artifact_id, pt.snapshot, pt.minted_by, pt.built_by,
         pt.expires_at, pt.consumed_at, pt.revoked_at, pt.created_at,
         exists (
           select 1
             from command.portal_tokens n
            where n.purpose = 'approval'
              and n.artifact_kind = 'calendar'
              and n.artifact_id = pt.artifact_id
              and n.created_at > pt.created_at
         ) as has_newer_link,
         coalesce(c.name, '') as client_name,
         nullif(btrim(cu.name), '') as contact_name
    from command.portal_tokens pt
    join command.client_users cu on cu.id = pt.client_user_id
    left join public.clients c on c.id = cu.client_id
   where pt.token_hash = $1
     and pt.purpose = 'approval'
     and pt.artifact_kind = 'calendar'`;

interface ResolvedRow extends LinkRow {
  has_newer_link: boolean;
  client_name: string;
  contact_name: string | null;
}

/**
 * The review link behind a public `/review/<token>` URL. Null, before any
 * query, for a malformed token; null for an unknown one.
 */
export async function resolveReviewToken(token: string): Promise<{
  link: ReviewLink;
  verdict: ReviewVerdict | null;
  hasNewerLink: boolean;
  clientName: string;
  contactName: string | null;
} | null> {
  if (!isWellFormedToken(token)) return null;
  const row = await qOne<ResolvedRow>(RESOLVE_LINK_SQL, [hashToken(token)]);
  if (!row) return null;
  const link = toReviewLink(row);
  const v = await qOne<VerdictRow>(LATEST_VERDICT_SQL, [link.id]);
  return {
    link,
    verdict: v ? toReviewVerdict(v) : null,
    hasNewerLink: row.has_newer_link === true,
    clientName: row.client_name,
    contactName: row.contact_name,
  };
}

// Approved calendars for the client that owns the contact. Scoped through
// command.client_users.client_id, so another client's links never match.
// Selects no ids, emails, minted_by or secrets: only what the archive renders.
export const APPROVED_ARCHIVE_SQL = `
  select pt.snapshot, v.responded_at
    from command.portal_tokens pt
    join command.review_verdicts v on v.portal_token_id = pt.id and v.verdict = 'approved'
    join command.client_users cu on cu.id = pt.client_user_id
   where pt.purpose = 'approval'
     and pt.artifact_kind = 'calendar'
     and cu.client_id = (select o.client_id from command.client_users o where o.id = $1)
   order by v.responded_at desc, pt.created_at desc`;

export interface ArchivedCalendar {
  snapshot: CalendarSnapshot;
  approvedAt: string;
}

/** Every approved calendar for the client behind `client_user_id`, newest first. */
export async function listApprovedCalendarsForContact(client_user_id: string): Promise<ArchivedCalendar[]> {
  const rows = await q<{ snapshot: CalendarSnapshot; responded_at: Stamp }>(APPROVED_ARCHIVE_SQL, [
    client_user_id,
  ]);
  return rows.map((r) => ({ snapshot: r.snapshot, approvedAt: iso(r.responded_at) as string }));
}

/**
 * Everything the calendars overview needs, in six queries however many clients
 * and calendars there are. Months are loaded for content clients only; posts,
 * links and verdicts follow from those month ids.
 */
export async function listOverviewInput(): Promise<OverviewInput> {
  const clients = await q<OverviewInput['clients'][number]>(
    `select id, name, slug, service_lines
       from public.clients
      where archived = false and 'content' = any(service_lines)
      order by lower(name)`,
  );
  const clientIds = clients.map((c) => c.id);
  if (clientIds.length === 0) {
    return { clients, months: [], posts: [], platforms: [], links: [], verdicts: [] };
  }

  const months = await q<MonthRow>(
    `select id, client_id, month::text as month, cadence_override, status, kind, name,
            range_start::text as range_start, range_end::text as range_end,
            anchor_date::text as anchor_date, sent_at::text as sent_at, built_by, review_due_day, linear_warning
       from public.months
      where client_id = any($1)
      order by month`,
    [clientIds],
  );
  const monthIds = months.map((m) => m.id);

  const [posts, linkRows] = await Promise.all([
    q<Post>(
      `select id, month_id, post_date::text as post_date, post_time, platform, pillar, content_type,
              description, shoot_id, status, asset_ready, asset_url, owner_person_id, sort_index
         from public.posts
        where month_id = any($1)`,
      [monthIds],
    ),
    q<LinkRow>(
      `select ${LINK_COLUMNS}
         from command.portal_tokens
        where purpose = 'approval'
          and artifact_kind = 'calendar'
          and artifact_id = any($1)
          and revoked_at is null`,
      [monthIds],
    ),
  ]);
  const links = linkRows.map(toReviewLink);

  const [platforms, verdictRows] = await Promise.all([
    q<PostPlatform>(
      `select id, post_id, platform, posted_at::text as posted_at
         from public.post_platforms
        where post_id = any($1)`,
      [posts.map((p) => p.id)],
    ),
    q<VerdictRow>(
      `select id, portal_token_id, verdict, responder_name, note, responded_at
         from command.review_verdicts
        where portal_token_id = any($1)`,
      [links.map((l) => l.id)],
    ),
  ]);

  return { clients, months, posts, platforms, links, verdicts: verdictRows.map(toReviewVerdict) };
}
