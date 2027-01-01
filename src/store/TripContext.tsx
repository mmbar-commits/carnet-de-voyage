import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { formatCurrencyAmount } from '../data/currencies';
import { TRIP_DAYS } from '../data/days';
import { getBookingLabel, getDayLabel } from '../i18n/translations';
import { consumeModalBackPop } from '../utils/backNavigation';
import { formatTravelersForAi } from '../utils/compatibility';
import {
  getDefaultDayIdForTrip,
  insertStepChronologically,
} from '../utils/tripDay';
import {
  buildMonogram,
  buildTripDays,
  buildTripSummary,
  createBlankTripState,
  createSkeletonTripState,
  DEFAULT_LONDON_TRIP_ID,
  formatTripSubtitle,
  generateTripCode,
  type CreateBlankTripInput,
} from '../data/tripFactory';
import type {
  AuthUser,
  BonusActivity,
  BookingStatus,
  ChecklistItem,
  ExchangeRates,
  Expense,
  ExpenseCategory,
  GroceryCategory,
  Language,
  LanguagePreference,
  MemberRole,
  PracticalNote,
  SyncStatus,
  TabId,
  TripAccessRole,
  TripCurrencies,
  TripDay,
  TripFlight,
  TripMember,
  TripMeta,
  TripState,
  TripStep,
  TripSummary,
  TripTodoItem,
} from '../types/trip';
import {
  clearUserCachedTrips,
  createDefaultState,
  DEFAULT_RATES,
  DEFAULT_UPDATED_AT,
  detectDeviceLanguage,
  isValidTripState,
  loadFamilyCode,
  loadLanguagePreference,
  loadTripsIndex,
  loadTripStateForCode,
  loadUserTripsIndex,
  loadUserTripState,
  migrateTripState,
  removeTripFromIndex,
  removeUserCachedTrip,
  saveFamilyCode,
  saveLanguagePreference,
  saveSelectedDay,
  saveTripStateForCode,
  saveUserTripsIndex,
  saveUserTripState,
  STATE_VERSION,
  upsertTripSummary,
} from './storage';
import {
  claimTripAsAdmin,
  deleteTripMember,
  deleteTripRemote,
  fetchMyTripsCatalog,
  generateAiJournalRemote,
  generateTripRecapRemote,
  generateTripSetupRemote,
  getCurrentAuthUser,
  inviteOrUpdateMember,
  isSupabaseConfigured,
  leaveTripRemote,
  normalizeFamilyCode,
  pullRemoteState,
  pushRemoteState,
  resolveTripAccess,
  savePushSubscriptionRemote,
  sendFlightSavedNotificationRemote,
  sendInviteNotificationRemote,
  sendPasswordResetEmail,
  sendStepAddedNotificationRemote,
  sendTripUpdatedNotificationRemote,
  signInWithGoogleOAuth,
  signInWithMagicLink,
  signInWithPassword,
  signOutAuth,
  signUpWithPassword,
  subscribeAuthState,
  subscribeToFamilySync,
  subscribeToMyInvites,
  syncUserLanguageMetadata,
  updateTripMemberRole,
  updateUserPassword,
} from './sync';
import { getExistingPushSubscription } from './push';
import {
  fetchOpenMeteoWeather,
  isWeatherCacheStale,
  loadCachedOrSeasonalWeather,
  type DayWeather,
} from './weather';

const BOOKING_CYCLE: BookingStatus[] = [
  'a_reserver',
  'reserve',
  'sur_place',
  'entree_libre',
];

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

interface TripBundle {
  code: string;
  state: TripState;
}

function createEmptyPlaceholderState(): TripState {
  const today = new Date().toISOString().slice(0, 10);
  return {
    version: STATE_VERSION,
    updatedAt: DEFAULT_UPDATED_AT,
    meta: {
      title: '',
      subtitle: '',
      destination: '',
      monogramTop: '',
      monogramBottom: '',
      startDate: today,
      endDate: today,
      lat: 0,
      lng: 0,
      timezone: 'UTC',
      isLondonDefault: false,
    },
    days: [],
    steps: [],
    memories: {},
    expenses: [],
    checklist: [],
    rates: { ...DEFAULT_RATES },
    currencies: { tripCurrency: 'EUR', homeCurrency: 'EUR' },
    people: [],
    paymentMethods: [],
    practicalNotes: [],
  };
}

function loadInitialTripBundle(): TripBundle {
  const code = normalizeFamilyCode(loadFamilyCode()) || DEFAULT_LONDON_TRIP_ID;
  const loaded = loadTripStateForCode(code);
  if (loaded) {
    return { code, state: loaded };
  }
  if (code === DEFAULT_LONDON_TRIP_ID) {
    return { code, state: createDefaultState() };
  }
  return { code, state: createSkeletonTripState(code, STATE_VERSION) };
}

interface TripContextValue {
  state: TripState;
  days: TripDay[];
  trips: TripSummary[];
  authRequired: boolean;
  activeTripId: string | null;
  tripsLoading: boolean;
  hubNotice: string | null;
  clearHubNotice: () => void;
  openTrip: (tripId: string) => void;
  closeActiveTrip: () => void;
  joinTripByCode: (
    rawCode: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    isPrivateDenied?: boolean;
    normalizedCode?: string;
  }>;
  tripsModalOpen: boolean;
  setTripsModalOpen: (open: boolean) => void;
  switchTrip: (tripId: string) => void;
  createNewTrip: (
    input: CreateBlankTripInput
  ) => Promise<{ ok: boolean; tripId?: string; error?: string }>;
  updateTripMeta: (patch: Partial<TripMeta>) => void;
  updateTripDates: (
    startDate: string,
    endDate: string,
    options?: { regeneratePlanning?: boolean; updateFlightDates?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;

  lang: Language;
  langPref: LanguagePreference;
  detectedDeviceLang: Language;
  activeTab: TabId;
  planningViewMode: 'overview' | 'day';
  selectedDayId: string;
  syncStatus: SyncStatus;
  weatherByDay: Record<string, DayWeather>;
  setLang: (lang: Language) => void;
  setLangPref: (pref: LanguagePreference) => void;
  setActiveTab: (tab: TabId) => void;
  setPlanningViewMode: (mode: 'overview' | 'day') => void;
  setSelectedDayId: (dayId: string) => void;
  navigateToDay: (dayId: string, tab?: TabId) => void;

  // Option A — Accounts & Roles (admin / editor / viewer)
  authUser: AuthUser | null;
  authLoading: boolean;
  tripRole: TripAccessRole;
  tripMembers: TripMember[];
  membersSqlReady: boolean;
  canEdit: boolean;
  canManageMembers: boolean;
  canViewBudget: boolean;
  isArchived: boolean;
  canToggleArchive: boolean;
  previewReadOnly: boolean;
  setPreviewReadOnly: (enabled: boolean) => void;
  setHideBudgetForViewers: (hide: boolean) => void;
  setMemberBudgetHidden: (email: string, hidden: boolean) => void;
  setTripArchived: (archived: boolean) => void;
  accountModalOpen: boolean;
  setAccountModalOpen: (open: boolean) => void;
  passwordRecoveryMode: boolean;
  dismissPasswordRecovery: () => void;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signUp: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; needsConfirmation?: boolean; error?: string }>;
  sendMagicLink: (email: string) => Promise<{ ok: boolean; error?: string }>;
  sendPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  updatePassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  signInWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  claimCurrentTrip: () => Promise<{ ok: boolean; error?: string }>;
  inviteMember: (email: string, role: MemberRole) => Promise<{ ok: boolean; error?: string }>;
  changeMemberRole: (memberId: string, role: MemberRole) => Promise<{ ok: boolean; error?: string }>;
  removeMember: (memberId: string) => Promise<{ ok: boolean; error?: string }>;
  refreshAccess: () => Promise<void>;

  // Planning
  toggleStepDone: (stepId: string) => void;
  cycleStepBookingStatus: (stepId: string) => void;
  setStepBookingStatus: (stepId: string, status: BookingStatus) => void;
  addStep: (step: Omit<TripStep, 'id' | 'order'>) => void;
  updateStep: (stepId: string, patch: Partial<Omit<TripStep, 'id'>>) => void;
  addStepExpense: (
    stepId: string,
    item: Omit<import('../types/trip').StepExpenseItem, 'id'>
  ) => void;
  updateStepExpense: (
    stepId: string,
    itemId: string,
    item: Omit<import('../types/trip').StepExpenseItem, 'id'>
  ) => void;
  deleteStepExpense: (stepId: string, itemId: string) => void;
  deleteStep: (stepId: string) => void;
  moveStepOrder: (stepId: string, direction: 'up' | 'down') => void;
  moveStepToDay: (stepId: string, targetDayId: string) => void;

  // Activities
  assignBonusActivity: (activity: BonusActivity, dayId: string, timeStart?: string) => void;

  // Carnet
  updateMemory: (dayId: string, note: string) => void;
  generateDayJournal: (dayId: string) => Promise<{ ok: boolean; error?: string }>;
  clearDayAiJournal: (dayId: string) => void;
  generateTripRecap: () => Promise<{ ok: boolean; error?: string }>;
  clearTripRecap: () => void;

  // Budget, Voyageurs & Moyens de paiement
  toggleExpensePaid: (expenseId: string) => void;
  addExpense: (expense: Omit<Expense, 'id'>) => void;
  updateExpense: (expenseId: string, patch: Partial<Omit<Expense, 'id'>>) => void;
  deleteExpense: (expenseId: string) => void;
  updateRates: (rates: ExchangeRates) => void;
  updateCurrencies: (currencies: TripCurrencies, rate?: number) => void;
  updateBudgetGoal: (amountInTrip?: number) => void;
  addPerson: (name: string, age?: number) => void;
  updatePersonAge: (name: string, age?: number) => void;
  removePerson: (name: string) => void;
  addExternalPerson: (name: string) => void;
  removeExternalPerson: (name: string) => void;
  addPaymentMethod: (name: string, owner?: string) => void;
  renamePaymentMethod: (oldName: string, newName: string) => void;
  setPaymentMethodOwner: (name: string, owner?: string) => void;
  removePaymentMethod: (name: string) => void;

  // Practical notes & Flights
  addPracticalNote: (note: Omit<PracticalNote, 'id'>) => void;
  updatePracticalNote: (id: string, patch: Partial<Omit<PracticalNote, 'id'>>) => void;
  deletePracticalNote: (id: string) => void;
  addFlight: (flight: Omit<TripFlight, 'id'>) => void;
  updateFlight: (id: string, patch: Partial<Omit<TripFlight, 'id'>>) => void;
  deleteFlight: (id: string) => void;
  addTodoItem: (item: Omit<TripTodoItem, 'id' | 'createdAt'>) => void;
  updateTodoItem: (id: string, patch: Partial<Omit<TripTodoItem, 'id' | 'createdAt'>>) => void;
  deleteTodoItem: (id: string) => void;
  scheduleTodoItem: (todoId: string, dayId: string, timeStart: string) => void;

  // Infos & Sync
  toggleChecklistItem: (itemId: string) => void;
  addChecklistItem: (label: string, category: ChecklistItem['category']) => void;
  deleteChecklistItem: (itemId: string) => void;
  toggleGroceryItem: (itemId: string) => void;
  addGroceryItem: (label: string, category: GroceryCategory) => void;
  deleteGroceryItem: (itemId: string) => void;
  setFamilyCode: (code: string) => void;
  triggerManualSync: () => Promise<void>;
  refreshCurrentView: () => Promise<void>;
  exportTripJson: () => string;
  importTripJson: (raw: string) => { ok: boolean; error?: string };
  resetTripState: () => void;
  deleteCurrentTrip: () => Promise<{ ok: boolean; error?: string }>;
  leaveCurrentTrip: () => Promise<{ ok: boolean; error?: string; sqlNeeded?: boolean }>;
}

const TripContext = createContext<TripContextValue | null>(null);

export function TripProvider({ children }: { children: ReactNode }) {
  const authRequired = isSupabaseConfigured();

  const [initialLocal] = useState<TripBundle | null>(() =>
    authRequired ? null : loadInitialTripBundle()
  );
  const [activeTripId, setActiveTripId] = useState<string | null>(() =>
    authRequired ? null : (initialLocal?.code ?? DEFAULT_LONDON_TRIP_ID)
  );
  const [tripBundle, setTripBundle] = useState<TripBundle>(() =>
    authRequired
      ? { code: '', state: createEmptyPlaceholderState() }
      : (initialLocal ?? loadInitialTripBundle())
  );
  const familyCode = authRequired ? (activeTripId ?? '') : tripBundle.code;
  const state = tripBundle.state;

  const days = useMemo<TripDay[]>(
    () => (state.days && state.days.length > 0 ? state.days : authRequired ? [] : TRIP_DAYS),
    [state.days, authRequired]
  );

  const [localTrips, setLocalTrips] = useState<TripSummary[]>(() => {
    if (authRequired) return [];
    const initial = loadTripsIndex();
    const hasCurrent = initial.some((t) => t.id === tripBundle.code);
    if (!hasCurrent) {
      return upsertTripSummary(buildTripSummary(tripBundle.code, tripBundle.state));
    }
    return initial;
  });
  const [catalogTrips, setCatalogTrips] = useState<TripSummary[]>([]);
  const [tripsLoading, setTripsLoading] = useState<boolean>(() => authRequired);
  const [hubNotice, setHubNotice] = useState<string | null>(null);
  const [remoteMyTrips, setRemoteMyTrips] = useState<
    { familyCode: string; role: MemberRole }[]
  >([]);
  const [tripsModalOpen, setTripsModalOpen] = useState<boolean>(false);

  const [langPref, setLangPrefState] = useState<LanguagePreference>(() =>
    loadLanguagePreference()
  );
  const [detectedDeviceLang, setDetectedDeviceLang] = useState<Language>(() =>
    detectDeviceLanguage()
  );
  const lang: Language = langPref === 'auto' ? detectedDeviceLang : langPref;

  useEffect(() => {
    const handleLanguageChange = () => {
      setDetectedDeviceLang(detectDeviceLanguage());
    };
    window.addEventListener('languagechange', handleLanguageChange);
    return () => {
      window.removeEventListener('languagechange', handleLanguageChange);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const [activeTab, setActiveTab] = useState<TabId>('planning');
  const [planningViewMode, setPlanningViewMode] = useState<'overview' | 'day'>('overview');
  const [selectedDayIdState, setSelectedDayIdState] = useState<string>(() => {
    if (authRequired) return '';
    const initialDays =
      tripBundle.state.days && tripBundle.state.days.length > 0
        ? tripBundle.state.days
        : TRIP_DAYS;
    return getDefaultDayIdForTrip(initialDays, tripBundle.state.meta.timezone);
  });

  const selectedDayId = useMemo(() => {
    if (days.length === 0) return '';
    return days.some((d) => d.id === selectedDayIdState)
      ? selectedDayIdState
      : getDefaultDayIdForTrip(days, state.meta.timezone);
  }, [days, selectedDayIdState, state.meta.timezone]);

  useEffect(() => {
    if (selectedDayId && selectedDayId !== selectedDayIdState) {
      setSelectedDayIdState(selectedDayId);
      if (!authRequired) {
        saveSelectedDay(selectedDayId);
      }
    }
  }, [selectedDayId, selectedDayIdState, authRequired]);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => ({
    mode: authRequired ? 'supabase_ready' : 'local',
    familyCode: authRequired ? '' : tripBundle.code,
  }));

  const [weatherByDay, setWeatherByDay] = useState<Record<string, DayWeather>>(() =>
    authRequired ? {} : loadCachedOrSeasonalWeather(tripBundle.code, days, tripBundle.state.meta)
  );

  // Option A — Auth & role access state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => authRequired);
  const [tripRole, setTripRole] = useState<TripAccessRole>(() =>
    authRequired ? 'none' : 'unclaimed'
  );
  const [tripMembers, setTripMembers] = useState<TripMember[]>([]);
  const [membersSqlReady, setMembersSqlReady] = useState<boolean>(true);
  const [previewReadOnly, setPreviewReadOnly] = useState<boolean>(false);
  const [accountModalOpen, setAccountModalOpen] = useState<boolean>(false);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState<boolean>(false);

  const isActualReadOnly = tripRole === 'viewer' || tripRole === 'none';
  const isArchived = Boolean(state.archived);
  const canToggleArchive = !isActualReadOnly && !previewReadOnly;
  const canEdit = !isActualReadOnly && !previewReadOnly && !isArchived;
  const canManageMembers = tripRole === 'admin' && !previewReadOnly;
  const currentUserEmailNorm = authUser?.email?.trim().toLowerCase() ?? '';
  const isHiddenByEmail =
    tripRole !== 'admin' &&
    tripRole !== 'unclaimed' &&
    Boolean(currentUserEmailNorm) &&
    (state.hiddenBudgetEmails ?? []).some(
      (e) => e.trim().toLowerCase() === currentUserEmailNorm
    );
  const canViewBudget = previewReadOnly
    ? !state.hideBudgetForViewers
    : tripRole === 'admin' || tripRole === 'unclaimed'
      ? true
      : !isHiddenByEmail && !(tripRole === 'viewer' && Boolean(state.hideBudgetForViewers));

  const applyingRemoteRef = useRef(false);
  const pushTimeoutRef = useRef<number | null>(null);
  const bundleRef = useRef(tripBundle);
  bundleRef.current = tripBundle;
  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;
  const canToggleArchiveRef = useRef(canToggleArchive);
  canToggleArchiveRef.current = canToggleArchive;
  const authUserRef = useRef(authUser);
  authUserRef.current = authUser;
  const remoteMyTripsRef = useRef(remoteMyTrips);
  remoteMyTripsRef.current = remoteMyTrips;
  const catalogReqRef = useRef(0);

  // Keep document.title privacy-safe on Landing/Hub and contextual when a trip is open
  useEffect(() => {
    if (authRequired && (!authUser || !activeTripId)) {
      document.title = 'Carnet de Voyage';
      return;
    }
    document.title = state.meta.title ? `${state.meta.title} — Carnet de Voyage` : 'Carnet de Voyage';
  }, [authRequired, authUser, activeTripId, state.meta.title]);

  // Keep trips index synced with current active trip's metadata
  useEffect(() => {
    const roleForActive: MemberRole | undefined =
      tripRole === 'admin' || tripRole === 'editor' || tripRole === 'viewer'
        ? tripRole
        : undefined;

    if (!authRequired) {
      if (!familyCode) return;
      const summary = buildTripSummary(familyCode, state, roleForActive);
      setLocalTrips(upsertTripSummary(summary));
      return;
    }

    if (!authUser || !activeTripId || tripBundle.code !== activeTripId || !state.meta.title) {
      return;
    }
    if (!roleForActive) return;

    const summary = buildTripSummary(activeTripId, state, roleForActive);
    setCatalogTrips((prev) => {
      const idx = prev.findIndex((item) => item.id === activeTripId);
      if (idx < 0) return prev;
      const existing = prev[idx];
      if (
        existing.title === summary.title &&
        existing.subtitle === summary.subtitle &&
        existing.destination === summary.destination &&
        existing.monogramTop === summary.monogramTop &&
        existing.monogramBottom === summary.monogramBottom &&
        existing.startDate === summary.startDate &&
        existing.endDate === summary.endDate &&
        existing.role === summary.role &&
        Boolean(existing.archived) === Boolean(summary.archived)
      ) {
        return prev;
      }
      const next = prev.map((item, i) => (i === idx ? summary : item));
      saveUserTripsIndex(authUser.id, next);
      return next;
    });
  }, [
    authRequired,
    authUser,
    activeTripId,
    tripBundle.code,
    familyCode,
    state,
    tripRole,
  ]);

  // Authorized trips list: strictly catalogTrips when authRequired, local merge otherwise
  const trips = useMemo<TripSummary[]>(() => {
    if (authRequired) {
      return catalogTrips;
    }

    const roleMap = new Map<string, MemberRole>();
    for (const r of remoteMyTrips) {
      roleMap.set(r.familyCode, r.role);
    }
    if (tripRole === 'admin' || tripRole === 'editor' || tripRole === 'viewer') {
      roleMap.set(familyCode, tripRole);
    }

    const byId = new Map<string, TripSummary>();
    for (const item of localTrips) {
      const role = roleMap.get(item.id) ?? item.role;
      byId.set(item.id, role ? { ...item, role } : item);
    }

    for (const remote of remoteMyTrips) {
      if (!byId.has(remote.familyCode)) {
        const cached = loadTripStateForCode(remote.familyCode);
        if (cached) {
          byId.set(
            remote.familyCode,
            buildTripSummary(remote.familyCode, cached, remote.role)
          );
        } else {
          const mono = buildMonogram(remote.familyCode, '');
          byId.set(remote.familyCode, {
            id: remote.familyCode,
            title: remote.familyCode,
            subtitle: remote.familyCode,
            destination: remote.familyCode,
            monogramTop: mono.top,
            monogramBottom: '··',
            startDate: '',
            endDate: '',
            role: remote.role,
          });
        }
      }
    }

    return Array.from(byId.values());
  }, [authRequired, catalogTrips, localTrips, remoteMyTrips, familyCode, tripRole]);

  // Keep budget tab inaccessible when hidden for viewers
  useEffect(() => {
    if (!canViewBudget && activeTab === 'budget') {
      setActiveTab('planning');
    }
  }, [canViewBudget, activeTab]);

  // Dynamic multi-destination Open-Meteo weather (never runs when logged out or on TripsHub)
  const dayIdsKey = useMemo(() => days.map((d) => d.id).join(','), [days]);
  const weatherLat = state.meta.lat;
  const weatherLng = state.meta.lng;
  const weatherTz = state.meta.timezone;
  const isLondonDefault = Boolean(state.meta.isLondonDefault);

  useEffect(() => {
    if ((authRequired && (!authUser || !activeTripId)) || !familyCode || days.length === 0) {
      setWeatherByDay({});
      return;
    }

    const meta = {
      lat: weatherLat,
      lng: weatherLng,
      timezone: weatherTz,
      isLondonDefault,
    };

    // Immediately show cached or seasonal (London-only) weather for this trip
    setWeatherByDay(loadCachedOrSeasonalWeather(familyCode, days, meta));

    let cancelled = false;
    let inFlight = false;
    let activeController: AbortController | null = null;

    const refreshWeather = () => {
      if (cancelled || inFlight || !isWeatherCacheStale(familyCode, days)) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      inFlight = true;
      activeController = new AbortController();
      void fetchOpenMeteoWeather(familyCode, days, meta, activeController.signal)
        .then((next) => {
          if (!cancelled && next) {
            setWeatherByDay(next);
          }
        })
        .finally(() => {
          inFlight = false;
          activeController = null;
        });
    };

    refreshWeather();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshWeather();
      }
    };
    const handleOnline = () => refreshWeather();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      activeController?.abort();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [
    authRequired,
    authUser,
    activeTripId,
    familyCode,
    dayIdsKey,
    weatherLat,
    weatherLng,
    weatherTz,
    isLondonDefault,
  ]);

  const resetToLoggedOutState = useCallback(
    (previousUserId?: string | null) => {
      catalogReqRef.current += 1;
      if (pushTimeoutRef.current) {
        window.clearTimeout(pushTimeoutRef.current);
        pushTimeoutRef.current = null;
      }
      if (authRequired) {
        clearUserCachedTrips(previousUserId);
        setActiveTripId(null);
        setTripBundle({ code: '', state: createEmptyPlaceholderState() });
        setCatalogTrips([]);
        setRemoteMyTrips([]);
        setTripMembers([]);
        setTripRole('none');
        setTripsLoading(false);
        setPreviewReadOnly(false);
        setTripsModalOpen(false);
        setAccountModalOpen(false);
        setPasswordRecoveryMode(false);
        setHubNotice(null);
        setWeatherByDay({});
        setSyncStatus({ mode: 'supabase_ready', familyCode: '' });
      }
    },
    [authRequired]
  );

  // Subscribe to Supabase Auth session
  useEffect(() => {
    if (!authRequired) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    void getCurrentAuthUser().then((user) => {
      if (!mounted) return;
      setAuthUser(user);
      setAuthLoading(false);
    });

    const unsub = subscribeAuthState((nextUser, event) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecoveryMode(false);
      }
      const prevUserId = authUserRef.current?.id;
      if (!nextUser && prevUserId) {
        resetToLoggedOutState(prevUserId);
      }
      setAuthUser(nextUser);
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [authRequired, resetToLoggedOutState]);

  // Keep Supabase user_metadata.lang synced with user's active language for all auth emails
  useEffect(() => {
    if (!authRequired || !authUser) return;
    void syncUserLanguageMetadata(lang);
  }, [authRequired, authUser?.id, lang]);

  const loadAuthorizedCatalog = useCallback(
    async (user: AuthUser, opts?: { silent?: boolean }): Promise<TripSummary[]> => {
      const reqId = ++catalogReqRef.current;
      if (!opts?.silent) {
        setTripsLoading(true);
      }
      try {
        const res = await fetchMyTripsCatalog(user);
        if (catalogReqRef.current !== reqId) return [];

        setMembersSqlReady(res.sqlReady);
        setRemoteMyTrips(res.memberships);

        for (const [code, tripState] of Object.entries(res.statesByCode)) {
          saveUserTripState(user.id, code, tripState);
        }
        saveUserTripsIndex(user.id, res.trips);
        setCatalogTrips(res.trips);
        return res.trips;
      } catch {
        if (catalogReqRef.current !== reqId) return [];
        // Offline fallback: only this user's previously cached trips (never London by default)
        const cachedList = loadUserTripsIndex(user.id);
        setCatalogTrips(cachedList);
        setRemoteMyTrips(
          cachedList
            .filter((item): item is TripSummary & { role: MemberRole } => Boolean(item.role))
            .map((item) => ({ familyCode: item.id, role: item.role }))
        );
        return cachedList;
      } finally {
        if (catalogReqRef.current === reqId) {
          setTripsLoading(false);
        }
      }
    },
    []
  );

  // Remember the user's last screen (active trip vs Mes voyages hub) across app restarts
  const lastTripRestoredForUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authRequired || !authUser) return;
    if (lastTripRestoredForUserRef.current !== authUser.id) return;
    try {
      const key = `carnet-last-active-trip-v1:${authUser.id}`;
      if (activeTripId) {
        window.localStorage.setItem(key, normalizeFamilyCode(activeTripId));
      } else {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
  }, [authRequired, authUser, activeTripId]);

  // Fetch authorized trip catalog when user signs in (when authRequired is true)
  useEffect(() => {
    if (!authRequired || authLoading) return;
    if (!authUser) {
      lastTripRestoredForUserRef.current = null;
      setActiveTripId(null);
      setTripBundle({ code: '', state: createEmptyPlaceholderState() });
      setCatalogTrips([]);
      setRemoteMyTrips([]);
      setTripMembers([]);
      setTripRole('none');
      setTripsLoading(false);
      setPreviewReadOnly(false);
      return;
    }
    void loadAuthorizedCatalog(authUser).then((loadedTrips) => {
      let openedFromDeepLink = false;
      try {
        const params = new URLSearchParams(window.location.search);
        const deepTrip = params.get('trip');
        const deepDay = params.get('day');
        const deepTab = params.get('tab');
        if (deepTrip) {
          const cleanCode = normalizeFamilyCode(deepTrip);
          params.delete('trip');
          if (deepDay) params.delete('day');
          if (deepTab) params.delete('tab');
          const nextSearch = params.toString();
          const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', nextUrl);
          if (cleanCode) {
            openedFromDeepLink = true;
            setActiveTripId(cleanCode);
            const cached = loadUserTripState(authUser.id, cleanCode);
            const targetState = cached ?? createSkeletonTripState(cleanCode);
            setTripBundle({
              code: cleanCode,
              state: targetState,
            });
            if (
              deepTab === 'planning' ||
              deepTab === 'carnet' ||
              deepTab === 'activites' ||
              deepTab === 'budget' ||
              deepTab === 'infos'
            ) {
              setActiveTab(deepTab);
            }
            if (deepDay) {
              setSelectedDayIdState(deepDay);
            } else {
              setSelectedDayIdState(
                getDefaultDayIdForTrip(targetState.days, targetState.meta.timezone)
              );
            }
          }
        }
      } catch {
        // Ignore URL parsing errors
      }

      if (!openedFromDeepLink) {
        try {
          const rawSaved = window.localStorage.getItem(
            `carnet-last-active-trip-v1:${authUser.id}`
          );
          const savedCode = rawSaved ? normalizeFamilyCode(rawSaved) : '';
          if (savedCode && loadedTrips.some((trip) => trip.id === savedCode)) {
            setActiveTripId(savedCode);
            const cached = loadUserTripState(authUser.id, savedCode);
            const targetState = cached ?? createSkeletonTripState(savedCode);
            setTripBundle({
              code: savedCode,
              state: targetState,
            });
            setSelectedDayIdState(
              getDefaultDayIdForTrip(targetState.days, targetState.meta.timezone)
            );
          }
        } catch {
          // Ignore storage errors
        }
      }
      lastTripRestoredForUserRef.current = authUser.id;
    });

    // Silently keep existing Web Push subscription linked to this signed-in user
    void getExistingPushSubscription().then((sub) => {
      if (sub) {
        void savePushSubscriptionRemote(authUser, sub).catch(() => undefined);
      }
    });

    // Listen in real time for brand-new trip invitations targeting this user
    const unsubInvites = subscribeToMyInvites(authUser, () => {
      void loadAuthorizedCatalog(authUser, { silent: true });
      setHubNotice(
        lang === 'fr'
          ? 'Nouvelle invitation de voyage reçue !'
          : 'New trip invitation received!'
      );
    });

    return () => {
      unsubInvites();
    };
  }, [authRequired, authLoading, authUser?.id, loadAuthorizedCatalog, lang]);

  const clearHubNotice = useCallback(() => {
    setHubNotice(null);
  }, []);

  const openTrip = useCallback(
    (rawTripId: string) => {
      const normalized = normalizeFamilyCode(rawTripId);
      if (!normalized) return;

      if (pushTimeoutRef.current) {
        window.clearTimeout(pushTimeoutRef.current);
        pushTimeoutRef.current = null;
      }

      if (!authRequired) {
        const loaded = loadTripStateForCode(normalized);
        const nextState =
          loaded ??
          (normalized === DEFAULT_LONDON_TRIP_ID
            ? createDefaultState()
            : createSkeletonTripState(normalized, STATE_VERSION));

        applyingRemoteRef.current = true;
        setTripBundle({ code: normalized, state: nextState });
        setActiveTripId(normalized);
        saveFamilyCode(normalized);
        setPreviewReadOnly(false);

        const defaultDayId =
          getDefaultDayIdForTrip(nextState.days, nextState.meta.timezone) ||
          TRIP_DAYS[0].id;
        setSelectedDayIdState(defaultDayId);
        saveSelectedDay(defaultDayId);

        setSyncStatus({
          mode: 'local',
          familyCode: normalized,
        });
        return;
      }

      const currentUser = authUserRef.current;
      if (!currentUser) return;

      // Strict membership check: only open trips verified in link_my_trip_memberships()
      const membership = remoteMyTripsRef.current.find(
        (m) => m.familyCode === normalized
      );
      if (!membership) return;

      const cached = loadUserTripState(currentUser.id, normalized);
      // Fallback createDefaultState() for LDN-NOEL-2026 is ONLY allowed because membership is verified above
      const nextState =
        cached ??
        (normalized === DEFAULT_LONDON_TRIP_ID
          ? createDefaultState()
          : createSkeletonTripState(normalized, STATE_VERSION));

      applyingRemoteRef.current = true;
      setTripBundle({ code: normalized, state: nextState });
      setActiveTripId(normalized);
      setTripRole(membership.role);
      setTripMembers([]);
      setPreviewReadOnly(false);
      setActiveTab('planning');
      setHubNotice(null);

      const defaultDayId = getDefaultDayIdForTrip(
        nextState.days,
        nextState.meta.timezone
      );
      setSelectedDayIdState(defaultDayId);

      setSyncStatus({
        mode: 'supabase_ready',
        familyCode: normalized,
      });
    },
    [authRequired]
  );

  const switchTrip = useCallback(
    (rawTripId: string) => {
      openTrip(rawTripId);
    },
    [openTrip]
  );

  const closeActiveTrip = useCallback(() => {
    const hadPendingPush = pushTimeoutRef.current !== null;
    if (pushTimeoutRef.current) {
      window.clearTimeout(pushTimeoutRef.current);
      pushTimeoutRef.current = null;
    }

    if (
      authRequired &&
      hadPendingPush &&
      authUserRef.current &&
      canEditRef.current &&
      bundleRef.current.code &&
      bundleRef.current.state.updatedAt !== DEFAULT_UPDATED_AT
    ) {
      void pushRemoteState(bundleRef.current.code, bundleRef.current.state).catch(() => {
        // Ignore flush errors on navigation back to hub
      });
    }

    setPreviewReadOnly(false);
    setTripsModalOpen(false);
    setActiveTripId(null);

    if (authRequired) {
      setTripBundle({ code: '', state: createEmptyPlaceholderState() });
      setTripMembers([]);
      setTripRole('none');
      setSyncStatus({ mode: 'supabase_ready', familyCode: '' });
      if (authUserRef.current) {
        void loadAuthorizedCatalog(authUserRef.current, { silent: true });
      }
    }
  }, [authRequired, loadAuthorizedCatalog]);

  const joinTripByCode = useCallback(
    async (
      rawCode: string
    ): Promise<{
      ok: boolean;
      error?: string;
      isPrivateDenied?: boolean;
      normalizedCode?: string;
    }> => {
      const normalized = normalizeFamilyCode(rawCode);
      if (!normalized) {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Veuillez saisir un code de voyage valide.'
              : 'Please enter a valid trip code.',
        };
      }

      if (!authRequired) {
        openTrip(normalized);
        return { ok: true };
      }

      const currentUser = authUserRef.current;
      if (!currentUser) {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Veuillez vous connecter pour rejoindre un voyage.'
              : 'Please sign in to join a trip.',
        };
      }

      try {
        const access = await resolveTripAccess(normalized, currentUser);
        setMembersSqlReady(access.sqlReady);

        // Strictly refuse unauthorized access — never load London or any trip state
        if (access.role === 'none') {
          return {
            ok: false,
            isPrivateDenied: true,
            normalizedCode: normalized,
            error:
              lang === 'fr'
                ? `Ce voyage (« ${normalized} ») est privé. Envoyez une demande d’accès à son Admin avec votre adresse (${currentUser.email}).`
                : `This trip ("${normalized}") is private. Send an access request to its Admin with your email (${currentUser.email}).`,
          };
        }

        let grantedRole: MemberRole;
        let nextState: TripState;

        if (access.role === 'unclaimed') {
          const remote = await pullRemoteState(normalized);
          if (!remote) {
            return {
              ok: false,
              error:
                lang === 'fr'
                  ? `Aucun voyage trouvé pour le code « ${normalized} ».`
                  : `No trip found for code "${normalized}".`,
            };
          }
          const claimed = await claimTripAsAdmin(normalized);
          if (claimed !== 'admin' && claimed !== 'editor' && claimed !== 'viewer') {
            return {
              ok: false,
              error:
                lang === 'fr'
                  ? `Accès refusé pour « ${normalized} ».`
                  : `Access denied for "${normalized}".`,
            };
          }
          grantedRole = claimed;
          nextState = remote;
        } else {
          grantedRole = access.role;
          const remote = await pullRemoteState(normalized);
          const cached = loadUserTripState(currentUser.id, normalized);
          // Fallback createDefaultState() for LDN-NOEL-2026 ONLY allowed because membership is verified
          nextState =
            remote ??
            cached ??
            (normalized === DEFAULT_LONDON_TRIP_ID
              ? createDefaultState()
              : createSkeletonTripState(normalized, STATE_VERSION));
        }

        if (nextState.updatedAt !== DEFAULT_UPDATED_AT || nextState.meta.isLondonDefault) {
          saveUserTripState(currentUser.id, normalized, nextState);
        }

        const mergedMemberships = [
          ...access.myTrips.filter((m) => m.familyCode !== normalized),
          { familyCode: normalized, role: grantedRole },
        ];
        setRemoteMyTrips(mergedMemberships);

        const summary = buildTripSummary(normalized, nextState, grantedRole);
        setCatalogTrips((prev) => {
          const exists = prev.some((item) => item.id === normalized);
          const next = exists
            ? prev.map((item) => (item.id === normalized ? summary : item))
            : [...prev, summary];
          saveUserTripsIndex(currentUser.id, next);
          return next;
        });

        if (pushTimeoutRef.current) {
          window.clearTimeout(pushTimeoutRef.current);
          pushTimeoutRef.current = null;
        }

        applyingRemoteRef.current = true;
        setTripBundle({ code: normalized, state: nextState });
        setActiveTripId(normalized);
        setTripRole(grantedRole);
        setTripMembers(access.members);
        setPreviewReadOnly(false);
        setActiveTab('planning');
        setHubNotice(null);
        setSelectedDayIdState(
          getDefaultDayIdForTrip(nextState.days, nextState.meta.timezone)
        );
        setSyncStatus({
          mode: 'synced',
          familyCode: normalized,
          lastSyncedAt: new Date().toISOString(),
        });

        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : lang === 'fr'
                ? 'Impossible de vérifier ce code de voyage.'
                : 'Unable to verify this trip code.',
        };
      }
    },
    [authRequired, lang, openTrip]
  );

  const refreshAccess = useCallback(async () => {
    if (!authRequired) {
      setTripRole('unclaimed');
      setTripMembers([]);
      setRemoteMyTrips([]);
      setMembersSqlReady(true);
      return;
    }

    if (!authUser || !activeTripId) {
      return;
    }

    const code = activeTripId;
    try {
      const res = await resolveTripAccess(code, authUser);
      setMembersSqlReady(res.sqlReady);
      setRemoteMyTrips(res.myTrips);

      if (res.sqlReady && res.role === 'none') {
        // Membership revoked or unauthorized: immediately close trip and return to hub
        setActiveTripId(null);
        setTripBundle({ code: '', state: createEmptyPlaceholderState() });
        setTripRole('none');
        setTripMembers([]);
        setPreviewReadOnly(false);
        setCatalogTrips((prev) => {
          const next = prev.filter((item) => item.id !== code);
          saveUserTripsIndex(authUser.id, next);
          return next;
        });
        setHubNotice(
          lang === 'fr'
            ? `Vous n’avez plus accès au voyage « ${code} ».`
            : `You no longer have access to trip "${code}".`
        );
        return;
      }

      setTripRole(res.role);
      setTripMembers(res.members);
    } catch {
      // Keep current role state gracefully if offline
    }
  }, [authRequired, authUser, activeTripId, lang]);

  useEffect(() => {
    if (authLoading) return;
    if (authRequired && (!authUser || !activeTripId)) return;
    void refreshAccess();
  }, [authLoading, authRequired, authUser, activeTripId, refreshAccess]);

  const setLangPref = useCallback((nextPref: LanguagePreference) => {
    setLangPrefState(nextPref);
    saveLanguagePreference(nextPref);
    if (nextPref === 'auto') {
      setDetectedDeviceLang(detectDeviceLanguage());
    }
  }, []);

  const setLang = useCallback(
    (nextLang: Language) => {
      setLangPref(nextLang);
    },
    [setLangPref]
  );

  const setSelectedDayId = useCallback(
    (dayId: string) => {
      setSelectedDayIdState(dayId);
      if (!authRequired) {
        saveSelectedDay(dayId);
      }
    },
    [authRequired]
  );

  const navigateToDay = useCallback(
    (dayId: string, tab?: TabId) => {
      setSelectedDayId(dayId);
      if (tab) setActiveTab(tab);
      document
        .getElementById('app-scroll-container')
        ?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setSelectedDayId]
  );

  // Browser / Android PWA Back button history stack
  const navReadyRef = useRef(false);
  const isPoppingNavRef = useRef(false);
  const lastNavKeyRef = useRef<string>('');
  const activeTripIdRef = useRef<string | null>(activeTripId);
  activeTripIdRef.current = activeTripId;
  const openTripRef = useRef(openTrip);
  openTripRef.current = openTrip;
  const closeActiveTripRef = useRef(closeActiveTrip);
  closeActiveTripRef.current = closeActiveTrip;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (authRequired && authLoading) return;

    const navKey = `${activeTripId ?? '__hub__'}|${activeTab}|${planningViewMode}`;
    const navState = {
      __cvNav: true,
      tripId: activeTripId,
      tab: activeTab,
      planningView: planningViewMode,
      dayId: selectedDayId,
    };

    if (!navReadyRef.current) {
      navReadyRef.current = true;
      lastNavKeyRef.current = navKey;
      window.history.replaceState(navState, '', window.location.href);
      return;
    }

    if (isPoppingNavRef.current) {
      isPoppingNavRef.current = false;
      lastNavKeyRef.current = navKey;
      return;
    }

    if (navKey !== lastNavKeyRef.current) {
      lastNavKeyRef.current = navKey;
      window.history.pushState(navState, '', window.location.href);
    }
  }, [authRequired, authLoading, activeTripId, activeTab, planningViewMode, selectedDayId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      if (consumeModalBackPop()) {
        return;
      }

      const st = event.state as
        | {
            __cvNav?: boolean;
            tripId?: string | null;
            tab?: TabId;
            planningView?: 'overview' | 'day';
            dayId?: string;
          }
        | null;

      if (!st || !st.__cvNav) {
        return;
      }

      const nextTripId = st.tripId ?? null;
      const nextTab: TabId = st.tab ?? 'planning';
      const nextPlanningView: 'overview' | 'day' =
        st.planningView === 'day' ? 'day' : 'overview';

      isPoppingNavRef.current = true;
      lastNavKeyRef.current = `${nextTripId ?? '__hub__'}|${nextTab}|${nextPlanningView}`;

      if (nextTripId !== activeTripIdRef.current) {
        if (nextTripId) {
          openTripRef.current(nextTripId);
        } else {
          closeActiveTripRef.current();
        }
      }

      setPlanningViewMode(nextPlanningView);
      setActiveTab(nextTab);
      if (st.dayId) {
        setSelectedDayId(st.dayId);
      }

      window.setTimeout(() => {
        isPoppingNavRef.current = false;
      }, 0);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [setSelectedDayId]);

  // Persist to scoped localStorage + debounced optional Supabase push (only when active & canEdit)
  useEffect(() => {
    if (authRequired) {
      if (!authUser || !activeTripId || tripBundle.code !== activeTripId) {
        return;
      }
    }
    if (!familyCode) return;

    // Avoid saving an empty remote skeleton before it's actually populated
    const isEmptySkeleton =
      !state.meta.isLondonDefault && state.updatedAt === DEFAULT_UPDATED_AT;
    if (!isEmptySkeleton) {
      if (authRequired && authUser) {
        saveUserTripState(authUser.id, familyCode, state);
      } else if (!authRequired) {
        saveTripStateForCode(familyCode, state);
      }
    }

    if (
      !authRequired ||
      !authUser ||
      !activeTripId ||
      !canEditRef.current ||
      applyingRemoteRef.current ||
      state.updatedAt === DEFAULT_UPDATED_AT
    ) {
      applyingRemoteRef.current = false;
      return;
    }

    if (pushTimeoutRef.current) {
      window.clearTimeout(pushTimeoutRef.current);
    }

    const codeToPush = familyCode;
    pushTimeoutRef.current = window.setTimeout(() => {
      pushTimeoutRef.current = null;
      if (!canEditRef.current || bundleRef.current.code !== codeToPush) return;
      setSyncStatus((prev) => ({ ...prev, mode: 'syncing', errorMessage: undefined }));
      pushRemoteState(codeToPush, bundleRef.current.state)
        .then(() => {
          if (bundleRef.current.code !== codeToPush) return;
          setSyncStatus({
            mode: 'synced',
            familyCode: codeToPush,
            lastSyncedAt: new Date().toISOString(),
          });
        })
        .catch((err: unknown) => {
          if (bundleRef.current.code !== codeToPush) return;
          setSyncStatus({
            mode: 'error',
            familyCode: codeToPush,
            errorMessage: err instanceof Error ? err.message : 'Erreur de synchronisation',
          });
        });
    }, 800);

    return () => {
      if (pushTimeoutRef.current) {
        window.clearTimeout(pushTimeoutRef.current);
        pushTimeoutRef.current = null;
      }
    };
  }, [authRequired, authUser, activeTripId, tripBundle.code, state, familyCode]);

  // Subscribe to Supabase Realtime for active trip ONLY when authenticated & activeTripId is set
  useEffect(() => {
    if (!authRequired) {
      setSyncStatus({ mode: 'local', familyCode });
      return;
    }

    if (!authUser || !activeTripId || !familyCode || tripRole === 'none') {
      return;
    }

    let cancelled = false;
    const subscribedCode = activeTripId;
    const subscribedUserId = authUser.id;
    setSyncStatus((prev) => ({
      ...prev,
      mode: 'syncing',
      familyCode: subscribedCode,
      errorMessage: undefined,
    }));

    const syncFromRemote = () => {
      pullRemoteState(subscribedCode)
        .then(async (remote) => {
          if (cancelled || bundleRef.current.code !== subscribedCode) return;
          if (remote && remote.updatedAt > bundleRef.current.state.updatedAt) {
            applyingRemoteRef.current = true;
            saveUserTripState(subscribedUserId, subscribedCode, remote);
            setTripBundle({ code: subscribedCode, state: remote });
          } else if (
            !remote &&
            canEditRef.current &&
            bundleRef.current.state.updatedAt !== DEFAULT_UPDATED_AT
          ) {
            await pushRemoteState(subscribedCode, bundleRef.current.state);
          }
          if (cancelled || bundleRef.current.code !== subscribedCode) return;
          setSyncStatus({
            mode: 'synced',
            familyCode: subscribedCode,
            lastSyncedAt: new Date().toISOString(),
          });
        })
        .catch((err: unknown) => {
          if (cancelled || bundleRef.current.code !== subscribedCode) return;
          setSyncStatus({
            mode: 'error',
            familyCode: subscribedCode,
            errorMessage:
              err instanceof Error ? err.message : 'Connexion Supabase indisponible',
          });
        });
    };

    syncFromRemote();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncFromRemote();
      }
    };
    const handleOnline = () => syncFromRemote();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    const unsubscribe = subscribeToFamilySync(subscribedCode, (remote) => {
      if (cancelled || bundleRef.current.code !== subscribedCode) return;
      if (remote.updatedAt > bundleRef.current.state.updatedAt) {
        applyingRemoteRef.current = true;
        saveUserTripState(subscribedUserId, subscribedCode, remote);
        setTripBundle({ code: subscribedCode, state: remote });
        setSyncStatus({
          mode: 'synced',
          familyCode: subscribedCode,
          lastSyncedAt: new Date().toISOString(),
        });
      }
    });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      unsubscribe();
    };
  }, [authRequired, authUser?.id, activeTripId, familyCode, tripRole]);

  const mutate = useCallback((updater: (prev: TripState) => TripState) => {
    if (!canEditRef.current) return;
    setTripBundle((prev) => {
      if (!prev.code) return prev;
      const nextState = updater(prev.state);
      return {
        code: prev.code,
        state: {
          ...nextState,
          version: STATE_VERSION,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }, []);

  const notifyDebounceTimersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    return () => {
      for (const timerId of Object.values(notifyDebounceTimersRef.current)) {
        window.clearTimeout(timerId);
      }
      notifyDebounceTimersRef.current = {};
    };
  }, []);

  const notifyTripChange = useCallback(
    (opts: {
      changeSummaryFr: string;
      changeSummaryEn?: string;
      sectionLabel?: string;
      tab?: TabId;
      dayId?: string;
      isBudgetChange?: boolean;
      tagKey?: string;
      debounceMs?: number;
    }) => {
      if (!authRequired || !authUserRef.current || !bundleRef.current.code || !canEditRef.current) {
        return;
      }
      const code = bundleRef.current.code;
      const currentState = bundleRef.current.state;
      const tripTitle = currentState.meta.title || code;
      const changeSummary =
        lang === 'en' && opts.changeSummaryEn ? opts.changeSummaryEn : opts.changeSummaryFr;
      const excludeViewers = Boolean(opts.isBudgetChange && currentState.hideBudgetForViewers);

      const dispatch = () => {
        void sendTripUpdatedNotificationRemote({
          familyCode: code,
          tripTitle,
          changeSummary,
          sectionLabel: opts.sectionLabel,
          tab: opts.tab,
          dayId: opts.dayId,
          excludeViewers,
          tagKey: opts.tagKey,
          language: lang,
        });
      };

      if (opts.debounceMs && opts.debounceMs > 0) {
        const key = opts.tagKey || opts.tab || 'default';
        const existingTimer = notifyDebounceTimersRef.current[key];
        if (existingTimer) window.clearTimeout(existingTimer);
        notifyDebounceTimersRef.current[key] = window.setTimeout(() => {
          delete notifyDebounceTimersRef.current[key];
          dispatch();
        }, opts.debounceMs);
      } else {
        dispatch();
      }
    },
    [authRequired, lang]
  );

  const createNewTrip = useCallback(
    async (
      input: CreateBlankTripInput
    ): Promise<{ ok: boolean; tripId?: string; error?: string }> => {
      try {
        if (authRequired && !authUser) {
          return {
            ok: false,
            error:
              lang === 'fr'
                ? 'Veuillez vous connecter pour créer un voyage.'
                : 'Please sign in to create a trip.',
          };
        }

        const newTripId = generateTripCode(input.destination, input.startDate);
        const newState = createBlankTripState(input, STATE_VERSION);

        if (pushTimeoutRef.current) {
          window.clearTimeout(pushTimeoutRef.current);
          pushTimeoutRef.current = null;
        }

        if (authRequired && authUser) {
          let grantedRole: MemberRole = 'admin';
          try {
            const role = await claimTripAsAdmin(newTripId);
            if (role === 'admin' || role === 'editor' || role === 'viewer') {
              grantedRole = role;
            }
            await pushRemoteState(newTripId, newState);
          } catch {
            // Keep newly created trip working offline locally in user-scoped cache
          }

          saveUserTripState(authUser.id, newTripId, newState);
          const summary = buildTripSummary(newTripId, newState, grantedRole);

          setRemoteMyTrips((prev) => [
            ...prev.filter((m) => m.familyCode !== newTripId),
            { familyCode: newTripId, role: grantedRole },
          ]);
          setCatalogTrips((prev) => {
            const next = [...prev.filter((item) => item.id !== newTripId), summary];
            saveUserTripsIndex(authUser.id, next);
            return next;
          });

          applyingRemoteRef.current = true;
          setTripBundle({ code: newTripId, state: newState });
          setActiveTripId(newTripId);
          setTripRole(grantedRole);
          setPreviewReadOnly(false);
          setActiveTab('planning');
          setHubNotice(null);

          const defaultDayId =
            getDefaultDayIdForTrip(newState.days, newState.meta.timezone) ||
            input.startDate;
          setSelectedDayIdState(defaultDayId);
          setSyncStatus({
            mode: 'synced',
            familyCode: newTripId,
            lastSyncedAt: new Date().toISOString(),
          });

          return { ok: true, tripId: newTripId };
        }

        // Local mode (!authRequired)
        saveTripStateForCode(newTripId, newState);
        const summary = buildTripSummary(newTripId, newState, undefined);
        setLocalTrips(upsertTripSummary(summary));

        applyingRemoteRef.current = true;
        setTripBundle({ code: newTripId, state: newState });
        setActiveTripId(newTripId);
        saveFamilyCode(newTripId);
        setPreviewReadOnly(false);

        const defaultDayId =
          getDefaultDayIdForTrip(newState.days, newState.meta.timezone) ||
          input.startDate;
        setSelectedDayIdState(defaultDayId);
        saveSelectedDay(defaultDayId);

        return { ok: true, tripId: newTripId };
      } catch (err: unknown) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Impossible de créer le voyage.',
        };
      }
    },
    [authRequired, authUser, lang]
  );

  const updateTripMeta = useCallback(
    (patch: Partial<TripMeta>) => {
      const nextTitle = patch.title ?? bundleRef.current.state.meta.title;
      mutate((prev) => {
        const nextDestination = patch.destination ?? prev.meta.destination;
        const monogramPatch =
          patch.destination &&
          patch.destination !== prev.meta.destination &&
          !patch.monogramTop &&
          !prev.meta.isLondonDefault
            ? (() => {
                const m = buildMonogram(nextDestination, prev.meta.startDate);
                return { monogramTop: m.top, monogramBottom: m.bottom };
              })()
            : {};

        return {
          ...prev,
          meta: {
            ...prev.meta,
            ...monogramPatch,
            ...patch,
          },
        };
      });
      notifyTripChange({
        changeSummaryFr: `a modifié les informations du voyage (« ${nextTitle} »)`,
        changeSummaryEn: `updated trip details ("${nextTitle}")`,
        sectionLabel: 'Infos',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const updateTripDates = useCallback(
    async (
      nextStartDate: string,
      nextEndDate: string,
      options?: { regeneratePlanning?: boolean; updateFlightDates?: boolean }
    ): Promise<{ ok: boolean; error?: string }> => {
      const start = nextStartDate.trim();
      const end = nextEndDate.trim();
      if (!start || !end || start > end) {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'La date de fin doit être postérieure ou égale à la date de début.'
              : 'End date must be on or after start date.',
        };
      }

      const current = bundleRef.current.state;
      const existingDaysById = new Map(current.days.map((d) => [d.id, d]));
      const fallbackNeighborhood =
        current.days[0]?.neighborhood || current.meta.destination;
      const rawNewDays = buildTripDays(start, end, fallbackNeighborhood);
      if (rawNewDays.length === 0) {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Plage de dates invalide.'
              : 'Invalid date range.',
        };
      }

      const regeneratePlanning = Boolean(options?.regeneratePlanning);
      const nextDays = rawNewDays.map((d) => {
        if (!regeneratePlanning) {
          const prevDay = existingDaysById.get(d.id);
          if (prevDay) {
            return {
              ...d,
              title: prevDay.title,
              neighborhood: prevDay.neighborhood,
              isCritical: prevDay.isCritical,
              criticalBanner: prevDay.criticalBanner,
            };
          }
        }
        return d;
      });
      const newDayIds = nextDays.map((d) => d.id);
      const newDayIdSet = new Set(newDayIds);

      let generatedSteps: TripStep[] | null = null;
      if (regeneratePlanning) {
        const travelers = current.people
          .filter((p) => p.trim().length > 0 && p.trim().toLowerCase() !== 'famille')
          .map((name) => ({
            name,
            age: current.travelerAges?.[name],
          }));

        const aiRes = await generateTripSetupRemote({
          language: lang,
          destination: current.meta.destination,
          neighborhood: fallbackNeighborhood,
          startDate: start,
          endDate: end,
          dayIds: newDayIds,
          travelers,
          tripCurrency: current.currencies.tripCurrency,
          budgetGoal: current.budgetGoalGbp,
          prefillChecklist: false,
          prefillItinerary: true,
          prefillGroceries: false,
        });

        if (aiRes.error || aiRes.steps.length === 0) {
          return {
            ok: false,
            error:
              aiRes.error ||
              (lang === 'fr'
                ? 'Impossible de générer le nouveau planning IA.'
                : 'Could not generate a new AI itinerary.'),
          };
        }

        const perDayOrder: Record<string, number> = {};
        generatedSteps = aiRes.steps
          .filter((s) => newDayIdSet.has(s.dayId) && s.title?.trim())
          .map((s) => {
            const ord = perDayOrder[s.dayId] ?? 0;
            perDayOrder[s.dayId] = ord + 1;
            const costVal =
              typeof s.costGbp === 'number' &&
              Number.isFinite(s.costGbp) &&
              s.costGbp > 0
                ? Math.round(s.costGbp * 100) / 100
                : undefined;
            return {
              id: generateId('step'),
              dayId: s.dayId,
              order: ord,
              kind:
                s.kind === 'repas' || s.kind === 'transport'
                  ? s.kind
                  : 'activite',
              timeStart: (s.timeStart || '10h00').trim(),
              timeEnd: s.timeEnd?.trim() || undefined,
              title: s.title.trim(),
              location: (s.location || current.meta.destination).trim(),
              description: (s.description || '').trim(),
              ayaRating: 'Adapté',
              ayaNote: '',
              adamRating: 'Adapté',
              adamNote: '',
              bookingStatus:
                s.bookingStatus === 'a_reserver' ||
                s.bookingStatus === 'reserve' ||
                s.bookingStatus === 'sur_place' ||
                s.bookingStatus === 'entree_libre'
                  ? s.bookingStatus
                  : 'entree_libre',
              done: false,
              costGbp: costVal,
            };
          });
      }

      const actualStart = nextDays[0].id;
      const actualEnd = nextDays[nextDays.length - 1].id;
      const nextSubtitle = formatTripSubtitle(
        actualStart,
        actualEnd,
        fallbackNeighborhood
      );
      const nextMonogram = !current.meta.isLondonDefault
        ? buildMonogram(current.meta.destination, actualStart)
        : null;

      mutate((prev) => {
        let nextSteps: TripStep[];
        let nextExpenses: Expense[];

        if (regeneratePlanning && generatedSteps) {
          nextSteps = generatedSteps;
          // Preserve manual expenses (relocating orphan removed-day expenses to 'global')
          const manualExpenses = prev.expenses
            .filter((e) => !e.linkedStepId)
            .map((e) =>
              e.dayId !== 'global' && !newDayIdSet.has(e.dayId)
                ? { ...e, dayId: 'global' }
                : e
            );
          const linkedNewExpenses: Expense[] = generatedSteps
            .filter((s) => typeof s.costGbp === 'number' && s.costGbp > 0)
            .map((s) => ({
              id: generateId('exp'),
              dayId: s.dayId,
              title: s.title,
              category:
                s.kind === 'transport'
                  ? 'transports'
                  : s.kind === 'repas'
                    ? 'repas'
                    : 'activites',
              amountGbp: s.costGbp!,
              paid: false,
              forAll: true,
              linkedStepId: s.id,
            }));
          nextExpenses = [...manualExpenses, ...linkedNewExpenses];
        } else {
          // Keep existing steps on overlapping days, drop steps on removed days, leave new days empty
          nextSteps = prev.steps.filter((s) => newDayIdSet.has(s.dayId));
          const keptStepIds = new Set(nextSteps.map((s) => s.id));
          nextExpenses = prev.expenses
            .filter((e) => !e.linkedStepId || keptStepIds.has(e.linkedStepId))
            .map((e) =>
              !e.linkedStepId &&
              e.dayId !== 'global' &&
              !newDayIdSet.has(e.dayId)
                ? { ...e, dayId: 'global' }
                : e
            );
        }

        const nextFlights =
          options?.updateFlightDates && prev.flights && prev.flights.length > 0
            ? prev.flights.map((f) => {
                if (f.direction === 'outbound') {
                  return { ...f, date: actualStart };
                }
                if (f.direction === 'inbound') {
                  return { ...f, date: actualEnd };
                }
                if (f.date === prev.meta.startDate) {
                  return { ...f, date: actualStart };
                }
                if (f.date === prev.meta.endDate) {
                  return { ...f, date: actualEnd };
                }
                return f;
              })
            : prev.flights;

        return {
          ...prev,
          meta: {
            ...prev.meta,
            startDate: actualStart,
            endDate: actualEnd,
            subtitle: nextSubtitle,
            ...(nextMonogram
              ? {
                  monogramTop: nextMonogram.top,
                  monogramBottom: nextMonogram.bottom,
                }
              : {}),
          },
          days: nextDays,
          steps: nextSteps,
          expenses: nextExpenses,
          flights: nextFlights,
        };
      });

      if (!newDayIdSet.has(selectedDayId) || regeneratePlanning) {
        setSelectedDayId(nextDays[0].id);
      }

      notifyTripChange({
        changeSummaryFr: regeneratePlanning
          ? `a modifié les dates du voyage (${actualStart} → ${actualEnd}) et généré un nouveau planning`
          : `a modifié les dates du voyage (${actualStart} → ${actualEnd})`,
        changeSummaryEn: regeneratePlanning
          ? `updated trip dates (${actualStart} → ${actualEnd}) and generated a new itinerary`
          : `updated trip dates (${actualStart} → ${actualEnd})`,
        sectionLabel: 'Infos',
        tab: 'planning',
      });

      return { ok: true };
    },
    [lang, mutate, notifyTripChange, selectedDayId, setSelectedDayId]
  );

  const setHideBudgetForViewers = useCallback(
    (hide: boolean) => {
      mutate((prev) => {
        const viewerEmails = new Set(
          tripMembers
            .filter((m) => m.role === 'viewer')
            .map((m) => m.email.trim().toLowerCase())
        );
        const existing = new Set(
          (prev.hiddenBudgetEmails ?? []).map((e) => e.trim().toLowerCase())
        );
        if (hide) {
          for (const ve of viewerEmails) existing.add(ve);
        } else {
          for (const ve of viewerEmails) existing.delete(ve);
        }
        const nextList = Array.from(existing);
        return {
          ...prev,
          hideBudgetForViewers: hide,
          hiddenBudgetEmails: nextList.length > 0 ? nextList : undefined,
        };
      });
    },
    [mutate, tripMembers]
  );

  const setMemberBudgetHidden = useCallback(
    (email: string, hidden: boolean) => {
      const normalized = email.trim().toLowerCase();
      if (!normalized) return;
      mutate((prev) => {
        const nextSet = new Set(
          (prev.hiddenBudgetEmails ?? []).map((e) => e.trim().toLowerCase())
        );
        let nextHideForViewers = Boolean(prev.hideBudgetForViewers);

        if (hidden) {
          nextSet.add(normalized);
        } else {
          const targetMember = tripMembers.find(
            (m) => m.email.trim().toLowerCase() === normalized
          );
          if (nextHideForViewers && targetMember?.role === 'viewer') {
            // Materialize all other viewers into hiddenBudgetEmails before disabling the global viewer flag
            for (const m of tripMembers) {
              if (m.role === 'viewer') {
                const em = m.email.trim().toLowerCase();
                if (em !== normalized) nextSet.add(em);
              }
            }
            nextHideForViewers = false;
          }
          nextSet.delete(normalized);
        }

        const nextList = Array.from(nextSet);
        return {
          ...prev,
          hideBudgetForViewers: nextHideForViewers,
          hiddenBudgetEmails: nextList.length > 0 ? nextList : undefined,
        };
      });
    },
    [mutate, tripMembers]
  );

  const setTripArchived = useCallback(
    (archived: boolean) => {
      if (!canToggleArchiveRef.current) return;
      const code = bundleRef.current.code;
      if (!code) return;
      const nextState: TripState = {
        ...bundleRef.current.state,
        archived: archived ? true : undefined,
        version: STATE_VERSION,
        updatedAt: new Date().toISOString(),
      };
      setTripBundle({ code, state: nextState });
      if (authRequired && authUserRef.current) {
        saveUserTripState(authUserRef.current.id, code, nextState);
      } else {
        saveTripStateForCode(code, nextState);
      }
      if (isSupabaseConfigured()) {
        void pushRemoteState(code, nextState).catch(() => {
          // ignore network error; state is persisted locally
        });
      }
    },
    [authRequired]
  );

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await signInWithPassword(email, password);
    if (res.error) return { ok: false, error: res.error };
    setAuthUser(res.user);
    return { ok: true };
  }, []);

  const signUp = useCallback(
    async (email: string, password: string) => {
      const res = await signUpWithPassword(email, password, lang);
      if (res.error) return { ok: false, error: res.error };
      if (res.user && !res.needsConfirmation) {
        setAuthUser(res.user);
      }
      return { ok: true, needsConfirmation: res.needsConfirmation };
    },
    [lang]
  );

  const sendMagicLink = useCallback(
    async (email: string) => {
      return signInWithMagicLink(email, lang);
    },
    [lang]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    return sendPasswordResetEmail(email);
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const res = await updateUserPassword(newPassword);
    if (res.ok) {
      setPasswordRecoveryMode(false);
    }
    return res;
  }, []);

  const dismissPasswordRecovery = useCallback(() => {
    setPasswordRecoveryMode(false);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    return signInWithGoogleOAuth();
  }, []);

  const signOut = useCallback(async () => {
    const prevUserId = authUserRef.current?.id;
    resetToLoggedOutState(prevUserId);
    setAuthUser(null);
    await signOutAuth();
  }, [resetToLoggedOutState]);

  const claimCurrentTrip = useCallback(async () => {
    try {
      const code = bundleRef.current.code;
      const role = await claimTripAsAdmin(code);
      await refreshAccess();
      if (
        (role === 'admin' || role === 'editor') &&
        bundleRef.current.state.updatedAt !== DEFAULT_UPDATED_AT
      ) {
        await pushRemoteState(code, bundleRef.current.state);
      }
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Erreur lors de la protection',
      };
    }
  }, [refreshAccess]);

  const inviteMember = useCallback(
    async (email: string, role: MemberRole) => {
      try {
        const code = bundleRef.current.code;
        const tripTitle = bundleRef.current.state.meta.title || code;
        await inviteOrUpdateMember(code, email, role);
        void sendInviteNotificationRemote({
          familyCode: code,
          tripTitle,
          invitedEmail: email.trim().toLowerCase(),
          role,
          language: lang,
        });
        await refreshAccess();
        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Erreur lors de l’invitation',
        };
      }
    },
    [lang, refreshAccess]
  );

  const changeMemberRole = useCallback(
    async (memberId: string, role: MemberRole) => {
      try {
        await updateTripMemberRole(memberId, role);
        await refreshAccess();
        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Erreur lors de la mise à jour',
        };
      }
    },
    [refreshAccess]
  );

  const removeMember = useCallback(
    async (memberId: string) => {
      try {
        await deleteTripMember(memberId);
        await refreshAccess();
        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Erreur lors de la suppression',
        };
      }
    },
    [refreshAccess]
  );

  const formatStepWhen = useCallback(
    (
      dayId: string | undefined,
      timeStart: string | undefined,
      timeEnd: string | undefined,
      targetLang: 'fr' | 'en'
    ): string => {
      const day = dayId ? days.find((d) => d.id === dayId) : undefined;
      const parts: string[] = [];
      if (day) {
        const lbl = getDayLabel(day, targetLang);
        parts.push(`${lbl.weekdayShort} ${lbl.dateShort}`);
      }
      const start = (timeStart ?? '').trim();
      const end = (timeEnd ?? '').trim();
      const timeStr = start ? (end ? `${start}–${end}` : start) : '';
      if (timeStr) parts.push(timeStr);
      return parts.length > 0 ? ` (${parts.join(' · ')})` : '';
    },
    [days]
  );

  const toggleStepDone = useCallback(
    (stepId: string) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      mutate((prev) => {
        const target = prev.steps.find((s) => s.id === stepId);
        if (!target) return prev;
        const nextDone = !target.done;
        return {
          ...prev,
          steps: prev.steps.map((s) => (s.id === stepId ? { ...s, done: nextDone } : s)),
          expenses: nextDone
            ? prev.expenses.map((e) =>
                e.linkedStepId === stepId ? { ...e, paid: true } : e
              )
            : prev.expenses,
        };
      });
      if (existing) {
        const nextDone = !existing.done;
        const whenFr = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'fr');
        const whenEn = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'en');
        notifyTripChange({
          changeSummaryFr: nextDone
            ? `a marqué « ${existing.title} » comme fait${whenFr}`
            : `a marqué « ${existing.title} » comme à faire${whenFr}`,
          changeSummaryEn: nextDone
            ? `marked "${existing.title}" as done${whenEn}`
            : `marked "${existing.title}" as not done${whenEn}`,
          sectionLabel: 'Planning',
          tab: 'planning',
          dayId: existing.dayId,
        });
      }
    },
    [formatStepWhen, mutate, notifyTripChange]
  );

  const cycleStepBookingStatus = useCallback(
    (stepId: string) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      let nextStatus: BookingStatus | null = null;
      if (existing) {
        const idx = BOOKING_CYCLE.indexOf(existing.bookingStatus);
        nextStatus = BOOKING_CYCLE[(idx + 1) % BOOKING_CYCLE.length];
      }
      mutate((prev) => ({
        ...prev,
        steps: prev.steps.map((s) => {
          if (s.id !== stepId) return s;
          const idx = BOOKING_CYCLE.indexOf(s.bookingStatus);
          const next = BOOKING_CYCLE[(idx + 1) % BOOKING_CYCLE.length];
          return { ...s, bookingStatus: next };
        }),
      }));
      if (existing && nextStatus) {
        const whenFr = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'fr');
        const whenEn = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'en');
        notifyTripChange({
          changeSummaryFr: `a changé la réservation de « ${existing.title} » : ${getBookingLabel(nextStatus, 'fr')}${whenFr}`,
          changeSummaryEn: `changed booking for "${existing.title}": ${getBookingLabel(nextStatus, 'en')}${whenEn}`,
          sectionLabel: 'Planning',
          tab: 'planning',
          dayId: existing.dayId,
        });
      }
    },
    [formatStepWhen, mutate, notifyTripChange]
  );

  const setStepBookingStatus = useCallback(
    (stepId: string, status: BookingStatus) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      mutate((prev) => ({
        ...prev,
        steps: prev.steps.map((s) => (s.id === stepId ? { ...s, bookingStatus: status } : s)),
      }));
      if (existing && existing.bookingStatus !== status) {
        const whenFr = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'fr');
        const whenEn = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'en');
        notifyTripChange({
          changeSummaryFr: `a changé la réservation de « ${existing.title} » : ${getBookingLabel(status, 'fr')}${whenFr}`,
          changeSummaryEn: `changed booking for "${existing.title}": ${getBookingLabel(status, 'en')}${whenEn}`,
          sectionLabel: 'Planning',
          tab: 'planning',
          dayId: existing.dayId,
        });
      }
    },
    [formatStepWhen, mutate, notifyTripChange]
  );

  const addStep = useCallback(
    (stepInput: Omit<TripStep, 'id' | 'order'>): string => {
      const newStepId = generateId('step');
      mutate((prev) => {
        const cleanStepExpenses = (stepInput.expenses ?? []).filter(
          (item) => typeof item.amount === 'number' && !Number.isNaN(item.amount) && item.amount > 0
        );
        const computedCost =
          cleanStepExpenses.length > 0
            ? Math.round(cleanStepExpenses.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
            : stepInput.costGbp;
        const newStep: TripStep = {
          ...stepInput,
          expenses: cleanStepExpenses.length > 0 ? cleanStepExpenses : undefined,
          costGbp: computedCost,
          id: newStepId,
          order: 0,
        };

        const linkedCategory: ExpenseCategory =
          newStep.kind === 'transport'
            ? 'transports'
            : newStep.kind === 'repas'
              ? 'repas'
              : 'activites';

        const nextExpenses = [...prev.expenses];
        if (cleanStepExpenses.length > 0) {
          for (const item of cleanStepExpenses) {
            const forAll = Boolean(item.forAll);
            const assignedPeople = forAll ? undefined : item.people?.filter(Boolean);
            nextExpenses.push({
              id: generateId('exp'),
              dayId: newStep.dayId,
              title: item.label.trim() ? `${newStep.title} — ${item.label.trim()}` : newStep.title,
              category: item.category ?? linkedCategory,
              amountGbp: item.amount,
              paid:
                Boolean(newStep.done) ||
                (typeof item.paid === 'boolean'
                  ? item.paid
                  : newStep.bookingStatus === 'reserve'),
              paymentMethod: item.paymentMethod,
              person: !forAll && assignedPeople?.length === 1 ? assignedPeople[0] : undefined,
              people: !forAll && assignedPeople && assignedPeople.length > 0 ? assignedPeople : undefined,
              forAll: forAll || undefined,
              note: item.note || newStep.costNote || 'Ajouté depuis le Planning',
              linkedStepId: newStepId,
              linkedStepExpenseId: item.id,
            });
          }
        } else if (typeof newStep.costGbp === 'number' && newStep.costGbp > 0) {
          const stepParts = newStep.participants?.filter(Boolean);
          const hasSpecificParts = Boolean(stepParts && stepParts.length > 0);
          nextExpenses.push({
            id: generateId('exp'),
            dayId: newStep.dayId,
            title: newStep.title,
            category: linkedCategory,
            amountGbp: newStep.costGbp,
            paid: newStep.bookingStatus === 'reserve' || Boolean(newStep.done),
            person: hasSpecificParts && stepParts!.length === 1 ? stepParts![0] : undefined,
            people: hasSpecificParts ? stepParts : undefined,
            forAll: hasSpecificParts ? undefined : true,
            note: newStep.costNote || 'Ajouté depuis le Planning',
            linkedStepId: newStepId,
            isTowerHamletsBenefit: newStep.isTowerHamletsBenefit,
            savedGbp:
              newStep.fullPriceGbp && newStep.fullPriceGbp > newStep.costGbp
                ? newStep.fullPriceGbp - newStep.costGbp
                : undefined,
          });
        }

        return {
          ...prev,
          steps: insertStepChronologically(prev.steps, newStep),
          expenses: nextExpenses,
        };
      });

      if (stepInput.dayId && days.some((d) => d.id === stepInput.dayId)) {
        setSelectedDayId(stepInput.dayId);
      }

      if (authRequired && authUserRef.current && bundleRef.current.code && canEditRef.current) {
        const currentState = bundleRef.current.state;
        const targetDay = days.find((d) => d.id === stepInput.dayId);
        const dayLbl = targetDay ? getDayLabel(targetDay, lang) : null;
        const dayLabel = targetDay && dayLbl
          ? `${lang === 'fr' ? 'J' : 'D'}${targetDay.dayNumber} · ${dayLbl.weekdayShort} ${dayLbl.dateShort}`
          : '';
        const timeRange = stepInput.timeStart
          ? stepInput.timeEnd
            ? `${stepInput.timeStart}–${stepInput.timeEnd}`
            : stepInput.timeStart
          : undefined;
        void sendStepAddedNotificationRemote({
          familyCode: bundleRef.current.code,
          tripTitle: currentState.meta.title || bundleRef.current.code,
          dayId: stepInput.dayId,
          dayLabel,
          stepTitle: stepInput.title,
          timeStart: timeRange,
          language: lang,
        });
      }
      return newStepId;
    },
    [authRequired, days, lang, mutate, setSelectedDayId]
  );

  const updateStep = useCallback(
    (stepId: string, patch: Partial<Omit<TripStep, 'id'>>) => {
      mutate((prev) => {
        const existing = prev.steps.find((s) => s.id === stepId);
        if (!existing) return prev;
        const mergedStep: TripStep = { ...existing, ...patch };
        const cleanStepExpenses = (mergedStep.expenses ?? []).filter(
          (item) => typeof item.amount === 'number' && !Number.isNaN(item.amount) && item.amount > 0
        );
        const computedCost =
          cleanStepExpenses.length > 0
            ? Math.round(cleanStepExpenses.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
            : mergedStep.costGbp;
        const updatedStep: TripStep = {
          ...mergedStep,
          expenses: cleanStepExpenses.length > 0 ? cleanStepExpenses : undefined,
          costGbp: computedCost,
        };
        const linkedCategory: ExpenseCategory =
          updatedStep.kind === 'transport'
            ? 'transports'
            : updatedStep.kind === 'repas'
              ? 'repas'
              : 'activites';

        const scheduleChanged =
          updatedStep.dayId !== existing.dayId ||
          updatedStep.timeStart !== existing.timeStart;
        const nextSteps = scheduleChanged
          ? insertStepChronologically(prev.steps, updatedStep)
          : prev.steps.map((s) => (s.id === stepId ? updatedStep : s));
        let nextExpenses: Expense[];

        if (cleanStepExpenses.length > 0) {
          const prevLinkedByItemId = new Map<string, Expense>();
          for (const exp of prev.expenses) {
            if (exp.linkedStepId === stepId && exp.linkedStepExpenseId) {
              prevLinkedByItemId.set(exp.linkedStepExpenseId, exp);
            }
          }
          const otherExpenses = prev.expenses.filter((exp) => exp.linkedStepId !== stepId);
          const syncedItems: Expense[] = cleanStepExpenses.map((item) => {
            const old = prevLinkedByItemId.get(item.id);
            const forAll = Boolean(item.forAll);
            const assignedPeople = forAll ? undefined : item.people?.filter(Boolean);
            return {
              id: old?.id ?? generateId('exp'),
              dayId: updatedStep.dayId,
              title: item.label.trim()
                ? `${updatedStep.title} — ${item.label.trim()}`
                : updatedStep.title,
              category: item.category ?? linkedCategory,
              amountGbp: item.amount,
              paid:
                Boolean(updatedStep.done) ||
                (typeof item.paid === 'boolean'
                  ? item.paid
                  : old
                    ? old.paid
                    : updatedStep.bookingStatus === 'reserve'),
              paymentMethod: item.paymentMethod ?? old?.paymentMethod,
              person: !forAll && assignedPeople?.length === 1 ? assignedPeople[0] : undefined,
              people:
                !forAll && assignedPeople && assignedPeople.length > 0
                  ? assignedPeople
                  : undefined,
              forAll: forAll || undefined,
              note: item.note ?? updatedStep.costNote ?? old?.note ?? 'Lié au Planning',
              linkedStepId: stepId,
              linkedStepExpenseId: item.id,
            };
          });
          nextExpenses = [...otherExpenses, ...syncedItems];
        } else {
          // Single-cost mode (remove any old itemized sub-expenses first)
          const singleLinked = prev.expenses.find(
            (e) => e.linkedStepId === stepId && !e.linkedStepExpenseId
          );
          const otherExpenses = prev.expenses.filter((e) => e.linkedStepId !== stepId);
          if (typeof updatedStep.costGbp === 'number' && updatedStep.costGbp > 0) {
            const stepParts = updatedStep.participants?.filter(Boolean);
            const hasSpecificParts = Boolean(stepParts && stepParts.length > 0);
            const participantsPatch =
              'participants' in patch
                ? {
                    person:
                      hasSpecificParts && stepParts!.length === 1
                        ? stepParts![0]
                        : undefined,
                    people: hasSpecificParts ? stepParts : undefined,
                    forAll: hasSpecificParts ? undefined : true,
                  }
                : {};
            nextExpenses = [
              ...otherExpenses,
              singleLinked
                ? {
                    ...singleLinked,
                    dayId: updatedStep.dayId,
                    title: updatedStep.title,
                    category: linkedCategory,
                    amountGbp: updatedStep.costGbp,
                    paid: Boolean(updatedStep.done) || singleLinked.paid,
                    ...participantsPatch,
                    note: updatedStep.costNote ?? singleLinked.note,
                  }
                : {
                    id: generateId('exp'),
                    dayId: updatedStep.dayId,
                    title: updatedStep.title,
                    category: linkedCategory,
                    amountGbp: updatedStep.costGbp,
                    paid: updatedStep.bookingStatus === 'reserve' || Boolean(updatedStep.done),
                    person:
                      hasSpecificParts && stepParts!.length === 1
                        ? stepParts![0]
                        : undefined,
                    people: hasSpecificParts ? stepParts : undefined,
                    forAll: hasSpecificParts ? undefined : true,
                    note: updatedStep.costNote || 'Lié au Planning',
                    linkedStepId: stepId,
                  },
            ];
          } else {
            nextExpenses = otherExpenses;
          }
        }

        return {
          ...prev,
          steps: nextSteps,
          expenses: nextExpenses,
        };
      });
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      const nextTitle = patch.title ?? existing?.title ?? 'Étape';
      const nextDayId = patch.dayId ?? existing?.dayId;
      const nextTimeStart = patch.timeStart ?? existing?.timeStart;
      const nextTimeEnd = 'timeEnd' in patch ? patch.timeEnd : existing?.timeEnd;
      const whenFr = formatStepWhen(nextDayId, nextTimeStart, nextTimeEnd, 'fr');
      const whenEn = formatStepWhen(nextDayId, nextTimeStart, nextTimeEnd, 'en');
      notifyTripChange({
        changeSummaryFr: `a modifié l’étape « ${nextTitle} »${whenFr}`,
        changeSummaryEn: `updated step "${nextTitle}"${whenEn}`,
        sectionLabel: 'Planning',
        tab: 'planning',
        dayId: nextDayId,
      });
    },
    [formatStepWhen, mutate, notifyTripChange]
  );

  const addStepExpense = useCallback(
    (
      stepId: string,
      itemInput: Omit<import('../types/trip').StepExpenseItem, 'id'>
    ) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      if (!existing) return;

      const existingItems = existing.expenses ?? [];
      const newItem: import('../types/trip').StepExpenseItem = {
        ...itemInput,
        id: generateId('sexp'),
      };

      let nextStepExpenses: import('../types/trip').StepExpenseItem[];
      if (
        existingItems.length === 0 &&
        typeof existing.costGbp === 'number' &&
        existing.costGbp > 0
      ) {
        const singleLinked = bundleRef.current.state.expenses.find(
          (e) => e.linkedStepId === stepId && !e.linkedStepExpenseId
        );
        nextStepExpenses = [
          {
            id: generateId('sexp'),
            label: existing.title,
            amount: existing.costGbp,
            category: singleLinked?.category,
            paymentMethod: singleLinked?.paymentMethod,
            paid: singleLinked?.paid,
            note: singleLinked?.note,
            people: singleLinked?.people,
            forAll: singleLinked?.forAll,
          },
          newItem,
        ];
      } else {
        nextStepExpenses = [...existingItems, newItem];
      }

      updateStep(stepId, { expenses: nextStepExpenses });
    },
    [updateStep]
  );

  const updateStepExpense = useCallback(
    (
      stepId: string,
      itemId: string,
      itemInput: Omit<import('../types/trip').StepExpenseItem, 'id'>
    ) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      if (!existing) return;
      const existingItems = existing.expenses ?? [];
      const nextStepExpenses = existingItems.map((it) =>
        it.id === itemId ? { ...itemInput, id: itemId } : it
      );
      updateStep(stepId, { expenses: nextStepExpenses });
    },
    [updateStep]
  );

  const deleteStepExpense = useCallback(
    (stepId: string, itemId: string) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      if (!existing) return;
      const existingItems = existing.expenses ?? [];
      const nextStepExpenses = existingItems.filter((it) => it.id !== itemId);
      if (nextStepExpenses.length === 0) {
        updateStep(stepId, { expenses: undefined, costGbp: undefined });
      } else {
        updateStep(stepId, { expenses: nextStepExpenses });
      }
    },
    [updateStep]
  );

  const deleteStep = useCallback(
    (stepId: string) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      mutate((prev) => ({
        ...prev,
        steps: prev.steps.filter((s) => s.id !== stepId),
        expenses: prev.expenses.filter((e) => e.linkedStepId !== stepId),
        todos: (prev.todos ?? []).map((item) =>
          item.plannedStepId === stepId
            ? { ...item, plannedStepId: undefined, plannedDayId: undefined }
            : item
        ),
      }));
      if (existing) {
        const whenFr = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'fr');
        const whenEn = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'en');
        notifyTripChange({
          changeSummaryFr: `a supprimé l’étape « ${existing.title} »${whenFr}`,
          changeSummaryEn: `deleted step "${existing.title}"${whenEn}`,
          sectionLabel: 'Planning',
          tab: 'planning',
          dayId: existing.dayId,
        });
      }
    },
    [formatStepWhen, mutate, notifyTripChange]
  );

  const moveStepOrder = useCallback(
    (stepId: string, direction: 'up' | 'down') => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      mutate((prev) => {
        const target = prev.steps.find((s) => s.id === stepId);
        if (!target) return prev;

        const sameDay = prev.steps
          .filter((s) => s.dayId === target.dayId)
          .sort((a, b) => a.order - b.order);

        const idx = sameDay.findIndex((s) => s.id === stepId);
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (idx < 0 || swapIdx < 0 || swapIdx >= sameDay.length) return prev;

        const reordered = [...sameDay];
        const [moved] = reordered.splice(idx, 1);
        reordered.splice(swapIdx, 0, moved);

        const orderMap = new Map<string, number>();
        reordered.forEach((step, i) => orderMap.set(step.id, i + 1));

        return {
          ...prev,
          steps: prev.steps.map((s) =>
            orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
          ),
        };
      });
      if (existing) {
        const whenFr = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'fr');
        const whenEn = formatStepWhen(existing.dayId, existing.timeStart, existing.timeEnd, 'en');
        notifyTripChange({
          changeSummaryFr: `a réorganisé « ${existing.title} » dans le planning${whenFr}`,
          changeSummaryEn: `reordered "${existing.title}" in the schedule${whenEn}`,
          sectionLabel: 'Planning',
          tab: 'planning',
          dayId: existing.dayId,
          tagKey: `reorder-${existing.dayId}`,
          debounceMs: 2500,
        });
      }
    },
    [formatStepWhen, mutate, notifyTripChange]
  );

  const moveStepToDay = useCallback(
    (stepId: string, targetDayId: string) => {
      const existing = bundleRef.current.state.steps.find((s) => s.id === stepId);
      if (!existing || existing.dayId === targetDayId) return;
      mutate((prev) => {
        const target = prev.steps.find((s) => s.id === stepId);
        if (!target || target.dayId === targetDayId) return prev;

        return {
          ...prev,
          steps: insertStepChronologically(prev.steps, {
            ...target,
            dayId: targetDayId,
          }),
          expenses: prev.expenses.map((e) =>
            e.linkedStepId === stepId ? { ...e, dayId: targetDayId } : e
          ),
          todos: (prev.todos ?? []).map((item) =>
            item.plannedStepId === stepId
              ? { ...item, plannedDayId: targetDayId }
              : item
          ),
        };
      });
      const targetDay = days.find((d) => d.id === targetDayId);
      const targetLblFr = targetDay ? getDayLabel(targetDay, 'fr') : null;
      const targetLblEn = targetDay ? getDayLabel(targetDay, 'en') : null;
      const targetLabelFr =
        targetDay && targetLblFr
          ? `J${targetDay.dayNumber} · ${targetLblFr.weekdayShort} ${targetLblFr.dateShort}`
          : targetDayId;
      const targetLabelEn =
        targetDay && targetLblEn
          ? `D${targetDay.dayNumber} · ${targetLblEn.weekdayShort} ${targetLblEn.dateShort}`
          : targetDayId;
      const timeStr = existing.timeStart
        ? existing.timeEnd
          ? ` (${existing.timeStart}–${existing.timeEnd})`
          : ` (${existing.timeStart})`
        : '';
      notifyTripChange({
        changeSummaryFr: `a déplacé « ${existing.title} » vers ${targetLabelFr}${timeStr}`,
        changeSummaryEn: `moved "${existing.title}" to ${targetLabelEn}${timeStr}`,
        sectionLabel: 'Planning',
        tab: 'planning',
        dayId: targetDayId,
      });
    },
    [days, mutate, notifyTripChange]
  );

  const assignBonusActivity = useCallback(
    (activity: BonusActivity, dayId: string, timeStart?: string) => {
      addStep({
        dayId,
        timeStart: timeStart || activity.suggestedTime,
        title: activity.title,
        location: activity.neighborhood,
        transport: activity.transport,
        description: activity.description,
        ayaRating: activity.ayaRating,
        ayaNote: activity.ayaNote,
        adamRating: activity.adamRating,
        adamNote: activity.adamNote,
        bookingStatus: activity.bookingStatus,
        done: false,
        costGbp: activity.costGbp,
        costNote: activity.costLabel,
        tags: activity.tags,
        bonusActivityId: activity.id,
      });
    },
    [addStep]
  );

  const updateMemory = useCallback(
    (dayId: string, note: string) => {
      mutate((prev) => ({
        ...prev,
        memories: {
          ...prev.memories,
          [dayId]: {
            dayId,
            note,
            updatedAt: new Date().toISOString(),
          },
        },
      }));
      const targetDay = days.find((d) => d.id === dayId);
      const dayLabelFr = targetDay
        ? `J${targetDay.dayNumber} · ${getDayLabel(targetDay, 'fr').dateShort}`
        : dayId;
      const dayLabelEn = targetDay
        ? `D${targetDay.dayNumber} · ${getDayLabel(targetDay, 'en').dateShort}`
        : dayId;
      notifyTripChange({
        changeSummaryFr: `a modifié le carnet du ${dayLabelFr}`,
        changeSummaryEn: `updated the journal for ${dayLabelEn}`,
        sectionLabel: 'Carnet',
        tab: 'carnet',
        dayId,
        tagKey: `memory-${dayId}`,
        debounceMs: 4000,
      });
    },
    [days, mutate, notifyTripChange]
  );

  const generateDayJournal = useCallback(
    async (dayId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!canEditRef.current) {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Mode lecture seule actif.'
              : 'Read-only mode is active.',
        };
      }

      const currentState = bundleRef.current.state;
      const targetDay = days.find((d) => d.id === dayId);
      if (!targetDay) {
        return { ok: false, error: 'Day not found.' };
      }

      const daySteps = currentState.steps
        .filter((s) => s.dayId === dayId)
        .sort((a, b) => a.order - b.order);

      if (daySteps.length === 0) {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Ajoutez au moins une étape dans le Planning avant de rédiger le journal.'
              : 'Add at least one step in the Plan before drafting the journal.',
        };
      }

      const dayLbl = getDayLabel(targetDay, lang);
      const dayWeather = weatherByDay[dayId];

      try {
        const generated = await generateAiJournalRemote({
          tripTitle: currentState.meta.title,
          destination: currentState.meta.destination,
          dayNumber: targetDay.dayNumber,
          dateLong: dayLbl.dateLong,
          dayTitle: '',
          weather: dayWeather
            ? {
                tempMin: dayWeather.minC,
                tempMax: dayWeather.maxC,
                kind: dayWeather.kind,
                precipProb: dayWeather.rainPct,
              }
            : null,
          steps: daySteps.map((s) => ({
            timeStart: s.timeStart,
            timeEnd: s.timeEnd,
            kind: s.kind,
            transportMode: s.transportMode,
            title: s.title,
            location: s.location,
            transport: s.transport,
            description: s.description,
            bookingStatus: s.bookingStatus,
            cost: s.costGbp,
            participants: s.participants,
          })),
          people: formatTravelersForAi(
            currentState.people,
            currentState.travelerAges,
            lang
          ),
          language: lang,
          existingNote: currentState.memories[dayId]?.note?.trim() || undefined,
        });

        const nextDayTitle = generated.dayTitle?.trim();

        mutate((prev) => ({
          ...prev,
          days:
            nextDayTitle && prev.days.length > 0
              ? prev.days.map((d) =>
                  d.id === dayId ? { ...d, title: nextDayTitle } : d
                )
              : prev.days,
          aiJournals: {
            ...(prev.aiJournals ?? {}),
            [dayId]: {
              dayId,
              ...generated,
              generatedAt: new Date().toISOString(),
              language: lang,
            },
          },
        }));

        const dayLabelFr = `J${targetDay.dayNumber} · ${getDayLabel(targetDay, 'fr').dateShort}`;
        const dayLabelEn = `D${targetDay.dayNumber} · ${getDayLabel(targetDay, 'en').dateShort}`;
        notifyTripChange({
          changeSummaryFr: `a rédigé le journal du ${dayLabelFr}`,
          changeSummaryEn: `drafted the journal for ${dayLabelEn}`,
          sectionLabel: 'Carnet',
          tab: 'carnet',
          dayId,
        });

        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : lang === 'fr'
                ? 'Impossible de rédiger le journal.'
                : 'Unable to draft journal.',
        };
      }
    },
    [days, lang, mutate, notifyTripChange, weatherByDay]
  );

  const clearDayAiJournal = useCallback(
    (dayId: string) => {
      const hadJournal = Boolean(bundleRef.current.state.aiJournals?.[dayId]);
      mutate((prev) => {
        if (!prev.aiJournals || !prev.aiJournals[dayId]) return prev;
        const nextAi = { ...prev.aiJournals };
        delete nextAi[dayId];
        return {
          ...prev,
          aiJournals: nextAi,
        };
      });
      if (hadJournal) {
        const targetDay = days.find((d) => d.id === dayId);
        const dayLabelFr = targetDay
          ? `J${targetDay.dayNumber} · ${getDayLabel(targetDay, 'fr').dateShort}`
          : dayId;
        const dayLabelEn = targetDay
          ? `D${targetDay.dayNumber} · ${getDayLabel(targetDay, 'en').dateShort}`
          : dayId;
        notifyTripChange({
          changeSummaryFr: `a effacé le journal IA du ${dayLabelFr}`,
          changeSummaryEn: `cleared the AI journal for ${dayLabelEn}`,
          sectionLabel: 'Carnet',
          tab: 'carnet',
          dayId,
        });
      }
    },
    [days, mutate, notifyTripChange]
  );

  const generateTripRecap = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!canToggleArchiveRef.current) {
      return {
        ok: false,
        error: lang === 'fr' ? 'Mode lecture seule.' : 'Read-only mode.',
      };
    }
    const currentState = bundleRef.current.state;
    const code = bundleRef.current.code;
    if (!code || days.length === 0) {
      return { ok: false, error: lang === 'fr' ? 'Aucune journée.' : 'No days found.' };
    }

    const recapDays = days.map((d) => {
      const dSteps = currentState.steps
        .filter((s) => s.dayId === d.id && s.kind !== 'transport')
        .sort((a, b) => a.order - b.order);
      const doneSteps = dSteps.filter((s) => s.done);
      const chosenSteps = doneSteps.length > 0 ? doneSteps : dSteps;
      const dl = getDayLabel(d, lang);
      return {
        dayNumber: d.dayNumber,
        dateLong: dl.dateLong,
        dayTitle: d.title,
        steps: chosenSteps.map((s) =>
          s.location ? `${s.title} (${s.location})` : s.title
        ),
        memory: currentState.memories[d.id]?.note?.trim() || undefined,
      };
    });

    const totalSpent = currentState.expenses.reduce(
      (sum, e) => sum + (Number.isFinite(e.amountGbp) ? e.amountGbp : 0),
      0
    );
    const totalBudgetLabel =
      totalSpent > 0
        ? `${totalSpent.toFixed(0)} ${currentState.currencies.tripCurrency}`
        : undefined;

    try {
      const generated = await generateTripRecapRemote({
        tripTitle: currentState.meta.title,
        destination: currentState.meta.destination,
        dateRange:
          currentState.meta.subtitle ||
          `${currentState.meta.startDate} – ${currentState.meta.endDate}`,
        recapDays,
        totalBudgetLabel,
        people: formatTravelersForAi(
          currentState.people,
          currentState.travelerAges,
          lang
        ),
        language: lang,
      });

      const nextState: TripState = {
        ...bundleRef.current.state,
        tripRecap: {
          ...generated,
          generatedAt: new Date().toISOString(),
          language: lang,
        },
        version: STATE_VERSION,
        updatedAt: new Date().toISOString(),
      };
      setTripBundle({ code, state: nextState });
      if (authRequired && authUserRef.current) {
        saveUserTripState(authUserRef.current.id, code, nextState);
      } else {
        saveTripStateForCode(code, nextState);
      }
      if (isSupabaseConfigured()) {
        void pushRemoteState(code, nextState).catch(() => {});
      }
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : lang === 'fr'
              ? 'Impossible de générer le bilan IA.'
              : 'Unable to generate AI recap.',
      };
    }
  }, [authRequired, days, lang]);

  const clearTripRecap = useCallback(() => {
    if (!canToggleArchiveRef.current) return;
    const code = bundleRef.current.code;
    if (!code || !bundleRef.current.state.tripRecap) return;
    const nextState: TripState = {
      ...bundleRef.current.state,
      tripRecap: undefined,
      version: STATE_VERSION,
      updatedAt: new Date().toISOString(),
    };
    setTripBundle({ code, state: nextState });
    if (authRequired && authUserRef.current) {
      saveUserTripState(authUserRef.current.id, code, nextState);
    } else {
      saveTripStateForCode(code, nextState);
    }
    if (isSupabaseConfigured()) {
      void pushRemoteState(code, nextState).catch(() => {});
    }
  }, [authRequired]);

  const toggleExpensePaid = useCallback(
    (expenseId: string) => {
      const existing = bundleRef.current.state.expenses.find((e) => e.id === expenseId);
      mutate((prev) => ({
        ...prev,
        expenses: prev.expenses.map((e) => (e.id === expenseId ? { ...e, paid: !e.paid } : e)),
      }));
      if (existing) {
        const nextPaid = !existing.paid;
        notifyTripChange({
          changeSummaryFr: nextPaid
            ? `a marqué la dépense « ${existing.title} » comme payée`
            : `a marqué la dépense « ${existing.title} » comme à payer`,
          changeSummaryEn: nextPaid
            ? `marked expense "${existing.title}" as paid`
            : `marked expense "${existing.title}" as unpaid`,
          sectionLabel: 'Budget',
          tab: 'budget',
          isBudgetChange: true,
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const addExpense = useCallback(
    (expense: Omit<Expense, 'id'>) => {
      const tripCurrency = bundleRef.current.state.currencies.tripCurrency;
      mutate((prev) => {
        const targetStep = expense.linkedStepId
          ? prev.steps.find((s) => s.id === expense.linkedStepId)
          : undefined;

        if (!targetStep) {
          return {
            ...prev,
            expenses: [...prev.expenses, { ...expense, id: generateId('exp') }],
          };
        }

        const newStepExpId = generateId('sexp');
        const newExpense: Expense = {
          ...expense,
          dayId: targetStep.dayId,
          id: generateId('exp'),
          linkedStepId: targetStep.id,
          linkedStepExpenseId: newStepExpId,
        };

        const existingItems = targetStep.expenses ?? [];
        const newStepItem: import('../types/trip').StepExpenseItem = {
          id: newStepExpId,
          label: expense.title,
          amount: expense.amountGbp,
          category: expense.category,
          paymentMethod: expense.paymentMethod,
          paid: expense.paid,
          note: expense.note,
          people: expense.forAll
            ? undefined
            : expense.people && expense.people.length > 0
              ? expense.people
              : expense.person
                ? [expense.person]
                : undefined,
          forAll: expense.forAll,
        };

        let nextExpenses = [...prev.expenses, newExpense];
        let nextStepItems: import('../types/trip').StepExpenseItem[];

        if (
          existingItems.length === 0 &&
          typeof targetStep.costGbp === 'number' &&
          targetStep.costGbp > 0
        ) {
          const singleLinked = prev.expenses.find(
            (e) => e.linkedStepId === targetStep.id && !e.linkedStepExpenseId
          );
          const migratedItemId = generateId('sexp');
          if (singleLinked) {
            nextExpenses = nextExpenses.map((e) =>
              e.id === singleLinked.id
                ? { ...e, linkedStepExpenseId: migratedItemId }
                : e
            );
          }
          nextStepItems = [
            {
              id: migratedItemId,
              label: singleLinked?.title ?? targetStep.title,
              amount: targetStep.costGbp,
              category: singleLinked?.category,
              paymentMethod: singleLinked?.paymentMethod,
              paid: singleLinked?.paid,
              note: singleLinked?.note,
              people: singleLinked?.people,
              forAll: singleLinked?.forAll,
            },
            newStepItem,
          ];
        } else {
          nextStepItems = [...existingItems, newStepItem];
        }

        const computedCost =
          Math.round(
            nextStepItems.reduce((sum, item) => sum + item.amount, 0) * 100
          ) / 100;

        return {
          ...prev,
          steps: prev.steps.map((s) =>
            s.id === targetStep.id
              ? { ...s, expenses: nextStepItems, costGbp: computedCost }
              : s
          ),
          expenses: nextExpenses,
        };
      });
      const formattedFr = formatCurrencyAmount(expense.amountGbp, tripCurrency, 'fr-FR');
      const formattedEn = formatCurrencyAmount(expense.amountGbp, tripCurrency, 'en-GB');
      notifyTripChange({
        changeSummaryFr: `a ajouté la dépense « ${expense.title} » (${formattedFr})`,
        changeSummaryEn: `added expense "${expense.title}" (${formattedEn})`,
        sectionLabel: 'Budget',
        tab: 'budget',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const updateExpense = useCallback(
    (expenseId: string, patch: Partial<Omit<Expense, 'id'>>) => {
      const existing = bundleRef.current.state.expenses.find((e) => e.id === expenseId);
      const tripCurrency = bundleRef.current.state.currencies.tripCurrency;
      mutate((prev) => {
        const oldExp = prev.expenses.find((e) => e.id === expenseId);
        if (!oldExp) return prev;

        const mergedExp: Expense = { ...oldExp, ...patch };
        const oldStepId = oldExp.linkedStepId;
        const newStepId = mergedExp.linkedStepId;

        const buildStepItem = (
          itemId: string,
          exp: Expense
        ): import('../types/trip').StepExpenseItem => ({
          id: itemId,
          label: exp.title,
          amount: exp.amountGbp,
          category: exp.category,
          paymentMethod: exp.paymentMethod,
          paid: exp.paid,
          note: exp.note,
          people: exp.forAll
            ? undefined
            : exp.people && exp.people.length > 0
              ? exp.people
              : exp.person
                ? [exp.person]
                : undefined,
          forAll: exp.forAll,
        });

        let nextSteps = prev.steps;
        let nextExpenses = prev.expenses;

        // 1. If unlinked or moved away from oldStepId, remove from old step
        if (oldStepId && oldStepId !== newStepId) {
          nextSteps = nextSteps.map((step) => {
            if (step.id !== oldStepId) return step;
            if (oldExp.linkedStepExpenseId && step.expenses && step.expenses.length > 0) {
              const remaining = step.expenses.filter(
                (item) => item.id !== oldExp.linkedStepExpenseId
              );
              const nextCost =
                remaining.length > 0
                  ? Math.round(remaining.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
                  : undefined;
              return {
                ...step,
                expenses: remaining.length > 0 ? remaining : undefined,
                costGbp: nextCost,
              };
            }
            return { ...step, costGbp: undefined, expenses: undefined };
          });
          mergedExp.linkedStepExpenseId = undefined;
        }

        // 2. If linked to a step (same or newly linked), sync into target step
        const targetStep = newStepId
          ? nextSteps.find((s) => s.id === newStepId)
          : undefined;

        if (targetStep) {
          mergedExp.dayId = targetStep.dayId;
          const existingItems = targetStep.expenses ?? [];

          if (
            oldStepId === newStepId &&
            mergedExp.linkedStepExpenseId &&
            existingItems.some((it) => it.id === mergedExp.linkedStepExpenseId)
          ) {
            // Update existing itemized entry in place
            const updatedItems = existingItems.map((it) =>
              it.id === mergedExp.linkedStepExpenseId
                ? buildStepItem(it.id, mergedExp)
                : it
            );
            const nextCost =
              Math.round(updatedItems.reduce((sum, it) => sum + it.amount, 0) * 100) / 100;
            nextSteps = nextSteps.map((s) =>
              s.id === targetStep.id
                ? { ...s, expenses: updatedItems, costGbp: nextCost }
                : s
            );
          } else if (oldStepId === newStepId && existingItems.length === 0) {
            // Single-cost linked expense updated in place
            nextSteps = nextSteps.map((s) =>
              s.id === targetStep.id ? { ...s, costGbp: mergedExp.amountGbp } : s
            );
          } else {
            // Newly linked to targetStep -> append as StepExpenseItem
            const newStepExpId = generateId('sexp');
            mergedExp.linkedStepExpenseId = newStepExpId;
            const newItem = buildStepItem(newStepExpId, mergedExp);

            let nextStepItems: import('../types/trip').StepExpenseItem[];
            if (
              existingItems.length === 0 &&
              typeof targetStep.costGbp === 'number' &&
              targetStep.costGbp > 0
            ) {
              const singleLinked = nextExpenses.find(
                (e) =>
                  e.id !== expenseId &&
                  e.linkedStepId === targetStep.id &&
                  !e.linkedStepExpenseId
              );
              const migratedItemId = generateId('sexp');
              if (singleLinked) {
                nextExpenses = nextExpenses.map((e) =>
                  e.id === singleLinked.id
                    ? { ...e, linkedStepExpenseId: migratedItemId }
                    : e
                );
              }
              nextStepItems = [
                {
                  id: migratedItemId,
                  label: singleLinked?.title ?? targetStep.title,
                  amount: targetStep.costGbp,
                  category: singleLinked?.category,
                  paymentMethod: singleLinked?.paymentMethod,
                  paid: singleLinked?.paid,
                  note: singleLinked?.note,
                  people: singleLinked?.people,
                  forAll: singleLinked?.forAll,
                },
                newItem,
              ];
            } else {
              nextStepItems = [...existingItems, newItem];
            }

            const nextCost =
              Math.round(nextStepItems.reduce((sum, it) => sum + it.amount, 0) * 100) / 100;
            nextSteps = nextSteps.map((s) =>
              s.id === targetStep.id
                ? { ...s, expenses: nextStepItems, costGbp: nextCost }
                : s
            );
          }
        }

        return {
          ...prev,
          steps: nextSteps,
          expenses: nextExpenses.map((e) => (e.id === expenseId ? mergedExp : e)),
        };
      });
      const nextTitle = patch.title ?? existing?.title ?? 'Dépense';
      const nextAmount = patch.amountGbp ?? existing?.amountGbp;
      const suffixFr =
        typeof nextAmount === 'number'
          ? ` (${formatCurrencyAmount(nextAmount, tripCurrency, 'fr-FR')})`
          : '';
      const suffixEn =
        typeof nextAmount === 'number'
          ? ` (${formatCurrencyAmount(nextAmount, tripCurrency, 'en-GB')})`
          : '';
      notifyTripChange({
        changeSummaryFr: `a modifié la dépense « ${nextTitle} »${suffixFr}`,
        changeSummaryEn: `updated expense "${nextTitle}"${suffixEn}`,
        sectionLabel: 'Budget',
        tab: 'budget',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const deleteExpense = useCallback(
    (expenseId: string) => {
      const existing = bundleRef.current.state.expenses.find((e) => e.id === expenseId);
      mutate((prev) => {
        const target = prev.expenses.find((e) => e.id === expenseId);
        const nextExpenses = prev.expenses.filter((e) => e.id !== expenseId);
        if (!target?.linkedStepId) {
          return { ...prev, expenses: nextExpenses };
        }
        const nextSteps = prev.steps.map((step) => {
          if (step.id !== target.linkedStepId) return step;
          if (target.linkedStepExpenseId && step.expenses && step.expenses.length > 0) {
            const remaining = step.expenses.filter(
              (item) => item.id !== target.linkedStepExpenseId
            );
            const nextCost =
              remaining.length > 0
                ? Math.round(remaining.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
                : undefined;
            return {
              ...step,
              expenses: remaining.length > 0 ? remaining : undefined,
              costGbp: nextCost,
            };
          }
          return { ...step, costGbp: undefined, expenses: undefined };
        });
        return {
          ...prev,
          steps: nextSteps,
          expenses: nextExpenses,
        };
      });
      if (existing) {
        notifyTripChange({
          changeSummaryFr: `a supprimé la dépense « ${existing.title} »`,
          changeSummaryEn: `deleted expense "${existing.title}"`,
          sectionLabel: 'Budget',
          tab: 'budget',
          isBudgetChange: true,
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const updateRates = useCallback(
    (rates: ExchangeRates) => {
      mutate((prev) => ({
        ...prev,
        rates: {
          madPerGbp: Math.max(0.0001, rates.madPerGbp),
          eurPerGbp: Math.max(0.0001, rates.eurPerGbp),
        },
      }));
      notifyTripChange({
        changeSummaryFr: 'a modifié le taux de change',
        changeSummaryEn: 'updated the exchange rate',
        sectionLabel: 'Budget',
        tab: 'budget',
        isBudgetChange: true,
        tagKey: 'rates',
        debounceMs: 3500,
      });
    },
    [mutate, notifyTripChange]
  );

  const updateCurrencies = useCallback(
    (currencies: TripCurrencies, rate?: number) => {
      mutate((prev) => ({
        ...prev,
        currencies: {
          tripCurrency: currencies.tripCurrency,
          homeCurrency: currencies.homeCurrency,
        },
        rates:
          typeof rate === 'number' && !Number.isNaN(rate) && rate > 0
            ? {
                ...prev.rates,
                madPerGbp: Math.max(0.0001, rate),
              }
            : prev.rates,
      }));
      notifyTripChange({
        changeSummaryFr: `a modifié les devises (${currencies.tripCurrency} / ${currencies.homeCurrency})`,
        changeSummaryEn: `updated currencies (${currencies.tripCurrency} / ${currencies.homeCurrency})`,
        sectionLabel: 'Infos',
        tab: 'infos',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const updateBudgetGoal = useCallback(
    (amountInTrip?: number) => {
      const clean =
        typeof amountInTrip === 'number' &&
        Number.isFinite(amountInTrip) &&
        amountInTrip > 0
          ? Math.round(amountInTrip * 100) / 100
          : undefined;
      const tripCurrency = bundleRef.current.state.currencies.tripCurrency;
      mutate((prev) => ({
        ...prev,
        budgetGoalGbp: clean,
      }));
      notifyTripChange({
        changeSummaryFr: clean
          ? `a défini le budget global à ${formatCurrencyAmount(clean, tripCurrency, 'fr-FR')}`
          : 'a effacé le budget global',
        changeSummaryEn: clean
          ? `set the trip budget to ${formatCurrencyAmount(clean, tripCurrency, 'en-GB')}`
          : 'cleared the trip budget',
        sectionLabel: 'Budget',
        tab: 'budget',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const addPerson = useCallback(
    (rawName: string, rawAge?: number) => {
      const name = rawName.trim();
      if (!name) return;
      const validAge =
        typeof rawAge === 'number' && Number.isFinite(rawAge) && rawAge >= 0 && rawAge <= 120
          ? Math.floor(rawAge)
          : undefined;
      const alreadyExists = bundleRef.current.state.people.some(
        (p) => p.toLowerCase() === name.toLowerCase()
      );
      mutate((prev) => {
        const existing = prev.people.find((p) => p.toLowerCase() === name.toLowerCase());
        if (existing) {
          if (validAge === undefined) return prev;
          return {
            ...prev,
            travelerAges: {
              ...(prev.travelerAges ?? {}),
              [existing]: validAge,
            },
          };
        }
        const nextAges = { ...(prev.travelerAges ?? {}) };
        if (validAge !== undefined) {
          nextAges[name] = validAge;
        }
        return {
          ...prev,
          people: [...prev.people, name],
          travelerAges: Object.keys(nextAges).length > 0 ? nextAges : prev.travelerAges,
        };
      });
      if (!alreadyExists) {
        notifyTripChange({
          changeSummaryFr: `a ajouté le voyageur ${name}`,
          changeSummaryEn: `added traveler ${name}`,
          sectionLabel: 'Voyageurs',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const updatePersonAge = useCallback(
    (name: string, rawAge?: number) => {
      const validAge =
        typeof rawAge === 'number' && Number.isFinite(rawAge) && rawAge >= 0 && rawAge <= 120
          ? Math.floor(rawAge)
          : undefined;
      mutate((prev) => {
        const nextAges = { ...(prev.travelerAges ?? {}) };
        if (validAge === undefined) {
          delete nextAges[name];
        } else {
          nextAges[name] = validAge;
        }
        return {
          ...prev,
          travelerAges: Object.keys(nextAges).length > 0 ? nextAges : undefined,
        };
      });
      notifyTripChange({
        changeSummaryFr:
          validAge !== undefined
            ? `a mis à jour l’âge de ${name} (${validAge} ans)`
            : `a effacé l’âge de ${name}`,
        changeSummaryEn:
          validAge !== undefined
            ? `updated ${name}'s age (${validAge})`
            : `cleared ${name}'s age`,
        sectionLabel: 'Voyageurs',
        tab: 'infos',
        tagKey: `age-${name}`,
        debounceMs: 3000,
      });
    },
    [mutate, notifyTripChange]
  );

  const removePerson = useCallback(
    (name: string) => {
      mutate((prev) => {
        const nextAges = { ...(prev.travelerAges ?? {}) };
        delete nextAges[name];
        return {
          ...prev,
          people: prev.people.filter((p) => p !== name),
          travelerAges: Object.keys(nextAges).length > 0 ? nextAges : undefined,
          steps: prev.steps.map((s) => {
            if (!s.expenses || s.expenses.length === 0) return s;
            return {
              ...s,
              expenses: s.expenses.map((item) => {
                if (!item.people?.includes(name)) return item;
                const filtered = item.people.filter((p) => p !== name);
                return {
                  ...item,
                  people: filtered.length > 0 ? filtered : undefined,
                };
              }),
            };
          }),
          expenses: prev.expenses.map((e) => {
            const nextPeople = e.people?.filter((p) => p !== name);
            const nextPerson =
              e.person === name
                ? nextPeople && nextPeople.length === 1
                  ? nextPeople[0]
                  : undefined
                : e.person;
            return {
              ...e,
              person: nextPerson,
              people: nextPeople && nextPeople.length > 0 ? nextPeople : undefined,
            };
          }),
          paymentMethodOwners: (() => {
            if (!prev.paymentMethodOwners) return undefined;
            const nextOwners: Record<string, string> = {};
            for (const [method, owner] of Object.entries(prev.paymentMethodOwners)) {
              if (owner !== name) nextOwners[method] = owner;
            }
            return Object.keys(nextOwners).length > 0 ? nextOwners : undefined;
          })(),
        };
      });
      notifyTripChange({
        changeSummaryFr: `a retiré le voyageur ${name}`,
        changeSummaryEn: `removed traveler ${name}`,
        sectionLabel: 'Voyageurs',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const addExternalPerson = useCallback(
    (rawName: string) => {
      const name = rawName.trim();
      if (!name) return;
      const lower = name.toLowerCase();
      const currentState = bundleRef.current.state;
      const alreadyExists =
        currentState.people.some((p) => p.toLowerCase() === lower) ||
        (currentState.externalPeople ?? []).some((p) => p.toLowerCase() === lower);
      if (alreadyExists) return;
      mutate((prev) => {
        const list = prev.externalPeople ?? [];
        if (
          prev.people.some((p) => p.toLowerCase() === lower) ||
          list.some((p) => p.toLowerCase() === lower)
        ) {
          return prev;
        }
        return {
          ...prev,
          externalPeople: [...list, name],
        };
      });
      notifyTripChange({
        changeSummaryFr: `a ajouté ${name} (hors voyage)`,
        changeSummaryEn: `added ${name} (non-traveler)`,
        sectionLabel: 'Voyageurs',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const removeExternalPerson = useCallback(
    (name: string) => {
      mutate((prev) => {
        const remaining = (prev.externalPeople ?? []).filter((p) => p !== name);
        return {
          ...prev,
          externalPeople: remaining.length > 0 ? remaining : undefined,
          steps: prev.steps.map((s) => {
            if (!s.expenses || s.expenses.length === 0) return s;
            return {
              ...s,
              expenses: s.expenses.map((item) => {
                if (!item.people?.includes(name)) return item;
                const filtered = item.people.filter((p) => p !== name);
                return {
                  ...item,
                  people: filtered.length > 0 ? filtered : undefined,
                };
              }),
            };
          }),
          expenses: prev.expenses.map((e) => {
            const nextPeople = e.people?.filter((p) => p !== name);
            const nextPerson =
              e.person === name
                ? nextPeople && nextPeople.length === 1
                  ? nextPeople[0]
                  : undefined
                : e.person;
            return {
              ...e,
              person: nextPerson,
              people: nextPeople && nextPeople.length > 0 ? nextPeople : undefined,
            };
          }),
          paymentMethodOwners: (() => {
            if (!prev.paymentMethodOwners) return undefined;
            const nextOwners: Record<string, string> = {};
            for (const [method, owner] of Object.entries(prev.paymentMethodOwners)) {
              if (owner !== name) nextOwners[method] = owner;
            }
            return Object.keys(nextOwners).length > 0 ? nextOwners : undefined;
          })(),
        };
      });
      notifyTripChange({
        changeSummaryFr: `a retiré ${name} (hors voyage)`,
        changeSummaryEn: `removed ${name} (non-traveler)`,
        sectionLabel: 'Voyageurs',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const addPaymentMethod = useCallback(
    (rawName: string, rawOwner?: string) => {
      const name = rawName.trim();
      const owner = rawOwner?.trim() || undefined;
      if (!name) return;
      const alreadyExists = bundleRef.current.state.paymentMethods.some(
        (m) => m.toLowerCase() === name.toLowerCase()
      );
      if (alreadyExists) return;
      mutate((prev) => {
        if (prev.paymentMethods.some((m) => m.toLowerCase() === name.toLowerCase())) {
          return prev;
        }
        const nextOwners = { ...(prev.paymentMethodOwners ?? {}) };
        if (owner) nextOwners[name] = owner;
        return {
          ...prev,
          paymentMethods: [...prev.paymentMethods, name],
          paymentMethodOwners:
            Object.keys(nextOwners).length > 0 ? nextOwners : prev.paymentMethodOwners,
        };
      });
      notifyTripChange({
        changeSummaryFr: owner
          ? `a ajouté le moyen de paiement « ${name} » (${owner})`
          : `a ajouté le moyen de paiement « ${name} »`,
        changeSummaryEn: owner
          ? `added payment method "${name}" (${owner})`
          : `added payment method "${name}"`,
        sectionLabel: 'Infos',
        tab: 'infos',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const renamePaymentMethod = useCallback(
    (oldName: string, rawNewName: string) => {
      const newName = rawNewName.trim();
      if (!newName || newName === oldName) return;
      const conflict = bundleRef.current.state.paymentMethods.some(
        (m) => m !== oldName && m.toLowerCase() === newName.toLowerCase()
      );
      if (conflict) return;
      mutate((prev) => {
        if (
          prev.paymentMethods.some(
            (m) => m !== oldName && m.toLowerCase() === newName.toLowerCase()
          )
        ) {
          return prev;
        }
        const nextOwners = { ...(prev.paymentMethodOwners ?? {}) };
        if (oldName in nextOwners) {
          nextOwners[newName] = nextOwners[oldName];
          delete nextOwners[oldName];
        }
        return {
          ...prev,
          paymentMethods: prev.paymentMethods.map((m) => (m === oldName ? newName : m)),
          paymentMethodOwners:
            Object.keys(nextOwners).length > 0 ? nextOwners : undefined,
          expenses: prev.expenses.map((e) =>
            e.paymentMethod === oldName ? { ...e, paymentMethod: newName } : e
          ),
        };
      });
      notifyTripChange({
        changeSummaryFr: `a renommé « ${oldName} » en « ${newName} »`,
        changeSummaryEn: `renamed "${oldName}" to "${newName}"`,
        sectionLabel: 'Infos',
        tab: 'infos',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const setPaymentMethodOwner = useCallback(
    (name: string, rawOwner?: string) => {
      const owner = rawOwner?.trim() || undefined;
      mutate((prev) => {
        const nextOwners = { ...(prev.paymentMethodOwners ?? {}) };
        if (owner) {
          nextOwners[name] = owner;
        } else {
          delete nextOwners[name];
        }
        return {
          ...prev,
          paymentMethodOwners:
            Object.keys(nextOwners).length > 0 ? nextOwners : undefined,
        };
      });
      notifyTripChange({
        changeSummaryFr: owner
          ? `a associé « ${name} » à ${owner}`
          : `a dissocié la personne de « ${name} »`,
        changeSummaryEn: owner
          ? `assigned "${name}" to ${owner}`
          : `unassigned owner from "${name}"`,
        sectionLabel: 'Infos',
        tab: 'infos',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const removePaymentMethod = useCallback(
    (name: string) => {
      mutate((prev) => {
        const nextOwners = { ...(prev.paymentMethodOwners ?? {}) };
        delete nextOwners[name];
        return {
          ...prev,
          paymentMethods: prev.paymentMethods.filter((m) => m !== name),
          paymentMethodOwners:
            Object.keys(nextOwners).length > 0 ? nextOwners : undefined,
          expenses: prev.expenses.map((e) =>
            e.paymentMethod === name ? { ...e, paymentMethod: undefined } : e
          ),
        };
      });
      notifyTripChange({
        changeSummaryFr: `a supprimé le moyen de paiement « ${name} »`,
        changeSummaryEn: `removed payment method "${name}"`,
        sectionLabel: 'Infos',
        tab: 'infos',
        isBudgetChange: true,
      });
    },
    [mutate, notifyTripChange]
  );

  const addPracticalNote = useCallback(
    (note: Omit<PracticalNote, 'id'>) => {
      const title = note.title.trim();
      const content = note.content.trim();
      if (!title && !content) return;
      mutate((prev) => ({
        ...prev,
        practicalNotes: [
          ...prev.practicalNotes,
          {
            id: generateId('note'),
            title: title || 'Note',
            content,
            ...(note.mapsQuery?.trim() ? { mapsQuery: note.mapsQuery.trim() } : {}),
          },
        ],
      }));
      notifyTripChange({
        changeSummaryFr: `a ajouté la note « ${title || 'Note'} »`,
        changeSummaryEn: `added note "${title || 'Note'}"`,
        sectionLabel: 'Infos',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const updatePracticalNote = useCallback(
    (id: string, patch: Partial<Omit<PracticalNote, 'id'>>) => {
      const existing = bundleRef.current.state.practicalNotes.find((n) => n.id === id);
      mutate((prev) => ({
        ...prev,
        practicalNotes: prev.practicalNotes.map((n) =>
          n.id === id ? { ...n, ...patch } : n
        ),
      }));
      const nextTitle = patch.title?.trim() || existing?.title || 'Note';
      notifyTripChange({
        changeSummaryFr: `a modifié la note « ${nextTitle} »`,
        changeSummaryEn: `updated note "${nextTitle}"`,
        sectionLabel: 'Infos',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const deletePracticalNote = useCallback(
    (id: string) => {
      const existing = bundleRef.current.state.practicalNotes.find((n) => n.id === id);
      mutate((prev) => ({
        ...prev,
        practicalNotes: prev.practicalNotes.filter((n) => n.id !== id),
      }));
      if (existing) {
        notifyTripChange({
          changeSummaryFr: `a supprimé la note « ${existing.title} »`,
          changeSummaryEn: `deleted note "${existing.title}"`,
          sectionLabel: 'Infos',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const addFlight = useCallback(
    (flight: Omit<TripFlight, 'id'>) => {
      const code = flight.flightNumber.replace(/\s+/g, '').toUpperCase();
      if (!code) return;
      const statusUrl =
        flight.statusUrl?.trim() ||
        `https://www.flightradar24.com/data/flights/${code.toLowerCase()}`;
      mutate((prev) => ({
        ...prev,
        flights: [
          ...(prev.flights ?? []),
          {
            ...flight,
            id: generateId('flight'),
            flightNumber: code,
            statusUrl,
          },
        ],
      }));

      if (authRequired && authUserRef.current && bundleRef.current.code && canEditRef.current) {
        const currentState = bundleRef.current.state;
        const route = flight.from && flight.to ? `${flight.from} → ${flight.to}` : undefined;
        void sendFlightSavedNotificationRemote({
          familyCode: bundleRef.current.code,
          tripTitle: currentState.meta.title || bundleRef.current.code,
          flightAction: 'added',
          flightNumber: code,
          flightRoute: route,
          flightDate: flight.date || undefined,
          flightTime: flight.departure || undefined,
          language: lang,
        });
      }
    },
    [authRequired, lang, mutate]
  );

  const updateFlight = useCallback(
    (id: string, patch: Partial<Omit<TripFlight, 'id'>>) => {
      const existing = (bundleRef.current.state.flights ?? []).find((f) => f.id === id);
      mutate((prev) => ({
        ...prev,
        flights: (prev.flights ?? []).map((f) => {
          if (f.id !== id) return f;
          const nextCode =
            patch.flightNumber !== undefined
              ? patch.flightNumber.replace(/\s+/g, '').toUpperCase()
              : f.flightNumber;
          return {
            ...f,
            ...patch,
            flightNumber: nextCode,
            statusUrl:
              patch.statusUrl?.trim() ||
              f.statusUrl ||
              (nextCode
                ? `https://www.flightradar24.com/data/flights/${nextCode.toLowerCase()}`
                : undefined),
          };
        }),
      }));

      if (authRequired && authUserRef.current && bundleRef.current.code && canEditRef.current) {
        const currentState = bundleRef.current.state;
        const mergedCode = (patch.flightNumber ?? existing?.flightNumber ?? '')
          .replace(/\s+/g, '')
          .toUpperCase();
        if (mergedCode) {
          const from = patch.from ?? existing?.from ?? '';
          const to = patch.to ?? existing?.to ?? '';
          const route = from && to ? `${from} → ${to}` : undefined;
          void sendFlightSavedNotificationRemote({
            familyCode: bundleRef.current.code,
            tripTitle: currentState.meta.title || bundleRef.current.code,
            flightAction: 'updated',
            flightNumber: mergedCode,
            flightRoute: route,
            flightDate: (patch.date ?? existing?.date) || undefined,
            flightTime: (patch.departure ?? existing?.departure) || undefined,
            language: lang,
          });
        }
      }
    },
    [authRequired, lang, mutate]
  );

  const deleteFlight = useCallback(
    (id: string) => {
      const existing = (bundleRef.current.state.flights ?? []).find((f) => f.id === id);
      mutate((prev) => ({
        ...prev,
        flights: (prev.flights ?? []).filter((f) => f.id !== id),
      }));
      if (existing) {
        notifyTripChange({
          changeSummaryFr: `a supprimé le vol ${existing.flightNumber}`,
          changeSummaryEn: `deleted flight ${existing.flightNumber}`,
          sectionLabel: 'Vols',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const addTodoItem = useCallback(
    (item: Omit<TripTodoItem, 'id' | 'createdAt'>) => {
      const title = item.title.trim();
      if (!title) return;
      mutate((prev) => ({
        ...prev,
        todos: [
          {
            id: generateId('todo'),
            kind: item.kind,
            status: item.status ?? 'todo',
            title,
            location: item.location?.trim() || undefined,
            note: item.note?.trim() || undefined,
            estimatedCost:
              typeof item.estimatedCost === 'number' &&
              !Number.isNaN(item.estimatedCost) &&
              item.estimatedCost >= 0
                ? Math.round(item.estimatedCost * 100) / 100
                : undefined,
            plannedStepId: item.plannedStepId,
            plannedDayId: item.plannedDayId,
            bonusActivityId: item.bonusActivityId,
            createdAt: new Date().toISOString(),
          },
          ...(prev.todos ?? []),
        ],
      }));
      notifyTripChange({
        changeSummaryFr: `a ajouté « ${title} » à la liste ToDo`,
        changeSummaryEn: `added "${title}" to the ToDo list`,
        sectionLabel: 'ToDo',
        tab: 'activites',
      });
    },
    [mutate, notifyTripChange]
  );

  const updateTodoItem = useCallback(
    (id: string, patch: Partial<Omit<TripTodoItem, 'id' | 'createdAt'>>) => {
      const existing = (bundleRef.current.state.todos ?? []).find((t) => t.id === id);
      mutate((prev) => ({
        ...prev,
        todos: (prev.todos ?? []).map((item) =>
          item.id === id
            ? {
                ...item,
                ...patch,
                title: patch.title !== undefined ? patch.title.trim() || item.title : item.title,
                location:
                  patch.location !== undefined
                    ? patch.location.trim() || undefined
                    : item.location,
                note: patch.note !== undefined ? patch.note.trim() || undefined : item.note,
              }
            : item
        ),
      }));
      const nextTitle = patch.title?.trim() || existing?.title || 'ToDo';
      notifyTripChange({
        changeSummaryFr: `a modifié « ${nextTitle} » dans la liste ToDo`,
        changeSummaryEn: `updated "${nextTitle}" in the ToDo list`,
        sectionLabel: 'ToDo',
        tab: 'activites',
      });
    },
    [mutate, notifyTripChange]
  );

  const deleteTodoItem = useCallback(
    (id: string) => {
      const existing = (bundleRef.current.state.todos ?? []).find((t) => t.id === id);
      mutate((prev) => ({
        ...prev,
        todos: (prev.todos ?? []).filter((item) => item.id !== id),
      }));
      if (existing) {
        notifyTripChange({
          changeSummaryFr: `a supprimé « ${existing.title} » de la liste ToDo`,
          changeSummaryEn: `deleted "${existing.title}" from the ToDo list`,
          sectionLabel: 'ToDo',
          tab: 'activites',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const scheduleTodoItem = useCallback(
    (todoId: string, dayId: string, timeStart: string) => {
      const todo = (bundleRef.current.state.todos ?? []).find((t) => t.id === todoId);
      if (!todo || !dayId) return;

      const newStepId = addStep({
        dayId,
        kind: todo.kind === 'repas' ? 'repas' : 'activite',
        timeStart: timeStart.trim() || (todo.kind === 'repas' ? '12h30' : '14h30'),
        title: todo.title,
        location: todo.location || bundleRef.current.state.meta.destination,
        description: todo.note || '',
        ayaRating: 'Adapté',
        ayaNote: '',
        adamRating: 'Adapté',
        adamNote: '',
        bookingStatus: 'sur_place',
        done: false,
        costGbp: todo.estimatedCost,
      });

      mutate((prev) => ({
        ...prev,
        todos: (prev.todos ?? []).map((item) =>
          item.id === todoId
            ? {
                ...item,
                status: 'todo',
                plannedStepId: newStepId,
                plannedDayId: dayId,
              }
            : item
        ),
      }));
    },
    [addStep, mutate]
  );

  const toggleChecklistItem = useCallback(
    (itemId: string) => {
      const existing = bundleRef.current.state.checklist.find((i) => i.id === itemId);
      mutate((prev) => ({
        ...prev,
        checklist: prev.checklist.map((item) =>
          item.id === itemId ? { ...item, checked: !item.checked } : item
        ),
      }));
      if (existing) {
        const nextChecked = !existing.checked;
        notifyTripChange({
          changeSummaryFr: nextChecked
            ? `a coché « ${existing.label} » dans la checklist`
            : `a décoché « ${existing.label} » dans la checklist`,
          changeSummaryEn: nextChecked
            ? `checked "${existing.label}" in the checklist`
            : `unchecked "${existing.label}" in the checklist`,
          sectionLabel: 'Checklist',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const addChecklistItem = useCallback(
    (label: string, category: ChecklistItem['category']) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      mutate((prev) => ({
        ...prev,
        checklist: [
          ...prev.checklist,
          { id: generateId('chk'), label: trimmed, category, checked: false },
        ],
      }));
      notifyTripChange({
        changeSummaryFr: `a ajouté « ${trimmed} » à la checklist`,
        changeSummaryEn: `added "${trimmed}" to the checklist`,
        sectionLabel: 'Checklist',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const deleteChecklistItem = useCallback(
    (itemId: string) => {
      const existing = bundleRef.current.state.checklist.find((i) => i.id === itemId);
      mutate((prev) => ({
        ...prev,
        checklist: prev.checklist.filter((item) => item.id !== itemId),
      }));
      if (existing) {
        notifyTripChange({
          changeSummaryFr: `a supprimé « ${existing.label} » de la checklist`,
          changeSummaryEn: `deleted "${existing.label}" from the checklist`,
          sectionLabel: 'Checklist',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const toggleGroceryItem = useCallback(
    (itemId: string) => {
      const existing = (bundleRef.current.state.groceries ?? []).find(
        (i) => i.id === itemId
      );
      mutate((prev) => ({
        ...prev,
        groceries: (prev.groceries ?? []).map((item) =>
          item.id === itemId ? { ...item, checked: !item.checked } : item
        ),
      }));
      if (existing) {
        const nextChecked = !existing.checked;
        notifyTripChange({
          changeSummaryFr: nextChecked
            ? `a coché « ${existing.label} » dans les courses`
            : `a décoché « ${existing.label} » dans les courses`,
          changeSummaryEn: nextChecked
            ? `checked "${existing.label}" in groceries`
            : `unchecked "${existing.label}" in groceries`,
          sectionLabel: 'Courses',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const addGroceryItem = useCallback(
    (label: string, category: GroceryCategory) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      mutate((prev) => ({
        ...prev,
        groceries: [
          ...(prev.groceries ?? []),
          { id: generateId('groc'), label: trimmed, category, checked: false },
        ],
      }));
      notifyTripChange({
        changeSummaryFr: `a ajouté « ${trimmed} » à la liste de courses`,
        changeSummaryEn: `added "${trimmed}" to the grocery list`,
        sectionLabel: 'Courses',
        tab: 'infos',
      });
    },
    [mutate, notifyTripChange]
  );

  const deleteGroceryItem = useCallback(
    (itemId: string) => {
      const existing = (bundleRef.current.state.groceries ?? []).find(
        (i) => i.id === itemId
      );
      mutate((prev) => ({
        ...prev,
        groceries: (prev.groceries ?? []).filter((item) => item.id !== itemId),
      }));
      if (existing) {
        notifyTripChange({
          changeSummaryFr: `a supprimé « ${existing.label} » de la liste de courses`,
          changeSummaryEn: `deleted "${existing.label}" from the grocery list`,
          sectionLabel: 'Courses',
          tab: 'infos',
        });
      }
    },
    [mutate, notifyTripChange]
  );

  const setFamilyCode = useCallback(
    (rawCode: string) => {
      switchTrip(rawCode);
    },
    [switchTrip]
  );

  const triggerManualSync = useCallback(async () => {
    const code = bundleRef.current.code;
    if (!authRequired) {
      setSyncStatus({ mode: 'local', familyCode: code });
      return;
    }
    const currentUser = authUserRef.current;
    if (!currentUser || !code) {
      return;
    }

    setSyncStatus({ mode: 'syncing', familyCode: code });
    try {
      await refreshAccess();
      const remote = await pullRemoteState(code);
      if (remote && remote.updatedAt > bundleRef.current.state.updatedAt) {
        applyingRemoteRef.current = true;
        saveUserTripState(currentUser.id, code, remote);
        setTripBundle({ code, state: remote });
      } else if (canEditRef.current) {
        await pushRemoteState(code, bundleRef.current.state);
      }
      setSyncStatus({
        mode: 'synced',
        familyCode: code,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      setSyncStatus({
        mode: 'error',
        familyCode: code,
        errorMessage: err instanceof Error ? err.message : 'Erreur de synchronisation',
      });
    }
  }, [authRequired, refreshAccess]);

  const refreshCurrentView = useCallback(async () => {
    const currentUser = authUserRef.current;
    if (authRequired && currentUser && !activeTripId) {
      await loadAuthorizedCatalog(currentUser, { silent: true });
      return;
    }

    const code = bundleRef.current.code;
    const currentState = bundleRef.current.state;
    const tasks: Promise<unknown>[] = [triggerManualSync()];

    if (
      code &&
      days.length > 0 &&
      typeof navigator !== 'undefined' &&
      navigator.onLine !== false
    ) {
      const meta = {
        lat: currentState.meta.lat,
        lng: currentState.meta.lng,
        timezone: currentState.meta.timezone,
        isLondonDefault: Boolean(currentState.meta.isLondonDefault),
      };
      tasks.push(
        fetchOpenMeteoWeather(code, days, meta)
          .then((next) => {
            if (next && bundleRef.current.code === code) {
              setWeatherByDay(next);
            }
          })
          .catch(() => undefined)
      );
    }

    await Promise.all(tasks);
  }, [authRequired, activeTripId, days, loadAuthorizedCatalog, triggerManualSync]);

  const exportTripJson = useCallback(() => {
    return JSON.stringify(bundleRef.current.state, null, 2);
  }, []);

  const importTripJson = useCallback((raw: string): { ok: boolean; error?: string } => {
    if (!canEditRef.current) {
      return { ok: false, error: 'Mode lecture seule actif.' };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isValidTripState(parsed)) {
        return {
          ok: false,
          error: 'Le fichier JSON ne correspond pas au format de voyage attendu.',
        };
      }
      const code = bundleRef.current.code;
      const migrated = migrateTripState(parsed, code);
      setTripBundle({
        code,
        state: {
          ...migrated,
          version: STATE_VERSION,
          updatedAt: new Date().toISOString(),
        },
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Fichier JSON illisible ou invalide.' };
    }
  }, []);

  const resetTripState = useCallback(() => {
    if (!canEditRef.current) return;
    const code = bundleRef.current.code;
    const current = bundleRef.current.state;
    const fresh: TripState = current.meta.isLondonDefault
      ? createDefaultState()
      : {
          ...current,
          version: STATE_VERSION,
          updatedAt: new Date().toISOString(),
          steps: [],
          memories: {},
          expenses: [],
        };
    setTripBundle({ code, state: fresh });
    if (authRequired && authUserRef.current) {
      saveUserTripState(authUserRef.current.id, code, fresh);
    } else if (!authRequired) {
      saveTripStateForCode(code, fresh);
    }
  }, [authRequired]);

  const deleteCurrentTrip = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    const code = bundleRef.current.code;
    const title = bundleRef.current.state.meta.title || code;
    if (!code) return { ok: false, error: 'Aucun voyage actif.' };

    // Cancel any pending debounced push so we never re-insert the deleted row
    if (pushTimeoutRef.current) {
      window.clearTimeout(pushTimeoutRef.current);
      pushTimeoutRef.current = null;
    }

    if (authRequired) {
      const currentUser = authUserRef.current;
      if (!currentUser) {
        return { ok: false, error: 'Connexion requise.' };
      }
      if (tripRole !== 'admin' && tripRole !== 'unclaimed') {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Seul un administrateur peut supprimer ce voyage.'
              : 'Only an admin can delete this trip.',
        };
      }
      try {
        await deleteTripRemote(code);
      } catch (err: unknown) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : lang === 'fr'
                ? 'Impossible de supprimer ce voyage.'
                : 'Unable to delete this trip.',
        };
      }

      removeUserCachedTrip(currentUser.id, code);
      setCatalogTrips((prev) => prev.filter((item) => item.id !== code));
      setRemoteMyTrips((prev) => prev.filter((item) => item.familyCode !== code));
      setTripMembers([]);
      setPreviewReadOnly(false);
      setActiveTripId(null);
      setTripBundle({ code: '', state: createEmptyPlaceholderState() });
      setHubNotice(
        lang === 'fr'
          ? `Le voyage « ${title} » a été supprimé.`
          : `Trip “${title}” has been deleted.`
      );
      void loadAuthorizedCatalog(currentUser, { silent: true });
      return { ok: true };
    }

    // Local-only dev fallback (without Supabase env vars)
    const remaining = removeTripFromIndex(code);
    setLocalTrips(remaining);
    const nextCode = remaining[0]?.id || DEFAULT_LONDON_TRIP_ID;
    const nextState = loadTripStateForCode(nextCode) ?? createDefaultState();
    saveFamilyCode(nextCode);
    setTripBundle({ code: nextCode, state: nextState });
    return { ok: true };
  }, [authRequired, lang, loadAuthorizedCatalog, tripRole]);

  const leaveCurrentTrip = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
    sqlNeeded?: boolean;
  }> => {
    const code = bundleRef.current.code;
    const title = bundleRef.current.state.meta.title || code;
    const currentUser = authUserRef.current;
    if (!authRequired || !currentUser || !code) {
      return { ok: false, error: 'Connexion requise.' };
    }

    if (pushTimeoutRef.current) {
      window.clearTimeout(pushTimeoutRef.current);
      pushTimeoutRef.current = null;
    }

    try {
      const status = await leaveTripRemote(code, currentUser);
      if (status === 'last_admin') {
        return {
          ok: false,
          error:
            lang === 'fr'
              ? 'Vous êtes le seul administrateur. Nommez un autre administrateur ou supprimez le voyage.'
              : 'You are the only admin. Promote another admin first or delete the trip.',
        };
      }
      if (status === 'sql_needed') {
        return {
          ok: false,
          sqlNeeded: true,
          error:
            lang === 'fr'
              ? 'Fonction SQL leave_trip manquante sur Supabase. Demandez à l’Admin d’exécuter la mise à jour SQL (ou de vous retirer des membres).'
              : 'Supabase leave_trip SQL function is not installed yet. Ask the Admin to run the SQL update (or remove you from members).',
        };
      }
    } catch (err: unknown) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : lang === 'fr'
              ? 'Impossible de quitter ce voyage.'
              : 'Unable to leave this trip.',
      };
    }

    removeUserCachedTrip(currentUser.id, code);
    setCatalogTrips((prev) => prev.filter((item) => item.id !== code));
    setRemoteMyTrips((prev) => prev.filter((item) => item.familyCode !== code));
    setTripMembers([]);
    setPreviewReadOnly(false);
    setActiveTripId(null);
    setTripBundle({ code: '', state: createEmptyPlaceholderState() });
    setHubNotice(
      lang === 'fr'
        ? `Vous avez quitté « ${title} ».`
        : `You left “${title}”.`
    );
    void loadAuthorizedCatalog(currentUser, { silent: true });
    return { ok: true };
  }, [authRequired, lang, loadAuthorizedCatalog]);

  const value = useMemo<TripContextValue>(
    () => ({
      state,
      days,
      trips,
      authRequired,
      activeTripId,
      tripsLoading,
      hubNotice,
      clearHubNotice,
      openTrip,
      closeActiveTrip,
      joinTripByCode,
      tripsModalOpen,
      setTripsModalOpen,
      switchTrip,
      createNewTrip,
      updateTripMeta,
      updateTripDates,
      lang,
      langPref,
      detectedDeviceLang,
      activeTab,
      planningViewMode,
      selectedDayId,
      syncStatus,
      weatherByDay,
      setLang,
      setLangPref,
      setActiveTab,
      setPlanningViewMode,
      setSelectedDayId,
      navigateToDay,
      authUser,
      authLoading,
      tripRole,
      tripMembers,
      membersSqlReady,
      canEdit,
      canManageMembers,
      canViewBudget,
      isArchived,
      canToggleArchive,
      previewReadOnly,
      setPreviewReadOnly,
      setHideBudgetForViewers,
      setMemberBudgetHidden,
      setTripArchived,
      accountModalOpen,
      setAccountModalOpen,
      passwordRecoveryMode,
      dismissPasswordRecovery,
      signIn,
      signUp,
      sendMagicLink,
      sendPasswordReset,
      updatePassword,
      signInWithGoogle,
      signOut,
      claimCurrentTrip,
      inviteMember,
      changeMemberRole,
      removeMember,
      refreshAccess,
      toggleStepDone,
      cycleStepBookingStatus,
      setStepBookingStatus,
      addStep,
      updateStep,
      addStepExpense,
      updateStepExpense,
      deleteStepExpense,
      deleteStep,
      moveStepOrder,
      moveStepToDay,
      assignBonusActivity,
      updateMemory,
      generateDayJournal,
      clearDayAiJournal,
      generateTripRecap,
      clearTripRecap,
      toggleExpensePaid,
      addExpense,
      updateExpense,
      deleteExpense,
      updateRates,
      updateCurrencies,
      updateBudgetGoal,
      addPerson,
      updatePersonAge,
      removePerson,
      addExternalPerson,
      removeExternalPerson,
      addPaymentMethod,
      renamePaymentMethod,
      setPaymentMethodOwner,
      removePaymentMethod,
      addPracticalNote,
      updatePracticalNote,
      deletePracticalNote,
      addFlight,
      updateFlight,
      deleteFlight,
      addTodoItem,
      updateTodoItem,
      deleteTodoItem,
      scheduleTodoItem,
      toggleChecklistItem,
      addChecklistItem,
      deleteChecklistItem,
      toggleGroceryItem,
      addGroceryItem,
      deleteGroceryItem,
      setFamilyCode,
      triggerManualSync,
      refreshCurrentView,
      exportTripJson,
      importTripJson,
      resetTripState,
      deleteCurrentTrip,
      leaveCurrentTrip,
    }),
    [
      state,
      days,
      trips,
      authRequired,
      activeTripId,
      tripsLoading,
      hubNotice,
      clearHubNotice,
      openTrip,
      closeActiveTrip,
      joinTripByCode,
      tripsModalOpen,
      switchTrip,
      createNewTrip,
      updateTripMeta,
      updateTripDates,
      lang,
      langPref,
      detectedDeviceLang,
      activeTab,
      planningViewMode,
      selectedDayId,
      syncStatus,
      weatherByDay,
      setLang,
      setLangPref,
      setSelectedDayId,
      navigateToDay,
      authUser,
      authLoading,
      tripRole,
      tripMembers,
      membersSqlReady,
      canEdit,
      canManageMembers,
      canViewBudget,
      isArchived,
      canToggleArchive,
      previewReadOnly,
      setHideBudgetForViewers,
      setMemberBudgetHidden,
      setTripArchived,
      accountModalOpen,
      passwordRecoveryMode,
      dismissPasswordRecovery,
      signIn,
      signUp,
      sendMagicLink,
      sendPasswordReset,
      updatePassword,
      signInWithGoogle,
      signOut,
      claimCurrentTrip,
      inviteMember,
      changeMemberRole,
      removeMember,
      refreshAccess,
      toggleStepDone,
      cycleStepBookingStatus,
      setStepBookingStatus,
      addStep,
      updateStep,
      addStepExpense,
      updateStepExpense,
      deleteStepExpense,
      deleteStep,
      moveStepOrder,
      moveStepToDay,
      assignBonusActivity,
      updateMemory,
      generateDayJournal,
      clearDayAiJournal,
      generateTripRecap,
      clearTripRecap,
      toggleExpensePaid,
      addExpense,
      updateExpense,
      deleteExpense,
      updateRates,
      updateCurrencies,
      updateBudgetGoal,
      addPerson,
      updatePersonAge,
      removePerson,
      addExternalPerson,
      removeExternalPerson,
      addPaymentMethod,
      renamePaymentMethod,
      setPaymentMethodOwner,
      removePaymentMethod,
      addPracticalNote,
      updatePracticalNote,
      deletePracticalNote,
      addFlight,
      updateFlight,
      deleteFlight,
      addTodoItem,
      updateTodoItem,
      deleteTodoItem,
      scheduleTodoItem,
      toggleChecklistItem,
      addChecklistItem,
      deleteChecklistItem,
      toggleGroceryItem,
      addGroceryItem,
      deleteGroceryItem,
      setFamilyCode,
      triggerManualSync,
      refreshCurrentView,
      exportTripJson,
      importTripJson,
      resetTripState,
      deleteCurrentTrip,
      leaveCurrentTrip,
    ]
  );

  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripContextValue {
  const ctx = useContext(TripContext);
  if (!ctx) {
    throw new Error('useTrip must be used within a TripProvider');
  }
  return ctx;
}
