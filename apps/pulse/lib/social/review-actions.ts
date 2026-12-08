'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { q, qOne, tx } from '@/lib/db';
import { requireUser } from '@/lib/session';
import {
  LATEST_LINK_SQL,
  LATEST_VERDICT_SQL,
  getLatestReviewLink,
  toReviewLink,
  toReviewVerdict,
} from './review-queries';
import { buildSnapshot, calendarLabel, calendarState, canSendForReview, type CalendarState } from './review';
import {
  commentAndRecord,
  sentComment,
  sentCommentWithoutUrl,
  verdictComment,
} from './linear';
import { listPostPlatforms, listPosts } from './queries';
import { snapshotRef } from './storage';
import { mintToken, reviewExpiry } from './tokens';
import type { ClientContact, MonthRow, Post } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function revalidateCalendar(client_slug: string, month_slug: string) {
  revalidatePath(`/clients/${client_slug}/months/${month_slug}/calendar`);
  revalidatePath(`/clients/${client_slug}/months/${month_slug}/planning`);
}

async function assetRefsFor(posts: Post[]): Promise<Record<string, string[]>> {
  const refs: Record<string, string[]> = {};
  const add = (postId: string, ref: string | null) => {
    if (!ref) return;
    const list = (refs[postId] ??= []);
    if (!list.includes(ref)) list.push(ref);
  };
  for (const p of posts) add(p.id, p.asset_url);
  if (posts.length > 0) {
    const rows = await q<{ post_id: string; provider: string; provider_ref: string }>(
      `select post_id, provider::text as provider, provider_ref
         from public.assets
        where post_id = any($1::uuid[])
        order by created_at`,
      [posts.map(p => p.id)],
    );
    for (const r of rows) add(r.post_id, snapshotRef(r));
  }
  return refs;
}

export type CreateContactResult =
  | { ok: true; contact: ClientContact }
  | { ok: false; reason: string };

export async function createClientContact(input: {
  client_id: string;
  name: string;
  email?: string;
}): Promise<CreateContactResult> {
  await requireUser();
  const name = input.name.trim();
  const email = input.email?.trim() ? input.email.trim() : null;
  if (!name) return { ok: false, reason: 'Add a name for the contact.' };
  if (email && !EMAIL.test(email)) {
    return { ok: false, reason: 'That email address does not look right.' };
  }
  if (!UUID.test(input.client_id)) return { ok: false, reason: 'Unknown client.' };
  const client = await qOne<{ id: string }>('select id from public.clients where id = $1', [
    input.client_id,
  ]);
  if (!client) return { ok: false, reason: 'Unknown client.' };
  let row: ClientContact | null;
  try {
    row = await qOne<ClientContact>(
      `insert into command.client_users (client_id, name, email)
       values ($1, $2, $3)
       returning id, client_id, name, email::text as email, archived`,
      [input.client_id, name, email],
    );
  } catch {
    return {
      ok: false,
      reason: 'Could not add that contact. Check whether they are already listed.',
    };
  }
  if (!row) return { ok: false, reason: 'Could not add that contact.' };
  return { ok: true, contact: row };
}

export async function sendForReview(input: {
  month_id: string;
  client_user_id: string;
  client_slug: string;
  month_slug: string;
}): Promise<{ ok: true; reviewUrl: string } | { ok: false; reason: string }> {
  const user = await requireUser();

  if (!UUID.test(input.month_id)) return { ok: false, reason: 'Calendar not found.' };
  if (!UUID.test(input.client_user_id)) return { ok: false, reason: 'Pick a client contact first.' };
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '');
  if (!appUrl) return { ok: false, reason: 'The app address is not configured.' };

  const month = await qOne<MonthRow>('select * from public.months where id = $1', [input.month_id]);
  if (!month) return { ok: false, reason: 'Calendar not found.' };

  const [posts, platforms] = await Promise.all([listPosts(month.id), listPostPlatforms(month.id)]);
  const latest = await getLatestReviewLink(month.id);
  const first = canSendForReview(posts, calendarState(latest?.link ?? null, latest?.verdict ?? null));
  if (!first.ok) return { ok: false, reason: first.reason };

  const now = new Date();
  const snapshot = buildSnapshot(month, posts, platforms, await assetRefsFor(posts), now);
  const { token, tokenHash } = mintToken();

  let refusal: string | null;
  try {
    refusal = await tx(async c => {
      // Serialise sends for this calendar, then check again under the lock.
      await c.query('select id from public.months where id = $1 for update', [month.id]);

      const contact = await c.query(
        `select 1 from command.client_users
          where id = $1 and client_id = $2 and archived = false`,
        [input.client_user_id, month.client_id],
      );
      if (contact.rowCount === 0) return 'That contact does not belong to this client.';

      const linkRes = await c.query(LATEST_LINK_SQL, [month.id]);
      let link = null;
      let verdict = null;
      if (linkRes.rows[0]) {
        link = toReviewLink(linkRes.rows[0]);
        const v = await c.query(LATEST_VERDICT_SQL, [link.id]);
        verdict = v.rows[0] ? toReviewVerdict(v.rows[0]) : null;
      }
      const again = canSendForReview(posts, calendarState(link, verdict));
      if (!again.ok) return again.reason;

      await c.query(
        `update command.portal_tokens
            set revoked_at = now()
          where purpose = 'approval'
            and artifact_kind = 'calendar'
            and artifact_id = $1
            and revoked_at is null`,
        [month.id],
      );
      await c.query(
        `insert into command.portal_tokens
           (client_user_id, token_hash, purpose, artifact_kind, artifact_id,
            snapshot, minted_by, built_by, expires_at)
         values ($1, $2, 'approval', 'calendar', $3, $4::jsonb, $5, $6, $7)`,
        [
          input.client_user_id,
          tokenHash,
          month.id,
          JSON.stringify(snapshot),
          user.email,
          month.built_by,
          reviewExpiry(now),
        ],
      );
      await c.query('update public.months set sent_at = $2 where id = $1', [month.id, now]);
      return null;
    });
  } catch (err) {
    // Never log the error object or the URL: only a short code.
    const code = (err as { code?: string } | null)?.code ?? 'unknown';
    console.error(`sendForReview failed (${code})`);
    return { ok: false, reason: 'Could not send this calendar for review. Nothing was changed.' };
  }
  if (refusal) return { ok: false, reason: refusal };

  // After the commit, never inside it, and after the response: the sender gets
  // the link without waiting on Linear. Nothing in the callback can throw out of
  // it; a Linear problem only leaves a warning on the calendar.
  const reviewUrl = `${appUrl}/review/${token}`;
  after(async () => {
    try {
      const [client, contact] = await Promise.all([
        qOne<{ name: string }>('select name from public.clients where id = $1', [month.client_id]),
        qOne<{ name: string | null }>('select name from command.client_users where id = $1', [
          input.client_user_id,
        ]),
      ]);
      if (client) {
        const label = calendarLabel(month);
        await commentAndRecord(month.id, {
          clientName: client.name,
          calendarLabel: label,
          body: sentComment({
            clientName: client.name,
            calendarLabel: label,
            contactName: contact?.name?.trim() || null,
            reviewUrl,
            mintedBy: user.email,
            mintedAt: now,
          }),
        });
        // Refresh the page so a new warning shows without a manual reload.
        revalidateCalendar(input.client_slug, input.month_slug);
      }
    } catch (err) {
      console.error('linear comment on send skipped:', err instanceof Error ? err.message : 'unknown error');
    }
  });

  revalidateCalendar(input.client_slug, input.month_slug);
  return { ok: true, reviewUrl };
}

/** Post the Linear comment again for the calendar's current state, and update its warning. */
export async function retryLinearComment(input: {
  month_id: string;
  client_slug: string;
  month_slug: string;
}): Promise<void> {
  await requireUser();
  if (!UUID.test(input.month_id)) throw new Error('Calendar not found.');
  const month = await qOne<MonthRow>('select * from public.months where id = $1', [input.month_id]);
  if (!month) throw new Error('Calendar not found.');
  const client = await qOne<{ name: string }>('select name from public.clients where id = $1', [
    month.client_id,
  ]);
  if (!client) throw new Error('Calendar not found.');

  const latest = await getLatestReviewLink(month.id);
  const label = calendarLabel(month);
  if (!latest) {
    // Nothing was sent, so there is nothing to tell Linear.
    await q('update public.months set linear_warning = null where id = $1', [month.id]);
  } else if (latest.verdict) {
    await commentAndRecord(month.id, {
      clientName: client.name,
      calendarLabel: label,
      body: verdictComment({
        clientName: client.name,
        calendarLabel: label,
        verdict: latest.verdict.verdict,
        responderName: latest.verdict.responder_name,
        note: latest.verdict.note,
        respondedAt: new Date(latest.verdict.responded_at),
      }),
    });
  } else {
    const contact = await qOne<{ name: string | null }>(
      'select name from command.client_users where id = $1',
      [latest.link.client_user_id],
    );
    await commentAndRecord(month.id, {
      clientName: client.name,
      calendarLabel: label,
      body: sentCommentWithoutUrl({
        clientName: client.name,
        calendarLabel: label,
        contactName: contact?.name?.trim() || null,
        mintedBy: latest.link.minted_by,
        mintedAt: new Date(latest.link.created_at),
      }),
    });
  }
  revalidateCalendar(input.client_slug, input.month_slug);
}

const REVOKE_ANSWERED_MESSAGE = 'The client already answered this calendar.';
const REVOKE_REVOKED_MESSAGE = 'That link was already revoked.';
const REVOKE_MISSING_MESSAGE = 'That link could not be found.';

/** `state` is what the calendar falls back to once the link is gone. */
export type RevokeResult = { ok: true; state: CalendarState } | { ok: false; reason: string };

const LOCK_REVOKE_LINK_SQL = `
  select id, revoked_at
    from command.portal_tokens
   where id = $1
     and purpose = 'approval'
     and artifact_kind = 'calendar'
     and artifact_id = $2
     for update`;

export async function revokeReviewLink(input: {
  link_id: string;
  month_id: string;
  client_slug: string;
  month_slug: string;
}): Promise<RevokeResult> {
  await requireUser();
  if (!UUID.test(input.link_id) || !UUID.test(input.month_id)) {
    return { ok: false, reason: REVOKE_MISSING_MESSAGE };
  }
  let result: RevokeResult;
  try {
    result = await tx(async c => {
      // Lock the link first. A client answering locks the same row, so either
      // their answer commits before we look, or we finish before they start.
      const locked = await c.query(LOCK_REVOKE_LINK_SQL, [input.link_id, input.month_id]);
      const row = locked.rows[0] as { revoked_at: unknown } | undefined;
      if (!row) return { ok: false as const, reason: REVOKE_MISSING_MESSAGE };

      // A fresh statement under the lock, so it sees any answer that committed while we waited.
      const answered = await c.query(
        'select 1 from command.review_verdicts where portal_token_id = $1 limit 1',
        [input.link_id],
      );
      if ((answered.rowCount ?? 0) > 0) return { ok: false as const, reason: REVOKE_ANSWERED_MESSAGE };
      if (row.revoked_at !== null) return { ok: false as const, reason: REVOKE_REVOKED_MESSAGE };

      await c.query('update command.portal_tokens set revoked_at = now() where id = $1', [
        input.link_id,
      ]);
      // The state the calendar falls back to: an older live link may still
      // hold an answer, so it is not always draft.
      const latest = await c.query(LATEST_LINK_SQL, [input.month_id]);
      const link = latest.rows[0] ? toReviewLink(latest.rows[0]) : null;
      const v = link ? await c.query(LATEST_VERDICT_SQL, [link.id]) : null;
      const verdict = v?.rows[0] ? toReviewVerdict(v.rows[0]) : null;
      return { ok: true as const, state: calendarState(link, verdict) };
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code ?? 'unknown';
    console.error(`revokeReviewLink failed (${code})`);
    return { ok: false, reason: 'Could not revoke that link. Nothing was changed.' };
  }
  revalidateCalendar(input.client_slug, input.month_slug);
  return result;
}
