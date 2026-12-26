// Supabase Edge Function: place-search
// Proxies Google Places API (New) text search biased around the trip destination
// so GOOGLE_PLACES_API_KEY stays strictly server-side, and stores the global
// place-search provider preference for all users (developer-controlled).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const APP_SETTINGS_CODE = '__APP_SETTINGS__';

type PlaceSearchProvider = 'osm' | 'google';

interface PlaceSearchRequest {
  mode?: 'status' | 'set_provider' | 'search';
  provider?: PlaceSearchProvider;
  query?: string;
  lat?: number;
  lng?: number;
  destination?: string;
  language?: 'fr' | 'en';
}

interface PlaceSearchResult {
  id: string;
  name: string;
  subtitle: string;
  address: string;
  categoryLabel?: string;
  lat?: number;
  lng?: number;
  mapsUrl?: string;
  source: 'google';
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function getAdminClient() {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function readGlobalProvider(
  googleConfigured: boolean
): Promise<PlaceSearchProvider> {
  const adminClient = getAdminClient();
  if (!adminClient) return googleConfigured ? 'google' : 'osm';
  try {
    const { data, error } = await adminClient
      .from('trip_sync')
      .select('payload')
      .eq('family_code', APP_SETTINGS_CODE)
      .maybeSingle();

    if (!error && data?.payload) {
      const saved = (data.payload as { placeSearchProvider?: unknown })
        .placeSearchProvider;
      if (saved === 'google' || saved === 'osm') {
        return saved;
      }
    }
  } catch {
    // Fall back to default
  }
  return googleConfigured ? 'google' : 'osm';
}

async function verifyDeveloperCaller(req: Request): Promise<boolean> {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const supabaseAnonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!supabaseUrl || !supabaseAnonKey || !authHeader) return false;

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user?.email) return false;

  const callerEmail = userData.user.email.trim().toLowerCase();
  const developerEmails = (
    Deno.env.get('DEVELOPER_EMAIL') ?? 'mehdibarouti@gmail.com'
  )
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return developerEmails.includes(callerEmail);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const googleKey = (Deno.env.get('GOOGLE_PLACES_API_KEY') ?? '').trim();
  const googleConfigured = Boolean(googleKey);

  let body: PlaceSearchRequest;
  try {
    body = (await req.json()) as PlaceSearchRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  // 1. Read global provider & Google Places key status (available to all users)
  if (body.mode === 'status') {
    const provider = await readGlobalProvider(googleConfigured);
    return jsonResponse({ googleConfigured, provider }, 200);
  }

  // 2. Update global provider for all users (developer-only)
  if (body.mode === 'set_provider') {
    const isDev = await verifyDeveloperCaller(req);
    if (!isDev) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    const nextProvider: PlaceSearchProvider =
      body.provider === 'google' ? 'google' : 'osm';

    const adminClient = getAdminClient();
    if (!adminClient) {
      return jsonResponse({ error: 'Supabase admin client unavailable' }, 500);
    }

    // Preserve any other keys in __APP_SETTINGS__ if present
    let existingPayload: Record<string, unknown> = {};
    try {
      const { data: current } = await adminClient
        .from('trip_sync')
        .select('payload')
        .eq('family_code', APP_SETTINGS_CODE)
        .maybeSingle();
      if (current?.payload && typeof current.payload === 'object') {
        existingPayload = current.payload as Record<string, unknown>;
      }
    } catch {
      // ignore
    }

    const nowIso = new Date().toISOString();
    const { error: upsertErr } = await adminClient.from('trip_sync').upsert(
      {
        family_code: APP_SETTINGS_CODE,
        payload: {
          ...existingPayload,
          placeSearchProvider: nextProvider,
          updatedAt: nowIso,
        },
        updated_at: nowIso,
      },
      { onConflict: 'family_code' }
    );

    if (upsertErr) {
      return jsonResponse({ error: upsertErr.message }, 500);
    }

    return jsonResponse(
      { ok: true, provider: nextProvider, googleConfigured },
      200
    );
  }

  // 3. Search Google Places API (New)
  if (!googleKey) {
    return jsonResponse(
      {
        results: [],
        googleConfigured: false,
        fallbackUsed: true,
      },
      200
    );
  }

  const rawQuery = String(body.query ?? '').trim();
  if (rawQuery.length < 2) {
    return jsonResponse({ results: [], googleConfigured: true }, 200);
  }

  const lang = body.language === 'en' ? 'en' : 'fr';
  const destination = String(body.destination ?? '').trim();
  const textQuery =
    destination && !rawQuery.toLowerCase().includes(destination.toLowerCase())
      ? `${rawQuery} ${destination}`
      : rawQuery;

  const hasCoords =
    typeof body.lat === 'number' &&
    typeof body.lng === 'number' &&
    Number.isFinite(body.lat) &&
    Number.isFinite(body.lng);

  const requestPayload: Record<string, unknown> = {
    textQuery,
    languageCode: lang,
    maxResultCount: 6,
  };

  if (hasCoords) {
    requestPayload.locationBias = {
      circle: {
        center: {
          latitude: body.lat,
          longitude: body.lng,
        },
        radius: 25000.0,
      },
    };
  }

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': googleKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.primaryTypeDisplayName,places.location,places.googleMapsUri',
      },
      body: JSON.stringify(requestPayload),
    });

    if (!res.ok) {
      const errText = await res.text();
      return jsonResponse(
        {
          results: [],
          googleConfigured: true,
          fallbackUsed: true,
          error: `Google Places error (${res.status}): ${errText.slice(0, 180)}`,
        },
        200
      );
    }

    const data = (await res.json()) as {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        shortFormattedAddress?: string;
        primaryTypeDisplayName?: { text?: string };
        location?: { latitude?: number; longitude?: number };
        googleMapsUri?: string;
      }>;
    };

    const results: PlaceSearchResult[] = [];
    for (const p of data.places ?? []) {
      const name = String(p.displayName?.text ?? '').trim();
      if (!name) continue;
      const address = String(p.formattedAddress ?? '').trim();
      const shortAddr = String(p.shortFormattedAddress ?? address).trim();
      results.push({
        id: String(p.id ?? `${name}-${results.length}`),
        name,
        subtitle: shortAddr || destination,
        address: address || shortAddr,
        categoryLabel: p.primaryTypeDisplayName?.text?.trim() || undefined,
        lat: p.location?.latitude,
        lng: p.location?.longitude,
        mapsUrl: p.googleMapsUri,
        source: 'google',
      });
    }

    return jsonResponse({ results, googleConfigured: true }, 200);
  } catch (err) {
    return jsonResponse(
      {
        results: [],
        googleConfigured: true,
        fallbackUsed: true,
        error: err instanceof Error ? err.message : 'Google Places network error',
      },
      200
    );
  }
});
