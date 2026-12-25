import type { TripDay } from '../types/trip';
import { getTodayIsoInTimezone } from '../utils/tripDay';

export type WeatherKind =
  | 'sun'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'storm';

export interface DayWeather {
  dayId: string;
  kind: WeatherKind;
  minC: number;
  maxC: number;
  rainPct: number;
  precipMm?: number;
  isForecast: boolean;
  isObserved?: boolean;
  updatedAt?: string;
}

export interface WeatherTripMeta {
  lat: number;
  lng: number;
  timezone: string;
  isLondonDefault?: boolean;
}

export const WEATHER_TTL_MS = 2 * 60 * 60 * 1000;

export function getWeatherStorageKey(tripId: string): string {
  return `carnet-de-voyage:weather:v4:${tripId || 'default'}`;
}

const VALID_KINDS: ReadonlySet<WeatherKind> = new Set([
  'sun',
  'partly_cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'storm',
]);

interface WeatherCachePayload {
  fetchedAt: number;
  forecasts: Record<string, DayWeather>;
}

interface OpenMeteoDailyResponse {
  daily?: {
    time?: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    precipitation_probability_max?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
  };
}

const LONDON_SEASONAL_DEFAULTS: Record<string, DayWeather> = {
  '2026-12-22': {
    dayId: '2026-12-22',
    kind: 'partly_cloudy',
    minC: 4,
    maxC: 9,
    rainPct: 25,
    isForecast: false,
  },
  '2026-12-23': {
    dayId: '2026-12-23',
    kind: 'cloudy',
    minC: 5,
    maxC: 9,
    rainPct: 35,
    isForecast: false,
  },
  '2026-12-24': {
    dayId: '2026-12-24',
    kind: 'drizzle',
    minC: 4,
    maxC: 8,
    rainPct: 45,
    isForecast: false,
  },
  '2026-12-25': {
    dayId: '2026-12-25',
    kind: 'partly_cloudy',
    minC: 4,
    maxC: 9,
    rainPct: 20,
    isForecast: false,
  },
  '2026-12-26': {
    dayId: '2026-12-26',
    kind: 'cloudy',
    minC: 5,
    maxC: 9,
    rainPct: 35,
    isForecast: false,
  },
  '2026-12-27': {
    dayId: '2026-12-27',
    kind: 'partly_cloudy',
    minC: 5,
    maxC: 10,
    rainPct: 25,
    isForecast: false,
  },
  '2026-12-28': {
    dayId: '2026-12-28',
    kind: 'drizzle',
    minC: 4,
    maxC: 8,
    rainPct: 40,
    isForecast: false,
  },
  '2026-12-29': {
    dayId: '2026-12-29',
    kind: 'cloudy',
    minC: 4,
    maxC: 9,
    rainPct: 30,
    isForecast: false,
  },
  '2026-12-30': {
    dayId: '2026-12-30',
    kind: 'partly_cloudy',
    minC: 5,
    maxC: 9,
    rainPct: 25,
    isForecast: false,
  },
  '2026-12-31': {
    dayId: '2026-12-31',
    kind: 'cloudy',
    minC: 4,
    maxC: 8,
    rainPct: 35,
    isForecast: false,
  },
  '2027-01-01': {
    dayId: '2027-01-01',
    kind: 'drizzle',
    minC: 4,
    maxC: 8,
    rainPct: 40,
    isForecast: false,
  },
};

export function mapWmoToKind(code: number): WeatherKind {
  if (code === 0) return 'sun';
  if (code === 1 || code === 2) return 'partly_cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code === 95 || code === 96 || code === 99) return 'storm';
  return 'cloudy';
}

export function getDefaultSeasonalWeather(
  days: TripDay[],
  meta: WeatherTripMeta
): Record<string, DayWeather> {
  if (!meta.isLondonDefault) {
    return {};
  }
  const result: Record<string, DayWeather> = {};
  for (const day of days) {
    const preset = LONDON_SEASONAL_DEFAULTS[day.id];
    result[day.id] = preset
      ? { ...preset }
      : {
          dayId: day.id,
          kind: 'cloudy',
          minC: 4,
          maxC: 9,
          rainPct: 30,
          isForecast: false,
        };
  }
  return result;
}

function isValidDayWeather(
  value: unknown,
  validDayIds: ReadonlySet<string>
): value is DayWeather {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DayWeather>;
  return (
    typeof candidate.dayId === 'string' &&
    validDayIds.has(candidate.dayId) &&
    typeof candidate.kind === 'string' &&
    VALID_KINDS.has(candidate.kind as WeatherKind) &&
    typeof candidate.minC === 'number' &&
    Number.isFinite(candidate.minC) &&
    typeof candidate.maxC === 'number' &&
    Number.isFinite(candidate.maxC) &&
    typeof candidate.rainPct === 'number' &&
    Number.isFinite(candidate.rainPct) &&
    typeof candidate.isForecast === 'boolean'
  );
}

function readWeatherCache(
  tripId: string,
  validDayIds: ReadonlySet<string>
): WeatherCachePayload | null {
  try {
    const raw = window.localStorage.getItem(getWeatherStorageKey(tripId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WeatherCachePayload>;
    if (
      typeof parsed.fetchedAt !== 'number' ||
      !Number.isFinite(parsed.fetchedAt) ||
      !parsed.forecasts ||
      typeof parsed.forecasts !== 'object'
    ) {
      return null;
    }
    const forecasts: Record<string, DayWeather> = {};
    for (const [dayId, entry] of Object.entries(parsed.forecasts)) {
      if (isValidDayWeather(entry, validDayIds) && entry.dayId === dayId) {
        forecasts[dayId] = entry;
      }
    }
    return { fetchedAt: parsed.fetchedAt, forecasts };
  } catch {
    return null;
  }
}

function writeWeatherCache(tripId: string, payload: WeatherCachePayload): void {
  try {
    window.localStorage.setItem(
      getWeatherStorageKey(tripId),
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export function isWeatherCacheStale(
  tripId: string,
  days: TripDay[],
  now = Date.now()
): boolean {
  const validDayIds = new Set(days.map((d) => d.id));
  const cache = readWeatherCache(tripId, validDayIds);
  if (!cache) return true;
  return now - cache.fetchedAt >= WEATHER_TTL_MS;
}

export function loadCachedOrSeasonalWeather(
  tripId: string,
  days: TripDay[],
  meta: WeatherTripMeta
): Record<string, DayWeather> {
  const validDayIds = new Set(days.map((d) => d.id));
  const merged = getDefaultSeasonalWeather(days, meta);
  const cache = readWeatherCache(tripId, validDayIds);
  if (cache) {
    for (const [dayId, entry] of Object.entries(cache.forecasts)) {
      if (validDayIds.has(dayId)) {
        merged[dayId] = entry;
      }
    }
  }
  return merged;
}

function diffCalendarDays(earlierIso: string, laterIso: string): number {
  const a = Date.parse(`${earlierIso}T00:00:00Z`);
  const b = Date.parse(`${laterIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function parseOpenMeteoDailyInto(
  daily: NonNullable<OpenMeteoDailyResponse['daily']>,
  validDayIds: ReadonlySet<string>,
  todayIso: string,
  updatedAt: string,
  target: Record<string, DayWeather>
): void {
  if (!Array.isArray(daily.time)) return;

  daily.time.forEach((dayId, idx) => {
    if (!validDayIds.has(dayId)) return;

    const rawCode = daily.weather_code?.[idx];
    const rawMin = daily.temperature_2m_min?.[idx];
    const rawMax = daily.temperature_2m_max?.[idx];
    const rawRain = daily.precipitation_probability_max?.[idx];
    const rawPrecipSum = daily.precipitation_sum?.[idx];

    if (
      typeof rawCode !== 'number' ||
      typeof rawMin !== 'number' ||
      typeof rawMax !== 'number'
    ) {
      return;
    }

    const isPastDay = dayId < todayIso;
    const precipMm =
      typeof rawPrecipSum === 'number' && Number.isFinite(rawPrecipSum)
        ? Math.max(0, Math.round(rawPrecipSum * 10) / 10)
        : undefined;
    const rainPct =
      typeof rawRain === 'number' && Number.isFinite(rawRain)
        ? Math.max(0, Math.min(100, Math.round(rawRain)))
        : typeof precipMm === 'number' && precipMm > 0
          ? 100
          : 0;

    target[dayId] = {
      dayId,
      kind: mapWmoToKind(rawCode),
      minC: Math.round(rawMin),
      maxC: Math.round(rawMax),
      rainPct,
      precipMm,
      isForecast: !isPastDay,
      isObserved: isPastDay,
      updatedAt,
    };
  });
}

export async function fetchOpenMeteoWeather(
  tripId: string,
  days: TripDay[],
  meta: WeatherTripMeta,
  signal?: AbortSignal
): Promise<Record<string, DayWeather> | null> {
  if (!Number.isFinite(meta.lat) || !Number.isFinite(meta.lng)) {
    return null;
  }

  const validDayIds = new Set(days.map((d) => d.id));
  const tz = meta.timezone?.trim() || 'auto';
  const todayIso = getTodayIsoInTimezone(meta.timezone);
  const updatedAt = new Date().toISOString();
  const forecasts: Record<string, DayWeather> = {};

  const pastDayIds = days
    .map((d) => d.id)
    .filter((id) => id < todayIso)
    .sort();
  const hasFutureOrToday = days.some((d) => d.id >= todayIso);

  // Recent past days (<= 92 days ago) can be fetched directly via past_days on /v1/forecast
  const recentPastDays = pastDayIds
    .map((id) => diffCalendarDays(id, todayIso))
    .filter((delta) => delta >= 1 && delta <= 92);
  const maxRecentPast =
    recentPastDays.length > 0 ? Math.min(92, Math.max(...recentPastDays)) : 0;

  let anySuccess = false;

  // 1. Forecast API (today + up to 16 days ahead + recent past days up to 92 days ago)
  if (hasFutureOrToday || maxRecentPast > 0) {
    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      String(meta.lat)
    )}&longitude=${encodeURIComponent(
      String(meta.lng)
    )}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&timezone=${encodeURIComponent(
      tz
    )}&forecast_days=16${maxRecentPast > 0 ? `&past_days=${maxRecentPast}` : ''}`;

    try {
      const response = await fetch(forecastUrl, { method: 'GET', signal });
      if (response.ok) {
        const data = (await response.json()) as OpenMeteoDailyResponse;
        if (data.daily) {
          parseOpenMeteoDailyInto(
            data.daily,
            validDayIds,
            todayIso,
            updatedAt,
            forecasts
          );
          anySuccess = true;
        }
      }
    } catch {
      // Continue to archive fallback if applicable
    }
  }

  // 2. Archive API for any past days still missing (e.g. trips older than 92 days)
  const missingPastIds = pastDayIds.filter((id) => !forecasts[id]);
  if (missingPastIds.length > 0) {
    const startDate = missingPastIds[0];
    const endDate = missingPastIds[missingPastIds.length - 1];
    const archiveUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${encodeURIComponent(
      String(meta.lat)
    )}&longitude=${encodeURIComponent(
      String(meta.lng)
    )}&start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(
      endDate
    )}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=${encodeURIComponent(
      tz
    )}`;

    try {
      const response = await fetch(archiveUrl, { method: 'GET', signal });
      if (response.ok) {
        const data = (await response.json()) as OpenMeteoDailyResponse;
        if (data.daily) {
          parseOpenMeteoDailyInto(
            data.daily,
            validDayIds,
            todayIso,
            updatedAt,
            forecasts
          );
          anySuccess = true;
        }
      }
    } catch {
      // Ignore archive errors gracefully
    }
  }

  // 3. Seasonal normals (same dates in previous year via Open-Meteo Archive)
  // for any future days beyond the 16-day forecast horizon
  const missingFutureIds = days
    .map((d) => d.id)
    .filter((id) => id >= todayIso && !forecasts[id])
    .sort();
  if (missingFutureIds.length > 0) {
    const shiftIsoYear = (iso: string, deltaYears: number): string => {
      const [yStr, mStr, dStr] = iso.split('-');
      const targetYear = Number(yStr) + deltaYears;
      let targetDay = Number(dStr);
      // Handle Feb 29 -> Feb 28 on non-leap years
      if (mStr === '02' && targetDay === 29) {
        const isLeap =
          (targetYear % 4 === 0 && targetYear % 100 !== 0) ||
          targetYear % 400 === 0;
        if (!isLeap) targetDay = 28;
      }
      return `${targetYear}-${mStr}-${String(targetDay).padStart(2, '0')}`;
    };

    // Shift back by 1 year (or more if trip is >1 year ahead) so end date is strictly in the past
    let deltaYears = -1;
    while (
      shiftIsoYear(missingFutureIds[missingFutureIds.length - 1], deltaYears) >=
        todayIso &&
      deltaYears > -5
    ) {
      deltaYears -= 1;
    }

    const histToTripId = new Map<string, string>();
    const shiftedDates: string[] = [];
    for (const tripDayId of missingFutureIds) {
      const histId = shiftIsoYear(tripDayId, deltaYears);
      histToTripId.set(histId, tripDayId);
      shiftedDates.push(histId);
    }

    const histStart = shiftedDates[0];
    const histEnd = shiftedDates[shiftedDates.length - 1];
    const seasonalUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${encodeURIComponent(
      String(meta.lat)
    )}&longitude=${encodeURIComponent(
      String(meta.lng)
    )}&start_date=${encodeURIComponent(histStart)}&end_date=${encodeURIComponent(
      histEnd
    )}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=${encodeURIComponent(
      tz
    )}`;

    try {
      const response = await fetch(seasonalUrl, { method: 'GET', signal });
      if (response.ok) {
        const data = (await response.json()) as OpenMeteoDailyResponse;
        const daily = data.daily;
        if (daily?.time) {
          const times = daily.time;
          const codes = daily.weather_code ?? [];
          const maxs = daily.temperature_2m_max ?? [];
          const mins = daily.temperature_2m_min ?? [];
          const sums = daily.precipitation_sum ?? [];
          for (let i = 0; i < times.length; i += 1) {
            const tripDayId = histToTripId.get(times[i]);
            if (!tripDayId) continue;
            const maxVal = maxs[i];
            const minVal = mins[i];
            if (typeof maxVal !== 'number' || typeof minVal !== 'number') continue;
            const sumVal = sums[i];
            const codeVal = codes[i];
            const precipMm =
              typeof sumVal === 'number' && Number.isFinite(sumVal)
                ? Math.max(0, Math.round(sumVal * 10) / 10)
                : 0;
            const estimatedRainPct =
              precipMm <= 0.1
                ? 10
                : precipMm <= 2
                  ? 35
                  : precipMm <= 8
                    ? 60
                    : 80;
            forecasts[tripDayId] = {
              dayId: tripDayId,
              kind: mapWmoToKind(typeof codeVal === 'number' ? codeVal : 3),
              minC: Math.round(minVal),
              maxC: Math.round(maxVal),
              rainPct: estimatedRainPct,
              isForecast: false,
              isObserved: false,
              updatedAt,
            };
          }
          anySuccess = true;
        }
      }
    } catch {
      // Ignore seasonal archive errors gracefully
    }
  }

  if (!anySuccess) return null;

  writeWeatherCache(tripId, {
    fetchedAt: Date.now(),
    forecasts,
  });

  const merged = getDefaultSeasonalWeather(days, meta);
  for (const [dayId, entry] of Object.entries(forecasts)) {
    merged[dayId] = entry;
  }
  return merged;
}
