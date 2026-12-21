import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { BONUS_ACTIVITIES } from '../data/bonusActivities';
import { formatCurrencyAmount, getCurrencyChipLabel } from '../data/currencies';
import {
  getDayLabel,
  getKidRatingLabel,
  getTagLabel,
  UI_TEXT,
} from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type {
  ActivityTag,
  BonusActivity,
  TripDay,
  TripTodoItem,
} from '../types/trip';
import {
  computeStepCompatibility,
  getYoungestTravelerAge,
} from '../utils/compatibility';

type ScopeFilter = 'todo' | 'planned' | 'bonus' | 'all';
type TodoKindFilter = 'all' | 'activite' | 'repas';
const ALL_TAGS: ActivityTag[] = ['gratuit', 'resident_th', 'interieur', 'top_4_ans'];
const GENERIC_TAGS: ActivityTag[] = ['gratuit', 'interieur', 'top_4_ans'];

export function ActivitesTab() {
  const {
    lang,
    state,
    days,
    selectedDayId,
    assignBonusActivity,
    navigateToDay,
    canEdit,
    addTodoItem,
    updateTodoItem,
    deleteTodoItem,
    scheduleTodoItem,
  } = useTrip();
  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const isLondon = Boolean(state.meta.isLondonDefault);
  const todos = state.todos ?? [];
  const tripCurrencyChip = getCurrencyChipLabel(state.currencies.tripCurrency);

  const youngestAge = useMemo(
    () => getYoungestTravelerAge(state.people, state.travelerAges),
    [state.people, state.travelerAges]
  );

  const [scope, setScope] = useState<ScopeFilter>('todo');
  const [todoKindFilter, setTodoKindFilter] = useState<TodoKindFilter>('all');
  const [activeTags, setActiveTags] = useState<ActivityTag[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [targetDayId, setTargetDayId] = useState<string>(selectedDayId);
  const [targetTime, setTargetTime] = useState<string>('14h30');
  const [justAssigned, setJustAssigned] = useState<Record<string, string>>({});

  // ToDo inline add/edit state
  const [showTodoForm, setShowTodoForm] = useState(false);
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [todoKind, setTodoKind] = useState<'activite' | 'repas'>('activite');
  const [todoTitle, setTodoTitle] = useState('');
  const [todoLocation, setTodoLocation] = useState('');
  const [todoCostStr, setTodoCostStr] = useState('');
  const [todoNote, setTodoNote] = useState('');
  const [schedulingTodoId, setSchedulingTodoId] = useState<string | null>(null);
  const [lastScheduledBanner, setLastScheduledBanner] = useState<{
    title: string;
    dayId: string;
  } | null>(null);

  useEffect(() => {
    setScope('todo');
    setActiveTags([]);
    setAssigningId(null);
    setSchedulingTodoId(null);
    setShowTodoForm(false);
    setEditingTodoId(null);
    setLastScheduledBanner(null);
  }, [isLondon]);

  useEffect(() => {
    setTargetDayId(selectedDayId);
  }, [selectedDayId]);

  const dayMap = useMemo<Record<string, TripDay>>(
    () => Object.fromEntries(days.map((d) => [d.id, d])),
    [days]
  );

  const visibleTags = isLondon ? ALL_TAGS : GENERIC_TAGS;

  const getDynamicTagLabel = (tag: ActivityTag): string => {
    if (tag === 'top_4_ans') {
      if (typeof youngestAge === 'number') {
        return lang === 'fr' ? `Top ${youngestAge} ans` : `Top age ${youngestAge}`;
      }
      if (!isLondon) {
        return lang === 'fr' ? 'Adapté à tous' : 'All ages';
      }
    }
    return getTagLabel(tag, lang);
  };

  const toggleTag = (tag: ActivityTag) => {
    setActiveTags((prev) =>
      prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
    );
  };

  const assignedBonusMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const step of state.steps) {
      if (step.bonusActivityId) {
        map.set(step.bonusActivityId, step.dayId);
      }
    }
    return map;
  }, [state.steps]);

  const plannedActivities = useMemo(
    () => state.steps.filter((s) => s.kind !== 'repas' && s.kind !== 'transport'),
    [state.steps]
  );

  const filteredTodos = useMemo(() => {
    if (scope !== 'todo') return [];
    if (todoKindFilter === 'all') return todos;
    return todos.filter((item) => item.kind === todoKindFilter);
  }, [scope, todos, todoKindFilter]);

  const filteredPlanned = useMemo(() => {
    if (scope === 'todo' || (isLondon && scope === 'bonus')) return [];
    return plannedActivities.filter((step) => {
      if (activeTags.length === 0) return true;
      const stepTags = step.tags ?? [];
      return activeTags.every((tag) => {
        if (tag === 'gratuit') {
          return stepTags.includes('gratuit') || step.costGbp === 0;
        }
        if (tag === 'top_4_ans') {
          if (stepTags.includes('top_4_ans')) return true;
          const compat = computeStepCompatibility(
            step,
            state.people,
            state.travelerAges,
            state.meta.isLondonDefault,
            lang
          );
          return compat.length > 0 && compat.every((c) => c.rating !== 'Calme' && !c.belowMinAge);
        }
        return stepTags.includes(tag);
      });
    });
  }, [
    isLondon,
    scope,
    plannedActivities,
    activeTags,
    state.people,
    state.travelerAges,
    state.meta.isLondonDefault,
    lang,
  ]);

  const filteredBonus = useMemo(() => {
    if (!isLondon || scope === 'todo' || scope === 'planned') return [];
    return BONUS_ACTIVITIES.filter((act) => {
      if (activeTags.length === 0) return true;
      return activeTags.every((tag) => act.tags.includes(tag));
    });
  }, [isLondon, scope, activeTags]);

  const openAssignPicker = (activity: BonusActivity) => {
    setAssigningId(activity.id);
    setTargetDayId(selectedDayId);
    setTargetTime(activity.suggestedTime);
  };

  const confirmAssign = (activity: BonusActivity) => {
    assignBonusActivity(activity, targetDayId, targetTime);
    setAssigningId(null);
    setJustAssigned((prev) => ({ ...prev, [activity.id]: targetDayId }));
  };

  const openAddTodoForm = (defaultKind: 'activite' | 'repas' = 'activite') => {
    setEditingTodoId(null);
    setTodoKind(defaultKind);
    setTodoTitle('');
    setTodoLocation('');
    setTodoCostStr('');
    setTodoNote('');
    setShowTodoForm(true);
  };

  const openEditTodoForm = (item: TripTodoItem) => {
    setEditingTodoId(item.id);
    setTodoKind(item.kind);
    setTodoTitle(item.title);
    setTodoLocation(item.location ?? '');
    setTodoCostStr(
      typeof item.estimatedCost === 'number' ? String(item.estimatedCost) : ''
    );
    setTodoNote(item.note ?? '');
    setShowTodoForm(true);
  };

  const handleTodoSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!todoTitle.trim()) return;
    const parsedCost =
      todoCostStr.trim() === ''
        ? undefined
        : Number(todoCostStr.replace(',', '.'));
    const cleanCost =
      typeof parsedCost === 'number' && !Number.isNaN(parsedCost) && parsedCost >= 0
        ? parsedCost
        : undefined;

    if (editingTodoId) {
      updateTodoItem(editingTodoId, {
        kind: todoKind,
        title: todoTitle,
        location: todoLocation,
        note: todoNote,
        estimatedCost: cleanCost,
      });
    } else {
      addTodoItem({
        kind: todoKind,
        title: todoTitle,
        location: todoLocation,
        note: todoNote,
        estimatedCost: cleanCost,
      });
    }
    setShowTodoForm(false);
    setEditingTodoId(null);
  };

  const openScheduleTodoPicker = (item: TripTodoItem) => {
    setSchedulingTodoId(item.id);
    setTargetDayId(selectedDayId || days[0]?.id || '');
    setTargetTime(item.kind === 'repas' ? '12h30' : '14h30');
  };

  const confirmScheduleTodo = (item: TripTodoItem) => {
    const dayId = targetDayId || days[0]?.id || '';
    if (!dayId) return;
    scheduleTodoItem(item.id, dayId, targetTime);
    setSchedulingTodoId(null);
    setLastScheduledBanner({ title: item.title, dayId });
  };

  return (
    <section id="tab-panel-activites" className="space-y-5">
      <div className="pt-2">
        <span className="text-[11px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
          {isLondon
            ? t.activities.eyebrow
            : `${state.meta.destination} · ${todos.length} ToDo · ${plannedActivities.length} ${t.activities.planned.toLowerCase()}`}
        </span>
        <h2 className="font-editorial mt-1 text-[30px] font-normal leading-tight text-[#143B2B]">
          {isLondon ? t.activities.title : t.nav.activites}
        </h2>
      </div>

      <div
        className={`grid gap-1 rounded-2xl border border-[#ECE7DE] bg-white p-1 ${
          isLondon ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        {(isLondon
          ? ([
              ['todo', `ToDo (${todos.length})`],
              ['bonus', `${t.activities.bonus} (${BONUS_ACTIVITIES.length})`],
              ['planned', `${t.activities.planned} (${plannedActivities.length})`],
            ] as const)
          : ([
              ['todo', `ToDo (${todos.length})`],
              ['planned', `${t.activities.planned} (${plannedActivities.length})`],
            ] as const)
        ).map(([val, label]) => (
          <button
            key={val}
            id={`activities-scope-${val}`}
            type="button"
            onClick={() => setScope(val)}
            className={`rounded-xl py-2 text-[12px] transition ${
              scope === val
                ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                : 'font-light text-[#5F7067] hover:text-[#143B2B]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ================================================= */}
      {/* SECTION TODO : IDÉES D'ACTIVITÉS & RESTAURANTS     */}
      {/* ================================================= */}
      {scope === 'todo' && (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  ['all', lang === 'fr' ? 'Tout' : 'All'],
                  ['activite', lang === 'fr' ? 'Activités' : 'Activities'],
                  ['repas', lang === 'fr' ? 'Restaurants' : 'Restaurants'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setTodoKindFilter(val)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] transition ${
                    todoKindFilter === val
                      ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                      : 'border-[#ECE7DE] bg-white font-light text-[#143B2B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {canEdit && !showTodoForm && (
              <button
                type="button"
                id="add-todo-open-btn"
                onClick={() =>
                  openAddTodoForm(todoKindFilter === 'repas' ? 'repas' : 'activite')
                }
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#143B2B] px-3 py-2 text-[12px] font-normal text-[#FAF8F4]"
              >
                <Plus className="h-3.5 w-3.5 stroke-[1.8] text-[#D7BD8A]" />
                <span>{lang === 'fr' ? 'Ajouter' : 'Add'}</span>
              </button>
            )}
          </div>

          {lastScheduledBanner && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#143B2B]/20 bg-[#EEF5F1] px-3.5 py-2.5 text-[12px] text-[#143B2B]">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <Check className="h-3.5 w-3.5 shrink-0 stroke-[2] text-[#2F6B4F]" />
                <span className="truncate">
                  {lang === 'fr'
                    ? `« ${lastScheduledBanner.title} » programmé !`
                    : `"${lastScheduledBanner.title}" scheduled!`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => navigateToDay(lastScheduledBanner.dayId, 'planning')}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-[#143B2B] underline decoration-[#B39258] underline-offset-2"
              >
                <span>Planning</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          )}

          {canEdit && showTodoForm && (
            <form
              onSubmit={handleTodoSubmit}
              className="ivy-card space-y-3 rounded-2xl p-4"
            >
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] p-1">
                <button
                  type="button"
                  onClick={() => setTodoKind('activite')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12px] transition ${
                    todoKind === 'activite'
                      ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                      : 'font-light text-[#5F7067]'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5 stroke-[1.6]" />
                  <span>{lang === 'fr' ? 'Activité' : 'Activity'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTodoKind('repas')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12px] transition ${
                    todoKind === 'repas'
                      ? 'bg-[#EFE1C6] font-medium text-[#5C3F17]'
                      : 'font-light text-[#5F7067]'
                  }`}
                >
                  <UtensilsCrossed className="h-3.5 w-3.5 stroke-[1.6]" />
                  <span>{lang === 'fr' ? 'Restaurant' : 'Restaurant'}</span>
                </button>
              </div>

              <div>
                <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                  {lang === 'fr' ? 'Nom *' : 'Name *'}
                </label>
                <input
                  id="todo-title-input"
                  type="text"
                  required
                  value={todoTitle}
                  onChange={(e) => setTodoTitle(e.target.value)}
                  placeholder={
                    todoKind === 'repas'
                      ? lang === 'fr'
                        ? 'Ex. Dishoom Covent Garden, Borough Market...'
                        : 'e.g. Dishoom Covent Garden...'
                      : lang === 'fr'
                        ? 'Ex. Sky Garden, Croisière Tamise...'
                        : 'e.g. Sky Garden, Thames Cruise...'
                  }
                  className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[13px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Quartier / Lieu' : 'Area / Location'}
                  </label>
                  <input
                    type="text"
                    value={todoLocation}
                    onChange={(e) => setTodoLocation(e.target.value)}
                    placeholder={state.meta.destination}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? `Coût (${tripCurrencyChip})` : `Cost (${tripCurrencyChip})`}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={todoCostStr}
                    onChange={(e) => setTodoCostStr(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-[12.5px] font-normal tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                  {lang === 'fr' ? 'Note / astuce (optionnel)' : 'Note / tip (optional)'}
                </label>
                <textarea
                  rows={2}
                  value={todoNote}
                  onChange={(e) => setTodoNote(e.target.value)}
                  placeholder={
                    lang === 'fr'
                      ? 'Ex. Recommandé par un ami, penser à réserver...'
                      : 'e.g. Recommended by a friend, book ahead...'
                  }
                  className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] font-light text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowTodoForm(false);
                    setEditingTodoId(null);
                  }}
                  className="rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2 text-[12px] font-light text-[#5F7067]"
                >
                  {t.cancel}
                </button>
                <button
                  id="todo-save-btn"
                  type="submit"
                  className="rounded-xl bg-[#143B2B] px-4 py-2 text-[12px] font-normal text-[#FAF8F4]"
                >
                  {t.save}
                </button>
              </div>
            </form>
          )}

          {filteredTodos.length > 0 ? (
            <div className="space-y-3">
              {filteredTodos.map((item) => {
                const isScheduling = schedulingTodoId === item.id;
                const isMeal = item.kind === 'repas';
                return (
                  <article
                    key={item.id}
                    id={`todo-card-${item.id}`}
                    className={`rounded-2xl border p-4 shadow-[0_2px_10px_rgba(20,59,43,0.03)] ${
                      isMeal
                        ? 'border-[#E8DEC9] bg-[#FDFBF6]'
                        : 'border-[#ECE7DE] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                              isMeal
                                ? 'bg-[#EFE1C6] text-[#5C3F17]'
                                : 'bg-[#EEF5F1] text-[#143B2B]'
                            }`}
                          >
                            {isMeal ? (
                              <UtensilsCrossed className="h-3 w-3 stroke-[1.6]" />
                            ) : (
                              <Compass className="h-3 w-3 stroke-[1.6]" />
                            )}
                            <span>
                              {isMeal
                                ? lang === 'fr'
                                  ? 'Restaurant'
                                  : 'Restaurant'
                                : lang === 'fr'
                                  ? 'Activité'
                                  : 'Activity'}
                            </span>
                          </span>
                          {typeof item.estimatedCost === 'number' && item.estimatedCost > 0 && (
                            <span className="font-normal tabular-nums text-[#8F7038]">
                              ·{' '}
                              {formatCurrencyAmount(
                                item.estimatedCost,
                                state.currencies.tripCurrency,
                                locale
                              )}
                            </span>
                          )}
                        </div>

                        <h4 className="font-editorial mt-1.5 text-[21px] font-medium leading-snug text-[#143B2B]">
                          {item.title}
                        </h4>

                        {item.location && (
                          <p className="mt-1 flex items-center gap-1.5 text-[12px] font-light text-[#5F7067]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#B39258]" />
                            <span className="truncate">{item.location}</span>
                          </p>
                        )}

                        {item.note && (
                          <p className="mt-1.5 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                            {item.note}
                          </p>
                        )}
                      </div>

                      {canEdit && !isScheduling && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditTodoForm(item)}
                            aria-label={t.edit}
                            className="rounded-lg p-1.5 text-[#5F7067] hover:bg-[#FAF8F4] hover:text-[#143B2B]"
                          >
                            <Pencil className="h-3.5 w-3.5 stroke-[1.5]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTodoItem(item.id)}
                            aria-label={t.delete}
                            className="rounded-lg p-1.5 text-[#5F7067] hover:bg-[#FDF3F4] hover:text-[#7C2D36]"
                          >
                            <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                          </button>
                        </div>
                      )}
                    </div>

                    {canEdit && (
                      <div className="mt-3 border-t border-[#F2EDE4] pt-3">
                        {isScheduling ? (
                          <div className="space-y-2.5 rounded-xl bg-[#FAF8F4] p-3">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-[#8F7038]">
                              {lang === 'fr'
                                ? 'Choisir le jour et l’horaire'
                                : 'Choose day & time'}
                            </p>
                            <div className="grid grid-cols-3 gap-2">
                              <select
                                value={targetDayId}
                                onChange={(e) => setTargetDayId(e.target.value)}
                                className="col-span-2 rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12px] font-normal text-[#143B2B]"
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
                              <input
                                type="text"
                                value={targetTime}
                                onChange={(e) => setTargetTime(e.target.value)}
                                placeholder="14h30"
                                className="rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12px] font-normal tabular-nums text-[#143B2B]"
                              />
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setSchedulingTodoId(null)}
                                className="rounded-lg border border-[#ECE7DE] bg-white px-3 py-1.5 text-[12px] font-light text-[#5F7067]"
                              >
                                {t.cancel}
                              </button>
                              <button
                                type="button"
                                id={`confirm-schedule-todo-${item.id}`}
                                onClick={() => confirmScheduleTodo(item)}
                                className="rounded-lg bg-[#143B2B] px-3.5 py-1.5 text-[12px] font-medium text-[#FAF8F4]"
                              >
                                {lang === 'fr' ? 'Programmer' : 'Schedule'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              id={`schedule-todo-btn-${item.id}`}
                              onClick={() => openScheduleTodoPicker(item)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-3.5 py-1.5 text-[12px] font-normal text-[#FAF8F4]"
                            >
                              <CalendarPlus className="h-3.5 w-3.5 stroke-[1.6] text-[#D7BD8A]" />
                              <span>{lang === 'fr' ? 'Programmer' : 'Schedule'}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            !showTodoForm && (
              <div className="ivy-card rounded-2xl p-6 text-center">
                <p className="font-editorial text-[20px] font-normal text-[#143B2B]">
                  {lang === 'fr'
                    ? 'Aucune idée en attente'
                    : 'No unscheduled ideas yet'}
                </p>
                <p className="mt-1.5 text-[12.5px] font-light text-[#5F7067]">
                  {lang === 'fr'
                    ? 'Notez ici les activités et restaurants auxquels vous pensez, puis programmez-les en 1 clic dès que vous êtes décidés.'
                    : 'Jot down activities and restaurants you are considering, then schedule them into the itinerary in 1 tap.'}
                </p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openAddTodoForm('activite')}
                    className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-4 py-2 text-[12px] font-normal text-[#FAF8F4]"
                  >
                    <Plus className="h-3.5 w-3.5 stroke-[1.7] text-[#D7BD8A]" />
                    <span>
                      {lang === 'fr' ? 'Ajouter une première idée' : 'Add your first idea'}
                    </span>
                  </button>
                )}
              </div>
            )
          )}
        </div>
      )}

      {scope !== 'todo' && (
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
          {visibleTags.map((tag) => {
            const active = activeTags.includes(tag);
            return (
              <button
                key={tag}
                id={`activities-tag-${tag}`}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[12px] transition ${
                  active
                    ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                    : 'border-[#ECE7DE] bg-white font-light text-[#143B2B]'
                }`}
              >
                {getDynamicTagLabel(tag)}
              </button>
            );
          })}
        </div>
      )}

      {filteredBonus.length > 0 && (
        <div className="space-y-3.5">
          {scope === 'all' && (
            <h3 className="font-editorial text-[22px] font-normal text-[#143B2B]">
              {t.activities.bonusHeading}
            </h3>
          )}

          {filteredBonus.map((act) => {
            const assignedDayId = assignedBonusMap.get(act.id) || justAssigned[act.id];
            const assignedDay = assignedDayId ? dayMap[assignedDayId] : undefined;
            const isPicking = assigningId === act.id;
            const isExpanded = expandedId === act.id;

            return (
              <article
                key={act.id}
                id={`bonus-card-${act.id}`}
                className="ivy-card rounded-2xl p-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-light text-[#8F7038]">
                    <span>{act.costLabel}</span>
                    <span className="text-[#D4CBB9]">•</span>
                    <span>{act.duration}</span>
                  </div>
                  <h4 className="font-editorial mt-1 text-[21px] font-medium leading-snug text-[#143B2B]">
                    {act.title}
                  </h4>
                  <p className="mt-1 flex items-center gap-1.5 text-[12px] font-light text-[#5F7067]">
                    <MapPin className="h-3.5 w-3.5 shrink-0 stroke-[1.5] text-[#B39258]" />
                    <span className="truncate">{act.neighborhood}</span>
                  </p>
                </div>

                {isExpanded && (
                  <div className="mt-3 space-y-2.5 border-t border-[#F2EDE4] pt-3 text-[13px] font-light leading-relaxed text-[#143B2B]/90">
                    <p>{act.description}</p>
                    <p className="text-[12px] text-[#5F7067]">
                      {t.activities.access} : {act.transport}
                    </p>
                    <div className="space-y-1.5 rounded-xl bg-[#FAF8F4] px-3 py-2.5 text-[12px] text-[#5F7067]">
                      <p>
                        <span className="font-medium text-[#143B2B]">Aya — </span>
                        {act.ayaNote}
                      </p>
                      <p>
                        <span className="font-medium text-[#143B2B]">Adam — </span>
                        {act.adamNote}
                      </p>
                    </div>
                  </div>
                )}

                <div className="mt-3.5 border-t border-[#F2EDE4] pt-3">
                  {isPicking ? (
                    <div className="space-y-2.5 rounded-xl bg-[#FAF8F4] p-3">
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={targetDayId}
                          onChange={(e) => setTargetDayId(e.target.value)}
                          className="col-span-2 rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12px] font-normal text-[#143B2B]"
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
                        <input
                          type="text"
                          value={targetTime}
                          onChange={(e) => setTargetTime(e.target.value)}
                          className="rounded-lg border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12px] font-normal text-[#143B2B]"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setAssigningId(null)}
                          className="rounded-lg border border-[#ECE7DE] bg-white px-3 py-1.5 text-[12px] font-light text-[#5F7067]"
                        >
                          {t.cancel}
                        </button>
                        <button
                          type="button"
                          id={`confirm-assign-${act.id}`}
                          onClick={() => confirmAssign(act)}
                          className="rounded-lg bg-[#143B2B] px-3.5 py-1.5 text-[12px] font-medium text-[#FAF8F4]"
                        >
                          {t.add}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : act.id)}
                        className="inline-flex items-center gap-1 text-[12px] font-light text-[#8F7038]"
                      >
                        <span>{isExpanded ? t.less : t.details}</span>
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5 stroke-[1.5]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 stroke-[1.5]" />
                        )}
                      </button>

                      <div className="flex items-center gap-2">
                        {assignedDay && (
                          <button
                            type="button"
                            onClick={() => navigateToDay(assignedDay.id, 'planning')}
                            className="inline-flex items-center gap-1 rounded-full bg-[#F8F3E9] px-2.5 py-1 text-[11px] font-medium text-[#143B2B]"
                          >
                            <Check className="h-3 w-3" />
                            <span>
                              {lang === 'fr' ? 'J' : 'D'}
                              {assignedDay.dayNumber}
                            </span>
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            id={`assign-btn-${act.id}`}
                            onClick={() => openAssignPicker(act)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-3 py-1.5 text-[12px] font-normal text-[#FAF8F4]"
                          >
                            <CalendarPlus className="h-3.5 w-3.5 stroke-[1.5] text-[#D7BD8A]" />
                            <span>{t.activities.assign}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {filteredPlanned.length > 0 && (
        <div className="space-y-3">
          {isLondon && scope === 'all' && (
            <h3 className="font-editorial pt-1 text-[22px] font-normal text-[#143B2B]">
              {t.activities.plannedHeading}
            </h3>
          )}
          {filteredPlanned.map((step) => {
            const day = dayMap[step.dayId];
            const dl = day ? getDayLabel(day, lang) : undefined;
            const compat = computeStepCompatibility(
              step,
              state.people,
              state.travelerAges,
              state.meta.isLondonDefault,
              lang
            );
            return (
              <div
                key={step.id}
                className="ivy-card flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-light text-[#8F7038]">
                    {day && dl && (
                      <span>
                        {lang === 'fr' ? 'J' : 'D'}
                        {day.dayNumber} · {dl.dateShort}
                      </span>
                    )}
                    <span className="text-[#D4CBB9]">•</span>
                    <span className="tabular-nums">{step.timeStart}</span>
                  </div>
                  <p className="font-editorial mt-0.5 truncate text-[19px] font-medium text-[#143B2B]">
                    {step.title}
                  </p>
                  {compat.length > 0 && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-light text-[#5F7067]">
                      {compat.map((c, idx) => (
                        <span key={c.name} className="inline-flex items-center gap-1.5">
                          {idx > 0 && <span className="text-[#D4CBB9]">•</span>}
                          <span className={c.belowMinAge ? 'font-normal text-[#7C2D36]' : undefined}>
                            {c.name} · {getKidRatingLabel(c.rating, lang)}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigateToDay(step.dayId, 'planning')}
                  aria-label="Open in Plan"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-[#FAF8F4] text-[#143B2B]"
                >
                  <ArrowRight className="h-3.5 w-3.5 stroke-[1.5]" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {scope !== 'todo' && filteredBonus.length === 0 && filteredPlanned.length === 0 && (
        <div className="ivy-card rounded-2xl p-6 text-center">
          <p className="font-editorial text-[20px] font-normal text-[#143B2B]">
            {t.activities.empty}
          </p>
          {activeTags.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setActiveTags([]);
              }}
              className="mt-3 rounded-xl bg-[#143B2B] px-4 py-2 text-[12px] font-normal text-[#FAF8F4]"
            >
              {t.activities.showAll}
            </button>
          ) : (
            <p className="mt-1.5 text-[12.5px] font-light text-[#5F7067]">
              {t.freeDayDesc}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
