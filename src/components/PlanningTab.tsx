import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Droplet,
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
  getPersonInitials,
  getSubgroupColor,
  groupDayStepsForTimeline,
} from '../utils/parallelSteps';
import {
  getDefaultDayIdForTrip,
  getTodayIsoInTimezone,
} from '../utils/tripDay';
import { DaySelector } from './DaySelector';
import { StepDetailModal } from './StepDetailModal';
import { StepModal } from './StepModal';
import { TransportModeIcon } from './TransportModeIcon';
import { WeatherIcon } from './WeatherBadge';

export function PlanningTab() {
  const {
    lang,
    state,
    days,
    selectedDayId,
    setSelectedDayId,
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
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultDayId, setModalDefaultDayId] = useState<string>(
    () => selectedDayId || days[0]?.id || ''
  );
  const [editingStep, setEditingStep] = useState<TripStep | undefined>(undefined);

  const overviewDayRefs = useRef<Record<string, HTMLElement | null>>({});
  const programmaticScrollUntilRef = useRef<number>(0);

  const t = UI_TEXT[lang];
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const todayIso = useMemo(
    () => getTodayIsoInTimezone(state.meta.timezone),
    [state.meta.timezone]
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

  const activeDetailStep = useMemo(
    () =>
      selectedStepId
        ? state.steps.find((s) => s.id === selectedStepId) ?? null
        : null,
    [selectedStepId, state.steps]
  );

  const activeDetailSiblings = useMemo(
    () =>
      activeDetailStep ? stepsByDay.get(activeDetailStep.dayId) ?? [] : [],
    [activeDetailStep, stepsByDay]
  );

  const activeDetailIndex = useMemo(
    () =>
      activeDetailStep
        ? activeDetailSiblings.findIndex((s) => s.id === activeDetailStep.id)
        : -1,
    [activeDetailStep, activeDetailSiblings]
  );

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

  useEffect(() => {
    if (days.length === 0) return;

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

    const initialTargetDayId =
      selectedDayId && days.some((d) => d.id === selectedDayId)
        ? selectedDayId
        : days.some((d) => d.id === todayIso)
          ? todayIso
          : null;

    if (initialTargetDayId && initialTargetDayId !== days[0].id) {
      setOverviewActiveDayId(initialTargetDayId);
      programmaticScrollUntilRef.current = Date.now() + 250;
      initialScrollRafId = window.requestAnimationFrame(() => {
        scrollToOverviewDay(initialTargetDayId, 'auto');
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
  }, [days, todayIso, scrollToOverviewDay]);

  // Second tap on active Planning tab jumps smoothly back to today's date
  useEffect(() => {
    const onTabReclick = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab !== 'planning' || days.length === 0) return;
      setSelectedStepId(null);
      const targetDayId = getDefaultDayIdForTrip(days, state.meta.timezone);
      scrollToOverviewDay(targetDayId, 'smooth');
    };
    window.addEventListener('carnet:tab-reclick', onTabReclick);
    return () => window.removeEventListener('carnet:tab-reclick', onTabReclick);
  }, [days, state.meta.timezone, scrollToOverviewDay]);

  const openAddStepForDay = (dayId: string) => {
    setEditingStep(undefined);
    setModalDefaultDayId(dayId);
    setModalOpen(true);
  };

  return (
    <section id="tab-panel-planning" className="space-y-4">
      <DaySelector
        activeDayId={overviewActiveDayId}
        onSelectDay={scrollToOverviewDay}
      />

      <div id="planning-full-overview" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div>
            <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
              {lang === 'fr' ? 'Planning' : 'Itinerary'}
            </h2>
            <p className="text-[11.5px] font-light text-[#5F7067]">
              {days.length} {lang === 'fr' ? 'jours' : 'days'} · {state.steps.length}{' '}
              {lang === 'fr' ? 'étapes' : 'steps'}
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              id="add-step-btn"
              onClick={() =>
                openAddStepForDay(overviewActiveDayId || selectedDayId || days[0]?.id || '')
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[#143B2B] px-3.5 py-2 text-[12px] font-medium text-[#FAF8F4] shadow-sm transition hover:bg-[#1E543E]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2] text-[#D7BD8A]" />
              <span>{lang === 'fr' ? 'Étape' : 'Step'}</span>
            </button>
          )}
        </div>

        {days.map((d) => {
          const dl = getDayLabel(d, lang);
          const items = stepsByDay.get(d.id) ?? [];
          const isToday = d.id === todayIso;
          const dayWeather = weatherByDay[d.id];
          const precipText = dayWeather
            ? dayWeather.isObserved && typeof dayWeather.precipMm === 'number'
              ? `${dayWeather.precipMm.toLocaleString(locale, {
                  maximumFractionDigits: 1,
                })} mm`
              : dayWeather.rainPct > 0
                ? `${dayWeather.rainPct}%`
                : null
            : null;

          return (
            <article
              key={d.id}
              ref={(node) => {
                overviewDayRefs.current[d.id] = node;
              }}
              id={`overview-day-${d.id}`}
              className="ivy-card overflow-hidden rounded-2xl"
            >
              {/* Day header */}
              <div className="border-b border-[#F2EDE4] bg-[#FAF8F4]/75 px-3.5 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8F7038]">
                        {lang === 'fr' ? 'J' : 'D'}
                        {d.dayNumber} · {dl.weekdayShort} {dl.dateShort}
                      </span>
                      {isToday && (
                        <span className="rounded-full bg-[#143B2B] px-2 py-0.5 text-[9.5px] font-medium text-[#FAF8F4]">
                          {lang === 'fr' ? 'Aujourd’hui' : 'Today'}
                        </span>
                      )}
                      {dayWeather && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-light tabular-nums text-[#5F7067]">
                          <span className="text-[#D4CBB8]" aria-hidden="true">
                            ·
                          </span>
                          <WeatherIcon
                            kind={dayWeather.kind}
                            className="h-3 w-3 shrink-0 stroke-[1.6] text-[#B39258]"
                          />
                          <span>
                            {dayWeather.minC}°/{dayWeather.maxC}°
                          </span>
                          {precipText && (
                            <span className="inline-flex items-center gap-0.5 text-[#7A8880]">
                              <Droplet className="h-2.5 w-2.5 stroke-[1.6] text-[#B39258]/80" />
                              {precipText}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    {d.title && (
                      <p className="mt-0.5 truncate text-[12px] font-light text-[#5F7067]">
                        {d.title}
                      </p>
                    )}
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      id={`add-step-day-${d.id}`}
                      onClick={() => openAddStepForDay(d.id)}
                      aria-label={`${t.addStep} — ${dl.dateShort}`}
                      title={t.addStep}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#143B2B] transition hover:border-[#143B2B]"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[1.8] text-[#143B2B]" />
                    </button>
                  )}
                </div>
              </div>

              {/* Critical day alert banner (e.g. Christmas, Boxing Day) */}
              {d.criticalBanner && (
                <div
                  id={`critical-banner-${d.id}`}
                  role="note"
                  className="border-b border-[#7C2D36]/15 bg-[#FCF5F5] px-3.5 py-2.5 text-[#7C2D36]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 stroke-[1.6]" />
                    <p className="text-[11.5px] font-light leading-relaxed">
                      <span className="font-medium">{d.criticalBanner.title} — </span>
                      {d.criticalBanner.message}
                    </p>
                  </div>
                </div>
              )}

              {/* Steps list */}
              {items.length === 0 ? (
                <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                  <p className="text-[12px] font-light italic text-[#5F7067]/80">
                    {t.freeDayTitle}
                  </p>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openAddStepForDay(d.id)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-normal text-[#8F7038] hover:text-[#143B2B]"
                    >
                      <Plus className="h-3 w-3 stroke-[1.8]" />
                      <span>{t.addStep}</span>
                    </button>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-[#F2EDE4]">
                  {groupDayStepsForTimeline(items, state.people).map((block, blockIdx) => {
                    if (block.kind === 'parallel') {
                      return (
                        <li
                          key={`parallel-${d.id}-${blockIdx}`}
                          className="bg-[#FAF8F4]/60 px-3 py-2.5"
                        >
                          <div className="mb-2 flex items-center gap-2 px-0.5">
                            <span className="h-px flex-1 bg-[#E5DEC9]" />
                            <span className="rounded-full border border-[#E5DEC9] bg-[#F8F3E9] px-2.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.12em] text-[#8F7038]">
                              {lang === 'fr'
                                ? `En parallèle · ${block.groups.length} groupes`
                                : `In parallel · ${block.groups.length} groups`}
                            </span>
                            <span className="h-px flex-1 bg-[#E5DEC9]" />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            {block.groups.map((grp) => {
                              const theme = getSubgroupColor(grp.colorIndex);
                              return (
                                <div
                                  key={grp.key}
                                  className="flex min-w-0 flex-col gap-1.5"
                                >
                                  {grp.steps.map((step, sIdx) => {
                                    const isMeal = step.kind === 'repas';
                                    const isTransport = step.kind === 'transport';
                                    const transportMode: TransportMode = isValidTransportMode(
                                      step.transportMode
                                    )
                                      ? step.transportMode
                                      : 'autre';
                                    const showLoc =
                                      step.location &&
                                      step.location.toLowerCase() !==
                                        state.meta.destination.toLowerCase();

                                    return (
                                      <button
                                        key={step.id}
                                        type="button"
                                        id={`overview-step-${step.id}`}
                                        onClick={() => setSelectedStepId(step.id)}
                                        className={`flex flex-1 flex-col justify-between rounded-xl border border-[#ECE7DE] border-l-[3px] ${theme.borderClass} bg-white p-2.5 text-left shadow-[0_1px_4px_rgba(20,59,43,0.03)] transition hover:border-[#B39258]/70 active:scale-[0.99]`}
                                      >
                                        <div>
                                          {sIdx === 0 && (
                                            <div className="mb-1.5 flex items-center gap-1">
                                              <div className="flex shrink-0 items-center -space-x-1">
                                                {grp.participants.slice(0, 3).map((person) => (
                                                  <span
                                                    key={person}
                                                    className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${theme.badgeBgClass} text-[8.5px] font-medium text-[#FAF8F4] ring-1 ring-white`}
                                                  >
                                                    {getPersonInitials(person, state.people)}
                                                  </span>
                                                ))}
                                              </div>
                                              <span
                                                className={`truncate text-[10px] font-medium ${theme.badgeTextClass}`}
                                              >
                                                {grp.label}
                                              </span>
                                            </div>
                                          )}

                                          <div className="flex items-center justify-between gap-1">
                                            <span
                                              className={`text-[10.5px] font-medium tabular-nums ${
                                                step.done ? 'text-[#A8B1AC]' : 'text-[#8F7038]'
                                              }`}
                                            >
                                              {step.timeStart}
                                              {step.timeEnd ? `–${step.timeEnd}` : ''}
                                            </span>
                                            <span
                                              className={`relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                                step.done
                                                  ? 'border-[#E6EAE7] bg-[#F2F4F2]'
                                                  : 'border-[#ECE7DE] bg-[#FAF8F4]'
                                              }`}
                                            >
                                              {isMeal ? (
                                                <UtensilsCrossed
                                                  className={`h-2.5 w-2.5 stroke-[1.7] text-[#B39258] ${
                                                    step.done ? 'opacity-50' : ''
                                                  }`}
                                                />
                                              ) : isTransport ? (
                                                <TransportModeIcon
                                                  mode={transportMode}
                                                  className={`h-2.5 w-2.5 stroke-[1.7] text-[#3D594B] ${
                                                    step.done ? 'opacity-50' : ''
                                                  }`}
                                                />
                                              ) : (
                                                <Ticket
                                                  className={`h-2.5 w-2.5 stroke-[1.7] text-[#143B2B] ${
                                                    step.done ? 'opacity-50' : ''
                                                  }`}
                                                />
                                              )}
                                              {step.done && (
                                                <span
                                                  aria-label={lang === 'fr' ? 'Terminé' : 'Done'}
                                                  className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[#6E8579] text-[#FAF8F4] ring-1 ring-white"
                                                >
                                                  <Check className="h-1.5 w-1.5 stroke-[3]" />
                                                </span>
                                              )}
                                            </span>
                                          </div>

                                          <p
                                            className={`mt-1 line-clamp-2 text-[12px] font-medium leading-snug ${
                                              step.done ? 'text-[#8A9690]' : 'text-[#143B2B]'
                                            }`}
                                          >
                                            {step.title}
                                          </p>
                                        </div>

                                        {(showLoc ||
                                          step.bookingStatus === 'a_reserver' ||
                                          step.bookingStatus === 'reserve' ||
                                          (typeof step.costGbp === 'number' &&
                                            step.costGbp > 0)) && (
                                          <div className="mt-1.5 flex items-center justify-between gap-1">
                                            {showLoc ? (
                                              <span
                                                className={`truncate text-[10px] font-light ${
                                                  step.done
                                                    ? 'text-[#A3AEA8]'
                                                    : 'text-[#5F7067]'
                                                }`}
                                              >
                                                {step.location}
                                              </span>
                                            ) : (
                                              <span />
                                            )}
                                            {typeof step.costGbp === 'number' &&
                                            step.costGbp > 0 ? (
                                              <span
                                                className={`shrink-0 text-[10px] font-normal tabular-nums ${
                                                  step.done
                                                    ? 'text-[#A3AEA8]'
                                                    : 'text-[#5F7067]'
                                                }`}
                                              >
                                                {formatCurrencyAmount(
                                                  step.costGbp,
                                                  state.currencies.tripCurrency,
                                                  locale
                                                )}
                                              </span>
                                            ) : step.bookingStatus === 'reserve' ? (
                                              <span className="shrink-0 rounded-full bg-[#EEF5F1] px-1.5 py-0.5 text-[9px] text-[#143B2B]">
                                                {getBookingLabel('reserve', lang)}
                                              </span>
                                            ) : step.bookingStatus === 'a_reserver' ? (
                                              <span className="shrink-0 rounded-full bg-[#F8F3E9] px-1.5 py-0.5 text-[9px] text-[#83662F]">
                                                {getBookingLabel('a_reserver', lang)}
                                              </span>
                                            ) : null}
                                          </div>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        </li>
                      );
                    }

                    const step = block.step;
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
                          id={`overview-step-${step.id}`}
                          onClick={() => setSelectedStepId(step.id)}
                          className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[#FAF8F4] active:bg-[#F5F1E8]"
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

      {/* Individual Step Detail Popup */}
      {activeDetailStep && !modalOpen && (
        <StepDetailModal
          step={activeDetailStep}
          index={activeDetailIndex}
          total={activeDetailSiblings.length}
          onClose={() => setSelectedStepId(null)}
          onToggleDone={() => toggleStepDone(activeDetailStep.id)}
          onCycleBooking={() => cycleStepBookingStatus(activeDetailStep.id)}
          onEdit={() => {
            setEditingStep(activeDetailStep);
            setModalDefaultDayId(activeDetailStep.dayId);
            setModalOpen(true);
          }}
          onMoveUp={() => moveStepOrder(activeDetailStep.id, 'up')}
          onMoveDown={() => moveStepOrder(activeDetailStep.id, 'down')}
          onMoveToDay={(targetDayId) => {
            moveStepToDay(activeDetailStep.id, targetDayId);
            scrollToOverviewDay(targetDayId, 'smooth');
          }}
        />
      )}

      {/* Create / Edit Step Modal */}
      {canEdit && modalOpen && (
        <StepModal
          defaultDayId={modalDefaultDayId || selectedDayId || days[0]?.id || ''}
          initialStep={editingStep}
          onClose={() => {
            setModalOpen(false);
            setEditingStep(undefined);
          }}
          onSave={(data) => {
            if (editingStep) {
              updateStep(editingStep.id, data);
            } else {
              addStep(data);
            }
          }}
          onDelete={
            editingStep
              ? () => {
                  const delId = editingStep.id;
                  deleteStep(delId);
                  if (selectedStepId === delId) {
                    setSelectedStepId(null);
                  }
                }
              : undefined
          }
        />
      )}
    </section>
  );
}
