// Supabase Edge Function: notify-invite
// Sends encrypted Web Push notifications to subscribed members of Carnet de Voyage for:
//   1. event = "invite" (default): Admin invites a member to a trip.
//   2. event = "step_added": Admin or Editor adds a new step to a trip's Planning.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const JOIN_REQUESTS_CODE = '__JOIN_REQUESTS__';

interface JoinRequest {
  id: string;
  familyCode: string;
  tripTitle: string;
  requesterId: string;
  requesterEmail: string;
  requesterName: string;
  createdAt: string;
}

interface NotifyBody {
  event?:
    | 'invite'
    | 'invite_accepted'
    | 'step_added'
    | 'flight_saved'
    | 'trip_updated'
    | 'test_push'
    | 'list_push_users'
    | 'request_join'
    | 'list_join_requests'
    | 'approve_join_request'
    | 'reject_join_request';
  familyCode?: string;
  tripTitle?: string;
  // For "test_push" (developer only)
  targetEmail?: string;
  // For "invite"
  invitedEmail?: string;
  // For "approve_join_request" / "reject_join_request"
  requesterEmail?: string;
  role?: 'admin' | 'editor' | 'viewer';
  // For "step_added"
  dayId?: string;
  dayLabel?: string;
  stepTitle?: string;
  timeStart?: string;
  // For "flight_saved"
  flightAction?: 'added' | 'updated';
  flightNumber?: string;
  flightRoute?: string;
  flightDate?: string;
  flightTime?: string;
  // For "trip_updated"
  changeSummary?: string;
  sectionLabel?: string;
  tab?: 'planning' | 'carnet' | 'activites' | 'budget' | 'infos';
  excludeViewers?: boolean;
  tagKey?: string;
  language?: 'fr' | 'en';
}

interface PushSubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface MemberRow {
  email: string;
  user_id: string | null;
  role?: 'admin' | 'editor' | 'viewer' | null;
}

async function readJoinRequests(
  adminClient: ReturnType<typeof createClient>
): Promise<JoinRequest[]> {
  try {
    const { data, error } = await adminClient
      .from('trip_sync')
      .select('payload')
      .eq('family_code', JOIN_REQUESTS_CODE)
      .maybeSingle();
    if (error || !data?.payload) return [];
    const list = (data.payload as { requests?: unknown }).requests;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (item): item is JoinRequest =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as JoinRequest).familyCode === 'string' &&
            typeof (item as JoinRequest).requesterEmail === 'string'
        )
    );
  } catch {
    return [];
  }
}

async function writeJoinRequests(
  adminClient: ReturnType<typeof createClient>,
  requests: JoinRequest[]
): Promise<{ error?: string }> {
  const { error } = await adminClient.from('trip_sync').upsert(
    {
      family_code: JOIN_REQUESTS_CODE,
      payload: { requests },
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'family_code' }
  );
  if (error) return { error: error.message };
  return {};
}

async function resolveTripTitleFromSync(
  adminClient: ReturnType<typeof createClient>,
  familyCode: string,
  providedTitle?: string
): Promise<string> {
  const trimmed = (providedTitle ?? '').trim();
  if (trimmed) return trimmed;
  try {
    const { data: syncRow } = await adminClient
      .from('trip_sync')
      .select('payload')
      .eq('family_code', familyCode)
      .maybeSingle();
    const metaTitle = (syncRow?.payload as { meta?: { title?: string } } | null)?.meta?.title;
    if (typeof metaTitle === 'string' && metaTitle.trim()) {
      return metaTitle.trim();
    }
  } catch {
    // Fallback to familyCode
  }
  return familyCode;
}

async function getAdminSubscriptionsForTrip(
  adminClient: ReturnType<typeof createClient>,
  familyCode: string,
  excludeUserId?: string,
  excludeEmail?: string
): Promise<PushSubRow[]> {
  const { data: adminMembers } = await adminClient
    .from('trip_members')
    .select('email, user_id, role')
    .eq('family_code', familyCode)
    .eq('role', 'admin');

  const targetAdmins = ((adminMembers ?? []) as MemberRow[]).filter((m) => {
    const mEmail = (m.email || '').trim().toLowerCase();
    if (excludeUserId && m.user_id && m.user_id === excludeUserId) return false;
    if (excludeEmail && mEmail && mEmail === excludeEmail) return false;
    return Boolean(m.user_id || mEmail);
  });

  if (targetAdmins.length === 0) return [];

  const adminUserIds = Array.from(
    new Set(
      targetAdmins
        .map((m) => m.user_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  const adminEmails = Array.from(
    new Set(
      targetAdmins
        .map((m) => (m.email || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );

  const subMap = new Map<string, PushSubRow>();
  if (adminUserIds.length > 0) {
    const { data: byUid } = await adminClient
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', adminUserIds);
    for (const row of (byUid ?? []) as PushSubRow[]) {
      subMap.set(row.id, row);
    }
  }
  for (const email of adminEmails) {
    const { data: byEmail } = await adminClient
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .ilike('email', email);
    for (const row of (byEmail ?? []) as PushSubRow[]) {
      subMap.set(row.id, row);
    }
  }

  return Array.from(subMap.values());
}

function formatActorName(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): string {
  const meta = user.user_metadata ?? {};
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
    '';
  if (rawName) return rawName;

  const prefix = (user.email || '').trim().split('@')[0] || '';
  if (!prefix) return 'Un proche';
  const firstPart = prefix.split(/[._-]+/)[0] || prefix;
  return firstPart.charAt(0).toUpperCase() + firstPart.slice(1);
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

async function dispatchPushBatch(
  adminClient: ReturnType<typeof createClient>,
  rows: PushSubRow[],
  payload: string
): Promise<{ sent: number; total: number; pruned: number; errors: string[] }> {
  let sent = 0;
  const expiredIds: string[] = [];
  const errors: string[] = [];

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
      const errBody =
        typeof err === 'object' && err !== null && 'body' in err
          ? String((err as { body?: unknown }).body ?? '').slice(0, 120)
          : err instanceof Error
            ? err.message
            : 'Unknown error';
      errors.push(statusCode ? `HTTP ${statusCode}: ${errBody}` : errBody);
      if (statusCode === 404 || statusCode === 410) {
        expiredIds.push(sub.id);
      }
    }
  }

  if (expiredIds.length > 0) {
    await adminClient.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return { sent, total: rows.length, pruned: expiredIds.length, errors };
}

async function getOtherMemberSubscriptions(
  adminClient: ReturnType<typeof createClient>,
  familyCode: string,
  callerId: string,
  callerEmail: string,
  excludeViewers = false
): Promise<{ rows: PushSubRow[]; reason?: string; error?: string }> {
  const { data: membersData, error: membersErr } = await adminClient
    .from('trip_members')
    .select('email, user_id, role')
    .eq('family_code', familyCode);

  if (membersErr) {
    return { rows: [], error: membersErr.message };
  }

  const recipientEmails = Array.from(
    new Set(
      ((membersData ?? []) as MemberRow[])
        .filter((m) => {
          const mEmail = (m.email || '').trim().toLowerCase();
          if (!mEmail) return false;
          if (m.user_id && m.user_id === callerId) return false;
          if (callerEmail && mEmail === callerEmail) return false;
          if (excludeViewers && m.role === 'viewer') return false;
          return true;
        })
        .map((m) => m.email.trim().toLowerCase())
    )
  );

  if (recipientEmails.length === 0) {
    return { rows: [], reason: 'no_other_members' };
  }

  const { data: subs, error: subsErr } = await adminClient
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('email', recipientEmails);

  if (subsErr) {
    return { rows: [], error: subsErr.message };
  }

  const rows = (subs ?? []) as PushSubRow[];
  if (rows.length === 0) {
    return { rows: [], reason: 'no_subscriptions' };
  }

  return { rows };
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

  let body: NotifyBody;
  try {
    body = (await req.json()) as NotifyBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const eventType =
    body.event === 'invite_accepted' ||
    body.event === 'step_added' ||
    body.event === 'flight_saved' ||
    body.event === 'trip_updated' ||
    body.event === 'test_push' ||
    body.event === 'list_push_users' ||
    body.event === 'request_join' ||
    body.event === 'list_join_requests' ||
    body.event === 'approve_join_request' ||
    body.event === 'reject_join_request'
      ? body.event
      : 'invite';
  const familyCode = (body.familyCode ?? '').trim().toUpperCase();
  const tripTitle = (body.tripTitle ?? '').trim() || familyCode;
  const lang = body.language === 'en' ? 'en' : 'fr';

  if (
    eventType !== 'test_push' &&
    eventType !== 'list_push_users' &&
    !familyCode
  ) {
    return jsonResponse({ error: 'familyCode is required' }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  const callerId = userData.user.id;
  const callerEmail = (userData.user.email || '').trim().toLowerCase();
  const actorName = formatActorName(userData.user);
  const developerEmails = (
    Deno.env.get('DEVELOPER_EMAIL') ?? 'mehdibarouti@gmail.com'
  )
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const isDeveloperCaller = Boolean(
    callerEmail && developerEmails.includes(callerEmail)
  );

  const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') ?? '').trim();
  const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') ?? '').trim();
  const vapidSubject =
    (Deno.env.get('VAPID_SUBJECT') ?? '').trim() ||
    `mailto:${userData.user.email || 'notifications@carnetdevoyage.app'}`;
  const vapidReady = Boolean(vapidPublic && vapidPrivate);
  if (vapidReady) {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  }

  // -------------------------------------------------------------------------
  // Case 0a: List registered users & push device counts (developer only)
  // -------------------------------------------------------------------------
  if (eventType === 'list_push_users') {
    if (!isDeveloperCaller) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    const userMap = new Map<
      string,
      { email: string; name?: string; deviceCount: number }
    >();

    // 1. Auth users (all registered accounts)
    const { data: authList } = await adminClient.auth.admin.listUsers({
      perPage: 200,
    });
    for (const u of authList?.users ?? []) {
      const email = (u.email || '').trim().toLowerCase();
      if (!email) continue;
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      const rawName =
        (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
        (typeof meta.name === 'string' && meta.name.trim()) ||
        (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
        undefined;
      userMap.set(email, { email, name: rawName, deviceCount: 0 });
    }

    // 2. Trip members (in case someone was invited before signing up)
    const { data: memberRows } = await adminClient
      .from('trip_members')
      .select('email');
    for (const row of (memberRows ?? []) as Array<{ email?: string | null }>) {
      const email = (row.email || '').trim().toLowerCase();
      if (email && !userMap.has(email)) {
        userMap.set(email, { email, deviceCount: 0 });
      }
    }

    // 3. Push subscriptions count per email
    const { data: subRows } = await adminClient
      .from('push_subscriptions')
      .select('email');
    for (const row of (subRows ?? []) as Array<{ email?: string | null }>) {
      const email = (row.email || '').trim().toLowerCase();
      if (!email) continue;
      const existing = userMap.get(email) ?? { email, deviceCount: 0 };
      existing.deviceCount += 1;
      userMap.set(email, existing);
    }

    const users = Array.from(userMap.values()).sort((a, b) => {
      if (a.email === callerEmail) return -1;
      if (b.email === callerEmail) return 1;
      if (b.deviceCount !== a.deviceCount) return b.deviceCount - a.deviceCount;
      return a.email.localeCompare(b.email);
    });

    return jsonResponse({ users }, 200);
  }

  // -------------------------------------------------------------------------
  // Case 0c: User requests access to a private trip via its code
  // -------------------------------------------------------------------------
  if (eventType === 'request_join') {
    if (!callerEmail) {
      return jsonResponse({ ok: false, error: 'Missing account email' }, 400);
    }

    // Verify trip exists and has at least one Admin
    const { data: membersData, error: membersErr } = await adminClient
      .from('trip_members')
      .select('email, user_id, role')
      .eq('family_code', familyCode);

    if (membersErr) {
      return jsonResponse({ ok: false, error: membersErr.message }, 500);
    }

    const members = (membersData ?? []) as MemberRow[];
    const hasAdmin = members.some((m) => m.role === 'admin');
    if (!hasAdmin) {
      return jsonResponse({ ok: false, error: 'TRIP_NOT_FOUND' }, 200);
    }

    const alreadyMember = members.some((m) => {
      const mEmail = (m.email || '').trim().toLowerCase();
      return (m.user_id && m.user_id === callerId) || (mEmail && mEmail === callerEmail);
    });
    if (alreadyMember) {
      return jsonResponse({ ok: false, error: 'ALREADY_MEMBER' }, 200);
    }

    const resolvedTripTitle = await resolveTripTitleFromSync(
      adminClient,
      familyCode,
      body.tripTitle
    );

    const existingRequests = await readJoinRequests(adminClient);
    const filtered = existingRequests.filter(
      (r) =>
        !(
          r.familyCode.toUpperCase() === familyCode &&
          r.requesterEmail.toLowerCase() === callerEmail
        )
    );
    const nextRequest: JoinRequest = {
      id: `${familyCode}:${callerEmail}`,
      familyCode,
      tripTitle: resolvedTripTitle,
      requesterId: callerId,
      requesterEmail: callerEmail,
      requesterName: actorName,
      createdAt: new Date().toISOString(),
    };
    const saveRes = await writeJoinRequests(adminClient, [nextRequest, ...filtered]);
    if (saveRes.error) {
      return jsonResponse({ ok: false, error: saveRes.error }, 500);
    }

    // Send Web Push notification to all Admins of this trip
    let sent = 0;
    if (vapidReady) {
      const adminSubs = await getAdminSubscriptionsForTrip(
        adminClient,
        familyCode,
        callerId,
        callerEmail
      );
      if (adminSubs.length > 0) {
        const title =
          lang === 'en'
            ? `Access request — ${resolvedTripTitle}`
            : `Demande d’accès — ${resolvedTripTitle}`;
        const message =
          lang === 'en'
            ? `${actorName} (${callerEmail}) asked to join "${resolvedTripTitle}".`
            : `${actorName} (${callerEmail}) demande à rejoindre « ${resolvedTripTitle} ».`;
        const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(
          familyCode
        )}&tab=infos`;
        const payload = JSON.stringify({
          title,
          body: message,
          url: appUrl,
          tag: `join-request-${familyCode}-${callerId}`,
        });
        const stats = await dispatchPushBatch(adminClient, adminSubs, payload);
        sent = stats.sent;
      }
    }

    return jsonResponse({ ok: true, tripTitle: resolvedTripTitle, sent }, 200);
  }

  // -------------------------------------------------------------------------
  // Case 0d: Admin lists pending join requests for a trip
  // -------------------------------------------------------------------------
  if (eventType === 'list_join_requests') {
    const { data: isAdmin, error: adminErr } = await userClient.rpc('is_trip_admin', {
      p_code: familyCode,
    });
    if (adminErr || !isAdmin) {
      return jsonResponse({ error: 'Only trip admins can view join requests' }, 403);
    }

    const allRequests = await readJoinRequests(adminClient);
    const matching = allRequests
      .filter((r) => r.familyCode.toUpperCase() === familyCode)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    return jsonResponse({ requests: matching }, 200);
  }

  // -------------------------------------------------------------------------
  // Case 0e: Admin approves a pending join request -> add to trip_members & notify requester
  // -------------------------------------------------------------------------
  if (eventType === 'approve_join_request') {
    const { data: isAdmin, error: adminErr } = await userClient.rpc('is_trip_admin', {
      p_code: familyCode,
    });
    if (adminErr || !isAdmin) {
      return jsonResponse({ error: 'Only trip admins can approve join requests' }, 403);
    }

    const requesterEmail = (body.requesterEmail ?? '').trim().toLowerCase();
    if (!requesterEmail) {
      return jsonResponse({ error: 'requesterEmail is required' }, 400);
    }
    const role: 'admin' | 'editor' | 'viewer' =
      body.role === 'admin' || body.role === 'editor' ? body.role : 'viewer';

    const allRequests = await readJoinRequests(adminClient);
    const targetReq = allRequests.find(
      (r) =>
        r.familyCode.toUpperCase() === familyCode &&
        r.requesterEmail.toLowerCase() === requesterEmail
    );

    // Upsert into trip_members (linking user_id directly if known)
    const { data: existingMember } = await adminClient
      .from('trip_members')
      .select('id, user_id')
      .eq('family_code', familyCode)
      .ilike('email', requesterEmail)
      .maybeSingle<{ id: string; user_id: string | null }>();

    if (existingMember?.id) {
      const updatePatch: Record<string, unknown> = { role };
      if (!existingMember.user_id && targetReq?.requesterId) {
        updatePatch.user_id = targetReq.requesterId;
      }
      const { error: upErr } = await adminClient
        .from('trip_members')
        .update(updatePatch)
        .eq('id', existingMember.id);
      if (upErr) {
        return jsonResponse({ ok: false, error: upErr.message }, 500);
      }
    } else {
      const { error: insErr } = await adminClient.from('trip_members').insert({
        family_code: familyCode,
        email: requesterEmail,
        user_id: targetReq?.requesterId || null,
        role,
      });
      if (insErr) {
        return jsonResponse({ ok: false, error: insErr.message }, 500);
      }
    }

    // Remove from pending join requests
    const remaining = allRequests.filter(
      (r) =>
        !(
          r.familyCode.toUpperCase() === familyCode &&
          r.requesterEmail.toLowerCase() === requesterEmail
        )
    );
    await writeJoinRequests(adminClient, remaining);

    // Notify requester via Web Push if subscribed
    let sent = 0;
    if (vapidReady) {
      const subMap = new Map<string, PushSubRow>();
      if (targetReq?.requesterId) {
        const { data: byUid } = await adminClient
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('user_id', targetReq.requesterId);
        for (const row of (byUid ?? []) as PushSubRow[]) {
          subMap.set(row.id, row);
        }
      }
      const { data: byEmail } = await adminClient
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .ilike('email', requesterEmail);
      for (const row of (byEmail ?? []) as PushSubRow[]) {
        subMap.set(row.id, row);
      }

      const requesterSubs = Array.from(subMap.values());
      if (requesterSubs.length > 0) {
        const resolvedTripTitle = await resolveTripTitleFromSync(
          adminClient,
          familyCode,
          targetReq?.tripTitle || body.tripTitle
        );
        const roleLabelFr =
          role === 'admin' ? 'Admin' : role === 'editor' ? 'Éditeur' : 'Lecteur';
        const roleLabelEn =
          role === 'admin' ? 'Admin' : role === 'editor' ? 'Editor' : 'Viewer';

        const title =
          lang === 'en'
            ? `Access approved — ${resolvedTripTitle}`
            : `Accès accepté — ${resolvedTripTitle}`;
        const message =
          lang === 'en'
            ? `${actorName} approved your request to join "${resolvedTripTitle}" (${roleLabelEn}).`
            : `${actorName} a accepté votre demande pour « ${resolvedTripTitle} » (${roleLabelFr}).`;
        const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(
          familyCode
        )}`;
        const payload = JSON.stringify({
          title,
          body: message,
          url: appUrl,
          tag: `join-approved-${familyCode}`,
        });
        const stats = await dispatchPushBatch(adminClient, requesterSubs, payload);
        sent = stats.sent;
      }
    }

    return jsonResponse({ ok: true, sent }, 200);
  }

  // -------------------------------------------------------------------------
  // Case 0f: Admin rejects a pending join request
  // -------------------------------------------------------------------------
  if (eventType === 'reject_join_request') {
    const { data: isAdmin, error: adminErr } = await userClient.rpc('is_trip_admin', {
      p_code: familyCode,
    });
    if (adminErr || !isAdmin) {
      return jsonResponse({ error: 'Only trip admins can reject join requests' }, 403);
    }

    const requesterEmail = (body.requesterEmail ?? '').trim().toLowerCase();
    if (!requesterEmail) {
      return jsonResponse({ error: 'requesterEmail is required' }, 400);
    }

    const allRequests = await readJoinRequests(adminClient);
    const remaining = allRequests.filter(
      (r) =>
        !(
          r.familyCode.toUpperCase() === familyCode &&
          r.requesterEmail.toLowerCase() === requesterEmail
        )
    );
    const saveRes = await writeJoinRequests(adminClient, remaining);
    if (saveRes.error) {
      return jsonResponse({ ok: false, error: saveRes.error }, 500);
    }

    return jsonResponse({ ok: true }, 200);
  }

  if (!vapidReady) {
    return jsonResponse({ sent: 0, skipped: 'VAPID_KEYS_MISSING' }, 200);
  }

  // -------------------------------------------------------------------------
  // Case 0b: Test push (self, or any registered user for developer account)
  // -------------------------------------------------------------------------
  if (eventType === 'test_push') {
    const requestedTarget = (body.targetEmail ?? '').trim().toLowerCase();
    const isTargetingOther = Boolean(
      requestedTarget && requestedTarget !== callerEmail
    );
    if (isTargetingOther && !isDeveloperCaller) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    const targetEmail = isTargetingOther ? requestedTarget : callerEmail;

    const query = isTargetingOther
      ? adminClient
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('email', targetEmail)
      : adminClient
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .or(`user_id.eq.${callerId},email.eq.${callerEmail}`);

    const { data: subs, error: subsErr } = await query;

    if (subsErr) {
      return jsonResponse(
        { sent: 0, total: 0, error: subsErr.message, targetEmail },
        500
      );
    }

    const rows = (subs ?? []) as PushSubRow[];
    if (rows.length === 0) {
      return jsonResponse(
        { sent: 0, total: 0, reason: 'no_subscriptions', targetEmail },
        200
      );
    }

    const payload = JSON.stringify({
      title: 'Carnet de Voyage · Test',
      body:
        lang === 'en'
          ? 'Push notifications are working on this device!'
          : 'Les notifications push fonctionnent bien sur cet appareil !',
      url: 'https://mmbar-commits.github.io/carnet-de-voyage/',
      tag: `test-push-${Date.now()}`,
    });

    const stats = await dispatchPushBatch(adminClient, rows, payload);
    return jsonResponse({ ...stats, targetEmail }, 200);
  }

  // -------------------------------------------------------------------------
  // Case 1: New step added to Planning -> notify all other trip members
  // -------------------------------------------------------------------------
  if (eventType === 'step_added') {
    const stepTitle = (body.stepTitle ?? '').trim();
    const dayId = (body.dayId ?? '').trim();
    const dayLabel = (body.dayLabel ?? '').trim();
    const timeStart = (body.timeStart ?? '').trim();

    if (!stepTitle) {
      return jsonResponse({ error: 'stepTitle is required' }, 400);
    }

    const { data: isEditor, error: editorErr } = await userClient.rpc('is_trip_editor', {
      p_code: familyCode,
    });
    if (editorErr || !isEditor) {
      return jsonResponse({ error: 'Only trip editors can send step notifications' }, 403);
    }

    const target = await getOtherMemberSubscriptions(
      adminClient,
      familyCode,
      callerId,
      callerEmail
    );
    if (target.error) return jsonResponse({ error: target.error }, 500);
    if (target.rows.length === 0) {
      return jsonResponse({ sent: 0, reason: target.reason ?? 'no_subscriptions' }, 200);
    }

    const title = dayLabel ? `${tripTitle} · ${dayLabel}` : tripTitle;
    const timeSuffix = timeStart ? ` (${timeStart})` : '';
    const message =
      lang === 'en'
        ? `${actorName} added: ${stepTitle}${timeSuffix}`
        : `${actorName} a ajouté : ${stepTitle}${timeSuffix}`;

    const params = new URLSearchParams({ trip: familyCode });
    if (dayId) params.set('day', dayId);
    const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?${params.toString()}`;

    const payload = JSON.stringify({
      title,
      body: message,
      url: appUrl,
      tag: `step-${familyCode}-${dayId || 'day'}-${Date.now()}`,
    });

    const stats = await dispatchPushBatch(adminClient, target.rows, payload);
    return jsonResponse(stats, 200);
  }

  // -------------------------------------------------------------------------
  // Case 1b: Flight added or updated -> notify all other trip members
  // -------------------------------------------------------------------------
  if (eventType === 'flight_saved') {
    const flightNumber = (body.flightNumber ?? '').trim().toUpperCase();
    const flightRoute = (body.flightRoute ?? '').trim();
    const flightDate = (body.flightDate ?? '').trim();
    const flightTime = (body.flightTime ?? '').trim();
    const isUpdate = body.flightAction === 'updated';

    if (!flightNumber) {
      return jsonResponse({ error: 'flightNumber is required' }, 400);
    }

    const { data: isEditor, error: editorErr } = await userClient.rpc('is_trip_editor', {
      p_code: familyCode,
    });
    if (editorErr || !isEditor) {
      return jsonResponse({ error: 'Only trip editors/admins can send flight notifications' }, 403);
    }

    const target = await getOtherMemberSubscriptions(
      adminClient,
      familyCode,
      callerId,
      callerEmail
    );
    if (target.error) return jsonResponse({ error: target.error }, 500);
    if (target.rows.length === 0) {
      return jsonResponse({ sent: 0, reason: target.reason ?? 'no_subscriptions' }, 200);
    }

    const details = [flightDate, flightTime, flightRoute].filter(Boolean).join(' · ');
    const title =
      lang === 'en'
        ? `${tripTitle} · Flight ${flightNumber}`
        : `${tripTitle} · Vol ${flightNumber}`;
    const message =
      lang === 'en'
        ? `${actorName} ${isUpdate ? 'updated' : 'added'} flight ${flightNumber}${details ? ` (${details})` : ''}`
        : `${actorName} a ${isUpdate ? 'modifié' : 'ajouté'} le vol ${flightNumber}${details ? ` (${details})` : ''}`;

    const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(
      familyCode
    )}&tab=infos`;

    const payload = JSON.stringify({
      title,
      body: message,
      url: appUrl,
      tag: `flight-${familyCode}-${flightNumber}-${Date.now()}`,
    });

    const stats = await dispatchPushBatch(adminClient, target.rows, payload);
    return jsonResponse(stats, 200);
  }

  // -------------------------------------------------------------------------
  // Case 1c: General trip modification by editor/admin -> notify authorized members
  // -------------------------------------------------------------------------
  if (eventType === 'trip_updated') {
    const changeSummary = (body.changeSummary ?? '').trim();
    const sectionLabel = (body.sectionLabel ?? '').trim();
    const tab = body.tab;
    const dayId = (body.dayId ?? '').trim();
    const excludeViewers = Boolean(body.excludeViewers);
    const tagKey = (body.tagKey ?? '').trim();

    if (!changeSummary) {
      return jsonResponse({ error: 'changeSummary is required' }, 400);
    }

    const { data: isEditor, error: editorErr } = await userClient.rpc('is_trip_editor', {
      p_code: familyCode,
    });
    if (editorErr || !isEditor) {
      return jsonResponse({ error: 'Only trip editors/admins can send update notifications' }, 403);
    }

    const target = await getOtherMemberSubscriptions(
      adminClient,
      familyCode,
      callerId,
      callerEmail,
      excludeViewers
    );
    if (target.error) return jsonResponse({ error: target.error }, 500);
    if (target.rows.length === 0) {
      return jsonResponse({ sent: 0, reason: target.reason ?? 'no_subscriptions' }, 200);
    }

    const title = sectionLabel ? `${tripTitle} · ${sectionLabel}` : tripTitle;
    const message = `${actorName} ${changeSummary}`;

    const params = new URLSearchParams({ trip: familyCode });
    if (tab) params.set('tab', tab);
    if (dayId) params.set('day', dayId);
    const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?${params.toString()}`;

    const payload = JSON.stringify({
      title,
      body: message,
      url: appUrl,
      tag: tagKey ? `update-${familyCode}-${tagKey}` : `update-${familyCode}-${Date.now()}`,
    });

    const stats = await dispatchPushBatch(adminClient, target.rows, payload);
    return jsonResponse(stats, 200);
  }

  // -------------------------------------------------------------------------
  // Case 1d: Invited member accepted invitation -> notify trip Admin(s)
  // -------------------------------------------------------------------------
  if (eventType === 'invite_accepted') {
    const { data: isMember, error: memberErr } = await userClient.rpc('is_trip_member', {
      p_code: familyCode,
    });
    if (memberErr || !isMember) {
      return jsonResponse({ error: 'Caller is not a member of this trip' }, 403);
    }

    // Resolve trip title from trip_sync if not supplied
    let resolvedTripTitle = (body.tripTitle ?? '').trim();
    if (!resolvedTripTitle) {
      try {
        const { data: syncRow } = await adminClient
          .from('trip_sync')
          .select('payload')
          .eq('family_code', familyCode)
          .maybeSingle();
        const metaTitle = (syncRow?.payload as { meta?: { title?: string } } | null)?.meta?.title;
        if (typeof metaTitle === 'string' && metaTitle.trim()) {
          resolvedTripTitle = metaTitle.trim();
        }
      } catch {
        // Fallback to familyCode
      }
    }
    if (!resolvedTripTitle) resolvedTripTitle = familyCode;

    // Find all admins of this trip (excluding caller if they are themselves an admin)
    const { data: adminMembers, error: adminsErr } = await adminClient
      .from('trip_members')
      .select('email, user_id, role')
      .eq('family_code', familyCode)
      .eq('role', 'admin');

    if (adminsErr) {
      return jsonResponse({ error: adminsErr.message }, 500);
    }

    const otherAdmins = ((adminMembers ?? []) as MemberRow[]).filter((m) => {
      const mEmail = (m.email || '').trim().toLowerCase();
      if (m.user_id && m.user_id === callerId) return false;
      if (callerEmail && mEmail === callerEmail) return false;
      return Boolean(m.user_id || mEmail);
    });

    if (otherAdmins.length === 0) {
      return jsonResponse({ sent: 0, reason: 'no_other_admins' }, 200);
    }

    const adminUserIds = Array.from(
      new Set(
        otherAdmins
          .map((m) => m.user_id)
          .filter((id): id is string => Boolean(id))
      )
    );
    const adminEmails = Array.from(
      new Set(
        otherAdmins
          .map((m) => (m.email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );

    const subMap = new Map<string, PushSubRow>();
    if (adminUserIds.length > 0) {
      const { data: byUid } = await adminClient
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .in('user_id', adminUserIds);
      for (const row of (byUid ?? []) as PushSubRow[]) {
        subMap.set(row.id, row);
      }
    }
    for (const email of adminEmails) {
      const { data: byEmail } = await adminClient
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .ilike('email', email);
      for (const row of (byEmail ?? []) as PushSubRow[]) {
        subMap.set(row.id, row);
      }
    }

    const adminSubs = Array.from(subMap.values());
    if (adminSubs.length === 0) {
      return jsonResponse({ sent: 0, reason: 'no_admin_subscriptions' }, 200);
    }

    const role = body.role ?? 'viewer';
    const roleLabelFr =
      role === 'admin' ? 'Admin' : role === 'editor' ? 'Éditeur' : 'Lecteur';
    const roleLabelEn =
      role === 'admin' ? 'Admin' : role === 'editor' ? 'Editor' : 'Viewer';

    const title =
      lang === 'en'
        ? `Invitation accepted — ${resolvedTripTitle}`
        : `Invitation acceptée — ${resolvedTripTitle}`;
    const message =
      lang === 'en'
        ? `${actorName} (${callerEmail}) joined "${resolvedTripTitle}" as ${roleLabelEn}.`
        : `${actorName} (${callerEmail}) a accepté l’invitation sur « ${resolvedTripTitle} » (${roleLabelFr}).`;

    const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(
      familyCode
    )}&tab=infos`;

    const payload = JSON.stringify({
      title,
      body: message,
      url: appUrl,
      tag: `invite-accepted-${familyCode}-${callerId}`,
    });

    const stats = await dispatchPushBatch(adminClient, adminSubs, payload);
    return jsonResponse(stats, 200);
  }

  // -------------------------------------------------------------------------
  // Case 2: Trip invitation -> notify the invited user
  // -------------------------------------------------------------------------
  const invitedEmail = (body.invitedEmail ?? '').trim().toLowerCase();
  const role = body.role ?? 'viewer';

  if (!invitedEmail) {
    return jsonResponse({ error: 'invitedEmail is required' }, 400);
  }

  // Verify caller is an admin of this trip
  const { data: isAdmin, error: adminErr } = await userClient.rpc('is_trip_admin', {
    p_code: familyCode,
  });
  if (adminErr || !isAdmin) {
    return jsonResponse({ error: 'Only trip admins can send invite notifications' }, 403);
  }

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
      ? `${actorName} invited you to join "${tripTitle}" (${roleLabelEn}).`
      : `${actorName} vous a invité à rejoindre « ${tripTitle} » (${roleLabelFr}).`;

  const appUrl = `https://mmbar-commits.github.io/carnet-de-voyage/?trip=${encodeURIComponent(
    familyCode
  )}`;

  const payload = JSON.stringify({
    title,
    body: message,
    url: appUrl,
    tag: `invite-${familyCode}`,
  });

  const stats = await dispatchPushBatch(adminClient, rows, payload);
  return jsonResponse(stats, 200);
});
