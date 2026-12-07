import { describe, expect, it } from 'vitest';
import { chicagoToday } from './format-date';
import { DEFAULT_REVIEW_DUE_DAY, sendByCopy, sendByDate, sendByLabel, sendStatus } from './send-by';

const monthly = (month: string, review_due_day = DEFAULT_REVIEW_DUE_DAY) => ({
  kind: 'monthly' as const,
  month,
  review_due_day,
});

describe('sendByDate', () => {
  it('is the due day of the month before', () => {
    expect(sendByDate(monthly('2026-12-01'))).toBe('2026-11-20');
    expect(sendByDate(monthly('2027-03-01', 5))).toBe('2027-02-05');
  });

  it('falls back to the default day for a missing or zero day, and clamps a large one', () => {
    expect(sendByDate(monthly('2026-12-01', 0))).toBe('2026-11-20');
    expect(sendByDate({ ...monthly('2026-12-01'), review_due_day: undefined as unknown as number })).toBe('2026-11-20');
    expect(sendByDate(monthly('2026-12-01', 99))).toBe('2026-11-30');
  });

  it('crosses the year for January', () => {
    expect(sendByDate(monthly('2027-01-01'))).toBe('2026-12-20');
  });

  it('clamps a due day past the end of the month before', () => {
    // November has 30 days.
    expect(sendByDate(monthly('2026-12-01', 31))).toBe('2026-11-30');
    // February 2027 has 28.
    expect(sendByDate(monthly('2027-03-01', 30))).toBe('2027-02-28');
    // February 2028 has 29.
    expect(sendByDate(monthly('2028-03-01', 31))).toBe('2028-02-29');
  });

  it('gives a campaign no send-by date', () => {
    expect(sendByDate({ kind: 'campaign', month: '2026-12-01', review_due_day: 20 })).toBeNull();
  });
});

describe('sendStatus', () => {
  // 2026-12-08 03:00 UTC is still Dec 7 in Chicago.
  const chicagoDec7 = chicagoToday(new Date(Date.UTC(2026, 11, 8, 3, 0, 0)));

  it('reads today in Chicago', () => {
    expect(chicagoDec7).toBe('2026-12-07');
  });

  it('is late the day after the send-by date', () => {
    expect(sendStatus('draft', '2026-12-06', chicagoDec7)).toBe('late');
    expect(sendStatus('changes_requested', '2026-11-20', chicagoDec7)).toBe('late');
  });

  it('is due soon from the day itself to three days ahead', () => {
    expect(sendStatus('draft', '2026-12-07', chicagoDec7)).toBe('due_soon');
    expect(sendStatus('draft', '2026-12-10', chicagoDec7)).toBe('due_soon');
  });

  it('is on track further out', () => {
    expect(sendStatus('draft', '2026-12-11', chicagoDec7)).toBe('on_track');
    expect(sendStatus('changes_requested', '2026-12-20', chicagoDec7)).toBe('on_track');
  });

  it('is null with the client, approved or without a send-by date', () => {
    expect(sendStatus('sent_for_review', '2026-11-20', chicagoDec7)).toBeNull();
    expect(sendStatus('approved', '2026-11-20', chicagoDec7)).toBeNull();
    expect(sendStatus('draft', null, chicagoDec7)).toBeNull();
  });
});

describe('sendByLabel', () => {
  it('is month and day inside the current year', () => {
    expect(sendByLabel('2026-11-20', '2026-12-07')).toBe('Nov 20');
    expect(sendByLabel('2026-12-05', '2026-12-07')).toBe('Dec 5');
  });

  it('adds the year outside the current year', () => {
    expect(sendByLabel('2025-10-20', '2026-12-07')).toBe('Oct 20, 2025');
    expect(sendByLabel('2026-12-20', '2027-01-02')).toBe('Dec 20, 2026');
  });
});

describe('sendByCopy', () => {
  const today = '2026-12-07';

  it('says send for a draft', () => {
    expect(sendByCopy('draft', '2026-12-20', today)).toEqual({
      status: 'on_track',
      short: 'Send by Dec 20',
      panel: 'Send to the client by Dec 20.',
    });
    expect(sendByCopy('draft', '2026-11-20', today)).toEqual({
      status: 'late',
      short: 'Late to send, due Nov 20',
      panel: 'Send to the client by Nov 20. This calendar is late.',
    });
  });

  it('says resend for a calendar sent back with changes', () => {
    expect(sendByCopy('changes_requested', '2026-12-09', today)).toEqual({
      status: 'due_soon',
      short: 'Resend by Dec 9',
      panel: 'Resend to the client by Dec 9.',
    });
    expect(sendByCopy('changes_requested', '2026-11-20', today)).toEqual({
      status: 'late',
      short: 'Late to resend, due Nov 20',
      panel: 'Resend to the client by Nov 20. This calendar is late.',
    });
  });

  it('adds the year to a date from another year', () => {
    expect(sendByCopy('changes_requested', '2025-10-20', today)?.short).toBe('Late to resend, due Oct 20, 2025');
  });

  it('is null with the client, approved or for a campaign', () => {
    expect(sendByCopy('sent_for_review', '2026-11-20', today)).toBeNull();
    expect(sendByCopy('approved', '2026-11-20', today)).toBeNull();
    expect(sendByCopy('draft', null, today)).toBeNull();
  });
});
