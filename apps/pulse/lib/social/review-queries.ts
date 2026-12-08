import { cache } from 'react';
import { q, qOne } from '@/lib/db';
import { hashToken, isWellFormedToken } from './tokens';
import type {
  CalendarSnapshot,
  ClientContact,
  MonthRow,
  ReviewLink,
  ReviewVerdict,
} from './types';
import { AGENCY_CLIENT_SLUG, overviewWindow, type OverviewInput, type OverviewView } from './overview';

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

/** One contact by id, archived or not: a link keeps naming who it went to. */
export async function getClientContact(id: string): Promise<ClientContact | null> {
  return qOne<ClientContact>(
    `select id, client_id, name, email::text as email, archived
       from command.client_users
      where id = $1`,
    [id],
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
 * `getLatestReviewLink` deduped within one server render, for server components
 * only: the campaign calendar page and `CalendarView` both need it. Server
 * actions call `getLatestReviewLink`, so a read after a write is never stale.
 */
export const getLatestReviewLinkForRender = cache(getLatestReviewLink);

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
         coalesce(c.slug, '') as client_slug,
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
  client_slug: string;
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
  clientSlug: string;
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
    clientSlug: row.client_slug,
    contactName: row.contact_name,
  };
}

// Approved calendars for the client that owns the contact. Scoped through
// command.client_users.client_id, so another client's links never match.
// Selects no ids, emails, minted_by or secrets: only what the archive renders.
// A link opens only the calendars approved by the time it was sent, plus its
// own, so an old or forwarded link never shows later plans.
export const APPROVED_ARCHIVE_SQL = `
  select pt.snapshot, v.responded_at
    from command.portal_tokens pt
    join command.review_verdicts v on v.portal_token_id = pt.id and v.verdict = 'approved'
    join command.client_users cu on cu.id = pt.client_user_id
   where pt.purpose = 'approval'
     and pt.artifact_kind = 'calendar'
     and cu.client_id = (select o.client_id from command.client_users o where o.id = $1)
     and (
       pt.id = $4
       or v.responded_at <= (select s.created_at from command.portal_tokens s where s.id = $4)
     )
   order by v.responded_at desc, pt.created_at desc, pt.id desc
   limit $2 offset $3`;

/**
 * Approved calendars per archive page. Each one renders a full calendar and has
 * its creative signed, so a client with years of approvals is paged instead of
 * rendering every calendar at once.
 */
export const ARCHIVE_PAGE_SIZE = 6;

export interface ArchivedCalendar {
  snapshot: CalendarSnapshot;
  approvedAt: string;
}

/**
 * Page `page` (1 based) of the approved calendars for the client behind
 * `client_user_id`, newest first, as seen through link `link_id`: only those
 * approved by the time that link was sent, plus its own calendar.
 */
export async function listApprovedCalendarsForContact(
  client_user_id: string,
  link_id: string,
  page = 1,
): Promise<{ calendars: ArchivedCalendar[]; hasOlder: boolean }> {
  const n = Number.isInteger(page) && page >= 1 ? page : 1;
  const rows = await q<{ snapshot: CalendarSnapshot; responded_at: Stamp }>(APPROVED_ARCHIVE_SQL, [
    client_user_id,
    ARCHIVE_PAGE_SIZE + 1,
    (n - 1) * ARCHIVE_PAGE_SIZE,
    link_id,
  ]);
  return {
    calendars: rows
      .slice(0, ARCHIVE_PAGE_SIZE)
      .map((r) => ({ snapshot: r.snapshot, approvedAt: iso(r.responded_at) as string })),
    hasOlder: rows.length > ARCHIVE_PAGE_SIZE,
  };
}

/** The archive page number from `?page=`. Anything but a whole number from 1 to 1000 is page 1. */
export function archivePage(value: string | string[] | undefined): number {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,3}$/.test(value)) return 1;
  const n = Number(value);
  return n <= 1000 ? n : 1;
}

/**
 * Everything the calendars overview needs, in five queries however many clients
 * and calendars there are. Months are bounded in SQL to what the view shows
 * (see `showInOverview`): monthly calendars in the view's months, campaigns
 * not yet ended (and, by default, starting by the end of next month), and any
 * calendar whose newest live review link is unanswered or answered with
 * changes requested. Post and posted counts are aggregated in SQL with the
 * same rules as `postedCounts`. The agency's own record is never loaded.
 */
export async function listOverviewInput(today: Date, view: OverviewView = 'all'): Promise<OverviewInput> {
  const clients = await q<OverviewInput['clients'][number]>(
    `select id, name, slug, service_lines
       from public.clients
      where archived = false and 'content' = any(service_lines) and slug <> $1
      order by lower(name)`,
    [AGENCY_CLIENT_SLUG],
  );
  const clientIds = clients.map((c) => c.id);
  if (clientIds.length === 0) {
    return { clients, months: [], counts: [], links: [], verdicts: [] };
  }

  // Chicago days, not the server's: Vercel runs in UTC.
  const win = overviewWindow(today, view);

  const months = await q<MonthRow>(
    `select m.id, m.client_id, m.month::text as month, m.cadence_override, m.status, m.kind, m.name,
            m.range_start::text as range_start, m.range_end::text as range_end,
            m.anchor_date::text as anchor_date, m.sent_at::text as sent_at, m.built_by,
            m.review_due_day, m.linear_warning
       from public.months m
      where m.client_id = any($1)
        and (
          (m.kind = 'monthly' and m.month >= $2::date and ($4::date is null or m.month <= $4::date))
          or (
            m.kind = 'campaign'
            and (m.range_end is null or m.range_end >= $3::date)
            and ($5::date is null or m.range_start is null or m.range_start <= $5::date)
          )
          or exists (
            select 1
              from (
                select t.id
                  from command.portal_tokens t
                 where t.purpose = 'approval'
                   and t.artifact_kind = 'calendar'
                   and t.artifact_id = m.id
                   and t.revoked_at is null
                 order by t.created_at desc
                 limit 1
              ) l
             cross join lateral (
               select coalesce(
                 (select v.verdict
                    from command.review_verdicts v
                   where v.portal_token_id = l.id
                   order by v.responded_at desc
                   limit 1),
                 'unanswered'
               ) as state
             ) s
             where s.state = 'unanswered'
                or (
                  s.state = 'changes_requested'
                  and (
                    $6::date is null
                    or (case when m.kind = 'campaign' then coalesce(m.range_end, m.month) else m.month end) >= $6::date
                  )
                )
          )
        )
      order by m.month`,
    [clientIds, win.thisMonth, win.today, win.lastMonth, win.campaignStartBy, win.sentBackSince],
  );
  const monthIds = months.map((m) => m.id);

  const [counts, linkRows] = await Promise.all([
    q<OverviewInput['counts'][number]>(
      `select p.month_id,
              count(*)::int as posts,
              (count(*) filter (where s.total > 0 and s.posted = s.total))::int as posted,
              (count(*) filter (where s.posted > 0 and s.posted < s.total))::int as partially
         from public.posts p
         left join lateral (
           select count(*) as total, count(pp.posted_at) as posted
             from public.post_platforms pp
            where pp.post_id = p.id
         ) s on true
        where p.month_id = any($1)
        group by p.month_id`,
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

  const verdictRows = await q<VerdictRow>(
    `select id, portal_token_id, verdict, responder_name, note, responded_at
       from command.review_verdicts
      where portal_token_id = any($1)`,
    [links.map((l) => l.id)],
  );

  return { clients, months, counts, links, verdicts: verdictRows.map(toReviewVerdict) };
}
