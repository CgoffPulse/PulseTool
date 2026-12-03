import { formatDisplayDate } from './format-date';
import type { Verdict } from './types';

// Internal copy for the Client review panel on a calendar page. Pure strings,
// safe in a client component. Dates read in Central time.

export const LINK_ONCE_MESSAGE = 'Copy this link now. For security it is shown only once.';
export const RESEND_HINT = 'Need the link again? Resend makes a new link and retires this one.';
export const REVOKED_MESSAGE = 'Link revoked. The calendar is back to draft.';

/** A contact's name, else their email, else a neutral stand in. */
export function contactDisplayName(c: { name: string | null; email: string | null } | null): string {
  return c?.name?.trim() || c?.email?.trim() || 'the client contact';
}

/**
 * Who the newest link went to and when, and the answer once there is one:
 * "Sent to Ana Lopez on Dec 3, 2026." or
 * "Sent to Ana Lopez on Dec 3, 2026. Approved by Ana Lopez on Dec 4, 2026."
 */
export function reviewSentLine(
  contactName: string,
  sentAt: string,
  verdict: { verdict: Verdict; responder_name: string; responded_at: string } | null,
): string {
  const sent = `Sent to ${contactName} on ${formatDisplayDate(sentAt)}.`;
  if (!verdict) return sent;
  const answer = verdict.verdict === 'approved' ? 'Approved' : 'Changes requested';
  const who = verdict.responder_name.trim();
  return `${sent} ${answer}${who ? ` by ${who}` : ''} on ${formatDisplayDate(verdict.responded_at)}.`;
}

/** The question asked before a live link is revoked. */
export function revokePrompt(contactName: string): string {
  return `Revoke the link sent to ${contactName}? It stops working right away.`;
}
