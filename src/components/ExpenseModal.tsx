import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, X } from 'lucide-react';
import {
  formatCurrencyAmount,
  getApproxRate,
  getCurrencyChipLabel,
} from '../data/currencies';
import { getCategoryLabel, getDayLabel, UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { Expense, ExpenseCategory } from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import {
  getIndividualTravelers,
  resolveExpensePeople,
} from '../utils/expensePeople';

const LAST_PAYMENT_STORAGE_PREFIX = 'carnet-last-payment-method-v1';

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

function loadLastPaymentMethod(
  userId: string | undefined,
  tripId: string | null,
  availableMethods: string[]
): string {
  if (typeof window === 'undefined') return '';
  const userKey = userId ?? 'anon';
  const keys = [
    ...(tripId ? [`${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}:${tripId}`] : []),
    `${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}`,
  ];
  try {
    for (const key of keys) {
      const saved = window.localStorage.getItem(key);
      if (saved && availableMethods.includes(saved)) {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return '';
}

function saveLastPaymentMethod(
  userId: string | undefined,
  tripId: string | null,
  method: string
): void {
  if (typeof window === 'undefined' || !method) return;
  const userKey = userId ?? 'anon';
  try {
    if (tripId) {
      window.localStorage.setItem(
        `${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}:${tripId}`,
        method
      );
    }
    window.localStorage.setItem(
      `${LAST_PAYMENT_STORAGE_PREFIX}:${userKey}`,
      method
    );
  } catch {
    // Ignore storage access errors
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
  useModalBackHandler(true, onClose);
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

  const [inputCurrency, setInputCurrency] = useState<'trip' | 'home'>('trip');
  const activeCurrencyCode =
    !sameCurrency && inputCurrency === 'home' ? homeCurrency : tripCurrency;
  const activeCurrencyChip = getCurrencyChipLabel(activeCurrencyCode);
  const amountFieldLabel =
    lang === 'fr'
      ? `Montant (${activeCurrencyChip}) *`
      : `Amount (${activeCurrencyChip}) *`;

  const initialAssigned = initialExpense
    ? resolveExpensePeople(initialExpense)
    : {
        forAll: defaultForAll ?? false,
        people: defaultForAll ? [] : (defaultPeople ?? []),
      };

  const [dayId, setDayId] = useState(initialExpense?.dayId ?? defaultDayId);
  const [title, setTitle] = useState(initialExpense?.title ?? defaultTitle ?? '');
  const [category, setCategory] = useState<ExpenseCategory>(
    initialExpense?.category ?? defaultCategory ?? 'repas'
  );
  const [amountGbp, setAmountGbp] = useState(
    initialExpense ? String(initialExpense.amountGbp) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState(() =>
    initialExpense
      ? (initialExpense.paymentMethod ?? '')
      : loadLastPaymentMethod(authUser?.id, activeTripId, state.paymentMethods)
  );
  const [forAll, setForAll] = useState(initialAssigned.forAll);
  const [selectedPeople, setSelectedPeople] = useState<string[]>(
    initialAssigned.people
  );
  const [paid, setPaid] = useState(initialExpense?.paid ?? defaultPaid ?? false);
  const [note, setNote] = useState(initialExpense?.note ?? '');

  const activeCategoryBtnRef = useRef<HTMLButtonElement | null>(null);
  const activePaymentBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeCategoryBtnRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
    });
    activePaymentBtnRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
    });
  }, []);

  const individualTravelers = useMemo(
    () => getIndividualTravelers(state.people),
    [state.people]
  );

  const parsedAmount = Number(amountGbp.replace(',', '.'));
  const hasValidAmount =
    amountGbp.trim() !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0;
  const convertedPreview =
    !sameCurrency && hasValidAmount
      ? inputCurrency === 'home'
        ? formatCurrencyAmount(parsedAmount / homePerTrip, tripCurrency, locale)
        : formatCurrencyAmount(parsedAmount * homePerTrip, homeCurrency, locale)
      : null;

  const togglePersonChip = (name: string) => {
    setForAll(false);
    setSelectedPeople((prev) =>
      prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name]
    );
  };

  const paymentOptions =
    paymentMethod && !state.paymentMethods.includes(paymentMethod)
      ? [...state.paymentMethods, paymentMethod]
      : state.paymentMethods;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(amountGbp.replace(',', '.'));
    if (!title.trim() || Number.isNaN(numeric) || numeric < 0) return;

    const amountInTrip =
      !sameCurrency && inputCurrency === 'home' ? numeric / homePerTrip : numeric;
    const cleanPeople = forAll ? [] : selectedPeople.filter(Boolean);

    if (paymentMethod) {
      saveLastPaymentMethod(authUser?.id, activeTripId, paymentMethod);
    }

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
      linkedStepId: initialExpense?.linkedStepId,
      linkedStepExpenseId: initialExpense?.linkedStepExpenseId,
      isTowerHamletsBenefit: initialExpense?.isTowerHamletsBenefit,
      savedGbp: initialExpense?.savedGbp,
    });
    onClose();
  };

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
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B]"
          >
            <X className="h-4 w-4 stroke-[1.5]" />
          </button>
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
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-normal uppercase tracking-wider text-[#5F7067]">
              {t.budget.personField}
            </span>
            <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-[#ECE7DE] bg-white p-2">
              <button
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
                return (
                  <button
                    key={p}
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
                return (
                  <button
                    key={`ext-${p}`}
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
