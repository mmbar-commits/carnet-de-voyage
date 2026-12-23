import { useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X } from 'lucide-react';
import {
  formatCurrencyAmount,
  getApproxRate,
  getCurrencyChipLabel,
} from '../data/currencies';
import {
  getTransportModeLabel,
  isValidTransportMode,
  TRANSPORT_MODES,
} from '../data/transports';
import {
  getBookingLabel,
  getCategoryLabel,
  getDayLabel,
  getKidRatingLabel,
  UI_TEXT,
} from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type {
  BookingStatus,
  ExpenseCategory,
  KidCompatibility,
  StepExpenseItem,
  StepKind,
  TransportMode,
  TripStep,
} from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import { computeStepCompatibility } from '../utils/compatibility';
import { getIndividualTravelers } from '../utils/expensePeople';
import { TransportModeIcon } from './TransportModeIcon';

interface StepModalProps {
  defaultDayId: string;
  initialStep?: TripStep;
  onClose: () => void;
  onSave: (data: Omit<TripStep, 'id' | 'order'>) => void;
  onDelete?: () => void;
}

const BOOKING_OPTIONS: BookingStatus[] = [
  'a_reserver',
  'reserve',
  'sur_place',
  'entree_libre',
];

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'logement',
  'activites',
  'repas',
  'courses',
  'transports',
  'shopping',
  'cadeaux',
  'extras',
];

function defaultCategoryForKind(kind?: StepKind): ExpenseCategory {
  if (kind === 'transport') return 'transports';
  if (kind === 'repas') return 'repas';
  return 'activites';
}

const KID_RATING_OPTIONS: KidCompatibility[] = ['Top', 'Adapté', 'Calme'];

export function StepModal({
  defaultDayId,
  initialStep,
  onClose,
  onSave,
  onDelete,
}: StepModalProps) {
  useModalBackHandler(true, onClose);
  const { days, state, lang } = useTrip();
  const t = UI_TEXT[lang];
  const tm = t.stepModal;
  const { tripCurrency, homeCurrency } = state.currencies;
  const sameCurrency = tripCurrency === homeCurrency;
  const homePerTrip = sameCurrency
    ? 1
    : state.rates.madPerGbp > 0
      ? state.rates.madPerGbp
      : getApproxRate(tripCurrency, homeCurrency);
  const tripCurrencyChip = getCurrencyChipLabel(tripCurrency);
  const toTripAmount = (amount: number, currency: 'trip' | 'home') =>
    !sameCurrency && currency === 'home' ? amount / homePerTrip : amount;

  const [dayId, setDayId] = useState(initialStep?.dayId ?? defaultDayId);
  const [kind, setKind] = useState<StepKind>(initialStep?.kind ?? 'activite');
  const [transportMode, setTransportMode] = useState<TransportMode>(
    isValidTransportMode(initialStep?.transportMode)
      ? initialStep.transportMode
      : 'avion'
  );
  const [timeStart, setTimeStart] = useState(initialStep?.timeStart ?? '10h30');
  const [timeEnd, setTimeEnd] = useState(initialStep?.timeEnd ?? '');
  const [title, setTitle] = useState(initialStep?.title ?? '');
  const [location, setLocation] = useState(initialStep?.location ?? '');
  const [transport, setTransport] = useState(initialStep?.transport ?? '');
  const [description, setDescription] = useState(initialStep?.description ?? '');
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>(
    initialStep?.bookingStatus ?? 'entree_libre'
  );
  const [minAgeStr, setMinAgeStr] = useState(
    typeof initialStep?.minAge === 'number' ? String(initialStep.minAge) : ''
  );
  const [travelerRatings, setTravelerRatings] = useState<
    Record<string, KidCompatibility>
  >(() => ({ ...(initialStep?.travelerRatings ?? {}) }));
  const [travelerNotes, setTravelerNotes] = useState<Record<string, string>>(
    () => ({ ...(initialStep?.travelerNotes ?? {}) })
  );
  const [costGbp, setCostGbp] = useState(
    typeof initialStep?.costGbp === 'number' ? String(initialStep.costGbp) : ''
  );
  const [costInputCurrency, setCostInputCurrency] = useState<'trip' | 'home'>('trip');
  const [costNote, setCostNote] = useState(initialStep?.costNote ?? '');
  const [allParticipants, setAllParticipants] = useState<boolean>(
    () => !(initialStep?.participants && initialStep.participants.length > 0)
  );
  const [participants, setParticipants] = useState<string[]>(() =>
    initialStep?.participants ? [...initialStep.participants] : []
  );
  const [stepExpenses, setStepExpenses] = useState<
    Array<{
      id: string;
      label: string;
      amountStr: string;
      inputCurrency: 'trip' | 'home';
      category: ExpenseCategory;
      forAll: boolean;
      people: string[];
    }>
  >(() =>
    (initialStep?.expenses ?? []).map((item) => ({
      id: item.id,
      label: item.label,
      amountStr: String(item.amount),
      inputCurrency: 'trip',
      category: item.category ?? defaultCategoryForKind(initialStep?.kind),
      forAll: Boolean(item.forAll) || (!item.people || item.people.length === 0),
      people: item.people ? [...item.people] : [],
    }))
  );

  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const individualTravelers = useMemo(
    () => getIndividualTravelers(state.people),
    [state.people]
  );

  const handleSelectAllParticipants = () => {
    setAllParticipants(true);
    setParticipants([]);
  };

  const handleToggleParticipant = (personName: string) => {
    setAllParticipants(false);
    setParticipants((prev) => {
      const next = prev.includes(personName)
        ? prev.filter((p) => p !== personName)
        : [...prev, personName];
      if (next.length === 0) {
        setAllParticipants(true);
        return [];
      }
      if (
        individualTravelers.length > 0 &&
        next.length === individualTravelers.length &&
        individualTravelers.every((tName) => next.includes(tName))
      ) {
        setAllParticipants(true);
        return [];
      }
      return next;
    });
  };

  const itemizedTotal = useMemo(() => {
    let sum = 0;
    for (const row of stepExpenses) {
      const n = Number(row.amountStr.replace(',', '.'));
      if (Number.isFinite(n) && n > 0) {
        sum +=
          !sameCurrency && row.inputCurrency === 'home' ? n / homePerTrip : n;
      }
    }
    return Math.round(sum * 100) / 100;
  }, [stepExpenses, sameCurrency, homePerTrip]);

  const parsedSingleCost = Number(costGbp.replace(',', '.'));
  const singleCostPreview =
    !sameCurrency &&
    stepExpenses.length === 0 &&
    costGbp.trim() !== '' &&
    Number.isFinite(parsedSingleCost) &&
    parsedSingleCost > 0
      ? costInputCurrency === 'home'
        ? formatCurrencyAmount(parsedSingleCost / homePerTrip, tripCurrency, locale)
        : formatCurrencyAmount(parsedSingleCost * homePerTrip, homeCurrency, locale)
      : null;

  const makeDraftExpenseId = () =>
    `sexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const handleAddStepExpense = () => {
    const defaultCat = defaultCategoryForKind(kind);
    const defaultForAll = allParticipants || participants.length === 0;
    const defaultPeople = defaultForAll ? [] : [...participants];
    setStepExpenses((prev) => {
      if (prev.length === 0) {
        const existingSingle = Number(costGbp.replace(',', '.'));
        if (costGbp.trim() !== '' && Number.isFinite(existingSingle) && existingSingle > 0) {
          return [
            {
              id: makeDraftExpenseId(),
              label: '',
              amountStr: String(existingSingle),
              inputCurrency: costInputCurrency,
              category: defaultCat,
              forAll: defaultForAll,
              people: defaultPeople,
            },
            {
              id: makeDraftExpenseId(),
              label: '',
              amountStr: '',
              inputCurrency: 'trip',
              category: defaultCat,
              forAll: defaultForAll,
              people: defaultPeople,
            },
          ];
        }
      }
      return [
        ...prev,
        {
          id: makeDraftExpenseId(),
          label: '',
          amountStr: '',
          inputCurrency: 'trip',
          category: defaultCat,
          forAll: defaultForAll,
          people: defaultPeople,
        },
      ];
    });
  };

  const handleRemoveStepExpense = (rowId: string) => {
    setStepExpenses((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleToggleExpenseAll = (rowId: string) => {
    setStepExpenses((prev) =>
      prev.map((r) =>
        r.id === rowId ? { ...r, forAll: true, people: [] } : r
      )
    );
  };

  const handleToggleExpensePerson = (rowId: string, personName: string) => {
    setStepExpenses((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const current = r.forAll ? [] : r.people;
        const exists = current.includes(personName);
        const nextPeople = exists
          ? current.filter((p) => p !== personName)
          : [...current, personName];
        if (nextPeople.length === 0) {
          return { ...r, forAll: true, people: [] };
        }
        return { ...r, forAll: false, people: nextPeople };
      })
    );
  };

  const isTransport = kind === 'transport';
  const parsedMinAge = useMemo(() => {
    const trimmed = minAgeStr.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 && n <= 99 ? Math.floor(n) : undefined;
  }, [minAgeStr]);

  const draftCompatibility = useMemo(() => {
    if (isTransport) return [];
    const draftStep: TripStep = {
      id: initialStep?.id ?? 'draft',
      dayId,
      order: initialStep?.order ?? 0,
      kind,
      timeStart: timeStart.trim() || '10h00',
      title: title.trim(),
      location: location.trim() || state.meta.destination,
      description: description.trim(),
      ayaRating: initialStep?.ayaRating ?? 'Adapté',
      ayaNote: initialStep?.ayaNote ?? '',
      adamRating: initialStep?.adamRating ?? 'Adapté',
      adamNote: initialStep?.adamNote ?? '',
      minAge: parsedMinAge,
      travelerRatings,
      travelerNotes,
      bookingStatus,
      done: false,
      tags: initialStep?.tags,
    };
    return computeStepCompatibility(
      draftStep,
      state.people,
      state.travelerAges,
      state.meta.isLondonDefault,
      lang
    );
  }, [
    isTransport,
    initialStep,
    dayId,
    kind,
    timeStart,
    title,
    location,
    description,
    parsedMinAge,
    travelerRatings,
    travelerNotes,
    bookingStatus,
    state.meta.destination,
    state.meta.isLondonDefault,
    state.people,
    state.travelerAges,
    lang,
  ]);

  const handleKindChange = (nextKind: StepKind) => {
    setKind(nextKind);
    if (nextKind === 'transport' && !isValidTransportMode(transportMode)) {
      setTransportMode('avion');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const parsedCost =
      costGbp.trim() === '' ? undefined : Number(costGbp.replace(',', '.'));
    const defaultDesc = isTransport
      ? tm.defaultTransportDescription
      : tm.defaultDescription;

    const cleanRatings: Record<string, KidCompatibility> = {};
    for (const [k, v] of Object.entries(travelerRatings)) {
      if (v) cleanRatings[k] = v;
    }
    const cleanNotes: Record<string, string> = {};
    for (const [k, v] of Object.entries(travelerNotes)) {
      if (v.trim()) cleanNotes[k] = v.trim();
    }

    const cleanExpenses: StepExpenseItem[] = [];
    for (const row of stepExpenses) {
      const amount = Number(row.amountStr.replace(',', '.'));
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const amountInTrip = toTripAmount(amount, row.inputCurrency);
      cleanExpenses.push({
        id: row.id,
        label: row.label.trim(),
        amount: Math.round(amountInTrip * 100) / 100,
        category: row.category,
        forAll: row.forAll || row.people.length === 0 ? true : undefined,
        people: !row.forAll && row.people.length > 0 ? row.people : undefined,
      });
    }

    const finalCost =
      cleanExpenses.length > 0
        ? Math.round(cleanExpenses.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
        : typeof parsedCost === 'number' && !Number.isNaN(parsedCost)
          ? Math.round(Math.max(0, toTripAmount(parsedCost, costInputCurrency)) * 100) / 100
          : undefined;

    onSave({
      dayId,
      kind,
      transportMode: isTransport ? transportMode : undefined,
      timeStart: timeStart.trim() || '10h00',
      timeEnd: timeEnd.trim() || undefined,
      title: title.trim(),
      location: location.trim() || state.meta.destination,
      transport: transport.trim() || undefined,
      description: description.trim() || defaultDesc,
      ayaRating: initialStep?.ayaRating ?? 'Adapté',
      ayaNote: initialStep?.ayaNote ?? '',
      adamRating: initialStep?.adamRating ?? 'Adapté',
      adamNote: initialStep?.adamNote ?? '',
      minAge: isTransport ? undefined : parsedMinAge,
      travelerRatings:
        !isTransport && Object.keys(cleanRatings).length > 0
          ? cleanRatings
          : undefined,
      travelerNotes:
        !isTransport && Object.keys(cleanNotes).length > 0
          ? cleanNotes
          : undefined,
      bookingStatus,
      done: initialStep?.done ?? false,
      costGbp: finalCost,
      expenses: cleanExpenses.length > 0 ? cleanExpenses : undefined,
      costNote: costNote.trim() || undefined,
      isTowerHamletsBenefit: initialStep?.isTowerHamletsBenefit,
      fullPriceGbp: initialStep?.fullPriceGbp,
      tags: initialStep?.tags,
      bonusActivityId: initialStep?.bonusActivityId,
      participants:
        !allParticipants && participants.length > 0 ? participants : undefined,
    });
    onClose();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="step-modal-title"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E7E2D8] bg-[#FAF8F4] shadow-xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[#E7E2D8] px-5 pt-4 pb-3">
          <h2
            id="step-modal-title"
            className="font-editorial text-[24px] font-semibold text-[#143B2B]"
          >
            {initialStep ? t.editStep : t.newStep}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tm.close}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E7E2D8] bg-white text-[#143B2B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4 text-[13px]">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#E7E2D8] bg-white p-1">
            {(
              [
                ['activite', t.activity],
                ['repas', t.meal],
                ['transport', t.transport],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                id={`step-kind-${val}`}
                type="button"
                aria-pressed={kind === val}
                onClick={() => handleKindChange(val)}
                className={`rounded-lg py-1.5 text-[12px] font-medium transition ${
                  kind === val
                    ? val === 'repas'
                      ? 'bg-[#EFE1C6] text-[#5C3F17]'
                      : val === 'transport'
                        ? 'bg-[#E4EFE9] text-[#143B2B]'
                        : 'bg-[#143B2B] text-[#FAF8F4]'
                    : 'text-[#5F7067] hover:text-[#143B2B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isTransport && (
            <div id="transport-mode-selector">
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {tm.transportModeLabel}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {TRANSPORT_MODES.map((mode) => {
                  const active = transportMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      id={`transport-mode-${mode.id}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTransportMode(mode.id)}
                      className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11.5px] font-medium transition ${
                        active
                          ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4] shadow-xs'
                          : 'border-[#ECE7DE] bg-[#FFFFFF] text-[#4C6358] hover:border-[#143B2B]/40 hover:text-[#143B2B]'
                      }`}
                    >
                      <TransportModeIcon
                        mode={mode.id}
                        className="h-3.5 w-3.5 shrink-0 stroke-[1.7]"
                      />
                      <span className="truncate">
                        {getTransportModeLabel(mode.id, lang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {tm.day}
              </label>
              <select
                value={dayId}
                onChange={(e) => setDayId(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              >
                {days.map((d) => {
                  const dl = getDayLabel(d, lang);
                  return (
                    <option key={d.id} value={d.id}>
                      {lang === 'fr' ? 'J' : 'D'}
                      {d.dayNumber} · {dl.dateShort}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {tm.start}
              </label>
              <input
                type="text"
                value={timeStart}
                onChange={(e) => setTimeStart(e.target.value)}
                placeholder="10h00"
                className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {tm.end}
              </label>
              <input
                type="text"
                value={timeEnd}
                onChange={(e) => setTimeEnd(e.target.value)}
                placeholder="12h00"
                className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
              {tm.titleLabel}
            </label>
            <input
              id="step-title-input"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                isTransport ? tm.transportTitlePlaceholder : tm.titlePlaceholder
              }
              className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {isTransport ? tm.transportLocationLabel : tm.locationLabel}
              </label>
              <input
                id="step-location-input"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={
                  isTransport
                    ? tm.transportLocationPlaceholder
                    : state.meta.destination
                }
                className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {isTransport ? tm.transportDetailsLabel : tm.accessLabel}
              </label>
              <input
                id="step-transport-input"
                type="text"
                value={transport}
                onChange={(e) => setTransport(e.target.value)}
                placeholder={
                  isTransport
                    ? tm.transportDetailsPlaceholder
                    : tm.accessPlaceholder
                }
                className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
              {tm.descriptionLabel}
            </label>
            <textarea
              id="step-description-input"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isTransport ? tm.transportDescriptionPlaceholder : undefined
              }
              className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
            />
          </div>

          {individualTravelers.length > 0 && (
            <div id="step-participants-selector">
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {lang === 'fr' ? 'Participants' : 'Participants'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  id="step-participants-all"
                  aria-pressed={allParticipants}
                  onClick={handleSelectAllParticipants}
                  className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                    allParticipants
                      ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                      : 'border-[#E7E2D8] bg-white text-[#4C6358] hover:border-[#143B2B]/40'
                  }`}
                >
                  {lang === 'fr' ? 'Tous les voyageurs' : 'All travelers'}
                </button>
                {individualTravelers.map((personName) => {
                  const selected =
                    !allParticipants && participants.includes(personName);
                  return (
                    <button
                      key={personName}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleParticipant(personName)}
                      className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                        selected
                          ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                          : 'border-[#E7E2D8] bg-white text-[#4C6358] hover:border-[#143B2B]/40'
                      }`}
                    >
                      {personName}
                    </button>
                  );
                })}
                {(state.externalPeople ?? []).map((extName) => {
                  const selected =
                    !allParticipants && participants.includes(extName);
                  return (
                    <button
                      key={`ext-${extName}`}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleParticipant(extName)}
                      className={`rounded-full border border-dashed px-2.5 py-1 text-[11.5px] font-medium transition ${
                        selected
                          ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                          : 'border-[#D8CEBE] bg-[#FAF8F4] text-[#5F7067] hover:border-[#143B2B]/40'
                      }`}
                    >
                      {extName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 items-start gap-2.5">
            <div>
              <div className="mb-1 flex h-6 items-center">
                <label
                  htmlFor="step-booking-select"
                  className="block truncate text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]"
                >
                  {tm.bookingStatusLabel}
                </label>
              </div>
              <select
                id="step-booking-select"
                value={bookingStatus}
                onChange={(e) =>
                  setBookingStatus(e.target.value as BookingStatus)
                }
                className="h-[38px] w-full rounded-xl border border-[#E7E2D8] bg-white px-3 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              >
                {BOOKING_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {getBookingLabel(status, lang)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="mb-1 flex h-6 items-center justify-between gap-1.5">
                <label
                  htmlFor="step-cost-input"
                  className="block truncate text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]"
                >
                  {stepExpenses.length > 0
                    ? lang === 'fr'
                      ? `Total auto (${tripCurrencyChip})`
                      : `Auto total (${tripCurrencyChip})`
                    : sameCurrency
                      ? `${tm.costLabel} (${tripCurrencyChip})`
                      : tm.costLabel}
                </label>
                {stepExpenses.length === 0 && !sameCurrency && (
                  <div className="inline-flex shrink-0 rounded-md border border-[#E7E2D8] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setCostInputCurrency('trip')}
                      className={`rounded px-1.5 py-0.5 text-[10px] leading-none transition ${
                        costInputCurrency === 'trip'
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'font-light text-[#5F7067]'
                      }`}
                    >
                      {tripCurrency}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCostInputCurrency('home')}
                      className={`rounded px-1.5 py-0.5 text-[10px] leading-none transition ${
                        costInputCurrency === 'home'
                          ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                          : 'font-light text-[#5F7067]'
                      }`}
                    >
                      {homeCurrency}
                    </button>
                  </div>
                )}
              </div>
              {stepExpenses.length > 0 ? (
                <div className="flex h-[38px] items-center justify-between rounded-xl border border-[#DFD8C9] bg-[#F5F1E8] px-3 font-medium tabular-nums text-[#143B2B]">
                  <span>
                    {formatCurrencyAmount(
                      itemizedTotal,
                      state.currencies.tripCurrency,
                      locale
                    )}
                  </span>
                  <span className="text-[11px] font-light text-[#5F7067]">
                    {stepExpenses.length}{' '}
                    {lang === 'fr' ? 'dép.' : 'exp.'}
                  </span>
                </div>
              ) : (
                <>
                  <input
                    id="step-cost-input"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={costGbp}
                    onChange={(e) => setCostGbp(e.target.value)}
                    placeholder="0"
                    className="h-[38px] w-full rounded-xl border border-[#E7E2D8] bg-white px-3 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                  {singleCostPreview && (
                    <p className="mt-1 text-[10.5px] font-light tabular-nums text-[#5F7067]">
                      ≈ {singleCostPreview}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Itemized expenses inside step */}
          <div className="space-y-2 rounded-2xl border border-[#E7E2D8] bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                  {lang === 'fr' ? 'Dépenses détaillées' : 'Itemized expenses'}
                </p>
                <p className="text-[11px] font-light text-[#5F7067]">
                  {lang === 'fr'
                    ? 'Ajoutez plusieurs dépenses, somme calculée automatiquement.'
                    : 'Add multiple expenses — summed automatically.'}
                </p>
              </div>
              <button
                type="button"
                id="add-step-expense-btn"
                onClick={handleAddStepExpense}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#143B2B]/20 bg-[#FAF8F4] px-2.5 py-1.5 text-[11.5px] font-medium text-[#143B2B] hover:bg-[#EFECE4]"
              >
                <Plus className="h-3.5 w-3.5 stroke-[1.7] text-[#B39258]" />
                <span>{lang === 'fr' ? 'Dépense' : 'Expense'}</span>
              </button>
            </div>

            {stepExpenses.length > 0 && (
              <div className="space-y-2.5 pt-1">
                {stepExpenses.map((row, idx) => (
                  <div
                    key={row.id}
                    className="space-y-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] p-2.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={row.label}
                        onChange={(e) =>
                          setStepExpenses((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, label: e.target.value } : r
                            )
                          )
                        }
                        placeholder={
                          lang === 'fr'
                            ? `Dépense ${idx + 1} (ex. Billets, Glaces...)`
                            : `Expense ${idx + 1} (e.g. Tickets, Snacks...)`
                        }
                        className="min-w-0 flex-1 rounded-lg border border-[#E7E2D8] bg-white px-2.5 py-1.5 text-[12px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={row.amountStr}
                        onChange={(e) =>
                          setStepExpenses((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, amountStr: e.target.value } : r
                            )
                          )
                        }
                        placeholder="0"
                        className="w-20 shrink-0 rounded-lg border border-[#E7E2D8] bg-white px-2 py-1.5 text-right text-[12px] tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                      {!sameCurrency && (
                        <button
                          type="button"
                          onClick={() =>
                            setStepExpenses((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? {
                                      ...r,
                                      inputCurrency:
                                        r.inputCurrency === 'trip' ? 'home' : 'trip',
                                    }
                                  : r
                              )
                            )
                          }
                          title={
                            lang === 'fr'
                              ? 'Changer devise voyage / maison'
                              : 'Switch trip / home currency'
                          }
                          className={`shrink-0 rounded-lg border px-1.5 py-1.5 text-[10.5px] font-medium transition ${
                            row.inputCurrency === 'home'
                              ? 'border-[#B39258] bg-[#F8F3E9] text-[#83662F]'
                              : 'border-[#E7E2D8] bg-white text-[#143B2B]'
                          }`}
                        >
                          {row.inputCurrency === 'home' ? homeCurrency : tripCurrency}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveStepExpense(row.id)}
                        aria-label={t.delete}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#5F7067] hover:bg-[#FDF3F4] hover:text-[#7C2D36]"
                      >
                        <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {EXPENSE_CATEGORIES.map((cat) => {
                        const selected = row.category === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() =>
                              setStepExpenses((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, category: cat } : r
                                )
                              )
                            }
                            className={`rounded-lg px-2 py-0.5 text-[10.5px] transition ${
                              selected
                                ? 'border border-[#143B2B] bg-[#EEF5F1] font-medium text-[#143B2B]'
                                : 'border border-[#ECE7DE] bg-white font-light text-[#5F7067] hover:border-[#B39258]/60'
                            }`}
                          >
                            {getCategoryLabel(cat, lang)}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleExpenseAll(row.id)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] transition ${
                          row.forAll
                            ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                            : 'border border-[#ECE7DE] bg-white font-light text-[#5F7067]'
                        }`}
                      >
                        {lang === 'fr' ? 'Tous' : 'Everyone'}
                      </button>
                      {individualTravelers.map((personName) => {
                        const selected = !row.forAll && row.people.includes(personName);
                        return (
                          <button
                            key={personName}
                            type="button"
                            onClick={() => handleToggleExpensePerson(row.id, personName)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] transition ${
                              selected
                                ? 'bg-[#B39258] font-medium text-white'
                                : 'border border-[#ECE7DE] bg-white font-light text-[#143B2B]'
                            }`}
                          >
                            {personName}
                          </button>
                        );
                      })}
                      {(state.externalPeople ?? []).map((personName) => {
                        const selected = !row.forAll && row.people.includes(personName);
                        return (
                          <button
                            key={`ext-${personName}`}
                            type="button"
                            onClick={() => handleToggleExpensePerson(row.id, personName)}
                            title={lang === 'fr' ? 'Hors voyage' : 'Non-traveler'}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] transition ${
                              selected
                                ? 'bg-[#7C2D36] font-medium text-white'
                                : 'border border-dashed border-[#D8CEBC] bg-white font-light text-[#5F7067]'
                            }`}
                          >
                            {personName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
              {tm.costNoteLabel}
            </label>
            <input
              type="text"
              value={costNote}
              onChange={(e) => setCostNote(e.target.value)}
              placeholder={
                isTransport
                  ? tm.transportCostNotePlaceholder
                  : tm.costNotePlaceholder
              }
              className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
            />
          </div>

          {!isTransport && (
            <div className="space-y-2.5 rounded-2xl border border-[#E7E2D8] bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                    {lang === 'fr'
                      ? 'Compatibilité voyageurs'
                      : 'Traveller compatibility'}
                  </p>
                  <p className="text-[11px] font-light text-[#5F7067]">
                    {lang === 'fr'
                      ? 'Calculée automatiquement selon l’âge des voyageurs'
                      : 'Automatically computed from traveller ages'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="step-min-age-input"
                    className="text-[11px] font-medium text-[#4C6358]"
                  >
                    {lang === 'fr' ? 'Âge min.' : 'Min. age'}
                  </label>
                  <input
                    id="step-min-age-input"
                    type="number"
                    min={0}
                    max={99}
                    value={minAgeStr}
                    onChange={(e) => setMinAgeStr(e.target.value)}
                    placeholder="—"
                    className="w-14 rounded-lg border border-[#E7E2D8] bg-[#FAF8F4] px-2 py-1 text-center text-[12px] tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
              </div>

              {draftCompatibility.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {draftCompatibility.map((item) => {
                    const manualRating = travelerRatings[item.name] ?? '';
                    const manualNote = travelerNotes[item.name] ?? '';
                    return (
                      <div
                        key={item.name}
                        className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] p-2.5"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-1.5">
                          <span
                            className={`text-[11.5px] font-semibold ${
                              item.belowMinAge ? 'text-[#7C2D36]' : 'text-[#143B2B]'
                            }`}
                          >
                            {item.name}
                            {typeof item.age === 'number'
                              ? ` (${item.age} ${t.infos.peopleYearsUnit})`
                              : ''}
                          </span>
                          <select
                            value={manualRating}
                            onChange={(e) => {
                              const val = e.target.value as '' | KidCompatibility;
                              setTravelerRatings((prev) => {
                                const next = { ...prev };
                                if (!val) {
                                  delete next[item.name];
                                } else {
                                  next[item.name] = val;
                                }
                                return next;
                              });
                            }}
                            className="rounded-lg border border-[#E7E2D8] bg-white px-2 py-0.5 text-[11px] text-[#143B2B]"
                          >
                            <option value="">
                              {lang === 'fr' ? 'Auto' : 'Auto'} ·{' '}
                              {getKidRatingLabel(item.rating, lang)}
                            </option>
                            {KID_RATING_OPTIONS.map((rating) => (
                              <option key={rating} value={rating}>
                                {getKidRatingLabel(rating, lang)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          type="text"
                          value={manualNote}
                          onChange={(e) =>
                            setTravelerNotes((prev) => ({
                              ...prev,
                              [item.name]: e.target.value,
                            }))
                          }
                          placeholder={item.note}
                          className="w-full rounded-lg border border-[#E7E2D8] bg-white px-2.5 py-1.5 text-[12px] text-[#143B2B] placeholder:text-[#5F7067]/70"
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl bg-[#FAF8F4] px-3 py-2 text-[11.5px] font-light text-[#5F7067]">
                  {lang === 'fr'
                    ? 'Précisez l’âge des voyageurs dans Infos → Voyageurs pour calculer automatiquement la compatibilité.'
                    : 'Set traveller ages in Info → Travellers to compute compatibility automatically.'}
                </p>
              )}
            </div>
          )}

          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#E7E2D8] bg-[#FAF8F4] px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {initialStep && onDelete ? (
              <button
                type="button"
                onClick={() => {
                  onDelete();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#7C2D36]/30 bg-[#FDF3F4] px-3.5 py-2.5 text-[12.5px] font-semibold text-[#7C2D36]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t.delete}
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#E7E2D8] bg-white px-4 py-2.5 text-[12.5px] font-semibold text-[#4C6358]"
              >
                {t.cancel}
              </button>
              <button
                id="step-save-btn"
                type="submit"
                className="rounded-xl bg-[#143B2B] px-5 py-2.5 text-[12.5px] font-semibold text-[#FAF8F4] shadow-xs hover:bg-[#1E543E]"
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
