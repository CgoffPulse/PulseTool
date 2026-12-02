'use server';

// The one server action reachable from the public review page, and the only
// one in the app that runs without a signed-in user. It calls no requireUser():
// the review token in the URL is the whole authorization. Kept apart from
// review-actions.ts so that module's internal actions stay out of the public
// page's graph. Every refusal is a return value: production builds redact
// thrown messages. Nothing here logs the token or its hash.

import { headers } from 'next/headers';
import { tx } from '@/lib/db';
import { linkStatus } from './link-status';
import { NOT_ACTIVE_MESSAGE, UNAVAILABLE_MESSAGE } from './review-messages';
import { LATEST_VERDICT_SQL, RESOLVE_LINK_SQL, toReviewLink, toReviewVerdict } from './review-queries';
import { hashToken, isWellFormedToken } from './tokens';
import { ALREADY_ANSWERED_MESSAGE, canAcceptVerdict, validateVerdictSubmission } from './verdicts';

const HEADER_LIMIT = 512;

const LOCK_LINK_SQL = `
  select id
    from command.portal_tokens
   where token_hash = $1
     and purpose = 'approval'
     and artifact_kind = 'calendar'
     for update`;

function clip(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t.slice(0, HEADER_LIMIT) : null;
}

async function responderMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for')?.split(',')[0];
  return { ip: clip(forwarded) ?? clip(h.get('x-real-ip')), userAgent: clip(h.get('user-agent')) };
}

type Result = { ok: true } | { ok: false; reason: string };

export async function submitReviewVerdict(input: {
  token: string;
  verdict: string;
  responderName: string;
  note: string;
}): Promise<Result> {
  // Anyone can post to this action, so check the payload's shape before anything else.
  if (
    !input ||
    typeof input !== 'object' ||
    typeof input.token !== 'string' ||
    typeof input.verdict !== 'string' ||
    typeof input.responderName !== 'string' ||
    typeof input.note !== 'string' ||
    !isWellFormedToken(input.token)
  ) {
    return { ok: false, reason: NOT_ACTIVE_MESSAGE };
  }

  const tokenHash = hashToken(input.token);
  const { ip, userAgent } = await responderMeta();

  try {
    return await tx<Result>(async (c) => {
      // Lock the link first. Revoking or resending the calendar updates this
      // row, so it waits for us, or we wait for it and then read its outcome.
      const locked = await c.query(LOCK_LINK_SQL, [tokenHash]);
      if (locked.rowCount === 0) return { ok: false, reason: NOT_ACTIVE_MESSAGE };

      // Re-read under the lock, in fresh statements, and decide from that.
      const res = await c.query(RESOLVE_LINK_SQL, [tokenHash]);
      const row = res.rows[0];
      if (!row) return { ok: false, reason: NOT_ACTIVE_MESSAGE };
      const link = toReviewLink(row);
      const v = await c.query(LATEST_VERDICT_SQL, [link.id]);
      const verdict = v.rows[0] ? toReviewVerdict(v.rows[0]) : null;

      const status = linkStatus(link, verdict, row.has_newer_link === true, new Date());
      const accept = canAcceptVerdict(status);
      if (!accept.ok) return accept;
      const valid = validateVerdictSubmission(input);
      if (!valid.ok) return valid;

      await c.query(
        `insert into command.review_verdicts
           (portal_token_id, verdict, responder_name, note, responder_ip, responder_user_agent)
         values ($1, $2, $3, $4, $5, $6)`,
        [link.id, valid.value.verdict, valid.value.responderName, valid.value.note, ip, userAgent],
      );
      await c.query('update command.portal_tokens set consumed_at = now() where id = $1', [link.id]);
      if (valid.value.verdict === 'changes_requested') {
        // The calendar goes back to Pulse: clearing sent_at lets it be sent again.
        await c.query('update public.months set sent_at = null where id = $1', [link.artifact_id]);
      }
      return { ok: true };
    });
  } catch (err) {
    // Two answers can both pass the check before either commits; the unique key settles it.
    if ((err as { code?: string } | null)?.code === '23505') {
      return { ok: false, reason: ALREADY_ANSWERED_MESSAGE };
    }
    const message = err instanceof Error ? err.message.split(tokenHash).join('[redacted]') : 'unknown error';
    console.error('review verdict: could not record the answer:', message);
    return { ok: false, reason: UNAVAILABLE_MESSAGE };
  }
}
