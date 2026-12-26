// Supabase Edge Function: place-search
// Proxies Google Places API (New) text search biased around the trip destination
// so GOOGLE_PLACES_API_KEY stays strictly server-side.

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface PlaceSearchRequest {
  mode?: 'status' | 'search';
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const googleKey = (Deno.env.get('GOOGLE_PLACES_API_KEY') ?? '').trim();

  let body: PlaceSearchRequest;
  try {
    body = (await req.json()) as PlaceSearchRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (body.mode === 'status') {
    return jsonResponse({ googleConfigured: Boolean(googleKey) }, 200);
  }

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
