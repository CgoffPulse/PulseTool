import { q, qOne } from '@/lib/db';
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
