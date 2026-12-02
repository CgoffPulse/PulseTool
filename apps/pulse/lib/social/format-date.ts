import { format, isValid, parseISO } from 'date-fns';

/**
 * A calendar day for display, the same on the server and in any browser.
 * A date-only value is used as written. A timestamp becomes its UTC calendar
 * day, so the machine time zone and locale cannot change the text between
 * render passes. Empty string when unparseable.
 */
export function formatDisplayDate(value: string): string {
  let day = value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const t = Date.parse(value);
    if (Number.isNaN(t)) return '';
    day = new Date(t).toISOString().slice(0, 10);
  }
  const d = parseISO(day);
  return isValid(d) ? format(d, 'MMM d, yyyy') : '';
}

/** A timestamp for display in a fixed pattern and a fixed zone (UTC), marked as such. */
export function formatDisplayDateTime(value: string): string {
  const t = Date.parse(value);
  if (Number.isNaN(t)) return '';
  const iso = new Date(t).toISOString();
  const d = parseISO(iso.slice(0, 10));
  return `${format(d, 'MMM d, yyyy')} ${iso.slice(11, 16)} UTC`;
}
