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
