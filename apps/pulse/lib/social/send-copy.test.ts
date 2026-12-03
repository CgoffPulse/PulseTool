import { describe, expect, it } from 'vitest';
import {
  LINK_ONCE_MESSAGE,
  RESEND_HINT,
  contactDisplayName,
  reviewSentLine,
  revokePrompt,
  revokedMessage,
} from './send-copy';

describe('contactDisplayName', () => {
  it('prefers the name, then the email', () => {
    expect(contactDisplayName({ name: ' Ana Lopez ', email: 'ana@x.com' })).toBe('Ana Lopez');
    expect(contactDisplayName({ name: '  ', email: 'ana@x.com' })).toBe('ana@x.com');
    expect(contactDisplayName(null)).toBe('the client contact');
  });
});

describe('reviewSentLine', () => {
  it('names the contact and the Central date the link went out', () => {
    // 02:00Z Dec 4 is still Dec 3 in Chicago.
    expect(reviewSentLine('Ana Lopez', '2026-12-04T02:00:00Z', null)).toBe('Sent to Ana Lopez on Dec 3, 2026.');
  });

  it('adds the answer, who gave it and when', () => {
    expect(
      reviewSentLine('Ana Lopez', '2026-12-03T15:00:00Z', {
        verdict: 'approved',
        responder_name: 'Ana Lopez',
        responded_at: '2026-12-04T16:00:00Z',
      }),
    ).toBe('Sent to Ana Lopez on Dec 3, 2026. Approved by Ana Lopez on Dec 4, 2026.');
    expect(
      reviewSentLine('Ana Lopez', '2026-12-03T15:00:00Z', {
        verdict: 'changes_requested',
        responder_name: 'Marco',
        responded_at: '2026-12-05T16:00:00Z',
      }),
    ).toBe('Sent to Ana Lopez on Dec 3, 2026. Changes requested by Marco on Dec 5, 2026.');
  });
});

describe('revokePrompt', () => {
  it('names who the link went to', () => {
    expect(revokePrompt('Ana Lopez')).toBe('Revoke the link sent to Ana Lopez? It stops working right away.');
  });
});

describe('send copy house style', () => {
  it('uses no em or en dashes', () => {
    for (const s of [LINK_ONCE_MESSAGE, RESEND_HINT, revokedMessage('draft'), revokePrompt('A')]) {
      expect(s).not.toMatch(/[–—]/);
    }
  });
});

describe('revokedMessage', () => {
  it('says draft when no answered link is left', () => {
    expect(revokedMessage('draft')).toBe('Link revoked. The calendar is back to draft.');
  });
  it('says changes requested when an older link holds that answer', () => {
    expect(revokedMessage('changes_requested')).toBe('Link revoked. The calendar is back to changes requested.');
  });
});
