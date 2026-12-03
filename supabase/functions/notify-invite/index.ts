// Supabase Edge Function: notify-invite
// Sends a real Web Push notification to all subscribed devices of an invited user
// when a trip Admin invites them to a trip in Carnet de Voyage.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface NotifyInviteBody {
  familyCode?: string;
  tripTitle?: string;
  invitedEmail?: string;
  role?: 'admin' | 'editor' | 'viewer';
  language?: 'fr' | 'en';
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey || !authHeader) {
    return jsonResponse({ error: 'Authentication required' }, 401);
  }

  // Verify caller session
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired session' }, 401);
  }

  let body: NotifyInviteBody;
  try {
    body = (await req.json()) as NotifyInviteBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const familyCode = (body.familyCode ?? '').trim().toUpperCase();
  const invitedEmail = (body.invitedEmail ?? '').trim().toLowerCase();
  const tripTitle = (body.tripTitle ?? '').trim() || familyCode;
  const role = body.role ?? 'viewer';
  const lang = body.language === 'en' ? 'en' : 'fr';

  if (!familyCode || !invitedEmail) {
    return jsonResponse({ error: 'familyCode and invitedEmail are required' }, 400);
  }

  // Verify caller is an admin of this trip
  const { data: isAdmin, error: adminErr } = await userClient.rpc('is_trip_admin', {
    p_code: familyCode,
  });
  if (adminErr || !isAdmin) {
    return jsonResponse({ error: 'Only trip admins can send invite notifications' }, 403);
  }

  const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
  const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
  const vapidSubject =
    (Deno.env.get('VAPID_SUBJECT') ?? '').trim() ||
    `mailto:${userData.user.email || 'notifications@carnetdevoyage.app'}`;

  if (!vapidPublic || !vapidPrivate) {
    return jsonResponse({ sent: 0, skipped: 'VAPID_KEYS_MISSING' }, 200);
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const { data: subs, error: subsErr } = await adminClient
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .ilike('email', invitedEmail);

  if (subsErr) {
    return jsonResponse({ error: subsErr.message }, 500);
  }

  const rows = (subs ?? []) as PushSubRow[];
  if (rows.length === 0) {
    return jsonResponse({ sent: 0, reason: 'no_subscriptions' }, 200);
  }

  const inviterEmail = (userData.user.email || '').split('@')[0];
  const roleLabelFr =
    role === 'admin' ? 'Admin' : role === 'editor' ? 'Éditeur' : 'Lecture seule';
  const roleLabelEn =
    role === 'admin' ? 'Admin' : role === 'editor' ? 'Editor' : 'Read-only';

  const title =
    lang === 'en'
      ? `New trip invitation — ${tripTitle}`
      : `Nouvelle invitation — ${tripTitle}`;
  const message =
    lang === 'en'
      ? `${inviterEmail} invited you to join "${tripTitle}" (${roleLabelEn}).`
      : `${inviterEmail} vous a invité à rejoindre « ${tripTitle} » (${roleLabelFr}).`;

  const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(
    familyCode
  )}`;

  const payload = JSON.stringify({
    title,
    body: message,
    url: appUrl,
    tag: `invite-${familyCode}`,
  });

  let sent = 0;
  const expiredIds: string[] = [];

  for (const sub of rows) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        payload
      );
      sent += 1;
    } catch (err: unknown) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        expiredIds.push(sub.id);
      }
    }
  }

  if (expiredIds.length > 0) {
    await adminClient.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return jsonResponse({ sent, total: rows.length, pruned: expiredIds.length }, 200);
});
