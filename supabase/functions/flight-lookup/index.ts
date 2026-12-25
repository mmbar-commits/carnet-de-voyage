// Supabase Edge Function: flight-lookup
// Looks up real flight route, airline, times, and terminals from flight number + date
// using Google Gemini 2.5 Flash with Google Search grounding.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface FlightLookupRequest {
  mode?: 'by_number' | 'by_route';
  flightNumber?: string;
  fromCity?: string;
  toCity?: string;
  date?: string; // YYYY-MM-DD
  language?: 'fr' | 'en';
}

interface FlightLookupResult {
  flightNumber: string;
  airline: string;
  from: string;
  to: string;
  departure: string;
  arrival: string;
  fromTerminal: string;
  toTerminal: string;
  gateNote: string;
  statusUrl: string;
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

async function fetchGeminiWithFallback(
  apiKey: string,
  payload: Record<string, unknown>
): Promise<
  | { ok: true; response: Response; model: string; grounded: boolean }
  | { ok: false; status: number; errorText: string }
> {
  const primaryModel = (
    Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite'
  ).trim();
  const candidateModels = Array.from(
    new Set([
      primaryModel,
      'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-flash-latest',
      'gemini-3.1-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.8-flash',
    ])
  ).filter(Boolean);

  const hasTools = Array.isArray(payload.tools) && payload.tools.length > 0;
  // Pass 1: with Google Search grounding (if requested) on top models.
  // Pass 2: if grounding hits 429/503/400 quota limits, fall back to standard JSON call without tools.
  const passes: Array<{ grounded: boolean; models: string[]; body: string }> = [];
  if (hasTools) {
    passes.push({
      grounded: true,
      models: candidateModels.slice(0, 3),
      body: JSON.stringify(payload),
    });
    const { tools: _omitTools, ...withoutTools } = payload;
    const prevGenCfg =
      (withoutTools.generationConfig as Record<string, unknown> | undefined) ??
      {};
    passes.push({
      grounded: false,
      models: candidateModels,
      body: JSON.stringify({
        ...withoutTools,
        generationConfig: {
          ...prevGenCfg,
          responseMimeType: 'application/json',
        },
      }),
    });
  } else {
    passes.push({
      grounded: false,
      models: candidateModels,
      body: JSON.stringify(payload),
    });
  }

  let lastStatus = 502;
  let lastErrText = '';

  for (const pass of passes) {
    for (let i = 0; i < pass.models.length; i += 1) {
      const model = pass.models[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: pass.body,
      });
      if (res.ok) {
        return { ok: true, response: res, model, grounded: pass.grounded };
      }
      lastStatus = res.status;
      lastErrText = await res.text();
      const isRetryable =
        res.status === 400 ||
        res.status === 404 ||
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504;
      if (!isRetryable) {
        return { ok: false, status: lastStatus, errorText: lastErrText };
      }
      if (i < pass.models.length - 1 && res.status === 503) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
  }

  return { ok: false, status: lastStatus, errorText: lastErrText };
}

function normalizeFlightNumber(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function buildTrackingUrl(flightNumber: string): string {
  return `https://www.flightradar24.com/data/flights/${flightNumber.toLowerCase()}`;
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
  } catch {
    // Try extracting the first {...} block
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Unauthorized: missing session token' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Supabase environment not configured' }, 500);
    }
    if (!geminiApiKey) {
      return jsonResponse(
        { error: 'GEMINI_API_KEY secret is not configured in Supabase.' },
        500
      );
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Unauthorized: invalid session' }, 401);
    }

    const body = (await req.json()) as FlightLookupRequest;
    const date = (body.date ?? '').trim();
    const lang = body.language === 'en' ? 'en' : 'fr';
    const fromCity = (body.fromCity ?? '').trim();
    const toCity = (body.toCity ?? '').trim();
    const isRouteSearch =
      body.mode === 'by_route' ||
      (!body.flightNumber && Boolean(fromCity && toCity));

    if (isRouteSearch) {
      if (!fromCity || !toCity) {
        return jsonResponse(
          {
            error:
              lang === 'fr'
                ? 'Indiquez une ville de départ et une ville d’arrivée.'
                : 'Please provide both departure and arrival cities.',
          },
          400
        );
      }

      const routePrompt =
        lang === 'fr'
          ? `Recherche les vols directs réguliers (et à défaut les principaux vols) entre "${fromCity}" et "${toCity}"${date ? ` le ${date}` : ''}.
Réponds UNIQUEMENT avec un objet JSON valide (sans texte avant ni après, sans markdown) de la forme :
{
  "flights": [
    {
      "flightNumber": "Code vol exact sans espace (ex. AT800, BA2759, AF1597)",
      "airline": "Compagnie aérienne",
      "from": "Ville et code IATA départ (ex. Casablanca (CMN))",
      "to": "Ville et code IATA arrivée (ex. Londres Heathrow (LHR))",
      "departure": "Heure locale départ HH:MM",
      "arrival": "Heure locale arrivée HH:MM",
      "fromTerminal": "Terminal départ ou chaîne vide",
      "toTerminal": "Terminal arrivée ou chaîne vide",
      "gateNote": "Courte note pratique (ex. Vol direct · ~3h15) ou chaîne vide"
    }
  ]
}
Liste jusqu'à 8 vols réels maximum. Ne jamais inventer de numéros de vol fictifs.`
          : `Search for real scheduled direct flights (or major flights if no direct) from "${fromCity}" to "${toCity}"${date ? ` on ${date}` : ''}.
Respond ONLY with a valid JSON object (no surrounding text, no markdown):
{
  "flights": [
    {
      "flightNumber": "Exact flight code without spaces (e.g. AT800, BA2759, AF1597)",
      "airline": "Airline name",
      "from": "Departure city and IATA code (e.g. Casablanca (CMN))",
      "to": "Arrival city and IATA code (e.g. London Heathrow (LHR))",
      "departure": "Local departure time HH:MM",
      "arrival": "Local arrival time HH:MM",
      "fromTerminal": "Departure terminal or empty string",
      "toTerminal": "Arrival terminal or empty string",
      "gateNote": "Short practical note (e.g. Direct · ~3h15) or empty string"
    }
  ]
}
List up to 8 real flights maximum. Never invent fake flight numbers.`;

      const geminiResult = await fetchGeminiWithFallback(geminiApiKey, {
        contents: [{ role: 'user', parts: [{ text: routePrompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.1 },
      });

      if (!geminiResult.ok) {
        return jsonResponse(
          {
            error:
              geminiResult.status === 503 || geminiResult.status === 429
                ? lang === 'fr'
                  ? 'Le service de recherche est momentanément occupé. Réessayez dans quelques secondes.'
                  : 'Flight search is momentarily busy. Please try again in a few seconds.'
                : `Gemini error (${geminiResult.status}): ${geminiResult.errorText.slice(0, 180)}`,
          },
          502
        );
      }

      const geminiJson = (await geminiResult.response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText =
        geminiJson.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('\n') ?? '';

      const parsed = extractJsonObject(rawText);
      const rawList = Array.isArray(parsed?.flights) ? parsed.flights : [];
      const seen = new Set<string>();
      const flights: FlightLookupResult[] = [];

      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const code = normalizeFlightNumber(String(rec.flightNumber ?? ''));
        if (!code || code.length < 3 || code.length > 10 || seen.has(code)) {
          continue;
        }
        seen.add(code);
        flights.push({
          flightNumber: code,
          airline: String(rec.airline ?? '').trim(),
          from: String(rec.from ?? fromCity).trim(),
          to: String(rec.to ?? toCity).trim(),
          departure: String(rec.departure ?? '').trim(),
          arrival: String(rec.arrival ?? '').trim(),
          fromTerminal: String(rec.fromTerminal ?? '').trim(),
          toTerminal: String(rec.toTerminal ?? '').trim(),
          gateNote: String(rec.gateNote ?? '').trim(),
          statusUrl: buildTrackingUrl(code),
        });
      }

      const toMinutes = (timeStr: string): number => {
        const m = timeStr.match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
        if (!m) return Number.MAX_SAFE_INTEGER;
        const hh = Number(m[1]);
        const mm = Number(m[2]);
        if (!Number.isFinite(hh) || !Number.isFinite(mm)) {
          return Number.MAX_SAFE_INTEGER;
        }
        return hh * 60 + mm;
      };

      flights.sort((a, b) => {
        const diff = toMinutes(a.departure) - toMinutes(b.departure);
        if (diff !== 0) return diff;
        return a.flightNumber.localeCompare(b.flightNumber);
      });

      return jsonResponse({ flights }, 200);
    }

    const flightNumber = normalizeFlightNumber(body.flightNumber ?? '');

    if (!flightNumber || flightNumber.length < 3 || flightNumber.length > 10) {
      return jsonResponse(
        {
          error:
            lang === 'fr'
              ? 'Numéro de vol invalide (ex. AT800, AF1597).'
              : 'Invalid flight number (e.g. AT800, AF1597).',
        },
        400
      );
    }

    const prompt =
      lang === 'fr'
        ? `Recherche les informations réelles et actuelles du vol ${flightNumber}${date ? ` prévu le ${date}` : ''}.
Réponds UNIQUEMENT avec un objet JSON valide (sans texte avant ni après, sans markdown) contenant exactement ces clés :
{
  "airline": "Nom de la compagnie aérienne (ex. Royal Air Maroc, Air France)",
  "from": "Ville et code IATA départ (ex. Casablanca (CMN))",
  "to": "Ville et code IATA arrivée (ex. Paris Orly (ORY))",
  "departure": "Heure locale de départ au format HH:MM (ex. 12:30), ou chaîne vide si inconnue",
  "arrival": "Heure locale d'arrivée au format HH:MM (ex. 15:55), ou chaîne vide si inconnue",
  "fromTerminal": "Terminal de départ (ex. Terminal 2), ou chaîne vide si inconnu",
  "toTerminal": "Terminal d'arrivée (ex. Terminal 4), ou chaîne vide si inconnu",
  "gateNote": "Courte note pratique en français (durée du vol ou info terminal), ou chaîne vide"
}
Si une information n'est pas trouvée de façon fiable, laisse la chaîne vide "". Ne jamais inventer de faux horaires.`
        : `Look up the real, current schedule details for flight ${flightNumber}${date ? ` on ${date}` : ''}.
Respond ONLY with a valid JSON object (no surrounding text, no markdown) with these exact keys:
{
  "airline": "Airline name (e.g. Royal Air Maroc, Air France)",
  "from": "Departure city and IATA code (e.g. Casablanca (CMN))",
  "to": "Arrival city and IATA code (e.g. Paris Orly (ORY))",
  "departure": "Local departure time in HH:MM format (e.g. 12:30), or empty string if unknown",
  "arrival": "Local arrival time in HH:MM format (e.g. 15:55), or empty string if unknown",
  "fromTerminal": "Departure terminal (e.g. Terminal 2), or empty string if unknown",
  "toTerminal": "Arrival terminal (e.g. Terminal 4), or empty string if unknown",
  "gateNote": "Short practical note in English (flight duration or terminal tip), or empty string"
}
If a detail cannot be reliably found, leave an empty string "". Never fabricate times.`;

    const geminiResult = await fetchGeminiWithFallback(geminiApiKey, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 1024,
      },
    });

    if (!geminiResult.ok) {
      return jsonResponse(
        {
          error:
            geminiResult.status === 503 || geminiResult.status === 429
              ? lang === 'fr'
                ? 'Le service de recherche est momentanément occupé. Réessayez dans quelques secondes.'
                : 'Flight lookup is momentarily busy. Please try again in a few seconds.'
              : `Gemini error (${geminiResult.status}): ${geminiResult.errorText.slice(0, 240)}`,
        },
        502
      );
    }

    const geminiData = await geminiResult.response.json();
    const parts: Array<{ text?: string }> =
      geminiData?.candidates?.[0]?.content?.parts ?? [];
    const combinedText = parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    const parsed = extractJsonObject(combinedText);
    if (!parsed) {
      return jsonResponse(
        {
          error:
            lang === 'fr'
              ? `Impossible de trouver les horaires du vol ${flightNumber}. Vous pouvez les saisir manuellement.`
              : `Could not find schedule details for flight ${flightNumber}. You can enter them manually.`,
        },
        404
      );
    }

    const str = (key: string) =>
      typeof parsed[key] === 'string' ? (parsed[key] as string).trim() : '';

    const result: FlightLookupResult = {
      flightNumber,
      airline: str('airline'),
      from: str('from'),
      to: str('to'),
      departure: str('departure'),
      arrival: str('arrival'),
      fromTerminal: str('fromTerminal'),
      toTerminal: str('toTerminal'),
      gateNote: str('gateNote'),
      statusUrl: buildTrackingUrl(flightNumber),
    };

    if (!result.from && !result.to && !result.airline) {
      return jsonResponse(
        {
          error:
            lang === 'fr'
              ? `Aucune information fiable trouvée pour le vol ${flightNumber}.`
              : `No reliable details found for flight ${flightNumber}.`,
        },
        404
      );
    }

    return jsonResponse({ flight: result }, 200);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    return jsonResponse({ error: message }, 500);
  }
});
