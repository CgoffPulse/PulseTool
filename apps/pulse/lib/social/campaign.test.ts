import { describe, expect, it } from 'vitest';
import {
  anchorMonthStart,
  anchorShiftDays,
  shiftCampaign,
  validateCampaignInput, anchorMovePreview } from './campaign';

const POSTS = [
  { id: 'a', post_date: '2027-01-05' },
  { id: 'b', post_date: '2027-01-12' },
  { id: 'c', post_date: '2027-02-01' },
];

describe('shiftCampaign', () => {
  it('moves every post by the anchor delta and keeps the gaps', () => {
    const out = shiftCampaign(POSTS, '2027-01-05', '2027-01-14');
    expect(out).toEqual([
      { id: 'a', post_date: '2027-01-14' },
      { id: 'b', post_date: '2027-01-21' },
      { id: 'c', post_date: '2027-02-10' },
    ]);
  });

  it('shifts backward when the anchor moves earlier', () => {
    const out = shiftCampaign(POSTS, '2027-01-05', '2026-12-30');
    expect(out).toEqual([
      { id: 'a', post_date: '2026-12-30' },
      { id: 'b', post_date: '2027-01-06' },
      { id: 'c', post_date: '2027-01-26' },
    ]);
  });

  it('returns an empty array when the anchor has not moved', () => {
    expect(shiftCampaign(POSTS, '2027-01-05', '2027-01-05')).toEqual([]);
  });

  it('returns only id and post_date', () => {
    const out = shiftCampaign(
      [{ id: 'a', post_date: '2027-01-05', description: 'x', status: 'planned' } as { id: string; post_date: string }],
      '2027-01-05',
      '2027-01-06',
    );
    expect(Object.keys(out[0]).sort()).toEqual(['id', 'post_date']);
  });

  it('crosses a daylight saving change without drifting a day', () => {
    const out = shiftCampaign([{ id: 'a', post_date: '2027-03-13' }], '2027-03-13', '2027-03-15');
    expect(out).toEqual([{ id: 'a', post_date: '2027-03-15' }]);
  });
});

describe('anchorShiftDays', () => {
  it('counts calendar days, signed', () => {
    expect(anchorShiftDays('2027-01-05', '2027-01-14')).toBe(9);
    expect(anchorShiftDays('2027-01-05', '2026-12-30')).toBe(-6);
    expect(anchorShiftDays('2027-01-05', '2027-01-05')).toBe(0);
  });
});

describe('anchorMonthStart', () => {
  it('is the first day of the month of the range start', () => {
    expect(anchorMonthStart('2027-01-05')).toBe('2027-01-01');
    expect(anchorMonthStart('2026-12-30')).toBe('2026-12-01');
  });
});

describe('validateCampaignInput', () => {
  const ok = { name: 'Grand Opening', range_start: '2027-01-05', range_end: '2027-02-13', anchor_date: '2027-02-13' };

  it('accepts a complete campaign', () => {
    expect(validateCampaignInput(ok)).toBeNull();
  });

  it('refuses an empty or blank name', () => {
    expect(validateCampaignInput({ ...ok, name: '   ' })).toBe('Give the campaign a name.');
  });

  it('refuses an end before the start', () => {
    expect(validateCampaignInput({ ...ok, range_end: '2027-01-04' })).toBe('The end date cannot be before the start date.');
  });

  it('refuses an anchor outside the range', () => {
    expect(validateCampaignInput({ ...ok, anchor_date: '2027-02-14' })).toBe('The anchor date must fall inside the date range.');
    expect(validateCampaignInput({ ...ok, anchor_date: '2027-01-04' })).toBe('The anchor date must fall inside the date range.');
  });

  it('refuses malformed dates', () => {
    expect(validateCampaignInput({ ...ok, range_start: 'soon' })).toBe('Enter the start, end and anchor dates.');
  });

  it('allows a one day range anchored on that day', () => {
    expect(validateCampaignInput({ name: 'Pop up', range_start: '2027-03-01', range_end: '2027-03-01', anchor_date: '2027-03-01' })).toBeNull();
  });
});

describe('anchorMovePreview', () => {
  const base = { anchor: '2027-01-16', rangeStart: '2027-01-12', rangeEnd: '2027-02-08', postCount: 2 };

  it('says how many posts move, how far and where the range lands', () => {
    const p = anchorMovePreview({ ...base, newAnchor: '2027-01-23' });
    expect(p.days).toBe(7);
    expect(p.rangeStart).toBe('2027-01-19');
    expect(p.rangeEnd).toBe('2027-02-15');
    expect(p.text).toBe('Moves 2 posts and the range 7 days later: Jan 19 to Feb 15, 2027');
  });

  it('reads an earlier move and one post', () => {
    const p = anchorMovePreview({ ...base, postCount: 1, newAnchor: '2027-01-15' });
    expect(p.text).toBe('Moves 1 post and the range 1 day earlier: Jan 11 to Feb 7, 2027');
  });

  it('shows both years when the move crosses a year', () => {
    const p = anchorMovePreview({ ...base, postCount: 0, newAnchor: '2026-12-26' });
    expect(p.text).toBe('Moves the range 21 days earlier: Dec 22, 2026 to Jan 18, 2027');
  });
});
