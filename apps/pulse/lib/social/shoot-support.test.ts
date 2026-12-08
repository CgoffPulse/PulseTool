import { describe, expect, it } from 'vitest';
import { CAMPAIGN_SHOOT_NOTE, newPostAnchorDate, planningColumns, shootSupport, visibleShoots } from './shoot-support';

describe('shootSupport', () => {
  it('leaves monthly calendars exactly as they were', () => {
    expect(shootSupport('month')).toEqual({ allowShoots: true, note: null });
  });

  it('turns shoots off for a campaign and says why in house style', () => {
    const s = shootSupport('campaign');
    expect(s.allowShoots).toBe(false);
    expect(s.note).toBe('Shoots on campaign calendars are coming.');
    expect(CAMPAIGN_SHOOT_NOTE).not.toMatch(/[–—]/);
  });
});

describe('visibleShoots', () => {
  const shoots = [{ id: 's1', bundle_number: 1 }, { id: 's2', bundle_number: 2 }];

  it('returns every shoot for a month', () => {
    expect(visibleShoots('month', shoots)).toEqual(shoots);
  });

  it('returns none for a campaign, so no shot-list href or badge can be built', () => {
    expect(visibleShoots('campaign', shoots)).toEqual([]);
  });
});

describe('planningColumns', () => {
  it('keeps the Shoot column on a monthly calendar, between Platforms and Status', () => {
    expect(planningColumns(true)).toEqual([
      'Date', 'Time', 'Pillar', 'Type', 'Description / hook', 'Platforms', 'Shoot', 'Status',
    ]);
  });

  it('drops the Shoot column when shoots are not allowed', () => {
    expect(planningColumns(false)).toEqual([
      'Date', 'Time', 'Pillar', 'Type', 'Description / hook', 'Platforms', 'Status',
    ]);
  });
});

describe('newPostAnchorDate', () => {
  const campaign = { anchor_date: '2026-12-15', range_start: '2026-12-01' };

  it('uses the anchor date for a campaign', () => {
    expect(newPostAnchorDate('campaign', campaign)).toBe('2026-12-15');
  });

  it('falls back to range_start when a campaign has no anchor', () => {
    expect(newPostAnchorDate('campaign', { anchor_date: null, range_start: '2026-12-01' })).toBe('2026-12-01');
  });

  it('returns null when a campaign has neither, so the caller uses today', () => {
    expect(newPostAnchorDate('campaign', { anchor_date: null, range_start: null })).toBeNull();
  });

  it('returns null for a monthly calendar, which keeps its default of today', () => {
    expect(newPostAnchorDate('month', campaign)).toBeNull();
  });
});

describe('newPostAnchorDate with a range', () => {
  const camp = { anchor_date: '2027-01-16', range_start: '2027-01-12', range_end: '2027-01-15' };

  it('picks the first day in the range with no post', () => {
    expect(newPostAnchorDate('campaign', camp, [])).toBe('2027-01-12');
    expect(newPostAnchorDate('campaign', camp, ['2027-01-12', '2027-01-13'])).toBe('2027-01-14');
  });

  it('ignores posts outside the range', () => {
    expect(newPostAnchorDate('campaign', camp, ['2027-01-11', '2027-01-12'])).toBe('2027-01-13');
  });

  it('falls back to the anchor when every day has a post', () => {
    expect(
      newPostAnchorDate('campaign', camp, ['2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15']),
    ).toBe('2027-01-16');
  });

  it('crosses a month end', () => {
    const c = { anchor_date: '2027-01-31', range_start: '2027-01-31', range_end: '2027-02-02' };
    expect(newPostAnchorDate('campaign', c, ['2027-01-31'])).toBe('2027-02-01');
  });

  it('leaves a monthly calendar on its own default', () => {
    expect(newPostAnchorDate('month', camp, [])).toBeNull();
  });
});
