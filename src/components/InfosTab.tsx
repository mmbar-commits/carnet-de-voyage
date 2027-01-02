import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Coins,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Home,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Pencil,
  Plane,
  Plus,
  RotateCcw,
  Shield,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  CURRENCY_OPTIONS,
  getApproxRate,
  getCurrencyChipLabel,
} from '../data/currencies';
import {
  ACCOMMODATION_INFO,
  SUPABASE_AUTH_SQL_SNIPPET,
  TOWER_HAMLETS_MEMO,
} from '../data/infos';
import { buildTripDays } from '../data/tripFactory';
import { UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import { FlightsCard } from './FlightsCard';
import { TripRecapModal } from './TripRecapModal';
import { useModalBackHandler } from '../utils/backNavigation';
import {
  getExistingPushSubscription,
  getNotificationPermission,
  isIosBrowserNotStandalone,
  isPushSupported,
  isVapidConfigured,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '../store/push';
import {
  approveJoinRequestRemote,
  deletePushSubscriptionRemote,
  isSupabaseConfigured,
  listJoinRequestsRemote,
  listRegisteredPushUsersRemote,
  rejectJoinRequestRemote,
  savePushSubscriptionRemote,
  sendTestPushNotificationRemote,
  type RegisteredPushUser,
  type TripJoinRequest,
} from '../store/sync';

import {
  fetchGlobalPlaceSearchSettings,
  getCachedPlaceSearchProvider,
  setGlobalPlaceSearchProviderRemote,
  type PlaceSearchProvider,
} from '../utils/placeSearch';

const DEVELOPER_EMAILS: string[] = String(
  import.meta.env.VITE_DEVELOPER_EMAIL ?? ''
)
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
import type {
  ChecklistItem,
  CurrencyCode,
  GroceryCategory,
  LanguagePreference,
  MemberRole,
} from '../types/trip';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type SectionKey =
  | 'flights'
  | 'home'
  | 'th'
  | 'notes'
  | 'checklist'
  | 'groceries'
  | 'details'
  | 'currencies'
  | 'people'
  | 'payments'
  | 'members'
  | 'share'
  | 'account'
  | 'language'
  | 'notifications'
  | 'pwa'
  | 'developer';

type DevicePlatform = 'iphone' | 'ipad' | 'android' | 'desktop';

function detectDevicePlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const isIpad =
    /iPad/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIpad) return 'ipad';
  if (/iPhone|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
  );
}

const SUPABASE_SQL_EDITOR_URL =
  'https://supabase.com/dashboard/project/vbrbmokrgkxqmcihryns/sql/new';

export function InfosTab() {
  const {
    lang,
    langPref,
    detectedDeviceLang,
    setLangPref,
    state,
    syncStatus,
    authUser,
    tripRole,
    tripMembers,
    membersSqlReady,
    canEdit,
    isArchived,
    canToggleArchive,
    setTripArchived,
    previewReadOnly,
    setPreviewReadOnly,
    setHideBudgetForViewers,
    setMemberBudgetHidden,
    setAccountModalOpen,
    signOut,
    claimCurrentTrip,
    inviteMember,
    changeMemberRole,
    removeMember,
    refreshAccess,
    toggleChecklistItem,
    addChecklistItem,
    deleteChecklistItem,
    toggleGroceryItem,
    addGroceryItem,
    deleteGroceryItem,
    updateTripMeta,
    updateTripDates,
    updateCurrencies,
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
    exportTripJson,
    importTripJson,
    resetTripState,
    deleteCurrentTrip,
    leaveCurrentTrip,
  } = useTrip();

  const t = UI_TEXT[lang];
  const [recapOpen, setRecapOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const selectedMember = selectedMemberId
    ? tripMembers.find((m) => m.id === selectedMemberId) ?? null
    : null;
  useModalBackHandler(Boolean(selectedMember), () => setSelectedMemberId(null));
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const isLondon = Boolean(state.meta.isLondonDefault);

  const { tripCurrency, homeCurrency } = state.currencies;
  const sameCurrency = tripCurrency === homeCurrency;
  const activeRate = sameCurrency ? 1 : state.rates.madPerGbp;

  // Trip date editor state
  const [draftStartDate, setDraftStartDate] = useState(state.meta.startDate);
  const [draftEndDate, setDraftEndDate] = useState(state.meta.endDate);
  const [datesConfirmOpen, setDatesConfirmOpen] = useState(false);
  const [shouldUpdateFlights, setShouldUpdateFlights] = useState(true);
  const [datesApplying, setDatesApplying] = useState<'none' | 'keep' | 'ai'>('none');
  const [datesError, setDatesError] = useState<string | null>(null);
  const [datesSuccessMsg, setDatesSuccessMsg] = useState<string | null>(null);
  const flightsSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftStartDate(state.meta.startDate);
    setDraftEndDate(state.meta.endDate);
  }, [state.meta.startDate, state.meta.endDate]);

  // All dropdowns closed by default
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    flights: false,
    home: false,
    th: false,
    notes: false,
    checklist: false,
    groceries: false,
    details: false,
    currencies: false,
    people: false,
    payments: false,
    members: false,
    share: false,
    account: false,
    language: false,
    notifications: false,
    pwa: false,
    developer: false,
  });

  const [placeProvider, setPlaceProviderState] = useState<PlaceSearchProvider>(() =>
    getCachedPlaceSearchProvider()
  );
  const [googlePlacesConfigured, setGooglePlacesConfigured] = useState<
    boolean | null
  >(null);
  const [placeProviderSaving, setPlaceProviderSaving] = useState(false);
  const [placeProviderFeedback, setPlaceProviderFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!openSections.developer) return;
    let active = true;
    void fetchGlobalPlaceSearchSettings(true).then((res) => {
      if (!active) return;
      setPlaceProviderState(res.provider);
      setGooglePlacesConfigured(res.googleConfigured);
    });
    return () => {
      active = false;
    };
  }, [openSections.developer]);

  const handleChangeGlobalPlaceProvider = async (next: PlaceSearchProvider) => {
    if (placeProviderSaving || next === placeProvider) return;
    setPlaceProviderSaving(true);
    setPlaceProviderFeedback(null);
    const res = await setGlobalPlaceSearchProviderRemote(next);
    setPlaceProviderSaving(false);
    setPlaceProviderState(res.provider);
    setGooglePlacesConfigured(res.googleConfigured);
    if (res.ok) {
      setPlaceProviderFeedback({
        ok: true,
        message:
          lang === 'fr'
            ? `Enregistré pour tous les utilisateurs : ${
                res.provider === 'google'
                  ? 'Google Maps (Places)'
                  : 'OpenStreetMap (Gratuit)'
              }.`
            : `Saved for all users: ${
                res.provider === 'google'
                  ? 'Google Maps (Places)'
                  : 'OpenStreetMap (Free)'
              }.`,
      });
    } else {
      setPlaceProviderFeedback({
        ok: false,
        message:
          res.error ||
          (lang === 'fr'
            ? 'Impossible de mettre à jour le réglage global.'
            : 'Unable to update global setting.'),
      });
    }
  };

  const [copiedAddress, setCopiedAddress] = useState(false);
  const [copiedTripCode, setCopiedTripCode] = useState(false);
  const [copiedAuthSql, setCopiedAuthSql] = useState(false);
  const [newCheckLabel, setNewCheckLabel] = useState('');
  const [newGroceryLabel, setNewGroceryLabel] = useState('');
  const [newGroceryCategory, setNewGroceryCategory] =
    useState<GroceryCategory>('petit_dej');
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonAge, setNewPersonAge] = useState('');
  const [newExternalPersonName, setNewExternalPersonName] = useState('');
  const [editingAgePerson, setEditingAgePerson] = useState<string | null>(null);
  const [editingAgeValue, setEditingAgeValue] = useState('');
  const [newPaymentName, setNewPaymentName] = useState('');
  const [newPaymentOwner, setNewPaymentOwner] = useState('');
  const [editingPaymentMethod, setEditingPaymentMethod] = useState<string | null>(null);
  const [editingPaymentDraft, setEditingPaymentDraft] = useState('');
  const [showAddNoteForm, setShowAddNoteForm] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [newNoteMaps, setNewNoteMaps] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState('');
  const [editNoteContent, setEditNoteContent] = useState('');
  const [editNoteMaps, setEditNoteMaps] = useState('');
  const [rateInput, setRateInput] = useState(String(activeRate));
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('viewer');
  const [accountActionBusy, setAccountActionBusy] = useState(false);
  const [accountFeedback, setAccountFeedback] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);
  const [deleteTripBusy, setDeleteTripBusy] = useState(false);
  const [deleteTripError, setDeleteTripError] = useState<string | null>(null);
  const [confirmLeaveTrip, setConfirmLeaveTrip] = useState(false);
  const [leaveTripBusy, setLeaveTripBusy] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushPermission, setPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getNotificationPermission());
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushTestBusy, setPushTestBusy] = useState(false);
  const [pushTestStatus, setPushTestStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [registeredPushUsers, setRegisteredPushUsers] = useState<
    RegisteredPushUser[]
  >([]);
  const [loadingPushUsers, setLoadingPushUsers] = useState(false);
  const [pushTestTargetEmail, setPushTestTargetEmail] = useState<string>('');
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [devicePlatform] = useState<DevicePlatform>(() => detectDevicePlatform());
  const [isInstalledPwa, setIsInstalledPwa] = useState<boolean>(() =>
    isStandalonePwa()
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const supabaseReady = isSupabaseConfigured();
  const pushSupported = isPushSupported();
  const iosNeedsInstallForPush = isIosBrowserNotStandalone();
  const isDeveloperAccount = Boolean(
    authUser?.email &&
      DEVELOPER_EMAILS.includes(authUser.email.trim().toLowerCase())
  );

  // Pending join requests (visible & actionable for trip Admins)
  const [joinRequests, setJoinRequests] = useState<TripJoinRequest[]>([]);
  const [joinRequestBusyEmail, setJoinRequestBusyEmail] = useState<string | null>(null);
  const [joinRequestFeedback, setJoinRequestFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (
      !supabaseReady ||
      !authUser ||
      tripRole !== 'admin' ||
      !syncStatus.familyCode
    ) {
      setJoinRequests([]);
      return;
    }
    let active = true;
    void listJoinRequestsRemote(syncStatus.familyCode).then((reqs) => {
      if (!active) return;
      setJoinRequests(reqs);
    });
    return () => {
      active = false;
    };
  }, [supabaseReady, authUser, tripRole, syncStatus.familyCode, openSections.members]);

  const handleApproveJoinRequest = async (
    req: TripJoinRequest,
    role: MemberRole
  ) => {
    if (!syncStatus.familyCode || joinRequestBusyEmail) return;
    setJoinRequestBusyEmail(req.requesterEmail);
    setJoinRequestFeedback(null);
    try {
      const res = await approveJoinRequestRemote(
        syncStatus.familyCode,
        req.requesterEmail,
        role,
        lang,
        state.meta.title
      );
      if (res.ok) {
        setJoinRequests((prev) =>
          prev.filter(
            (r) => r.requesterEmail.toLowerCase() !== req.requesterEmail.toLowerCase()
          )
        );
        await refreshAccess();
        setJoinRequestFeedback(
          lang === 'fr'
            ? `${req.requesterName} (${req.requesterEmail}) a été ajouté(e) au voyage.`
            : `${req.requesterName} (${req.requesterEmail}) has been added to the trip.`
        );
      } else {
        setJoinRequestFeedback(
          res.error ||
            (lang === 'fr'
              ? 'Impossible d’accepter cette demande.'
              : 'Unable to approve this request.')
        );
      }
    } finally {
      setJoinRequestBusyEmail(null);
    }
  };

  const handleRejectJoinRequest = async (req: TripJoinRequest) => {
    if (!syncStatus.familyCode || joinRequestBusyEmail) return;
    setJoinRequestBusyEmail(req.requesterEmail);
    setJoinRequestFeedback(null);
    try {
      const res = await rejectJoinRequestRemote(
        syncStatus.familyCode,
        req.requesterEmail
      );
      if (res.ok) {
        setJoinRequests((prev) =>
          prev.filter(
            (r) => r.requesterEmail.toLowerCase() !== req.requesterEmail.toLowerCase()
          )
        );
      } else {
        setJoinRequestFeedback(
          res.error ||
            (lang === 'fr'
              ? 'Impossible de refuser cette demande.'
              : 'Unable to reject this request.')
        );
      }
    } finally {
      setJoinRequestBusyEmail(null);
    }
  };

  useEffect(() => {
    if (!pushSupported) return;
    let active = true;
    void getExistingPushSubscription().then((sub) => {
      if (!active) return;
      setPushEnabled(Boolean(sub));
      setPushPermission(getNotificationPermission());
    });
    return () => {
      active = false;
    };
  }, [pushSupported, authUser?.id]);

  const handleTogglePush = async () => {
    if (pushBusy) return;
    setPushError(null);
    setPushBusy(true);
    try {
      if (pushEnabled) {
        const endpoint = await unsubscribeFromWebPush();
        if (endpoint && supabaseReady) {
          await deletePushSubscriptionRemote(endpoint);
        }
        setPushEnabled(false);
      } else {
        if (!authUser) {
          setPushError(t.infos.notifNeedSignIn);
          return;
        }
        const sub = await subscribeToWebPush();
        if (supabaseReady) {
          await savePushSubscriptionRemote(authUser, sub);
        }
        setPushEnabled(true);
        setPushPermission(getNotificationPermission());
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setPushPermission(getNotificationPermission());
      if (msg === 'PERMISSION_DENIED') {
        setPushError(t.infos.notifBlockedHint);
      } else {
        setPushError(
          msg ||
            (lang === 'fr'
              ? 'Impossible de modifier les notifications.'
              : 'Unable to update notifications.')
        );
      }
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    if (!isDeveloperAccount || !openSections.developer || !supabaseReady || !authUser) {
      return;
    }
    let active = true;
    setLoadingPushUsers(true);
    void listRegisteredPushUsersRemote()
      .then((users) => {
        if (!active) return;
        setRegisteredPushUsers(users);
      })
      .finally(() => {
        if (active) setLoadingPushUsers(false);
      });
    return () => {
      active = false;
    };
  }, [isDeveloperAccount, openSections.developer, supabaseReady, authUser]);

  const handleTestPush = async () => {
    if (pushTestBusy || !authUser) return;
    setPushTestBusy(true);
    setPushTestStatus(null);
    const selfEmail = authUser.email?.trim().toLowerCase() ?? '';
    const chosenTarget = pushTestTargetEmail.trim().toLowerCase();
    const isSelfTarget = !chosenTarget || chosenTarget === selfEmail;
    try {
      if (isSelfTarget) {
        const localSub = await getExistingPushSubscription();
        if (!localSub) {
          setPushTestStatus({
            ok: false,
            message:
              lang === 'fr'
                ? 'Aucun abonnement Web Push actif sur cet appareil. Désactivez puis réactivez les notifications.'
                : 'No active Web Push subscription on this device. Toggle notifications off and back on.',
          });
          return;
        }
        if (supabaseReady) {
          await savePushSubscriptionRemote(authUser, localSub);
        }
      }
      const res = await sendTestPushNotificationRemote(
        lang,
        isSelfTarget ? undefined : chosenTarget
      );
      const targetLabel = res.targetEmail || chosenTarget || selfEmail;
      if (res.error) {
        setPushTestStatus({ ok: false, message: `Erreur : ${res.error}` });
      } else if (res.skipped) {
        setPushTestStatus({ ok: false, message: `Ignoré : ${res.skipped}` });
      } else if (res.sent > 0) {
        setPushTestStatus({
          ok: true,
          message:
            lang === 'fr'
              ? `✓ Notification test envoyée à ${targetLabel} (${res.sent}/${res.total} appareil${res.total > 1 ? 's' : ''}).`
              : `✓ Test notification sent to ${targetLabel} (${res.sent}/${res.total} device${res.total > 1 ? 's' : ''}).`,
        });
      } else {
        const detail =
          res.errors && res.errors.length > 0
            ? res.errors.join(' · ')
            : res.reason === 'no_subscriptions'
              ? lang === 'fr'
                ? 'aucun appareil abonné aux notifications pour ce compte'
                : 'no subscribed device for this account'
              : res.reason || 'aucun appareil joint';
        setPushTestStatus({
          ok: false,
          message:
            lang === 'fr'
              ? `Échec d’envoi à ${targetLabel} (0/${res.total}) : ${detail}`
              : `Send failed to ${targetLabel} (0/${res.total}): ${detail}`,
        });
      }
    } catch (err: unknown) {
      setPushTestStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur inconnue',
      });
    } finally {
      setPushTestBusy(false);
    }
  };

  useEffect(() => {
    setRateInput(String(sameCurrency ? 1 : state.rates.madPerGbp));
  }, [state.rates.madPerGbp, sameCurrency]);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalledPwa(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleTripCurrencyChange = (nextTrip: CurrencyCode) => {
    if (!canEdit) return;
    const nextRate = getApproxRate(nextTrip, homeCurrency);
    updateCurrencies({ tripCurrency: nextTrip, homeCurrency }, nextRate);
    setRateInput(String(nextRate));
  };

  const handleHomeCurrencyChange = (nextHome: CurrencyCode) => {
    if (!canEdit) return;
    const nextRate = getApproxRate(tripCurrency, nextHome);
    updateCurrencies({ tripCurrency, homeCurrency: nextHome }, nextRate);
    setRateInput(String(nextRate));
  };

  const handleRateInputChange = (raw: string) => {
    setRateInput(raw);
    const parsed = Number(raw.replace(',', '.'));
    if (!Number.isNaN(parsed) && parsed > 0) {
      updateCurrencies(state.currencies, parsed);
    }
  };

  const formattedRatePreview = activeRate.toLocaleString(locale, {
    maximumFractionDigits: activeRate < 1 ? 4 : 2,
  });

  const copyText = async (text: string, onSuccess: () => void) => {
    try {
      await navigator.clipboard.writeText(text);
      onSuccess();
    } catch {
      // Ignore
    }
  };

  const handleExportJson = () => {
    const content = exportTripJson();
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const slug = (syncStatus.familyCode || 'trip').toLowerCase();
    link.download = `${slug}-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = importTripJson(String(reader.result || ''));
      setImportFeedback(
        result.ok
          ? lang === 'fr'
            ? 'Sauvegarde importée.'
            : 'Backup imported.'
          : result.error || 'Import error.'
      );
      window.setTimeout(() => setImportFeedback(null), 4000);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleChecklistSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newCheckLabel.trim()) return;
    addChecklistItem(newCheckLabel, 'bagages' as ChecklistItem['category']);
    setNewCheckLabel('');
  };

  const handlePersonSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newPersonName.trim()) return;
    const parsedAge =
      newPersonAge.trim() !== '' ? Number(newPersonAge.trim()) : undefined;
    addPerson(
      newPersonName,
      typeof parsedAge === 'number' && !Number.isNaN(parsedAge) ? parsedAge : undefined
    );
    setNewPersonName('');
    setNewPersonAge('');
  };

  const commitPersonAge = (person: string) => {
    if (!canEdit) {
      setEditingAgePerson(null);
      return;
    }
    const raw = editingAgeValue.trim();
    if (raw === '') {
      updatePersonAge(person, undefined);
    } else {
      const parsed = Number(raw);
      if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 120) {
        updatePersonAge(person, parsed);
      }
    }
    setEditingAgePerson(null);
  };

  const handleExternalPersonSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newExternalPersonName.trim()) return;
    addExternalPerson(newExternalPersonName);
    setNewExternalPersonName('');
  };

  const handlePaymentSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newPaymentName.trim()) return;
    addPaymentMethod(newPaymentName, newPaymentOwner || undefined);
    setNewPaymentName('');
    setNewPaymentOwner('');
  };

  const startEditPayment = (method: string) => {
    setEditingPaymentMethod(method);
    setEditingPaymentDraft(method);
  };

  const commitRenamePayment = (oldName: string) => {
    const trimmed = editingPaymentDraft.trim();
    if (trimmed && trimmed !== oldName) {
      renamePaymentMethod(oldName, trimmed);
    }
    setEditingPaymentMethod(null);
    setEditingPaymentDraft('');
  };

  const handleAddNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || (!newNoteTitle.trim() && !newNoteContent.trim())) return;
    addPracticalNote({
      title: newNoteTitle.trim(),
      content: newNoteContent.trim(),
      mapsQuery: newNoteMaps.trim() || undefined,
    });
    setNewNoteTitle('');
    setNewNoteContent('');
    setNewNoteMaps('');
    setShowAddNoteForm(false);
  };

  const handleSaveEditNote = (e: FormEvent, noteId: string) => {
    e.preventDefault();
    if (!canEdit) return;
    updatePracticalNote(noteId, {
      title: editNoteTitle.trim() || 'Note',
      content: editNoteContent.trim(),
      mapsQuery: editNoteMaps.trim() || undefined,
    });
    setEditingNoteId(null);
  };

  const handleClaimTrip = async () => {
    setAccountFeedback(null);
    setAccountActionBusy(true);
    try {
      const res = await claimCurrentTrip();
      if (!res.ok) setAccountFeedback(res.error || 'Error');
    } finally {
      setAccountActionBusy(false);
    }
  };

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setAccountFeedback(null);
    setAccountActionBusy(true);
    try {
      const res = await inviteMember(inviteEmail, inviteRole);
      if (!res.ok) {
        setAccountFeedback(res.error || 'Error');
      } else {
        setInviteEmail('');
      }
    } finally {
      setAccountActionBusy(false);
    }
  };

  const handleDeleteTrip = async () => {
    setDeleteTripError(null);
    setDeleteTripBusy(true);
    try {
      const res = await deleteCurrentTrip();
      if (!res.ok) {
        setDeleteTripError(res.error || 'Error');
      } else {
        setConfirmDeleteTrip(false);
      }
    } finally {
      setDeleteTripBusy(false);
    }
  };

  const handleLeaveTrip = async () => {
    setAccountFeedback(null);
    setLeaveTripBusy(true);
    try {
      const res = await leaveCurrentTrip();
      if (!res.ok) {
        setAccountFeedback(res.error || 'Error');
      } else {
        setConfirmLeaveTrip(false);
      }
    } finally {
      setLeaveTripBusy(false);
    }
  };

  const adminCount = tripMembers.filter((m) => m.role === 'admin').length;
  const canLeaveTrip =
    Boolean(authUser) &&
    membersSqlReady &&
    (tripRole === 'editor' ||
      tripRole === 'viewer' ||
      (tripRole === 'admin' && adminCount > 1));

  const accountBadge = !authUser
    ? tripRole === 'none'
      ? t.auth.noAccessBadge
      : t.auth.signedOut
    : tripRole === 'admin'
      ? t.auth.adminRole
      : tripRole === 'editor'
        ? t.auth.editorRole
        : tripRole === 'viewer'
          ? t.auth.viewerRole
          : tripRole === 'none'
            ? t.auth.noAccessBadge
            : t.auth.unclaimedBadge;

  const languageBadge =
    langPref === 'auto'
      ? `${t.infos.languageAuto} · ${lang.toUpperCase()}`
      : langPref === 'fr'
        ? 'Français'
        : 'English';

  const checkedCount = state.checklist.filter((c) => c.checked).length;

  return (
    <section id="tab-panel-infos" className="space-y-6">
      {/* ================================================= */}
      {/* SECTION 1 : INFOS & PRÉPARATIFS                   */}
      {/* ================================================= */}
      <div className="space-y-3.5">
        <div className="pt-2">
          <span className="text-[11px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
            {isLondon
              ? t.infos.prepEyebrow
              : `${t.infos.practicalPrefix} · ${state.meta.destination}`}
          </span>
          <h2 className="font-editorial mt-1 text-[30px] font-normal leading-tight text-[#143B2B]">
            {t.infos.prepTitle}
          </h2>
        </div>

        {/* 1. Vols (tous les voyages) */}
        <div ref={flightsSectionRef}>
          <FlightsCard
            isOpen={openSections.flights}
            onToggle={() => toggleSection('flights')}
          />
        </div>

        {isLondon && (
          <>
            {/* 2. Appartement W1J 7SU */}
            <article className="ivy-card overflow-hidden rounded-2xl">
              <button
                type="button"
                id="infos-toggle-home"
                onClick={() => toggleSection('home')}
                className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <Home className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                    {t.infos.homeTitle}
                  </h3>
                </div>
                {openSections.home ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </button>

              {openSections.home && (
                <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5 text-[13px] font-light">
                  <p className="font-normal text-[#143B2B]">
                    {ACCOMMODATION_INFO.street}, {ACCOMMODATION_INFO.postcode}
                  </p>
                  <p className="text-[12.5px] leading-relaxed text-[#5F7067]">
                    {t.infos.homeTube}
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(ACCOMMODATION_INFO.fullAddress, () => {
                          setCopiedAddress(true);
                          window.setTimeout(() => setCopiedAddress(false), 1800);
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12px] font-normal text-[#143B2B]"
                    >
                      {copiedAddress ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                      )}
                      <span>{copiedAddress ? t.infos.copied : t.infos.copy}</span>
                    </button>

                    <a
                      href={ACCOMMODATION_INFO.mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-3.5 py-2 text-[12px] font-normal text-[#FAF8F4]"
                    >
                      <span>Maps</span>
                      <ExternalLink className="h-3.5 w-3.5 stroke-[1.5] text-[#D7BD8A]" />
                    </a>
                  </div>
                </div>
              )}
            </article>

            {/* 3. Mémo Tower Hamlets */}
            <article className="ivy-card overflow-hidden rounded-2xl">
              <button
                type="button"
                id="infos-toggle-th"
                onClick={() => toggleSection('th')}
                className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <Award className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                    {t.infos.thTitle}
                  </h3>
                </div>
                {openSections.th ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </button>

              {openSections.th && (
                <div className="space-y-2.5 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                  <p className="font-normal text-[#83662F]">
                    {TOWER_HAMLETS_MEMO.savingsSummary}
                  </p>
                  <ul className="space-y-1 text-[#143B2B]">
                    {TOWER_HAMLETS_MEMO.sites.map((s) => (
                      <li key={s}>• {s}</li>
                    ))}
                  </ul>
                  <p className="pt-1 text-[11px] font-normal uppercase tracking-wider text-[#143B2B]">
                    {t.infos.thDocsTitle}
                  </p>
                  <ul className="space-y-1">
                    {TOWER_HAMLETS_MEMO.requiredDocs.map((doc) => (
                      <li key={doc}>— {doc}</li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          </>
        )}

        {/* Notes pratiques (always editable: shown inline for custom trips, collapsible for London) */}
        {isLondon ? (
          <article className="ivy-card overflow-hidden rounded-2xl">
            <button
              type="button"
              id="infos-toggle-notes"
              onClick={() => toggleSection('notes')}
              className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                  {t.infos.practicalNotesTitle}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-light tabular-nums text-[#5F7067]">
                  {state.practicalNotes.length}
                </span>
                {openSections.notes ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </div>
            </button>

            {openSections.notes && (
              <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
                {state.practicalNotes.length === 0 ? (
                  <p className="leading-relaxed">{t.infos.practicalNotesEmpty}</p>
                ) : (
                  <div className="space-y-2.5">
                    {state.practicalNotes.map((note) => (
                      <div
                        key={note.id}
                        className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-normal text-[#143B2B]">{note.title}</p>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => deletePracticalNote(note.id)}
                              aria-label={t.delete}
                              className="p-0.5 text-[#5F7067]/60 hover:text-[#7C2D36]"
                            >
                              <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                            </button>
                          )}
                        </div>
                        {note.content && (
                          <p className="mt-1 whitespace-pre-line leading-relaxed text-[#5F7067]">
                            {note.content}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canEdit && (
                  <form onSubmit={handleAddNoteSubmit} className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={newNoteTitle}
                      onChange={(e) => setNewNoteTitle(e.target.value)}
                      placeholder={t.infos.noteTitlePlaceholder}
                      className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={newNoteContent}
                      onChange={(e) => setNewNoteContent(e.target.value)}
                      placeholder={t.infos.noteContentPlaceholder}
                      className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-3.5 py-2 text-[12px] font-normal text-[#FAF8F4]"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[1.6] text-[#D7BD8A]" />
                      <span>{t.infos.addPracticalNoteBtn}</span>
                    </button>
                  </form>
                )}
              </div>
            )}
          </article>
        ) : (
          <div id="custom-practical-notes" className="space-y-3">
            {state.practicalNotes.length === 0 ? (
              <div className="ivy-card rounded-2xl px-4 py-4 text-[12.5px] font-light text-[#5F7067]">
                {t.infos.practicalNotesEmpty}
              </div>
            ) : (
              state.practicalNotes.map((note) => {
                const isEditing = editingNoteId === note.id;
                return (
                  <article
                    key={note.id}
                    id={`practical-note-${note.id}`}
                    className="ivy-card rounded-2xl px-4 py-3.5"
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => handleSaveEditNote(e, note.id)}
                        className="space-y-2.5 text-[12.5px]"
                      >
                        <input
                          type="text"
                          value={editNoteTitle}
                          onChange={(e) => setEditNoteTitle(e.target.value)}
                          placeholder={t.infos.noteTitlePlaceholder}
                          className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                        />
                        <textarea
                          rows={3}
                          value={editNoteContent}
                          onChange={(e) => setEditNoteContent(e.target.value)}
                          placeholder={t.infos.noteContentPlaceholder}
                          className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editNoteMaps}
                          onChange={(e) => setEditNoteMaps(e.target.value)}
                          placeholder={t.infos.noteMapsPlaceholder}
                          className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="rounded-xl border border-[#ECE7DE] bg-white px-3 py-1.5 text-[12px] font-light text-[#5F7067]"
                          >
                            {t.cancel}
                          </button>
                          <button
                            type="submit"
                            className="rounded-xl bg-[#143B2B] px-3.5 py-1.5 text-[12px] font-normal text-[#FAF8F4]"
                          >
                            {t.save}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 stroke-[1.5] text-[#B39258]" />
                            <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                              {note.title}
                            </h3>
                          </div>
                          {canEdit && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(note.id);
                                  setEditNoteTitle(note.title);
                                  setEditNoteContent(note.content);
                                  setEditNoteMaps(note.mapsQuery ?? '');
                                }}
                                aria-label={t.edit}
                                className="p-1 text-[#5F7067]/70 hover:text-[#143B2B]"
                              >
                                <Pencil className="h-3.5 w-3.5 stroke-[1.5]" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deletePracticalNote(note.id)}
                                aria-label={t.delete}
                                className="p-1 text-[#5F7067]/60 hover:text-[#7C2D36]"
                              >
                                <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                              </button>
                            </div>
                          )}
                        </div>
                        {note.content && (
                          <p className="mt-2 whitespace-pre-line text-[13px] font-light leading-relaxed text-[#5F7067]">
                            {note.content}
                          </p>
                        )}
                        {note.mapsQuery && (
                          <div className="mt-3">
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                                note.mapsQuery
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-1.5 text-[11.5px] font-normal text-[#143B2B] hover:border-[#B39258]"
                            >
                              <MapPin className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                              <span>{t.openMaps}</span>
                              <ExternalLink className="h-3 w-3 stroke-[1.5] text-[#B39258]" />
                            </a>
                          </div>
                        )}
                      </>
                    )}
                  </article>
                );
              })
            )}

            {canEdit &&
              (showAddNoteForm ? (
                <form
                  onSubmit={handleAddNoteSubmit}
                  className="ivy-card space-y-2.5 rounded-2xl p-4 text-[12.5px]"
                >
                  <input
                    id="new-practical-note-title"
                    type="text"
                    required
                    value={newNoteTitle}
                    onChange={(e) => setNewNoteTitle(e.target.value)}
                    placeholder={t.infos.noteTitlePlaceholder}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <textarea
                    id="new-practical-note-content"
                    rows={3}
                    value={newNoteContent}
                    onChange={(e) => setNewNoteContent(e.target.value)}
                    placeholder={t.infos.noteContentPlaceholder}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newNoteMaps}
                    onChange={(e) => setNewNoteMaps(e.target.value)}
                    placeholder={t.infos.noteMapsPlaceholder}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddNoteForm(false)}
                      className="rounded-xl border border-[#ECE7DE] bg-white px-3 py-1.5 text-[12px] font-light text-[#5F7067]"
                    >
                      {t.cancel}
                    </button>
                    <button
                      id="save-practical-note-btn"
                      type="submit"
                      className="rounded-xl bg-[#143B2B] px-3.5 py-1.5 text-[12px] font-normal text-[#FAF8F4]"
                    >
                      {t.add}
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  id="add-practical-note-btn"
                  onClick={() => setShowAddNoteForm(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#D8CEBC] bg-white/60 py-3 text-[12.5px] font-normal text-[#143B2B] transition hover:border-[#B39258] hover:bg-white"
                >
                  <Plus className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  <span>{t.infos.addPracticalNoteBtn}</span>
                </button>
              ))}
          </div>
        )}

        {/* Check-list pré-départ */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-checklist"
            onClick={() => toggleSection('checklist')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
              {t.infos.checklistTitle}
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] font-light tabular-nums text-[#5F7067]">
                {checkedCount}/{state.checklist.length}
              </span>
              {openSections.checklist ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.checklist && (
            <div className="border-t border-[#F2EDE4] px-4 py-3">
              <ul className="divide-y divide-[#F2EDE4]">
                {state.checklist.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => toggleChecklistItem(item.id)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left disabled:cursor-default"
                    >
                      {item.checked ? (
                        <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#143B2B]" />
                      ) : (
                        <Square className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.4] text-[#B39258]" />
                      )}
                      <span
                        className={`text-[13px] font-light leading-snug text-[#143B2B] ${
                          item.checked ? 'line-through opacity-50' : ''
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => deleteChecklistItem(item.id)}
                        aria-label={t.delete}
                        className="p-0.5 text-[#5F7067]/50 hover:text-[#7C2D36]"
                      >
                        <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>

              {canEdit && (
                <form onSubmit={handleChecklistSubmit} className="mt-2.5 flex gap-2">
                  <input
                    type="text"
                    value={newCheckLabel}
                    onChange={(e) => setNewCheckLabel(e.target.value)}
                    placeholder={t.infos.checklistPlaceholder}
                    className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label={t.add}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#FAF8F4]"
                  >
                    <Plus className="h-4 w-4 stroke-[1.6]" />
                  </button>
                </form>
              )}
            </div>
          )}
        </article>

        {/* Liste de courses */}
        {(() => {
          const groceries = state.groceries ?? [];
          const groceriesCheckedCount = groceries.filter((g) => g.checked).length;
          const groceryCategoryLabel = (cat: GroceryCategory): string => {
            const labels: Record<GroceryCategory, { fr: string; en: string }> = {
              petit_dej: { fr: 'Petit-déj', en: 'Breakfast' },
              repas: { fr: 'Repas', en: 'Meals' },
              gouter: { fr: 'Goûters', en: 'Snacks' },
              boissons: { fr: 'Boissons', en: 'Drinks' },
              maison: { fr: 'Maison', en: 'Essentials' },
            };
            return labels[cat]?.[lang] ?? labels.repas[lang];
          };

          const handleGrocerySubmit = (e: FormEvent) => {
            e.preventDefault();
            if (!newGroceryLabel.trim()) return;
            addGroceryItem(newGroceryLabel.trim(), newGroceryCategory);
            setNewGroceryLabel('');
          };

          return (
            <article className="ivy-card overflow-hidden rounded-2xl">
              <button
                type="button"
                id="infos-toggle-groceries"
                onClick={() => toggleSection('groceries')}
                className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <ShoppingCart className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                    {lang === 'fr' ? 'Liste de courses' : 'Grocery list'}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] font-light tabular-nums text-[#5F7067]">
                    {groceriesCheckedCount}/{groceries.length}
                  </span>
                  {openSections.groceries ? (
                    <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  )}
                </div>
              </button>

              {openSections.groceries && (
                <div className="border-t border-[#F2EDE4] px-4 py-3">
                  {groceries.length === 0 ? (
                    <p className="py-2 text-[12.5px] font-light italic text-[#5F7067]/80">
                      {lang === 'fr'
                        ? 'Aucun article pour le moment.'
                        : 'No grocery items yet.'}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F2EDE4]">
                      {groceries.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-2 py-2.5"
                        >
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => toggleGroceryItem(item.id)}
                            className="flex min-w-0 flex-1 items-start gap-2.5 text-left disabled:cursor-default"
                          >
                            {item.checked ? (
                              <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#143B2B]" />
                            ) : (
                              <Square className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.4] text-[#B39258]" />
                            )}
                            <div className="min-w-0 flex-1">
                              <span
                                className={`text-[13px] font-light leading-snug text-[#143B2B] ${
                                  item.checked ? 'line-through opacity-50' : ''
                                }`}
                              >
                                {item.label}
                              </span>
                              <span className="ml-2 inline-block rounded-full bg-[#F4F0E8] px-2 py-0.5 text-[10px] font-normal text-[#5F7067]">
                                {groceryCategoryLabel(item.category)}
                              </span>
                            </div>
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => deleteGroceryItem(item.id)}
                              aria-label={t.delete}
                              className="p-0.5 text-[#5F7067]/50 hover:text-[#7C2D36]"
                            >
                              <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {canEdit && (
                    <form
                      onSubmit={handleGrocerySubmit}
                      className="mt-2.5 space-y-2"
                    >
                      <div className="flex flex-wrap gap-1">
                        {(
                          [
                            'petit_dej',
                            'repas',
                            'gouter',
                            'boissons',
                            'maison',
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setNewGroceryCategory(cat)}
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] transition ${
                              newGroceryCategory === cat
                                ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-white text-[#5F7067]'
                            }`}
                          >
                            {groceryCategoryLabel(cat)}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newGroceryLabel}
                          onChange={(e) => setNewGroceryLabel(e.target.value)}
                          placeholder={
                            lang === 'fr'
                              ? 'Ajouter un article (ex. Lait, Pain, Fruits…)'
                              : 'Add an item (e.g. Milk, Bread, Fruit…)'
                          }
                          className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label={t.add}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#FAF8F4]"
                        >
                          <Plus className="h-4 w-4 stroke-[1.6]" />
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </article>
          );
        })()}
      </div>

      {/* ================================================= */}
      {/* SECTION 2 : RÉGLAGES DU VOYAGE                    */}
      {/* ================================================= */}
      <div id="infos-section-trip-settings" className="space-y-3.5 pt-2">
        <div>
          <span className="text-[11px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
            {t.infos.tripSettingsEyebrow}
          </span>
          <h2 className="font-editorial mt-1 text-[28px] font-normal leading-tight text-[#143B2B]">
            {t.infos.tripSettingsTitle}
          </h2>
        </div>

        {/* 0. Identité du voyage */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-details"
            onClick={() => toggleSection('details')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Pencil className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {t.infos.tripDetailsTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="max-w-[110px] truncate text-[11px] font-light text-[#5F7067]">
                {state.meta.destination}
              </span>
              {openSections.details ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.details && (
            <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
              <p className="leading-relaxed">{t.infos.tripDetailsDesc}</p>
              <div>
                <label
                  htmlFor="trip-meta-title-input"
                  className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                >
                  {t.infos.tripTitleLabel}
                </label>
                <input
                  id="trip-meta-title-input"
                  type="text"
                  disabled={!canEdit}
                  value={state.meta.title}
                  onChange={(e) => updateTripMeta({ title: e.target.value })}
                  className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="trip-meta-dest-input"
                  className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                >
                  {t.infos.tripDestLabel}
                </label>
                <input
                  id="trip-meta-dest-input"
                  type="text"
                  disabled={!canEdit}
                  value={state.meta.destination}
                  onChange={(e) =>
                    updateTripMeta({ destination: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:opacity-60"
                />
              </div>

              {/* Dates du voyage */}
              {(() => {
                const datesChanged =
                  Boolean(draftStartDate) &&
                  Boolean(draftEndDate) &&
                  draftStartDate <= draftEndDate &&
                  (draftStartDate !== state.meta.startDate ||
                    draftEndDate !== state.meta.endDate);
                const previewNewDays =
                  draftStartDate && draftEndDate && draftStartDate <= draftEndDate
                    ? buildTripDays(draftStartDate, draftEndDate, state.meta.destination)
                    : [];
                const existingIds = new Set(state.days.map((d) => d.id));
                const nextIds = new Set(previewNewDays.map((d) => d.id));
                const addedDaysCount = previewNewDays.filter(
                  (d) => !existingIds.has(d.id)
                ).length;
                const removedDaysCount = state.days.filter(
                  (d) => !nextIds.has(d.id)
                ).length;
                const removedStepsCount = state.steps.filter(
                  (s) => !nextIds.has(s.dayId)
                ).length;

                const existingFlights = state.flights ?? [];
                const hasExistingFlights = existingFlights.length > 0;

                const handleConfirmDateChange = async (regenerate: boolean) => {
                  setDatesError(null);
                  setDatesApplying(regenerate ? 'ai' : 'keep');
                  const applyFlights = hasExistingFlights && shouldUpdateFlights;
                  const res = await updateTripDates(draftStartDate, draftEndDate, {
                    regeneratePlanning: regenerate,
                    updateFlightDates: applyFlights,
                  });
                  setDatesApplying('none');
                  if (!res.ok) {
                    setDatesError(
                      res.error ??
                        (lang === 'fr'
                          ? 'Erreur lors de la mise à jour des dates.'
                          : 'Error updating trip dates.')
                    );
                    return;
                  }
                  setDatesConfirmOpen(false);
                  if (applyFlights) {
                    setOpenSections((prev) => ({ ...prev, flights: true }));
                    window.setTimeout(() => {
                      flightsSectionRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                    }, 120);
                  }
                  setDatesSuccessMsg(
                    regenerate
                      ? lang === 'fr'
                        ? applyFlights
                          ? 'Dates mises à jour, nouveau planning IA généré et dates de vols ajustées.'
                          : 'Dates mises à jour et nouveau planning IA généré.'
                        : applyFlights
                          ? 'Dates updated, new AI itinerary generated, and flight dates adjusted.'
                          : 'Dates updated and new AI itinerary generated.'
                      : lang === 'fr'
                        ? applyFlights
                          ? 'Dates mises à jour et dates de vols ajustées (vérifiez vos vols ci-dessus).'
                          : 'Dates mises à jour (nouveaux jours ajoutés, anciens jours retirés).'
                        : applyFlights
                          ? 'Dates updated and flight dates adjusted (review your flights above).'
                          : 'Dates updated (new days added, old days removed).'
                  );
                  window.setTimeout(() => setDatesSuccessMsg(null), 5000);
                };

                return (
                  <div className="space-y-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        <CalendarDays className="h-3.5 w-3.5 text-[#B39258]" />
                        {lang === 'fr' ? 'Dates du voyage' : 'Trip dates'}
                      </span>
                      {previewNewDays.length > 0 && (
                        <span className="text-[11px] font-light tabular-nums text-[#8F7038]">
                          {previewNewDays.length}{' '}
                          {lang === 'fr'
                            ? previewNewDays.length > 1
                              ? 'jours'
                              : 'jour'
                            : previewNewDays.length > 1
                              ? 'days'
                              : 'day'}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="trip-meta-start-date"
                          className="mb-1 block text-[10.5px] font-light text-[#5F7067]"
                        >
                          {lang === 'fr' ? 'Début' : 'Start'}
                        </label>
                        <input
                          id="trip-meta-start-date"
                          type="date"
                          disabled={!canEdit}
                          value={draftStartDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftStartDate(val);
                            if (val && draftEndDate && val > draftEndDate) {
                              setDraftEndDate(val);
                            }
                            setDatesError(null);
                          }}
                          className="w-full rounded-xl border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12px] font-normal tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="trip-meta-end-date"
                          className="mb-1 block text-[10.5px] font-light text-[#5F7067]"
                        >
                          {lang === 'fr' ? 'Fin' : 'End'}
                        </label>
                        <input
                          id="trip-meta-end-date"
                          type="date"
                          disabled={!canEdit}
                          min={draftStartDate || undefined}
                          value={draftEndDate}
                          onChange={(e) => {
                            setDraftEndDate(e.target.value);
                            setDatesError(null);
                          }}
                          className="w-full rounded-xl border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12px] font-normal tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:opacity-60"
                        />
                      </div>
                    </div>

                    {datesChanged && canEdit && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDraftStartDate(state.meta.startDate);
                            setDraftEndDate(state.meta.endDate);
                            setDatesError(null);
                          }}
                          className="rounded-xl border border-[#ECE7DE] bg-white px-3 py-1.5 text-[11.5px] font-light text-[#5F7067]"
                        >
                          {t.cancel}
                        </button>
                        <button
                          type="button"
                          id="apply-trip-dates-btn"
                          onClick={() => {
                            setDatesError(null);
                            setShouldUpdateFlights(hasExistingFlights);
                            setDatesConfirmOpen(true);
                          }}
                          className="rounded-xl bg-[#143B2B] px-3.5 py-1.5 text-[11.5px] font-medium text-[#FAF8F4]"
                        >
                          {lang === 'fr'
                            ? 'Appliquer les dates'
                            : 'Apply new dates'}
                        </button>
                      </div>
                    )}

                    {datesSuccessMsg && (
                      <p className="text-[11.5px] font-normal text-[#143B2B]">
                        ✓ {datesSuccessMsg}
                      </p>
                    )}

                    {datesConfirmOpen &&
                      createPortal(
                        <div
                          role="dialog"
                          aria-modal="true"
                          className="fixed inset-0 z-[75] flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
                        >
                          <div className="w-full max-w-md overflow-hidden rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] shadow-xl sm:rounded-3xl">
                            <div className="flex items-center justify-between border-b border-[#ECE7DE] px-5 pt-4 pb-3">
                              <div className="flex items-center gap-2">
                                <CalendarDays className="h-4.5 w-4.5 text-[#B39258]" />
                                <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
                                  {lang === 'fr'
                                    ? 'Nouvelles dates du voyage'
                                    : 'New trip dates'}
                                </h3>
                              </div>
                              <button
                                type="button"
                                disabled={datesApplying !== 'none'}
                                onClick={() => setDatesConfirmOpen(false)}
                                aria-label="Close"
                                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B] disabled:opacity-40"
                              >
                                <X className="h-4 w-4 stroke-[1.5]" />
                              </button>
                            </div>

                            <div className="space-y-3.5 px-5 py-4 text-[13px] font-light text-[#5F7067]">
                              <div className="rounded-2xl border border-[#ECE7DE] bg-white p-3.5 space-y-1.5">
                                <p className="text-[12.5px] font-medium text-[#143B2B] tabular-nums">
                                  {draftStartDate.split('-').reverse().join('/')} →{' '}
                                  {draftEndDate.split('-').reverse().join('/')} (
                                  {previewNewDays.length}{' '}
                                  {lang === 'fr'
                                    ? previewNewDays.length > 1
                                      ? 'jours'
                                      : 'jour'
                                    : previewNewDays.length > 1
                                      ? 'days'
                                      : 'day'}
                                  )
                                </p>
                                <div className="flex flex-wrap gap-1.5 text-[11px]">
                                  {addedDaysCount > 0 && (
                                    <span className="rounded-full bg-[#EEF5F1] px-2.5 py-0.5 text-[#143B2B]">
                                      +{addedDaysCount}{' '}
                                      {lang === 'fr'
                                        ? addedDaysCount > 1
                                          ? 'nouveaux jours'
                                          : 'nouveau jour'
                                        : addedDaysCount > 1
                                          ? 'new days'
                                          : 'new day'}
                                    </span>
                                  )}
                                  {removedDaysCount > 0 && (
                                    <span className="rounded-full bg-[#FCF5F5] px-2.5 py-0.5 text-[#7C2D36]">
                                      -{removedDaysCount}{' '}
                                      {lang === 'fr'
                                        ? removedDaysCount > 1
                                          ? 'anciens jours'
                                          : 'ancien jour'
                                        : removedDaysCount > 1
                                          ? 'old days'
                                          : 'old day'}
                                      {removedStepsCount > 0
                                        ? ` (${removedStepsCount} ${
                                            lang === 'fr'
                                              ? removedStepsCount > 1
                                                ? 'étapes'
                                                : 'étape'
                                              : removedStepsCount > 1
                                                ? 'steps'
                                                : 'step'
                                          })`
                                        : ''}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {hasExistingFlights && (
                                <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#B39258]/40 bg-[#F8F3E9]/70 p-3">
                                  <input
                                    type="checkbox"
                                    checked={shouldUpdateFlights}
                                    disabled={datesApplying !== 'none'}
                                    onChange={(e) =>
                                      setShouldUpdateFlights(e.target.checked)
                                    }
                                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#143B2B]"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#143B2B]">
                                      <Plane className="h-3.5 w-3.5 shrink-0 text-[#B39258]" />
                                      <span>
                                        {lang === 'fr'
                                          ? `Mettre à jour vos vols (${existingFlights.length})`
                                          : `Update your flights (${existingFlights.length})`}
                                      </span>
                                    </p>
                                    <p className="mt-0.5 text-[11px] font-light leading-snug text-[#5F7067]">
                                      {lang === 'fr'
                                        ? `Ajuste les dates Aller/Retour (${existingFlights
                                            .map((f) => f.flightNumber)
                                            .filter(Boolean)
                                            .join(', ')}) et ouvre Infos → Vols pour vérifier les horaires ou rechercher de nouveaux vols.`
                                        : `Adjusts outbound/return dates (${existingFlights
                                            .map((f) => f.flightNumber)
                                            .filter(Boolean)
                                            .join(', ')}) and opens Info → Flights to verify times or search new flights.`}
                                    </p>
                                  </div>
                                </label>
                              )}

                              <p className="leading-relaxed text-[#143B2B]">
                                {lang === 'fr'
                                  ? 'Souhaitez-vous générer un nouveau planning complet adapté à ces nouvelles dates ?'
                                  : 'Would you like to generate a brand-new AI itinerary for these updated dates?'}
                              </p>

                              {datesError && (
                                <p className="rounded-xl border border-[#7C2D36]/25 bg-[#FCF5F5] px-3 py-2 text-[12px] text-[#7C2D36]">
                                  {datesError}
                                </p>
                              )}

                              <div className="space-y-2 pt-1">
                                <button
                                  type="button"
                                  disabled={datesApplying !== 'none'}
                                  onClick={() => void handleConfirmDateChange(true)}
                                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#143B2B] px-4 py-3 text-[13px] font-medium text-[#FAF8F4] disabled:opacity-60"
                                >
                                  {datesApplying === 'ai' ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-4 w-4 text-[#D7BD8A]" />
                                  )}
                                  <span>
                                    {datesApplying === 'ai'
                                      ? lang === 'fr'
                                        ? 'Création du nouveau planning…'
                                        : 'Generating new itinerary…'
                                      : lang === 'fr'
                                        ? 'Oui, créer un nouveau planning'
                                        : 'Yes, create a new itinerary'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={datesApplying !== 'none'}
                                  onClick={() => void handleConfirmDateChange(false)}
                                  className="flex w-full flex-col items-center justify-center rounded-2xl border border-[#ECE7DE] bg-white px-4 py-2.5 text-center transition hover:border-[#B39258] disabled:opacity-60"
                                >
                                  <span className="text-[13px] font-medium text-[#143B2B]">
                                    {lang === 'fr'
                                      ? 'Non, garder mon planning actuel'
                                      : 'No, keep my current itinerary'}
                                  </span>
                                  <span className="mt-0.5 text-[11px] font-light text-[#5F7067]">
                                    {lang === 'fr'
                                      ? 'Ajoute les nouveaux jours vides et retire les anciens jours'
                                      : 'Adds new empty days and removes old days'}
                                  </span>
                                </button>
                              </div>
                            </div>

                            <div className="border-t border-[#ECE7DE] px-5 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] text-right">
                              <button
                                type="button"
                                disabled={datesApplying !== 'none'}
                                onClick={() => setDatesConfirmOpen(false)}
                                className="rounded-xl px-3.5 py-1.5 text-[12px] font-light text-[#5F7067] disabled:opacity-40"
                              >
                                {t.cancel}
                              </button>
                            </div>
                          </div>
                        </div>,
                        document.body
                      )}
                  </div>
                );
              })()}

              <div>
                <label
                  htmlFor="trip-meta-subtitle-input"
                  className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                >
                  {t.infos.tripSubtitleLabel}
                </label>
                <input
                  id="trip-meta-subtitle-input"
                  type="text"
                  disabled={!canEdit}
                  value={state.meta.subtitle}
                  onChange={(e) => updateTripMeta({ subtitle: e.target.value })}
                  className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          )}
        </article>

        {/* 1. Devises du voyage */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-currencies"
            onClick={() => toggleSection('currencies')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Coins className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {t.infos.currenciesTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-light tabular-nums text-[#5F7067]">
                {tripCurrency} · {homeCurrency}
              </span>
              {openSections.currencies ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.currencies && (
            <div className="space-y-3.5 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
              <p className="leading-relaxed">{t.infos.currenciesDesc}</p>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="trip-currency-select"
                    className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                  >
                    {t.infos.tripCurrencyLabel}
                  </label>
                  <select
                    id="trip-currency-select"
                    value={tripCurrency}
                    disabled={!canEdit}
                    onChange={(e) =>
                      handleTripCurrencyChange(e.target.value as CurrencyCode)
                    }
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {CURRENCY_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.symbol === opt.code
                          ? `${opt.code} — ${lang === 'fr' ? opt.labelFr : opt.labelEn}`
                          : `${opt.code} (${opt.symbol}) — ${
                              lang === 'fr' ? opt.labelFr : opt.labelEn
                            }`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="home-currency-select"
                    className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                  >
                    {t.infos.homeCurrencyLabel}
                  </label>
                  <select
                    id="home-currency-select"
                    value={homeCurrency}
                    disabled={!canEdit}
                    onChange={(e) =>
                      handleHomeCurrencyChange(e.target.value as CurrencyCode)
                    }
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {CURRENCY_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.symbol === opt.code
                          ? `${opt.code} — ${lang === 'fr' ? opt.labelFr : opt.labelEn}`
                          : `${opt.code} (${opt.symbol}) — ${
                              lang === 'fr' ? opt.labelFr : opt.labelEn
                            }`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="trip-exchange-rate-input"
                      className="text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                    >
                      {t.infos.exchangeRateLabel}
                    </label>
                    <input
                      id="trip-exchange-rate-input"
                      type="number"
                      step="any"
                      min="0.0001"
                      value={rateInput}
                      disabled={!canEdit || sameCurrency}
                      onChange={(e) => handleRateInputChange(e.target.value)}
                      className="w-24 rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-1.5 text-right text-[13px] font-normal tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>
                  <p
                    id="trip-exchange-rate-preview"
                    className="mt-1.5 text-[11.5px] font-normal tabular-nums text-[#83662F]"
                  >
                    1 {getCurrencyChipLabel(tripCurrency)} = {formattedRatePreview}{' '}
                    {homeCurrency}
                  </p>
                </div>
              </div>
            </div>
          )}
        </article>

        {/* 2. Voyageurs */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-people"
            onClick={() => toggleSection('people')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Users className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {t.infos.peopleTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] font-light tabular-nums text-[#5F7067]">
                {state.people.length}
              </span>
              {openSections.people ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.people && (
            <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5">
              <p className="text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                {t.infos.peopleDesc}
              </p>

              <div className="flex flex-wrap gap-2">
                {state.people.map((person) => {
                  const age = state.travelerAges?.[person];
                  const isEditingThisAge = editingAgePerson === person;
                  return (
                    <span
                      key={person}
                      className={`inline-flex items-center gap-1.5 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] py-1 pl-3 text-[12.5px] font-normal text-[#143B2B] ${
                        canEdit ? 'pr-2' : 'pr-3'
                      }`}
                    >
                      <span>{person}</span>
                      {isEditingThisAge ? (
                        <input
                          type="number"
                          min={0}
                          max={120}
                          autoFocus
                          value={editingAgeValue}
                          onChange={(e) => setEditingAgeValue(e.target.value)}
                          onBlur={() => commitPersonAge(person)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitPersonAge(person);
                            } else if (e.key === 'Escape') {
                              setEditingAgePerson(null);
                            }
                          }}
                          placeholder={t.infos.peopleAgePlaceholder}
                          className="w-12 rounded-full border border-[#B39258] bg-white px-2 py-0.5 text-center text-[11px] font-normal tabular-nums text-[#143B2B] focus:outline-none"
                        />
                      ) : typeof age === 'number' ? (
                        canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAgePerson(person);
                              setEditingAgeValue(String(age));
                            }}
                            className="rounded-full bg-[#EFE9DD] px-2 py-0.5 text-[11px] font-normal tabular-nums text-[#7A5E2B] hover:bg-[#E7DEC9]"
                          >
                            {age} {t.infos.peopleYearsUnit}
                          </button>
                        ) : (
                          <span className="rounded-full bg-[#EFE9DD] px-2 py-0.5 text-[11px] font-normal tabular-nums text-[#7A5E2B]">
                            {age} {t.infos.peopleYearsUnit}
                          </span>
                        )
                      ) : (
                        canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAgePerson(person);
                              setEditingAgeValue('');
                            }}
                            className="rounded-full border border-dashed border-[#D6CEBF] px-2 py-0.5 text-[10.5px] font-light text-[#5F7067] hover:border-[#B39258] hover:text-[#143B2B]"
                          >
                            {t.infos.peopleSetAge}
                          </button>
                        )
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => removePerson(person)}
                          aria-label={`Remove ${person}`}
                          className="rounded-full p-0.5 text-[#5F7067]/70 hover:text-[#7C2D36]"
                        >
                          <Trash2 className="h-3 w-3 stroke-[1.5]" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>

              {canEdit && (
                <form onSubmit={handlePersonSubmit} className="flex gap-2 pt-1">
                  <input
                    id="new-person-input"
                    type="text"
                    value={newPersonName}
                    onChange={(e) => setNewPersonName(e.target.value)}
                    placeholder={t.infos.peoplePlaceholder}
                    className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <input
                    id="new-person-age-input"
                    type="number"
                    min={0}
                    max={120}
                    value={newPersonAge}
                    onChange={(e) => setNewPersonAge(e.target.value)}
                    placeholder={t.infos.peopleAgePlaceholder}
                    className="w-18 shrink-0 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-center text-[12.5px] font-light tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <button
                    id="add-person-submit"
                    type="submit"
                    aria-label={t.add}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#FAF8F4]"
                  >
                    <Plus className="h-4 w-4 stroke-[1.6]" />
                  </button>
                </form>
              )}

              {/* Non-travelers (gifts / treats) */}
              <div className="space-y-2.5 border-t border-[#F2EDE4] pt-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8F7038]">
                    {lang === 'fr'
                      ? 'Personnes hors voyage'
                      : 'Non-travelers'}
                  </p>
                  <p className="mt-0.5 text-[11.5px] font-light text-[#5F7067]">
                    {lang === 'fr'
                      ? 'Pour leur assigner des cadeaux ou des dépenses offertes sans les compter dans le voyage.'
                      : 'Assign gifts or treats to people not joining the trip.'}
                  </p>
                </div>

                {(state.externalPeople ?? []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(state.externalPeople ?? []).map((person) => (
                      <span
                        key={person}
                        className={`inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#D8CEBC] bg-[#FAF8F4] py-1 pl-3 text-[12px] font-normal text-[#143B2B] ${
                          canEdit ? 'pr-1.5' : 'pr-3'
                        }`}
                      >
                        <span>{person}</span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => removeExternalPerson(person)}
                            aria-label={`Remove ${person}`}
                            className="rounded-full p-0.5 text-[#5F7067]/70 hover:text-[#7C2D36]"
                          >
                            <Trash2 className="h-3 w-3 stroke-[1.5]" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {canEdit && (
                  <form onSubmit={handleExternalPersonSubmit} className="flex gap-2">
                    <input
                      id="new-external-person-input"
                      type="text"
                      value={newExternalPersonName}
                      onChange={(e) => setNewExternalPersonName(e.target.value)}
                      placeholder={
                        lang === 'fr'
                          ? 'Ex. Mamie, Tonton Karim...'
                          : 'E.g. Grandma, Uncle Sam...'
                      }
                      className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                    <button
                      id="add-external-person-submit"
                      type="submit"
                      aria-label={t.add}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#143B2B]/20 bg-[#FAF8F4] text-[#143B2B] hover:bg-[#EFECE4]"
                    >
                      <Plus className="h-4 w-4 stroke-[1.6]" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </article>

        {/* 3. Moyens de paiement */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-payments"
            onClick={() => toggleSection('payments')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {t.infos.paymentsTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] font-light tabular-nums text-[#5F7067]">
                {state.paymentMethods.length}
              </span>
              {openSections.payments ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.payments && (
            <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5">
              <p className="text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                {t.infos.paymentsDesc}
              </p>

              <div className="space-y-2">
                {state.paymentMethods.map((method) => {
                  const owner = state.paymentMethodOwners?.[method] ?? '';
                  const isEditing = editingPaymentMethod === method;
                  const travelerOptions = state.people.filter(
                    (p) =>
                      p.trim().toLowerCase() !== 'famille' &&
                      p.trim().toLowerCase() !== 'tous' &&
                      p.trim().toLowerCase() !== 'everyone'
                  );
                  const externalOptions = state.externalPeople ?? [];
                  return (
                    <div
                      key={method}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] text-[#143B2B]"
                    >
                      {isEditing ? (
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={editingPaymentDraft}
                            onChange={(e) => setEditingPaymentDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRenamePayment(method);
                              } else if (e.key === 'Escape') {
                                setEditingPaymentMethod(null);
                              }
                            }}
                            className="min-w-0 flex-1 rounded-lg border border-[#143B2B] bg-white px-2.5 py-1 text-[12.5px] font-normal text-[#143B2B] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitRenamePayment(method)}
                            aria-label={t.save}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#143B2B] text-[#FAF8F4]"
                          >
                            <Check className="h-3.5 w-3.5 stroke-[2]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPaymentMethod(null)}
                            aria-label={t.cancel}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#ECE7DE] bg-white text-[#5F7067]"
                          >
                            <X className="h-3.5 w-3.5 stroke-[1.6]" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="min-w-0 flex-1 truncate font-normal text-[#143B2B]">
                            {method}
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {canEdit ? (
                              <select
                                aria-label={
                                  lang === 'fr'
                                    ? `Personne associée à ${method}`
                                    : `Owner for ${method}`
                                }
                                value={owner}
                                onChange={(e) =>
                                  setPaymentMethodOwner(method, e.target.value || undefined)
                                }
                                className="max-w-[110px] truncate rounded-lg border border-[#ECE7DE] bg-white px-2 py-1 text-[11px] font-light text-[#5F7067] focus:border-[#143B2B] focus:outline-none"
                              >
                                <option value="">
                                  {lang === 'fr' ? 'Personne…' : 'Person…'}
                                </option>
                                {travelerOptions.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                                {externalOptions.length > 0 && (
                                  <optgroup
                                    label={lang === 'fr' ? 'Hors voyage' : 'Non-travelers'}
                                  >
                                    {externalOptions.map((p) => (
                                      <option key={`ext-${p}`} value={p}>
                                        {p}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </select>
                            ) : (
                              owner && (
                                <span className="rounded-full bg-[#F5F1E8] px-2 py-0.5 text-[11px] font-light text-[#5F7067]">
                                  {owner}
                                </span>
                              )
                            )}
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditPayment(method)}
                                  aria-label={
                                    lang === 'fr'
                                      ? `Renommer ${method}`
                                      : `Rename ${method}`
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5F7067]/80 hover:bg-white hover:text-[#143B2B]"
                                >
                                  <Pencil className="h-3.5 w-3.5 stroke-[1.5]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removePaymentMethod(method)}
                                  aria-label={`Remove ${method}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5F7067]/70 hover:bg-white hover:text-[#7C2D36]"
                                >
                                  <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              {canEdit && (
                <form onSubmit={handlePaymentSubmit} className="flex items-center gap-2 pt-1">
                  <input
                    id="new-payment-input"
                    type="text"
                    value={newPaymentName}
                    onChange={(e) => setNewPaymentName(e.target.value)}
                    placeholder={t.infos.paymentsPlaceholder}
                    className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  <select
                    id="new-payment-owner"
                    aria-label={lang === 'fr' ? 'Personne associée' : 'Assigned person'}
                    value={newPaymentOwner}
                    onChange={(e) => setNewPaymentOwner(e.target.value)}
                    className="max-w-[105px] shrink-0 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2 py-2 text-[12px] font-light text-[#5F7067] focus:border-[#143B2B] focus:outline-none"
                  >
                    <option value="">{lang === 'fr' ? 'Personne…' : 'Person…'}</option>
                    {state.people
                      .filter(
                        (p) =>
                          p.trim().toLowerCase() !== 'famille' &&
                          p.trim().toLowerCase() !== 'tous' &&
                          p.trim().toLowerCase() !== 'everyone'
                      )
                      .map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    {(state.externalPeople ?? []).length > 0 && (
                      <optgroup label={lang === 'fr' ? 'Hors voyage' : 'Non-travelers'}>
                        {(state.externalPeople ?? []).map((p) => (
                          <option key={`new-ext-${p}`} value={p}>
                            {p}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <button
                    id="add-payment-submit"
                    type="submit"
                    aria-label={t.add}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#FAF8F4]"
                  >
                    <Plus className="h-4 w-4 stroke-[1.6]" />
                  </button>
                </form>
              )}
            </div>
          )}
        </article>

        {/* 4. Accès & Membres (rôles & permissions de ce voyage) */}
        {supabaseReady && (
          <article className="ivy-card overflow-hidden rounded-2xl">
            <button
              type="button"
              id="infos-toggle-members"
              onClick={() => toggleSection('members')}
              className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <Shield className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                  {t.auth.membersSectionTitle}
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                {tripRole === 'admin' && joinRequests.length > 0 && (
                  <span
                    id="infos-members-pending-badge"
                    className="rounded-full bg-[#B39258] px-2 py-0.5 text-[10px] font-medium text-white"
                  >
                    {joinRequests.length}{' '}
                    {lang === 'fr'
                      ? joinRequests.length > 1
                        ? 'demandes'
                        : 'demande'
                      : joinRequests.length > 1
                        ? 'requests'
                        : 'request'}
                  </span>
                )}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-normal ${
                    tripRole === 'admin'
                      ? 'bg-[#143B2B] text-[#FAF8F4]'
                      : tripRole === 'editor'
                        ? 'border border-[#B39258]/50 bg-[#F8F3E9] text-[#143B2B]'
                        : tripRole === 'viewer'
                          ? 'bg-[#F8F3E9] text-[#83662F]'
                          : 'text-[#5F7067]'
                  }`}
                >
                  {accountBadge}
                </span>
                {openSections.members ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </div>
            </button>

            {openSections.members && (
              <div className="space-y-3.5 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
                {!authUser ? (
                  <>
                    <p className="leading-relaxed">
                      {tripRole === 'none'
                        ? t.auth.noAccessDesc
                        : t.auth.accountDescSignedOut}
                    </p>
                    <button
                      type="button"
                      id="infos-members-login-btn"
                      onClick={() => setAccountModalOpen(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#143B2B] py-2.5 text-[12.5px] font-normal text-[#FAF8F4]"
                    >
                      <LogIn className="h-3.5 w-3.5 text-[#D7BD8A]" />
                      <span>{t.auth.signInBtn}</span>
                    </button>
                  </>
                ) : (
                  <>
                    {/* Trip code for joining / sharing */}
                    {membersSqlReady && tripRole !== 'none' && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-[10.5px] font-normal uppercase tracking-wider text-[#8F7038]">
                            {t.infos.tripCodeLabel}
                          </p>
                          <p
                            id="trip-code-value"
                            className="truncate text-[12.5px] font-medium uppercase tracking-wider text-[#143B2B]"
                          >
                            {syncStatus.familyCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          id="copy-trip-code-btn"
                          onClick={() =>
                            void copyText(syncStatus.familyCode, () => {
                              setCopiedTripCode(true);
                              window.setTimeout(() => setCopiedTripCode(false), 1800);
                            })
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-1.5 text-[11px] font-normal text-[#143B2B]"
                        >
                          {copiedTripCode ? (
                            <Check className="h-3 w-3 text-[#143B2B]" />
                          ) : (
                            <Copy className="h-3 w-3 stroke-[1.5] text-[#B39258]" />
                          )}
                          <span>{copiedTripCode ? t.infos.copied : t.infos.copy}</span>
                        </button>
                      </div>
                    )}

                    {/* Case 1: Option A SQL migration not executed yet */}
                    {!membersSqlReady && (
                      <div className="space-y-2 rounded-xl border border-[#E2D6BE] bg-[#F8F3E9] p-3 text-[#143B2B]">
                        <p className="text-[12px] font-medium">{t.auth.sqlPendingTitle}</p>
                        <p className="text-[11.5px] font-light leading-relaxed text-[#5F7067]">
                          {t.auth.sqlPendingDesc}
                        </p>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(SUPABASE_AUTH_SQL_SNIPPET, () => {
                                setCopiedAuthSql(true);
                                window.setTimeout(() => setCopiedAuthSql(false), 2000);
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#143B2B] px-3 py-1.5 text-[11.5px] font-normal text-[#FAF8F4]"
                          >
                            {copiedAuthSql ? (
                              <Check className="h-3.5 w-3.5 text-[#D7BD8A]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 text-[#D7BD8A]" />
                            )}
                            <span>
                              {copiedAuthSql ? t.infos.copied : t.auth.copyAuthSql}
                            </span>
                          </button>
                          <a
                            href={SUPABASE_SQL_EDITOR_URL}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8CEBC] bg-white px-3 py-1.5 text-[11.5px] font-normal text-[#143B2B]"
                          >
                            <span>{t.auth.openSqlEditor}</span>
                            <ExternalLink className="h-3 w-3 text-[#B39258]" />
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Case 2: SQL ready, trip unclaimed */}
                    {membersSqlReady && tripRole === 'unclaimed' && (
                      <div className="space-y-2 rounded-xl border border-[#E2D6BE] bg-[#F8F3E9] p-3">
                        <p className="text-[12px] font-medium text-[#143B2B]">
                          {t.auth.claimTripTitle}
                        </p>
                        <p className="text-[11.5px] font-light leading-relaxed text-[#5F7067]">
                          {t.auth.claimTripDesc}
                        </p>
                        <button
                          type="button"
                          id="claim-trip-btn"
                          disabled={accountActionBusy}
                          onClick={() => void handleClaimTrip()}
                          className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#143B2B] py-2 text-[12px] font-normal text-[#FAF8F4] disabled:opacity-50"
                        >
                          <Shield className="h-3.5 w-3.5 text-[#D7BD8A]" />
                          <span>{t.auth.claimTripBtn}</span>
                        </button>
                      </div>
                    )}

                    {/* Case 3: Trip protected, signed-in user not invited */}
                    {membersSqlReady && tripRole === 'none' && (
                      <p className="rounded-xl bg-[#FCF5F5] px-3 py-2.5 text-[12px] text-[#7C2D36]">
                        {t.auth.noAccessDesc}
                      </p>
                    )}

                    {/* Case 4: Read-only viewer */}
                    {membersSqlReady && tripRole === 'viewer' && (
                      <p className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5 text-[12px] leading-relaxed text-[#5F7067]">
                        {t.auth.viewerAccessNote}
                      </p>
                    )}

                    {/* Case 5a: Editor info note (can edit trip, cannot manage users) */}
                    {membersSqlReady && tripRole === 'editor' && (
                      <div className="space-y-2.5">
                        <p className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5 text-[12px] leading-relaxed text-[#5F7067]">
                          {t.auth.editorAccessNote}
                        </p>
                        {tripMembers.length > 0 && (
                          <ul className="divide-y divide-[#F2EDE4] rounded-xl border border-[#ECE7DE] bg-[#FDFCF9] px-3">
                            {tripMembers.map((member) => (
                              <li
                                key={member.id}
                                className="flex items-center justify-between gap-2 py-2"
                              >
                                <span className="truncate text-[12px] font-normal text-[#143B2B]">
                                  {member.email}
                                </span>
                                <span className="shrink-0 text-[11px] font-light text-[#83662F]">
                                  {member.role === 'admin'
                                    ? t.auth.adminRole
                                    : member.role === 'editor'
                                      ? t.auth.editorRole
                                      : t.auth.viewerRole}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* Case 5b: Admin management panel */}
                    {membersSqlReady && tripRole === 'admin' && (
                      <div className="space-y-3">
                        {/* Pending access requests from users who entered the trip code */}
                        {joinRequests.length > 0 && (
                          <div
                            id="infos-join-requests-card"
                            className="space-y-2 rounded-xl border border-[#E2D6BE] bg-[#F8F3E9] p-3"
                          >
                            <p className="text-[11px] font-medium uppercase tracking-wider text-[#8F7038]">
                              {lang === 'fr'
                                ? `Demandes d’accès en attente (${joinRequests.length})`
                                : `Pending access requests (${joinRequests.length})`}
                            </p>
                            <ul className="space-y-2">
                              {joinRequests.map((req) => {
                                const isBusy =
                                  joinRequestBusyEmail === req.requesterEmail;
                                return (
                                  <li
                                    key={req.id}
                                    className="space-y-2 rounded-xl border border-[#ECE7DE] bg-white p-2.5"
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate text-[12.5px] font-medium text-[#143B2B]">
                                        {req.requesterName}
                                      </p>
                                      <p className="truncate text-[11px] font-light text-[#5F7067]">
                                        {req.requesterEmail}
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={Boolean(joinRequestBusyEmail)}
                                        onClick={() =>
                                          void handleApproveJoinRequest(req, 'viewer')
                                        }
                                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#143B2B] px-2.5 py-1.5 text-[11px] font-normal text-[#FAF8F4] transition hover:bg-[#1E543E] disabled:opacity-50"
                                      >
                                        {isBusy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Check className="h-3 w-3 text-[#D7BD8A]" />
                                        )}
                                        <span>
                                          {lang === 'fr' ? 'Lecteur' : 'Viewer'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(joinRequestBusyEmail)}
                                        onClick={() =>
                                          void handleApproveJoinRequest(req, 'editor')
                                        }
                                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#143B2B]/25 bg-[#EDF5F0] px-2.5 py-1.5 text-[11px] font-normal text-[#143B2B] transition hover:border-[#143B2B] disabled:opacity-50"
                                      >
                                        <Check className="h-3 w-3 text-[#143B2B]" />
                                        <span>
                                          {lang === 'fr' ? 'Éditeur' : 'Editor'}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(joinRequestBusyEmail)}
                                        onClick={() => void handleRejectJoinRequest(req)}
                                        aria-label={lang === 'fr' ? 'Refuser' : 'Reject'}
                                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#EBD6D8] bg-[#FCF5F5] px-2.5 py-1.5 text-[11px] font-normal text-[#7C2D36] transition hover:border-[#7C2D36]/50 disabled:opacity-50"
                                      >
                                        <X className="h-3 w-3" />
                                        <span>
                                          {lang === 'fr' ? 'Refuser' : 'Reject'}
                                        </span>
                                      </button>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}

                        {joinRequestFeedback && (
                          <p className="rounded-xl border border-[#C6DFD2] bg-[#EDF5F0] px-3 py-2 text-[11.5px] font-light text-[#143B2B]">
                            {joinRequestFeedback}
                          </p>
                        )}

                        <p className="text-[11px] font-normal uppercase tracking-wider text-[#8F7038]">
                          {t.auth.membersHeading} ({tripMembers.length})
                        </p>

                        {(() => {
                          const roleRank: Record<MemberRole, number> = {
                            admin: 0,
                            editor: 1,
                            viewer: 2,
                          };
                          const sorted = [...tripMembers].sort((a, b) => {
                            const diff = roleRank[a.role] - roleRank[b.role];
                            return diff !== 0 ? diff : a.email.localeCompare(b.email);
                          });
                          const teamMembers = sorted.filter((m) => m.role !== 'viewer');
                          const viewerMembers = sorted.filter((m) => m.role === 'viewer');

                          const renderMemberRow = (member: (typeof tripMembers)[number]) => {
                            const emailNorm = member.email.trim().toLowerCase();
                            const initial = (emailNorm[0] || '?').toUpperCase();
                            const isActive = Boolean(member.userId);
                            const budgetHidden =
                              member.role !== 'admin' &&
                              ((state.hiddenBudgetEmails ?? []).some(
                                (e) => e.trim().toLowerCase() === emailNorm
                              ) ||
                                (member.role === 'viewer' &&
                                  Boolean(state.hideBudgetForViewers)));
                            const roleBadge =
                              member.role === 'admin'
                                ? {
                                    label: t.auth.adminRole,
                                    cls: 'bg-[#143B2B] text-[#FAF8F4]',
                                  }
                                : member.role === 'editor'
                                  ? {
                                      label: t.auth.editorRole,
                                      cls: 'border border-[#B39258]/50 bg-[#F8F3E9] text-[#143B2B]',
                                    }
                                  : {
                                      label: lang === 'fr' ? 'Lecteur' : 'Viewer',
                                      cls: 'bg-[#F3EFE7] text-[#5F7067]',
                                    };

                            return (
                              <li key={member.id}>
                                <button
                                  type="button"
                                  id={`member-row-${member.id}`}
                                  onClick={() => setSelectedMemberId(member.id)}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-[#FAF8F4] active:bg-[#F5F1E8]"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[11px] font-medium text-[#143B2B]"
                                  >
                                    {initial}
                                    <span
                                      title={
                                        isActive
                                          ? t.auth.activeStatus
                                          : t.auth.pendingStatus
                                      }
                                      className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-[1.5px] ring-white ${
                                        isActive ? 'bg-[#2D7A53]' : 'bg-[#D4A853]'
                                      }`}
                                    />
                                  </span>

                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[12.5px] font-normal leading-snug text-[#143B2B]">
                                      {member.email}
                                    </p>
                                    <p className="text-[10px] font-light text-[#5F7067]">
                                      {isActive
                                        ? t.auth.activeStatus
                                        : t.auth.pendingStatus}
                                    </p>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {budgetHidden && (
                                      <span
                                        title={
                                          lang === 'fr'
                                            ? 'Budget masqué'
                                            : 'Budget hidden'
                                        }
                                        className="flex h-5 w-5 items-center justify-center rounded-full bg-[#FCF5F5] text-[#7C2D36]"
                                      >
                                        <EyeOff className="h-3 w-3 stroke-[1.8]" />
                                      </span>
                                    )}
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${roleBadge.cls}`}
                                    >
                                      {roleBadge.label}
                                    </span>
                                    <ChevronRight className="h-3.5 w-3.5 text-[#B39258]/70" />
                                  </div>
                                </button>
                              </li>
                            );
                          };

                          return (
                            <div className="space-y-3">
                              {teamMembers.length > 0 && (
                                <div className="space-y-1">
                                  {viewerMembers.length > 0 && (
                                    <p className="px-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5F7067]">
                                      {lang === 'fr'
                                        ? 'Admin & Éditeurs'
                                        : 'Admin & Editors'}{' '}
                                      · {teamMembers.length}
                                    </p>
                                  )}
                                  <ul className="divide-y divide-[#F2EDE4] overflow-hidden rounded-xl border border-[#ECE7DE] bg-white">
                                    {teamMembers.map(renderMemberRow)}
                                  </ul>
                                </div>
                              )}

                              {viewerMembers.length > 0 && (
                                <div className="space-y-1">
                                  <p className="px-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5F7067]">
                                    {lang === 'fr' ? 'Lecteurs' : 'Viewers'} ·{' '}
                                    {viewerMembers.length}
                                  </p>
                                  <ul className="divide-y divide-[#F2EDE4] overflow-hidden rounded-xl border border-[#ECE7DE] bg-white">
                                    {viewerMembers.map(renderMemberRow)}
                                  </ul>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Invite new member */}
                        <form
                          onSubmit={(e) => void handleInviteSubmit(e)}
                          className="space-y-2"
                        >
                          <div className="flex gap-1.5">
                            <input
                              id="invite-member-email"
                              type="email"
                              required
                              value={inviteEmail}
                              onChange={(e) => setInviteEmail(e.target.value)}
                              placeholder={t.auth.invitePlaceholder}
                              className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                            />
                            <select
                              id="invite-member-role"
                              value={inviteRole}
                              onChange={(e) =>
                                setInviteRole(e.target.value as MemberRole)
                              }
                              className="rounded-xl border border-[#ECE7DE] bg-white px-2 py-2 text-[11.5px] font-normal text-[#143B2B]"
                            >
                              <option value="viewer">{t.auth.viewerRole}</option>
                              <option value="editor">{t.auth.editorRole}</option>
                              <option value="admin">{t.auth.adminRole}</option>
                            </select>
                            <button
                              id="invite-member-submit"
                              type="submit"
                              disabled={accountActionBusy}
                              aria-label={t.auth.inviteBtn}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#FAF8F4] disabled:opacity-50"
                            >
                              <Plus className="h-4 w-4 stroke-[1.6]" />
                            </button>
                          </div>
                        </form>

                        {/* Hide Budget for viewers option */}
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="text-[12px] font-normal text-[#143B2B]">
                              {t.auth.hideBudgetToggle}
                            </p>
                            <p className="text-[11px] font-light text-[#5F7067]">
                              {t.auth.hideBudgetDesc}
                            </p>
                          </div>
                          <input
                            id="hide-budget-viewers-checkbox"
                            type="checkbox"
                            checked={Boolean(state.hideBudgetForViewers)}
                            onChange={(e) =>
                              setHideBudgetForViewers(e.target.checked)
                            }
                            className="h-4 w-4 accent-[#143B2B]"
                          />
                        </label>
                      </div>
                    )}
                  </>
                )}

                {/* Preview read-only mode toggle (available to editors & unclaimed trips) */}
                {tripRole !== 'viewer' && tripRole !== 'none' && (
                  <div className="flex items-center justify-between gap-3 border-t border-[#F2EDE4] pt-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[12px] font-normal text-[#143B2B]">
                        <Eye className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                        <span>{t.auth.previewReadOnly}</span>
                      </p>
                      <p className="text-[11px] font-light text-[#5F7067]">
                        {t.auth.previewReadOnlyDesc}
                      </p>
                    </div>
                    <button
                      type="button"
                      id="toggle-readonly-preview-btn"
                      onClick={() => setPreviewReadOnly(!previewReadOnly)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        previewReadOnly
                          ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                          : 'border-[#ECE7DE] bg-white text-[#143B2B]'
                      }`}
                    >
                      {previewReadOnly ? 'ON' : 'OFF'}
                    </button>
                  </div>
                )}

                {canLeaveTrip && (
                  <div className="border-t border-[#F2EDE4] pt-3">
                    {confirmLeaveTrip ? (
                      <div
                        id="leave-trip-confirm-box"
                        className="space-y-2.5 rounded-xl border border-[#E8CFD2] bg-[#FCF5F5] p-3"
                      >
                        <p className="text-[12px] font-light leading-relaxed text-[#7C2D36]">
                          {t.infos.leaveTripWarning}
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={leaveTripBusy}
                            onClick={() => setConfirmLeaveTrip(false)}
                            className="rounded-lg border border-[#ECE7DE] bg-white px-3 py-1.5 text-[11.5px] font-light text-[#5F7067]"
                          >
                            {t.cancel}
                          </button>
                          <button
                            type="button"
                            id="confirm-leave-trip-btn"
                            disabled={leaveTripBusy}
                            onClick={() => void handleLeaveTrip()}
                            className="rounded-lg bg-[#7C2D36] px-3 py-1.5 text-[11.5px] font-normal text-white disabled:opacity-50"
                          >
                            {leaveTripBusy ? '...' : t.infos.leaveTripConfirmBtn}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-light text-[#5F7067]">
                          {t.infos.leaveTripLabel}
                        </span>
                        <button
                          type="button"
                          id="leave-trip-btn"
                          onClick={() => {
                            setAccountFeedback(null);
                            setConfirmLeaveTrip(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-[11.5px] font-normal text-[#7C2D36]"
                        >
                          <LogOut className="h-3.5 w-3.5 stroke-[1.5]" />
                          <span>{t.infos.leaveTripBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {accountFeedback && (
                  <p className="rounded-xl bg-[#FCF5F5] px-3 py-2 text-[11.5px] text-[#7C2D36]">
                    {accountFeedback}
                  </p>
                )}
              </div>
            )}
          </article>
        )}

        {/* 4bis. Souvenir, PDF & Archive */}
        <article className="ivy-card space-y-3 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {lang === 'fr' ? 'Souvenir & Archive' : 'Souvenir & Archive'}
              </h3>
            </div>
            <button
              type="button"
              id="infos-open-recap-btn"
              onClick={() => setRecapOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#143B2B] px-3 py-1.5 text-[11.5px] font-medium text-[#FAF8F4] transition hover:bg-[#1E543E]"
            >
              <span>{lang === 'fr' ? 'Bilan & PDF' : 'Recap & PDF'}</span>
            </button>
          </div>

          {canToggleArchive && (
            <div className="flex items-center justify-between gap-3 border-t border-[#F2EDE4] pt-3">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#143B2B]">
                  <Archive className="h-3.5 w-3.5 text-[#B39258]" />
                  <span>
                    {lang === 'fr'
                      ? 'Mode Archive (lecture seule)'
                      : 'Archive mode (read-only)'}
                  </span>
                </p>
                <p className="mt-0.5 text-[11.5px] font-light text-[#5F7067]">
                  {lang === 'fr'
                    ? 'Verrouille le séjour en mode souvenir pour éviter toute modification accidentelle.'
                    : 'Locks the trip in souvenir mode to prevent accidental changes.'}
                </p>
              </div>
              <button
                type="button"
                id="infos-archive-toggle-btn"
                onClick={() => setTripArchived(!isArchived)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition ${
                  isArchived
                    ? 'bg-[#143B2B] text-[#FAF8F4]'
                    : 'border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:border-[#B39258]'
                }`}
              >
                {isArchived ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
        </article>

        {/* 5. Sauvegarde (Admin uniquement) */}
        {canEdit && (tripRole === 'admin' || tripRole === 'unclaimed') && (
          <article className="ivy-card overflow-hidden rounded-2xl">
            <button
              type="button"
              id="infos-toggle-share"
              onClick={() => toggleSection('share')}
              className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <Download className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                  {t.infos.shareTitle}
                </h3>
              </div>
              {openSections.share ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </button>

            {openSections.share && (
              <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5">
                <p className="text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                  {t.infos.backupDesc}
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    id="backup-export-json-btn"
                    onClick={handleExportJson}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] py-2.5 text-[12px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
                  >
                    <Download className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                    <span>{t.infos.exportJson}</span>
                  </button>
                  <button
                    type="button"
                    id="backup-import-json-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-white py-2.5 text-[12px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
                  >
                    <Upload className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                    <span>{t.infos.importJson}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>

                {importFeedback && (
                  <p className="text-[12px] font-light text-[#143B2B]">
                    {importFeedback}
                  </p>
                )}

                <div className="flex items-center justify-between border-t border-[#F2EDE4] pt-2.5">
                  <span className="text-[11.5px] font-light text-[#5F7067]">
                    {t.infos.resetLabel}
                  </span>
                  {confirmReset ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="text-[11.5px] font-light text-[#5F7067]"
                      >
                        {t.cancel}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resetTripState();
                          setConfirmReset(false);
                        }}
                        className="rounded-lg bg-[#7C2D36] px-2.5 py-1 text-[11px] font-normal text-white"
                      >
                        {t.infos.confirm}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-light text-[#7C2D36]"
                    >
                      <RotateCcw className="h-3 w-3 stroke-[1.5]" />
                      <span>{t.infos.resetBtn}</span>
                    </button>
                  )}
                </div>

                <div className="border-t border-[#F2EDE4] pt-2.5">
                  {confirmDeleteTrip ? (
                    <div
                      id="delete-trip-confirm-box"
                      className="space-y-2.5 rounded-xl border border-[#E8CFD2] bg-[#FCF5F5] p-3"
                    >
                      <p className="text-[12px] font-light leading-relaxed text-[#7C2D36]">
                        {t.infos.deleteTripWarning}
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={deleteTripBusy}
                          onClick={() => {
                            setConfirmDeleteTrip(false);
                            setDeleteTripError(null);
                          }}
                          className="rounded-lg border border-[#ECE7DE] bg-white px-3 py-1.5 text-[11.5px] font-light text-[#5F7067]"
                        >
                          {t.cancel}
                        </button>
                        <button
                          type="button"
                          id="confirm-delete-trip-btn"
                          disabled={deleteTripBusy}
                          onClick={() => void handleDeleteTrip()}
                          className="rounded-lg bg-[#7C2D36] px-3 py-1.5 text-[11.5px] font-normal text-white disabled:opacity-50"
                        >
                          {deleteTripBusy ? '...' : t.infos.deleteTripConfirmBtn}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-light text-[#5F7067]">
                        {t.infos.deleteTripLabel}
                      </span>
                      <button
                        type="button"
                        id="delete-trip-btn"
                        onClick={() => {
                          setDeleteTripError(null);
                          setConfirmDeleteTrip(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11.5px] font-normal text-[#7C2D36]"
                      >
                        <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                        <span>{t.infos.deleteTripBtn}</span>
                      </button>
                    </div>
                  )}

                  {deleteTripError && (
                    <p
                      id="delete-trip-error"
                      className="mt-2 rounded-xl bg-[#FCF5F5] px-3 py-2 text-[11.5px] text-[#7C2D36]"
                    >
                      {deleteTripError}
                    </p>
                  )}
                </div>
              </div>
            )}
          </article>
        )}
      </div>

      {/* ================================================= */}
      {/* SECTION 3 : RÉGLAGES DE L'APPLICATION             */}
      {/* ================================================= */}
      <div id="infos-section-app-settings" className="space-y-3.5 pt-2">
        <div>
          <span className="text-[11px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
            {t.infos.appSettingsEyebrow}
          </span>
          <h2 className="font-editorial mt-1 text-[28px] font-normal leading-tight text-[#143B2B]">
            {t.infos.appSettingsTitle}
          </h2>
        </div>

        {/* 1. Mon compte (statut global de connexion) */}
        {supabaseReady && (
          <article className="ivy-card overflow-hidden rounded-2xl">
            <button
              type="button"
              id="infos-toggle-account"
              onClick={() => toggleSection('account')}
              className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <User className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                  {t.auth.accountTitle}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-normal ${
                    authUser
                      ? 'bg-[#143B2B] text-[#FAF8F4]'
                      : 'text-[#5F7067]'
                  }`}
                >
                  {authUser ? t.auth.connectedStatus : t.auth.disconnectedStatus}
                </span>
                {openSections.account ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </div>
            </button>

            {openSections.account && (
              <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
                {!authUser ? (
                  <>
                    <p className="leading-relaxed">
                      {t.auth.myAccountDescSignedOut}
                    </p>
                    <button
                      type="button"
                      id="infos-open-login-btn"
                      onClick={() => setAccountModalOpen(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#143B2B] py-2.5 text-[12.5px] font-normal text-[#FAF8F4]"
                    >
                      <LogIn className="h-3.5 w-3.5 text-[#D7BD8A]" />
                      <span>{t.auth.signInBtn}</span>
                    </button>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-normal text-[#143B2B]">
                        {authUser.email}
                      </p>
                      <p className="text-[11px] font-light text-[#83662F]">
                        {t.auth.connectedStatus}
                      </p>
                    </div>
                    <button
                      type="button"
                      id="infos-signout-btn"
                      onClick={() => void signOut()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-1.5 text-[11px] font-normal text-[#143B2B]"
                    >
                      <LogOut className="h-3 w-3 stroke-[1.5] text-[#B39258]" />
                      <span>{t.auth.signOutBtn}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </article>
        )}

        {/* 2. Langue de l'application (Auto / Français / English) */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-language"
            onClick={() => toggleSection('language')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Globe className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {t.infos.languageTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span
                id="infos-language-badge"
                className="text-[11px] font-light text-[#5F7067]"
              >
                {languageBadge}
              </span>
              {openSections.language ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.language && (
            <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
              <div
                role="group"
                aria-label={t.infos.languageTitle}
                className="grid grid-cols-3 gap-1 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] p-1"
              >
                {(
                  [
                    { value: 'auto', label: t.infos.languageAuto },
                    { value: 'fr', label: 'Français' },
                    { value: 'en', label: 'English' },
                  ] as { value: LanguagePreference; label: string }[]
                ).map((opt) => {
                  const active = langPref === opt.value;
                  return (
                    <button
                      key={opt.value}
                      id={`lang-pref-${opt.value}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLangPref(opt.value)}
                      className={`rounded-lg px-2 py-2 text-[12px] transition ${
                        active
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'bg-transparent font-light text-[#5F7067] hover:bg-[#ECE7DE]/60 hover:text-[#143B2B]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 text-[11.5px] font-light leading-relaxed text-[#5F7067]">
                {langPref === 'auto' && (
                  <p id="lang-detected-hint" className="text-[#83662F]">
                    {t.infos.languageDetectedPrefix}{' '}
                    <span className="font-normal text-[#143B2B]">
                      {detectedDeviceLang === 'fr' ? 'Français' : 'English'}
                    </span>
                    .
                  </p>
                )}
                <p>{t.infos.languageContentNote}</p>
              </div>
            </div>
          )}
        </article>

        {/* 3. Notifications (Web Push invitations) */}
        {supabaseReady && (
          <article className="ivy-card overflow-hidden rounded-2xl">
            <button
              type="button"
              id="infos-toggle-notifications"
              onClick={() => toggleSection('notifications')}
              className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                  {t.infos.notifTitle}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span
                  id="infos-notif-badge"
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-normal ${
                    pushEnabled
                      ? 'bg-[#143B2B] text-[#FAF8F4]'
                      : pushPermission === 'denied'
                        ? 'bg-[#FCF5F5] text-[#7C2D36]'
                        : 'text-[#5F7067]'
                  }`}
                >
                  {pushEnabled
                    ? t.infos.notifEnabled
                    : pushPermission === 'denied'
                      ? t.infos.notifBlocked
                      : t.infos.notifDisabled}
                </span>
                {openSections.notifications ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </div>
            </button>

            {openSections.notifications && (
              <div className="space-y-3 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                <p>{t.infos.notifDesc}</p>

                {iosNeedsInstallForPush ? (
                  <p className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5 text-[12px] text-[#83662F]">
                    {t.infos.notifIosHint}
                  </p>
                ) : !pushSupported || !isVapidConfigured() ? (
                  <p className="text-[12px] text-[#5F7067]">
                    {t.infos.notifUnsupported}
                  </p>
                ) : !authUser ? (
                  <p className="text-[12px] text-[#5F7067]">
                    {t.infos.notifNeedSignIn}
                  </p>
                ) : pushPermission === 'denied' ? (
                  <p className="rounded-xl bg-[#FCF5F5] px-3 py-2.5 text-[12px] text-[#7C2D36]">
                    {t.infos.notifBlockedHint}
                  </p>
                ) : (
                  <button
                    type="button"
                    id="infos-toggle-push-btn"
                    disabled={pushBusy}
                    onClick={() => void handleTogglePush()}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[12.5px] font-normal transition disabled:opacity-50 ${
                      pushEnabled
                        ? 'border border-[#ECE7DE] bg-white text-[#143B2B] hover:border-[#B39258]'
                        : 'bg-[#143B2B] text-[#FAF8F4]'
                    }`}
                  >
                    <Bell className="h-3.5 w-3.5 stroke-[1.6] text-[#D7BD8A]" />
                    <span>
                      {pushBusy
                        ? '...'
                        : pushEnabled
                          ? t.infos.notifDisableBtn
                          : t.infos.notifEnableBtn}
                    </span>
                  </button>
                )}

                {pushError && (
                  <p
                    id="infos-push-error"
                    className="rounded-xl bg-[#FCF5F5] px-3 py-2 text-[11.5px] text-[#7C2D36]"
                  >
                    {pushError}
                  </p>
                )}
              </div>
            )}
          </article>
        )}

        {/* 4. Installer l'application (adaptatif iOS / Android / Desktop / Installée) */}
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            id="infos-toggle-pwa"
            onClick={() => toggleSection('pwa')}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                {isInstalledPwa
                  ? t.infos.pwaTitleInstalled
                  : devicePlatform === 'iphone'
                    ? t.infos.pwaTitleIos
                    : devicePlatform === 'ipad'
                      ? t.infos.pwaTitleIpad
                      : devicePlatform === 'android'
                        ? t.infos.pwaTitleAndroid
                        : t.infos.pwaTitle}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {isInstalledPwa && (
                <span className="inline-flex items-center gap-1 text-[11px] font-light text-[#5F7067]">
                  <Check className="h-3.5 w-3.5 stroke-[1.7] text-[#143B2B]" />
                  <span>{t.infos.pwaInstalledBadge}</span>
                </span>
              )}
              {openSections.pwa ? (
                <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              ) : (
                <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              )}
            </div>
          </button>

          {openSections.pwa && (
            <div className="space-y-2.5 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
              {isInstalledPwa ? (
                <p>{t.infos.pwaInstalledGuide}</p>
              ) : (
                <>
                  {installPrompt && (
                    <button
                      type="button"
                      onClick={() => {
                        void installPrompt.prompt();
                        setInstallPrompt(null);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#143B2B] py-2.5 text-[12.5px] font-normal text-[#FAF8F4]"
                    >
                      {t.infos.pwaInstallBtn}
                    </button>
                  )}
                  {devicePlatform === 'iphone' || devicePlatform === 'ipad' ? (
                    <p>{t.infos.pwaGuideIos}</p>
                  ) : devicePlatform === 'android' ? (
                    <p>{t.infos.pwaGuideAndroid}</p>
                  ) : (
                    <div className="space-y-2">
                      <p>{t.infos.pwaGuideDesktopIntro}</p>
                      <div className="space-y-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2.5 text-[12px]">
                        <p>
                          <span className="font-normal text-[#143B2B]">
                            {t.infos.pwaLabelIos} :{' '}
                          </span>
                          {t.infos.pwaShortIos}
                        </p>
                        <p>
                          <span className="font-normal text-[#143B2B]">
                            {t.infos.pwaLabelAndroid} :{' '}
                          </span>
                          {t.infos.pwaShortAndroid}
                        </p>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </article>

        {/* 5. Développeur (réservé au compte développeur) */}
        {isDeveloperAccount && authUser && (
          <article className="ivy-card overflow-hidden rounded-2xl">
            <button
              type="button"
              id="infos-toggle-developer"
              onClick={() => toggleSection('developer')}
              className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <Wrench className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                <h3 className="font-editorial text-[21px] font-normal text-[#143B2B]">
                  {lang === 'fr' ? 'Développeur' : 'Developer'}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#FAF8F4] px-2 py-0.5 text-[10.5px] font-light text-[#5F7067] border border-[#ECE7DE]">
                  Admin
                </span>
                {openSections.developer ? (
                  <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                ) : (
                  <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                )}
              </div>
            </button>

            {openSections.developer && (
              <div className="space-y-4 border-t border-[#F2EDE4] px-4 py-3.5 text-[12.5px] font-light text-[#5F7067]">
                {/* A. Source globale de recherche de lieux */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#143B2B]">
                      <MapPin className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                      <span>
                        {lang === 'fr'
                          ? 'Recherche de lieux (tous les utilisateurs)'
                          : 'Place search (all users)'}
                      </span>
                    </span>
                    {googlePlacesConfigured !== null && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-normal ${
                          googlePlacesConfigured
                            ? 'bg-[#EEF5F1] text-[#143B2B]'
                            : 'bg-[#F8F3E9] text-[#83662F]'
                        }`}
                      >
                        {googlePlacesConfigured
                          ? lang === 'fr'
                            ? 'Clé Google active'
                            : 'Google key active'
                          : lang === 'fr'
                            ? 'Clé Google absente'
                            : 'No Google key'}
                      </span>
                    )}
                  </div>

                  <p className="text-[12px] leading-relaxed">
                    {lang === 'fr'
                      ? 'Définit la source d’autocomplétion utilisée par tous les membres lorsqu’ils ajoutent ou modifient une étape.'
                      : 'Sets the autocomplete source used by all users when adding or editing a step.'}
                  </p>

                  <div
                    role="group"
                    aria-label={
                      lang === 'fr'
                        ? 'Source globale de recherche de lieux'
                        : 'Global place search provider'
                    }
                    className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] p-1"
                  >
                    {(
                      [
                        {
                          value: 'osm',
                          label:
                            lang === 'fr'
                              ? 'OpenStreetMap (Gratuit)'
                              : 'OpenStreetMap (Free)',
                        },
                        {
                          value: 'google',
                          label: 'Google Maps (Places)',
                        },
                      ] as { value: PlaceSearchProvider; label: string }[]
                    ).map((opt) => {
                      const active = placeProvider === opt.value;
                      return (
                        <button
                          key={opt.value}
                          id={`place-provider-${opt.value}`}
                          type="button"
                          disabled={placeProviderSaving}
                          aria-pressed={active}
                          onClick={() => void handleChangeGlobalPlaceProvider(opt.value)}
                          className={`rounded-lg px-2.5 py-2 text-[12px] transition disabled:opacity-60 ${
                            active
                              ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                              : 'bg-transparent font-light text-[#5F7067] hover:bg-[#ECE7DE]/60 hover:text-[#143B2B]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {placeProvider === 'google' && googlePlacesConfigured === false && (
                    <p className="rounded-xl border border-[#B39258]/40 bg-[#F8F3E9] px-3 py-2 text-[11.5px] font-light leading-relaxed text-[#83662F]">
                      {lang === 'fr'
                        ? 'Clé GOOGLE_PLACES_API_KEY absente dans Supabase → Edge Functions → Secrets. OpenStreetMap prend automatiquement le relais.'
                        : 'GOOGLE_PLACES_API_KEY is missing in Supabase → Edge Functions → Secrets. OpenStreetMap is used automatically as fallback.'}
                    </p>
                  )}

                  {placeProviderFeedback && (
                    <p
                      id="infos-place-provider-feedback"
                      className={`rounded-xl px-3 py-2 text-[11.5px] leading-snug ${
                        placeProviderFeedback.ok
                          ? 'bg-[#EEF5F1] text-[#143B2B]'
                          : 'bg-[#FCF5F5] text-[#7C2D36]'
                      }`}
                    >
                      {placeProviderFeedback.message}
                    </p>
                  )}
                </div>

                {/* B. Tests de notifications push */}
                {supabaseReady && (
                  <div className="space-y-2.5 border-t border-[#F2EDE4] pt-3.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#143B2B]">
                      <Bell className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                      <span>
                        {lang === 'fr'
                          ? 'Tests de notifications push'
                          : 'Push notification tests'}
                      </span>
                    </span>

                    <div>
                      <label
                        htmlFor="infos-test-push-target"
                        className="mb-1 block text-[11px] font-light text-[#5F7067]"
                      >
                        {lang === 'fr'
                          ? 'Destinataire du test'
                          : 'Test recipient'}
                      </label>
                      <select
                        id="infos-test-push-target"
                        value={pushTestTargetEmail}
                        onChange={(e) => {
                          setPushTestTargetEmail(e.target.value);
                          setPushTestStatus(null);
                        }}
                        disabled={loadingPushUsers || pushTestBusy}
                        className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none disabled:opacity-60"
                      >
                        {registeredPushUsers.length === 0 ? (
                          <option value="">
                            {loadingPushUsers
                              ? lang === 'fr'
                                ? 'Chargement des inscrits…'
                                : 'Loading users…'
                              : `${authUser.email} (${lang === 'fr' ? 'moi' : 'me'})`}
                          </option>
                        ) : (
                          registeredPushUsers.map((u) => {
                            const isMe =
                              u.email === authUser.email?.trim().toLowerCase();
                            const deviceText =
                              lang === 'fr'
                                ? `${u.deviceCount} appareil${u.deviceCount > 1 ? 's' : ''}`
                                : `${u.deviceCount} device${u.deviceCount > 1 ? 's' : ''}`;
                            const displayName = u.name
                              ? `${u.name} · ${u.email}`
                              : u.email;
                            return (
                              <option key={u.email} value={isMe ? '' : u.email}>
                                {isMe
                                  ? `${lang === 'fr' ? 'Moi' : 'Me'} (${u.email}) — ${deviceText}`
                                  : `${displayName} — ${deviceText}`}
                              </option>
                            );
                          })
                        )}
                      </select>
                    </div>

                    <button
                      type="button"
                      id="infos-test-push-btn"
                      disabled={pushTestBusy}
                      onClick={() => void handleTestPush()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#D8CEBE] bg-[#FAF8F4] py-2 text-[12px] font-normal text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-50"
                    >
                      <Bell className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                      <span>
                        {pushTestBusy
                          ? lang === 'fr'
                            ? 'Envoi du test…'
                            : 'Sending test…'
                          : lang === 'fr'
                            ? 'Envoyer une notification test'
                            : 'Send test notification'}
                      </span>
                    </button>

                    {pushTestStatus && (
                      <p
                        id="infos-push-test-status"
                        className={`rounded-xl px-3 py-2 text-[11.5px] leading-snug ${
                          pushTestStatus.ok
                            ? 'bg-[#EEF5F1] text-[#143B2B]'
                            : 'bg-[#FCF5F5] text-[#7C2D36]'
                        }`}
                      >
                        {pushTestStatus.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </article>
        )}
      </div>

      <TripRecapModal open={recapOpen} onClose={() => setRecapOpen(false)} />

      {/* Member Settings Drawer Popup */}
      {selectedMember &&
        (() => {
          const isLastAdmin =
            selectedMember.role === 'admin' && adminCount <= 1;
          const emailNorm = selectedMember.email.trim().toLowerCase();
          const initial = (emailNorm[0] || '?').toUpperCase();
          const isActive = Boolean(selectedMember.userId);
          const budgetHidden =
            selectedMember.role !== 'admin' &&
            ((state.hiddenBudgetEmails ?? []).some(
              (e) => e.trim().toLowerCase() === emailNorm
            ) ||
              (selectedMember.role === 'viewer' &&
                Boolean(state.hideBudgetForViewers)));

          return createPortal(
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-[70] flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedMemberId(null);
              }}
            >
              <div
                className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#E7E2D8] bg-[#FAF8F4] shadow-2xl sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="border-b border-[#ECE7DE] bg-white px-5 pt-2.5 pb-4 sm:pt-4">
                  <div className="mb-2.5 flex justify-center sm:hidden">
                    <span className="h-1 w-10 rounded-full bg-[#D8CEBE]" />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[14px] font-medium text-[#143B2B]">
                        {initial}
                        <span
                          className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-white ${
                            isActive ? 'bg-[#2D7A53]' : 'bg-[#D4A853]'
                          }`}
                        />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium text-[#143B2B]">
                          {selectedMember.email}
                        </p>
                        <p className="text-[11.5px] font-light text-[#5F7067]">
                          {isActive ? t.auth.activeStatus : t.auth.pendingStatus}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedMemberId(null)}
                      aria-label={lang === 'fr' ? 'Fermer' : 'Close'}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:text-[#143B2B]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Body */}
                <div className="space-y-4 overflow-y-auto px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                  {/* Role selector */}
                  <div className="space-y-2">
                    <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#8F7038]">
                      {lang === 'fr' ? 'Rôle dans le voyage' : 'Trip role'}
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['admin', t.auth.adminRole],
                          ['editor', t.auth.editorRole],
                          ['viewer', lang === 'fr' ? 'Lecteur' : 'Viewer'],
                        ] as const
                      ).map(([roleVal, roleLbl]) => {
                        const active = selectedMember.role === roleVal;
                        return (
                          <button
                            key={roleVal}
                            type="button"
                            disabled={isLastAdmin}
                            onClick={() =>
                              void changeMemberRole(selectedMember.id, roleVal)
                            }
                            className={`rounded-xl border py-2.5 text-[12px] font-medium transition disabled:opacity-50 ${
                              active
                                ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-white text-[#5F7067] hover:border-[#B39258]'
                            }`}
                          >
                            {roleLbl}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] font-light text-[#5F7067]">
                      {isLastAdmin
                        ? lang === 'fr'
                          ? 'Dernier administrateur du voyage : nommez un autre Admin avant de changer ce rôle.'
                          : 'Last trip admin: promote another Admin before changing this role.'
                        : selectedMember.role === 'admin'
                          ? lang === 'fr'
                            ? 'Accès complet : modifie le voyage et gère les membres.'
                            : 'Full access: edits trip and manages members.'
                          : selectedMember.role === 'editor'
                            ? lang === 'fr'
                              ? 'Peut ajouter et modifier le planning, le journal et les envies.'
                              : 'Can add and edit planning, journal, and ToDo.'
                            : lang === 'fr'
                              ? 'Peut consulter le voyage sans le modifier.'
                              : 'Can view the trip without editing.'}
                    </p>
                  </div>

                  {/* Budget access switch (non-admin) */}
                  {selectedMember.role !== 'admin' && (
                    <button
                      type="button"
                      id={`member-drawer-budget-toggle-${selectedMember.id}`}
                      role="switch"
                      aria-checked={!budgetHidden}
                      onClick={() =>
                        setMemberBudgetHidden(selectedMember.email, !budgetHidden)
                      }
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#ECE7DE] bg-white px-4 py-3 text-left"
                    >
                      <div className="min-w-0">
                        <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#143B2B]">
                          {budgetHidden ? (
                            <EyeOff className="h-3.5 w-3.5 text-[#7C2D36]" />
                          ) : (
                            <Eye className="h-3.5 w-3.5 text-[#B39258]" />
                          )}
                          <span>
                            {lang === 'fr' ? 'Accès au Budget' : 'Budget access'}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] font-light text-[#5F7067]">
                          {budgetHidden
                            ? lang === 'fr'
                              ? 'Onglet Budget et montants masqués pour ce membre.'
                              : 'Budget tab and amounts are hidden for this member.'
                            : lang === 'fr'
                              ? 'Ce membre peut consulter le Budget et les dépenses.'
                              : 'This member can view Budget and expenses.'}
                        </p>
                      </div>
                      <span
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                          !budgetHidden ? 'bg-[#143B2B]' : 'bg-[#D8CEBC]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                            !budgetHidden ? 'translate-x-5.5' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>
                  )}

                  {/* Remove member */}
                  {!isLastAdmin && (
                    <button
                      type="button"
                      id={`member-drawer-remove-${selectedMember.id}`}
                      onClick={() => {
                        void removeMember(selectedMember.id);
                        setSelectedMemberId(null);
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[#7C2D36]/20 bg-[#FCF5F5] py-3 text-[12.5px] font-medium text-[#7C2D36]"
                    >
                      <Trash2 className="h-3.5 w-3.5 stroke-[1.6]" />
                      <span>
                        {lang === 'fr'
                          ? 'Retirer du voyage'
                          : 'Remove from trip'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>,
            document.body
          );
        })()}
    </section>
  );
}
