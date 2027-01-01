// Supabase Edge Function: ai-journal
// Generates a warm, editorial Carnet de Voyage journal entry from a day's Planning steps
// using Google Gemini (API key stored securely in Supabase Edge Function Secrets).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface StepInput {
  timeStart: string;
  timeEnd?: string;
  kind?: string;
  transportMode?: string;
  title: string;
  location?: string;
  transport?: string;
  description?: string;
  bookingStatus?: string;
  cost?: number;
  participants?: string[];
}

interface WeatherInput {
  tempMin: number;
  tempMax: number;
  kind: string;
  precipProb?: number;
}

interface RecapDayInput {
  dayNumber: number;
  dateLong: string;
  dayTitle?: string;
  steps: string[];
  memory?: string;
}

interface JournalRequestBody {
  mode?: 'day' | 'trip_recap' | 'video_storyboard';
  tripTitle?: string;
  destination?: string;
  dateRange?: string;
  dayNumber?: number;
  dateLong?: string;
  dayTitle?: string;
  weather?: WeatherInput | null;
  steps?: StepInput[];
  recapDays?: RecapDayInput[];
  totalBudgetLabel?: string;
  people?: string[];
  language?: 'fr' | 'en';
  existingNote?: string;
}

interface GeneratedJournal {
  dayTitle: string;
  subtitle: string;
  marginQuote: string;
  morning: string;
  lunchTitle: string;
  lunch: string;
  afternoon: string;
  logisticsNote: string;
}

interface GeneratedTripRecap {
  headline: string;
  summary: string;
  highlights: string[];
  closingQuote: string;
}

interface GeneratedStoryboardScene {
  dayNumber: number;
  dayLabel: string;
  title: string;
  caption: string;
  mediaHint: 'photo' | 'video';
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

function buildPrompt(input: JournalRequestBody): string {
  const lang = input.language === 'en' ? 'en' : 'fr';
  const steps = Array.isArray(input.steps) ? input.steps : [];

  const stepsText = steps
    .map((s, idx) => {
      const timeRange = s.timeEnd ? `${s.timeStart}–${s.timeEnd}` : s.timeStart;
      const kindTag =
        s.kind === 'repas'
          ? 'REPAS'
          : s.kind === 'transport'
            ? `TRANSPORT(${s.transportMode || 'autre'})`
            : 'ACTIVITÉ';
      const participantsList = Array.isArray(s.participants)
        ? s.participants.map((p) => p.trim()).filter(Boolean)
        : [];
      const parts = [
        `${idx + 1}. [${timeRange}] [${kindTag}] ${s.title}`,
        participantsList.length > 0 ? `Participants: ${participantsList.join(', ')}` : '',
        s.location ? `Lieu/Trajet: ${s.location}` : '',
        s.transport ? `Détails transport/accès: ${s.transport}` : '',
        s.description ? `Notes: ${s.description}` : '',
      ].filter(Boolean);
      return parts.join(' | ');
    })
    .join('\n');

  const weatherText = input.weather
    ? `${input.weather.tempMin}°C / ${input.weather.tempMax}°C (${input.weather.kind}${
        typeof input.weather.precipProb === 'number'
          ? `, pluie ${input.weather.precipProb}%`
          : ''
      })`
    : 'Non renseignée';

  const peopleText =
    Array.isArray(input.people) && input.people.length > 0
      ? input.people.join(', ')
      : 'En famille';

  if (lang === 'en') {
    return `You are the refined editorial writer of "Carnet de Voyage", a private family travel journal with a warm, timeless literary tone (inspired by The Ivy Collection — understated, vivid, personal, never cheesy or overly promotional).

Write the journal page for Day ${input.dayNumber ?? 1} (${input.dateLong || ''}) of the trip "${input.tripTitle || ''}" in ${input.destination || 'the destination'}.
Travellers: ${peopleText}
Weather: ${weatherText}
${input.existingNote ? `Personal note & memories from travellers: ${input.existingNote}` : ''}

Actual steps for this day:
${stepsText}

Strict instructions:
- Write 100% in natural, elegant English.
- Rely STRICTLY and ONLY on the places, meals, transports, and details present in the steps and personal notes above. NEVER invent or mention any neighborhood, landmark, restaurant, or attraction that is not listed above.
- When specific "Participants" are listed on some steps (especially if the group split into parallel programs at overlapping times), naturally mention who did what in parallel before everyone rejoined.
- If there is no explicit lunch step, gently summarize the midday pause or dining moment based on the schedule without inventing a fake venue name.
- Keep paragraphs concise and pleasant to read on mobile (2 to 4 sentences per section).
- Return ONLY a valid JSON object matching this exact schema:
{
  "dayTitle": "Crisp, clear title for the day reflecting ONLY the actual steps above (3 to 7 words, no 'Day X' prefix)",
  "subtitle": "Short evocative poetic subtitle for the day (4 to 8 words)",
  "marginQuote": "One short, memorable handwritten-style quote for the page margin (max 12 words, no quotation marks)",
  "morning": "Narrative paragraph covering the morning steps and atmosphere",
  "lunchTitle": "Short title for the midday / dining pause (2 to 5 words)",
  "lunch": "Narrative paragraph covering lunch or midday break",
  "afternoon": "Narrative paragraph covering afternoon and evening steps",
  "logisticsNote": "Crisp practical pocket note summarizing key times, bookings, transports, or weather tip (2 to 3 sentences)"
}`;
  }

  return `Tu es la plume éditoriale de « Carnet de Voyage », un carnet de voyage privé en famille au style chaleureux, élégant et intemporel (esprit The Ivy Collection — raffiné, vivant, sensible, sans clichés publicitaires).

Rédige la page de journal du Jour ${input.dayNumber ?? 1} (${input.dateLong || ''}) du séjour « ${input.tripTitle || ''} » à ${input.destination || 'destination'}.
Voyageurs : ${peopleText}
Météo : ${weatherText}
${input.existingNote ? `Notes personnelles et souvenirs des voyageurs : ${input.existingNote}` : ''}

Étapes réelles de la journée dans le planning :
${stepsText}

Consignes strictes :
- Rédige 100 % en français fluide, naturel et élégant.
- Appuie-toi STRICTEMENT et UNIQUEMENT sur les lieux, repas, transports et souvenirs présents ci-dessus. N'invente et ne mentionne JAMAIS un quartier, monument, restaurant ou lieu qui ne figure pas dans les étapes ou les notes fournies.
- Si certaines étapes précisent des « Participants » spécifiques (notamment lorsque le groupe s'est divisé en programmes parallèles sur des horaires proches), raconte naturellement qui a fait quoi en parallèle avant les retrouvailles.
- S'il n'y a pas d'étape repas explicite le midi, évoque sobrement la pause déjeuner sans inventer de nom d'établissement.
- Garde des paragraphes agréables à lire sur mobile (2 à 4 phrases par section).
- Retourne UNIQUEMENT un objet JSON valide respectant exactement ce schéma :
{
  "dayTitle": "Titre court et clair pour la journée reflétant UNIQUEMENT les étapes réelles ci-dessus (3 à 7 mots, sans préfixe 'Jour X')",
  "subtitle": "Court sous-titre évocateur de la journée (4 à 8 mots)",
  "marginQuote": "Une courte phrase manuscrite poétique pour la marge (max 12 mots, sans guillemets)",
  "morning": "Paragraphe racontant la matinée, les trajets et l'ambiance",
  "lunchTitle": "Titre court pour la pause déjeuner ou gourmande (2 à 5 mots)",
  "lunch": "Paragraphe racontant le déjeuner ou la pause de mi-journée",
  "afternoon": "Paragraphe racontant l'après-midi et la soirée",
  "logisticsNote": "Mémo logistique concis résumant les horaires clés, réservations, transports ou conseil météo (2 à 3 phrases)"
}`;
}

function sanitizeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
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

  // Verify the caller is a real authenticated Supabase user
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired session' }, 401);
  }

  const apiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'GEMINI_API_KEY_MISSING',
        message: 'GEMINI_API_KEY secret is not configured in Supabase Edge Functions.',
      },
      503
    );
  }

  let body: JournalRequestBody;
  try {
    body = (await req.json()) as JournalRequestBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const isTripRecap = body.mode === 'trip_recap';
  const isVideoStoryboard = body.mode === 'video_storyboard';
  if (!isTripRecap && !isVideoStoryboard && (!Array.isArray(body.steps) || body.steps.length === 0)) {
    return jsonResponse({ error: 'At least one step is required to draft the journal.' }, 400);
  }
  if ((isTripRecap || isVideoStoryboard) && (!Array.isArray(body.recapDays) || body.recapDays.length === 0)) {
    return jsonResponse({ error: 'At least one day is required.' }, 400);
  }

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

  const buildTripRecapPrompt = (input: JournalRequestBody): string => {
    const lang = input.language === 'en' ? 'en' : 'fr';
    const peopleText =
      Array.isArray(input.people) && input.people.length > 0
        ? input.people.join(', ')
        : lang === 'en'
          ? 'Family'
          : 'En famille';
    const daysText = (input.recapDays ?? [])
      .map((d) => {
        const lines = [
          `Day ${d.dayNumber} (${d.dateLong})${d.dayTitle ? ` — ${d.dayTitle}` : ''}`,
          d.steps.length > 0 ? `  Visited/done: ${d.steps.join(' ; ')}` : '',
          d.memory ? `  Personal memory: ${d.memory}` : '',
        ].filter(Boolean);
        return lines.join('\n');
      })
      .join('\n\n');

    if (lang === 'en') {
      return `You are the warm, refined editorial writer of "Carnet de Voyage", a private family travel journal.
Write a heartfelt end-of-trip souvenir recap for "${input.tripTitle || ''}" in ${input.destination || ''} (${input.dateRange || ''}).
Travellers: ${peopleText}
${input.totalBudgetLabel ? `Total spent: ${input.totalBudgetLabel}` : ''}

Trip days & memories:
${daysText}

Strict instructions:
- Write 100% in natural, warm, understated English.
- Only mention places and moments that actually appear in the provided days and memories. Never invent places.
- Return ONLY a valid JSON object with exact keys:
  - "headline": A poetic 4-8 word souvenir title for the whole trip.
  - "summary": 2 short warm paragraphs (max 110 words total) capturing the spirit and arc of the journey.
  - "highlights": An array of 4 to 5 concise highlight strings (1 short sentence each, capturing the best moments/places).
  - "closingQuote": One memorable 1-sentence closing souvenir quote (no surrounding quotation marks).`;
    }

    return `Tu es la plume éditoriale chaleureuse et raffinée de « Carnet de Voyage », un carnet de voyage familial privé (ton élégant, personnel, jamais cliché).
Rédige un bilan souvenir de fin de séjour pour « ${input.tripTitle || ''} » à ${input.destination || ''} (${input.dateRange || ''}).
Voyageurs : ${peopleText}
${input.totalBudgetLabel ? `Budget total : ${input.totalBudgetLabel}` : ''}

Journées et souvenirs du séjour :
${daysText}

Consignes strictes :
- Écris 100 % en français naturel, sensible et soigné.
- Ne mentionne QUE les lieux et moments réellement présents dans les journées et souvenirs fournis. N'invente aucun lieu.
- Retourne UNIQUEMENT un objet JSON valide avec ces clés exactes :
  - "headline" : Un titre souvenir poétique de 4 à 8 mots résumant tout le voyage.
  - "summary" : 2 courts paragraphes chaleureux (110 mots maximum au total) capturant l'ambiance et le fil du séjour.
  - "highlights" : Un tableau de 4 à 5 moments forts concis (1 courte phrase chacun, sur les meilleurs lieux ou instants vécus).
  - "closingQuote" : Une belle phrase souvenir de conclusion (sans guillemets autour).`;
  };

  const buildVideoStoryboardPrompt = (input: JournalRequestBody): string => {
    const lang = input.language === 'en' ? 'en' : 'fr';
    const peopleText =
      Array.isArray(input.people) && input.people.length > 0
        ? input.people.join(', ')
        : lang === 'en'
          ? 'Family'
          : 'En famille';
    const daysText = (input.recapDays ?? [])
      .map((d) => {
        const lines = [
          `Day ${d.dayNumber} (${d.dateLong})${d.dayTitle ? ` — ${d.dayTitle}` : ''}`,
          d.steps.length > 0 ? `  Visited/done: ${d.steps.join(' ; ')}` : '',
          d.memory ? `  Personal memory: ${d.memory}` : '',
        ].filter(Boolean);
        return lines.join('\n');
      })
      .join('\n\n');

    if (lang === 'en') {
      return `You are the creative director of "Carnet de Voyage", crafting a 45-second family souvenir video storyboard for "${input.tripTitle || ''}" in ${input.destination || ''} (${input.dateRange || ''}).
Travellers: ${peopleText}

Trip days & memories:
${daysText}

Strict instructions:
- Select 6 to 8 chronological key moments spread across the trip so the family can attach a matching photo or short video clip to each scene.
- Only reference real places/moments from the provided trip days and memories. Never invent places.
- Return ONLY a valid JSON object with key "scenes", an array of 6 to 8 objects, each with:
  - "dayNumber": integer day number
  - "dayLabel": short label like "Day 3 · Dec 24"
  - "title": crisp 2-5 word scene title (e.g. "Natural History Museum")
  - "caption": warm 1-sentence subtitle (max 12 words) to overlay on the video
  - "mediaHint": either "photo" or "video" (suggest "video" for lively/action moments, "photo" for landmarks/portraits)`;
    }

    return `Tu es le directeur artistique de « Carnet de Voyage » et tu prépares le storyboard d'une vidéo souvenir familiale de 45 secondes pour « ${input.tripTitle || ''} » à ${input.destination || ''} (${input.dateRange || ''}).
Voyageurs : ${peopleText}

Journées et souvenirs du séjour :
${daysText}

Consignes strictes :
- Sélectionne 6 à 8 moments forts chronologiques répartis sur le séjour afin que la famille puisse associer une photo ou un court clip vidéo à chaque scène.
- Ne mentionne QUE des lieux et moments réellement présents dans les données fournies. N'invente aucun lieu.
- Retourne UNIQUEMENT un objet JSON valide avec la clé "scenes", un tableau de 6 à 8 objets contenant chacun :
  - "dayNumber" : numéro entier du jour
  - "dayLabel" : libellé court (ex. "J3 · 24 déc.")
  - "title" : titre court de 2 à 5 mots (ex. "Natural History Museum")
  - "caption" : courte légende souvenir (12 mots max) à afficher sur la vidéo
  - "mediaHint" : "photo" ou "video" (suggère "video" pour les moments animés, "photo" pour les lieux/portraits)`;
  };

  const prompt = isVideoStoryboard
    ? buildVideoStoryboardPrompt(body)
    : isTripRecap
      ? buildTripRecapPrompt(body)
      : buildPrompt(body);

  try {
    const requestBody = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.7,
        maxOutputTokens: 1400,
      },
    });

    let geminiRes: Response | null = null;
    let usedModel = primaryModel;
    let lastStatus = 502;
    let lastErrText = '';
    let sawBusy = false;

    for (let i = 0; i < candidateModels.length; i += 1) {
      const m = candidateModels[i];
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          m
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        }
      );
      if (res.ok) {
        geminiRes = res;
        usedModel = m;
        break;
      }
      if (res.status === 429 || res.status === 503) {
        sawBusy = true;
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
          error: sawBusy ? 'GEMINI_BUSY' : 'GEMINI_UPSTREAM_ERROR',
          status: lastStatus,
          message:
            sawBusy || lastStatus === 503 || lastStatus === 429
              ? body.language === 'en'
                ? 'Gemini is temporarily busy. Please try again in a few seconds.'
                : 'Gemini est momentanément occupé. Réessayez dans quelques secondes.'
              : lastErrText.slice(0, 300),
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
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    if (!rawText) {
      return jsonResponse({ error: 'Empty response from Gemini' }, 502);
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    if (isVideoStoryboard) {
      const parsedBoard = JSON.parse(cleaned) as { scenes?: Partial<GeneratedStoryboardScene>[] };
      const scenes: GeneratedStoryboardScene[] = Array.isArray(parsedBoard.scenes)
        ? parsedBoard.scenes
            .map((sc, idx) => ({
              dayNumber:
                typeof sc.dayNumber === 'number' && Number.isFinite(sc.dayNumber)
                  ? Math.max(1, Math.round(sc.dayNumber))
                  : idx + 1,
              dayLabel: sanitizeString(
                sc.dayLabel,
                body.language === 'en' ? `Day ${idx + 1}` : `J${idx + 1}`
              ),
              title: sanitizeString(sc.title, ''),
              caption: sanitizeString(sc.caption, ''),
              mediaHint: sc.mediaHint === 'video' ? ('video' as const) : ('photo' as const),
            }))
            .filter((sc) => sc.title.length > 0)
            .slice(0, 10)
        : [];
      if (scenes.length === 0) {
        return jsonResponse({ error: 'Incomplete storyboard output from Gemini' }, 502);
      }
      return jsonResponse({ scenes, model: usedModel }, 200);
    }

    if (isTripRecap) {
      const parsedRecap = JSON.parse(cleaned) as Partial<GeneratedTripRecap>;
      const recap: GeneratedTripRecap = {
        headline: sanitizeString(parsedRecap.headline, body.tripTitle || ''),
        summary: sanitizeString(parsedRecap.summary, ''),
        highlights: Array.isArray(parsedRecap.highlights)
          ? parsedRecap.highlights
              .map((h) => sanitizeString(h, ''))
              .filter((h) => h.length > 0)
              .slice(0, 6)
          : [],
        closingQuote: sanitizeString(parsedRecap.closingQuote, '').replace(
          /^[«"“]+|[»"”]+$/g,
          ''
        ),
      };
      if (!recap.summary && recap.highlights.length === 0) {
        return jsonResponse({ error: 'Incomplete recap output from Gemini' }, 502);
      }
      return jsonResponse({ recap, model: usedModel }, 200);
    }

    const parsed = JSON.parse(cleaned) as Partial<GeneratedJournal>;

    const journal: GeneratedJournal = {
      dayTitle: sanitizeString(parsed.dayTitle, sanitizeString(parsed.subtitle, '')),
      subtitle: sanitizeString(parsed.subtitle, sanitizeString(parsed.dayTitle, '')),
      marginQuote: sanitizeString(parsed.marginQuote, '').replace(/^[«"“]+|[»"”]+$/g, ''),
      morning: sanitizeString(parsed.morning, ''),
      lunchTitle: sanitizeString(
        parsed.lunchTitle,
        body.language === 'en' ? 'Midday pause' : 'Pause déjeuner'
      ),
      lunch: sanitizeString(parsed.lunch, ''),
      afternoon: sanitizeString(parsed.afternoon, ''),
      logisticsNote: sanitizeString(parsed.logisticsNote, ''),
    };

    if (!journal.morning && !journal.afternoon) {
      return jsonResponse({ error: 'Incomplete journal output from Gemini' }, 502);
    }

    return jsonResponse({ journal, model: usedModel }, 200);
  } catch (err: unknown) {
    return jsonResponse(
      {
        error: 'AI_JOURNAL_FAILED',
        message: err instanceof Error ? err.message : 'Unexpected error',
      },
      500
    );
  }
});
