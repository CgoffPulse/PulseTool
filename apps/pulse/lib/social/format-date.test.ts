import { describe, expect, it } from 'vitest';
import { formatDisplayDate, formatDisplayDateTime } from './format-date';

describe('formatDisplayDate', () => {
  it('formats a date-only value in a fixed pattern', () => {
    expect(formatDisplayDate('2026-12-05')).toBe('Dec 5, 2026');
  });

  it('takes the UTC calendar day of an ISO timestamp, whatever the machine zone', () => {
    expect(formatDisplayDate('2026-12-05T23:30:00.000Z')).toBe('Dec 5, 2026');
    expect(formatDisplayDate('2026-12-06T00:15:00+00:00')).toBe('Dec 6, 2026');
  });

  it('returns an empty string for an unparseable value', () => {
    expect(formatDisplayDate('not a date')).toBe('');
  });
});

describe('formatDisplayDateTime', () => {
  it('formats a timestamp in UTC with the zone named', () => {
    expect(formatDisplayDateTime('2026-12-05T23:30:00.000Z')).toBe('Dec 5, 2026 23:30 UTC');
  });

  it('returns an empty string for an unparseable value', () => {
    expect(formatDisplayDateTime('nope')).toBe('');
  });
});
