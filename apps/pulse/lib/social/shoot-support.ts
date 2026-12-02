export type CalendarMode = 'month' | 'campaign';

export const CAMPAIGN_SHOOT_NOTE = 'Shoots on campaign calendars are coming.';

/**
 * Campaigns are post only for now: shoot bundles, shot-list links and shoot
 * badges all resolve through the monthly calendar, which a campaign is not.
 */
export function shootSupport(mode: CalendarMode): { allowShoots: boolean; note: string | null } {
  return mode === 'campaign'
    ? { allowShoots: false, note: CAMPAIGN_SHOOT_NOTE }
    : { allowShoots: true, note: null };
}

/** The shoots a view may show or link to. Always empty for a campaign. */
export function visibleShoots<T>(mode: CalendarMode, shoots: T[]): T[] {
  return shootSupport(mode).allowShoots ? shoots : [];
}
