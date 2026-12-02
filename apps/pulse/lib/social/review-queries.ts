import { q, qOne } from '@/lib/db';
import { hashToken, isWellFormedToken } from './tokens';
import type { CalendarSnapshot, ClientContact, ReviewLink, ReviewVerdict } from './types';

// Neither `token` nor `token_hash` is ever selected here. They must not reach a component.
export const LATEST_LINK_SQL = `
  select id, client_user_id, artifact_id, snapshot, minted_by, built_by,
         expires_at, consumed_at, revoked_at, created_at
    from command.portal_tokens
   where purpose = 'approval'
     and artifact_kind = 'calendar'
     and artifact_id = $1
     and revoked_at is null
   order by created_at desc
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
