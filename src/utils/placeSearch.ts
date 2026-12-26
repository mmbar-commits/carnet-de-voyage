import { getSupabaseClient, isSupabaseConfigured } from '../store/sync';
import type { Language } from '../types/trip';

export type PlaceSearchProvider = 'osm' | 'google';

export interface PlaceSuggestion {
  id: string;
  name: string;
  subtitle: string;
  address: string;
  categoryLabel?: string;
  lat?: number;
  lng?: number;
  mapsUrl?: string;
  source: PlaceSearchProvider;
}

const PROVIDER_STORAGE_PREFIX = 'carnet-place-search-provider-v1';

export function getPlaceSearchProvider(userId?: string): PlaceSearchProvider {
  if (typeof window === 'undefined') return 'osm';
  try {
    const key = `${PROVIDER_STORAGE_PREFIX}:${userId ?? 'anon'}`;
    const stored = window.localStorage.getItem(key);
    if (stored === 'google' || stored === 'osm') return stored;
    const globalStored = window.localStorage.getItem(PROVIDER_STORAGE_PREFIX);
    if (globalStored === 'google' || globalStored === 'osm') return globalStored;
  } catch {
    // Ignore storage errors
  }
  return 'osm';
}

export function setPlaceSearchProvider(
  provider: PlaceSearchProvider,
  userId?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${PROVIDER_STORAGE_PREFIX}:${userId ?? 'anon'}`,
      provider
    );
    window.localStorage.setItem(PROVIDER_STORAGE_PREFIX, provider);
  } catch {
    // Ignore storage errors
  }
}

export async function checkGooglePlacesStatusRemote(): Promise<{
  googleConfigured: boolean;
}> {
  if (!isSupabaseConfigured()) return { googleConfigured: false };
  try {
    const client = await getSupabaseClient();
    if (!client) return { googleConfigured: false };
    const { data, error } = await client.functions.invoke('place-search', {
      body: { mode: 'status' },
    });
    if (error) return { googleConfigured: false };
    return {
      googleConfigured: Boolean(
        (data as { googleConfigured?: boolean } | null)?.googleConfigured
      ),
    };
  } catch {
    return { googleConfigured: false };
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    city?: string;
    country?: string;
    osm_value?: string;
  };
}

function formatOsmCategory(val: string | undefined, lang: Language): string | undefined {
  if (!val) return undefined;
  const v = val.toLowerCase();
  const mapFr: Record<string, string> = {
    restaurant: 'Restaurant',
    cafe: 'Café',
    bar: 'Bar',
    pub: 'Pub',
    bakery: 'Boulangerie',
    fast_food: 'Restauration rapide',
    museum: 'Musée',
    attraction: 'Attraction',
    artwork: 'Monument',
    viewpoint: 'Point de vue',
    gallery: 'Galerie',
    theme_park: 'Parc d’attractions',
    zoo: 'Zoo',
    aquarium: 'Aquarium',
    park: 'Parc',
    garden: 'Jardin',
    hotel: 'Hôtel',
    station: 'Gare / Métro',
    subway_entrance: 'Métro',
    airport: 'Aéroport',
    mall: 'Centre commercial',
    department_store: 'Grand magasin',
    theatre: 'Théâtre',
    cinema: 'Cinéma',
    place_of_worship: 'Lieu de culte',
  };
  const mapEn: Record<string, string> = {
    restaurant: 'Restaurant',
    cafe: 'Café',
    bar: 'Bar',
    pub: 'Pub',
    bakery: 'Bakery',
    fast_food: 'Fast food',
    museum: 'Museum',
    attraction: 'Attraction',
    artwork: 'Landmark',
    viewpoint: 'Viewpoint',
    gallery: 'Gallery',
    theme_park: 'Theme park',
    zoo: 'Zoo',
    aquarium: 'Aquarium',
    park: 'Park',
    garden: 'Garden',
    hotel: 'Hotel',
    station: 'Station',
    subway_entrance: 'Subway',
    airport: 'Airport',
    mall: 'Mall',
    department_store: 'Department store',
    theatre: 'Theatre',
    cinema: 'Cinema',
    place_of_worship: 'Place of worship',
  };
  return (lang === 'fr' ? mapFr : mapEn)[v];
}

async function searchPlacesPhoton(params: {
  query: string;
  lat?: number;
  lng?: number;
  destination?: string;
  lang: Language;
  signal?: AbortSignal;
}): Promise<PlaceSuggestion[]> {
  const { query, lat, lng, destination, lang, signal } = params;
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const q =
    destination &&
    !trimmed.toLowerCase().includes(destination.toLowerCase()) &&
    !(typeof lat === 'number' && typeof lng === 'number')
      ? `${trimmed} ${destination}`
      : trimmed;

  const searchParams = new URLSearchParams({
    q,
    limit: '6',
    lang: lang === 'fr' ? 'fr' : 'en',
  });
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    searchParams.set('lat', String(lat));
    searchParams.set('lon', String(lng));
  }

  const res = await fetch(`https://photon.komoot.io/api/?${searchParams.toString()}`, {
    method: 'GET',
    signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  const out: PlaceSuggestion[] = [];

  for (const feat of data.features ?? []) {
    const props = feat.properties ?? {};
    const name = (props.name || props.street || '').trim();
    if (!name) continue;
    const streetPart = [props.housenumber, props.street].filter(Boolean).join(' ');
    const areaParts = [
      streetPart && streetPart !== name ? streetPart : null,
      props.district || props.suburb || null,
      props.city || null,
    ].filter((x): x is string => Boolean(x));
    const uniqueAreas = Array.from(new Set(areaParts));
    const subtitle = uniqueAreas.join(', ') || props.country || destination || '';
    const dedupeKey = `${name.toLowerCase()}|${subtitle.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const coords = feat.geometry?.coordinates;
    out.push({
      id: `osm-${props.osm_id ?? out.length}-${out.length}`,
      name,
      subtitle,
      address: [name, subtitle].filter(Boolean).join(', '),
      categoryLabel: formatOsmCategory(props.osm_value, lang),
      lng: coords?.[0],
      lat: coords?.[1],
      source: 'osm',
    });
    if (out.length >= 5) break;
  }

  return out;
}

export async function searchPlaces(params: {
  query: string;
  lat?: number;
  lng?: number;
  destination?: string;
  lang: Language;
  provider: PlaceSearchProvider;
  signal?: AbortSignal;
}): Promise<{ results: PlaceSuggestion[]; usedSource: PlaceSearchProvider }> {
  const { query, lat, lng, destination, lang, provider, signal } = params;
  if (query.trim().length < 3) {
    return { results: [], usedSource: provider };
  }

  if (provider === 'google' && isSupabaseConfigured()) {
    try {
      const client = await getSupabaseClient();
      if (client) {
        const { data, error } = await client.functions.invoke('place-search', {
          body: {
            mode: 'search',
            query: query.trim(),
            lat,
            lng,
            destination,
            language: lang,
          },
        });
        if (!error && data) {
          const parsed = data as {
            results?: PlaceSuggestion[];
            fallbackUsed?: boolean;
          };
          if (
            !parsed.fallbackUsed &&
            Array.isArray(parsed.results) &&
            parsed.results.length > 0
          ) {
            return { results: parsed.results.slice(0, 5), usedSource: 'google' };
          }
          if (!parsed.fallbackUsed) {
            return { results: [], usedSource: 'google' };
          }
        }
      }
    } catch {
      // Fall through transparently to OpenStreetMap / Photon
    }
  }

  try {
    const osmResults = await searchPlacesPhoton({
      query,
      lat,
      lng,
      destination,
      lang,
      signal,
    });
    return { results: osmResults, usedSource: 'osm' };
  } catch {
    return { results: [], usedSource: 'osm' };
  }
}
