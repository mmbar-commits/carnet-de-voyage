import { useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Pencil,
  Plane,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { UI_TEXT } from '../i18n/translations';
import {
  lookupFlightRemote,
  searchFlightsByRouteRemote,
  type FlightLookupData,
} from '../store/sync';
import { useTrip } from '../store/TripContext';
import type { FlightDirection, Language, TripFlight } from '../types/trip';
import { TimePickerField } from './TimePickerField';

interface FlightsCardProps {
  isOpen: boolean;
  onToggle: () => void;
}

function formatFlightDate(rawDate: string, lang: Language): string {
  const trimmed = rawDate.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) {
      return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(dt);
    }
  }
  return trimmed;
}

function getDirectionLabel(direction: FlightDirection, lang: Language): string {
  if (direction === 'outbound') return lang === 'fr' ? 'Aller' : 'Outbound';
  if (direction === 'inbound') return lang === 'fr' ? 'Retour' : 'Return';
  return lang === 'fr' ? 'Vol' : 'Flight';
}

export function FlightsCard({ isOpen, onToggle }: FlightsCardProps) {
  const { lang, state, canEdit, addFlight, updateFlight, deleteFlight } = useTrip();
  const t = UI_TEXT[lang];
  const flights = state.flights ?? [];

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [direction, setDirection] = useState<FlightDirection>('outbound');
  const [flightNumber, setFlightNumber] = useState('');
  const [airline, setAirline] = useState('');
  const [date, setDate] = useState(state.meta.startDate || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [departure, setDeparture] = useState('');
  const [arrival, setArrival] = useState('');
  const [fromTerminal, setFromTerminal] = useState('');
  const [toTerminal, setToTerminal] = useState('');
  const [gateNote, setGateNote] = useState('');
  const [baggageNote, setBaggageNote] = useState('');
  const [statusUrl, setStatusUrl] = useState('');

  const [lookingUp, setLookingUp] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showRouteSearch, setShowRouteSearch] = useState(false);
  const [routeFromCity, setRouteFromCity] = useState('');
  const [routeToCity, setRouteToCity] = useState(state.meta.destination || '');
  const [routeSearching, setRouteSearching] = useState(false);
  const [routeResults, setRouteResults] = useState<FlightLookupData[]>([]);

  const applySelectedFlight = (result: FlightLookupData) => {
    setFlightNumber(result.flightNumber);
    if (result.airline) setAirline(result.airline);
    if (result.from) setFrom(result.from);
    if (result.to) setTo(result.to);
    if (result.departure) setDeparture(result.departure);
    if (result.arrival) setArrival(result.arrival);
    if (result.fromTerminal) setFromTerminal(result.fromTerminal);
    if (result.toTerminal) setToTerminal(result.toTerminal);
    if (result.gateNote) setGateNote(result.gateNote);
    if (result.statusUrl) setStatusUrl(result.statusUrl);
    setShowRouteSearch(false);
    setRouteResults([]);
    setLookupFeedback({
      kind: 'success',
      text:
        lang === 'fr'
          ? `Vol ${result.flightNumber} sélectionné ! Vérifiez les horaires puis enregistrez.`
          : `Flight ${result.flightNumber} selected! Verify times and save.`,
    });
  };

  const handleRouteSearch = async () => {
    if (!routeFromCity.trim() || !routeToCity.trim()) {
      setLookupFeedback({
        kind: 'error',
        text:
          lang === 'fr'
            ? 'Indiquez la ville de départ et la ville d’arrivée.'
            : 'Enter both departure and arrival cities.',
      });
      return;
    }
    setRouteSearching(true);
    setLookupFeedback(null);
    setRouteResults([]);
    try {
      const list = await searchFlightsByRouteRemote({
        fromCity: routeFromCity.trim(),
        toCity: routeToCity.trim(),
        date: date || undefined,
        language: lang,
      });
      setRouteResults(list);
      if (list.length === 0) {
        setLookupFeedback({
          kind: 'error',
          text:
            lang === 'fr'
              ? 'Aucun vol trouvé pour ce trajet. Vérifiez les noms de villes ou saisissez le numéro de vol.'
              : 'No flights found for this route. Check city names or enter the flight number.',
        });
      }
    } catch (err: unknown) {
      setLookupFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : lang === 'fr'
              ? 'Impossible de rechercher les vols.'
              : 'Unable to search flights.',
      });
    } finally {
      setRouteSearching(false);
    }
  };

  const resetForm = (nextDir: FlightDirection = 'outbound') => {
    setEditingId(null);
    setDirection(nextDir);
    setFlightNumber('');
    setAirline('');
    setDate(nextDir === 'inbound' ? state.meta.endDate || '' : state.meta.startDate || '');
    setFrom('');
    setTo('');
    setDeparture('');
    setArrival('');
    setFromTerminal('');
    setToTerminal('');
    setGateNote('');
    setBaggageNote('');
    setStatusUrl('');
    setLookupFeedback(null);
    setRouteResults([]);
    if (nextDir === 'inbound') {
      setRouteFromCity(state.meta.destination || '');
      setRouteToCity('');
    } else {
      setRouteFromCity('');
      setRouteToCity(state.meta.destination || '');
    }
  };

  const openAddForm = () => {
    const hasOutbound = flights.some((f) => f.direction === 'outbound');
    const hasInbound = flights.some((f) => f.direction === 'inbound');
    const suggestedDir: FlightDirection = !hasOutbound
      ? 'outbound'
      : !hasInbound
        ? 'inbound'
        : 'other';
    resetForm(suggestedDir);
    setShowForm(true);
  };

  const openEditForm = (flight: TripFlight) => {
    setEditingId(flight.id);
    setDirection(flight.direction);
    setFlightNumber(flight.flightNumber);
    setAirline(flight.airline ?? '');
    setDate(flight.date);
    setFrom(flight.from);
    setTo(flight.to);
    setDeparture(flight.departure);
    setArrival(flight.arrival);
    setFromTerminal(flight.fromTerminal ?? '');
    setToTerminal(flight.toTerminal ?? '');
    setGateNote(flight.gateNote ?? '');
    setBaggageNote(flight.baggageNote ?? '');
    setStatusUrl(flight.statusUrl ?? '');
    setLookupFeedback(null);
    setShowForm(true);
  };

  const handleAutoLookup = async () => {
    const cleanCode = flightNumber.replace(/\s+/g, '').toUpperCase();
    if (!cleanCode || cleanCode.length < 3) {
      setLookupFeedback({
        kind: 'error',
        text:
          lang === 'fr'
            ? 'Saisissez d’abord un numéro de vol (ex. AT800, AF1597).'
            : 'Enter a flight number first (e.g. AT800, AF1597).',
      });
      return;
    }

    setLookingUp(true);
    setLookupFeedback(null);
    try {
      const result = await lookupFlightRemote({
        flightNumber: cleanCode,
        date: date || undefined,
        language: lang,
      });
      setFlightNumber(result.flightNumber);
      if (result.airline) setAirline(result.airline);
      if (result.from) setFrom(result.from);
      if (result.to) setTo(result.to);
      if (result.departure) setDeparture(result.departure);
      if (result.arrival) setArrival(result.arrival);
      if (result.fromTerminal) setFromTerminal(result.fromTerminal);
      if (result.toTerminal) setToTerminal(result.toTerminal);
      if (result.gateNote) setGateNote(result.gateNote);
      if (result.statusUrl) setStatusUrl(result.statusUrl);

      setLookupFeedback({
        kind: 'success',
        text:
          lang === 'fr'
            ? 'Infos du vol récupérées ! Vérifiez les horaires avec votre billet avant d’enregistrer.'
            : 'Flight details retrieved! Double-check times against your ticket before saving.',
      });
    } catch (err: unknown) {
      setLookupFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : lang === 'fr'
              ? 'Recherche impossible pour le moment.'
              : 'Unable to look up flight right now.',
      });
    } finally {
      setLookingUp(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = flightNumber.replace(/\s+/g, '').toUpperCase();
    if (!cleanCode) return;

    const payload: Omit<TripFlight, 'id'> = {
      direction,
      flightNumber: cleanCode,
      airline: airline.trim() || undefined,
      date: date.trim(),
      from: from.trim() || '—',
      to: to.trim() || '—',
      departure: departure.trim() || '--:--',
      arrival: arrival.trim() || '--:--',
      fromTerminal: fromTerminal.trim() || undefined,
      toTerminal: toTerminal.trim() || undefined,
      gateNote: gateNote.trim() || undefined,
      baggageNote: baggageNote.trim() || undefined,
      statusUrl: statusUrl.trim() || undefined,
    };

    if (editingId) {
      updateFlight(editingId, payload);
    } else {
      addFlight(payload);
    }
    setShowForm(false);
    setEditingId(null);
  };

  const headerTitle =
    flights.length > 0 && flights.every((f) => f.airline && f.airline === flights[0].airline)
      ? `${lang === 'fr' ? 'Vols' : 'Flights'} ${flights[0].airline}`
      : lang === 'fr'
        ? 'Vols'
        : 'Flights';

  const headerBadge =
    flights.length === 0
      ? lang === 'fr'
        ? 'Aucun'
        : 'None'
      : `${flights.length}`;

  return (
    <article className="ivy-card overflow-hidden rounded-2xl">
      <button
        type="button"
        id="infos-toggle-flights"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Plane className="h-4 w-4 shrink-0 stroke-[1.5] text-[#B39258]" />
          <h3 className="font-editorial truncate text-[21px] font-normal text-[#143B2B]">
            {headerTitle}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11.5px] font-light tabular-nums text-[#5F7067]">
            {headerBadge}
          </span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
          ) : (
            <ChevronDown className="h-4 w-4 stroke-[1.5] text-[#B39258]" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="space-y-3.5 border-t border-[#F2EDE4] px-4 py-3.5 text-[13px] font-light">
          {flights.length === 0 && !showForm && (
            <p className="text-[12.5px] font-light leading-relaxed text-[#5F7067]">
              {lang === 'fr'
                ? 'Ajoutez vos vols (aller, retour ou correspondances) avec remplissage automatique depuis le numéro de vol et la date.'
                : 'Add your flights (outbound, return, or connections) with automatic lookup from flight number and date.'}
            </p>
          )}

          {flights.map((f, idx) => {
            const trackUrl =
              f.statusUrl ||
              `https://www.flightradar24.com/data/flights/${f.flightNumber.toLowerCase()}`;
            return (
              <div
                key={f.id}
                className={`space-y-1 ${idx > 0 ? 'border-t border-[#F2EDE4] pt-3' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-[11px] font-normal uppercase tracking-wider text-[#8F7038]">
                    {getDirectionLabel(f.direction, lang)} · {f.flightNumber}
                    {f.date ? ` · ${formatFlightDate(f.date, lang)}` : ''}
                  </p>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={trackUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-normal text-[#143B2B] underline decoration-[#B39258]/70 underline-offset-2"
                    >
                      <span>{t.infos.track}</span>
                      <ExternalLink className="h-3 w-3 stroke-[1.5] text-[#B39258]" />
                    </a>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(f)}
                          aria-label={t.edit}
                          className="rounded-lg p-1 text-[#5F7067] hover:bg-[#FAF8F4] hover:text-[#143B2B]"
                        >
                          <Pencil className="h-3.5 w-3.5 stroke-[1.5]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteFlight(f.id)}
                          aria-label={t.delete}
                          className="rounded-lg p-1 text-[#5F7067] hover:bg-[#FDF3F4] hover:text-[#7C2D36]"
                        >
                          <Trash2 className="h-3.5 w-3.5 stroke-[1.5]" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {f.airline && (
                  <p className="text-[11.5px] font-normal text-[#5F7067]">{f.airline}</p>
                )}

                <p className="text-[#143B2B]">
                  {f.from}{' '}
                  <span className="font-medium tabular-nums">{f.departure}</span> →{' '}
                  {f.to}{' '}
                  <span className="font-medium tabular-nums">{f.arrival}</span>
                </p>

                {(f.fromTerminal || f.toTerminal) && (
                  <p className="text-[12px] text-[#5F7067]">
                    {t.infos.terminals} :{' '}
                    <span className="font-normal text-[#143B2B]">
                      {f.fromTerminal || '—'}
                    </span>{' '}
                    →{' '}
                    <span className="font-normal text-[#143B2B]">
                      {f.toTerminal || '—'}
                    </span>
                  </p>
                )}

                {f.gateNote && (
                  <p className="text-[11.5px] text-[#5F7067]">{f.gateNote}</p>
                )}
                {f.baggageNote && (
                  <p className="text-[11.5px] text-[#7C2D36]">{f.baggageNote}</p>
                )}
              </div>
            );
          })}

          {canEdit && !showForm && (
            <button
              type="button"
              id="add-flight-open-btn"
              onClick={openAddForm}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12px] font-normal text-[#143B2B] hover:border-[#B39258]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
              <span>{lang === 'fr' ? 'Ajouter un vol' : 'Add a flight'}</span>
            </button>
          )}

          {canEdit && showForm && (
            <form
              onSubmit={handleSubmit}
              className="space-y-3 rounded-2xl border border-[#ECE7DE] bg-[#FAF8F4] p-3.5"
            >
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#ECE7DE] bg-white p-1">
                {(['outbound', 'inbound', 'other'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => {
                      setDirection(dir);
                      if (!editingId) {
                        if (dir === 'outbound' && state.meta.startDate) {
                          setDate(state.meta.startDate);
                        } else if (dir === 'inbound' && state.meta.endDate) {
                          setDate(state.meta.endDate);
                        }
                      }
                    }}
                    className={`rounded-lg py-1.5 text-[11.5px] transition ${
                      direction === dir
                        ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                        : 'font-light text-[#5F7067]'
                    }`}
                  >
                    {getDirectionLabel(dir, lang)}
                  </button>
                ))}
              </div>

              {/* Search flights by departure & arrival cities */}
              <div className="rounded-xl border border-[#ECE7DE] bg-white p-2.5">
                <button
                  type="button"
                  id="flight-route-search-toggle"
                  onClick={() => setShowRouteSearch((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-[12px] font-medium text-[#143B2B]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Search className="h-3.5 w-3.5 stroke-[1.7] text-[#B39258]" />
                    <span>
                      {lang === 'fr'
                        ? 'Rechercher un vol par villes (départ → arrivée)'
                        : 'Search flights by cities (origin → destination)'}
                    </span>
                  </span>
                  {showRouteSearch ? (
                    <ChevronUp className="h-3.5 w-3.5 text-[#B39258]" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-[#B39258]" />
                  )}
                </button>

                {showRouteSearch && (
                  <div className="mt-2.5 space-y-2 border-t border-[#F2EDE4] pt-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={routeFromCity}
                        onChange={(e) => setRouteFromCity(e.target.value)}
                        placeholder={
                          lang === 'fr' ? 'Départ (ex. Casablanca)' : 'From (e.g. Casablanca)'
                        }
                        className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-[12px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={routeToCity}
                        onChange={(e) => setRouteToCity(e.target.value)}
                        placeholder={
                          lang === 'fr' ? 'Arrivée (ex. Londres)' : 'To (e.g. London)'
                        }
                        className="rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-[12px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      id="flight-route-search-btn"
                      disabled={
                        routeSearching ||
                        !routeFromCity.trim() ||
                        !routeToCity.trim()
                      }
                      onClick={() => void handleRouteSearch()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#143B2B] py-2 text-[12px] font-medium text-[#FAF8F4] transition disabled:opacity-50"
                    >
                      {routeSearching ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5 stroke-[1.7] text-[#D7BD8A]" />
                      )}
                      <span>
                        {routeSearching
                          ? lang === 'fr'
                            ? 'Recherche des vols…'
                            : 'Searching flights…'
                          : lang === 'fr'
                            ? 'Lister les vols existants'
                            : 'List scheduled flights'}
                      </span>
                    </button>

                    {routeResults.length > 0 && (
                      <div className="max-h-52 space-y-1.5 overflow-y-auto pt-1">
                        {routeResults.map((item) => (
                          <button
                            key={item.flightNumber}
                            type="button"
                            onClick={() => applySelectedFlight(item)}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-left transition hover:border-[#B39258] hover:bg-white"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[12px] font-semibold text-[#143B2B]">
                                  {item.flightNumber}
                                </span>
                                {item.airline && (
                                  <span className="truncate text-[11px] font-light text-[#5F7067]">
                                    · {item.airline}
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-[11px] font-light text-[#5F7067]">
                                {item.from} → {item.to}
                              </p>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              {(item.departure || item.arrival) && (
                                <p className="text-[11.5px] font-medium text-[#143B2B]">
                                  {item.departure || '—'} → {item.arrival || '—'}
                                </p>
                              )}
                              <span className="text-[10px] font-medium text-[#8F7038]">
                                {lang === 'fr' ? 'Choisir' : 'Select'}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'N° de vol *' : 'Flight no. *'}
                  </label>
                  <input
                    id="flight-number-input"
                    type="text"
                    required
                    value={flightNumber}
                    onChange={(e) => setFlightNumber(e.target.value.toUpperCase())}
                    placeholder="AT800, AF1597..."
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal uppercase text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Date' : 'Date'}
                  </label>
                  <input
                    id="flight-date-input"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-2.5 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                id="flight-auto-lookup-btn"
                disabled={lookingUp || !flightNumber.trim()}
                onClick={() => void handleAutoLookup()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#B39258]/60 bg-[#F8F3E9] px-3 py-2 text-[12px] font-medium text-[#143B2B] transition hover:bg-[#F2E9D6] disabled:opacity-50"
              >
                {lookingUp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8F7038]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 stroke-[1.6] text-[#B39258]" />
                )}
                <span>
                  {lookingUp
                    ? lang === 'fr'
                      ? 'Recherche du vol en cours...'
                      : 'Looking up flight...'
                    : lang === 'fr'
                      ? 'Récupérer les infos du vol automatiquement'
                      : 'Auto-fill flight details'}
                </span>
              </button>

              {lookupFeedback && (
                <p
                  className={`rounded-xl px-3 py-2 text-[11.5px] leading-snug ${
                    lookupFeedback.kind === 'error'
                      ? 'bg-[#FDF3F4] text-[#7C2D36]'
                      : 'bg-[#EEF5F1] text-[#143B2B]'
                  }`}
                >
                  {lookupFeedback.text}
                </p>
              )}

              <div>
                <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                  {lang === 'fr' ? 'Compagnie' : 'Airline'}
                </label>
                <input
                  type="text"
                  value={airline}
                  onChange={(e) => setAirline(e.target.value)}
                  placeholder="Royal Air Maroc, Air France, Transavia..."
                  className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Départ (aéroport)' : 'From (airport)'}
                  </label>
                  <input
                    type="text"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    placeholder="Casablanca (CMN)"
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Heure' : 'Time'}
                  </label>
                  <TimePickerField
                    value={departure}
                    onChange={setDeparture}
                    placeholder="13:05"
                    label={lang === 'fr' ? 'Heure de départ' : 'Departure time'}
                    separator=":"
                    minuteStep={1}
                    allowClear
                    lang={lang}
                    className="border-[#ECE7DE] px-2.5 py-2 text-[12.5px] font-normal"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Arrivée (aéroport)' : 'To (airport)'}
                  </label>
                  <input
                    type="text"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    placeholder="Paris Orly (ORY)"
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Heure' : 'Time'}
                  </label>
                  <TimePickerField
                    value={arrival}
                    onChange={setArrival}
                    placeholder="16:20"
                    label={lang === 'fr' ? 'Heure d’arrivée' : 'Arrival time'}
                    separator=":"
                    minuteStep={1}
                    allowClear
                    lang={lang}
                    className="border-[#ECE7DE] px-2.5 py-2 text-[12.5px] font-normal"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Terminal départ' : 'Dep. terminal'}
                  </label>
                  <input
                    type="text"
                    value={fromTerminal}
                    onChange={(e) => setFromTerminal(e.target.value)}
                    placeholder="Terminal 1"
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Terminal arrivée' : 'Arr. terminal'}
                  </label>
                  <input
                    type="text"
                    value={toTerminal}
                    onChange={(e) => setToTerminal(e.target.value)}
                    placeholder="Terminal 4"
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Note porte / durée' : 'Gate / duration note'}
                  </label>
                  <input
                    type="text"
                    value={gateNote}
                    onChange={(e) => setGateNote(e.target.value)}
                    placeholder={lang === 'fr' ? 'Ex. Vol direct 3h10' : 'e.g. Direct flight 3h10'}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-normal uppercase tracking-wider text-[#5F7067]">
                    {lang === 'fr' ? 'Bagages (optionnel)' : 'Baggage (optional)'}
                  </label>
                  <input
                    type="text"
                    value={baggageNote}
                    onChange={(e) => setBaggageNote(e.target.value)}
                    placeholder={lang === 'fr' ? 'Ex. Cabine uniquement' : 'e.g. Cabin only'}
                    className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[12.5px] font-normal text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                  }}
                  className="rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2 text-[12px] font-light text-[#5F7067]"
                >
                  {t.cancel}
                </button>
                <button
                  id="flight-save-btn"
                  type="submit"
                  className="rounded-xl bg-[#143B2B] px-4 py-2 text-[12px] font-normal text-[#FAF8F4]"
                >
                  {t.save}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
}
