// Supabase Edge Function: ai-trip-setup
// Generates personalized pre-departure checklist, day-by-day itinerary steps,
// and grocery list suggestions for a newly created trip using Gemini 2.5 Flash.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface TripSetupRequest {
  language?: 'fr' | 'en';
  destination: string;
  neighborhood?: string;
  startDate: string;
  endDate: string;
  dayIds: string[];
  arrivalPeriod?: 'morning' | 'afternoon' | 'evening' | '';
  departurePeriod?: 'morning' | 'afternoon' | 'evening' | '';
  travelers: Array<{ name: string; age?: number }>;
  transportMode?: string;
  accommodationType?: string;
  interests?: string[];
  tripBalance?: Record<string, number>;
  pace?: 'relaxed' | 'balanced' | 'packed';
  dietary?: string[];
  specialNeeds?: string[];
  freeNote?: string;
  tripCurrency: string;
  budgetGoal?: number;
  standing?: 'budget' | 'comfort' | 'luxury';
  weatherSummary?: string;
  prefillChecklist: boolean;
  prefillItinerary: boolean;
  prefillGroceries: boolean;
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

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !supabaseAnonKey || !authHeader) {
    return jsonResponse({ error: 'Authentication required' }, 401);
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired session' }, 401);
  }

  const geminiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
  if (!geminiKey) {
    return jsonResponse({ error: 'GEMINI_API_KEY missing' }, 500);
  }

  let body: TripSetupRequest;
  try {
    body = (await req.json()) as TripSetupRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  if (
    !body.prefillChecklist &&
    !body.prefillItinerary &&
    !body.prefillGroceries
  ) {
    return jsonResponse({ checklist: [], steps: [], groceries: [] }, 200);
  }

  const lang = body.language === 'en' ? 'en' : 'fr';
  const dayIds = Array.isArray(body.dayIds) ? body.dayIds.slice(0, 14) : [];
  const travelersDesc = (body.travelers ?? [])
    .map((t) =>
      typeof t.age === 'number' ? `${t.name} (${t.age} ans)` : t.name
    )
    .join(', ');

  const requestedParts: string[] = [];
  if (body.prefillChecklist) {
    requestedParts.push(
      `"checklist": array of 10-14 tailored pre-departure items { "label": string, "category": "papiers"|"reservations"|"bagages"|"enfants" }`
    );
  }
  if (body.prefillItinerary) {
    requestedParts.push(
      `"steps": array of realistic, geographically coherent daily steps across the exact dayIds [${dayIds.join(', ')}] { "dayId": "YYYY-MM-DD", "kind": "activite"|"repas", "timeStart": "HHhMM", "timeEnd": "HHhMM", "title": string, "location": string, "description": string (1-2 concise sentences), "bookingStatus": "a_reserver"|"sur_place"|"entree_libre", "costGbp": number (estimated total in ${body.tripCurrency} for the whole group, 0 if free), "minAge": number|null }`
    );
  }
  if (body.prefillGroceries) {
    requestedParts.push(
      `"groceries": array of 10-16 practical grocery items adapted to accommodation type, travelers ages, dietary preferences & trip length { "label": string, "category": "petit_dej"|"repas"|"gouter"|"boissons"|"maison" }`
    );
  }

  const systemInstruction =
    lang === 'fr'
      ? `Tu es un concierge de voyage familial expert (style élégant, concret et pragmatique).
Génère UNIQUEMENT un objet JSON valide contenant les clés demandées.
RÈGLES :
- Écris tout en français naturel, soigné et concis.
- Pour "steps" : respecte STRICTEMENT les "dayIds" fournis, le rythme souhaité (${body.pace || 'balanced'}), le moment d'arrivée J1 (${body.arrivalPeriod || 'non précisé'}) et de départ dernier jour (${body.departurePeriod || 'non précisé'}), les préférences alimentaires (${(body.dietary ?? []).join(', ') || 'aucune'}), les âges des voyageurs, la météo prévue, et le quartier de séjour. Propose de VRAIS lieux/restaurants réputés et adaptés à ${body.destination}.
- Pour "checklist" : adapte à la météo, au transport (${body.transportMode || 'non précisé'}), à la destination (${body.destination}) et aux âges des enfants.
- Pour "groceries" : adapte au type d'hébergement (${body.accommodationType || 'non précisé'}), à la durée (${dayIds.length} jours), aux enfants et au régime alimentaire.
- Tous les montants "costGbp" doivent être estimés dans la devise du voyage (${body.tripCurrency}).
- Retourne UNIQUEMENT du JSON strict sans markdown.`
      : `You are an expert family travel concierge (refined, practical, concrete).
Return ONLY a valid JSON object containing the requested keys.
RULES:
- Write everything in concise, natural English.
- For "steps": strictly use the exact "dayIds" provided, respect pace (${body.pace || 'balanced'}), arrival/departure times, dietary preferences, traveler ages, weather, and neighborhood. Suggest REAL, well-regarded places and restaurants in ${body.destination}.
- For "checklist": tailor to weather, transport (${body.transportMode || 'unspecified'}), destination, and children's ages.
- For "groceries": tailor to accommodation type (${body.accommodationType || 'unspecified'}), trip length (${dayIds.length} days), kids, and dietary preferences.
- All "costGbp" estimates must be in the trip currency (${body.tripCurrency}).
- Return strict JSON only, no markdown.`;

  const balanceEntries = Object.entries(body.tripBalance ?? {})
    .filter(([, pct]) => typeof pct === 'number' && Number.isFinite(pct))
    .sort((a, b) => b[1] - a[1]);
  const balanceDesc =
    balanceEntries.length > 0
      ? balanceEntries.map(([k, pct]) => `${k}: ${pct}%`).join(', ')
      : '';

  const userPrompt = `TRIP PROFILE:
- Destination: ${body.destination}${body.neighborhood ? ` (Neighborhood: ${body.neighborhood})` : ''}
- Dates: ${body.startDate} to ${body.endDate} (${dayIds.length} days: ${dayIds.join(', ')})
- Arrival day 1: ${body.arrivalPeriod || 'unspecified'} | Departure last day: ${body.departurePeriod || 'unspecified'}
- Travelers: ${travelersDesc || 'Family'}
- Main transport: ${body.transportMode || 'unspecified'}
- Accommodation: ${body.accommodationType || 'unspecified'}
- Interests: ${(body.interests ?? []).join(', ') || 'general sightseeing & food'}
- Trip balance (strictly respect these proportions across the itinerary; avoid items at 0%): ${balanceDesc || 'balanced'}
- Pace: ${body.pace || 'balanced'}
- Dietary preferences: ${(body.dietary ?? []).join(', ') || 'none'}
- Special needs: ${(body.specialNeeds ?? []).join(', ') || 'none'}
- Extra note: ${body.freeNote || 'none'}
- Trip currency: ${body.tripCurrency}
- Budget goal: ${body.budgetGoal ? `${body.budgetGoal} ${body.tripCurrency}` : 'not specified'} | Standing: ${body.standing || 'comfort'}
- Destination weather: ${body.weatherSummary || 'not available'}

RETURN A JSON OBJECT WITH ONLY THESE KEYS:
${requestedParts.join('\n')}`;

  try {
    const primaryModel = (Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite').trim();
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

    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.5,
        responseMimeType: 'application/json',
      },
    });

    let geminiRes: Response | null = null;
    let lastStatus = 502;
    let lastErrText = '';

    for (let i = 0; i < candidateModels.length; i += 1) {
      const m = candidateModels[i];
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        m
      )}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
      if (res.ok) {
        geminiRes = res;
        break;
      }
      lastStatus = res.status;
      lastErrText = await res.text();
      if (
        res.status === 404 ||
        res.status === 429 ||
        res.status === 500 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504
      ) {
        if (i < candidateModels.length - 1) {
          await new Promise((r) => setTimeout(r, 500));
        }
        continue;
      }
      break;
    }

    if (!geminiRes) {
      return jsonResponse(
        {
          error:
            lastStatus === 503 || lastStatus === 429
              ? body.language === 'fr'
                ? 'Gemini est momentanément occupé. Réessayez dans quelques secondes.'
                : 'Gemini is momentarily busy. Please try again in a few seconds.'
              : `Gemini error (${lastStatus}): ${lastErrText.slice(0, 180)}`,
        },
        502
      );
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawText =
      geminiJson.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('') ?? '';

    const parsed = extractJsonObject(rawText);
    if (!parsed) {
      return jsonResponse({ error: 'Invalid JSON returned by Gemini' }, 502);
    }

    return jsonResponse(
      {
        checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
        steps: Array.isArray(parsed.steps) ? parsed.steps : [],
        groceries: Array.isArray(parsed.groceries) ? parsed.groceries : [],
      },
      200
    );
  } catch (err: unknown) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected error' },
      500
    );
  }
});
