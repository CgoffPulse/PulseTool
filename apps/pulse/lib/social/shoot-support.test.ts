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
