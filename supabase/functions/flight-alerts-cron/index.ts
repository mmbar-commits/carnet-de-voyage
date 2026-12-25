// Supabase Edge Function: flight-alerts-cron
// Checks active flights across trips and sends Web Push notifications for:
//   #2 Eve reminder (documents & baggage, ~20:00 the evening before)
//   #3 Airport departure reminder (~3h before scheduled departure)
//   #4 Boarding gate reminder (~1h before departure, ONLY if gate number is known)
//   #6 Live delay alert (>= 15 min delay)
//   #7 Live gate / terminal change alert
//   #8 Landed alert ("Bien atterri !")

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface TripFlight {
  id: string;
  direction?: 'outbound' | 'inbound' | 'other';
  flightNumber: string;
  airline?: string;
  date?: string; // YYYY-MM-DD
  from?: string;
  to?: string;
  departure?: string; // HH:MM or HHhMM
  arrival?: string;
  fromTerminal?: string;
  toTerminal?: string;
  gate?: string;
  gateNote?: string;
  baggageNote?: string;
}

interface TripSyncRow {
  family_code: string;
  payload: {
    meta?: { title?: string; timezone?: string };
    flights?: TripFlight[];
  };
}

interface FlightNotifStateRow {
  family_code: string;
  flight_id: string;
  sent_keys: string[];
  last_checked_at: string | null;
  last_status: string | null;
  last_delay_min: number | null;
  last_gate: string | null;
  last_terminal: string | null;
}

interface LiveFlightStatus {
  status: 'scheduled' | 'active' | 'landed' | 'cancelled' | 'unknown';
  delayMin: number | null;
  estimatedDeparture: string | null;
  gate: string | null;
  terminal: string | null;
}

interface PushSubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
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

function parseTimeHM(raw?: string): { h: number; m: number } | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d{1,2})\s*[h:]\s*(\d{2})$/i);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return { h, m };
}

/**
 * Returns local calendar date (YYYY-MM-DD) and minutes since midnight in the given timezone.
 */
function getNowInTimezone(timezone?: string): { dateIso: string; minutesOfDay: number } {
  const now = new Date();
  let tz = timezone || 'Europe/Paris';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const mo = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const mi = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    if (y && mo && d) {
      return {
        dateIso: `${y}-${mo}-${d}`,
        minutesOfDay: (h === 24 ? 0 : h) * 60 + mi,
      };
    }
  } catch {
    tz = 'UTC';
  }
  const y = now.getUTCFullYear();
  const mo = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return {
    dateIso: `${y}-${mo}-${d}`,
    minutesOfDay: now.getUTCHours() * 60 + now.getUTCMinutes(),
  };
}

function dayDiffIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.round((b - a) / 86_400_000);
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

async function fetchLiveFlightStatus(
  flightNumber: string,
  dateIso: string,
  airlabsKey: string | undefined,
  geminiKey: string | undefined
): Promise<LiveFlightStatus | null> {
  // 1. Prefer AirLabs real-time API if configured (free 1,000 req/mo, exact gate/delay/landed)
  if (airlabsKey) {
    try {
      const url = `https://airlabs.co/api/v9/flight?flight_iata=${encodeURIComponent(flightNumber)}&api_key=${encodeURIComponent(airlabsKey)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const r = data?.response;
        if (r && typeof r === 'object') {
          const rawStatus = String(r.status ?? '').toLowerCase();
          const status: LiveFlightStatus['status'] =
            rawStatus === 'landed'
              ? 'landed'
              : rawStatus === 'en-route' || rawStatus === 'active'
                ? 'active'
                : rawStatus === 'cancelled'
                  ? 'cancelled'
                  : rawStatus === 'scheduled'
                    ? 'scheduled'
                    : 'unknown';
          return {
            status,
            delayMin: typeof r.dep_delayed === 'number' ? r.dep_delayed : null,
            estimatedDeparture:
              typeof r.dep_estimated === 'string'
                ? r.dep_estimated.slice(11, 16)
                : null,
            gate: typeof r.dep_gate === 'string' && r.dep_gate.trim() ? r.dep_gate.trim() : null,
            terminal:
              typeof r.dep_terminal === 'string' && r.dep_terminal.trim()
                ? r.dep_terminal.trim()
                : null,
          };
        }
      }
    } catch {
      // Fall back to Gemini search grounding
    }
  }

  // 2. Fallback: Gemini 2.5 Flash with Google Search grounding
  if (!geminiKey) return null;
  try {
    const prompt = `Check the live flight status right now for flight ${flightNumber} on ${dateIso}.
Respond ONLY with a valid JSON object (no markdown, no extra text):
{
  "status": "scheduled" | "active" | "landed" | "cancelled" | "unknown",
  "delayMin": number or null (departure delay in minutes if delayed, else 0 or null),
  "estimatedDeparture": "HH:MM" or null,
  "gate": "boarding gate number like B14" or null (only if officially published),
  "terminal": "departure terminal like Terminal 1" or null
}
Never invent a gate or delay if not confirmed.`;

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
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 512 },
    });

    let res: Response | null = null;
    for (let i = 0; i < candidateModels.length; i += 1) {
      const m = candidateModels[i];
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const attempt = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
      if (attempt.ok) {
        res = attempt;
        break;
      }
      if (
        attempt.status === 404 ||
        attempt.status === 429 ||
        attempt.status === 500 ||
        attempt.status === 502 ||
        attempt.status === 503 ||
        attempt.status === 504
      ) {
        if (i < candidateModels.length - 1) {
          await new Promise((r) => setTimeout(r, 450));
        }
        continue;
      }
      break;
    }
    if (!res) return null;
    const data = await res.json();
    const parts: Array<{ text?: string }> = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('\n');
    const parsed = extractJsonObject(text);
    if (!parsed) return null;

    const rawStatus = String(parsed.status ?? 'unknown').toLowerCase();
    const status: LiveFlightStatus['status'] =
      rawStatus === 'landed' ||
      rawStatus === 'active' ||
      rawStatus === 'scheduled' ||
      rawStatus === 'cancelled'
        ? rawStatus
        : 'unknown';

    return {
      status,
      delayMin:
        typeof parsed.delayMin === 'number' && Number.isFinite(parsed.delayMin)
          ? Math.round(parsed.delayMin)
          : null,
      estimatedDeparture:
        typeof parsed.estimatedDeparture === 'string' && parsed.estimatedDeparture.trim()
          ? parsed.estimatedDeparture.trim()
          : null,
      gate:
        typeof parsed.gate === 'string' && parsed.gate.trim()
          ? parsed.gate.trim()
          : null,
      terminal:
        typeof parsed.terminal === 'string' && parsed.terminal.trim()
          ? parsed.terminal.trim()
          : null,
    };
  } catch {
    return null;
  }
}

async function sendPushToTripMembers(
  adminClient: ReturnType<typeof createClient>,
  familyCode: string,
  title: string,
  body: string,
  tag: string
): Promise<number> {
  const { data: members } = await adminClient
    .from('trip_members')
    .select('email, user_id')
    .eq('family_code', familyCode);

  if (!members || members.length === 0) return 0;

  const emails = Array.from(
    new Set(
      (members as Array<{ email?: string }>)
        .map((m) => m.email?.toLowerCase())
        .filter((e): e is string => Boolean(e))
    )
  );
  if (emails.length === 0) return 0;

  const { data: subs } = await adminClient
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('email', emails);

  const rows = (subs ?? []) as PushSubRow[];
  if (rows.length === 0) return 0;

  const payload = JSON.stringify({
    title,
    body,
    tag,
    url: `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(familyCode)}&tab=infos`,
  });

  let sent = 0;
  const expiredIds: string[] = [];

  for (const sub of rows) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        payload
      );
      sent += 1;
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        expiredIds.push(sub.id);
      }
    }
  }

  if (expiredIds.length > 0) {
    await adminClient.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return sent;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:carnet-de-voyage@example.com';
    const airlabsKey = Deno.env.get('AIRLABS_API_KEY');
    const geminiKey = Deno.env.get('GEMINI_API_KEY');

    if (!supabaseUrl || !supabaseServiceKey || !vapidPublicKey || !vapidPrivateKey) {
      return jsonResponse({ error: 'Missing required Supabase or VAPID secrets' }, 500);
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: trips, error: tripsErr } = await adminClient
      .from('trip_sync')
      .select('family_code, payload');

    if (tripsErr) {
      return jsonResponse({ error: tripsErr.message }, 500);
    }

    let flightsChecked = 0;
    let notificationsSent = 0;

    for (const trip of (trips ?? []) as TripSyncRow[]) {
      const flights = trip.payload?.flights;
      if (!Array.isArray(flights) || flights.length === 0) continue;

      const tripTitle = trip.payload?.meta?.title || trip.family_code;
      const tz = trip.payload?.meta?.timezone || 'Europe/Paris';
      const nowLocal = getNowInTimezone(tz);

      for (const flight of flights) {
        if (!flight?.id || !flight.flightNumber || !flight.date) continue;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(flight.date)) continue;

        const daysUntil = dayDiffIso(nowLocal.dateIso, flight.date);
        // Only inspect flights between yesterday (-1) and tomorrow (+1)
        if (daysUntil < -1 || daysUntil > 1) continue;

        flightsChecked += 1;

        const { data: stateRow } = await adminClient
          .from('flight_notification_state')
          .select('*')
          .eq('family_code', trip.family_code)
          .eq('flight_id', flight.id)
          .maybeSingle();

        const currentState: FlightNotifStateRow = (stateRow as FlightNotifStateRow | null) ?? {
          family_code: trip.family_code,
          flight_id: flight.id,
          sent_keys: [],
          last_checked_at: null,
          last_status: null,
          last_delay_min: null,
          last_gate: null,
          last_terminal: null,
        };

        const sentSet = new Set<string>(currentState.sent_keys ?? []);
        let stateDirty = false;

        const depHM = parseTimeHM(flight.departure);
        const arrHM = parseTimeHM(flight.arrival);
        const minutesUntilDep =
          depHM !== null
            ? daysUntil * 1440 + (depHM.h * 60 + depHM.m) - nowLocal.minutesOfDay
            : null;
        const minutesUntilArr =
          arrHM !== null
            ? daysUntil * 1440 + (arrHM.h * 60 + arrHM.m) - nowLocal.minutesOfDay
            : minutesUntilDep !== null
              ? minutesUntilDep + 180
              : null;

        // #2 — Eve documents & baggage reminder (evening before, 19:30–21:30 local)
        if (
          daysUntil === 1 &&
          nowLocal.minutesOfDay >= 19 * 60 + 30 &&
          nowLocal.minutesOfDay <= 21 * 60 + 30 &&
          !sentSet.has('eve_docs')
        ) {
          const termPart = flight.fromTerminal ? ` (${flight.fromTerminal})` : '';
          const bagPart = flight.baggageNote ? ` · ${flight.baggageNote}` : '';
          const count = await sendPushToTripMembers(
            adminClient,
            trip.family_code,
            `${tripTitle} · Vol demain`,
            `Vol ${flight.flightNumber}${flight.departure ? ` à ${flight.departure}` : ''}${termPart} — pensez aux passeports et cartes d’embarquement${bagPart}.`,
            `flight-eve-${flight.id}`
          );
          notificationsSent += count;
          sentSet.add('eve_docs');
          stateDirty = true;
        }

        // #3 — Airport departure reminder (~3h before departure: 150–195 min before)
        if (
          minutesUntilDep !== null &&
          minutesUntilDep <= 195 &&
          minutesUntilDep >= 150 &&
          !sentSet.has('airport_h3')
        ) {
          const termPart = flight.fromTerminal ? ` — ${flight.fromTerminal}` : '';
          const routePart = flight.from ? ` (${flight.from})` : '';
          const count = await sendPushToTripMembers(
            adminClient,
            trip.family_code,
            `Direction l’aéroport · ${flight.flightNumber}`,
            `Décollage prévu à ${flight.departure}${termPart}${routePart}.`,
            `flight-h3-${flight.id}`
          );
          notificationsSent += count;
          sentSet.add('airport_h3');
          stateDirty = true;
        }

        // Live flight status window: from 4h before departure until 2h after arrival
        const inLiveWindow =
          minutesUntilDep !== null &&
          minutesUntilDep <= 240 &&
          (minutesUntilArr === null || minutesUntilArr >= -120) &&
          !sentSet.has('landed');

        let liveGate = currentState.last_gate || flight.gate || null;
        let liveTerminal = currentState.last_terminal || flight.fromTerminal || null;

        if (inLiveWindow) {
          const lastCheckedMs = currentState.last_checked_at
            ? Date.parse(currentState.last_checked_at)
            : 0;
          const elapsedMin = (Date.now() - lastCheckedMs) / 60_000;

          if (elapsedMin >= 25) {
            const live = await fetchLiveFlightStatus(
              flight.flightNumber,
              flight.date,
              airlabsKey,
              geminiKey
            );
            currentState.last_checked_at = new Date().toISOString();
            stateDirty = true;

            if (live) {
              // #6 — Delay alert (>= 15 min, and changed by >= 15 min from last alert)
              if (
                typeof live.delayMin === 'number' &&
                live.delayMin >= 15 &&
                (currentState.last_delay_min === null ||
                  Math.abs(live.delayMin - currentState.last_delay_min) >= 15)
              ) {
                const estPart = live.estimatedDeparture
                  ? ` (nouveau départ ${live.estimatedDeparture})`
                  : '';
                const count = await sendPushToTripMembers(
                  adminClient,
                  trip.family_code,
                  `Retard vol ${flight.flightNumber}`,
                  `+${live.delayMin} min de retard détectées${estPart}.`,
                  `flight-delay-${flight.id}`
                );
                notificationsSent += count;
                currentState.last_delay_min = live.delayMin;
                sentSet.add(`delay:${live.delayMin}`);
              }

              // #7 — Gate or Terminal change (or newly published gate!)
              if (live.gate && live.gate !== currentState.last_gate) {
                const termPart = live.terminal || liveTerminal;
                const count = await sendPushToTripMembers(
                  adminClient,
                  trip.family_code,
                  currentState.last_gate
                    ? `Changement de porte · ${flight.flightNumber}`
                    : `Porte d’embarquement · ${flight.flightNumber}`,
                  `Porte ${live.gate}${termPart ? ` (${termPart})` : ''}.`,
                  `flight-gate-${flight.id}`
                );
                notificationsSent += count;
                currentState.last_gate = live.gate;
                liveGate = live.gate;
                sentSet.add(`gate:${live.gate}`);
              }

              if (
                live.terminal &&
                flight.fromTerminal &&
                live.terminal.toLowerCase() !== flight.fromTerminal.toLowerCase() &&
                live.terminal !== currentState.last_terminal
              ) {
                const count = await sendPushToTripMembers(
                  adminClient,
                  trip.family_code,
                  `Changement de terminal · ${flight.flightNumber}`,
                  `Nouveau terminal de départ : ${live.terminal}.`,
                  `flight-term-${flight.id}`
                );
                notificationsSent += count;
                currentState.last_terminal = live.terminal;
                liveTerminal = live.terminal;
                sentSet.add(`terminal:${live.terminal}`);
              }

              // #8 — Landed alert!
              if (live.status === 'landed' && !sentSet.has('landed')) {
                const destPart = flight.to ? ` à ${flight.to}` : '';
                const count = await sendPushToTripMembers(
                  adminClient,
                  trip.family_code,
                  `Bien atterri ! · ${flight.flightNumber}`,
                  `Le vol ${flight.flightNumber} (${tripTitle}) vient d’atterrir${destPart}.`,
                  `flight-landed-${flight.id}`
                );
                notificationsSent += count;
                currentState.last_status = 'landed';
                sentSet.add('landed');
              } else if (live.status !== 'unknown') {
                currentState.last_status = live.status;
              }
            }
          }
        }

        // #4 — Boarding gate reminder (~1h before departure, ONLY if gate number is known!)
        if (
          liveGate &&
          minutesUntilDep !== null &&
          minutesUntilDep <= 75 &&
          minutesUntilDep >= 35 &&
          !sentSet.has('gate_h1')
        ) {
          const termPart = liveTerminal ? ` (${liveTerminal})` : '';
          const count = await sendPushToTripMembers(
            adminClient,
            trip.family_code,
            `Embarquement · Vol ${flight.flightNumber}`,
            `Rendez-vous en porte ${liveGate}${termPart} — départ prévu à ${flight.departure}.`,
            `flight-h1-${flight.id}`
          );
          notificationsSent += count;
          sentSet.add('gate_h1');
          stateDirty = true;
        }

        if (stateDirty) {
          await adminClient.from('flight_notification_state').upsert(
            {
              family_code: trip.family_code,
              flight_id: flight.id,
              sent_keys: Array.from(sentSet),
              last_checked_at: currentState.last_checked_at,
              last_status: currentState.last_status,
              last_delay_min: currentState.last_delay_min,
              last_gate: currentState.last_gate,
              last_terminal: currentState.last_terminal,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'family_code,flight_id' }
          );
        }
      }
    }

    return jsonResponse({ ok: true, flightsChecked, notificationsSent }, 200);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    return jsonResponse({ error: message }, 500);
  }
});
