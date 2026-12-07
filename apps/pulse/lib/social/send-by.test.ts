import { describe, expect, it } from 'vitest';
import { chicagoToday } from './format-date';
import { DEFAULT_REVIEW_DUE_DAY, sendByDate, sendByLabel, sendStatus } from './send-by';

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
  it('is month and day', () => {
    expect(sendByLabel('2026-11-20')).toBe('Nov 20');
    expect(sendByLabel('2026-12-05')).toBe('Dec 5');
  });
});
