import type { AuthChangeEvent, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  buildMonogram,
  buildTripSummary,
  DEFAULT_LONDON_TRIP_ID,
} from '../data/tripFactory';
import type {
  AuthUser,
  Language,
  MemberRole,
  TripAccessRole,
  TripMember,
  TripState,
  TripSummary,
} from '../types/trip';
import {
  getDefaultLondonSummary,
  isValidTripState,
  migrateTripState,
} from './storage';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    const { createClient } = await import('@supabase/supabase-js');
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export function normalizeFamilyCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

// ---------------------------------------------------------------------------
// Auth (Option A — Supabase Auth)
// ---------------------------------------------------------------------------

function mapUser(u: { id: string; email?: string | null } | null | undefined): AuthUser | null {
  if (!u || !u.id || !u.email) return null;
  return { id: u.id, email: u.email.toLowerCase() };
}

export async function getCurrentAuthUser(): Promise<AuthUser | null> {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return mapUser(data.session?.user);
}

export function subscribeAuthState(
  onChange: (user: AuthUser | null, event: AuthChangeEvent) => void
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  let active = true;
  let unsubscribeFn: (() => void) | null = null;

  void getSupabaseClient().then((client) => {
    if (!active || !client) return;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      onChange(mapUser(session?.user), event);
    });
    unsubscribeFn = () => data.subscription.unsubscribe();
  });

  return () => {
    active = false;
    if (unsubscribeFn) unsubscribeFn();
  };
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<{ user: AuthUser | null; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) return { user: null, error: 'Supabase non configuré.' };

  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) return { user: null, error: error.message };
  return { user: mapUser(data.user) };
}

export async function signUpWithPassword(
  email: string,
  password: string,
  lang: Language
): Promise<{ user: AuthUser | null; needsConfirmation?: boolean; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) return { user: null, error: 'Supabase non configuré.' };

  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
      data: { lang },
    },
  });

  if (error) return { user: null, error: error.message };
  return {
    user: mapUser(data.user),
    needsConfirmation: !data.session,
  };
}

export async function signInWithMagicLink(
  email: string,
  lang: Language
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase non configuré.' };

  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const { error } = await client.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
      data: { lang },
    },
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function syncUserLanguageMetadata(lang: Language): Promise<void> {
  try {
    const client = await getSupabaseClient();
    if (!client) return;
    const { data } = await client.auth.getSession();
    const sessionUser = data.session?.user;
    if (!sessionUser) return;
    if (sessionUser.user_metadata?.lang === lang) return;
    await client.auth.updateUser({ data: { lang } });
  } catch {
    // Ignore metadata sync errors gracefully
  }
}

export async function sendPasswordResetEmail(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase non configuré.' };

  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const { error } = await client.auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    redirectTo ? { redirectTo } : undefined
  );

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function updateUserPassword(
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase non configuré.' };

  const { error } = await client.auth.updateUser({ password: newPassword });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function signInWithGoogleOAuth(): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase non configuré.' };

  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: redirectTo ? { redirectTo } : undefined,
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function signOutAuth(): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

// ---------------------------------------------------------------------------
// Trip Members & Roles (Option A — Postgres RLS: admin / editor / viewer)
// ---------------------------------------------------------------------------

function normalizeMemberRole(raw: unknown): MemberRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'editor') return 'editor';
  return 'viewer';
}

interface MemberRow {
  id: string;
  family_code: string;
  email: string;
  user_id: string | null;
  role: string;
  created_at: string;
}

export interface TripAccessResolution {
  sqlReady: boolean;
  role: TripAccessRole;
  members: TripMember[];
  myTrips: { familyCode: string; role: MemberRole }[];
}

function isMissingSchemaError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('could not find the function') ||
    lower.includes('could not find the table') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache')
  );
}

const notifiedAcceptedInvites = new Set<string>();

async function linkMyMembershipsAndNotifyAdmins(
  client: SupabaseClient,
  authUser: AuthUser
): Promise<{
  linkedRows: unknown;
  error: { message: string } | null;
}> {
  // 1. Check which invitations for this user are still pending (user_id IS NULL)
  let pendingBefore: { family_code: string; role: string }[] = [];
  if (authUser.email) {
    try {
      const { data: pending } = await client
        .from('trip_members')
        .select('family_code, role')
        .ilike('email', authUser.email)
        .is('user_id', null);
      if (Array.isArray(pending)) {
        pendingBefore = pending.filter(
          (r): r is { family_code: string; role: string } =>
            Boolean(r && typeof r.family_code === 'string')
        );
      }
    } catch {
      // Non-blocking: still proceed with linking
    }
  }

  // 2. Link all pending invitations to auth.uid()
  const { data: linkedRows, error: linkErr } = await client.rpc(
    'link_my_trip_memberships'
  );

  // 3. Notify trip Admins once for each newly accepted invitation
  if (!linkErr && pendingBefore.length > 0) {
    const lang: 'fr' | 'en' =
      typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('en')
        ? 'en'
        : 'fr';
    for (const row of pendingBefore) {
      const code = normalizeFamilyCode(row.family_code);
      if (!code) continue;
      const dedupeKey = `${authUser.id}:${code}`;
      if (notifiedAcceptedInvites.has(dedupeKey)) continue;
      notifiedAcceptedInvites.add(dedupeKey);
      void sendInviteAcceptedNotificationRemote({
        familyCode: code,
        role: normalizeMemberRole(row.role),
        language: lang,
      });
    }
  }

  return { linkedRows, error: linkErr };
}

export async function resolveTripAccess(
  familyCode: string,
  authUser: AuthUser | null
): Promise<TripAccessResolution> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) {
    return { sqlReady: true, role: 'unclaimed', members: [], myTrips: [] };
  }

  // Check whether the Option A SQL migration is installed and whether this trip is protected
  const { data: hasMembersData, error: hasMembersErr } = await client.rpc(
    'trip_has_members',
    { p_code: normalized }
  );

  if (hasMembersErr) {
    if (isMissingSchemaError(hasMembersErr.message)) {
      return { sqlReady: false, role: 'unclaimed', members: [], myTrips: [] };
    }
    throw new Error(hasMembersErr.message);
  }

  const tripIsProtected = Boolean(hasMembersData);

  if (!authUser) {
    return {
      sqlReady: true,
      role: tripIsProtected ? 'none' : 'unclaimed',
      members: [],
      myTrips: [],
    };
  }

  // Link any pending email invitations to this authenticated user
  const { linkedRows, error: linkErr } = await linkMyMembershipsAndNotifyAdmins(
    client,
    authUser
  );

  if (linkErr) {
    if (isMissingSchemaError(linkErr.message)) {
      return { sqlReady: false, role: 'unclaimed', members: [], myTrips: [] };
    }
    throw new Error(linkErr.message);
  }

  const myTrips: { familyCode: string; role: MemberRole }[] = Array.isArray(linkedRows)
    ? linkedRows
        .filter(
          (r): r is { family_code: string; role: string } =>
            Boolean(r && typeof r.family_code === 'string')
        )
        .map((r) => ({
          familyCode: r.family_code,
          role: normalizeMemberRole(r.role),
        }))
    : [];

  const currentTripMembership = myTrips.find((m) => m.familyCode === normalized);

  if (!currentTripMembership) {
    return {
      sqlReady: true,
      role: tripIsProtected ? 'none' : 'unclaimed',
      members: [],
      myTrips,
    };
  }

  // Fetch members visible to this trip member
  const { data: memberRows, error: membersErr } = await client
    .from('trip_members')
    .select('id, family_code, email, user_id, role, created_at')
    .eq('family_code', normalized)
    .order('created_at', { ascending: true });

  if (membersErr) {
    throw new Error(membersErr.message);
  }

  const members: TripMember[] = ((memberRows ?? []) as MemberRow[]).map((row) => ({
    id: row.id,
    familyCode: row.family_code,
    email: row.email,
    userId: row.user_id,
    role: normalizeMemberRole(row.role),
    createdAt: row.created_at,
  }));

  return {
    sqlReady: true,
    role: currentTripMembership.role,
    members,
    myTrips,
  };
}

export interface AuthorizedTripCatalogResult {
  sqlReady: boolean;
  memberships: { familyCode: string; role: MemberRole }[];
  trips: TripSummary[];
  statesByCode: Record<string, TripState>;
}

export async function fetchMyTripsCatalog(
  authUser: AuthUser | null
): Promise<AuthorizedTripCatalogResult> {
  const client = await getSupabaseClient();
  if (!client || !authUser) {
    return { sqlReady: true, memberships: [], trips: [], statesByCode: {} };
  }

  const { linkedRows, error: linkErr } = await linkMyMembershipsAndNotifyAdmins(
    client,
    authUser
  );

  if (linkErr) {
    if (isMissingSchemaError(linkErr.message)) {
      return { sqlReady: false, memberships: [], trips: [], statesByCode: {} };
    }
    throw new Error(linkErr.message);
  }

  const seen = new Set<string>();
  const memberships: { familyCode: string; role: MemberRole }[] = [];
  if (Array.isArray(linkedRows)) {
    for (const row of linkedRows) {
      if (!row || typeof row.family_code !== 'string') continue;
      const code = normalizeFamilyCode(row.family_code);
      if (!code || seen.has(code)) continue;
      seen.add(code);
      memberships.push({
        familyCode: code,
        role: normalizeMemberRole(row.role),
      });
    }
  }

  if (memberships.length === 0) {
    return { sqlReady: true, memberships: [], trips: [], statesByCode: {} };
  }

  const codes = memberships.map((m) => m.familyCode);
  const { data: syncRows, error: syncErr } = await client
    .from('trip_sync')
    .select('family_code, payload, updated_at')
    .in('family_code', codes);

  if (syncErr) {
    throw new Error(syncErr.message);
  }

  const rowByCode = new Map<string, { payload: unknown; updated_at: string }>();
  for (const row of (syncRows ?? []) as Array<{
    family_code: string;
    payload: unknown;
    updated_at: string;
  }>) {
    const code = normalizeFamilyCode(row.family_code);
    if (code) {
      rowByCode.set(code, { payload: row.payload, updated_at: row.updated_at });
    }
  }

  const trips: TripSummary[] = [];
  const statesByCode: Record<string, TripState> = {};

  for (const membership of memberships) {
    const code = membership.familyCode;
    const syncRow = rowByCode.get(code);

    if (syncRow && isValidTripState(syncRow.payload)) {
      const migrated = migrateTripState(syncRow.payload, code);
      statesByCode[code] = migrated;
      trips.push(buildTripSummary(code, migrated, membership.role));
    } else if (code === DEFAULT_LONDON_TRIP_ID) {
      // Only allowed because LDN-NOEL-2026 is explicitly present in verified memberships
      trips.push({
        ...getDefaultLondonSummary(),
        role: membership.role,
      });
    } else {
      const mono = buildMonogram(code, '');
      trips.push({
        id: code,
        title: code,
        subtitle: code,
        destination: code,
        monogramTop: mono.top,
        monogramBottom: mono.bottom,
        startDate: '',
        endDate: '',
        role: membership.role,
      });
    }
  }

  return {
    sqlReady: true,
    memberships,
    trips,
    statesByCode,
  };
}

export async function claimTripAsAdmin(familyCode: string): Promise<TripAccessRole> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) return 'none';

  const { data, error } = await client.rpc('claim_trip_if_unclaimed', {
    p_code: normalized,
  });

  if (error) {
    throw new Error(error.message);
  }

  if (data === 'admin' || data === 'editor' || data === 'viewer') return data;
  return 'none';
}

export async function inviteOrUpdateMember(
  familyCode: string,
  email: string,
  role: MemberRole
): Promise<void> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  const cleanEmail = email.trim().toLowerCase();
  if (!client || !normalized || !cleanEmail) return;

  // Check if member already exists for this trip (case-insensitive)
  const { data: existing } = await client
    .from('trip_members')
    .select('id')
    .eq('family_code', normalized)
    .ilike('email', cleanEmail)
    .maybeSingle<{ id: string }>();

  if (existing?.id) {
    const { error } = await client
      .from('trip_members')
      .update({ role })
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await client.from('trip_members').insert({
    family_code: normalized,
    email: cleanEmail,
    role,
  });

  if (error) throw new Error(error.message);
}

export async function updateTripMemberRole(
  memberId: string,
  role: MemberRole
): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from('trip_members')
    .update({ role })
    .eq('id', memberId);
  if (error) throw new Error(error.message);
}

export async function deleteTripMember(memberId: string): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  const { error } = await client.from('trip_members').delete().eq('id', memberId);
  if (error) throw new Error(error.message);
}

/**
 * Permanently deletes a trip (Admin only — RLS enforces is_trip_admin).
 * Order matters: delete trip_sync while caller is still an admin, then delete trip_members.
 */
export async function deleteTripRemote(familyCode: string): Promise<void> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) return;

  const { error: syncErr } = await client
    .from('trip_sync')
    .delete()
    .eq('family_code', normalized);
  if (syncErr) throw new Error(syncErr.message);

  const { error: membersErr } = await client
    .from('trip_members')
    .delete()
    .eq('family_code', normalized);
  if (membersErr) throw new Error(membersErr.message);
}

export type LeaveTripStatus = 'left' | 'last_admin' | 'not_member' | 'sql_needed';

/**
 * Allows an invited member (editor/viewer, or an admin when another admin exists)
 * to remove themselves from a shared trip.
 */
export async function leaveTripRemote(
  familyCode: string,
  authUser: AuthUser | null
): Promise<LeaveTripStatus> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized || !authUser) return 'not_member';

  const { data, error } = await client.rpc('leave_trip', {
    p_code: normalized,
  });

  if (!error) {
    if (data === 'left' || data === 'last_admin' || data === 'not_member') {
      return data;
    }
    return 'left';
  }

  if (!isMissingSchemaError(error.message)) {
    throw new Error(error.message);
  }

  // Fallback when leave_trip RPC hasn't been executed on Supabase yet:
  // works for admins (who have delete rights), returns 'sql_needed' for editors/viewers.
  const { data: deletedRows, error: delErr } = await client
    .from('trip_members')
    .delete()
    .eq('family_code', normalized)
    .or(`user_id.eq.${authUser.id},email.ilike.${authUser.email}`)
    .select('id');

  if (delErr) {
    return 'sql_needed';
  }
  if (!deletedRows || deletedRows.length === 0) {
    return 'sql_needed';
  }
  return 'left';
}

// ---------------------------------------------------------------------------
// Trip State Realtime Sync
// ---------------------------------------------------------------------------

interface SyncRow {
  family_code: string;
  payload: unknown;
  updated_at: string;
}

export async function pullRemoteState(familyCode: string): Promise<TripState | null> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) return null;

  const { data, error } = await client
    .from('trip_sync')
    .select('family_code, payload, updated_at')
    .eq('family_code', normalized)
    .maybeSingle<SyncRow>();

  if (error) {
    throw new Error(error.message);
  }

  if (data && isValidTripState(data.payload)) {
    return migrateTripState(data.payload, normalized);
  }

  return null;
}

export async function pushRemoteState(familyCode: string, state: TripState): Promise<void> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) return;

  const { error } = await client.from('trip_sync').upsert(
    {
      family_code: normalized,
      payload: state,
      updated_at: state.updatedAt,
    },
    { onConflict: 'family_code' }
  );

  if (error) {
    throw new Error(error.message);
  }
}

export function subscribeToFamilySync(
  familyCode: string,
  onRemoteState: (remote: TripState) => void
): () => void {
  const normalized = normalizeFamilyCode(familyCode);
  if (!isSupabaseConfigured() || !normalized) return () => {};

  let active = true;
  let channel: RealtimeChannel | null = null;
  let activeClient: SupabaseClient | null = null;

  void getSupabaseClient().then((client) => {
    if (!active || !client) return;
    activeClient = client;
    channel = client
      .channel(`trip-sync-${normalized}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'trip_sync',
          filter: `family_code=eq.${normalized}`,
        },
        (payload) => {
          const nextRow = payload.new as Partial<SyncRow> | undefined;
          if (nextRow && isValidTripState(nextRow.payload)) {
            onRemoteState(migrateTripState(nextRow.payload, normalized));
          }
        }
      )
      .subscribe();
  });

  return () => {
    active = false;
    if (activeClient && channel) {
      void activeClient.removeChannel(channel);
    }
  };
}

// ---------------------------------------------------------------------------
// AI Journal Drafting (Gemini via Supabase Edge Function `ai-journal`)
// ---------------------------------------------------------------------------

export interface AiJournalStepPayload {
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

export interface AiJournalRequestPayload {
  tripTitle: string;
  destination: string;
  dayNumber: number;
  dateLong: string;
  dayTitle: string;
  weather?: {
    tempMin: number;
    tempMax: number;
    kind: string;
    precipProb?: number;
  } | null;
  steps: AiJournalStepPayload[];
  people: string[];
  language: 'fr' | 'en';
  existingNote?: string;
}

export interface AiJournalGeneratedFields {
  dayTitle?: string;
  subtitle: string;
  marginQuote: string;
  morning: string;
  lunchTitle: string;
  lunch: string;
  afternoon: string;
  logisticsNote: string;
}

export async function generateAiJournalRemote(
  payload: AiJournalRequestPayload
): Promise<AiJournalGeneratedFields> {
  const client = await getSupabaseClient();
  const isFr = payload.language === 'fr';
  if (!client) {
    throw new Error(
      isFr
        ? 'Connexion Supabase requise pour la rédaction IA.'
        : 'Supabase connection is required for AI drafting.'
    );
  }

  const { data, error } = await client.functions.invoke<{
    journal?: Partial<AiJournalGeneratedFields>;
    error?: string;
    message?: string;
  }>('ai-journal', {
    body: payload,
  });

  if (error) {
    let serverMsg = '';
    const ctx = (error as { context?: Response }).context;
    const httpStatus = ctx?.status;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const errBody = (await ctx.json()) as { message?: string; error?: string };
        serverMsg = errBody.message || errBody.error || '';
      } catch {
        // ignore JSON parse failure
      }
    }
    if (serverMsg) {
      throw new Error(serverMsg);
    }
    const rawMsg = error.message || '';
    const lower = rawMsg.toLowerCase();
    if (httpStatus === 404) {
      throw new Error(
        isFr
          ? 'Fonction IA « ai-journal » introuvable sur Supabase.'
          : 'Supabase Edge Function "ai-journal" was not found.'
      );
    }
    if (lower.includes('failed to send a request')) {
      throw new Error(
        isFr
          ? 'Connexion momentanément interrompue avec le service IA. Réessayez dans quelques secondes.'
          : 'Temporary connection issue with the AI service. Please try again in a few seconds.'
      );
    }
    throw new Error(rawMsg || (isFr ? 'Erreur lors de la rédaction IA.' : 'AI drafting failed.'));
  }

  if (data?.error === 'GEMINI_API_KEY_MISSING') {
    throw new Error(
      isFr
        ? 'Clé GEMINI_API_KEY manquante dans les secrets Supabase Edge Functions.'
        : 'GEMINI_API_KEY secret is missing in Supabase Edge Functions.'
    );
  }

  const j = data?.journal;
  if (!j || (!j.morning && !j.afternoon)) {
    throw new Error(
      data?.message ||
        (isFr ? 'Réponse IA incomplète. Réessayez.' : 'Incomplete AI response. Please try again.')
    );
  }

  const parsedDayTitle =
    typeof j.dayTitle === 'string' && j.dayTitle.trim().length > 0
      ? j.dayTitle.trim()
      : undefined;

  return {
    dayTitle: parsedDayTitle,
    subtitle:
      typeof j.subtitle === 'string' && j.subtitle.trim().length > 0
        ? j.subtitle.trim()
        : parsedDayTitle || payload.dayTitle,
    marginQuote: typeof j.marginQuote === 'string' ? j.marginQuote : '',
    morning: typeof j.morning === 'string' ? j.morning : '',
    lunchTitle:
      typeof j.lunchTitle === 'string'
        ? j.lunchTitle
        : isFr
          ? 'Pause déjeuner'
          : 'Midday pause',
    lunch: typeof j.lunch === 'string' ? j.lunch : '',
    afternoon: typeof j.afternoon === 'string' ? j.afternoon : '',
    logisticsNote: typeof j.logisticsNote === 'string' ? j.logisticsNote : '',
  };
}

export interface TripRecapDayPayload {
  dayNumber: number;
  dateLong: string;
  dayTitle?: string;
  steps: string[];
  memory?: string;
}

export interface TripRecapRequestPayload {
  tripTitle: string;
  destination: string;
  dateRange: string;
  recapDays: TripRecapDayPayload[];
  totalBudgetLabel?: string;
  people: string[];
  language: 'fr' | 'en';
}

export interface TripRecapGeneratedFields {
  headline: string;
  summary: string;
  highlights: string[];
  closingQuote: string;
}

export async function generateTripRecapRemote(
  payload: TripRecapRequestPayload
): Promise<TripRecapGeneratedFields> {
  const client = await getSupabaseClient();
  const isFr = payload.language === 'fr';
  if (!client) {
    throw new Error(
      isFr
        ? 'Connexion Supabase requise pour la rédaction IA.'
        : 'Supabase connection is required for AI drafting.'
    );
  }

  const { data, error } = await client.functions.invoke<{
    recap?: Partial<TripRecapGeneratedFields>;
    error?: string;
    message?: string;
  }>('ai-journal', {
    body: {
      mode: 'trip_recap',
      ...payload,
    },
  });

  if (error) {
    let serverMsg = '';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const errBody = (await ctx.json()) as { message?: string; error?: string };
        serverMsg = errBody.message || errBody.error || '';
      } catch {
        // ignore
      }
    }
    if (serverMsg) throw new Error(serverMsg);
    throw new Error(
      error.message || (isFr ? 'Erreur lors du bilan IA.' : 'AI recap failed.')
    );
  }

  const r = data?.recap;
  if (!r || (!r.summary && (!Array.isArray(r.highlights) || r.highlights.length === 0))) {
    throw new Error(
      data?.message ||
        (isFr ? 'Réponse IA incomplète. Réessayez.' : 'Incomplete AI response. Please try again.')
    );
  }

  return {
    headline:
      typeof r.headline === 'string' && r.headline.trim()
        ? r.headline.trim()
        : payload.tripTitle,
    summary: typeof r.summary === 'string' ? r.summary.trim() : '',
    highlights: Array.isArray(r.highlights)
      ? r.highlights
          .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
          .map((h) => h.trim())
      : [],
    closingQuote: typeof r.closingQuote === 'string' ? r.closingQuote.trim() : '',
  };
}

export interface VideoStoryboardScene {
  dayNumber: number;
  dayLabel: string;
  title: string;
  caption: string;
  mediaHint: 'photo' | 'video';
}

export async function generateVideoStoryboardRemote(
  payload: TripRecapRequestPayload
): Promise<VideoStoryboardScene[]> {
  const client = await getSupabaseClient();
  const isFr = payload.language === 'fr';
  if (!client) {
    throw new Error(
      isFr
        ? 'Connexion Supabase requise pour le storyboard IA.'
        : 'Supabase connection is required for AI storyboard.'
    );
  }

  const { data, error } = await client.functions.invoke<{
    scenes?: Partial<VideoStoryboardScene>[];
    error?: string;
    message?: string;
  }>('ai-journal', {
    body: {
      mode: 'video_storyboard',
      ...payload,
    },
  });

  if (error) {
    let serverMsg = '';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const errBody = (await ctx.json()) as { message?: string; error?: string };
        serverMsg = errBody.message || errBody.error || '';
      } catch {
        // ignore
      }
    }
    if (serverMsg) throw new Error(serverMsg);
    throw new Error(
      error.message || (isFr ? 'Erreur lors du storyboard IA.' : 'AI storyboard failed.')
    );
  }

  const rawScenes = Array.isArray(data?.scenes) ? data.scenes : [];
  const scenes: VideoStoryboardScene[] = rawScenes
    .map((sc, idx) => ({
      dayNumber:
        typeof sc.dayNumber === 'number' && Number.isFinite(sc.dayNumber)
          ? Math.max(1, Math.round(sc.dayNumber))
          : idx + 1,
      dayLabel:
        typeof sc.dayLabel === 'string' && sc.dayLabel.trim()
          ? sc.dayLabel.trim()
          : isFr
            ? `J${idx + 1}`
            : `Day ${idx + 1}`,
      title: typeof sc.title === 'string' ? sc.title.trim() : '',
      caption: typeof sc.caption === 'string' ? sc.caption.trim() : '',
      mediaHint: sc.mediaHint === 'video' ? ('video' as const) : ('photo' as const),
    }))
    .filter((sc) => sc.title.length > 0);

  if (scenes.length === 0) {
    throw new Error(
      data?.message ||
        (isFr ? 'Réponse IA incomplète. Réessayez.' : 'Incomplete AI response. Please try again.')
    );
  }
  return scenes;
}

// ---------------------------------------------------------------------------
// Web Push Subscriptions & Trip Invite Notifications
// ---------------------------------------------------------------------------

export async function savePushSubscriptionRemote(
  authUser: AuthUser,
  sub: { endpoint: string; p256dh: string; auth: string }
): Promise<void> {
  const client = await getSupabaseClient();
  if (!client || !authUser.id || !authUser.email) return;

  const { error } = await client.from('push_subscriptions').upsert(
    {
      user_id: authUser.id,
      email: authUser.email.toLowerCase(),
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      user_agent:
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 240) : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    throw new Error(error.message);
  }
}

export async function deletePushSubscriptionRemote(endpoint: string): Promise<void> {
  const client = await getSupabaseClient();
  if (!client || !endpoint) return;
  await client.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

export async function sendInviteNotificationRemote(payload: {
  familyCode: string;
  tripTitle: string;
  invitedEmail: string;
  role: MemberRole;
  language: 'fr' | 'en';
}): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  try {
    await client.functions.invoke('notify-invite', {
      body: { event: 'invite', ...payload },
    });
  } catch {
    // Non-blocking: invitation is already saved in trip_members
  }
}

export async function sendInviteAcceptedNotificationRemote(payload: {
  familyCode: string;
  role: MemberRole;
  language: 'fr' | 'en';
}): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  try {
    await client.functions.invoke('notify-invite', {
      body: { event: 'invite_accepted', ...payload },
    });
  } catch {
    // Non-blocking: membership is already linked in trip_members
  }
}

export async function sendStepAddedNotificationRemote(payload: {
  familyCode: string;
  tripTitle: string;
  dayId: string;
  dayLabel: string;
  stepTitle: string;
  timeStart?: string;
  language: 'fr' | 'en';
}): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  try {
    await client.functions.invoke('notify-invite', {
      body: { event: 'step_added', ...payload },
    });
  } catch {
    // Non-blocking: step is already saved in trip_sync
  }
}

export async function sendFlightSavedNotificationRemote(payload: {
  familyCode: string;
  tripTitle: string;
  flightAction: 'added' | 'updated';
  flightNumber: string;
  flightRoute?: string;
  flightDate?: string;
  flightTime?: string;
  language: 'fr' | 'en';
}): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  try {
    await client.functions.invoke('notify-invite', {
      body: { event: 'flight_saved', ...payload },
    });
  } catch {
    // Non-blocking: flight is already saved in trip_sync
  }
}

export async function sendTripUpdatedNotificationRemote(payload: {
  familyCode: string;
  tripTitle: string;
  changeSummary: string;
  sectionLabel?: string;
  tab?: 'planning' | 'carnet' | 'activites' | 'budget' | 'infos';
  dayId?: string;
  excludeViewers?: boolean;
  tagKey?: string;
  language: 'fr' | 'en';
}): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  try {
    await client.functions.invoke('notify-invite', {
      body: { event: 'trip_updated', ...payload },
    });
  } catch {
    // Non-blocking: change is already saved in trip_sync
  }
}

export interface TripJoinRequest {
  id: string;
  familyCode: string;
  tripTitle: string;
  requesterId: string;
  requesterEmail: string;
  requesterName: string;
  createdAt: string;
}

export async function requestJoinTripRemote(
  familyCode: string,
  language: 'fr' | 'en'
): Promise<{ ok: boolean; tripTitle?: string; error?: string }> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) {
    return {
      ok: false,
      error: language === 'fr' ? 'Connexion Supabase indisponible.' : 'Supabase connection unavailable.',
    };
  }
  try {
    const { data, error } = await client.functions.invoke('notify-invite', {
      body: {
        event: 'request_join',
        familyCode: normalized,
        language,
      },
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    const res = data as { ok?: boolean; tripTitle?: string; error?: string } | null;
    if (!res?.ok) {
      return { ok: false, error: res?.error || 'REQUEST_FAILED' };
    }
    return { ok: true, tripTitle: res.tripTitle };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'REQUEST_FAILED',
    };
  }
}

export async function listJoinRequestsRemote(
  familyCode: string
): Promise<TripJoinRequest[]> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) return [];
  try {
    const { data, error } = await client.functions.invoke('notify-invite', {
      body: {
        event: 'list_join_requests',
        familyCode: normalized,
      },
    });
    if (error || !data || !Array.isArray((data as { requests?: unknown }).requests)) {
      return [];
    }
    return (data as { requests: TripJoinRequest[] }).requests;
  } catch {
    return [];
  }
}

export async function approveJoinRequestRemote(
  familyCode: string,
  requesterEmail: string,
  role: MemberRole,
  language: 'fr' | 'en',
  tripTitle?: string
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) {
    return { ok: false, error: 'Supabase unavailable' };
  }
  try {
    const { data, error } = await client.functions.invoke('notify-invite', {
      body: {
        event: 'approve_join_request',
        familyCode: normalized,
        requesterEmail: requesterEmail.trim().toLowerCase(),
        role,
        tripTitle,
        language,
      },
    });
    if (error) return { ok: false, error: error.message };
    const res = data as { ok?: boolean; error?: string } | null;
    return res?.ok ? { ok: true } : { ok: false, error: res?.error || 'APPROVE_FAILED' };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'APPROVE_FAILED' };
  }
}

export async function rejectJoinRequestRemote(
  familyCode: string,
  requesterEmail: string
): Promise<{ ok: boolean; error?: string }> {
  const client = await getSupabaseClient();
  const normalized = normalizeFamilyCode(familyCode);
  if (!client || !normalized) {
    return { ok: false, error: 'Supabase unavailable' };
  }
  try {
    const { data, error } = await client.functions.invoke('notify-invite', {
      body: {
        event: 'reject_join_request',
        familyCode: normalized,
        requesterEmail: requesterEmail.trim().toLowerCase(),
      },
    });
    if (error) return { ok: false, error: error.message };
    const res = data as { ok?: boolean; error?: string } | null;
    return res?.ok ? { ok: true } : { ok: false, error: res?.error || 'REJECT_FAILED' };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'REJECT_FAILED' };
  }
}

export interface TestPushResult {
  sent: number;
  total: number;
  pruned?: number;
  skipped?: string;
  reason?: string;
  error?: string;
  errors?: string[];
  targetEmail?: string;
}

export interface RegisteredPushUser {
  email: string;
  name?: string;
  deviceCount: number;
}

export async function listRegisteredPushUsersRemote(): Promise<
  RegisteredPushUser[]
> {
  const client = await getSupabaseClient();
  if (!client) return [];
  try {
    const { data, error } = await client.functions.invoke('notify-invite', {
      body: { event: 'list_push_users' },
    });
    if (error || !data || !Array.isArray((data as { users?: unknown }).users)) {
      return [];
    }
    return (data as { users: RegisteredPushUser[] }).users;
  } catch {
    return [];
  }
}

export async function sendTestPushNotificationRemote(
  language: 'fr' | 'en',
  targetEmail?: string
): Promise<TestPushResult> {
  const client = await getSupabaseClient();
  if (!client) {
    return { sent: 0, total: 0, error: 'Supabase non configuré' };
  }
  const { data, error } = await client.functions.invoke('notify-invite', {
    body: {
      event: 'test_push',
      language,
      targetEmail: targetEmail?.trim().toLowerCase() || undefined,
    },
  });
  if (error) {
    return { sent: 0, total: 0, error: error.message || 'Erreur Edge Function' };
  }
  const parsed = (data ?? {}) as Partial<TestPushResult>;
  return {
    sent: typeof parsed.sent === 'number' ? parsed.sent : 0,
    total: typeof parsed.total === 'number' ? parsed.total : 0,
    pruned: parsed.pruned,
    skipped: parsed.skipped,
    reason: parsed.reason,
    error: parsed.error,
    errors: parsed.errors,
    targetEmail: parsed.targetEmail,
  };
}

export function subscribeToMyInvites(
  authUser: AuthUser,
  onNewInvite: (familyCode: string) => void
): () => void {
  if (!isSupabaseConfigured() || !authUser.email) return () => {};

  let active = true;
  let channel: RealtimeChannel | null = null;
  let activeClient: SupabaseClient | null = null;
  const userEmail = authUser.email.toLowerCase();

  void getSupabaseClient().then((client) => {
    if (!active || !client) return;
    activeClient = client;
    channel = client
      .channel(`my-invites-${authUser.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'trip_members',
        },
        (payload) => {
          const row = payload.new as
            | { family_code?: string; email?: string; user_id?: string | null }
            | undefined;
          if (!row?.family_code) return;
          const matchesEmail =
            typeof row.email === 'string' && row.email.toLowerCase() === userEmail;
          const matchesUser = row.user_id === authUser.id;
          if (matchesEmail || matchesUser) {
            onNewInvite(row.family_code);
          }
        }
      )
      .subscribe();
  });

  return () => {
    active = false;
    if (activeClient && channel) {
      void activeClient.removeChannel(channel);
    }
  };
}

// ---------------------------------------------------------------------------
// Flight Lookup (Supabase Edge Function: flight-lookup)
// ---------------------------------------------------------------------------

export interface FlightLookupData {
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

export async function lookupFlightRemote(payload: {
  flightNumber: string;
  date?: string;
  language: 'fr' | 'en';
}): Promise<FlightLookupData> {
  const client = await getSupabaseClient();
  if (!client) {
    throw new Error(
      payload.language === 'fr'
        ? 'Supabase non configuré : impossible de rechercher le vol.'
        : 'Supabase is not configured: unable to look up flight.'
    );
  }

  const { data, error } = await client.functions.invoke('flight-lookup', {
    body: payload,
  });

  if (error) {
    let message = error.message || 'Flight lookup failed';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const errBody = await ctx.json();
        if (errBody && typeof errBody.error === 'string') {
          message = errBody.error;
        }
      }
    } catch {
      // Keep default error message
    }
    throw new Error(message);
  }

  const f = (data as { flight?: FlightLookupData } | null)?.flight;
  if (!f) {
    throw new Error(
      payload.language === 'fr'
        ? 'Aucune information trouvée pour ce vol.'
        : 'No information found for this flight.'
    );
  }

  return f;
}

export async function searchFlightsByRouteRemote(payload: {
  fromCity: string;
  toCity: string;
  date?: string;
  language: 'fr' | 'en';
}): Promise<FlightLookupData[]> {
  const client = await getSupabaseClient();
  if (!client) {
    throw new Error(
      payload.language === 'fr'
        ? 'Supabase non configuré : impossible de rechercher les vols.'
        : 'Supabase is not configured: unable to search flights.'
    );
  }

  const { data, error } = await client.functions.invoke('flight-lookup', {
    body: {
      mode: 'by_route',
      fromCity: payload.fromCity.trim(),
      toCity: payload.toCity.trim(),
      date: payload.date || undefined,
      language: payload.language,
    },
  });

  if (error) {
    let message = error.message || 'Flight route search failed';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const errBody = await ctx.json();
        if (errBody && typeof errBody.error === 'string') {
          message = errBody.error;
        }
      }
    } catch {
      // Keep default error message
    }
    throw new Error(message);
  }

  const flights = (data as { flights?: FlightLookupData[] } | null)?.flights;
  return Array.isArray(flights) ? flights : [];
}

// ---------------------------------------------------------------------------
// Built-in Gemini Travel Assistant (Supabase Edge Function: ai-assistant)
// ---------------------------------------------------------------------------

export interface AssistantActionBase {
  summary: string;
}

export interface AssistantAddStepAction extends AssistantActionBase {
  type: 'add_step';
  dayId: string;
  kind?: 'activite' | 'repas' | 'transport';
  transportMode?:
    | 'avion'
    | 'train'
    | 'metro'
    | 'voiture'
    | 'taxi'
    | 'bus'
    | 'ferry'
    | 'marche'
    | 'autre';
  timeStart: string;
  timeEnd?: string;
  title: string;
  location?: string;
  transport?: string;
  description?: string;
  bookingStatus?: 'a_reserver' | 'reserve' | 'sur_place' | 'entree_libre';
  costGbp?: number;
  costNote?: string;
  minAge?: number;
}

export interface AssistantUpdateStepAction extends AssistantActionBase {
  type: 'update_step';
  stepId: string;
  dayId?: string;
  kind?: 'activite' | 'repas' | 'transport';
  timeStart?: string;
  timeEnd?: string;
  title?: string;
  location?: string;
  transport?: string;
  description?: string;
  bookingStatus?: 'a_reserver' | 'reserve' | 'sur_place' | 'entree_libre';
  costGbp?: number;
  done?: boolean;
}

export interface AssistantDeleteStepAction extends AssistantActionBase {
  type: 'delete_step';
  stepId: string;
}

export interface AssistantAddExpenseAction extends AssistantActionBase {
  type: 'add_expense';
  dayId?: string;
  title: string;
  category?:
    | 'logement'
    | 'activites'
    | 'repas'
    | 'courses'
    | 'transports'
    | 'shopping'
    | 'cadeaux'
    | 'extras';
  amountGbp: number;
  paid?: boolean;
  forAll?: boolean;
  people?: string[];
  note?: string;
}

export interface AssistantAddChecklistAction extends AssistantActionBase {
  type: 'add_checklist';
  label: string;
  category?: 'papiers' | 'reservations' | 'bagages' | 'enfants';
}

export interface AssistantToggleChecklistAction extends AssistantActionBase {
  type: 'toggle_checklist';
  itemId: string;
}

export interface AssistantAddNoteAction extends AssistantActionBase {
  type: 'add_note';
  title: string;
  content: string;
  mapsQuery?: string;
}

export interface AssistantAddFlightAction extends AssistantActionBase {
  type: 'add_flight';
  direction?: 'outbound' | 'inbound' | 'other';
  flightNumber: string;
  airline?: string;
  date?: string;
  from?: string;
  to?: string;
  departure?: string;
  arrival?: string;
  fromTerminal?: string;
  toTerminal?: string;
  gateNote?: string;
  baggageNote?: string;
}

export interface AssistantAttachment {
  name: string;
  mimeType: string;
  data: string; // base64 without data: prefix
}

export type AssistantAction =
  | AssistantAddStepAction
  | AssistantUpdateStepAction
  | AssistantDeleteStepAction
  | AssistantAddFlightAction
  | AssistantAddExpenseAction
  | AssistantAddChecklistAction
  | AssistantToggleChecklistAction
  | AssistantAddNoteAction;

export interface AssistantResponse {
  reply: string;
  actions: AssistantAction[];
}

export async function askTripAssistantRemote(payload: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  attachments?: AssistantAttachment[];
  canEdit: boolean;
  language: 'fr' | 'en';
  todayIso: string;
  selectedDayId: string;
  trip: Record<string, unknown>;
}): Promise<AssistantResponse> {
  const client = await getSupabaseClient();
  if (!client) {
    throw new Error(
      payload.language === 'fr'
        ? 'Supabase non configuré : assistant indisponible.'
        : 'Supabase is not configured: assistant unavailable.'
    );
  }

  const { data, error } = await client.functions.invoke('ai-assistant', {
    body: payload,
  });

  if (error) {
    let message = error.message || 'Assistant request failed';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const errBody = await ctx.json();
        if (errBody && typeof errBody.error === 'string') {
          message = errBody.error;
        }
      }
    } catch {
      // Keep default error message
    }
    throw new Error(message);
  }

  const parsed = data as Partial<AssistantResponse> | null;
  return {
    reply:
      typeof parsed?.reply === 'string'
        ? parsed.reply
        : payload.language === 'fr'
          ? 'Voici ce que je peux vous proposer.'
          : 'Here is what I suggest.',
    actions: Array.isArray(parsed?.actions) ? parsed.actions : [],
  };
}

export interface TripSetupAiRequest {
  language: 'fr' | 'en';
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

export interface TripSetupAiResponse {
  checklist: Array<{
    label: string;
    category: 'papiers' | 'reservations' | 'bagages' | 'enfants';
  }>;
  steps: Array<{
    dayId: string;
    kind: 'activite' | 'repas' | 'transport';
    timeStart: string;
    timeEnd?: string;
    title: string;
    location: string;
    description: string;
    bookingStatus: 'a_reserver' | 'reserve' | 'sur_place' | 'entree_libre';
    costGbp?: number;
    minAge?: number | null;
  }>;
  groceries: Array<{
    label: string;
    category: 'petit_dej' | 'repas' | 'gouter' | 'boissons' | 'maison';
  }>;
  error?: string;
}

export async function generateTripSetupRemote(
  payload: TripSetupAiRequest
): Promise<TripSetupAiResponse> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      checklist: [],
      steps: [],
      groceries: [],
      error: 'Supabase non configuré',
    };
  }
  const { data, error } = await client.functions.invoke('ai-trip-setup', {
    body: payload,
  });
  if (error) {
    return {
      checklist: [],
      steps: [],
      groceries: [],
      error: error.message || 'Erreur lors de la génération IA',
    };
  }
  const parsed = (data ?? {}) as Partial<TripSetupAiResponse>;
  return {
    checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
    steps: Array.isArray(parsed.steps) ? parsed.steps : [],
    groceries: Array.isArray(parsed.groceries) ? parsed.groceries : [],
    error: parsed.error,
  };
}


