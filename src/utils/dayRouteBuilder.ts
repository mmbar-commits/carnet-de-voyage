import type {
  DayRoute,
  DayRouteStop,
  DayRouteTrack,
  Language,
  TripMeta,
  TripStep,
} from '../types/trip';
import {
  formatParticipantsShort,
  getEffectiveParticipants,
  getSubgroupColor,
  makeParticipantsKey,
} from './parallelSteps';
import { fetchGlobalPlaceSearchSettings, searchPlaces } from './placeSearch';

const GEOCODE_CACHE_KEY = 'carnet-step-geocode-cache-v1';
const MAX_CACHE_ENTRIES = 250;
const MAX_ROUTE_STOPS = 10;
const MAX_DISTANCE_FROM_CENTER_KM = 85;

interface CachedCoords {
  lat: number;
  lng: number;
  ts: number;
}

type GeocodeCacheMap = Record<string, CachedCoords | null>;

const memoryGeocodeCache = new Map<string, CachedCoords | null>();

function readGeocodeCache(): GeocodeCacheMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(GEOCODE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as GeocodeCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeGeocodeCache(key: string, value: CachedCoords | null): void {
  memoryGeocodeCache.set(key, value);
  if (typeof window === 'undefined') return;
  try {
    const map = readGeocodeCache();
    map[key] = value;
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys.slice(0, keys.length - MAX_CACHE_ENTRIES).forEach((k) => {
        delete map[k];
      });
    }
    window.localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

function getCachedCoords(key: string): { hit: boolean; value: CachedCoords | null } {
  if (memoryGeocodeCache.has(key)) {
    return { hit: true, value: memoryGeocodeCache.get(key) ?? null };
  }
  const map = readGeocodeCache();
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    const val = map[key] ?? null;
    memoryGeocodeCache.set(key, val);
    return { hit: true, value: val };
  }
  return { hit: false, value: null };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getStepDisplayLabel(step: TripStep): string {
  const loc = (step.location ?? '').trim();
  const title = step.title.trim();
  if (loc) {
    const firstPart = loc.split(',')[0].trim();
    // If location starts with a street number or postcode, prefer step title
    if (firstPart && !/^\d/.test(firstPart) && firstPart.length <= 40) {
      return firstPart;
    }
  }
  return title || loc;
}

function getStepSearchQuery(step: TripStep): string {
  const loc = (step.location ?? '').trim();
  const title = step.title.trim();
  if (loc.length >= 3) return loc;
  return title;
}

function normalizeKey(query: string, destination: string): string {
  return `${query.trim().toLowerCase()}|${destination.trim().toLowerCase()}`;
}

export async function buildDayRouteFromSteps(params: {
  steps: TripStep[];
  meta: TripMeta;
  lang: Language;
  allTravelers?: string[];
  signal?: AbortSignal;
}): Promise<DayRoute | null> {
  const { steps, meta, lang, allTravelers = [], signal } = params;
  const hasCenter =
    typeof meta.lat === 'number' &&
    Number.isFinite(meta.lat) &&
    typeof meta.lng === 'number' &&
    Number.isFinite(meta.lng);

  // Transport steps are transit legs between destinations, never map stops themselves
  const destNorm = meta.destination.trim().toLowerCase();
  const candidateSteps = steps
    .filter((s) => {
      if (s.kind === 'transport') return false;
      const q = getStepSearchQuery(s);
      if (q.length < 3) return false;
      // Ignore steps whose location is just the generic city/destination name
      if (destNorm && q.toLowerCase() === destNorm) return false;
      return true;
    })
    .slice(0, MAX_ROUTE_STOPS + 4);

  if (candidateSteps.length === 0) {
    return null;
  }

  const { provider } = await fetchGlobalPlaceSearchSettings();
  if (signal?.aborted) return null;

  const stops: DayRouteStop[] = [];
  let prevQueryNorm = '';
  let prevTrackKey = '';

  for (const step of candidateSteps) {
    if (signal?.aborted) return null;
    if (stops.length >= MAX_ROUTE_STOPS) break;

    const effectiveParticipants = getEffectiveParticipants(step, allTravelers);
    const trackKey = effectiveParticipants ? makeParticipantsKey(effectiveParticipants) : '';

    const query = getStepSearchQuery(step);
    const queryNorm = query.toLowerCase();
    if (queryNorm === prevQueryNorm && trackKey === prevTrackKey) continue;
    prevQueryNorm = queryNorm;
    prevTrackKey = trackKey;

    const cacheKey = normalizeKey(query, meta.destination);
    let coords: CachedCoords | null = null;
    const cached = getCachedCoords(cacheKey);
    if (cached.hit) {
      coords = cached.value;
    } else {
      const res = await searchPlaces({
        query,
        lat: hasCenter ? meta.lat : undefined,
        lng: hasCenter ? meta.lng : undefined,
        destination: meta.destination,
        lang,
        provider,
        signal,
      });
      if (signal?.aborted) return null;

      const best = res.results.find((r) => {
        if (typeof r.lat !== 'number' || typeof r.lng !== 'number') return false;
        if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) return false;
        if (hasCenter) {
          const dist = haversineKm(meta.lat!, meta.lng!, r.lat, r.lng);
          return dist <= MAX_DISTANCE_FROM_CENTER_KM;
        }
        return true;
      });

      if (best && typeof best.lat === 'number' && typeof best.lng === 'number') {
        coords = { lat: best.lat, lng: best.lng, ts: Date.now() };
      }
      writeGeocodeCache(cacheKey, coords);
    }

    if (!coords) continue;

    // Avoid duplicating two consecutive stops for the same group at virtually the same coordinates (< 60m)
    const lastStop = stops[stops.length - 1];
    if (
      lastStop &&
      (lastStop.trackId ?? '') === trackKey &&
      haversineKm(lastStop.lat, lastStop.lng, coords.lat, coords.lng) < 0.06
    ) {
      continue;
    }

    stops.push({
      label: getStepDisplayLabel(step),
      query:
        meta.destination && !query.toLowerCase().includes(meta.destination.toLowerCase())
          ? `${query}, ${meta.destination}`
          : query,
      lat: coords.lat,
      lng: coords.lng,
      participants: effectiveParticipants ?? undefined,
      trackId: trackKey || undefined,
    });
  }

  if (stops.length === 0) return null;

  // Detect distinct participant subgroups on this day
  const trackMap = new Map<string, DayRouteTrack>();
  for (const stop of stops) {
    if (stop.trackId && stop.participants && stop.participants.length > 0 && !trackMap.has(stop.trackId)) {
      const color = getSubgroupColor(trackMap.size).hex;
      trackMap.set(stop.trackId, {
        id: stop.trackId,
        label: stop.participants.join(', '),
        shortLabel: formatParticipantsShort(stop.participants, allTravelers),
        color,
      });
    }
  }

  const tracks = trackMap.size >= 2 ? Array.from(trackMap.values()) : undefined;

  if (tracks) {
    const trackLetterMap = new Map<string, string>();
    tracks.forEach((tr, idx) => {
      trackLetterMap.set(tr.id, String.fromCharCode(65 + (idx % 26))); // A, B, C...
    });
    let commonCounter = 0;
    let inParallelRun = false;
    let parallelStepNumber = 0;
    for (const stop of stops) {
      if (stop.trackId && trackMap.has(stop.trackId)) {
        if (!inParallelRun) {
          inParallelRun = true;
          commonCounter += 1;
          parallelStepNumber = commonCounter;
        }
        const tr = trackMap.get(stop.trackId)!;
        stop.trackColor = tr.color;
        stop.pinLabel = `${parallelStepNumber}${trackLetterMap.get(stop.trackId) ?? ''}`;
      } else {
        inParallelRun = false;
        commonCounter += 1;
        stop.pinLabel = String(commonCounter);
      }
    }
  } else {
    // Single-track day: keep clean 1, 2, 3 numbering and clear trackId
    stops.forEach((stop, idx) => {
      stop.trackId = undefined;
      stop.trackColor = undefined;
      stop.pinLabel = String(idx + 1);
    });
  }

  const hasTransitStep = steps.some(
    (s) =>
      s.kind === 'transport' &&
      s.transportMode &&
      ['metro', 'bus', 'train', 'taxi'].includes(s.transportMode)
  );
  let maxLegKm = 0;
  for (let i = 1; i < stops.length; i += 1) {
    const d = haversineKm(stops[i - 1].lat, stops[i - 1].lng, stops[i].lat, stops[i].lng);
    if (d > maxLegKm) maxLegKm = d;
  }

  return {
    mode: hasTransitStep || maxLegKm > 2.5 ? 'r' : 'w',
    stops,
    tracks,
  };
}
