import type { TripDay, TripStep } from '../types/trip';

/**
 * Parses a step's start time string (e.g. "09h30", "14:15", "9h", "Matin", "Soir")
 * into minutes from midnight for chronological sorting.
 */
export function parseStepStartMinutes(raw?: string): number {
  if (!raw) return 9999;
  const trimmed = raw.trim().toLowerCase();
  const hmMatch = trimmed.match(/^(\d{1,2})\s*[h:]\s*(\d{1,2})?/);
  if (hmMatch) {
    const h = Number(hmMatch[1]);
    const m = hmMatch[2] ? Number(hmMatch[2]) : 0;
    if (Number.isFinite(h) && h >= 0 && h <= 23 && Number.isFinite(m) && m >= 0 && m <= 59) {
      return h * 60 + m;
    }
  }
  const plainHour = trimmed.match(/^(\d{1,2})$/);
  if (plainHour) {
    const h = Number(plainHour[1]);
    if (Number.isFinite(h) && h >= 0 && h <= 23) return h * 60;
  }
  if (trimmed.includes('matin') || trimmed.includes('morning')) return 9 * 60;
  if (trimmed.includes('midi') || trimmed.includes('noon') || trimmed.includes('lunch')) return 12 * 60 + 30;
  if (trimmed.includes('après') || trimmed.includes('apres') || trimmed.includes('afternoon')) return 15 * 60;
  if (trimmed.includes('soir') || trimmed.includes('evening') || trimmed.includes('dinner')) return 19 * 60 + 30;
  return 9999;
}

/**
 * Inserts (or repositions) a step into its day's timeline in chronological order
 * based on `dayId` and `timeStart`, and normalizes sequential `order` values on that day.
 */
export function insertStepChronologically(
  allSteps: TripStep[],
  targetStep: TripStep
): TripStep[] {
  const otherSteps = allSteps.filter(
    (s) => s.dayId !== targetStep.dayId && s.id !== targetStep.id
  );
  const sameDay = allSteps
    .filter((s) => s.dayId === targetStep.dayId && s.id !== targetStep.id)
    .sort((a, b) => a.order - b.order);

  const targetMinutes = parseStepStartMinutes(targetStep.timeStart);
  let insertIdx = sameDay.length;
  for (let i = 0; i < sameDay.length; i += 1) {
    if (parseStepStartMinutes(sameDay[i].timeStart) > targetMinutes) {
      insertIdx = i;
      break;
    }
  }

  const reordered = [...sameDay];
  reordered.splice(insertIdx, 0, targetStep);
  const normalizedDay = reordered.map((step, idx) => ({
    ...step,
    order: idx + 1,
  }));

  return [...otherSteps, ...normalizedDay];
}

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

export type TripTimeStatus = 'ongoing' | 'upcoming' | 'past';

/**
 * Classifies a trip relative to today's date (YYYY-MM-DD):
 * - 'past' if endDate is strictly before today
 * - 'upcoming' if startDate is strictly after today
 * - 'ongoing' otherwise
 */
export function getTripTimeStatus(
  startDate?: string,
  endDate?: string,
  timezone?: string
): TripTimeStatus {
  const todayIso = getTodayIsoInTimezone(timezone);
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && todayIso > endDate) {
    return 'past';
  }
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && todayIso < startDate) {
    return 'upcoming';
  }
  return 'ongoing';
}
