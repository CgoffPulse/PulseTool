// Pure rules for a client's answer on a review link. No database access, so the
// public verdict action and its tests share exactly the same decisions.
import type { LinkStatus } from './link-status';
import { NOT_ACTIVE_MESSAGE, REVISED_MESSAGE } from './review-messages';
import type { Verdict } from './types';

export const ALREADY_ANSWERED_MESSAGE = 'This calendar already has an answer.';
export const NAME_REQUIRED_MESSAGE = 'Please enter your name.';
export const NOTE_REQUIRED_MESSAGE = 'Please tell us what to change.';
export const UNKNOWN_VERDICT_MESSAGE = 'Please choose Approve or Request changes.';

export const MAX_NAME_LENGTH = 200;
export const MAX_NOTE_LENGTH = 5000;
const NAME_TOO_LONG_MESSAGE = `Please keep your name to ${MAX_NAME_LENGTH} characters or fewer.`;
const NOTE_TOO_LONG_MESSAGE = `Please keep your note to ${MAX_NOTE_LENGTH} characters or fewer.`;

const VERDICTS: readonly Verdict[] = ['approved', 'changes_requested'];

export function validateVerdictSubmission(input: {
  verdict: string;
  responderName: string;
  note: string;
}):
  | { ok: true; value: { verdict: Verdict; responderName: string; note: string | null } }
  | { ok: false; reason: string } {
  if (!(VERDICTS as readonly string[]).includes(input.verdict)) {
    return { ok: false, reason: UNKNOWN_VERDICT_MESSAGE };
  }
  const verdict = input.verdict as Verdict;
  const responderName = input.responderName.trim();
  if (!responderName) return { ok: false, reason: NAME_REQUIRED_MESSAGE };
  if (responderName.length > MAX_NAME_LENGTH) return { ok: false, reason: NAME_TOO_LONG_MESSAGE };
  const note = input.note.trim();
  if (note.length > MAX_NOTE_LENGTH) return { ok: false, reason: NOTE_TOO_LONG_MESSAGE };
  if (verdict === 'changes_requested' && !note) return { ok: false, reason: NOTE_REQUIRED_MESSAGE };
  return { ok: true, value: { verdict, responderName, note: note || null } };
}

/** Only an active link takes an answer. */
export function canAcceptVerdict(status: LinkStatus): { ok: true } | { ok: false; reason: string } {
  switch (status) {
    case 'active':
      return { ok: true };
    case 'answered':
      return { ok: false, reason: ALREADY_ANSWERED_MESSAGE };
    case 'superseded':
      return { ok: false, reason: REVISED_MESSAGE };
    case 'revoked':
    case 'expired':
      return { ok: false, reason: NOT_ACTIVE_MESSAGE };
  }
}
