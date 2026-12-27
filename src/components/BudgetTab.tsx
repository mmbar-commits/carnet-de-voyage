import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { formatCurrencyAmount, getCurrencyChipLabel } from '../data/currencies';
import { getCategoryLabel, getDayLabel, UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { DisplayCurrency, Expense, ExpenseCategory, TripDay } from '../types/trip';
import {
  formatExpensePeopleLabel,
  getIndividualTravelers,
  resolveExpensePeople,
} from '../utils/expensePeople';
import {
  getDefaultDayIdForTrip,
  parseStepStartMinutes,
} from '../utils/tripDay';
import { ExpenseCategoryIcon } from './ExpenseCategoryIcon';
import { ExpenseModal } from './ExpenseModal';

const ALL_CATEGORIES: ExpenseCategory[] = [
  'logement',
  'activites',
  'repas',
  'courses',
  'transports',
  'shopping',
  'cadeaux',
  'extras',
];

export function BudgetTab() {
  const {
    lang,
    state,
    days,
    canEdit,
    toggleExpensePaid,
    addExpense,
    updateExpense,
    deleteExpense,
    updateRates,
    updateBudgetGoal,
  } = useTrip();

  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const isLondon = Boolean(state.meta.isLondonDefault);

  const dayMap = useMemo<Record<string, TripDay>>(
    () => Object.fromEntries(days.map((d) => [d.id, d])),
    [days]
  );

  const [currency, setCurrency] = useState<DisplayCurrency>('trip');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>(
    'all'
  );
  const [showRatesEditor, setShowRatesEditor] = useState(false);
  const [editingBudgetGoal, setEditingBudgetGoal] = useState(false);
  const [budgetGoalDraft, setBudgetGoalDraft] = useState('');

  // All dropdowns closed by default
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [expandedCategories, setExpandedCategories] = useState<
    Record<string, boolean>
  >({});
  const [expandedPayments, setExpandedPayments] = useState<
    Record<string, boolean>
  >({});
  const [expandedPayers, setExpandedPayers] = useState<Record<string, boolean>>(
    {}
  );
  const [expandedPeople, setExpandedPeople] = useState<Record<string, boolean>>(
    {}
  );

  const [modalDayId, setModalDayId] = useState<string | null>(null);
  const [editingExpense, setEditingExpense] = useState<Expense | undefined>(
    undefined
  );

  useEffect(() => {
    const onTabReclick = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab !== 'budget' || days.length === 0) return;
      const targetDayId = getDefaultDayIdForTrip(days, state.meta.timezone);
      setCategoryFilter('all');
      setExpandedDays((prev) => ({ ...prev, [targetDayId]: true }));
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const el = document.getElementById(`budget-group-${targetDayId}`);
          const container = document.getElementById('app-scroll-container');
          if (el && container) {
            const containerRect = container.getBoundingClientRect();
            const elRect = el.getBoundingClientRect();
            const top = Math.max(
              0,
              container.scrollTop + (elRect.top - containerRect.top) - 12
            );
            container.scrollTo({ top, behavior: 'smooth' });
          } else {
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
    };
    window.addEventListener('carnet:tab-reclick', onTabReclick);
    return () => window.removeEventListener('carnet:tab-reclick', onTabReclick);
  }, [days, state.meta.timezone]);

  const { madPerGbp, eurPerGbp } = state.rates;
  const { tripCurrency, homeCurrency } = state.currencies;
  const sameCurrency = tripCurrency === homeCurrency;
  const homePerTrip = sameCurrency ? 1 : madPerGbp;

  const rateEditorLabel =
    lang === 'fr'
      ? `Taux de change (1 ${tripCurrency} en ${homeCurrency})`
      : `Exchange rate (1 ${tripCurrency} in ${homeCurrency})`;

  const formatPrimary = (amountInTrip: number) =>
    currency === 'trip' || sameCurrency
      ? formatCurrencyAmount(amountInTrip, tripCurrency, locale)
      : formatCurrencyAmount(amountInTrip * homePerTrip, homeCurrency, locale);

  const formatSecondary = (amountInTrip: number): string | null => {
    if (sameCurrency) return null;
    return currency === 'trip'
      ? formatCurrencyAmount(amountInTrip * homePerTrip, homeCurrency, locale)
      : formatCurrencyAmount(amountInTrip, tripCurrency, locale);
  };

  const sortedExpenses = useMemo(() => {
    const dayIndexMap = new Map<string, number>();
    days.forEach((d, idx) => dayIndexMap.set(d.id, idx));

    const stepById = new Map(state.steps.map((s) => [s.id, s]));

    const getDayRank = (dayId: string): number => {
      if (dayId === 'global') return -1;
      const idx = dayIndexMap.get(dayId);
      return idx !== undefined ? idx : days.length;
    };

    return state.expenses
      .map((exp, originalIndex) => ({ exp, originalIndex }))
      .sort((a, b) => {
        const dayDiff = getDayRank(a.exp.dayId) - getDayRank(b.exp.dayId);
        if (dayDiff !== 0) return dayDiff;

        const stepA = a.exp.linkedStepId ? stepById.get(a.exp.linkedStepId) : undefined;
        const stepB = b.exp.linkedStepId ? stepById.get(b.exp.linkedStepId) : undefined;

        const minsA = stepA ? parseStepStartMinutes(stepA.timeStart) : Number.MAX_SAFE_INTEGER;
        const minsB = stepB ? parseStepStartMinutes(stepB.timeStart) : Number.MAX_SAFE_INTEGER;
        if (minsA !== minsB) return minsA - minsB;

        const orderA = stepA ? stepA.order : Number.MAX_SAFE_INTEGER;
        const orderB = stepB ? stepB.order : Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;

        return a.originalIndex - b.originalIndex;
      })
      .map(({ exp }) => exp);
  }, [state.expenses, state.steps, days]);

  const filteredExpenses = useMemo(() => {
    if (categoryFilter === 'all') return sortedExpenses;
    return sortedExpenses.filter((e) => e.category === categoryFilter);
  }, [sortedExpenses, categoryFilter]);

  const totals = useMemo(() => {
    let total = 0;
    let paid = 0;
    let actualSavedTh = 0;
    for (const exp of filteredExpenses) {
      total += exp.amountGbp;
      if (exp.paid) paid += exp.amountGbp;
    }
    for (const exp of state.expenses) {
      if (exp.isTowerHamletsBenefit && exp.savedGbp) {
        actualSavedTh += exp.savedGbp;
      }
    }
    return {
      total,
      paid,
      remaining: Math.max(0, total - paid),
      paidPct: total > 0 ? Math.round((paid / total) * 100) : 0,
      savedTh: actualSavedTh > 0 ? actualSavedTh : isLondon ? 120 : 0,
      showThSavings: isLondon || actualSavedTh > 0,
    };
  }, [filteredExpenses, state.expenses, isLondon]);

  const dayGroups = useMemo(() => {
    const list: {
      id: string;
      badge: string;
      title: string;
      items: Expense[];
      subtotalGbp: number;
    }[] = [
      {
        id: 'global',
        badge: t.budget.globalBadge,
        title: t.budget.globalTitle,
        items: filteredExpenses.filter((e) => e.dayId === 'global'),
        subtotalGbp: 0,
      },
      ...days.map((day) => {
        const dl = getDayLabel(day, lang);
        return {
          id: day.id,
          badge: `${lang === 'fr' ? 'J' : 'D'}${day.dayNumber}`,
          title: `${dl.weekdayFull} ${dl.dateShort}`,
          items: filteredExpenses.filter((e) => e.dayId === day.id),
          subtotalGbp: 0,
        };
      }),
    ];

    return list.map((g) => ({
      ...g,
      subtotalGbp: g.items.reduce((sum, i) => sum + i.amountGbp, 0),
    }));
  }, [filteredExpenses, days, lang, t.budget.globalBadge, t.budget.globalTitle]);

  const categoryGroups = useMemo(() => {
    return ALL_CATEGORIES.map((cat) => {
      const items = sortedExpenses.filter((e) => e.category === cat);
      return {
        id: cat,
        title: getCategoryLabel(cat, lang),
        items,
        subtotalGbp: items.reduce((sum, i) => sum + i.amountGbp, 0),
      };
    }).sort((a, b) => b.subtotalGbp - a.subtotalGbp);
  }, [sortedExpenses, lang]);

  const paymentGroups = useMemo(() => {
    const known = new Set<string>(state.paymentMethods);
    const extras = new Set<string>();
    for (const exp of sortedExpenses) {
      if (exp.paymentMethod && !known.has(exp.paymentMethod)) {
        extras.add(exp.paymentMethod);
      }
    }

    const orderedMethods = [...state.paymentMethods, ...Array.from(extras)];
    const groups = orderedMethods.map((method) => {
      const items = sortedExpenses.filter((e) => e.paymentMethod === method);
      const owner = state.paymentMethodOwners?.[method];
      const title =
        owner && !method.toLowerCase().includes(owner.toLowerCase())
          ? `${method} · ${owner}`
          : method;
      return {
        id: method,
        title,
        items,
        subtotalGbp: items.reduce((sum, i) => sum + i.amountGbp, 0),
      };
    });

    const unspecifiedItems = sortedExpenses.filter((e) => !e.paymentMethod);
    groups.push({
      id: 'non_precise',
      title: t.budget.unspecified,
      items: unspecifiedItems,
      subtotalGbp: unspecifiedItems.reduce((sum, i) => sum + i.amountGbp, 0),
    });

    return groups.sort((a, b) => b.subtotalGbp - a.subtotalGbp);
  }, [sortedExpenses, state.paymentMethods, state.paymentMethodOwners, t.budget.unspecified]);

  const payerGroups = useMemo(() => {
    const ownersMap = state.paymentMethodOwners ?? {};
    const externalSet = new Set<string>(state.externalPeople ?? []);
    const activeOwners = new Set<string>();

    for (const owner of Object.values(ownersMap)) {
      if (owner && owner.trim()) activeOwners.add(owner.trim());
    }

    const individualTravelers = getIndividualTravelers(state.people);
    const orderedPayers = Array.from(
      new Set([
        ...individualTravelers.filter((p) => activeOwners.has(p)),
        ...(state.externalPeople ?? []).filter((p) => activeOwners.has(p)),
        ...Array.from(activeOwners),
      ])
    );

    const groups = orderedPayers.map((payerName) => {
      const items = sortedExpenses.filter(
        (e) => e.paymentMethod && ownersMap[e.paymentMethod] === payerName
      );
      const isExternal = externalSet.has(payerName);
      return {
        id: payerName,
        title: isExternal
          ? `${payerName} · ${lang === 'fr' ? 'Hors voyage' : 'Non-traveler'}`
          : payerName,
        items,
        subtotalGbp: items.reduce((sum, i) => sum + i.amountGbp, 0),
      };
    });

    const unspecifiedItems = sortedExpenses.filter(
      (e) => !e.paymentMethod || !ownersMap[e.paymentMethod]
    );
    groups.push({
      id: 'non_precise_payer',
      title: t.budget.unspecified,
      items: unspecifiedItems,
      subtotalGbp: unspecifiedItems.reduce((sum, i) => sum + i.amountGbp, 0),
    });

    return groups.sort((a, b) => b.subtotalGbp - a.subtotalGbp);
  }, [
    sortedExpenses,
    state.paymentMethodOwners,
    state.people,
    state.externalPeople,
    t.budget.unspecified,
    lang,
  ]);

  const peopleGroups = useMemo(() => {
    const individualTravelers = getIndividualTravelers(state.people);
    const externalList = state.externalPeople ?? [];
    const externalSet = new Set<string>(externalList);
    const known = new Set<string>([...individualTravelers, ...externalList]);
    const extras = new Set<string>();
    const unspecifiedItems: Array<{
      exp: Expense;
      shareGbp: number;
      isDistributed: boolean;
    }> = [];

    for (const exp of sortedExpenses) {
      const resolved = resolveExpensePeople(exp);
      if (resolved.forAll) {
        if (individualTravelers.length === 0) {
          unspecifiedItems.push({
            exp,
            shareGbp: exp.amountGbp,
            isDistributed: false,
          });
        }
      } else if (resolved.people.length === 0) {
        unspecifiedItems.push({
          exp,
          shareGbp: exp.amountGbp,
          isDistributed: false,
        });
      } else {
        for (const p of resolved.people) {
          if (!known.has(p)) extras.add(p);
        }
      }
    }

    const groups: Array<{
      id: string;
      title: string;
      entries: Array<{
        exp: Expense;
        shareGbp: number;
        isDistributed: boolean;
      }>;
      subtotalGbp: number;
    }> = [];

    const orderedPeople = Array.from(
      new Set([...individualTravelers, ...externalList, ...Array.from(extras)])
    );
    const travelerSet = new Set<string>(individualTravelers);

    for (const personName of orderedPeople) {
      const entries: Array<{
        exp: Expense;
        shareGbp: number;
        isDistributed: boolean;
      }> = [];
      let subtotalGbp = 0;

      for (const exp of sortedExpenses) {
        const resolved = resolveExpensePeople(exp);
        if (resolved.forAll && travelerSet.has(personName) && individualTravelers.length > 0) {
          const share = exp.amountGbp / individualTravelers.length;
          entries.push({
            exp,
            shareGbp: share,
            isDistributed: individualTravelers.length > 1,
          });
          subtotalGbp += share;
        } else if (!resolved.forAll && resolved.people.includes(personName)) {
          const share = exp.amountGbp / resolved.people.length;
          entries.push({
            exp,
            shareGbp: share,
            isDistributed: resolved.people.length > 1,
          });
          subtotalGbp += share;
        }
      }

      const isExternal = externalSet.has(personName);
      groups.push({
        id: personName,
        title: isExternal
          ? `${personName} · ${lang === 'fr' ? 'Hors voyage' : 'Non-traveler'}`
          : personName,
        entries,
        subtotalGbp: Math.round(subtotalGbp * 100) / 100,
      });
    }

    groups.push({
      id: 'non_precise_person',
      title: t.budget.unspecified,
      entries: unspecifiedItems,
      subtotalGbp: unspecifiedItems.reduce((sum, i) => sum + i.shareGbp, 0),
    });

    return groups.sort((a, b) => b.subtotalGbp - a.subtotalGbp);
  }, [sortedExpenses, state.people, state.externalPeople, t.budget.unspecified, lang]);

  const allDaysExpanded = dayGroups.every((g) => Boolean(expandedDays[g.id]));
  const setAllDaysExpanded = (expanded: boolean) => {
    const next: Record<string, boolean> = {};
    dayGroups.forEach((g) => {
      next[g.id] = expanded;
    });
    setExpandedDays(next);
  };

  const renderExpenseRow = (
    item: Expense,
    options?: {
      showDay?: boolean;
      showCategory?: boolean;
      keyPrefix?: string;
      displayAmountGbp?: number;
      isDistributed?: boolean;
    }
  ) => {
    const dayObj = item.dayId !== 'global' ? dayMap[item.dayId] : undefined;
    const dl = dayObj ? getDayLabel(dayObj, lang) : undefined;
    const dayLabel =
      dayObj && dl
        ? `${lang === 'fr' ? 'J' : 'D'}${dayObj.dayNumber} · ${dl.dateShort}`
        : t.budget.globalBadge;
    const assignedLabel = formatExpensePeopleLabel(item, lang);
    const shownAmountGbp = options?.displayAmountGbp ?? item.amountGbp;

    return (
      <li
        key={`${options?.keyPrefix ?? 'day'}-${item.id}`}
        id={options?.keyPrefix ? undefined : `expense-row-${item.id}`}
        className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1"
      >
        <div className="flex min-w-0 items-start gap-2.5">
          {canEdit ? (
            <button
              type="button"
              id={options?.keyPrefix ? undefined : `toggle-paid-${item.id}`}
              onClick={() => toggleExpensePaid(item.id)}
              aria-label={
                item.paid
                  ? lang === 'fr'
                    ? 'Marquer comme prévue'
                    : 'Mark as planned'
                  : lang === 'fr'
                    ? 'Marquer comme payée'
                    : 'Mark as paid'
              }
              className={`relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                item.paid
                  ? 'border-[#E6EAE7] bg-[#F2F4F2]'
                  : 'border-[#ECE7DE] bg-[#FAF8F4] hover:border-[#B39258]'
              }`}
            >
              <ExpenseCategoryIcon category={item.category} dimmed={item.paid} />
              {item.paid && (
                <span
                  aria-label={t.budget.paid}
                  className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-[#6E8579] text-[#FAF8F4] ring-[1.5px] ring-[#FDFCF9]"
                >
                  <Check className="h-2 w-2 stroke-[2.8]" />
                </span>
              )}
            </button>
          ) : (
            <span
              className={`relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                item.paid
                  ? 'border-[#E6EAE7] bg-[#F2F4F2]'
                  : 'border-[#ECE7DE] bg-[#FAF8F4]'
              }`}
            >
              <ExpenseCategoryIcon category={item.category} dimmed={item.paid} />
              {item.paid && (
                <span
                  aria-label={t.budget.paid}
                  className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-[#6E8579] text-[#FAF8F4] ring-[1.5px] ring-[#FDFCF9]"
                >
                  <Check className="h-2 w-2 stroke-[2.8]" />
                </span>
              )}
            </span>
          )}

          <div className="min-w-0">
            <p
              className={`text-[13px] font-normal leading-snug ${
                item.paid ? 'text-[#8A9690]' : 'text-[#143B2B]'
              }`}
            >
              {item.title}
              {options?.isDistributed && (
                <span
                  className={`ml-1 font-light tabular-nums ${
                    item.paid ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
                  }`}
                >
                  ({formatPrimary(item.amountGbp)})
                </span>
              )}
            </p>
            <div
              className={`mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-light ${
                item.paid ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
              }`}
            >
              <span>{item.paid ? t.budget.paid : t.budget.plannedStatus}</span>
              {options?.showDay && <span>· {dayLabel}</span>}
              {options?.showCategory && (
                <span>· {getCategoryLabel(item.category, lang, true)}</span>
              )}
              {item.paymentMethod && (
                <span className={item.paid ? 'text-[#8A9690]' : 'text-[#143B2B]'}>
                  · {item.paymentMethod}
                </span>
              )}
              {assignedLabel && (
                <span className={item.paid ? 'text-[#A3AEA8]' : 'text-[#83662F]'}>
                  · {assignedLabel}
                </span>
              )}
              {item.isTowerHamletsBenefit && item.savedGbp && (
                <span className={item.paid ? 'text-[#A3AEA8]' : 'text-[#83662F]'}>
                  · -{formatPrimary(Math.round(item.savedGbp))} TH
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right tabular-nums">
            <p
              className={`text-[13px] font-medium ${
                item.paid ? 'text-[#8A9690]' : 'text-[#143B2B]'
              }`}
            >
              {formatPrimary(shownAmountGbp)}
            </p>
            {!sameCurrency && (
              <p
                className={`text-[10.5px] font-light ${
                  item.paid ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
                }`}
              >
                {formatSecondary(shownAmountGbp)}
              </p>
            )}
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditingExpense(item);
                setModalDayId(item.dayId);
              }}
              aria-label="Edit expense"
              className={`p-1 hover:text-[#143B2B] ${
                item.paid ? 'text-[#A3AEA8]' : 'text-[#5F7067]/70'
              }`}
            >
              <Pencil className="h-3.5 w-3.5 stroke-[1.5]" />
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section id="tab-panel-budget" className="space-y-5">
      {/* Header + Dynamic Trip/Home Currency Toggle */}
      <div className="flex items-end justify-between gap-2 pt-2">
        <div>
          <span className="text-[11px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
            {state.people.length}{' '}
            {lang === 'fr'
              ? state.people.length > 1
                ? 'Voyageurs'
                : 'Voyageur'
              : state.people.length > 1
                ? 'Travellers'
                : 'Traveller'}{' '}
            · {days.length}{' '}
            {lang === 'fr'
              ? days.length > 1
                ? 'Jours'
                : 'Jour'
              : days.length > 1
                ? 'Days'
                : 'Day'}
          </span>
          <h2 className="font-editorial mt-1 text-[30px] font-normal leading-tight text-[#143B2B]">
            {t.budget.title}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {sameCurrency ? (
            <span
              id={`currency-toggle-${tripCurrency}`}
              className="inline-flex rounded-full border border-[#ECE7DE] bg-[#143B2B] px-3 py-1 text-[11px] font-medium text-[#FAF8F4]"
            >
              {getCurrencyChipLabel(tripCurrency)}
            </span>
          ) : (
            <div
              role="group"
              aria-label="Currency"
              className="inline-flex rounded-full border border-[#ECE7DE] bg-white p-0.5"
            >
              {(
                [
                  { key: 'trip' as const, code: tripCurrency },
                  { key: 'home' as const, code: homeCurrency },
                ] as const
              ).map(({ key, code }) => (
                <button
                  key={key}
                  id={`currency-toggle-${code}`}
                  type="button"
                  aria-pressed={currency === key}
                  onClick={() => setCurrency(key)}
                  className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                    currency === key
                      ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                      : 'font-light text-[#5F7067]'
                  }`}
                >
                  {getCurrencyChipLabel(code)}
                </button>
              ))}
            </div>
          )}

          {canEdit && !sameCurrency && (
            <button
              type="button"
              id="toggle-rates-btn"
              onClick={() => setShowRatesEditor((v) => !v)}
              aria-label="Exchange rate"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
            </button>
          )}
        </div>
      </div>

      {canEdit && !sameCurrency && showRatesEditor && (
        <div className="ivy-card flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
          <label
            htmlFor="rate-mad-input"
            className="text-[12.5px] font-light text-[#5F7067]"
          >
            {rateEditorLabel}
          </label>
          <input
            id="rate-mad-input"
            type="number"
            step="any"
            min="0.0001"
            value={madPerGbp}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (!Number.isNaN(val) && val > 0) {
                updateRates({ madPerGbp: val, eurPerGbp });
              }
            }}
            className="w-24 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-1.5 text-right text-[13px] font-normal tabular-nums text-[#143B2B]"
          />
        </div>
      )}

      {/* Summary Card */}
      {(() => {
        const budgetGoal = state.budgetGoalGbp;
        const hasBudgetGoal = typeof budgetGoal === 'number' && budgetGoal > 0;
        const referenceTotal = hasBudgetGoal ? budgetGoal : totals.total;
        const isOverBudget = hasBudgetGoal && totals.total > budgetGoal;
        const paidPctRef =
          referenceTotal > 0 ? Math.round((totals.paid / referenceTotal) * 100) : 0;
        const unpaidPctRef =
          referenceTotal > 0
            ? Math.round((totals.remaining / referenceTotal) * 100)
            : 0;
        const totalPctRef =
          referenceTotal > 0 ? Math.round((totals.total / referenceTotal) * 100) : 0;
        const barScale = isOverBudget ? totals.total : referenceTotal;
        const paidWithinAmount =
          hasBudgetGoal ? Math.min(totals.paid, budgetGoal) : totals.paid;
        const paidOverAmount =
          hasBudgetGoal ? Math.max(0, totals.paid - budgetGoal) : 0;
        const unpaidWithinAmount = hasBudgetGoal
          ? Math.max(0, Math.min(totals.remaining, budgetGoal - paidWithinAmount))
          : totals.remaining;
        const unpaidOverAmount = hasBudgetGoal
          ? Math.max(0, totals.remaining - unpaidWithinAmount)
          : 0;

        const paidWithinBarWidth =
          barScale > 0 ? Math.min(100, (paidWithinAmount / barScale) * 100) : 0;
        const paidOverBarWidth =
          barScale > 0 ? Math.min(100 - paidWithinBarWidth, (paidOverAmount / barScale) * 100) : 0;
        const unpaidWithinBarWidth =
          barScale > 0
            ? Math.min(
                100 - paidWithinBarWidth - paidOverBarWidth,
                (unpaidWithinAmount / barScale) * 100
              )
            : 0;
        const unpaidOverBarWidth =
          barScale > 0
            ? Math.min(
                100 - paidWithinBarWidth - paidOverBarWidth - unpaidWithinBarWidth,
                (unpaidOverAmount / barScale) * 100
              )
            : 0;
        const paidBarWidth = paidWithinBarWidth + paidOverBarWidth;
        const budgetDiff = hasBudgetGoal ? budgetGoal - totals.total : 0;
        const activeCurrencyCode =
          currency === 'trip' || sameCurrency ? tripCurrency : homeCurrency;

        const openBudgetGoalEditor = () => {
          if (hasBudgetGoal) {
            const displayed =
              currency === 'trip' || sameCurrency
                ? budgetGoal
                : Math.round(budgetGoal * homePerTrip * 100) / 100;
            setBudgetGoalDraft(String(displayed));
          } else {
            setBudgetGoalDraft('');
          }
          setEditingBudgetGoal(true);
        };

        const saveBudgetGoal = () => {
          const trimmed = budgetGoalDraft.trim();
          if (!trimmed) {
            updateBudgetGoal(undefined);
            setEditingBudgetGoal(false);
            return;
          }
          const parsed = Number(trimmed.replace(',', '.'));
          if (Number.isFinite(parsed) && parsed > 0) {
            const inTrip =
              currency === 'trip' || sameCurrency ? parsed : parsed / homePerTrip;
            updateBudgetGoal(inTrip);
          }
          setEditingBudgetGoal(false);
        };

        return (
          <div className="ivy-card rounded-3xl px-5 py-5">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <p className="text-[11px] font-light uppercase tracking-[0.14em] text-[#5F7067]">
                  {t.budget.estimatedTotal}
                </p>
                <p
                  id="budget-total-gbp"
                  className={`mt-1 text-[32px] font-light leading-none tracking-tight tabular-nums ${
                    isOverBudget ? 'text-[#991B1B]' : 'text-[#143B2B]'
                  }`}
                >
                  {formatPrimary(totals.total)}
                </p>
              </div>
              {!sameCurrency && (
                <div className="text-right tabular-nums">
                  <p className="text-[13.5px] font-normal text-[#5F7067]">
                    {formatSecondary(totals.total)}
                  </p>
                </div>
              )}
            </div>

            {/* Global trip budget target */}
            <div className="mt-3.5 border-t border-[#F2EDE4] pt-3">
              {editingBudgetGoal && canEdit ? (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="budget-goal-input"
                    className="shrink-0 text-[11.5px] font-light text-[#5F7067]"
                  >
                    {lang === 'fr' ? 'Budget prévu' : 'Trip budget'} ({activeCurrencyCode})
                  </label>
                  <input
                    id="budget-goal-input"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    autoFocus
                    value={budgetGoalDraft}
                    onChange={(e) => setBudgetGoalDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        saveBudgetGoal();
                      } else if (e.key === 'Escape') {
                        setEditingBudgetGoal(false);
                      }
                    }}
                    placeholder="2500.00"
                    className="min-w-0 flex-1 rounded-xl border border-[#143B2B] bg-[#FAF8F4] px-2.5 py-1.5 text-right text-[12.5px] font-normal tabular-nums text-[#143B2B] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={saveBudgetGoal}
                    aria-label={t.save}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#143B2B] text-[#FAF8F4]"
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingBudgetGoal(false)}
                    aria-label={t.cancel}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#ECE7DE] bg-white text-[#5F7067]"
                  >
                    <X className="h-3.5 w-3.5 stroke-[1.6]" />
                  </button>
                </div>
              ) : hasBudgetGoal ? (
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-1.5 text-[#5F7067]">
                    <span className="font-light">
                      {lang === 'fr' ? 'Budget prévu :' : 'Trip budget:'}
                    </span>
                    <span className="font-medium tabular-nums text-[#143B2B]">
                      {formatPrimary(budgetGoal)}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        id="edit-budget-goal-btn"
                        onClick={openBudgetGoalEditor}
                        aria-label={
                          lang === 'fr' ? 'Modifier le budget prévu' : 'Edit trip budget'
                        }
                        className="p-0.5 text-[#5F7067]/70 hover:text-[#143B2B]"
                      >
                        <Pencil className="h-3 w-3 stroke-[1.5]" />
                      </button>
                    )}
                  </div>
                  <span
                    className={`tabular-nums text-[11.5px] ${
                      isOverBudget
                        ? 'font-medium text-[#991B1B]'
                        : 'font-light text-[#5F7067]'
                    }`}
                  >
                    {isOverBudget
                      ? `${lang === 'fr' ? 'Dépassement' : 'Over'} +${formatPrimary(
                          Math.abs(budgetDiff)
                        )} (${totalPctRef} %)`
                      : `${totalPctRef} %`}
                  </span>
                </div>
              ) : (
                canEdit && (
                  <button
                    type="button"
                    id="set-budget-goal-btn"
                    onClick={openBudgetGoalEditor}
                    className="inline-flex items-center gap-1 text-[11.5px] font-light text-[#8F7038] hover:text-[#143B2B]"
                  >
                    <Plus className="h-3 w-3 stroke-[1.8]" />
                    <span>
                      {lang === 'fr'
                        ? 'Définir un budget global pour le voyage'
                        : 'Set a global trip budget'}
                    </span>
                  </button>
                )
              )}
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between text-[11.5px] font-light text-[#5F7067]">
                <span className="tabular-nums">
                  {t.budget.paid} :{' '}
                  <span
                    className={`font-normal ${
                      isOverBudget ? 'text-[#991B1B]' : 'text-[#143B2B]'
                    }`}
                  >
                    {formatPrimary(totals.paid)}
                  </span>{' '}
                  ({paidPctRef} %)
                </span>
              </div>
              <div className="mt-1.5 flex h-[4px] overflow-hidden rounded-full bg-[#ECE7DE]">
                {paidWithinBarWidth > 0 && (
                  <div
                    className="h-full bg-[#143B2B] transition-all duration-300"
                    style={{ width: `${paidWithinBarWidth}%` }}
                  />
                )}
                {paidOverBarWidth > 0 && (
                  <div
                    className="h-full bg-[#991B1B] transition-all duration-300"
                    style={{ width: `${paidOverBarWidth}%` }}
                  />
                )}
                {unpaidWithinBarWidth > 0 && (
                  <div
                    className="h-full bg-[#9DB8AA] transition-all duration-300"
                    style={{ width: `${unpaidWithinBarWidth}%` }}
                  />
                )}
                {unpaidOverBarWidth > 0 && (
                  <div
                    className="h-full bg-[#E5989B] transition-all duration-300"
                    style={{ width: `${unpaidOverBarWidth}%` }}
                  />
                )}
              </div>
              <div className="mt-1.5 flex w-full text-[11.5px] font-light text-[#5F7067]">
                <div
                  className="min-w-0 shrink transition-all duration-300"
                  style={{ flexBasis: `${paidBarWidth}%` }}
                />
                <span className="shrink-0 whitespace-nowrap tabular-nums">
                  {lang === 'fr' ? 'À venir' : 'Upcoming'} :{' '}
                  <span
                    className={`font-normal ${
                      isOverBudget ? 'text-[#991B1B]' : 'text-[#143B2B]'
                    }`}
                  >
                    {formatPrimary(totals.remaining)}
                  </span>{' '}
                  ({unpaidPctRef} %)
                </span>
              </div>
            </div>

            {totals.showThSavings && (
              <div className="mt-4 flex items-center gap-2 border-t border-[#F2EDE4] pt-3.5 text-[12px] font-light text-[#83662F]">
                <Award className="h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#B39258]" />
                <span>
                  ~{formatPrimary(Math.round(totals.savedTh))} {t.budget.thSaved}
                </span>
              </div>
            )}
          </div>
        );
      })()}

      {/* Category Filter Pills */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] transition ${
            categoryFilter === 'all'
              ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
              : 'border-[#ECE7DE] bg-white font-light text-[#143B2B]'
          }`}
        >
          {t.budget.allCategories}
        </button>
        {ALL_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] transition ${
              categoryFilter === cat
                ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                : 'border-[#ECE7DE] bg-white font-light text-[#143B2B]'
            }`}
          >
            {getCategoryLabel(cat, lang, true)}
          </button>
        ))}
      </div>

      {/* 1. Par journée */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between pt-1">
          <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
            {t.budget.byDay}
          </h3>
          <button
            type="button"
            onClick={() => setAllDaysExpanded(!allDaysExpanded)}
            className="text-[11.5px] font-light text-[#8F7038]"
          >
            {allDaysExpanded ? t.budget.collapseAll : t.budget.expandAll}
          </button>
        </div>

        {dayGroups.map((group) => {
          const isOpen = Boolean(expandedDays[group.id]);

          return (
            <div
              key={group.id}
              id={`budget-group-${group.id}`}
              className="ivy-card overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                id={`budget-group-toggle-${group.id}`}
                onClick={() =>
                  setExpandedDays((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                }
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="w-11 shrink-0 text-[11px] font-normal text-[#B39258]">
                    {group.badge}
                  </span>
                  <span className="font-editorial truncate text-[19px] font-normal text-[#143B2B]">
                    {group.title}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="text-right tabular-nums">
                    <p className="text-[14px] font-medium text-[#143B2B]">
                      {formatPrimary(group.subtotalGbp)}
                    </p>
                    {!sameCurrency && (
                      <p className="text-[10.5px] font-light text-[#5F7067]">
                        {formatSecondary(group.subtotalGbp)}
                      </p>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-[#F2EDE4] bg-[#FDFCF9] px-4 py-3">
                  {group.items.length === 0 ? (
                    <p className="py-1 text-center text-[12px] font-light text-[#5F7067]">
                      {t.budget.noExpense}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F2EDE4]">
                      {group.items.map((item) => renderExpenseRow(item))}
                    </ul>
                  )}

                  {canEdit && (
                    <button
                      type="button"
                      id={`add-expense-btn-${group.id}`}
                      onClick={() => {
                        setEditingExpense(undefined);
                        setModalDayId(group.id);
                      }}
                      className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#D8CEBC] bg-white py-2 text-[12px] font-light text-[#143B2B]"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                      <span>{t.budget.addExpense}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 2. Par catégorie */}
      <div id="budget-section-categories" className="space-y-2.5 pt-2">
        <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
          {t.budget.byCategory}
        </h3>

        {categoryGroups.map((group) => {
          const isOpen = Boolean(expandedCategories[group.id]);

          return (
            <div
              key={group.id}
              id={`budget-cat-group-${group.id}`}
              className="ivy-card overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                id={`budget-cat-toggle-${group.id}`}
                onClick={() =>
                  setExpandedCategories((prev) => ({
                    ...prev,
                    [group.id]: !prev[group.id],
                  }))
                }
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4]">
                    <ExpenseCategoryIcon category={group.id} />
                  </span>
                  <div className="min-w-0 truncate">
                    <span className="font-editorial text-[19px] font-normal text-[#143B2B]">
                      {group.title}
                    </span>
                    <span className="ml-2 text-[11px] font-light text-[#5F7067]">
                      ({group.items.length})
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="text-right tabular-nums">
                    <p className="text-[14px] font-medium text-[#143B2B]">
                      {formatPrimary(group.subtotalGbp)}
                    </p>
                    {!sameCurrency && (
                      <p className="text-[10.5px] font-light text-[#5F7067]">
                        {formatSecondary(group.subtotalGbp)}
                      </p>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-[#F2EDE4] bg-[#FDFCF9] px-4 py-3">
                  {group.items.length === 0 ? (
                    <p className="py-1 text-center text-[12px] font-light text-[#5F7067]">
                      {t.budget.noExpense}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F2EDE4]">
                      {group.items.map((item) =>
                        renderExpenseRow(item, {
                          showDay: true,
                          keyPrefix: `cat-${group.id}`,
                        })
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 3. Par moyen de paiement */}
      <div id="budget-section-payments" className="space-y-2.5 pt-2">
        <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
          {t.budget.byPayment}
        </h3>

        {paymentGroups.map((group) => {
          const isOpen = Boolean(expandedPayments[group.id]);

          return (
            <div
              key={group.id}
              id={`budget-pay-group-${group.id}`}
              className="ivy-card overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                id={`budget-pay-toggle-${group.id}`}
                onClick={() =>
                  setExpandedPayments((prev) => ({
                    ...prev,
                    [group.id]: !prev[group.id],
                  }))
                }
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <div className="min-w-0">
                  <span className="font-editorial text-[19px] font-normal text-[#143B2B]">
                    {group.title}
                  </span>
                  <span className="ml-2 text-[11px] font-light text-[#5F7067]">
                    ({group.items.length})
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="text-right tabular-nums">
                    <p className="text-[14px] font-medium text-[#143B2B]">
                      {formatPrimary(group.subtotalGbp)}
                    </p>
                    {!sameCurrency && (
                      <p className="text-[10.5px] font-light text-[#5F7067]">
                        {formatSecondary(group.subtotalGbp)}
                      </p>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-[#F2EDE4] bg-[#FDFCF9] px-4 py-3">
                  {group.items.length === 0 ? (
                    <p className="py-1 text-center text-[12px] font-light text-[#5F7067]">
                      {t.budget.noExpense}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F2EDE4]">
                      {group.items.map((item) =>
                        renderExpenseRow(item, {
                          showDay: true,
                          showCategory: true,
                          keyPrefix: `pay-${group.id}`,
                        })
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 4. Par payeur */}
      <div id="budget-section-payers" className="space-y-2.5 pt-2">
        <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
          {lang === 'fr' ? 'Par payeur' : 'By payer'}
        </h3>

        {payerGroups.map((group) => {
          const isOpen = Boolean(expandedPayers[group.id]);

          return (
            <div
              key={group.id}
              id={`budget-payer-group-${group.id}`}
              className="ivy-card overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                id={`budget-payer-toggle-${group.id}`}
                onClick={() =>
                  setExpandedPayers((prev) => ({
                    ...prev,
                    [group.id]: !prev[group.id],
                  }))
                }
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <div className="min-w-0">
                  <span className="font-editorial text-[19px] font-normal text-[#143B2B]">
                    {group.title}
                  </span>
                  <span className="ml-2 text-[11px] font-light text-[#5F7067]">
                    ({group.items.length})
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="text-right tabular-nums">
                    <p className="text-[14px] font-medium text-[#143B2B]">
                      {formatPrimary(group.subtotalGbp)}
                    </p>
                    {!sameCurrency && (
                      <p className="text-[10.5px] font-light text-[#5F7067]">
                        {formatSecondary(group.subtotalGbp)}
                      </p>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-[#F2EDE4] bg-[#FDFCF9] px-4 py-3">
                  {group.items.length === 0 ? (
                    <p className="py-1 text-center text-[12px] font-light text-[#5F7067]">
                      {t.budget.noExpense}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F2EDE4]">
                      {group.items.map((item) =>
                        renderExpenseRow(item, {
                          showDay: true,
                          showCategory: true,
                          keyPrefix: `payer-${group.id}`,
                        })
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 5. Par personne / voyageur */}
      <div id="budget-section-people" className="space-y-2.5 pt-2">
        <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
          {t.budget.byPerson}
        </h3>

        {peopleGroups.map((group) => {
          const isOpen = Boolean(expandedPeople[group.id]);

          return (
            <div
              key={group.id}
              id={`budget-person-group-${group.id}`}
              className="ivy-card overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                id={`budget-person-toggle-${group.id}`}
                onClick={() =>
                  setExpandedPeople((prev) => ({
                    ...prev,
                    [group.id]: !prev[group.id],
                  }))
                }
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <div className="min-w-0">
                  <span className="font-editorial text-[19px] font-normal text-[#143B2B]">
                    {group.title}
                  </span>
                  <span className="ml-2 text-[11px] font-light text-[#5F7067]">
                    ({group.entries.length})
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="text-right tabular-nums">
                    <p className="text-[14px] font-medium text-[#143B2B]">
                      {formatPrimary(group.subtotalGbp)}
                    </p>
                    {!sameCurrency && (
                      <p className="text-[10.5px] font-light text-[#5F7067]">
                        {formatSecondary(group.subtotalGbp)}
                      </p>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-[#F2EDE4] bg-[#FDFCF9] px-4 py-3">
                  {group.entries.length === 0 ? (
                    <p className="py-1 text-center text-[12px] font-light text-[#5F7067]">
                      {t.budget.noExpense}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F2EDE4]">
                      {group.entries.map((entry) =>
                        renderExpenseRow(entry.exp, {
                          showDay: true,
                          showCategory: true,
                          keyPrefix: `person-${group.id}`,
                          displayAmountGbp: entry.shareGbp,
                          isDistributed: entry.isDistributed,
                        })
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {canEdit && modalDayId && (
        <ExpenseModal
          defaultDayId={modalDayId}
          initialExpense={editingExpense}
          onClose={() => {
            setModalDayId(null);
            setEditingExpense(undefined);
          }}
          onSave={(data) => {
            if (editingExpense) {
              updateExpense(editingExpense.id, data);
            } else {
              addExpense(data);
            }
            setExpandedDays((prev) => ({ ...prev, [data.dayId]: true }));
          }}
          onDelete={
            editingExpense ? () => deleteExpense(editingExpense.id) : undefined
          }
        />
      )}
    </section>
  );
}
