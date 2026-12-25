// Supabase Edge Function: ai-assistant
// Natural-language travel assistant for Carnet de Voyage powered by Gemini 2.5 Flash.
// Understands the active trip context and returns a concise reply + structured,
// user-confirmable actions (add/update/delete steps, expenses, checklist, notes).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface AssistantHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface AssistantAttachment {
  name?: string;
  mimeType: string;
  data: string; // base64 without data: prefix
}

interface AssistantRequest {
  message?: string;
  history?: AssistantHistoryItem[];
  attachments?: AssistantAttachment[];
  canEdit?: boolean;
  language?: 'fr' | 'en';
  todayIso?: string;
  selectedDayId?: string;
  trip?: {
    title?: string;
    destination?: string;
    currency?: string;
    people?: string[];
    days?: Array<{
      id: string;
      dayNumber: number;
      dateShort: string;
      weekdayFull: string;
      title: string;
    }>;
    steps?: Array<{
      id: string;
      dayId: string;
      timeStart: string;
      timeEnd?: string;
      kind?: string;
      title: string;
      location?: string;
      bookingStatus?: string;
      costGbp?: number;
      done?: boolean;
    }>;
    flights?: Array<{
      direction?: string;
      flightNumber: string;
      airline?: string;
      date?: string;
      from?: string;
      to?: string;
      departure?: string;
      arrival?: string;
      fromTerminal?: string;
      toTerminal?: string;
    }>;
    checklist?: Array<{
      id: string;
      label: string;
      checked: boolean;
    }>;
  };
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

    const body = (await req.json()) as AssistantRequest;
    const lang = body.language === 'en' ? 'en' : 'fr';

    const ALLOWED_MIMES = new Set([
      'application/pdf',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
    ]);

    const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    const attachments: AssistantAttachment[] = [];
    for (const att of rawAttachments.slice(0, 3)) {
      if (!att || typeof att.mimeType !== 'string' || typeof att.data !== 'string') continue;
      const mime = att.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : att.mimeType.toLowerCase();
      if (!ALLOWED_MIMES.has(mime)) continue;
      const cleanData = att.data.replace(/^data:[^;]+;base64,/, '').trim();
      if (!cleanData || cleanData.length > 7_000_000) continue; // ~5 MB raw
      attachments.push({
        name: typeof att.name === 'string' ? att.name.slice(0, 120) : undefined,
        mimeType: mime,
        data: cleanData,
      });
    }

    const rawMessage = (body.message ?? '').trim();
    const message =
      rawMessage ||
      (attachments.length > 0
        ? lang === 'fr'
          ? 'Analyse ce(s) document(s) de réservation et propose les étapes ou mises à jour correspondantes pour le voyage.'
          : 'Analyze the attached booking document(s) and propose the corresponding trip steps or updates.'
        : '');

    if (!message) {
      return jsonResponse({ error: 'message or attachments required' }, 400);
    }

    const canEdit = Boolean(body.canEdit);
    const todayIso = body.todayIso || new Date().toISOString().slice(0, 10);
    const selectedDayId = body.selectedDayId || '';
    const trip = body.trip ?? {};

    const historyLines = (body.history ?? [])
      .slice(-6)
      .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`)
      .join('\n');

    const systemInstruction =
      lang === 'fr'
        ? `Tu es l'assistant de voyage intégré dans l'application "Carnet de Voyage".
Tu aides la famille à consulter son programme, analyser des justificatifs de réservation (PDF ou images) et (si canEdit=true) proposer des modifications concrètes sur le voyage.
Réponds TOUJOURS en français, de manière concise, chaleureuse et précise.

RÈGLES IMPORTANTES :
- Aujourd'hui nous sommes le ${todayIso}. Le jour actuellement ouvert à l'écran est "${selectedDayId}".
- Si canEdit est false, tu es en mode LECTURE SEULE : réponds uniquement aux questions et retourne TOUJOURS "actions": []. Si l'utilisateur demande une modification, explique gentiment qu'il est en lecture seule.
- Si l'utilisateur joint une image ou un PDF de réservation (activité, musée, restaurant, train, vol, spectacle...) :
  * Extrais le titre, la date exacte (YYYY-MM-DD), l'horaire de début/fin (HHhMM), le lieu/adresse, le n° de réservation (à mettre dans description ou costNote), et le prix total si mentionné.
  * Mets bookingStatus à "reserve".
  * Si une étape correspondante existe DÉJÀ ce jour-là dans le Planning (ex. déjà planifiée "a_reserver"), propose "update_step" avec son stepId exact pour la passer en "reserve" et compléter horaires/prix/référence au lieu de créer un doublon.
  * Sinon, propose "add_step" (ou "add_flight" s'il s'agit d'un billet d'avion avec n° de vol, aéroports et horaires).
- Utilise EXACTEMENT les "dayId" (YYYY-MM-DD) et "stepId" / "itemId" présents dans le contexte du voyage. Ne jamais inventer un stepId inexistant.
- Pour les horaires ("timeStart", "timeEnd"), utilise le format "HHhMM" (ex. "19h30", "09h00").
- Pour "kind", utilise uniquement : "activite", "repas", ou "transport".
- Pour "bookingStatus", utilise uniquement : "a_reserver", "reserve", "sur_place", ou "entree_libre".
- Pour "category" d'une dépense, utilise uniquement : "logement", "activites", "repas", "courses", "transports", "shopping", "cadeaux", ou "extras".
- Chaque action DOIT contenir un champ "summary" court et clair en français (ex. "Ajouter « British Museum (Réservé) » · J2 (23 déc.) à 10h00 · Réf. BM123").

FORMAT JSON STRICT À RETOURNER :
{
  "reply": "Ta réponse concise à l'utilisateur",
  "actions": [
    // 0, 1 ou plusieurs actions parmi :
    // { "type": "add_step", "summary": "...", "dayId": "YYYY-MM-DD", "kind": "activite|repas|transport", "transportMode": "avion|train|metro|voiture|taxi|bus|ferry|marche|autre", "timeStart": "19h30", "timeEnd": "21h00", "title": "...", "location": "...", "transport": "...", "description": "...", "bookingStatus": "a_reserver|reserve|sur_place|entree_libre", "costGbp": 90, "costNote": "...", "minAge": 6 }
    // { "type": "update_step", "summary": "...", "stepId": "step-...", "dayId": "YYYY-MM-DD", "timeStart": "...", "timeEnd": "...", "title": "...", "location": "...", "description": "...", "bookingStatus": "...", "costGbp": 50, "done": true, "kind": "..." }
    // { "type": "delete_step", "summary": "...", "stepId": "step-..." }
    // { "type": "add_flight", "summary": "...", "direction": "outbound|inbound|other", "flightNumber": "AF1597", "airline": "Air France", "date": "YYYY-MM-DD", "from": "Casablanca (CMN)", "to": "Paris (CDG)", "departure": "13h05", "arrival": "16h20", "fromTerminal": "T1", "toTerminal": "2E", "gateNote": "...", "baggageNote": "..." }
    // { "type": "add_expense", "summary": "...", "dayId": "YYYY-MM-DD ou global", "title": "...", "category": "logement|activites|repas|courses|transports|shopping|cadeaux|extras", "amountGbp": 45, "paid": false, "forAll": true, "people": ["Aya"], "note": "..." }
    // { "type": "add_checklist", "summary": "...", "label": "...", "category": "papiers|reservations|bagages|enfants" }
    // { "type": "toggle_checklist", "summary": "...", "itemId": "chk-..." }
    // { "type": "add_note", "summary": "...", "title": "...", "content": "...", "mapsQuery": "..." }
  ]
}`
        : `You are the built-in travel assistant for the "Carnet de Voyage" app.
You help travellers check their itinerary, parse booking confirmations (PDFs or screenshots/images), and (if canEdit=true) propose concrete trip updates.
ALWAYS reply in concise, warm English.

RULES:
- Today is ${todayIso}. The currently open day on screen is "${selectedDayId}".
- If canEdit is false, you are in READ-ONLY mode: only answer questions and ALWAYS return "actions": []. If asked to edit, politely explain they have read-only access.
- If the user attaches a booking PDF or image (activity, museum, restaurant, train, flight, show...):
  * Extract title, exact date (YYYY-MM-DD), start/end time (HHhMM), location/address, booking reference (in description or costNote), and total price if shown.
  * Set bookingStatus to "reserve".
  * If a matching step ALREADY exists on that day, propose "update_step" with its exact stepId to mark it "reserve" and update details instead of duplicating it.
  * Otherwise propose "add_step" (or "add_flight" for flight tickets).
- Use EXACT "dayId" (YYYY-MM-DD) and "stepId" / "itemId" values from the trip context. Never invent an ID.
- Format times as "HHhMM" (e.g. "19h30", "09h00").
- "kind": "activite" | "repas" | "transport".
- "bookingStatus": "a_reserver" | "reserve" | "sur_place" | "entree_libre".
- Expense "category": "logement" | "activites" | "repas" | "courses" | "transports" | "shopping" | "cadeaux" | "extras".
- Every action MUST include a short, clear "summary" string in English.

STRICT JSON FORMAT:
{
  "reply": "Your concise reply",
  "actions": [ ... ]
}`;

    const userPrompt = `CONTEXTE DU VOYAGE (canEdit=${canEdit}):
${JSON.stringify(trip)}

${historyLines ? `HISTORIQUE RÉCENT:\n${historyLines}\n\n` : ''}${attachments.length > 0 ? `PIÈCES JOINTES (${attachments.length}): ${attachments.map((a) => a.name || a.mimeType).join(', ')}\n\n` : ''}DEMANDE DE L'UTILISATEUR:
${message}`;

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
    );

    const userParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [
      { text: userPrompt },
      ...attachments.map((att) => ({
        inlineData: { mimeType: att.mimeType, data: att.data },
      })),
    ];

    const requestPayload = JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: userParts }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
      },
    });

    let geminiRes: Response | null = null;
    let lastErrStatus = 502;
    let lastErrText = '';

    for (let i = 0; i < candidateModels.length; i += 1) {
      const m = candidateModels[i];
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
      const res = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestPayload,
      });
      if (res.ok) {
        geminiRes = res;
        break;
      }
      lastErrStatus = res.status;
      lastErrText = await res.text();
      if (res.status === 503 || res.status === 429 || res.status === 404) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      break;
    }

    if (!geminiRes) {
      return jsonResponse(
        {
          error:
            lastErrStatus === 503 || lastErrStatus === 429
              ? lang === 'fr'
                ? 'Gemini est momentanément surchargé. Réessayez dans quelques secondes.'
                : 'Gemini is momentarily busy. Please try again in a few seconds.'
              : `Gemini error (${lastErrStatus}): ${lastErrText.slice(0, 240)}`,
        },
        502
      );
    }

    const geminiData = await geminiRes.json();
    const rawText: string =
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    let parsed: { reply?: string; actions?: unknown[] };
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return jsonResponse(
        {
          reply:
            cleaned ||
            (lang === 'fr'
              ? 'Désolé, je n’ai pas bien compris la demande.'
              : 'Sorry, I did not quite understand that request.'),
          actions: [],
        },
        200
      );
    }

    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : lang === 'fr'
          ? 'Voici ce que je vous propose :'
          : 'Here is what I suggest:';

    const actions =
      canEdit && Array.isArray(parsed.actions) ? parsed.actions.slice(0, 10) : [];

    return jsonResponse({ reply, actions }, 200);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    return jsonResponse({ error: message }, 500);
  }
});
