import { describe, expect, it } from 'vitest';
import { linkStatus } from './link-status';
import type { ReviewVerdict } from './types';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const FRESH = { revoked_at: null, expires_at: '2027-03-01T00:00:00.000Z' };
const REVOKED = { revoked_at: '2026-12-05T00:00:00.000Z', expires_at: '2027-03-01T00:00:00.000Z' };
const EXPIRED = { revoked_at: null, expires_at: '2026-12-10T11:59:00.000Z' };

function verdict(v: ReviewVerdict['verdict']): ReviewVerdict {
  return {
    id: 'v1',
    portal_token_id: 't1',
    verdict: v,
    responder_name: 'Michelle',
    note: v === 'changes_requested' ? 'Swap the 12th' : null,
    responded_at: '2026-12-04T00:00:00.000Z',
  };
}

describe('linkStatus', () => {
  it('is active for a fresh unanswered link', () => {
    expect(linkStatus(FRESH, null, false, NOW)).toBe('active');
  });

  it('is superseded whenever a newer link exists, even if this one was answered with changes requested', () => {
    // the client opens the old link after Pulse resent a revision: they see the revised message, not their old answer
    expect(linkStatus(FRESH, verdict('changes_requested'), true, NOW)).toBe('superseded');
    expect(linkStatus(REVOKED, verdict('changes_requested'), true, NOW)).toBe('superseded');
    expect(linkStatus(EXPIRED, null, true, NOW)).toBe('superseded');
    expect(linkStatus(FRESH, null, true, NOW)).toBe('superseded');
  });

  it('is answered when a verdict exists and no newer link does', () => {
    expect(linkStatus(FRESH, verdict('approved'), false, NOW)).toBe('answered');
    expect(linkStatus(FRESH, verdict('changes_requested'), false, NOW)).toBe('answered');
    // an answer stays visible after the link's own expiry
    expect(linkStatus(EXPIRED, verdict('approved'), false, NOW)).toBe('answered');
  });

  it('is revoked when revoked with no newer link', () => {
    expect(linkStatus(REVOKED, null, false, NOW)).toBe('revoked');
    // revocation hides content even if the link was answered
    expect(linkStatus(REVOKED, verdict('approved'), false, NOW)).toBe('revoked');
  });

  it('is expired after expires_at with no verdict', () => {
    expect(linkStatus(EXPIRED, null, false, NOW)).toBe('expired');
    expect(linkStatus({ revoked_at: null, expires_at: NOW.toISOString() }, null, false, NOW)).toBe(
      'expired',
    );
  });
});
