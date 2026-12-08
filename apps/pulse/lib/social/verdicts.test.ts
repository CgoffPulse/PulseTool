import { describe, expect, it } from 'vitest';
import { NOT_ACTIVE_MESSAGE, REVISED_MESSAGE } from './review-messages';
import { canAcceptVerdict, validateVerdictSubmission } from './verdicts';

describe('validateVerdictSubmission', () => {
  it('refuses a blank name', () => {
    expect(validateVerdictSubmission({ verdict: 'approved', responderName: '   ', note: '' }))
      .toEqual({ ok: false, reason: 'Please enter your name.' });
  });

  it('refuses a verdict other than approved or changes_requested', () => {
    for (const verdict of ['', 'APPROVED', 'rejected', 'approve']) {
      const out = validateVerdictSubmission({ verdict, responderName: 'Michelle', note: '' });
      expect(out.ok).toBe(false);
    }
  });

  it('requires a note on changes_requested', () => {
    expect(validateVerdictSubmission({ verdict: 'changes_requested', responderName: 'Michelle', note: '' }))
      .toEqual({ ok: false, reason: 'Please tell us what to change.' });
    expect(validateVerdictSubmission({ verdict: 'changes_requested', responderName: 'Michelle', note: '  \n ' }))
      .toEqual({ ok: false, reason: 'Please tell us what to change.' });
  });

  it('keeps a trimmed note on changes_requested', () => {
    expect(validateVerdictSubmission({ verdict: 'changes_requested', responderName: 'Michelle', note: ' Swap the 12th \n' }))
      .toEqual({ ok: true, value: { verdict: 'changes_requested', responderName: 'Michelle', note: 'Swap the 12th' } });
  });

  it('stores an empty note on an approval as null', () => {
    expect(validateVerdictSubmission({ verdict: 'approved', responderName: 'Michelle', note: '   ' }))
      .toEqual({ ok: true, value: { verdict: 'approved', responderName: 'Michelle', note: null } });
  });

  it('refuses an overlong name or note', () => {
    expect(validateVerdictSubmission({ verdict: 'approved', responderName: 'M'.repeat(201), note: '' }))
      .toEqual({ ok: false, reason: 'Please keep your name to 200 characters or fewer.' });
    expect(validateVerdictSubmission({ verdict: 'changes_requested', responderName: 'Michelle', note: 'x'.repeat(5001) }))
      .toEqual({ ok: false, reason: 'Please keep your note to 5000 characters or fewer.' });
  });

  it('trims the name', () => {
    expect(validateVerdictSubmission({ verdict: 'approved', responderName: '  Michelle Brock ', note: '' }))
      .toEqual({ ok: true, value: { verdict: 'approved', responderName: 'Michelle Brock', note: null } });
  });
});

describe('canAcceptVerdict', () => {
  it('accepts only an active link', () => {
    expect(canAcceptVerdict('active')).toEqual({ ok: true });
  });

  it('refuses an answered link', () => {
    expect(canAcceptVerdict('answered')).toEqual({ ok: false, reason: 'This calendar already has an answer.' });
  });

  it('refuses superseded, revoked and expired links', () => {
    expect(canAcceptVerdict('superseded')).toEqual({ ok: false, reason: REVISED_MESSAGE });
    expect(canAcceptVerdict('revoked')).toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
    expect(canAcceptVerdict('expired')).toEqual({ ok: false, reason: NOT_ACTIVE_MESSAGE });
  });
});
