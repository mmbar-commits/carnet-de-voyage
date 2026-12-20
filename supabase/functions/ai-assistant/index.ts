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

interface AssistantRequest {
  message?: string;
  history?: AssistantHistoryItem[];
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
    const message = (body.message ?? '').trim();
    if (!message) {
      return jsonResponse({ error: 'message is required' }, 400);
    }

    const lang = body.language === 'en' ? 'en' : 'fr';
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
Tu aides la famille à consulter son programme et (si canEdit=true) à proposer des modifications concrètes sur le voyage.
Réponds TOUJOURS en français, de manière concise, chaleureuse et précise.

RÈGLES IMPORTANTES :
- Aujourd'hui nous sommes le ${todayIso}. Le jour actuellement ouvert à l'écran est "${selectedDayId}".
- Si canEdit est false, tu es en mode LECTURE SEULE : réponds uniquement aux questions et retourne TOUJOURS "actions": []. Si l'utilisateur demande une modification, explique gentiment qu'il est en lecture seule.
- Si canEdit est true et que l'utilisateur demande d'ajouter, modifier, déplacer ou supprimer une étape, d'ajouter une dépense, une note pratique ou un élément de check-list, retourne les actions structurées correspondantes dans "actions".
- Utilise EXACTEMENT les "dayId" (YYYY-MM-DD) et "stepId" / "itemId" présents dans le contexte du voyage. Ne jamais inventer un stepId inexistant.
- Pour les horaires ("timeStart", "timeEnd"), utilise le format "HHhMM" (ex. "19h30", "09h00").
- Pour "kind", utilise uniquement : "activite", "repas", ou "transport".
- Pour "bookingStatus", utilise uniquement : "a_reserver", "reserve", "sur_place", ou "entree_libre".
- Pour "category" d'une dépense, utilise uniquement : "activites", "repas", "transports", ou "shopping".
- Chaque action DOIT contenir un champ "summary" court et clair en français (ex. "Ajouter « Dîner Dishoom » · J4 (25 déc.) à 19h30 · 90 £").

FORMAT JSON STRICT À RETOURNER :
{
  "reply": "Ta réponse concise à l'utilisateur",
  "actions": [
    // 0, 1 ou plusieurs actions parmi :
    // { "type": "add_step", "summary": "...", "dayId": "YYYY-MM-DD", "kind": "activite|repas|transport", "transportMode": "avion|train|metro|voiture|taxi|bus|ferry|marche|autre", "timeStart": "19h30", "timeEnd": "21h00", "title": "...", "location": "...", "transport": "...", "description": "...", "bookingStatus": "a_reserver|reserve|sur_place|entree_libre", "costGbp": 90, "costNote": "...", "minAge": 6 }
    // { "type": "update_step", "summary": "...", "stepId": "step-...", "dayId": "YYYY-MM-DD", "timeStart": "...", "timeEnd": "...", "title": "...", "location": "...", "description": "...", "bookingStatus": "...", "costGbp": 50, "done": true, "kind": "..." }
    // { "type": "delete_step", "summary": "...", "stepId": "step-..." }
    // { "type": "add_expense", "summary": "...", "dayId": "YYYY-MM-DD ou global", "title": "...", "category": "activites|repas|transports|shopping", "amountGbp": 45, "paid": false, "forAll": true, "people": ["Aya"], "note": "..." }
    // { "type": "add_checklist", "summary": "...", "label": "...", "category": "papiers|reservations|bagages|enfants" }
    // { "type": "toggle_checklist", "summary": "...", "itemId": "chk-..." }
    // { "type": "add_note", "summary": "...", "title": "...", "content": "...", "mapsQuery": "..." }
  ]
}`
        : `You are the built-in travel assistant for the "Carnet de Voyage" app.
You help travellers check their itinerary and (if canEdit=true) propose concrete trip updates.
ALWAYS reply in concise, warm English.

RULES:
- Today is ${todayIso}. The currently open day on screen is "${selectedDayId}".
- If canEdit is false, you are in READ-ONLY mode: only answer questions and ALWAYS return "actions": []. If asked to edit, politely explain they have read-only access.
- If canEdit is true and the user asks to add, edit, move, or delete a step, add an expense, practical note, or checklist item, return the matching structured items in "actions".
- Use EXACT "dayId" (YYYY-MM-DD) and "stepId" / "itemId" values from the trip context. Never invent an ID.
- Format times as "HHhMM" (e.g. "19h30", "09h00").
- "kind": "activite" | "repas" | "transport".
- "bookingStatus": "a_reserver" | "reserve" | "sur_place" | "entree_libre".
- Expense "category": "activites" | "repas" | "transports" | "shopping".
- Every action MUST include a short, clear "summary" string in English.

STRICT JSON FORMAT:
{
  "reply": "Your concise reply",
  "actions": [ ... ]
}`;

    const userPrompt = `CONTEXTE DU VOYAGE (canEdit=${canEdit}):
${JSON.stringify(trip)}

${historyLines ? `HISTORIQUE RÉCENT:\n${historyLines}\n\n` : ''}DEMANDE DE L'UTILISATEUR:
${message}`;

    const primaryModel = (Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite').trim();
    const candidateModels = Array.from(
      new Set([primaryModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite'])
    );

    const requestPayload = JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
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
