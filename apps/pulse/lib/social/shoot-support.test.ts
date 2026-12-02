import { describe, expect, it } from 'vitest';
import { CAMPAIGN_SHOOT_NOTE, shootSupport, visibleShoots } from './shoot-support';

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
