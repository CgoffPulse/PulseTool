import { format, isValid, parseISO } from 'date-fns';

const ZONE = 'America/Chicago';

/**
 * Internal date display, identical on the server and in any browser: a
 * timestamp is read in Pulse's own zone (America/Chicago), never the machine's.
 * A date-only value (yyyy-mm-dd) is used exactly as written, with no zone
 * conversion. Empty string when unparseable.
 */
export function formatDisplayDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = parseISO(value);
    return isValid(d) ? format(d, 'MMM d, yyyy') : '';
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(t));
}

/** A timestamp as "Dec 5, 2026, 7:30 PM CST", in Chicago, zone abbreviation included. */
export function formatDisplayDateTime(value: string): string {
  const t = Date.parse(value);
  if (Number.isNaN(t)) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
    .format(new Date(t))
    .replace(/[  ]/g, ' ');
}

/**
 * The calendar date in Chicago at `now`, as yyyy-mm-dd. Use it for "today"
 * on the server, which runs in UTC on Vercel: from 6pm Central the UTC date
 * is already tomorrow.
 */
export function chicagoToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The first day of the Chicago month at `now`, as yyyy-mm-01. */
export function chicagoMonthStart(now: Date): string {
  return `${chicagoToday(now).slice(0, 7)}-01`;
}
