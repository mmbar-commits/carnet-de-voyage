import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, MapPin, Trash2, X } from 'lucide-react';
import { formatCurrencyAmount } from '../data/currencies';
import {
  getRecentTransportModes,
  getTransportModeLabel,
  isValidTransportMode,
  matchTransportModeLabel,
  recordRecentTransportMode,
  TRANSPORT_MODES,
} from '../data/transports';
import {
  getBookingLabel,
  getDayLabel,
  UI_TEXT,
} from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type {
  BookingStatus,
  StepKind,
  TransportMode,
  TripStep,
} from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import { getIndividualTravelers } from '../utils/expensePeople';
import {
  fetchGlobalPlaceSearchSettings,
  getCachedPlaceSearchProvider,
  searchPlaces,
  type PlaceSearchProvider,
  type PlaceSuggestion,
} from '../utils/placeSearch';
import { TimePickerField } from './TimePickerField';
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

function getCurrentFloored5MinTime(timezone?: string): string {
  const now = new Date();
  let hours = now.getHours();
  let minutes = now.getMinutes();

  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(now);
      const hVal = Number(parts.find((p) => p.type === 'hour')?.value);
      const mVal = Number(parts.find((p) => p.type === 'minute')?.value);
      if (Number.isFinite(hVal) && Number.isFinite(mVal)) {
        hours = hVal % 24;
        minutes = mVal;
      }
    } catch {
      // Fallback to device local time
    }
  }

  const flooredMinutes = Math.floor(minutes / 5) * 5;
  return `${String(hours).padStart(2, '0')}h${String(flooredMinutes).padStart(2, '0')}`;
}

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
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';

  const [dayId, setDayId] = useState(initialStep?.dayId ?? defaultDayId);
  const [kind, setKind] = useState<StepKind>(initialStep?.kind ?? 'activite');
  const [transportMode, setTransportMode] = useState<TransportMode>(
    isValidTransportMode(initialStep?.transportMode)
      ? initialStep.transportMode
      : 'avion'
  );
  const [timeStart, setTimeStart] = useState(
    () => initialStep?.timeStart ?? getCurrentFloored5MinTime(state.meta.timezone)
  );
  const [timeEnd, setTimeEnd] = useState(initialStep?.timeEnd ?? '');
  const [title, setTitle] = useState(initialStep?.title ?? '');
  const [location, setLocation] = useState(initialStep?.location ?? '');
  const [transport, setTransport] = useState(initialStep?.transport ?? '');
  const [recentModes, setRecentModes] = useState<TransportMode[]>(() =>
    getRecentTransportModes()
  );
  const matchedAccessMode = useMemo(
    () => matchTransportModeLabel(transport),
    [transport]
  );
  const [customAccessOpen, setCustomAccessOpen] = useState<boolean>(() => {
    const raw = (initialStep?.transport ?? '').trim();
    return Boolean(raw && !matchTransportModeLabel(raw));
  });
  const [description, setDescription] = useState(initialStep?.description ?? '');
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>(
    initialStep?.bookingStatus ?? 'entree_libre'
  );
  const [allParticipants, setAllParticipants] = useState<boolean>(
    () => !(initialStep?.participants && initialStep.participants.length > 0)
  );
  const [participants, setParticipants] = useState<string[]>(() =>
    initialStep?.participants ? [...initialStep.participants] : []
  );

  // Place autocomplete on the Location field (global provider: OpenStreetMap or Google Places)
  const [locationSuggestOpen, setLocationSuggestOpen] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState<PlaceSuggestion[]>([]);
  const [suggestSource, setSuggestSource] = useState<PlaceSearchProvider>(() =>
    getCachedPlaceSearchProvider()
  );
  const [suggestLoading, setSuggestLoading] = useState(false);
  const suppressQueryRef = useRef<string | null>(null);
  const formBodyRef = useRef<HTMLDivElement | null>(null);
  const locationFieldRef = useRef<HTMLDivElement | null>(null);

  const scrollLocationFieldToTop = useCallback(() => {
    const container = formBodyRef.current;
    const field = locationFieldRef.current;
    if (!container || !field) return;
    const containerRect = container.getBoundingClientRect();
    const fieldRect = field.getBoundingClientRect();
    const delta = fieldRect.top - containerRect.top - 10;
    container.scrollTo({
      top: Math.max(0, container.scrollTop + delta),
      behavior: 'smooth',
    });
  }, []);

  useEffect(() => {
    if (!locationSuggestOpen || placeSuggestions.length === 0) return;
    const timer = window.setTimeout(() => {
      scrollLocationFieldToTop();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [locationSuggestOpen, placeSuggestions.length, scrollLocationFieldToTop]);

  // Refresh global provider setting when modal opens
  useEffect(() => {
    let active = true;
    void fetchGlobalPlaceSearchSettings().then((res) => {
      if (active) setSuggestSource(res.provider);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const trimmed = location.trim();
    if (
      !locationSuggestOpen ||
      trimmed.length < 3 ||
      suppressQueryRef.current === trimmed
    ) {
      setPlaceSuggestions([]);
      setSuggestLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSuggestLoading(true);
      const { provider } = await fetchGlobalPlaceSearchSettings();
      const res = await searchPlaces({
        query: trimmed,
        lat: state.meta.lat,
        lng: state.meta.lng,
        destination: state.meta.destination,
        lang,
        provider,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setPlaceSuggestions(res.results);
        setSuggestSource(res.usedSource);
        setSuggestLoading(false);
      }
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    locationSuggestOpen,
    location,
    state.meta.lat,
    state.meta.lng,
    state.meta.destination,
    lang,
  ]);

  const handleSelectPlace = (place: PlaceSuggestion) => {
    const formattedLoc =
      place.subtitle &&
      !place.subtitle.toLowerCase().includes(place.name.toLowerCase())
        ? `${place.name}, ${place.subtitle}`
        : place.subtitle || place.name;

    suppressQueryRef.current = formattedLoc;
    setLocation(formattedLoc);
    if (!title.trim()) {
      setTitle(place.name);
    }
    setPlaceSuggestions([]);
    setLocationSuggestOpen(false);
  };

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

  const isTransport = kind === 'transport';

  const handleKindChange = (nextKind: StepKind) => {
    setKind(nextKind);
    if (nextKind === 'transport' && !isValidTransportMode(transportMode)) {
      setTransportMode('avion');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const defaultDesc = isTransport
      ? tm.defaultTransportDescription
      : tm.defaultDescription;

    if (isTransport) {
      recordRecentTransportMode(transportMode);
    } else if (matchedAccessMode) {
      recordRecentTransportMode(matchedAccessMode);
    } else if (customAccessOpen && transport.trim()) {
      recordRecentTransportMode('autre');
    }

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
      bookingStatus,
      done: initialStep?.done ?? false,
      costGbp: initialStep?.costGbp,
      expenses: initialStep?.expenses,
      costNote: initialStep?.costNote,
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
          <div
            ref={formBodyRef}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4 text-[13px]"
          >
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
              <TimePickerField
                id="step-time-start"
                value={timeStart}
                onChange={setTimeStart}
                placeholder="10h00"
                label={tm.start}
                separator="h"
                minuteStep={5}
                lang={lang}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {tm.end}
              </label>
              <TimePickerField
                id="step-time-end"
                value={timeEnd}
                onChange={setTimeEnd}
                placeholder="12h00"
                label={tm.end}
                separator="h"
                minuteStep={5}
                referenceStartTime={timeStart}
                allowClear
                lang={lang}
              />
            </div>
          </div>

          <div className="relative">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {tm.titleLabel}
              </label>
            </div>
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
            <div ref={locationFieldRef} className="relative">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                  {isTransport ? tm.transportLocationLabel : tm.locationLabel}
                </label>
                {locationSuggestOpen && suggestLoading && (
                  <Loader2 className="h-3 w-3 animate-spin text-[#B39258]" />
                )}
              </div>
              <input
                id="step-location-input"
                type="text"
                autoComplete="off"
                value={location}
                onFocus={() => {
                  setLocationSuggestOpen(true);
                  window.setTimeout(scrollLocationFieldToTop, 140);
                  window.setTimeout(scrollLocationFieldToTop, 360);
                }}
                onBlur={() => {
                  window.setTimeout(() => {
                    setLocationSuggestOpen(false);
                  }, 150);
                }}
                onChange={(e) => {
                  suppressQueryRef.current = null;
                  setLocation(e.target.value);
                  setLocationSuggestOpen(true);
                }}
                placeholder={
                  isTransport
                    ? tm.transportLocationPlaceholder
                    : state.meta.destination
                }
                className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
              />
              {locationSuggestOpen && placeSuggestions.length > 0 && (
                <div className="mt-1.5 overflow-hidden rounded-xl border border-[#DFD8C9] bg-white shadow-md">
                  <ul className="max-h-44 divide-y divide-[#F2EDE4] overflow-y-auto overscroll-contain">
                    {placeSuggestions.map((place) => (
                      <li key={place.id}>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleSelectPlace(place)}
                          className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition hover:bg-[#FAF8F4]"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B39258]" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[12.5px] font-medium text-[#143B2B]">
                                {place.name}
                              </span>
                              {place.categoryLabel && (
                                <span className="shrink-0 rounded-full bg-[#F4F0E8] px-1.5 py-0.5 text-[9.5px] font-light text-[#5F7067]">
                                  {place.categoryLabel}
                                </span>
                              )}
                            </div>
                            {place.subtitle && (
                              <p className="truncate text-[11px] font-light text-[#5F7067]">
                                {place.subtitle}
                              </p>
                            )}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="border-t border-[#F2EDE4] bg-[#FAF8F4] px-3 py-1 text-right text-[9.5px] font-light text-[#8A9690]">
                    {suggestSource === 'google'
                      ? 'Google Maps (Places)'
                      : 'OpenStreetMap'}
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]">
                {isTransport ? tm.transportDetailsLabel : tm.accessLabel}
              </label>
              {isTransport ? (
                <input
                  id="step-transport-input"
                  type="text"
                  value={transport}
                  onChange={(e) => setTransport(e.target.value)}
                  placeholder={tm.transportDetailsPlaceholder}
                  className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                />
              ) : (
                <div className="space-y-2">
                  <div
                    id="step-access-mode-carousel"
                    className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
                  >
                    {recentModes.map((modeId) => {
                      const isOther = modeId === 'autre';
                      const active = isOther
                        ? customAccessOpen || matchedAccessMode === 'autre'
                        : matchedAccessMode === modeId && !customAccessOpen;
                      return (
                        <button
                          key={modeId}
                          id={`step-access-mode-${modeId}`}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            if (isOther) {
                              if (customAccessOpen) {
                                setCustomAccessOpen(false);
                                if (!matchedAccessMode) setTransport('');
                              } else {
                                setCustomAccessOpen(true);
                                if (matchedAccessMode) setTransport('');
                              }
                              return;
                            }
                            if (active) {
                              setTransport('');
                              setCustomAccessOpen(false);
                            } else {
                              setTransport(getTransportModeLabel(modeId, lang));
                              setCustomAccessOpen(false);
                              setRecentModes(recordRecentTransportMode(modeId));
                            }
                          }}
                          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[12px] font-medium transition ${
                            active
                              ? 'border-[#143B2B] bg-[#143B2B] text-[#FAF8F4]'
                              : 'border-[#E7E2D8] bg-white text-[#4C6358] hover:border-[#B39258] hover:text-[#143B2B]'
                          }`}
                        >
                          <TransportModeIcon
                            mode={modeId}
                            className={`h-3.5 w-3.5 shrink-0 stroke-[1.7] ${
                              active ? 'text-[#D7BD8A]' : 'text-[#B39258]'
                            }`}
                          />
                          <span>{getTransportModeLabel(modeId, lang)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {customAccessOpen && (
                    <input
                      id="step-transport-input"
                      type="text"
                      value={transport}
                      onChange={(e) => setTransport(e.target.value)}
                      placeholder={tm.accessPlaceholder}
                      className="w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  )}
                </div>
              )}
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

          <div>
            <label
              htmlFor="step-booking-select"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#4C6358]"
            >
              {tm.bookingStatusLabel}
            </label>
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

          {initialStep &&
            ((initialStep.expenses && initialStep.expenses.length > 0) ||
              (typeof initialStep.costGbp === 'number' &&
                initialStep.costGbp > 0)) && (
              <p className="rounded-xl bg-[#F4F0E8] px-3 py-2 text-[11.5px] font-light text-[#5F7067]">
                {lang === 'fr'
                  ? `Les dépenses associées (${
                      initialStep.expenses?.length ?? 1
                    } · ${formatCurrencyAmount(
                      initialStep.costGbp ?? 0,
                      state.currencies.tripCurrency,
                      locale
                    )}) se gèrent directement depuis la carte d’étape.`
                  : `Linked expenses (${
                      initialStep.expenses?.length ?? 1
                    } · ${formatCurrencyAmount(
                      initialStep.costGbp ?? 0,
                      state.currencies.tripCurrency,
                      locale
                    )}) are managed directly on the step card.`}
              </p>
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
