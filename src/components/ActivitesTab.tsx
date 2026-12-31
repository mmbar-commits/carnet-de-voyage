import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Bookmark,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Loader2,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  ShoppingBag,
  Ticket,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BONUS_ACTIVITIES } from '../data/bonusActivities';
import { formatCurrencyAmount, getCurrencyChipLabel } from '../data/currencies';
import { getDayLabel, UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import { useModalBackHandler } from '../utils/backNavigation';
import type {
  BonusActivity,
  TripDay,
  TripTodoItem,
  TripTodoKind,
  TripTodoStatus,
} from '../types/trip';
import {
  fetchGlobalPlaceSearchSettings,
  getCachedPlaceSearchProvider,
  searchPlaces,
  type PlaceSearchProvider,
  type PlaceSuggestion,
} from '../utils/placeSearch';
import { TimePickerField } from './TimePickerField';

type StatusFilter = 'all' | TripTodoStatus;
type CategoryFilter = 'all' | TripTodoKind;

const TODO_KINDS: TripTodoKind[] = ['activite', 'repas', 'amis', 'autre'];

function getKindLabel(kind: TripTodoKind, lang: 'fr' | 'en'): string {
  if (lang === 'fr') {
    switch (kind) {
      case 'activite':
        return 'Activité';
      case 'repas':
        return 'Restaurant';
      case 'amis':
        return 'Amis';
      case 'autre':
        return 'Autre';
    }
  }
  switch (kind) {
    case 'activite':
      return 'Activity';
    case 'repas':
      return 'Restaurant';
    case 'amis':
      return 'Friends';
    case 'autre':
      return 'Other';
  }
}

function getKindPluralLabel(kind: TripTodoKind, lang: 'fr' | 'en'): string {
  if (lang === 'fr') {
    switch (kind) {
      case 'activite':
        return 'Activités';
      case 'repas':
        return 'Restaurants';
      case 'amis':
        return 'Amis';
      case 'autre':
        return 'Autres';
    }
  }
  switch (kind) {
    case 'activite':
      return 'Activities';
    case 'repas':
      return 'Restaurants';
    case 'amis':
      return 'Friends';
    case 'autre':
      return 'Other';
  }
}

function TodoKindIcon({
  kind,
  className = 'h-3.5 w-3.5 stroke-[1.6]',
}: {
  kind: TripTodoKind;
  className?: string;
}) {
  switch (kind) {
    case 'repas':
      return <UtensilsCrossed className={`${className} text-[#B39258]`} />;
    case 'amis':
      return <Users className={`${className} text-[#7C2D36]`} />;
    case 'autre':
      return <ShoppingBag className={`${className} text-[#5F7067]`} />;
    case 'activite':
    default:
      return <Ticket className={`${className} text-[#143B2B]`} />;
  }
}

export function ActivitesTab() {
  const {
    lang,
    state,
    days,
    selectedDayId,
    navigateToDay,
    canEdit,
    addTodoItem,
    updateTodoItem,
    deleteTodoItem,
    scheduleTodoItem,
    toggleStepDone,
    assignBonusActivity,
  } = useTrip();

  const t = UI_TEXT[lang];
  const isFr = lang === 'fr';
  const locale = isFr ? 'fr-FR' : 'en-GB';
  const isLondon = Boolean(state.meta.isLondonDefault);
  const todos = state.todos ?? [];
  const tripCurrencyChip = getCurrencyChipLabel(state.currencies.tripCurrency);

  const [statusTab, setStatusTab] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  // Add / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formKind, setFormKind] = useState<TripTodoKind>('activite');
  const [formStatus, setFormStatus] = useState<TripTodoStatus>('todo');
  const [formTitle, setFormTitle] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formCostStr, setFormCostStr] = useState('');
  const [formNote, setFormNote] = useState('');

  // Maps place autocomplete on location input
  const [locSuggestOpen, setLocSuggestOpen] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState<PlaceSuggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestSource, setSuggestSource] = useState<PlaceSearchProvider>(() =>
    getCachedPlaceSearchProvider()
  );
  const suppressQueryRef = useRef<string | null>(null);

  // Detail drawer & inline scheduler state
  const [selectedTodoId, setSelectedTodoId] = useState<string | null>(null);
  const [drawerKindPickerOpen, setDrawerKindPickerOpen] = useState(false);
  const [expandedBonusId, setExpandedBonusId] = useState<string | null>(null);
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [schedulingBonusId, setSchedulingBonusId] = useState<string | null>(null);
  const [targetDayId, setTargetDayId] = useState<string>(selectedDayId);
  const [targetTime, setTargetTime] = useState<string>('14h30');
  const [bonusSectionOpen, setBonusSectionOpen] = useState(false);
  const [banner, setBanner] = useState<{ title: string; dayId?: string } | null>(null);
  const formBodyRef = useRef<HTMLDivElement | null>(null);
  const locationFieldRef = useRef<HTMLDivElement | null>(null);

  const selectedTodo = useMemo(
    () => (selectedTodoId ? todos.find((td) => td.id === selectedTodoId) ?? null : null),
    [selectedTodoId, todos]
  );

  useModalBackHandler(Boolean(selectedTodo), () => {
    setSelectedTodoId(null);
    setSchedulingId(null);
    setDrawerKindPickerOpen(false);
  });

  useModalBackHandler(canEdit && showForm, () => {
    setShowForm(false);
    setEditingId(null);
  });

  useEffect(() => {
    setTargetDayId(selectedDayId || days[0]?.id || '');
  }, [selectedDayId, days]);

  useEffect(() => {
    if (!showForm) return;
    let active = true;
    void fetchGlobalPlaceSearchSettings().then((res) => {
      if (active) setSuggestSource(res.provider);
    });
    return () => {
      active = false;
    };
  }, [showForm]);

  useEffect(() => {
    const trimmed = formLocation.trim();
    if (!showForm || !locSuggestOpen || trimmed.length < 3 || suppressQueryRef.current === trimmed) {
      setPlaceSuggestions([]);
      setSuggestLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSuggestLoading(true);
      void searchPlaces({
        query: trimmed,
        lat: state.meta.lat,
        lng: state.meta.lng,
        destination: state.meta.destination,
        lang,
        provider: suggestSource,
        signal: controller.signal,
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          setPlaceSuggestions(res.results);
          setSuggestSource(res.usedSource);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSuggestLoading(false);
        });
    }, 320);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    showForm,
    locSuggestOpen,
    formLocation,
    state.meta.lat,
    state.meta.lng,
    state.meta.destination,
    lang,
    suggestSource,
  ]);

  const dayMap = useMemo<Record<string, TripDay>>(
    () => Object.fromEntries(days.map((d) => [d.id, d])),
    [days]
  );

  const stepById = useMemo(
    () => new Map(state.steps.map((s) => [s.id, s])),
    [state.steps]
  );

  const getEffectiveStatus = (item: TripTodoItem): TripTodoStatus => {
    if (item.status === 'next_trip') return 'next_trip';
    if (item.status === 'done') return 'done';
    if (item.plannedStepId) {
      const linked = stepById.get(item.plannedStepId);
      if (linked?.done) return 'done';
    }
    return 'todo';
  };

  const counts = useMemo(() => {
    let todo = 0;
    let done = 0;
    let nextTrip = 0;
    for (const item of todos) {
      const st = getEffectiveStatus(item);
      if (st === 'done') done += 1;
      else if (st === 'next_trip') nextTrip += 1;
      else todo += 1;
    }
    return { all: todos.length, todo, done, next_trip: nextTrip };
  }, [todos, stepById]);

  const filteredTodos = useMemo(() => {
    return todos.filter((item) => {
      if (statusTab !== 'all' && getEffectiveStatus(item) !== statusTab) return false;
      if (categoryFilter !== 'all' && item.kind !== categoryFilter) return false;
      return true;
    });
  }, [todos, statusTab, categoryFilter, stepById]);

  // Integrated London bonus ideas (only those not already in todos or scheduled steps)
  const remainingBonusIdeas = useMemo<BonusActivity[]>(() => {
    if (!isLondon) return [];
    const usedBonusIds = new Set<string>();
    for (const s of state.steps) {
      if (s.bonusActivityId) usedBonusIds.add(s.bonusActivityId);
    }
    for (const td of todos) {
      if (td.bonusActivityId) usedBonusIds.add(td.bonusActivityId);
    }
    return BONUS_ACTIVITIES.filter((b) => !usedBonusIds.has(b.id));
  }, [isLondon, state.steps, todos]);

  const openAddForm = () => {
    setEditingId(null);
    setFormKind(categoryFilter === 'all' ? 'activite' : categoryFilter);
    setFormStatus(statusTab === 'all' ? 'todo' : statusTab);
    setFormTitle('');
    setFormLocation('');
    setFormCostStr('');
    setFormNote('');
    setLocSuggestOpen(false);
    setPlaceSuggestions([]);
    setShowForm(true);
  };

  const openEditForm = (item: TripTodoItem) => {
    setEditingId(item.id);
    setFormKind(item.kind);
    setFormStatus(getEffectiveStatus(item));
    setFormTitle(item.title);
    setFormLocation(item.location ?? '');
    setFormCostStr(
      typeof item.estimatedCost === 'number' ? String(item.estimatedCost) : ''
    );
    setFormNote(item.note ?? '');
    setLocSuggestOpen(false);
    setPlaceSuggestions([]);
    setShowForm(true);
  };

  const handleSaveForm = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = formTitle.trim();
    if (!trimmed) return;
    const parsedCost =
      formCostStr.trim() !== '' ? Number(formCostStr.replace(',', '.')) : undefined;
    const validCost =
      typeof parsedCost === 'number' && !Number.isNaN(parsedCost) && parsedCost >= 0
        ? parsedCost
        : undefined;

    if (editingId) {
      updateTodoItem(editingId, {
        kind: formKind,
        status: formStatus,
        title: trimmed,
        location: formLocation.trim() || undefined,
        note: formNote.trim() || undefined,
        estimatedCost: validCost,
      });
    } else {
      addTodoItem({
        kind: formKind,
        status: formStatus,
        title: trimmed,
        location: formLocation.trim() || undefined,
        note: formNote.trim() || undefined,
        estimatedCost: validCost,
      });
    }
    if (statusTab !== 'all') {
      setStatusTab(formStatus);
    }
    setShowForm(false);
    setEditingId(null);
  };

  const handleToggleDone = (item: TripTodoItem) => {
    const currentlyDone = getEffectiveStatus(item) === 'done';
    const nextStatus: TripTodoStatus = currentlyDone ? 'todo' : 'done';
    updateTodoItem(item.id, { status: nextStatus });
    if (item.plannedStepId) {
      const linked = stepById.get(item.plannedStepId);
      if (linked && linked.done !== (nextStatus === 'done')) {
        toggleStepDone(linked.id);
      }
    }
  };

  const handleToggleNextTrip = (item: TripTodoItem) => {
    const isNextTrip = item.status === 'next_trip';
    updateTodoItem(item.id, {
      status: isNextTrip ? 'todo' : 'next_trip',
    });
  };

  const handleConfirmSchedule = (item: TripTodoItem) => {
    const chosenDay = targetDayId || days[0]?.id;
    if (!chosenDay) return;
    scheduleTodoItem(item.id, chosenDay, targetTime);
    setSchedulingId(null);
    setBanner({ title: item.title, dayId: chosenDay });
    window.setTimeout(() => setBanner(null), 5000);
  };

  const handleImportBonus = (
    bonus: BonusActivity,
    targetStatus: TripTodoStatus
  ) => {
    addTodoItem({
      kind: 'activite',
      status: targetStatus,
      title: bonus.title,
      location: bonus.neighborhood,
      note: bonus.description,
      estimatedCost: bonus.costGbp > 0 ? bonus.costGbp : undefined,
      bonusActivityId: bonus.id,
    });
    if (statusTab !== 'all') {
      setStatusTab(targetStatus);
    }
  };

  const handleScheduleBonus = (bonus: BonusActivity) => {
    const chosenDay = targetDayId || days[0]?.id;
    if (!chosenDay) return;
    assignBonusActivity(bonus, chosenDay, targetTime);
    setSchedulingBonusId(null);
    setBanner({ title: bonus.title, dayId: chosenDay });
    window.setTimeout(() => setBanner(null), 5000);
  };

  const buildMapsUrl = (title: string, location?: string) => {
    const q = location
      ? `${location}${
          state.meta.destination &&
          !location.toLowerCase().includes(state.meta.destination.toLowerCase())
            ? `, ${state.meta.destination}`
            : ''
        }`
      : `${title}, ${state.meta.destination}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  };

  return (
    <section aria-label="ToDo" className="mx-auto max-w-md space-y-4 px-4 pt-3 pb-24">
      {/* Header */}
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-medium uppercase tracking-[0.18em] text-[#B39258]">
            {isFr ? 'Envies, adresses & proches' : 'Wishlist, places & friends'}
          </p>
          <h2 className="font-editorial mt-0.5 text-[32px] font-normal leading-none text-[#143B2B]">
            ToDo
          </h2>
        </div>

        {canEdit && (
          <button
            type="button"
            id="todo-add-btn"
            onClick={openAddForm}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#143B2B] px-3.5 py-2 text-[12px] font-medium text-[#FAF8F4] shadow-xs transition hover:bg-[#1E543E] active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2] text-[#D7BD8A]" />
            <span>{isFr ? 'Ajouter' : 'Add'}</span>
          </button>
        )}
      </div>

      {/* Confirmation banner after scheduling */}
      {banner && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#C6DFD2] bg-[#EDF5F0] px-3.5 py-2.5 text-[12px] text-[#143B2B]">
          <span className="truncate font-light">
            {isFr ? `« ${banner.title} » ajouté au Planning.` : `"${banner.title}" added to Plan.`}
          </span>
          {banner.dayId && (
            <button
              type="button"
              onClick={() => navigateToDay(banner.dayId!)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#143B2B] px-2.5 py-1 text-[11px] font-medium text-[#FAF8F4]"
            >
              <span>{isFr ? 'Voir' : 'View'}</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* 4 Status Tabs (Tous, À faire, Fait, Prochain voyage) */}
      <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl border border-[#ECE7DE] bg-white p-1">
        {(
          [
            { id: 'all', label: isFr ? 'Tous' : 'All', count: counts.all },
            { id: 'todo', label: isFr ? 'À faire' : 'To do', count: counts.todo },
            { id: 'done', label: isFr ? 'Fait' : 'Done', count: counts.done },
            {
              id: 'next_trip',
              label: isFr ? 'Prochain voyage' : 'Next trip',
              count: counts.next_trip,
            },
          ] as const
        ).map((tab) => {
          const active = statusTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`todo-status-tab-${tab.id}`}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={`flex shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11.5px] font-medium transition ${
                active
                  ? tab.id === 'next_trip'
                    ? 'bg-[#B39258] text-white'
                    : 'bg-[#143B2B] text-[#FAF8F4]'
                  : 'text-[#5F7067] hover:text-[#143B2B]'
              }`}
            >
              <span className="whitespace-nowrap">{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[9.5px] tabular-nums ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-[#FAF8F4] text-[#8F7038]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Category Filter Pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition ${
            categoryFilter === 'all'
              ? 'bg-[#143B2B] text-[#FAF8F4]'
              : 'border border-[#ECE7DE] bg-white text-[#5F7067] hover:border-[#B39258]'
          }`}
        >
          {isFr ? 'Tout' : 'All'}
        </button>
        {TODO_KINDS.map((kind) => {
          const active = categoryFilter === kind;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : kind)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition ${
                active
                  ? 'bg-[#143B2B] text-[#FAF8F4]'
                  : 'border border-[#ECE7DE] bg-white text-[#143B2B] hover:border-[#B39258]'
              }`}
            >
              <TodoKindIcon
                kind={kind}
                className={`h-3 w-3 stroke-[1.7] ${active ? '!text-[#D7BD8A]' : ''}`}
              />
              <span>{getKindPluralLabel(kind, lang)}</span>
            </button>
          );
        })}
      </div>

      {/* Add / Edit Drawer Popup (matching StepModal) */}
      {canEdit &&
        showForm &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="todo-modal-title"
            className="fixed inset-0 z-[70] flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowForm(false);
                setEditingId(null);
              }
            }}
          >
            <div
              className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E7E2D8] bg-[#FAF8F4] shadow-xl sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-[#E7E2D8] px-5 pt-4 pb-3">
                <h2
                  id="todo-modal-title"
                  className="font-editorial text-[24px] font-semibold text-[#143B2B]"
                >
                  {editingId
                    ? isFr
                      ? 'Modifier l’envie'
                      : 'Edit item'
                    : isFr
                      ? 'Nouvelle envie ToDo'
                      : 'New ToDo item'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                  }}
                  aria-label={isFr ? 'Fermer' : 'Close'}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E7E2D8] bg-white text-[#143B2B]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form
                id="todo-form"
                onSubmit={handleSaveForm}
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                <div
                  ref={formBodyRef}
                  className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4 text-[13px]"
                >
                  {/* Kind selector */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {TODO_KINDS.map((kind) => {
                      const active = formKind === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => setFormKind(kind)}
                          className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] font-medium transition ${
                            active
                              ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                              : 'border-[#E7E2D8] bg-white text-[#5F7067] hover:border-[#B39258]'
                          }`}
                        >
                          <TodoKindIcon
                            kind={kind}
                            className={`h-3.5 w-3.5 stroke-[1.7] ${active ? '!text-[#D7BD8A]' : ''}`}
                          />
                          <span className="truncate">{getKindLabel(kind, lang)}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Title */}
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                      {isFr ? 'Titre *' : 'Title *'}
                    </label>
                    <input
                      id="todo-title-input"
                      type="text"
                      required
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder={
                        formKind === 'amis'
                          ? isFr
                            ? 'Ex. Voir Sarah & Tom'
                            : 'e.g. Meet Sarah & Tom'
                          : formKind === 'repas'
                            ? isFr
                              ? 'Ex. Dishoom Shoreditch'
                              : 'e.g. Dishoom Shoreditch'
                            : isFr
                              ? 'Ex. Tate Modern, Sky Garden…'
                              : 'e.g. Tate Modern, Sky Garden…'
                      }
                      className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>

                  {/* Location with Maps Autocomplete */}
                  <div ref={locationFieldRef} className="relative">
                    <div className="mb-1 flex items-center justify-between">
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                        {isFr ? 'Lieu / quartier (optionnel)' : 'Location / area (optional)'}
                      </label>
                      {locSuggestOpen && suggestLoading && (
                        <Loader2 className="h-3 w-3 animate-spin text-[#B39258]" />
                      )}
                    </div>
                    <input
                      id="todo-location-input"
                      type="text"
                      autoComplete="off"
                      value={formLocation}
                      onFocus={() => {
                        setLocSuggestOpen(true);
                        window.setTimeout(() => {
                          const container = formBodyRef.current;
                          const field = locationFieldRef.current;
                          if (!container || !field) return;
                          const top =
                            field.getBoundingClientRect().top -
                            container.getBoundingClientRect().top +
                            container.scrollTop -
                            12;
                          container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
                        }, 150);
                      }}
                      onBlur={() => window.setTimeout(() => setLocSuggestOpen(false), 160)}
                      onChange={(e) => {
                        suppressQueryRef.current = null;
                        setFormLocation(e.target.value);
                        setLocSuggestOpen(true);
                      }}
                      placeholder={state.meta.destination}
                      className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                    {locSuggestOpen && placeSuggestions.length > 0 && (
                      <div className="mt-1.5 overflow-hidden rounded-xl border border-[#DFD8C9] bg-white shadow-md">
                        <ul className="max-h-40 divide-y divide-[#F2EDE4] overflow-y-auto">
                          {placeSuggestions.map((place) => (
                            <li key={place.id}>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  const label = place.address || place.name;
                                  suppressQueryRef.current = label;
                                  setFormLocation(label);
                                  if (!formTitle.trim()) setFormTitle(place.name);
                                  setLocSuggestOpen(false);
                                  setPlaceSuggestions([]);
                                }}
                                className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-[#FAF8F4]"
                              >
                                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B39258]" />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[12px] font-medium text-[#143B2B]">
                                    {place.name}
                                  </p>
                                  {place.subtitle && (
                                    <p className="truncate text-[10.5px] font-light text-[#5F7067]">
                                      {place.subtitle}
                                    </p>
                                  )}
                                </div>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Note + Cost */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                        {isFr ? 'Notes (optionnel)' : 'Notes (optional)'}
                      </label>
                      <textarea
                        id="todo-note-input"
                        rows={2}
                        value={formNote}
                        onChange={(e) => setFormNote(e.target.value)}
                        placeholder={
                          isFr
                            ? 'Ex. Fermé le lundi, recommandé par…, à faire au printemps…'
                            : 'e.g. Closed Mondays, recommended by…, save for spring…'
                        }
                        className="w-full resize-none rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                        {isFr ? `Budget (${tripCurrencyChip})` : `Est. (${tripCurrencyChip})`}
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.5"
                        value={formCostStr}
                        onChange={(e) => setFormCostStr(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[13px] tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Status selector */}
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                      {isFr ? 'Statut' : 'Status'}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['todo', isFr ? 'À faire' : 'To do'],
                          ['done', isFr ? 'Fait' : 'Done'],
                          ['next_trip', isFr ? 'Prochain voyage' : 'Next trip'],
                        ] as const
                      ).map(([st, label]) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setFormStatus(st)}
                          className={`rounded-xl border py-2 text-[11.5px] font-medium transition ${
                            formStatus === st
                              ? st === 'next_trip'
                                ? 'border-[#B39258] bg-[#B39258] text-white'
                                : 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                              : 'border-[#E7E2D8] bg-white text-[#5F7067]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Sticky Footer (matching StepModal) */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#E7E2D8] bg-[#FAF8F4] px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  {editingId ? (
                    <button
                      type="button"
                      onClick={() => {
                        deleteTodoItem(editingId);
                        setShowForm(false);
                        setEditingId(null);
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
                      onClick={() => {
                        setShowForm(false);
                        setEditingId(null);
                      }}
                      className="rounded-xl border border-[#E7E2D8] bg-white px-4 py-2.5 text-[12.5px] font-semibold text-[#4C6358]"
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="submit"
                      id="todo-save-btn"
                      className="rounded-xl bg-[#143B2B] px-5 py-2.5 text-[12.5px] font-semibold text-[#FAF8F4] shadow-xs hover:bg-[#1E543E]"
                    >
                      {editingId ? t.save : isFr ? 'Ajouter' : 'Add'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ToDo List */}
      {filteredTodos.length === 0 ? (
        <div className="ivy-card rounded-2xl px-5 py-8 text-center">
          <p className="font-editorial text-[20px] font-normal text-[#143B2B]">
            {statusTab === 'next_trip'
              ? isFr
                ? 'Rien mis de côté pour le prochain voyage'
                : 'Nothing saved for your next trip yet'
              : statusTab === 'done'
                ? isFr
                  ? 'Aucun élément marqué comme fait'
                  : 'No completed items yet'
                : isFr
                  ? 'Votre liste ToDo est vide'
                  : 'Your ToDo list is empty'}
          </p>
          <p className="mt-1.5 text-[12px] font-light leading-relaxed text-[#5F7067]">
            {statusTab === 'next_trip'
              ? isFr
                ? 'Les envies marquées « Prochain voyage » pourront être réimportées automatiquement lors d’un futur séjour dans cette destination.'
                : 'Items saved for your next trip can be automatically imported when creating a future trip to this destination.'
              : isFr
                ? 'Ajoutez des activités, restaurants à tester ou amis à voir pendant le séjour.'
                : 'Add activities, restaurants to try, or friends to meet during your trip.'}
          </p>
        </div>
      ) : (
        <article className="ivy-card overflow-hidden rounded-2xl">
          <ul className="divide-y divide-[#F2EDE4]">
            {filteredTodos.map((item) => {
              const effStatus = getEffectiveStatus(item);
              const isDone = effStatus === 'done';
              const isNextTrip = effStatus === 'next_trip';
              const plannedDay = item.plannedDayId ? dayMap[item.plannedDayId] : undefined;
              const subtitle = [item.location, item.note].filter(Boolean).join(' · ');

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    id={`todo-card-${item.id}`}
                    onClick={() => {
                      setSelectedTodoId(item.id);
                      setSchedulingId(null);
                      setDrawerKindPickerOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[#FAF8F4] active:bg-[#F5F1E8]"
                  >
                    <span
                      className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                        isDone
                          ? 'border-[#E6EAE7] bg-[#F2F4F2]'
                          : 'border-[#ECE7DE] bg-[#FAF8F4]'
                      }`}
                    >
                      <TodoKindIcon
                        kind={item.kind}
                        className={`h-3.5 w-3.5 stroke-[1.6] ${isDone ? 'opacity-50' : ''}`}
                      />
                      {isDone && (
                        <span
                          aria-label={isFr ? 'Terminé' : 'Done'}
                          className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-[#6E8579] text-[#FAF8F4] ring-[1.5px] ring-white"
                        >
                          <Check className="h-2 w-2 stroke-[2.8]" />
                        </span>
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[13px] font-normal leading-snug ${
                          isDone ? 'text-[#8A9690]' : 'text-[#143B2B]'
                        }`}
                      >
                        {item.title}
                      </p>
                      {subtitle && (
                        <p
                          className={`truncate text-[11px] font-light ${
                            isDone ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
                          }`}
                        >
                          {subtitle}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {statusTab === 'all' && isNextTrip && (
                        <span
                          title={isFr ? 'Prochain voyage' : 'Next trip'}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F8F3E9] text-[#B39258]"
                        >
                          <Bookmark className="h-3 w-3 stroke-[1.8]" />
                        </span>
                      )}
                      {plannedDay && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-normal ${
                            isDone
                              ? 'bg-[#F2F4F2] text-[#8A9690]'
                              : 'bg-[#EEF5F1] text-[#143B2B]'
                          }`}
                        >
                          {isFr ? `J${plannedDay.dayNumber}` : `D${plannedDay.dayNumber}`}
                        </span>
                      )}
                      {typeof item.estimatedCost === 'number' && item.estimatedCost > 0 && (
                        <span
                          className={`text-[11px] font-normal tabular-nums ${
                            isDone ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
                          }`}
                        >
                          {formatCurrencyAmount(
                            item.estimatedCost,
                            state.currencies.tripCurrency,
                            locale
                          )}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </article>
      )}

      {/* Integrated London Bonus Ideas Accordion (London trip only) */}
      {isLondon && remainingBonusIdeas.length > 0 && (
        <article className="ivy-card overflow-hidden rounded-2xl">
          <button
            type="button"
            onClick={() => setBonusSectionOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
          >
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <span className="font-editorial text-[19px] font-normal text-[#143B2B]">
                {isFr ? 'Idées bonus Londres' : 'London bonus ideas'}
              </span>
              <span className="rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2 py-0.5 text-[10.5px] tabular-nums text-[#8F7038]">
                {remainingBonusIdeas.length}
              </span>
            </div>
            {bonusSectionOpen ? (
              <ChevronUp className="h-4 w-4 text-[#B39258]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#B39258]" />
            )}
          </button>

          {bonusSectionOpen && (
            <ul className="divide-y divide-[#F2EDE4] border-t border-[#F2EDE4]">
              {remainingBonusIdeas.map((bonus) => {
                const isExpanded = expandedBonusId === bonus.id;
                const isSchedBonus = schedulingBonusId === bonus.id;
                return (
                  <li key={bonus.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedBonusId(isExpanded ? null : bonus.id)
                      }
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[#FAF8F4]"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4]">
                        <Ticket className="h-3.5 w-3.5 stroke-[1.6] text-[#143B2B]" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-normal leading-snug text-[#143B2B]">
                          {bonus.title}
                        </p>
                        <p className="truncate text-[11px] font-light text-[#5F7067]">
                          {bonus.neighborhood} · {bonus.costLabel}
                        </p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#B39258]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#B39258]" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="space-y-2 bg-[#FAF8F4]/70 px-3.5 pt-1 pb-3">
                        <p className="text-[11.5px] font-light leading-relaxed text-[#5F7067]">
                          {bonus.description}
                        </p>
                        {canEdit && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleImportBonus(bonus, 'todo')}
                              className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1 text-[11px] font-medium text-[#143B2B] hover:border-[#143B2B]"
                            >
                              <Plus className="h-3 w-3 text-[#B39258]" />
                              <span>{isFr ? 'Ajouter à ToDo' : 'Add to ToDo'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSchedulingBonusId(isSchedBonus ? null : bonus.id);
                                setSchedulingId(null);
                                setTargetDayId(selectedDayId || days[0]?.id || '');
                                setTargetTime(bonus.suggestedTime || '14h30');
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-[#D8CEBC] bg-white px-2.5 py-1 text-[11px] font-medium text-[#143B2B] hover:border-[#143B2B]"
                            >
                              <CalendarPlus className="h-3 w-3 text-[#B39258]" />
                              <span>{isFr ? 'Planifier' : 'Schedule'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleImportBonus(bonus, 'next_trip')}
                              className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1 text-[11px] font-medium text-[#8F7038] hover:border-[#B39258]"
                            >
                              <Bookmark className="h-3 w-3" />
                              <span>{isFr ? 'Prochain voyage' : 'Next trip'}</span>
                            </button>
                          </div>
                        )}

                        {canEdit && isSchedBonus && (
                          <div className="space-y-2 rounded-xl border border-[#E5DEC9] bg-white p-2.5">
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={targetDayId}
                                onChange={(e) => setTargetDayId(e.target.value)}
                                className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-[12px] text-[#143B2B]"
                              >
                                {days.map((d) => {
                                  const dl = getDayLabel(d, lang);
                                  return (
                                    <option key={d.id} value={d.id}>
                                      {isFr ? 'J' : 'D'}
                                      {d.dayNumber} · {dl.dateShort}
                                    </option>
                                  );
                                })}
                              </select>
                              <TimePickerField
                                value={targetTime}
                                onChange={setTargetTime}
                                lang={lang}
                                label={isFr ? 'Heure de début' : 'Start time'}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleScheduleBonus(bonus)}
                              className="w-full rounded-xl bg-[#143B2B] py-2 text-[12px] font-medium text-[#FAF8F4]"
                            >
                              {isFr ? 'Ajouter au Planning' : 'Add to Plan'}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </article>
      )}

      {/* ToDo Detail Drawer (matching StepDetailModal) */}
      {selectedTodo &&
        (() => {
          const effStatus = getEffectiveStatus(selectedTodo);
          const isDone = effStatus === 'done';
          const isNextTrip = effStatus === 'next_trip';
          const plannedDay = selectedTodo.plannedDayId
            ? dayMap[selectedTodo.plannedDayId]
            : undefined;
          const plannedDayLbl = plannedDay ? getDayLabel(plannedDay, lang) : null;
          const isScheduling = schedulingId === selectedTodo.id;

          return createPortal(
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-end justify-center bg-[#143B2B]/35 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedTodoId(null);
                  setSchedulingId(null);
                }
              }}
            >
              <div
                className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#ECE7DE] bg-[#FAF8F4] shadow-2xl sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="border-b border-[#ECE7DE] bg-white px-5 pt-2.5 pb-4 sm:pt-4">
                  <div className="mb-2 flex justify-center sm:hidden">
                    <span className="h-1 w-10 rounded-full bg-[#D8CEBE]" />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => setDrawerKindPickerOpen((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-0.5 text-[10.5px] font-medium text-[#143B2B] transition hover:border-[#B39258]"
                        >
                          <TodoKindIcon
                            kind={selectedTodo.kind}
                            className="h-3 w-3 stroke-[1.7]"
                          />
                          <span>{getKindLabel(selectedTodo.kind, lang)}</span>
                          <ChevronDown
                            className={`h-3 w-3 text-[#B39258] transition-transform ${
                              drawerKindPickerOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-0.5 text-[10.5px] font-medium text-[#143B2B]">
                          <TodoKindIcon
                            kind={selectedTodo.kind}
                            className="h-3 w-3 stroke-[1.7]"
                          />
                          <span>{getKindLabel(selectedTodo.kind, lang)}</span>
                        </span>
                      )}
                      {typeof selectedTodo.estimatedCost === 'number' &&
                        selectedTodo.estimatedCost > 0 && (
                          <span className="rounded-full bg-[#F8F3E9] px-2.5 py-0.5 text-[10.5px] font-medium tabular-nums text-[#8F7038]">
                            {formatCurrencyAmount(
                              selectedTodo.estimatedCost,
                              state.currencies.tripCurrency,
                              locale
                            )}
                          </span>
                        )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTodoId(null);
                        setSchedulingId(null);
                        setDrawerKindPickerOpen(false);
                      }}
                      aria-label={isFr ? 'Fermer' : 'Close'}
                      className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:text-[#143B2B] sm:flex"
                    >
                      <X className="h-4 w-4 stroke-[1.6]" />
                    </button>
                  </div>

                  {canEdit && drawerKindPickerOpen && (
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {TODO_KINDS.map((kind) => {
                        const active = selectedTodo.kind === kind;
                        return (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => {
                              updateTodoItem(selectedTodo.id, { kind });
                              setDrawerKindPickerOpen(false);
                            }}
                            className={`flex flex-col items-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-[10.5px] font-medium transition ${
                              active
                                ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:border-[#B39258]'
                            }`}
                          >
                            <TodoKindIcon
                              kind={kind}
                              className={`h-3.5 w-3.5 stroke-[1.7] ${active ? '!text-[#D7BD8A]' : ''}`}
                            />
                            <span className="truncate">{getKindLabel(kind, lang)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-2.5 flex items-start justify-between gap-3">
                    <h3
                      className={`font-editorial min-w-0 flex-1 text-[24px] font-medium leading-snug ${
                        isDone ? 'text-[#8A9690]' : 'text-[#143B2B]'
                      }`}
                    >
                      {selectedTodo.title}
                    </h3>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleToggleDone(selectedTodo)}
                        className={`mt-0.5 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[11.5px] font-medium transition ${
                          isDone
                            ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                            : 'border-[#D8CEBE] bg-[#FAF8F4] text-[#143B2B] hover:border-[#143B2B]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[2.2]" />
                        <span>{isFr ? 'Fait' : 'Done'}</span>
                      </button>
                    )}
                  </div>

                  {canEdit && (
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleNextTrip(selectedTodo)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11.5px] font-medium transition ${
                          isNextTrip
                            ? 'border-[#B39258] bg-[#B39258] text-white'
                            : 'border-[#ECE7DE] bg-[#FAF8F4] text-[#8F7038] hover:border-[#B39258]'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5 stroke-[1.7]" />
                        <span>
                          {isNextTrip
                            ? isFr
                              ? 'Prochain voyage ✓'
                              : 'Next trip ✓'
                            : isFr
                              ? 'Prochain voyage'
                              : 'Next trip'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTodoId(null);
                          setSchedulingId(null);
                          openEditForm(selectedTodo);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1.5 text-[11.5px] font-normal text-[#143B2B] hover:border-[#B39258]"
                      >
                        <Pencil className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                        <span>{t.edit}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Body */}
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
                  {/* Planned link */}
                  {plannedDay && plannedDayLbl && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTodoId(null);
                        navigateToDay(plannedDay.id);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[#C6DFD2] bg-[#EDF5F0] px-3.5 py-2.5 text-left text-[12.5px] font-medium text-[#143B2B]"
                    >
                      <span>
                        {isFr ? 'Planifié · J' : 'Planned · D'}
                        {plannedDay.dayNumber} ({plannedDayLbl.dateShort})
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-normal text-[#143B2B]">
                        <span>{isFr ? 'Voir dans Planning' : 'Open in Plan'}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  )}

                  {/* Location + Maps */}
                  {selectedTodo.location && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3">
                      <div className="flex min-w-0 items-start gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
                        <p className="text-[13px] font-light leading-snug text-[#143B2B]">
                          {selectedTodo.location}
                        </p>
                      </div>
                      <a
                        href={buildMapsUrl(selectedTodo.title, selectedTodo.location)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-1.5 text-[11.5px] font-normal text-[#143B2B] hover:border-[#B39258]"
                      >
                        <Navigation className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                        <span>{t.maps}</span>
                      </a>
                    </div>
                  )}

                  {/* Note */}
                  {selectedTodo.note && (
                    <div className="rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3 text-[13px] font-light leading-relaxed text-[#143B2B]">
                      {selectedTodo.note}
                    </div>
                  )}

                  {/* Planifier section */}
                  {canEdit && !isDone && !isNextTrip && days.length > 0 && (
                    <div className="rounded-2xl border border-[#ECE7DE] bg-white p-3.5">
                      {!isScheduling ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSchedulingId(selectedTodo.id);
                            setTargetDayId(
                              selectedTodo.plannedDayId || selectedDayId || days[0].id
                            );
                            setTargetTime(selectedTodo.kind === 'repas' ? '12h30' : '14h30');
                          }}
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#143B2B] py-2.5 text-[12.5px] font-medium text-[#FAF8F4]"
                        >
                          <CalendarPlus className="h-4 w-4 text-[#D7BD8A]" />
                          <span>
                            {plannedDay
                              ? isFr
                                ? 'Replanifier dans le Planning'
                                : 'Reschedule in Plan'
                              : isFr
                                ? 'Planifier dans le Planning'
                                : 'Schedule in Plan'}
                          </span>
                        </button>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={targetDayId}
                              onChange={(e) => setTargetDayId(e.target.value)}
                              className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-[12px] text-[#143B2B]"
                            >
                              {days.map((d) => {
                                const dl = getDayLabel(d, lang);
                                return (
                                  <option key={d.id} value={d.id}>
                                    {isFr ? 'J' : 'D'}
                                    {d.dayNumber} · {dl.dateShort}
                                  </option>
                                );
                              })}
                            </select>
                            <TimePickerField
                              value={targetTime}
                              onChange={setTargetTime}
                              lang={lang}
                              label={isFr ? 'Heure de début' : 'Start time'}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              handleConfirmSchedule(selectedTodo);
                              setSelectedTodoId(null);
                            }}
                            className="w-full rounded-xl bg-[#143B2B] py-2.5 text-[12.5px] font-medium text-[#FAF8F4]"
                          >
                            {isFr ? 'Ajouter au Planning' : 'Add to Plan'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Delete */}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        deleteTodoItem(selectedTodo.id);
                        setSelectedTodoId(null);
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[#7C2D36]/20 bg-[#FCF5F5] py-2.5 text-[12px] font-medium text-[#7C2D36]"
                    >
                      <Trash2 className="h-3.5 w-3.5 stroke-[1.6]" />
                      <span>{t.delete}</span>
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
