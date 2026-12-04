import type { TripDay } from '../types/trip';

/**
 * Returns today's calendar date as YYYY-MM-DD in the trip's timezone
 * (falling back to the device's local timezone).
 */
export function getTodayIsoInTimezone(timezone?: string): string {
  const now = new Date();
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(now);
      const year = parts.find((p) => p.type === 'year')?.value;
      const month = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      if (year && month && day) {
        return `${year}-${month}-${day}`;
      }
    } catch {
      // Invalid IANA timezone — fall back to local date
    }
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Picks the default day to show when opening a trip:
 * - If today falls on one of the trip's days, open today's page.
 * - Otherwise (trip hasn't started yet, or has ended), open the first day.
 */
export function getDefaultDayIdForTrip(
  days: TripDay[],
  timezone?: string
): string {
  if (!days || days.length === 0) return '';
  const todayIso = getTodayIsoInTimezone(timezone);
  const todayMatch = days.find((d) => d.id === todayIso);
  if (todayMatch) return todayMatch.id;
  return days[0].id;
}
