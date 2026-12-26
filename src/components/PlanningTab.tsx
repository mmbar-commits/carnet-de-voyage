import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  List,
  Plus,
  Ticket,
  UtensilsCrossed,
} from 'lucide-react';
import { formatCurrencyAmount } from '../data/currencies';
import { isValidTransportMode } from '../data/transports';
import { getBookingLabel, getDayLabel, UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { TransportMode, TripStep } from '../types/trip';
import {
  getDefaultDayIdForTrip,
  getTodayIsoInTimezone,
} from '../utils/tripDay';
import { DaySelector } from './DaySelector';
import { StepCard } from './StepCard';
import { StepModal } from './StepModal';
import { TransportModeIcon } from './TransportModeIcon';
import { WeatherStrip } from './WeatherBadge';

export function PlanningTab() {
  const {
    lang,
    state,
    days,
    selectedDayId,
    setSelectedDayId,
    setActiveTab,
    planningViewMode: viewMode,
    setPlanningViewMode: setViewMode,
    canEdit,
    weatherByDay,
    toggleStepDone,
    cycleStepBookingStatus,
    addStep,
    updateStep,
    deleteStep,
    moveStepOrder,
    moveStepToDay,
  } = useTrip();

  const [overviewActiveDayId, setOverviewActiveDayId] = useState<string>(
    () => selectedDayId || days[0]?.id || ''
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStep, setEditingStep] = useState<TripStep | undefined>(undefined);

  const overviewDayRefs = useRef<Record<string, HTMLElement | null>>({});
  const programmaticScrollUntilRef = useRef<number>(0);

  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const day = days.find((d) => d.id === selectedDayId) ?? days[0];
  const dayLbl = getDayLabel(day, lang);
  const dayWeather = weatherByDay[day.id];
  const todayIso = useMemo(
    () => getTodayIsoInTimezone(state.meta.timezone),
    [state.meta.timezone]
  );

  const daySteps = useMemo(
    () =>
      state.steps
        .filter((s) => s.dayId === day.id)
        .sort((a, b) => a.order - b.order),
    [state.steps, day.id]
  );

  const stepsByDay = useMemo(() => {
    const map = new Map<string, TripStep[]>();
    for (const d of days) {
      map.set(d.id, []);
    }
    for (const s of state.steps) {
      const list = map.get(s.dayId);
      if (list) list.push(s);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [days, state.steps]);

  const doneCount = daySteps.filter((s) => s.done).length;

  const scrollToOverviewDay = useCallback(
    (dayId: string, behavior: ScrollBehavior = 'smooth') => {
      setOverviewActiveDayId(dayId);
      setSelectedDayId(dayId);
      programmaticScrollUntilRef.current =
        Date.now() + (behavior === 'smooth' ? 550 : 200);

      const container = document.getElementById('app-scroll-container');
      const el = overviewDayRefs.current[dayId];
      if (!container || !el) return;

      const stickyHeight =
        document.getElementById('day-selector-sticky')?.getBoundingClientRect().height ?? 76;
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetScrollTop =
        container.scrollTop + (elRect.top - containerRect.top) - stickyHeight - 12;

      container.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior,
      });
    },
    [setSelectedDayId]
  );

  const pendingOverviewDayIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (viewMode !== 'overview' || days.length === 0) return;

    const container = document.getElementById('app-scroll-container');
    if (!container) return;

    let rafId: number | null = null;
    let initialScrollRafId: number | null = null;

    const computeActiveDay = () => {
      rafId = null;
      if (Date.now() < programmaticScrollUntilRef.current) return;

      const containerRect = container.getBoundingClientRect();
      const stickyHeight =
        document.getElementById('day-selector-sticky')?.getBoundingClientRect().height ?? 76;
      const triggerY = containerRect.top + stickyHeight + 28;

      const isAtBottom =
        container.scrollTop + container.clientHeight >= container.scrollHeight - 4;
      if (isAtBottom && container.scrollTop > 0) {
        const lastDay = days[days.length - 1];
        const lastEl = overviewDayRefs.current[lastDay.id];
        if (lastEl && lastEl.getBoundingClientRect().top < containerRect.bottom) {
          setOverviewActiveDayId((prev) => (prev === lastDay.id ? prev : lastDay.id));
          setSelectedDayId(lastDay.id);
          return;
        }
      }

      let activeId = days[0].id;
      for (const d of days) {
        const el = overviewDayRefs.current[d.id];
        if (!el) continue;
        if (el.getBoundingClientRect().top <= triggerY) {
          activeId = d.id;
        } else {
          break;
        }
      }

      setOverviewActiveDayId((prev) => (prev === activeId ? prev : activeId));
      setSelectedDayId(activeId);
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(computeActiveDay);
    };

    const pendingDay = pendingOverviewDayIdRef.current;
    pendingOverviewDayIdRef.current = null;
    const initialTargetDayId =
      pendingDay && days.some((d) => d.id === pendingDay)
        ? pendingDay
        : selectedDayId && days.some((d) => d.id === selectedDayId)
          ? selectedDayId
          : days.some((d) => d.id === todayIso)
            ? todayIso
            : null;

    if (initialTargetDayId && initialTargetDayId !== days[0].id) {
      setOverviewActiveDayId(initialTargetDayId);
      programmaticScrollUntilRef.current = Date.now() + 250;
      initialScrollRafId = window.requestAnimationFrame(() => {
        scrollToOverviewDay(initialTargetDayId, pendingDay ? 'smooth' : 'auto');
      });
    } else if (pendingDay && initialTargetDayId) {
      setOverviewActiveDayId(initialTargetDayId);
      initialScrollRafId = window.requestAnimationFrame(() => {
        scrollToOverviewDay(initialTargetDayId, 'smooth');
      });
    } else {
      computeActiveDay();
    }

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (initialScrollRafId !== null) window.cancelAnimationFrame(initialScrollRafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, days, todayIso, scrollToOverviewDay]);

  useEffect(() => {
    const onTabReclick = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab !== 'planning' || days.length === 0) return;
      const targetDayId = getDefaultDayIdForTrip(days, state.meta.timezone);
      if (viewMode === 'overview') {
        scrollToOverviewDay(targetDayId, 'smooth');
      } else {
        pendingOverviewDayIdRef.current = targetDayId;
        setSelectedDayId(targetDayId);
        setOverviewActiveDayId(targetDayId);
        setViewMode('overview');
      }
    };
    window.addEventListener('carnet:tab-reclick', onTabReclick);
    return () => window.removeEventListener('carnet:tab-reclick', onTabReclick);
  }, [days, state.meta.timezone, viewMode, scrollToOverviewDay, setSelectedDayId, setViewMode]);

  const pendingScrollStepIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (viewMode !== 'day') return;
    const stepId = pendingScrollStepIdRef.current;
    if (!stepId) return;
    pendingScrollStepIdRef.current = null;

    let raf1 = 0;
    let raf2 = 0;
    let highlightTimer: number | undefined;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const container = document.getElementById('app-scroll-container');
        const el = document.getElementById(`step-card-${stepId}`);
        if (!el) return;

        if (container) {
          const stickyHeight =
            document.getElementById('day-selector-sticky')?.getBoundingClientRect().height ?? 76;
          const containerRect = container.getBoundingClientRect();
          const elRect = el.getBoundingClientRect();
          const targetScrollTop =
            container.scrollTop + (elRect.top - containerRect.top) - stickyHeight - 16;
          container.scrollTo({
            top: Math.max(0, targetScrollTop),
            behavior: 'smooth',
          });
        } else {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        el.classList.add('ring-2', 'ring-[#B39258]/70');
        highlightTimer = window.setTimeout(() => {
          el.classList.remove('ring-2', 'ring-[#B39258]/70');
        }, 1400);
      });
    });

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (highlightTimer) window.clearTimeout(highlightTimer);
    };
  }, [viewMode, selectedDayId]);

  const openDayInDetail = (dayId: string, stepId?: string) => {
    pendingScrollStepIdRef.current = stepId ?? null;
    setSelectedDayId(dayId);
    setViewMode('day');
  };

  return (
    <section id="tab-panel-planning" className="space-y-4">
      {/* Compact view switcher: Tout le voyage / Par jour */}
      <div className="pt-2">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-[#ECE7DE] bg-white p-1">
          <button
            type="button"
            id="planning-view-overview"
            onClick={() => setViewMode('overview')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] transition ${
              viewMode === 'overview'
                ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                : 'font-light text-[#5F7067] hover:text-[#143B2B]'
            }`}
          >
            <List className="h-3.5 w-3.5 stroke-[1.6]" />
            <span>
              {lang === 'fr' ? 'Tout le voyage' : 'Full trip'} ({state.steps.length})
            </span>
          </button>
          <button
            type="button"
            id="planning-view-day"
            onClick={() => setViewMode('day')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] transition ${
              viewMode === 'day'
                ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                : 'font-light text-[#5F7067] hover:text-[#143B2B]'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5 stroke-[1.6]" />
            <span>{lang === 'fr' ? 'Par jour' : 'By day'}</span>
          </button>
        </div>
      </div>

      <DaySelector
        activeDayId={viewMode === 'overview' ? overviewActiveDayId : selectedDayId}
        onSelectDay={viewMode === 'overview' ? scrollToOverviewDay : setSelectedDayId}
      />

      {viewMode === 'overview' ? (
        <div id="planning-full-overview" className="space-y-3.5">
          <div className="flex items-baseline justify-between gap-2 px-0.5">
            <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
              {lang === 'fr' ? 'Vue d’ensemble' : 'Trip overview'}
            </h2>
            <span className="text-[11.5px] font-light text-[#5F7067]">
              {days.length} {lang === 'fr' ? 'jours' : 'days'} · {state.steps.length}{' '}
              {lang === 'fr' ? 'étapes' : 'steps'}
            </span>
          </div>

          {days.map((d) => {
            const dl = getDayLabel(d, lang);
            const items = stepsByDay.get(d.id) ?? [];
            const isToday = d.id === todayIso;
            return (
              <article
                key={d.id}
                ref={(node) => {
                  overviewDayRefs.current[d.id] = node;
                }}
                id={`overview-day-${d.id}`}
                className="ivy-card overflow-hidden rounded-2xl"
              >
                <button
                  type="button"
                  onClick={() => openDayInDetail(d.id)}
                  className="flex w-full items-center justify-between gap-2 border-b border-[#F2EDE4] bg-[#FAF8F4]/70 px-3.5 py-2.5 text-left transition hover:bg-[#F5F1E8]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8F7038]">
                        {lang === 'fr' ? 'J' : 'D'}
                        {d.dayNumber} · {dl.weekdayShort} {dl.dateShort}
                      </span>
                      {isToday && (
                        <span className="rounded-full bg-[#143B2B] px-2 py-0.5 text-[9.5px] font-medium text-[#FAF8F4]">
                          {lang === 'fr' ? 'Aujourd’hui' : 'Today'}
                        </span>
                      )}
                    </div>
                    {d.title && (
                      <p className="truncate text-[12px] font-light text-[#5F7067]">
                        {d.title}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1 text-[11px] font-light tabular-nums text-[#5F7067]">
                    <span>{items.length}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-[#B39258]" />
                  </div>
                </button>

                {items.length === 0 ? (
                  <p className="px-3.5 py-2.5 text-[12px] font-light italic text-[#5F7067]/80">
                    {t.freeDayTitle}
                  </p>
                ) : (
                  <ul className="divide-y divide-[#F2EDE4]">
                    {items.map((step) => {
                      const isMeal = step.kind === 'repas';
                      const isTransport = step.kind === 'transport';
                      const transportMode: TransportMode = isValidTransportMode(
                        step.transportMode
                      )
                        ? step.transportMode
                        : 'autre';

                      return (
                        <li key={step.id}>
                          <button
                            type="button"
                            onClick={() => openDayInDetail(d.id, step.id)}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left transition hover:bg-[#FAF8F4]"
                          >
                            <span
                              className={`w-11 shrink-0 text-[11.5px] font-medium tabular-nums ${
                                step.done ? 'text-[#A8B1AC]' : 'text-[#8F7038]'
                              }`}
                            >
                              {step.timeStart}
                            </span>

                            <span
                              className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                                step.done
                                  ? 'border-[#E6EAE7] bg-[#F2F4F2]'
                                  : 'border-[#ECE7DE] bg-[#FAF8F4]'
                              }`}
                            >
                              {isMeal ? (
                                <UtensilsCrossed
                                  className={`h-3.5 w-3.5 stroke-[1.6] text-[#B39258] ${
                                    step.done ? 'opacity-50' : ''
                                  }`}
                                />
                              ) : isTransport ? (
                                <TransportModeIcon
                                  mode={transportMode}
                                  className={`h-3.5 w-3.5 stroke-[1.6] text-[#3D594B] ${
                                    step.done ? 'opacity-50' : ''
                                  }`}
                                />
                              ) : (
                                <Ticket
                                  className={`h-3.5 w-3.5 stroke-[1.6] text-[#143B2B] ${
                                    step.done ? 'opacity-50' : ''
                                  }`}
                                />
                              )}
                              {step.done && (
                                <span
                                  aria-label={lang === 'fr' ? 'Terminé' : 'Done'}
                                  className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-[#6E8579] text-[#FAF8F4] ring-[1.5px] ring-white"
                                >
                                  <Check className="h-2 w-2 stroke-[2.8]" />
                                </span>
                              )}
                            </span>

                            <div className="min-w-0 flex-1">
                              <p
                                className={`truncate text-[13px] font-normal leading-snug ${
                                  step.done ? 'text-[#8A9690]' : 'text-[#143B2B]'
                                }`}
                              >
                                {step.title}
                              </p>
                              {((step.location &&
                                step.location.toLowerCase() !==
                                  state.meta.destination.toLowerCase()) ||
                                (step.participants && step.participants.length > 0)) && (
                                <p
                                  className={`truncate text-[11px] font-light ${
                                    step.done ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
                                  }`}
                                >
                                  {[
                                    step.location &&
                                    step.location.toLowerCase() !==
                                      state.meta.destination.toLowerCase()
                                      ? step.location
                                      : null,
                                    step.participants && step.participants.length > 0
                                      ? step.participants.join(', ')
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {step.bookingStatus === 'a_reserver' && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-normal ${
                                    step.done
                                      ? 'bg-[#F2F4F2] text-[#8A9690]'
                                      : 'bg-[#F8F3E9] text-[#83662F]'
                                  }`}
                                >
                                  {getBookingLabel('a_reserver', lang)}
                                </span>
                              )}
                              {step.bookingStatus === 'reserve' && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-normal ${
                                    step.done
                                      ? 'bg-[#F2F4F2] text-[#8A9690]'
                                      : 'bg-[#EEF5F1] text-[#143B2B]'
                                  }`}
                                >
                                  {getBookingLabel('reserve', lang)}
                                </span>
                              )}
                              {typeof step.costGbp === 'number' && step.costGbp > 0 && (
                                <span
                                  className={`text-[11px] font-normal tabular-nums ${
                                    step.done ? 'text-[#A3AEA8]' : 'text-[#5F7067]'
                                  }`}
                                >
                                  {formatCurrencyAmount(
                                    step.costGbp,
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
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <>
          <div className="pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-normal uppercase tracking-[0.16em] text-[#B39258]">
                {t.dayPrefix} {day.dayNumber} · {day.neighborhood}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('carnet')}
                className="inline-flex items-center gap-1 text-[12px] font-normal text-[#5F7067] transition hover:text-[#143B2B]"
              >
                <BookOpen className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
                <span>{t.nav.carnet}</span>
              </button>
            </div>

            <h2 className="font-editorial mt-1.5 text-[30px] font-normal leading-tight text-[#143B2B]">
              {dayLbl.dateLong}
            </h2>
            <p className="mt-1 text-[13.5px] font-light text-[#5F7067]">{day.title}</p>

            {dayWeather && (
              <WeatherStrip weather={dayWeather} lang={lang} surface="white" className="mt-3" />
            )}

            {daySteps.length > 0 && (
              <div className="mt-3.5 flex items-center gap-3">
                <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-[#ECE7DE]">
                  <div
                    className="h-full rounded-full bg-[#143B2B] transition-all duration-300"
                    style={{
                      width: `${Math.round((doneCount / daySteps.length) * 100)}%`,
                    }}
                  />
                </div>
                <span className="text-[11px] font-light tabular-nums text-[#5F7067]">
                  {doneCount}/{daySteps.length}
                </span>
              </div>
            )}
          </div>

          {day.criticalBanner && (
            <div
              id={`critical-banner-${day.id}`}
              role="note"
              className="rounded-2xl border border-[#7C2D36]/20 bg-[#FCF5F5] px-4 py-3.5 text-[#7C2D36]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6]" />
                <div className="space-y-1">
                  <p className="text-[12.5px] font-medium">
                    {day.criticalBanner.title}
                  </p>
                  <p className="text-[12.5px] font-light leading-relaxed text-[#7C2D36]/85">
                    {day.criticalBanner.message}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3.5">
            {daySteps.length === 0 ? (
              <div className="ivy-card rounded-2xl px-5 py-8 text-center">
                <p className="font-editorial text-[22px] font-normal text-[#143B2B]">
                  {t.freeDayTitle}
                </p>
                <p className="mt-1 text-[13px] font-light text-[#5F7067]">
                  {t.freeDayDesc}
                </p>
              </div>
            ) : (
              daySteps.map((step, idx) => (
                <StepCard
                  key={step.id}
                  step={step}
                  index={idx}
                  total={daySteps.length}
                  onToggleDone={() => toggleStepDone(step.id)}
                  onCycleBooking={() => cycleStepBookingStatus(step.id)}
                  onEdit={() => {
                    setEditingStep(step);
                    setModalOpen(true);
                  }}
                  onMoveUp={() => moveStepOrder(step.id, 'up')}
                  onMoveDown={() => moveStepOrder(step.id, 'down')}
                  onMoveToDay={(targetDayId) => moveStepToDay(step.id, targetDayId)}
                />
              ))
            )}
          </div>

          {canEdit && (
            <button
              type="button"
              id="add-step-btn"
              onClick={() => {
                setEditingStep(undefined);
                setModalOpen(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#D8CEBC] bg-white/60 py-3.5 text-[13px] font-normal text-[#143B2B] transition hover:border-[#B39258] hover:bg-white"
            >
              <Plus className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <span>{t.addStep}</span>
            </button>
          )}
        </>
      )}

      {canEdit && modalOpen && (
        <StepModal
          defaultDayId={day.id}
          initialStep={editingStep}
          onClose={() => setModalOpen(false)}
          onSave={(data) => {
            if (editingStep) {
              updateStep(editingStep.id, data);
            } else {
              addStep(data);
            }
          }}
          onDelete={
            editingStep ? () => deleteStep(editingStep.id) : undefined
          }
        />
      )}
    </section>
  );
}
