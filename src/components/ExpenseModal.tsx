import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Delete,
  Plus,
  Ticket,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  formatCurrencyAmount,
  getApproxRate,
  getCurrencyChipLabel,
} from '../data/currencies';
import { isValidTransportMode } from '../data/transports';
import { getCategoryLabel, getDayLabel, UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type {
  Expense,
  ExpenseCategory,
  Language,
  TransportMode,
} from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import {
  getIndividualTravelers,
  resolveExpensePeople,
} from '../utils/expensePeople';
import { ExpenseCategoryIcon } from './ExpenseCategoryIcon';
import { TransportModeIcon } from './TransportModeIcon';

const LAST_PAYMENT_STORAGE_PREFIX = 'carnet-last-payment-method-v1';
const LAST_EXPENSE_PREFS_PREFIX = 'carnet-last-expense-prefs-v1';

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'repas',
  'activites',
  'transports',
  'courses',
  'shopping',
  'cadeaux',
  'logement',
  'extras',
];

const QUICK_LABEL_SUGGESTIONS: Record<
  ExpenseCategory,
  { fr: string[]; en: string[] }
> = {
  repas: {
    fr: ['Café', 'Petit-déjeuner', 'Déjeuner', 'Dîner', 'Goûter', 'Glace'],
    en: ['Coffee', 'Breakfast', 'Lunch', 'Dinner', 'Snack', 'Ice cream'],
  },
  activites: {
    fr: ['Billets', 'Musée', 'Spectacle', 'Visite', 'Parc', 'Excursion'],
    en: ['Tickets', 'Museum', 'Show', 'Tour', 'Park', 'Excursion'],
  },
  transports: {
    fr: ['Métro', 'Taxi / Uber', 'Bus', 'Train', 'Parking', 'Aéroport'],
    en: ['Subway', 'Taxi / Uber', 'Bus', 'Train', 'Parking', 'Airport'],
  },
  courses: {
    fr: ['Supermarché', 'Eau & snacks', 'Boulangerie', 'Pharmacie'],
    en: ['Supermarket', 'Water & snacks', 'Bakery', 'Pharmacy'],
  },
  shopping: {
    fr: ['Vêtements', 'Souvenirs', 'Librairie', 'Beauté', 'Chaussures'],
    en: ['Clothes', 'Souvenirs', 'Bookshop', 'Beauty', 'Shoes'],
  },
  cadeaux: {
    fr: ['Cadeau', 'Souvenir famille', 'Jouet', 'Chocolats'],
    en: ['Gift', 'Family souvenir', 'Toy', 'Chocolates'],
  },
  logement: {
    fr: ['Hôtel', 'Appartement', 'Taxe de séjour', 'Nuitée'],
    en: ['Hotel', 'Apartment', 'City tax', 'Stay'],
  },
  extras: {
    fr: ['Pourboire', 'Consigne', 'Carte SIM', 'Divers'],
    en: ['Tip', 'Luggage storage', 'SIM card', 'Misc'],
  },
};

const QUICK_AMOUNTS_STANDARD = [5, 10, 20, 50];
const QUICK_AMOUNTS_LARGE = [50, 100, 200, 500];

const HIGH_UNIT_CURRENCIES = new Set([
  'MAD',
  'JPY',
  'KRW',
  'THB',
  'TRY',
  'MXN',
  'EGP',
  'HUF',
  'CZK',
  'SEK',
  'NOK',
  'DKK',
  'INR',
  'IDR',
  'VND',
]);

interface LastExpensePrefs {
  paymentMethod?: string;
  category?: ExpenseCategory;
  forAll?: boolean;
  people?: string[];
}

type QuizStep = 1 | 2 | 3 | 4 | 5;

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isPaymentMethodOwnedByUser(
  method: string,
  owner: string | undefined,
  userEmail: string | undefined,
  knownPeople: string[]
): boolean {
  if (!userEmail) return false;
  const emailLocal = normalizeForMatch(userEmail.split('@')[0] ?? '');
  if (!emailLocal) return false;

  if (owner) {
    const normOwner = normalizeForMatch(owner);
    if (normOwner.length >= 2) {
      const ownerTokens = normOwner
        .split(/[\s._-]+/)
        .filter((tok) => tok.length >= 2);
      if (
        emailLocal.includes(normOwner) ||
        ownerTokens.some((tok) => emailLocal.includes(tok))
      ) {
        return true;
      }
      return false;
    }
  }

  const normMethod = normalizeForMatch(method);
  const matchingPerson = knownPeople.find((p) => {
    const np = normalizeForMatch(p);
    return np.length >= 2 && emailLocal.includes(np);
  });
  if (matchingPerson) {
    return normMethod.includes(normalizeForMatch(matchingPerson));
  }
  return false;
}

function readPrefsKey(key: string): LastExpensePrefs | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastExpensePrefs;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function loadLastExpensePrefs(
  userId: string | undefined,
  tripId: string | null,
  availableMethods: string[],
  validPeople: string[]
): LastExpensePrefs {
  if (typeof window === 'undefined') return {};
  const userKey = userId ?? 'anon';
  const tripPrefs = tripId
    ? readPrefsKey(`${LAST_EXPENSE_PREFS_PREFIX}:${userKey}:${tripId}`)
    : null;
  const userPrefs = readPrefsKey(`${LAST_EXPENSE_PREFS_PREFIX}:${userKey}`);

  const result: LastExpensePrefs = {};

  // Payment method: trip pref -> user pref -> legacy key
  const candidateMethods: Array<string | undefined> = [
    tripPrefs?.paymentMethod,
    userPrefs?.paymentMethod,
  ];
  try {
    if (tripId) {
      candidateMethods.push(
        window.localStorage.getItem(
          `${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}:${tripId}`
        ) ?? undefined
      );
    }
    candidateMethods.push(
      window.localStorage.getItem(`${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}`) ??
        undefined
    );
  } catch {
    // Ignore storage errors
  }
  const foundMethod = candidateMethods.find(
    (m): m is string => Boolean(m && availableMethods.includes(m))
  );
  if (foundMethod) {
    result.paymentMethod = foundMethod;
  }

  // Category: trip pref -> user pref
  const candidateCategory = tripPrefs?.category ?? userPrefs?.category;
  if (candidateCategory && EXPENSE_CATEGORIES.includes(candidateCategory)) {
    result.category = candidateCategory;
  }

  // Travelers: trip pref first (people are trip-specific), then user pref filtered by validPeople
  const travelerSource =
    tripPrefs && (tripPrefs.forAll !== undefined || tripPrefs.people !== undefined)
      ? tripPrefs
      : userPrefs;
  if (travelerSource) {
    if (travelerSource.forAll) {
      result.forAll = true;
      result.people = [];
    } else if (Array.isArray(travelerSource.people)) {
      const validSet = new Set(validPeople);
      const filtered = travelerSource.people.filter((p) => validSet.has(p));
      if (filtered.length > 0) {
        result.forAll = false;
        result.people = filtered;
      }
    }
  }

  return result;
}

function saveLastExpensePrefs(
  userId: string | undefined,
  tripId: string | null,
  update: LastExpensePrefs
): void {
  if (typeof window === 'undefined') return;
  const userKey = userId ?? 'anon';
  const keys = [
    ...(tripId ? [`${LAST_EXPENSE_PREFS_PREFIX}:${userKey}:${tripId}`] : []),
    `${LAST_EXPENSE_PREFS_PREFIX}:${userKey}`,
  ];
  try {
    for (const key of keys) {
      const existing = readPrefsKey(key) ?? {};
      const merged: LastExpensePrefs = {
        ...existing,
        category: update.category ?? existing.category,
        forAll: update.forAll,
        people: update.people,
        paymentMethod: update.paymentMethod || existing.paymentMethod,
      };
      window.localStorage.setItem(key, JSON.stringify(merged));
    }
    if (update.paymentMethod) {
      if (tripId) {
        window.localStorage.setItem(
          `${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}:${tripId}`,
          update.paymentMethod
        );
      }
      window.localStorage.setItem(
        `${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}`,
        update.paymentMethod
      );
    }
  } catch {
    // Ignore storage access errors
  }
}

function getQuizStepTitle(step: QuizStep, lang: Language): string {
  if (lang === 'fr') {
    switch (step) {
      case 1:
        return 'Quel montant ?';
      case 2:
        return 'Quelle catégorie ?';
      case 3:
        return 'Moyen de paiement';
      case 4:
        return 'Pour qui ?';
      case 5:
        return 'Dernier détail';
    }
  }
  switch (step) {
    case 1:
      return 'How much?';
    case 2:
      return 'Which category?';
    case 3:
      return 'Payment method';
    case 4:
      return 'Who is it for?';
    case 5:
      return 'Final detail';
  }
}

interface ExpenseModalProps {
  defaultDayId: string;
  initialExpense?: Expense;
  defaultCategory?: ExpenseCategory;
  defaultPeople?: string[];
  defaultForAll?: boolean;
  defaultPaid?: boolean;
  defaultTitle?: string;
  hideDaySelector?: boolean;
  modalSubtitle?: string;
  zIndexClass?: string;
  onClose: () => void;
  onSave: (data: Omit<Expense, 'id'>) => void;
  onDelete?: () => void;
}

export function ExpenseModal({
  defaultDayId,
  initialExpense,
  defaultCategory,
  defaultPeople,
  defaultForAll,
  defaultPaid,
  defaultTitle,
  hideDaySelector = false,
  modalSubtitle,
  zIndexClass = 'z-50',
  onClose,
  onSave,
  onDelete,
}: ExpenseModalProps) {
  const { lang, state, days, authUser, activeTripId } = useTrip();
  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const { tripCurrency, homeCurrency } = state.currencies;
  const sameCurrency = tripCurrency === homeCurrency;
  const homePerTrip = sameCurrency
    ? 1
    : state.rates.madPerGbp > 0
      ? state.rates.madPerGbp
      : getApproxRate(tripCurrency, homeCurrency);

  const individualTravelers = useMemo(
    () => getIndividualTravelers(state.people),
    [state.people]
  );

  const allSelectablePeople = useMemo(
    () => [...individualTravelers, ...(state.externalPeople ?? [])],
    [individualTravelers, state.externalPeople]
  );

  const savedPrefs = useMemo(
    () =>
      initialExpense
        ? {}
        : loadLastExpensePrefs(
            authUser?.id,
            activeTripId,
            state.paymentMethods,
            allSelectablePeople
          ),
    // Read once on mount for new expenses
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [viewMode, setViewMode] = useState<'quiz' | 'full'>(
    initialExpense ? 'full' : 'quiz'
  );
  const [quizStep, setQuizStep] = useState<QuizStep>(1);
  const [showNoteField, setShowNoteField] = useState(
    Boolean(initialExpense?.note)
  );

  const [inputCurrency, setInputCurrency] = useState<'trip' | 'home'>('trip');
  const activeCurrencyCode =
    !sameCurrency && inputCurrency === 'home' ? homeCurrency : tripCurrency;
  const activeCurrencyChip = getCurrencyChipLabel(activeCurrencyCode);
  const amountFieldLabel =
    lang === 'fr'
      ? `Montant (${activeCurrencyChip}) *`
      : `Amount (${activeCurrencyChip}) *`;

  const rawInitialAssigned = initialExpense
    ? resolveExpensePeople(initialExpense)
    : savedPrefs.forAll !== undefined
      ? {
          forAll: savedPrefs.forAll,
          people: savedPrefs.forAll ? [] : (savedPrefs.people ?? []),
        }
      : {
          forAll: defaultForAll ?? false,
          people: defaultForAll ? [] : (defaultPeople ?? []),
        };

  const initialMatchesAllTripMembers =
    !rawInitialAssigned.forAll &&
    individualTravelers.length > 0 &&
    rawInitialAssigned.people.length === individualTravelers.length &&
    individualTravelers.every((tName) => rawInitialAssigned.people.includes(tName));

  const initialAssigned = initialMatchesAllTripMembers
    ? { forAll: true, people: [] as string[] }
    : rawInitialAssigned;

  const [dayId, setDayId] = useState(initialExpense?.dayId ?? defaultDayId);
  const [title, setTitle] = useState(initialExpense?.title ?? defaultTitle ?? '');
  const [category, setCategory] = useState<ExpenseCategory>(
    initialExpense?.category ?? savedPrefs.category ?? defaultCategory ?? 'repas'
  );
  const [amountGbp, setAmountGbp] = useState(
    initialExpense ? String(initialExpense.amountGbp) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState(
    initialExpense
      ? (initialExpense.paymentMethod ?? '')
      : (savedPrefs.paymentMethod ?? '')
  );
  const [forAll, setForAll] = useState(initialAssigned.forAll);
  const [selectedPeople, setSelectedPeople] = useState<string[]>(
    initialAssigned.people
  );
  const [paid, setPaid] = useState(initialExpense?.paid ?? defaultPaid ?? false);
  const [note, setNote] = useState(initialExpense?.note ?? '');
  const [linkedStepId, setLinkedStepId] = useState(
    initialExpense?.linkedStepId ?? ''
  );

  const dayStepsForSelectedDay = useMemo(
    () =>
      dayId && dayId !== 'global'
        ? state.steps
            .filter((s) => s.dayId === dayId)
            .sort((a, b) => a.order - b.order)
        : [],
    [dayId, state.steps]
  );

  const [stepPickerOpen, setStepPickerOpen] = useState(false);

  useEffect(() => {
    setStepPickerOpen(false);
  }, [dayId]);

  useEffect(() => {
    if (hideDaySelector || !linkedStepId) return;
    if (!dayStepsForSelectedDay.some((s) => s.id === linkedStepId)) {
      setLinkedStepId('');
    }
  }, [dayStepsForSelectedDay, hideDaySelector, linkedStepId]);

  const selectedLinkedStep = useMemo(
    () =>
      linkedStepId
        ? dayStepsForSelectedDay.find((s) => s.id === linkedStepId) ?? null
        : null,
    [dayStepsForSelectedDay, linkedStepId]
  );

  const renderStepKindIcon = (step: (typeof dayStepsForSelectedDay)[number]) => {
    if (step.kind === 'repas') {
      return <UtensilsCrossed className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />;
    }
    if (step.kind === 'transport') {
      const mode: TransportMode = isValidTransportMode(step.transportMode)
        ? step.transportMode
        : 'autre';
      return <TransportModeIcon mode={mode} className="h-3.5 w-3.5 stroke-[1.6] text-[#3D594B]" />;
    }
    return <Ticket className="h-3.5 w-3.5 stroke-[1.6] text-[#143B2B]" />;
  };

  const renderLinkedStepPicker = (idPrefix: string, roundedClass: string) => {
    if (hideDaySelector || dayStepsForSelectedDay.length === 0) return null;

    return (
      <div>
        <label className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]">
          {lang === 'fr'
            ? 'Activité associée (optionnel)'
            : 'Linked activity (optional)'}
        </label>

        <button
          type="button"
          id={`${idPrefix}-expense-step-trigger`}
          aria-expanded={stepPickerOpen}
          onClick={() => setStepPickerOpen((v) => !v)}
          className={`flex w-full items-center justify-between gap-2 ${roundedClass} border bg-white px-3.5 py-2.5 text-left transition ${
            stepPickerOpen
              ? 'border-[#143B2B]'
              : 'border-[#ECE7DE] hover:border-[#B39258]'
          }`}
        >
          {selectedLinkedStep ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {selectedLinkedStep.timeStart && (
                <span className="shrink-0 text-[11.5px] font-medium tabular-nums text-[#8F7038]">
                  {selectedLinkedStep.timeStart}
                </span>
              )}
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4]">
                {renderStepKindIcon(selectedLinkedStep)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-normal text-[#143B2B]">
                {selectedLinkedStep.title}
              </span>
            </div>
          ) : (
            <span className="truncate text-[13px] font-light text-[#5F7067]">
              {lang === 'fr'
                ? 'Aucune (dépense libre)'
                : 'None (standalone expense)'}
            </span>
          )}
          {stepPickerOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
          )}
        </button>

        {stepPickerOpen && (
          <div className="mt-1.5 overflow-hidden rounded-2xl border border-[#DFD8C9] bg-white shadow-sm">
            <ul className="max-h-56 divide-y divide-[#F2EDE4] overflow-y-auto overscroll-contain">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setLinkedStepId('');
                    setStepPickerOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition ${
                    !linkedStepId ? 'bg-[#FAF8F4]' : 'hover:bg-[#FAF8F4]'
                  }`}
                >
                  <span className="text-[12.5px] font-light text-[#5F7067]">
                    {lang === 'fr'
                      ? 'Aucune (dépense libre)'
                      : 'None (standalone expense)'}
                  </span>
                  {!linkedStepId && (
                    <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[#143B2B] text-[#FAF8F4]">
                      <Check className="h-2.5 w-2.5 stroke-[2.6]" />
                    </span>
                  )}
                </button>
              </li>

              {dayStepsForSelectedDay.map((s) => {
                const isSelected = linkedStepId === s.id;
                const showLoc =
                  s.location &&
                  s.location.toLowerCase() !== state.meta.destination.toLowerCase();
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkedStepId(s.id);
                        if (!title.trim()) setTitle(s.title);
                        setStepPickerOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition ${
                        isSelected ? 'bg-[#EEF5F1]/70' : 'hover:bg-[#FAF8F4]'
                      }`}
                    >
                      <span className="w-11 shrink-0 text-[11.5px] font-medium tabular-nums text-[#8F7038]">
                        {s.timeStart}
                      </span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4]">
                        {renderStepKindIcon(s)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-normal leading-snug text-[#143B2B]">
                          {s.title}
                        </p>
                        {showLoc && (
                          <p className="truncate text-[11px] font-light text-[#5F7067]">
                            {s.location}
                          </p>
                        )}
                      </div>
                      {isSelected && (
                        <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[#143B2B] text-[#FAF8F4]">
                          <Check className="h-2.5 w-2.5 stroke-[2.6]" />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    );
  };

  // Handle Android back button: close modal cleanly
  useModalBackHandler(true, onClose);

  const activeCategoryBtnRef = useRef<HTMLButtonElement | null>(null);
  const activePaymentBtnRef = useRef<HTMLButtonElement | null>(null);
  const activeTravelerBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (viewMode !== 'full') return;
    activeCategoryBtnRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
    });
    activePaymentBtnRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
    });
    activeTravelerBtnRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
    });
  }, [viewMode]);

  const parsedAmount = Number(amountGbp.replace(',', '.'));
  const hasValidAmount =
    amountGbp.trim() !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0;
  const convertedPreview =
    !sameCurrency && hasValidAmount
      ? inputCurrency === 'home'
        ? formatCurrencyAmount(parsedAmount / homePerTrip, tripCurrency, locale)
        : formatCurrencyAmount(parsedAmount * homePerTrip, homeCurrency, locale)
      : null;

  const formattedActiveAmount = hasValidAmount
    ? formatCurrencyAmount(parsedAmount, activeCurrencyCode, locale)
    : null;

  const quickAmounts = HIGH_UNIT_CURRENCIES.has(activeCurrencyCode)
    ? QUICK_AMOUNTS_LARGE
    : QUICK_AMOUNTS_STANDARD;

  const handleKeypadPress = useCallback((key: string) => {
    setAmountGbp((prev) => {
      if (key === 'backspace') {
        return prev.slice(0, -1);
      }
      if (key === 'clear') {
        return '';
      }
      if (key === '.') {
        if (prev.includes('.')) return prev;
        return prev === '' ? '0.' : `${prev}.`;
      }
      // Digit 0-9
      if (prev.includes('.')) {
        const decimals = prev.split('.')[1] ?? '';
        if (decimals.length >= 2) return prev;
      }
      if (prev === '0') {
        return key;
      }
      if (prev.length >= 9) return prev;
      return `${prev}${key}`;
    });
  }, []);

  // Support desktop keyboard entry on Step 1 keypad
  useEffect(() => {
    if (viewMode !== 'quiz' || quizStep !== 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleKeypadPress(e.key);
      } else if (e.key === '.' || e.key === ',') {
        e.preventDefault();
        handleKeypadPress('.');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleKeypadPress('backspace');
      } else if (e.key === 'Enter' && hasValidAmount) {
        e.preventDefault();
        setQuizStep(2);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, quizStep, handleKeypadPress, hasValidAmount]);

  const togglePersonChip = (name: string) => {
    const next = forAll
      ? [name]
      : selectedPeople.includes(name)
        ? selectedPeople.filter((p) => p !== name)
        : [...selectedPeople, name];

    const matchesAllTripMembers =
      individualTravelers.length > 0 &&
      next.length === individualTravelers.length &&
      individualTravelers.every((tName) => next.includes(tName));

    if (matchesAllTripMembers) {
      setForAll(true);
      setSelectedPeople([]);
    } else {
      setForAll(false);
      setSelectedPeople(next);
    }
  };

  const paymentOptions = useMemo(() => {
    const base =
      paymentMethod && !state.paymentMethods.includes(paymentMethod)
        ? [...state.paymentMethods, paymentMethod]
        : state.paymentMethods;
    const owners = state.paymentMethodOwners ?? {};
    const userOwned: string[] = [];
    const others: string[] = [];
    for (const method of base) {
      if (
        isPaymentMethodOwnedByUser(
          method,
          owners[method],
          authUser?.email,
          allSelectablePeople
        )
      ) {
        userOwned.push(method);
      } else {
        others.push(method);
      }
    }
    return [...userOwned, ...others];
  }, [
    paymentMethod,
    state.paymentMethods,
    state.paymentMethodOwners,
    authUser?.email,
    allSelectablePeople,
  ]);

  const commitSave = () => {
    const numeric = Number(amountGbp.replace(',', '.'));
    if (!title.trim() || Number.isNaN(numeric) || numeric < 0) return;

    const amountInTrip =
      !sameCurrency && inputCurrency === 'home' ? numeric / homePerTrip : numeric;
    const cleanPeople = forAll ? [] : selectedPeople.filter(Boolean);

    saveLastExpensePrefs(authUser?.id, activeTripId, {
      paymentMethod: paymentMethod || undefined,
      category,
      forAll,
      people: cleanPeople,
    });

    const resolvedLinkedStepId = hideDaySelector
      ? initialExpense?.linkedStepId
      : linkedStepId || undefined;
    const resolvedLinkedStepExpenseId =
      !hideDaySelector &&
      resolvedLinkedStepId !== initialExpense?.linkedStepId
        ? undefined
        : initialExpense?.linkedStepExpenseId;

    onSave({
      dayId,
      title: title.trim(),
      category,
      amountGbp: Math.round(amountInTrip * 100) / 100,
      paid,
      paymentMethod: paymentMethod || undefined,
      person: !forAll && cleanPeople.length === 1 ? cleanPeople[0] : undefined,
      people: !forAll && cleanPeople.length > 0 ? cleanPeople : undefined,
      forAll: forAll || undefined,
      note: note.trim() || undefined,
      linkedStepId: resolvedLinkedStepId,
      linkedStepExpenseId: resolvedLinkedStepExpenseId,
      isTowerHamletsBenefit: initialExpense?.isTowerHamletsBenefit,
      savedGbp: initialExpense?.savedGbp,
    });
    onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    commitSave();
  };

  const travelerSummaryLabel = forAll
    ? lang === 'fr'
      ? 'Tous'
      : 'Everyone'
    : selectedPeople.length > 0
      ? selectedPeople.join(', ')
      : lang === 'fr'
        ? 'Non précisé'
        : 'Unspecified';

  const suggestions = QUICK_LABEL_SUGGESTIONS[category][lang];

  // =========================================================================
  // QUIZ MODE (New Expense — 5 steps, Option B + M2)
  // =========================================================================
  if (viewMode === 'quiz') {
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-modal-title"
        className={`fixed inset-0 ${zIndexClass} flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4`}
      >
        <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] shadow-xl sm:rounded-3xl">
          {/* Header */}
          <div className="shrink-0 border-b border-[#ECE7DE] px-4 pt-3.5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {quizStep > 1 && (
                  <button
                    type="button"
                    onClick={() => setQuizStep((s) => (s > 1 ? ((s - 1) as QuizStep) : s))}
                    aria-label={lang === 'fr' ? 'Étape précédente' : 'Previous step'}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B] active:scale-95"
                  >
                    <ArrowLeft className="h-4 w-4 stroke-[1.7]" />
                  </button>
                )}
                <div className="min-w-0">
                  <h2
                    id="expense-modal-title"
                    className="font-editorial truncate text-[22px] font-normal leading-tight text-[#143B2B]"
                  >
                    {getQuizStepTitle(quizStep, lang)}
                  </h2>
                  {modalSubtitle && (
                    <p className="truncate text-[11px] font-light text-[#5F7067]">
                      {modalSubtitle}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewMode('full')}
                  className="rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1 text-[11px] font-light text-[#5F7067] transition hover:border-[#B39258] hover:text-[#143B2B]"
                >
                  {lang === 'fr' ? 'Complet' : 'Full'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B]"
                >
                  <X className="h-4 w-4 stroke-[1.5]" />
                </button>
              </div>
            </div>

            {/* 5-segment progress bar */}
            <div className="mt-2.5 grid grid-cols-5 gap-1.5">
              {([1, 2, 3, 4, 5] as QuizStep[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={s > quizStep && !hasValidAmount}
                  onClick={() => {
                    if (s === 1 || hasValidAmount) setQuizStep(s);
                  }}
                  aria-label={`${lang === 'fr' ? 'Étape' : 'Step'} ${s}`}
                  className={`h-1 rounded-full transition-colors ${
                    s <= quizStep ? 'bg-[#143B2B]' : 'bg-[#E6E0D5]'
                  }`}
                />
              ))}
            </div>

            {/* Clickable summary strip (shown from step 2 onwards) */}
            {quizStep > 1 && (
              <div className="no-scrollbar mt-2.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
                {formattedActiveAmount && (
                  <button
                    type="button"
                    onClick={() => setQuizStep(1)}
                    className="shrink-0 whitespace-nowrap rounded-full bg-[#143B2B] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[#FAF8F4]"
                  >
                    {formattedActiveAmount}
                  </button>
                )}
                {quizStep > 2 && (
                  <button
                    type="button"
                    onClick={() => setQuizStep(2)}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#ECE7DE] bg-white px-2.5 py-0.5 text-[11px] font-normal text-[#143B2B]"
                  >
                    <ExpenseCategoryIcon category={category} sizeClass="h-3 w-3" />
                    <span>{getCategoryLabel(category, lang, true)}</span>
                  </button>
                )}
                {quizStep > 3 && (
                  <button
                    type="button"
                    onClick={() => setQuizStep(3)}
                    className="shrink-0 whitespace-nowrap rounded-full border border-[#ECE7DE] bg-white px-2.5 py-0.5 text-[11px] font-normal text-[#143B2B]"
                  >
                    {paymentMethod || t.budget.unspecified}
                  </button>
                )}
                {quizStep > 4 && (
                  <button
                    type="button"
                    onClick={() => setQuizStep(4)}
                    className="shrink-0 whitespace-nowrap rounded-full border border-[#ECE7DE] bg-white px-2.5 py-0.5 text-[11px] font-normal text-[#83662F]"
                  >
                    {travelerSummaryLabel}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Step Body */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            {/* STEP 1: AMOUNT (M2 — Integrated Keypad + Quick Amounts) */}
            {quizStep === 1 && (
              <div className="flex flex-col">
                {!sameCurrency && (
                  <div className="mb-3 flex justify-center">
                    <div
                      role="radiogroup"
                      aria-label={lang === 'fr' ? 'Devise de saisie' : 'Input currency'}
                      className="inline-flex rounded-full border border-[#ECE7DE] bg-white p-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => setInputCurrency('trip')}
                        className={`rounded-full px-3.5 py-1 text-[11.5px] transition ${
                          inputCurrency === 'trip'
                            ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                            : 'font-light text-[#5F7067]'
                        }`}
                      >
                        {lang === 'fr' ? 'Voyage' : 'Trip'} · {tripCurrency}
                      </button>
                      <button
                        type="button"
                        onClick={() => setInputCurrency('home')}
                        className={`rounded-full px-3.5 py-1 text-[11.5px] transition ${
                          inputCurrency === 'home'
                            ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                            : 'font-light text-[#5F7067]'
                        }`}
                      >
                        {lang === 'fr' ? 'Maison' : 'Home'} · {homeCurrency}
                      </button>
                    </div>
                  </div>
                )}

                {/* Giant Amount Display */}
                <div className="flex min-h-[76px] flex-col items-center justify-center rounded-2xl border border-[#ECE7DE] bg-white px-4 py-3 text-center">
                  <div className="flex items-baseline justify-center gap-1.5">
                    <span className="text-[18px] font-normal text-[#8F7038]">
                      {activeCurrencyChip}
                    </span>
                    <span
                      className={`text-[38px] font-medium leading-none tabular-nums tracking-tight ${
                        amountGbp ? 'text-[#143B2B]' : 'text-[#C6CEC9]'
                      }`}
                    >
                      {amountGbp || '0'}
                    </span>
                  </div>
                  <p className="mt-1.5 min-h-[16px] text-[12px] font-light tabular-nums text-[#5F7067]">
                    {convertedPreview ? `≈ ${convertedPreview}` : ''}
                  </p>
                </div>

                {/* Quick Amount Chips (M2) */}
                <div className="mt-3 grid grid-cols-4 gap-2">
                  {quickAmounts.map((val) => {
                    const isActive = amountGbp === String(val);
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAmountGbp(String(val))}
                        className={`rounded-xl py-2 text-[13px] font-medium tabular-nums transition active:scale-95 ${
                          isActive
                            ? 'bg-[#143B2B] text-[#FAF8F4]'
                            : 'border border-[#ECE7DE] bg-white text-[#143B2B] hover:border-[#B39258]'
                        }`}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>

                {/* Integrated 3x4 Keypad */}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'].map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleKeypadPress(key)}
                        aria-label={key === 'backspace' ? 'Effacer' : key}
                        className="flex h-12 items-center justify-center rounded-2xl border border-[#ECE7DE] bg-white text-[20px] font-medium text-[#143B2B] transition active:scale-95 active:bg-[#F4F0E8]"
                      >
                        {key === 'backspace' ? (
                          <Delete className="h-5 w-5 stroke-[1.7] text-[#5F7067]" />
                        ) : key === '.' ? (
                          ','
                        ) : (
                          key
                        )}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {/* STEP 2: CATEGORY (Auto-advance on tap) */}
            {quizStep === 2 && (
              <div className="grid grid-cols-2 gap-2.5">
                {EXPENSE_CATEGORIES.map((c) => {
                  const isCurrent = category === c;
                  const isRecent = savedPrefs.category === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setCategory(c);
                        setQuizStep(3);
                      }}
                      className={`relative flex flex-col items-start gap-2 rounded-2xl border p-3.5 text-left transition active:scale-[0.98] ${
                        isCurrent
                          ? 'border-[#143B2B] bg-[#EEF5F1]/70 shadow-xs'
                          : 'border-[#ECE7DE] bg-white hover:border-[#B39258]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4]">
                          <ExpenseCategoryIcon category={c} sizeClass="h-4.5 w-4.5" />
                        </span>
                        {isRecent && (
                          <span className="rounded-full bg-[#F8F3E9] px-2 py-0.5 text-[9.5px] font-medium text-[#83662F]">
                            {lang === 'fr' ? 'Récent' : 'Recent'}
                          </span>
                        )}
                      </div>
                      <span className="text-[14px] font-medium text-[#143B2B]">
                        {getCategoryLabel(c, lang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* STEP 3: PAYMENT METHOD (Auto-advance on tap, user's methods first) */}
            {quizStep === 3 && (
              <div className="space-y-2">
                {paymentOptions.map((method) => {
                  const isCurrent = paymentMethod === method;
                  const isRecent = savedPrefs.paymentMethod === method;
                  const owner = state.paymentMethodOwners?.[method];
                  const showOwnerSubtitle =
                    owner && !method.toLowerCase().includes(owner.toLowerCase());
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(method);
                        setQuizStep(4);
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition active:scale-[0.99] ${
                        isCurrent
                          ? 'border-[#143B2B] bg-[#EEF5F1]/70'
                          : 'border-[#ECE7DE] bg-white hover:border-[#B39258]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B]">
                          <CreditCard className="h-4 w-4 stroke-[1.6]" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[14.5px] font-medium text-[#143B2B]">
                            {method}
                          </p>
                          {showOwnerSubtitle && (
                            <p className="truncate text-[11.5px] font-light text-[#5F7067]">
                              {owner}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {isRecent && (
                          <span className="rounded-full bg-[#F8F3E9] px-2 py-0.5 text-[10px] font-medium text-[#83662F]">
                            {lang === 'fr' ? 'Récent' : 'Recent'}
                          </span>
                        )}
                        <ArrowRight className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                      </div>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('');
                    setQuizStep(4);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3 text-left transition active:scale-[0.99] ${
                    paymentMethod === ''
                      ? 'border-[#143B2B] bg-[#EEF5F1]/50'
                      : 'border-[#D8CEBC] bg-white/70 hover:border-[#B39258]'
                  }`}
                >
                  <span className="text-[13.5px] font-light text-[#5F7067]">
                    {t.budget.unspecified}
                  </span>
                  <ArrowRight className="h-4 w-4 stroke-[1.5] text-[#8A9690]" />
                </button>
              </div>
            )}

            {/* STEP 4: TRAVELERS (Tap "Tous" = auto-advance, or multi-select + Continue) */}
            {quizStep === 4 && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setForAll(true);
                    setSelectedPeople([]);
                    setQuizStep(5);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-4 text-left transition active:scale-[0.99] ${
                    forAll
                      ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                      : 'border-[#ECE7DE] bg-white text-[#143B2B] hover:border-[#B39258]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-full ${
                        forAll
                          ? 'bg-white/15 text-[#FAF8F4]'
                          : 'border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B]'
                      }`}
                    >
                      <Users className="h-4 w-4 stroke-[1.7]" />
                    </span>
                    <div>
                      <p className="text-[15px] font-medium">
                        {lang === 'fr' ? 'Tous les voyageurs' : 'All travellers'}
                      </p>
                      <p
                        className={`text-[11px] font-light ${
                          forAll ? 'text-[#FAF8F4]/75' : 'text-[#5F7067]'
                        }`}
                      >
                        {lang === 'fr'
                          ? 'Partagé à parts égales · passe à la suite'
                          : 'Split equally · auto-advances'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {savedPrefs.forAll && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          forAll
                            ? 'bg-white/20 text-[#FAF8F4]'
                            : 'bg-[#F8F3E9] text-[#83662F]'
                        }`}
                      >
                        {lang === 'fr' ? 'Récent' : 'Recent'}
                      </span>
                    )}
                    <ArrowRight
                      className={`h-4 w-4 stroke-[1.6] ${
                        forAll ? 'text-[#FAF8F4]' : 'text-[#B39258]'
                      }`}
                    />
                  </div>
                </button>

                <div>
                  <p className="mb-2 text-[11px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr'
                      ? 'Ou sélectionner un ou plusieurs prénoms'
                      : 'Or select specific people'}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {individualTravelers.map((p) => {
                      const active = !forAll && selectedPeople.includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => togglePersonChip(p)}
                          className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] ${
                            active
                              ? 'border-[#B39258] bg-[#B39258] font-medium text-white'
                              : 'border-[#ECE7DE] bg-white font-normal text-[#143B2B] hover:border-[#B39258]'
                          }`}
                        >
                          <span className="truncate text-[14px]">{p}</span>
                          {active && <Check className="h-4 w-4 shrink-0 stroke-[2.2]" />}
                        </button>
                      );
                    })}
                    {(state.externalPeople ?? []).map((p) => {
                      const active = !forAll && selectedPeople.includes(p);
                      return (
                        <button
                          key={`ext-${p}`}
                          type="button"
                          onClick={() => togglePersonChip(p)}
                          className={`flex items-center justify-between gap-2 rounded-2xl border border-dashed px-3.5 py-3 text-left transition active:scale-[0.98] ${
                            active
                              ? 'border-[#7C2D36] bg-[#7C2D36] font-medium text-white'
                              : 'border-[#D8CEBC] bg-white/80 font-light text-[#5F7067] hover:border-[#7C2D36]/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[14px]">{p}</p>
                            <p
                              className={`text-[10px] ${
                                active ? 'text-white/80' : 'text-[#8A9690]'
                              }`}
                            >
                              {lang === 'fr' ? 'Hors voyage' : 'Non-traveller'}
                            </p>
                          </div>
                          {active && <Check className="h-4 w-4 shrink-0 stroke-[2.2]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 5: LABEL + QUICK SUGGESTIONS + PAID + OPTIONAL NOTE */}
            {quizStep === 5 && (
              <form id="expense-quiz-final-form" onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="quiz-expense-title-input"
                    className="mb-1.5 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                  >
                    {t.budget.labelField}
                  </label>
                  <input
                    id="quiz-expense-title-input"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      lang === 'fr'
                        ? 'Écrire un libellé ou choisir ci-dessous...'
                        : 'Type a label or pick below...'
                    }
                    className="w-full rounded-2xl border border-[#ECE7DE] bg-white px-4 py-3 text-[15px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />

                  {/* Quick Suggestions for chosen category */}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {suggestions.map((sug) => {
                      const active = title.trim().toLowerCase() === sug.toLowerCase();
                      return (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => setTitle(sug)}
                          className={`rounded-full px-3 py-1.5 text-[12px] transition active:scale-95 ${
                            active
                              ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                              : 'border border-[#ECE7DE] bg-white font-normal text-[#143B2B] hover:border-[#B39258]'
                          }`}
                        >
                          {sug}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!hideDaySelector && (
                  <div>
                    <label
                      htmlFor="quiz-expense-day-input"
                      className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                    >
                      {t.budget.dayField}
                    </label>
                    <select
                      id="quiz-expense-day-input"
                      value={dayId}
                      onChange={(e) => setDayId(e.target.value)}
                      className="w-full rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[13.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    >
                      <option value="global">{t.budget.globalTitle}</option>
                      {days.map((d) => {
                        const dl = getDayLabel(d, lang);
                        return (
                          <option key={d.id} value={d.id}>
                            {lang === 'fr' ? 'J' : 'D'}
                            {d.dayNumber} · {dl.dateShort} ({dl.weekdayShort})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {renderLinkedStepPicker('quiz', 'rounded-2xl')}

                {/* Paid Toggle Switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={paid}
                  onClick={() => setPaid((v) => !v)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#ECE7DE] bg-white px-4 py-3 text-left"
                >
                  <span className="text-[14px] font-normal text-[#143B2B]">
                    {t.budget.alreadyPaid}
                  </span>
                  <span
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      paid ? 'bg-[#143B2B]' : 'bg-[#D8CEBC]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                        paid ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>

                {/* Optional Note */}
                {showNoteField ? (
                  <div>
                    <label
                      htmlFor="quiz-expense-note-input"
                      className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                    >
                      {t.budget.noteField}
                    </label>
                    <input
                      id="quiz-expense-note-input"
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[13.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowNoteField(true)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-light text-[#5F7067] hover:text-[#143B2B]"
                  >
                    <Plus className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                    <span>
                      {lang === 'fr' ? 'Ajouter une note (optionnel)' : 'Add a note (optional)'}
                    </span>
                  </button>
                )}
              </form>
            )}
          </div>

          {/* Quiz Footer Action Button (shown on steps 1, 4, 5) */}
          {(quizStep === 1 || quizStep === 4 || quizStep === 5) && (
            <div className="shrink-0 border-t border-[#ECE7DE] bg-[#FAF8F4] px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {quizStep === 1 && (
                <button
                  type="button"
                  disabled={!hasValidAmount}
                  onClick={() => setQuizStep(2)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#143B2B] py-3.5 text-[14.5px] font-medium text-[#FAF8F4] transition active:scale-[0.99] disabled:opacity-40"
                >
                  <span>{lang === 'fr' ? 'Continuer' : 'Continue'}</span>
                  <ArrowRight className="h-4 w-4 stroke-[2]" />
                </button>
              )}

              {quizStep === 4 && (
                <button
                  type="button"
                  onClick={() => setQuizStep(5)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#143B2B] py-3.5 text-[14.5px] font-medium text-[#FAF8F4] transition active:scale-[0.99]"
                >
                  <span>
                    {lang === 'fr' ? 'Continuer' : 'Continue'}
                    {forAll
                      ? ` · ${lang === 'fr' ? 'Tous les voyageurs' : 'All travellers'}`
                      : selectedPeople.length > 0
                        ? ` · ${selectedPeople.join(', ')}`
                        : ''}
                  </span>
                  <ArrowRight className="h-4 w-4 stroke-[2]" />
                </button>
              )}

              {quizStep === 5 && (
                <button
                  id="save-expense-submit"
                  type="submit"
                  form="expense-quiz-final-form"
                  disabled={!title.trim() || !hasValidAmount}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#143B2B] py-3.5 text-[14.5px] font-medium text-[#FAF8F4] transition active:scale-[0.99] disabled:opacity-40"
                >
                  <Check className="h-4 w-4 stroke-[2.2]" />
                  <span>
                    {t.save}
                    {formattedActiveAmount ? ` · ${formattedActiveAmount}` : ''}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>,
      document.body
    );
  }

  // =========================================================================
  // FULL FORM MODE (Edit Expense, or switched from Quiz via "Complet")
  // =========================================================================
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center bg-[#143B2B]/35 p-0 backdrop-blur-xs sm:items-center sm:p-4`}
    >
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] shadow-xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[#ECE7DE] px-5 pt-4 pb-3">
          <div className="min-w-0">
            <h2
              id="expense-modal-title"
              className="font-editorial text-[24px] font-normal leading-tight text-[#143B2B]"
            >
              {initialExpense ? t.budget.editExpense : t.budget.newExpense}
            </h2>
            {modalSubtitle && (
              <p className="mt-0.5 truncate text-[11.5px] font-light text-[#5F7067]">
                {modalSubtitle}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!initialExpense && (
              <button
                type="button"
                onClick={() => setViewMode('quiz')}
                className="rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1 text-[11px] font-light text-[#5F7067] hover:border-[#B39258] hover:text-[#143B2B]"
              >
                {lang === 'fr' ? 'Mode guidé' : 'Guided'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B]"
            >
              <X className="h-4 w-4 stroke-[1.5]" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4 text-[13px] font-light">
            {!hideDaySelector && (
              <div>
                <label
                  htmlFor="expense-day-input"
                  className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                >
                  {t.budget.dayField}
                </label>
                <select
                  id="expense-day-input"
                  value={dayId}
                  onChange={(e) => setDayId(e.target.value)}
                  className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                >
                  <option value="global">{t.budget.globalTitle}</option>
                  {days.map((d) => {
                    const dl = getDayLabel(d, lang);
                    return (
                      <option key={d.id} value={d.id}>
                        {lang === 'fr' ? 'J' : 'D'}
                        {d.dayNumber} · {dl.dateShort} ({dl.weekdayShort})
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {renderLinkedStepPicker('full', 'rounded-xl')}

            <div>
              <label
                htmlFor="expense-title-input"
                className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
              >
                {t.budget.labelField}
              </label>
              <input
                id="expense-title-input"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex. Restaurant, billets, transport..."
                className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="expense-amount-input"
                  className="block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
                >
                  {amountFieldLabel}
                </label>
                {!sameCurrency && (
                  <div
                    role="radiogroup"
                    aria-label={lang === 'fr' ? 'Devise de saisie' : 'Input currency'}
                    className="inline-flex rounded-lg border border-[#ECE7DE] bg-white p-0.5"
                  >
                    <button
                      type="button"
                      id="expense-currency-trip"
                      onClick={() => setInputCurrency('trip')}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] transition ${
                        inputCurrency === 'trip'
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'font-light text-[#5F7067] hover:text-[#143B2B]'
                      }`}
                    >
                      {lang === 'fr' ? 'Voyage' : 'Trip'} · {tripCurrency}
                    </button>
                    <button
                      type="button"
                      id="expense-currency-home"
                      onClick={() => setInputCurrency('home')}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] transition ${
                        inputCurrency === 'home'
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'font-light text-[#5F7067] hover:text-[#143B2B]'
                      }`}
                    >
                      {lang === 'fr' ? 'Maison' : 'Home'} · {homeCurrency}
                    </button>
                  </div>
                )}
              </div>
              <input
                id="expense-amount-input"
                type="number"
                inputMode="decimal"
                required
                min="0"
                step="any"
                value={amountGbp}
                onChange={(e) => setAmountGbp(e.target.value)}
                placeholder="25.00"
                className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 font-normal text-[#143B2B] tabular-nums focus:border-[#143B2B] focus:outline-none"
              />
              {convertedPreview && (
                <p className="mt-1 text-[11px] font-light tabular-nums text-[#5F7067]">
                  ≈ {convertedPreview}
                </p>
              )}
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]">
                {t.budget.categoryField}
              </span>
              <div
                role="radiogroup"
                aria-label={t.budget.categoryField}
                className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-[#ECE7DE] bg-white p-2"
              >
                {EXPENSE_CATEGORIES.map((c) => {
                  const active = category === c;
                  return (
                    <button
                      key={c}
                      ref={active ? activeCategoryBtnRef : undefined}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setCategory(c)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] transition ${
                        active
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'border border-[#ECE7DE] bg-[#FAF8F4] font-light text-[#143B2B]'
                      }`}
                    >
                      {getCategoryLabel(c, lang)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]">
                {t.budget.paymentField}
              </span>
              <div
                role="radiogroup"
                aria-label={t.budget.paymentField}
                className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-[#ECE7DE] bg-white p-2"
              >
                {paymentOptions.map((method) => {
                  const active = paymentMethod === method;
                  const owner = state.paymentMethodOwners?.[method];
                  const label =
                    owner && !method.toLowerCase().includes(owner.toLowerCase())
                      ? `${method} (${owner})`
                      : method;
                  return (
                    <button
                      key={method}
                      ref={active ? activePaymentBtnRef : undefined}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPaymentMethod(method)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] transition ${
                        active
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'border border-[#ECE7DE] bg-[#FAF8F4] font-light text-[#143B2B]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
                <button
                  ref={paymentMethod === '' ? activePaymentBtnRef : undefined}
                  type="button"
                  role="radio"
                  aria-checked={paymentMethod === ''}
                  onClick={() => setPaymentMethod('')}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] transition ${
                    paymentMethod === ''
                      ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                      : 'border border-[#ECE7DE] bg-[#FAF8F4] font-light text-[#5F7067]'
                  }`}
                >
                  {t.budget.unspecified}
                </button>
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]">
                {t.budget.personField}
              </span>
              <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-[#ECE7DE] bg-white p-2">
                <button
                  ref={forAll ? activeTravelerBtnRef : undefined}
                  type="button"
                  onClick={() => {
                    setForAll((v) => !v);
                    setSelectedPeople([]);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] transition ${
                    forAll
                      ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                      : 'border border-[#ECE7DE] bg-[#FAF8F4] font-light text-[#5F7067]'
                  }`}
                >
                  {lang === 'fr' ? 'Tous' : 'Everyone'}
                </button>
                {individualTravelers.map((p) => {
                  const active = !forAll && selectedPeople.includes(p);
                  const isFirstSelected = !forAll && selectedPeople[0] === p;
                  return (
                    <button
                      key={p}
                      ref={isFirstSelected ? activeTravelerBtnRef : undefined}
                      type="button"
                      onClick={() => togglePersonChip(p)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] transition ${
                        active
                          ? 'bg-[#B39258] font-medium text-white'
                          : 'border border-[#ECE7DE] bg-[#FAF8F4] font-light text-[#143B2B]'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
                {(state.externalPeople ?? []).map((p) => {
                  const active = !forAll && selectedPeople.includes(p);
                  const isFirstSelected = !forAll && selectedPeople[0] === p;
                  return (
                    <button
                      key={`ext-${p}`}
                      ref={isFirstSelected ? activeTravelerBtnRef : undefined}
                      type="button"
                      onClick={() => togglePersonChip(p)}
                      title={lang === 'fr' ? 'Hors voyage' : 'Non-traveler'}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] transition ${
                        active
                          ? 'bg-[#7C2D36] font-medium text-white'
                          : 'border border-dashed border-[#D8CEBC] bg-[#FAF8F4] font-light text-[#5F7067]'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="expense-note-input"
                className="mb-1 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]"
              >
                {t.budget.noteField}
              </label>
              <input
                id="expense-note-input"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5">
              <input
                type="checkbox"
                checked={paid}
                onChange={(e) => setPaid(e.target.checked)}
                className="h-4 w-4 accent-[#143B2B]"
              />
              <span className="font-normal text-[#143B2B]">
                {t.budget.alreadyPaid}
              </span>
            </label>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#ECE7DE] bg-[#FAF8F4] px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {initialExpense && onDelete ? (
              <button
                type="button"
                onClick={() => {
                  onDelete();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#7C2D36]/25 bg-[#FCF5F5] px-3.5 py-2.5 text-[12px] font-normal text-[#7C2D36]"
              >
                <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                {t.delete}
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#ECE7DE] bg-white px-4 py-2.5 text-[12px] font-light text-[#5F7067]"
              >
                {t.cancel}
              </button>
              <button
                id="save-expense-submit"
                type="submit"
                className="rounded-xl bg-[#143B2B] px-5 py-2.5 text-[12px] font-normal text-[#FAF8F4]"
              >
                {t.save}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
