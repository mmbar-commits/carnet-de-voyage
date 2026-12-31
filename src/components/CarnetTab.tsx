import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  Check,
  Clock,
  ExternalLink,
  Feather,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { JOURNAL_CONTENT } from '../data/journal';
import { getDayLabel, UI_TEXT } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { DayRoute } from '../types/trip';
import { buildDayRouteFromSteps } from '../utils/dayRouteBuilder';
import { getDefaultDayIdForTrip, getTripTimeStatus } from '../utils/tripDay';
import { DayRouteMap } from './DayRouteMap';
import { DaySelector } from './DaySelector';
import { TripRecapModal } from './TripRecapModal';
import { WeatherStrip } from './WeatherBadge';

function buildExternalRouteUrl(route: DayRoute): string {
  const origin = route.stops[0]?.query || 'Mayfair, London, UK';
  const destination =
    route.stops[route.stops.length - 1]?.query || 'Mayfair, London, UK';
  const waypoints = route.stops
    .slice(1, -1)
    .map((s) => s.query)
    .join('|');
  const travelmode = route.mode === 'r' ? 'transit' : 'walking';

  const params = new URLSearchParams({
    api: '1',
    origin,
    destination,
    travelmode,
  });
  if (waypoints) {
    params.set('waypoints', waypoints);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function CarnetTab() {
  const {
    lang,
    days,
    selectedDayId,
    setSelectedDayId,
    state,
    updateMemory,
    generateDayJournal,
    clearDayAiJournal,
    setActiveTab,
    canEdit,
    isArchived,
    weatherByDay,
  } = useTrip();
  const [justSaved, setJustSaved] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [recapOpen, setRecapOpen] = useState(false);

  useEffect(() => {
    const onTabReclick = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab !== 'carnet' || days.length === 0) return;
      const targetDayId = getDefaultDayIdForTrip(days, state.meta.timezone);
      setSelectedDayId(targetDayId);
      document
        .getElementById('app-scroll-container')
        ?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('carnet:tab-reclick', onTabReclick);
    return () => window.removeEventListener('carnet:tab-reclick', onTabReclick);
  }, [days, state.meta.timezone, setSelectedDayId]);

  const t = UI_TEXT[lang];
  const day = days.find((d) => d.id === selectedDayId) ?? days[0];
  const dayLbl = getDayLabel(day, lang);
  const dayWeather = weatherByDay[day.id];
  const aiEntry = state.aiJournals?.[day.id];
  const defaultEntry = state.meta.isLondonDefault
    ? JOURNAL_CONTENT[day.id]
    : undefined;
  const entry = aiEntry ?? defaultEntry;
  const memory = state.memories[day.id];
  const memoryText = memory?.note ?? '';

  const daySteps = useMemo(
    () =>
      state.steps
        .filter((s) => s.dayId === day.id)
        .sort((a, b) => a.order - b.order),
    [state.steps, day.id]
  );

  const hasCoords =
    typeof state.meta.lat === 'number' &&
    Number.isFinite(state.meta.lat) &&
    typeof state.meta.lng === 'number' &&
    Number.isFinite(state.meta.lng);

  const fallbackRoute = useMemo<DayRoute | null>(() => {
    if (!hasCoords) return null;
    return {
      mode: 'w',
      stops: [
        {
          label: state.meta.destination,
          query: state.meta.destination,
          lat: state.meta.lat,
          lng: state.meta.lng,
        },
      ],
    };
  }, [hasCoords, state.meta.destination, state.meta.lat, state.meta.lng]);

  const [localNote, setLocalNote] = useState(memoryText);
  const localNoteRef = useRef(localNote);
  localNoteRef.current = localNote;
  const activeDayIdRef = useRef(day.id);
  const dirtyRef = useRef(false);
  const saveDebounceRef = useRef<number | null>(null);
  const savedBadgeTimerRef = useRef<number | null>(null);

  const triggerSavedBadge = useCallback(() => {
    setJustSaved(true);
    if (savedBadgeTimerRef.current !== null) {
      window.clearTimeout(savedBadgeTimerRef.current);
    }
    savedBadgeTimerRef.current = window.setTimeout(() => {
      setJustSaved(false);
      savedBadgeTimerRef.current = null;
    }, 1600);
  }, []);

  const flushPendingSave = useCallback(() => {
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }
    if (dirtyRef.current && canEdit) {
      dirtyRef.current = false;
      updateMemory(activeDayIdRef.current, localNoteRef.current);
      triggerSavedBadge();
    }
  }, [canEdit, triggerSavedBadge, updateMemory]);

  // Flush previous day's unsaved draft when switching days, then load new day's note
  useEffect(() => {
    if (activeDayIdRef.current !== day.id) {
      flushPendingSave();
      activeDayIdRef.current = day.id;
      setLocalNote(memoryText);
      localNoteRef.current = memoryText;
      dirtyRef.current = false;
    }
  }, [day.id, memoryText, flushPendingSave]);

  // Sync external updates (e.g. realtime from another member) when not actively typing
  useEffect(() => {
    if (!dirtyRef.current && memoryText !== localNoteRef.current) {
      setLocalNote(memoryText);
      localNoteRef.current = memoryText;
    }
  }, [memoryText]);

  // Flush any pending save on unmount
  useEffect(() => {
    return () => {
      if (saveDebounceRef.current !== null) {
        window.clearTimeout(saveDebounceRef.current);
        saveDebounceRef.current = null;
      }
      if (savedBadgeTimerRef.current !== null) {
        window.clearTimeout(savedBadgeTimerRef.current);
        savedBadgeTimerRef.current = null;
      }
      if (dirtyRef.current && canEdit) {
        dirtyRef.current = false;
        updateMemory(activeDayIdRef.current, localNoteRef.current);
      }
    };
  }, [canEdit, updateMemory]);

  const handleNoteChange = (nextVal: string) => {
    if (!canEdit) return;
    setLocalNote(nextVal);
    localNoteRef.current = nextVal;
    dirtyRef.current = true;
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
    }
    const targetDayId = day.id;
    saveDebounceRef.current = window.setTimeout(() => {
      saveDebounceRef.current = null;
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      updateMemory(targetDayId, localNoteRef.current);
      triggerSavedBadge();
    }, 700);
  };

  const appendPrompt = (prompt: string) => {
    if (!canEdit) return;
    const current = localNoteRef.current;
    const prefix = current.trim().length > 0 ? `${current.trimEnd()}\n` : '';
    const nextVal = `${prefix}${prompt}`;
    setLocalNote(nextVal);
    localNoteRef.current = nextVal;
    dirtyRef.current = false;
    if (saveDebounceRef.current !== null) {
      window.clearTimeout(saveDebounceRef.current);
      saveDebounceRef.current = null;
    }
    updateMemory(day.id, nextVal);
    triggerSavedBadge();
  };

  const handleGenerateAi = async () => {
    if (!canEdit || aiBusy) return;
    setAiError(null);
    setAiBusy(true);
    try {
      const res = await generateDayJournal(day.id);
      if (!res.ok) {
        setAiError(res.error || 'Error');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const formattedUpdatedAt = memory?.updatedAt
    ? new Date(memory.updatedAt).toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const formattedAiAt = aiEntry?.generatedAt
    ? new Date(aiEntry.generatedAt).toLocaleTimeString(
        lang === 'fr' ? 'fr-FR' : 'en-GB',
        { hour: '2-digit', minute: '2-digit' }
      )
    : null;

  const [dynamicRoute, setDynamicRoute] = useState<DayRoute | null>(null);
  const [activeMapTrackId, setActiveMapTrackId] = useState<string>('all');

  useEffect(() => {
    setActiveMapTrackId('all');
  }, [day.id]);

  const dayStepsSignature = useMemo(
    () =>
      daySteps
        .map(
          (s) =>
            `${s.id}:${s.title}:${s.location ?? ''}:${s.kind ?? ''}:${s.transportMode ?? ''}:${(s.participants ?? []).join(',')}`
        )
        .join('|'),
    [daySteps]
  );

  useEffect(() => {
    if (daySteps.length === 0) {
      setDynamicRoute(null);
      return;
    }
    const controller = new AbortController();
    void buildDayRouteFromSteps({
      steps: daySteps,
      meta: state.meta,
      lang,
      allTravelers: state.people,
      signal: controller.signal,
    }).then((route) => {
      if (!controller.signal.aborted) {
        setDynamicRoute(route);
      }
    });
    return () => {
      controller.abort();
    };
  }, [day.id, dayStepsSignature, state.meta.destination, state.meta.lat, state.meta.lng, state.people, lang]);

  const activeRoute = dynamicRoute ?? fallbackRoute;
  const hasMultiStopRoute = Boolean(dynamicRoute && dynamicRoute.stops.length > 0);
  const externalMapUrl =
    dynamicRoute && dynamicRoute.stops.length >= 2
      ? buildExternalRouteUrl(dynamicRoute)
      : dynamicRoute && dynamicRoute.stops.length === 1
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            dynamicRoute.stops[0].query
          )}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            state.meta.destination
          )}`;

  const memoryPrompts = state.meta.isLondonDefault
    ? t.journal.prompts
    : t.journal.genericPrompts;

  const ofDaysText =
    lang === 'fr' ? `sur ${days.length}` : `of ${days.length}`;

  const isTripPast =
    getTripTimeStatus(state.meta.startDate, state.meta.endDate, state.meta.timezone) === 'past';

  return (
    <section id="tab-panel-carnet" className="space-y-5">
      <DaySelector />

      {/* Bilan & Souvenir du voyage */}
      <button
        type="button"
        id="carnet-open-recap-btn"
        onClick={() => setRecapOpen(true)}
        className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition active:scale-[0.99] ${
          isTripPast || isArchived
            ? 'border-[#DFD1B5] bg-[#F8F3E9] hover:border-[#B39258]'
            : 'border-[#ECE7DE] bg-white hover:border-[#B39258]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isTripPast || isArchived
                ? 'bg-[#143B2B] text-[#D7BD8A]'
                : 'border border-[#ECE7DE] bg-[#FAF8F4] text-[#B39258]'
            }`}
          >
            <BookOpen className="h-4 w-4 stroke-[1.6]" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-[#143B2B]">
              {lang === 'fr' ? 'Bilan & Souvenir du voyage' : 'Trip Recap & Souvenir'}
            </p>
            <p className="truncate text-[11px] font-light text-[#5F7067]">
              {lang === 'fr'
                ? 'Carte globale, chiffres clés, moments forts IA & PDF'
                : 'Full map, key stats, AI highlights & printable PDF'}
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-[#143B2B] px-2.5 py-1 text-[11px] font-medium text-[#FAF8F4]">
          {lang === 'fr' ? 'Ouvrir' : 'Open'}
        </span>
      </button>

      {/* Editorial Journal Page */}
      <article className="ivy-card rounded-3xl px-5 py-6">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-normal uppercase tracking-[0.18em] text-[#B39258]">
            {t.journal.badge} · {t.dayPrefix} {day.dayNumber} {ofDaysText}
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('planning')}
            className="inline-flex items-center gap-1 text-[12px] font-normal text-[#5F7067] hover:text-[#143B2B]"
          >
            <CalendarDays className="h-3.5 w-3.5 stroke-[1.5] text-[#B39258]" />
            <span>{t.nav.planning}</span>
          </button>
        </div>

        <h2 className="font-editorial mt-2 text-[30px] font-normal leading-tight text-[#143B2B]">
          {dayLbl.dateLong}
        </h2>
        <p className="font-editorial mt-1 text-[19px] font-normal italic text-[#5F7067]">
          {entry ? entry.subtitle : day.title}
        </p>

        {dayWeather && (
          <WeatherStrip weather={dayWeather} lang={lang} surface="ivory" className="mt-3.5" />
        )}

        {/* AI Journal Drafting Bar (Admin & Editor) */}
        {canEdit && (
          <div className="mt-4 space-y-2">
            {aiEntry ? (
              <div
                id="ai-journal-status-bar"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2"
              >
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-normal text-[#83662F]">
                  <Sparkles className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                  <span>
                    {t.journal.aiDraftedAt}
                    {formattedAiAt ? ` · ${formattedAiAt}` : ''}
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    id="ai-journal-generate-btn"
                    disabled={aiBusy || daySteps.length === 0}
                    onClick={() => void handleGenerateAi()}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#ECE7DE] bg-white px-2.5 py-1 text-[11.5px] font-normal text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 stroke-[1.6] text-[#B39258] ${
                        aiBusy ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{aiBusy ? t.journal.aiDrafting : t.journal.aiRegenerateBtn}</span>
                  </button>
                  <button
                    type="button"
                    id="ai-journal-clear-btn"
                    disabled={aiBusy}
                    onClick={() => {
                      setAiError(null);
                      clearDayAiJournal(day.id);
                    }}
                    aria-label={t.journal.aiClearBtn}
                    title={t.journal.aiClearBtn}
                    className="flex h-7 w-7 items-center justify-center rounded-xl border border-[#ECE7DE] bg-white text-[#5F7067] transition hover:border-[#7C2D36]/40 hover:text-[#7C2D36] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <button
                  type="button"
                  id="ai-journal-generate-btn"
                  disabled={aiBusy || daySteps.length === 0}
                  onClick={() => void handleGenerateAi()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DFD3BC] bg-[#FAF8F4] px-4 py-2.5 text-[12.5px] font-normal text-[#143B2B] transition hover:border-[#B39258] hover:bg-[#F8F3E9] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {aiBusy ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin stroke-[1.7] text-[#B39258]" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                  )}
                  <span>{aiBusy ? t.journal.aiDrafting : t.journal.aiDraftBtn}</span>
                </button>
                {daySteps.length === 0 && (
                  <p className="text-center text-[11px] font-light text-[#5F7067]">
                    {t.journal.aiNeedSteps}
                  </p>
                )}
              </div>
            )}

            {aiError && (
              <p
                id="ai-journal-error"
                className="rounded-xl bg-[#FCF5F5] px-3 py-2 text-[11.5px] font-light leading-relaxed text-[#7C2D36]"
              >
                {aiError}
              </p>
            )}
          </div>
        )}

        {entry ? (
          <>
            {entry.marginQuote && (
              <p className="font-margin mt-4 border-l border-[#B39258] pl-3.5 text-[22px] font-normal leading-snug text-[#8F7038]">
                « {entry.marginQuote} »
              </p>
            )}

            {day.criticalBanner && (
              <div className="mt-5 flex items-start gap-2 rounded-2xl bg-[#FCF5F5] px-3.5 py-3 text-[12.5px] font-light leading-relaxed text-[#7C2D36]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.5]" />
                <p>
                  <span className="font-medium">{day.criticalBanner.title} — </span>
                  {day.criticalBanner.message}
                </p>
              </div>
            )}

            <div className="mt-6 space-y-6 divide-y divide-[#F1ECE2]">
              <div className="pt-0">
                <h3 className="font-editorial text-[21px] font-medium text-[#143B2B]">
                  {t.journal.morning}
                </h3>
                <p className="font-hand mt-2.5 text-[13.5px] font-light leading-[2.05] text-[#143B2B]/90">
                  {entry.morning}
                </p>
              </div>

              <div className="pt-5">
                <h3 className="font-editorial text-[21px] font-medium text-[#143B2B]">
                  {t.journal.lunch}
                </h3>
                <p className="mt-0.5 text-[11.5px] font-normal tracking-wide text-[#8F7038]">
                  {entry.lunchTitle}
                </p>
                <p className="font-hand mt-2.5 text-[13.5px] font-light leading-[2.05] text-[#143B2B]/90">
                  {entry.lunch}
                </p>
              </div>

              <div className="pt-5">
                <h3 className="font-editorial text-[21px] font-medium text-[#143B2B]">
                  {t.journal.afternoon}
                </h3>
                <p className="font-hand mt-2.5 text-[13.5px] font-light leading-[2.05] text-[#143B2B]/90">
                  {entry.afternoon}
                </p>
              </div>

              {entry.logisticsNote && (
                <div className="pt-5">
                  <h3 className="font-editorial text-[20px] font-medium text-[#143B2B]">
                    {t.journal.logistics}
                  </h3>
                  <p className="mt-2 text-[13px] font-light leading-[1.7] text-[#5F7067]">
                    {entry.logisticsNote}
                  </p>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="mt-5 border-t border-[#F1ECE2] pt-4">
            <h3 className="font-editorial text-[20px] font-medium text-[#143B2B]">
              {t.journal.plannedStepsTitle}
            </h3>
            {daySteps.length === 0 ? (
              <p className="mt-2 text-[13px] font-light leading-relaxed text-[#5F7067]">
                {t.journal.noPlannedSteps}
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {daySteps.map((step) => (
                  <li
                    key={step.id}
                    className="flex items-start gap-2.5 rounded-2xl border border-[#F1ECE2] bg-[#FAF8F4]/70 px-3.5 py-2.5"
                  >
                    <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11.5px] font-normal tabular-nums text-[#8F7038]">
                      <Clock className="h-3 w-3 stroke-[1.5]" />
                      {step.timeStart}
                    </span>
                    <div className="min-w-0">
                      <p className="font-editorial text-[18px] font-medium leading-snug text-[#143B2B]">
                        {step.title}
                      </p>
                      {step.location && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11.5px] font-light text-[#5F7067]">
                          <MapPin className="h-3 w-3 shrink-0 stroke-[1.5] text-[#B39258]" />
                          <span className="truncate">{step.location}</span>
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </article>

      {/* Editable Memories Notebook (read-only for viewers) */}
      {(canEdit || memoryText.trim().length > 0) && (
        <div className="ivy-card rounded-3xl px-5 py-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Feather className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
              <h3 className="font-editorial text-[22px] font-medium text-[#143B2B]">
                {t.journal.memories}
              </h3>
            </div>
            {canEdit && (
              <span
                id="carnet-save-status"
                className="inline-flex items-center gap-1 text-[11px] font-light text-[#5F7067]"
              >
                {justSaved ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#143B2B]" />
                    <span className="text-[#143B2B]">{t.journal.saved}</span>
                  </>
                ) : formattedUpdatedAt ? (
                  <span>{formattedUpdatedAt}</span>
                ) : (
                  <span>{t.journal.auto}</span>
                )}
              </span>
            )}
          </div>

          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {memoryPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => appendPrompt(prompt)}
                  className="rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-light text-[#143B2B] transition hover:border-[#B39258]"
                >
                  + {prompt.split(':')[0]}
                </button>
              ))}
            </div>
          )}

          <label className="sr-only" htmlFor="carnet-memory-textarea">
            {t.journal.memories}
          </label>
          <textarea
            id="carnet-memory-textarea"
            rows={9}
            readOnly={!canEdit}
            value={localNote}
            onChange={(e) => handleNoteChange(e.target.value)}
            onBlur={flushPendingSave}
            placeholder={canEdit ? t.journal.placeholder : ''}
            className="notebook-paper font-hand mt-3 w-full resize-none rounded-2xl border border-[#ECE7DE] px-4 py-2 text-[15px] font-light text-[#143B2B] placeholder:text-[#5F7067]/45 focus:border-[#143B2B] focus:outline-none"
          />
        </div>
      )}

      {/* Custom Ivy Collection Styled Map */}
      {activeRoute && (
        <div
          id={`journal-map-card-${day.id}`}
          className="ivy-card overflow-hidden rounded-3xl"
        >
          <div className="px-5 pt-4 pb-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <MapIcon className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
                  <h3 className="font-editorial text-[22px] font-medium text-[#143B2B]">
                    {hasMultiStopRoute ? t.journal.routeTitle : t.journal.destinationMapTitle}
                  </h3>
                </div>
                <p className="mt-0.5 text-[11px] font-light text-[#5F7067]">
                  {hasMultiStopRoute && activeRoute
                    ? activeRoute.mode === 'w'
                      ? t.journal.walkHint
                      : t.journal.transitHint
                    : `${state.meta.destination} · ${t.journal.destinationMapHint}`}
                </p>
              </div>

              <a
                id={`journal-maps-open-${day.id}`}
                href={externalMapUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-normal text-[#143B2B] transition hover:border-[#B39258]"
              >
                <span>{t.openMaps}</span>
                <ExternalLink className="h-3 w-3 stroke-[1.5] text-[#B39258]" />
              </a>
            </div>

            {activeRoute.tracks && activeRoute.tracks.length >= 2 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveMapTrackId('all')}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    activeMapTrackId === 'all'
                      ? 'bg-[#143B2B] text-[#FAF8F4]'
                      : 'border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:border-[#B39258]'
                  }`}
                >
                  {lang === 'fr'
                    ? `Tous (${activeRoute.tracks.length} parcours)`
                    : `All (${activeRoute.tracks.length} routes)`}
                </button>
                {activeRoute.tracks.map((track) => {
                  const isActive = activeMapTrackId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() =>
                        setActiveMapTrackId(isActive ? 'all' : track.id)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                        isActive
                          ? 'text-white shadow-xs'
                          : 'border border-[#ECE7DE] bg-white text-[#143B2B] hover:border-[#B39258]'
                      }`}
                      style={
                        isActive ? { backgroundColor: track.color } : undefined
                      }
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: isActive ? '#FAF8F4' : track.color,
                        }}
                      />
                      <span>{track.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {hasMultiStopRoute && activeRoute && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11.5px] font-light text-[#5F7067]">
                {activeRoute.stops
                  .filter(
                    (stop) =>
                      activeMapTrackId === 'all' ||
                      !stop.trackId ||
                      stop.trackId === activeMapTrackId
                  )
                  .map((stop, idx, visibleStops) => (
                    <span
                      key={`${stop.label}-${stop.pinLabel ?? idx}`}
                      className="inline-flex items-center gap-1"
                    >
                      <span
                        className="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-medium text-[#FAF8F4] ring-1 ring-[#B39258]"
                        style={{
                          backgroundColor: stop.trackColor || '#143B2B',
                        }}
                      >
                        {stop.pinLabel || idx + 1}
                      </span>
                      <span className="text-[#143B2B]">{stop.label}</span>
                      {idx < visibleStops.length - 1 && (
                        <span className="text-[#C8BCA6]">→</span>
                      )}
                    </span>
                  ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#ECE7DE]">
            <DayRouteMap
              dayId={day.id}
              route={activeRoute}
              activeTrackId={activeMapTrackId}
            />
          </div>
        </div>
      )}

      <TripRecapModal open={recapOpen} onClose={() => setRecapOpen(false)} />
    </section>
  );
}
