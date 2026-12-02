import { afterEach, describe, expect, it } from 'vitest';
import { formatDisplayDate, formatDisplayDateTime } from './format-date';

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('formatDisplayDate', () => {
  it('formats a date-only value as written', () => {
    expect(formatDisplayDate('2026-12-05')).toBe('Dec 5, 2026');
  });

  it('renders a date-only value the same whatever the machine zone', () => {
    for (const tz of ['Asia/Tokyo', 'America/Los_Angeles']) {
      process.env.TZ = tz;
      expect(formatDisplayDate('2026-12-05')).toBe('Dec 5, 2026');
    }
  });

  it('reads a timestamp in Chicago: 01:30Z on Dec 6 is still Dec 5 there', () => {
    expect(formatDisplayDate('2026-12-06T01:30:00Z')).toBe('Dec 5, 2026');
  });

  it('gives the same Chicago day whatever the machine zone', () => {
    for (const tz of ['Asia/Tokyo', 'America/Los_Angeles']) {
      process.env.TZ = tz;
      expect(formatDisplayDate('2026-12-06T01:30:00Z')).toBe('Dec 5, 2026');
    }
  });

  it('returns an empty string for an unparseable value', () => {
    expect(formatDisplayDate('not a date')).toBe('');
  });
});

describe('formatDisplayDateTime', () => {
  it('shows a winter timestamp in CST', () => {
    expect(formatDisplayDateTime('2026-12-06T01:30:00Z')).toBe('Dec 5, 2026, 7:30 PM CST');
  });

  it('shows a summer timestamp in CDT', () => {
    expect(formatDisplayDateTime('2026-07-04T18:05:00Z')).toBe('Jul 4, 2026, 1:05 PM CDT');
  });

  it('does not depend on the machine zone', () => {
    process.env.TZ = 'Asia/Tokyo';
    expect(formatDisplayDateTime('2026-12-06T01:30:00Z')).toBe('Dec 5, 2026, 7:30 PM CST');
  });

  it('returns an empty string for an unparseable value', () => {
    expect(formatDisplayDateTime('nope')).toBe('');
  });
});
