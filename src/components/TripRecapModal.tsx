import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Archive,
  Bookmark,
  Check,
  Film,
  Loader2,
  MapPin,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatCurrencyAmount, getApproxRate } from '../data/currencies';
import { getCategoryLabel, getDayLabel } from '../i18n/translations';
import { useTrip } from '../store/TripContext';
import type { ExpenseCategory } from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import { buildDayRouteFromSteps } from '../utils/dayRouteBuilder';
import { triggerPrintableTripBook } from '../utils/tripPrintExport';
import { SouvenirVideoModal } from './SouvenirVideoModal';

interface TripRecapModalProps {
  open: boolean;
  onClose: () => void;
}

interface GlobalMapPin {
  dayNumber: number;
  label: string;
  lat: number;
  lng: number;
}

const DAY_COLORS = [
  '#143B2B',
  '#B39258',
  '#7C2D36',
  '#2E5A4C',
  '#8C6A2E',
  '#3D5A80',
  '#5F7067',
];

function TripOverviewMap({
  pins,
  centerLat,
  centerLng,
  lang,
}: {
  pins: GlobalMapPin[];
  centerLat: number;
  centerLng: number;
  lang: 'fr' | 'en';
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
    }).setView([centerLat, centerLng], 12);

    L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
      { maxZoom: 19, subdomains: 'abcd' }
    ).addTo(map);

    if (pins.length > 0) {
      const bounds: [number, number][] = [];
      for (const pin of pins) {
        const color = DAY_COLORS[(pin.dayNumber - 1) % DAY_COLORS.length];
        const prefix = lang === 'fr' ? 'J' : 'D';
        const icon = L.divIcon({
          className: '',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
          html: `<div style="width:24px;height:24px;border-radius:9999px;background:${color};color:#FAF8F4;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(20,59,43,0.28);display:flex;align-items:center;justify-content:center;font-family:Inter,sans-serif;font-size:9px;font-weight:600;">${prefix}${pin.dayNumber}</div>`,
        });
        L.marker([pin.lat, pin.lng], { icon })
          .addTo(map)
          .bindPopup(
            `<div style="font-family:Inter,sans-serif;font-size:12px;color:#143B2B;"><strong>${prefix}${pin.dayNumber}</strong> · ${pin.label}</div>`
          );
        bounds.push([pin.lat, pin.lng]);
      }

      if (bounds.length > 1) {
        L.polyline(bounds, {
          color: '#B39258',
          weight: 2,
          opacity: 0.55,
          dashArray: '4 6',
        }).addTo(map);
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
      } else {
        map.setView(bounds[0], 13);
      }
    }

    mapRef.current = map;
    window.setTimeout(() => map.invalidateSize(), 180);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [pins, centerLat, centerLng, lang]);

  return (
    <div
      ref={containerRef}
      className="h-56 w-full overflow-hidden rounded-2xl border border-[#ECE7DE] bg-[#F5F2EB]"
    />
  );
}

export function TripRecapModal({ open, onClose }: TripRecapModalProps) {
  const {
    lang,
    state,
    days,
    canViewBudget,
    isArchived,
    canToggleArchive,
    setTripArchived,
    generateTripRecap,
    clearTripRecap,
  } = useTrip();

  const [videoModalOpen, setVideoModalOpen] = useState(false);

  useModalBackHandler(open && !videoModalOpen, onClose);

  const isFr = lang === 'fr';
  const locale = isFr ? 'fr-FR' : 'en-GB';
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [mapPins, setMapPins] = useState<GlobalMapPin[]>([]);
  const [mapLoading, setMapLoading] = useState(false);

  const { tripCurrency, homeCurrency } = state.currencies;
  const sameCurrency = tripCurrency === homeCurrency;
  const homePerTrip = sameCurrency
    ? 1
    : state.rates.madPerGbp > 0
      ? state.rates.madPerGbp
      : getApproxRate(tripCurrency, homeCurrency);

  const stats = useMemo(() => {
    const nonTransport = state.steps.filter((s) => s.kind !== 'transport');
    const doneSteps = nonTransport.filter((s) => s.done);
    const effective = doneSteps.length > 0 ? doneSteps : nonTransport;
    const uniquePlaces = new Set(
      effective.map((s) => (s.location || s.title).trim().toLowerCase()).filter(Boolean)
    );
    const totalSpent = state.expenses.reduce(
      (sum, e) => sum + (Number.isFinite(e.amountGbp) ? e.amountGbp : 0),
      0
    );
    const memoriesCount = Object.values(state.memories).filter(
      (m) => m?.note && m.note.trim().length > 0
    ).length;
    const nextTripCount = (state.todos ?? []).filter(
      (td) => td.status === 'next_trip'
    ).length;

    const catMap = new Map<ExpenseCategory, number>();
    for (const exp of state.expenses) {
      catMap.set(
        exp.category,
        (catMap.get(exp.category) ?? 0) + (Number.isFinite(exp.amountGbp) ? exp.amountGbp : 0)
      );
    }
    const categoryTotals = Array.from(catMap.entries())
      .filter(([, total]) => total > 0)
      .map(([category, total]) => ({ category, total }))
      .sort((a, b) => b.total - a.total);

    return {
      totalDays: days.length,
      doneCount: doneSteps.length,
      effectiveCount: effective.length,
      placesCount: uniquePlaces.size,
      totalSpent,
      memoriesCount,
      nextTripCount,
      categoryTotals,
    };
  }, [days.length, state.expenses, state.memories, state.steps, state.todos]);

  // Build global visited pins across all days
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setMapLoading(true);

    void (async () => {
      const collected: GlobalMapPin[] = [];
      for (const d of days) {
        if (controller.signal.aborted) return;
        const dSteps = state.steps
          .filter((s) => s.dayId === d.id && s.kind !== 'transport')
          .sort((a, b) => a.order - b.order);
        const doneOnly = dSteps.filter((s) => s.done);
        const targetSteps = doneOnly.length > 0 ? doneOnly : dSteps;
        if (targetSteps.length === 0) continue;

        const route = await buildDayRouteFromSteps({
          steps: targetSteps,
          meta: state.meta,
          lang,
          allTravelers: state.people,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (route?.stops) {
          for (const stop of route.stops) {
            collected.push({
              dayNumber: d.dayNumber,
              label: stop.label,
              lat: stop.lat,
              lng: stop.lng,
            });
          }
        }
      }
      if (!controller.signal.aborted) {
        setMapPins(collected);
        setMapLoading(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [open, days, state.steps, state.meta, state.people, lang]);

  if (!open) return null;

  const hasCoords =
    typeof state.meta.lat === 'number' &&
    Number.isFinite(state.meta.lat) &&
    typeof state.meta.lng === 'number' &&
    Number.isFinite(state.meta.lng);

  const handleGenerateAi = async () => {
    setAiBusy(true);
    setAiError(null);
    try {
      const res = await generateTripRecap();
      if (!res.ok) {
        setAiError(
          res.error ||
            (isFr ? 'Impossible de générer le bilan IA.' : 'Unable to generate AI recap.')
        );
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handlePrintPdf = () => {
    triggerPrintableTripBook({ state, days, lang, canViewBudget });
  };

  const recap = state.tripRecap;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-recap-title"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#143B2B]/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E7E2D8] bg-[#FAF8F4] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E7E2D8] bg-white px-5 pt-4 pb-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-[#B39258]">
              {isFr ? 'Bilan & Souvenir' : 'Trip Recap & Souvenir'}
            </p>
            <h2
              id="trip-recap-title"
              className="font-editorial truncate text-[24px] font-medium leading-tight text-[#143B2B]"
            >
              {state.meta.title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              id="trip-recap-print-btn"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#143B2B] px-3 py-1.5 text-[11.5px] font-medium text-[#FAF8F4] shadow-xs transition hover:bg-[#1E543E]"
            >
              <Printer className="h-3.5 w-3.5 text-[#D7BD8A]" />
              <span>{isFr ? 'PDF / Imprimer' : 'PDF / Print'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isFr ? 'Fermer' : 'Close'}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E7E2D8] bg-[#FAF8F4] text-[#5F7067] hover:text-[#143B2B]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          {/* Editorial Hero Summary */}
          <div className="ivy-card flex items-center gap-3.5 rounded-2xl p-4">
            <div
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-[#B39258]/70 bg-[#143B2B] text-[#FAF8F4]"
            >
              <span className="font-editorial text-[11px] font-medium tracking-[0.14em] leading-none">
                {state.meta.monogramTop}
              </span>
              <span className="my-1 h-[0.75px] w-5 bg-[#B39258]" />
              <span className="font-editorial text-[9.5px] font-normal tracking-[0.1em] text-[#D7BD8A] leading-none">
                {state.meta.monogramBottom}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-[#143B2B]">
                {state.meta.destination}
              </p>
              <p className="text-[11.5px] font-light text-[#5F7067]">
                {state.meta.subtitle || `${state.meta.startDate} – ${state.meta.endDate}`}
              </p>
              {state.people.length > 0 && (
                <p className="mt-0.5 truncate text-[11px] font-light text-[#8F7038]">
                  {state.people.join(' · ')}
                </p>
              )}
            </div>
          </div>

          {/* Key Stats Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="ivy-card rounded-2xl px-3 py-3 text-center">
              <p className="font-editorial text-[26px] font-medium leading-none text-[#143B2B]">
                {stats.totalDays}
              </p>
              <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5F7067]">
                {isFr ? 'Jours' : 'Days'}
              </p>
            </div>
            <div className="ivy-card rounded-2xl px-3 py-3 text-center">
              <p className="font-editorial text-[26px] font-medium leading-none text-[#143B2B]">
                {stats.effectiveCount}
              </p>
              <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5F7067]">
                {isFr ? 'Étapes' : 'Steps'}
              </p>
            </div>
            <div className="ivy-card rounded-2xl px-3 py-3 text-center">
              <p className="font-editorial text-[26px] font-medium leading-none text-[#143B2B]">
                {stats.placesCount}
              </p>
              <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#5F7067]">
                {isFr ? 'Lieux' : 'Places'}
              </p>
            </div>
            {canViewBudget && (
              <div className="ivy-card rounded-2xl px-3 py-3 text-center">
                <p className="font-editorial truncate text-[22px] font-medium leading-tight text-[#143B2B] tabular-nums">
                  {formatCurrencyAmount(stats.totalSpent, tripCurrency, locale)}
                </p>
                <p className="mt-1 truncate text-[10px] font-medium uppercase tracking-[0.12em] text-[#8F7038]">
                  {!sameCurrency && stats.totalSpent > 0
                    ? formatCurrencyAmount(stats.totalSpent * homePerTrip, homeCurrency, locale)
                    : isFr
                      ? 'Budget'
                      : 'Budget'}
                </p>
              </div>
            )}
          </div>

          {/* Souvenir Video Studio Entry Card */}
          <button
            type="button"
            id="trip-recap-video-btn"
            onClick={() => setVideoModalOpen(true)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#DFD1B5] bg-[#F8F3E9] px-4 py-3 text-left transition hover:border-[#B39258] active:scale-[0.99]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#D7BD8A]">
                <Film className="h-4 w-4 stroke-[1.7]" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[#143B2B]">
                  {isFr ? 'Créer une vidéo souvenir' : 'Create a souvenir video'}
                </p>
                <p className="truncate text-[11px] font-light text-[#5F7067]">
                  {isFr
                    ? 'Storyboard IA + vos photos & clips · montage 100 % privé'
                    : 'AI storyboard + your photos & clips · 100% private'}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[#143B2B] px-2.5 py-1 text-[11px] font-medium text-[#FAF8F4]">
              {isFr ? 'Studio' : 'Studio'}
            </span>
          </button>

          {/* Global Trip Map */}
          {hasCoords && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <p className="inline-flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{isFr ? 'Carte globale du séjour' : 'Full trip map'}</span>
                </p>
                {mapLoading ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-light text-[#5F7067]">
                    <Loader2 className="h-3 w-3 animate-spin text-[#B39258]" />
                    <span>{isFr ? 'Chargement…' : 'Loading…'}</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-light text-[#5F7067]">
                    {mapPins.length} {isFr ? 'repères' : 'pins'}
                  </span>
                )}
              </div>
              <TripOverviewMap
                pins={mapPins}
                centerLat={state.meta.lat}
                centerLng={state.meta.lng}
                lang={lang}
              />
            </div>
          )}

          {/* AI Souvenir Recap */}
          <div className="ivy-card space-y-3 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 stroke-[1.6] text-[#B39258]" />
                <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                  {isFr ? 'Moments forts IA' : 'AI Highlights'}
                </p>
              </div>
              {canToggleArchive && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    id="trip-recap-ai-btn"
                    disabled={aiBusy}
                    onClick={() => void handleGenerateAi()}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E5DEC9] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-medium text-[#143B2B] transition hover:border-[#B39258] disabled:opacity-50"
                  >
                    {aiBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#B39258]" />
                    ) : recap ? (
                      <RefreshCw className="h-3 w-3 text-[#B39258]" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-[#B39258]" />
                    )}
                    <span>
                      {aiBusy
                        ? isFr
                          ? 'Rédaction…'
                          : 'Writing…'
                        : recap
                          ? isFr
                            ? 'Régénérer'
                            : 'Regenerate'
                          : isFr
                            ? 'Générer le bilan IA'
                            : 'Generate AI recap'}
                    </span>
                  </button>
                  {recap && !aiBusy && (
                    <button
                      type="button"
                      onClick={clearTripRecap}
                      aria-label={isFr ? 'Effacer le bilan IA' : 'Clear AI recap'}
                      className="flex h-6 w-6 items-center justify-center rounded-full border border-[#ECE7DE] bg-white text-[#7C2D36]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {aiError && (
              <p className="rounded-xl bg-[#FCF5F5] px-3 py-2 text-[12px] font-light text-[#7C2D36]">
                {aiError}
              </p>
            )}

            {recap ? (
              <div className="space-y-2.5">
                <h3 className="font-editorial text-[22px] font-medium leading-snug text-[#143B2B]">
                  {recap.headline}
                </h3>
                {recap.summary && (
                  <p className="whitespace-pre-line text-[13px] font-light leading-relaxed text-[#143B2B]">
                    {recap.summary}
                  </p>
                )}
                {recap.highlights.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {recap.highlights.map((h, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-[12.5px] font-light text-[#143B2B]"
                      >
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 stroke-[2] text-[#B39258]" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {recap.closingQuote && (
                  <blockquote className="font-editorial border-l-2 border-[#B39258] pl-3 text-[16px] italic text-[#83662F]">
                    « {recap.closingQuote} »
                  </blockquote>
                )}
              </div>
            ) : (
              <p className="text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                {isFr
                  ? 'Rédigez en un clic un résumé souvenir de tout le séjour à partir de vos journées, lieux visités et petits mots.'
                  : 'Generate a warm souvenir summary of the entire trip based on your days, visited places, and personal notes.'}
              </p>
            )}
          </div>

          {/* Budget Breakdown by Category */}
          {canViewBudget && stats.categoryTotals.length > 0 && (
            <div className="ivy-card space-y-2.5 rounded-2xl p-4">
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                {isFr ? 'Budget final par catégorie' : 'Final budget by category'}
              </p>
              <div className="space-y-2">
                {stats.categoryTotals.map(({ category, total }) => {
                  const pct = stats.totalSpent > 0 ? Math.min(100, (total / stats.totalSpent) * 100) : 0;
                  return (
                    <div key={category} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-normal text-[#143B2B]">
                          {getCategoryLabel(category, lang)}
                        </span>
                        <span className="font-medium tabular-nums text-[#143B2B]">
                          {formatCurrencyAmount(total, tripCurrency, locale)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F2EDE4]">
                        <div
                          className="h-full rounded-full bg-[#143B2B]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Day-by-Day Souvenir Timeline */}
          <div className="ivy-card overflow-hidden rounded-2xl">
            <div className="border-b border-[#F2EDE4] px-4 py-3">
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[#B39258]">
                {isFr ? 'Fil du séjour' : 'Day-by-day timeline'}
              </p>
            </div>
            <ul className="divide-y divide-[#F2EDE4]">
              {days.map((d) => {
                const dl = getDayLabel(d, lang);
                const dSteps = state.steps.filter(
                  (s) => s.dayId === d.id && s.kind !== 'transport'
                );
                const dDone = dSteps.filter((s) => s.done);
                const memory = state.memories[d.id]?.note?.trim();
                return (
                  <li key={d.id} className="px-4 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-[13px] font-medium text-[#143B2B]">
                        <span className="mr-1.5 text-[11px] font-semibold text-[#B39258]">
                          {isFr ? `J${d.dayNumber}` : `D${d.dayNumber}`}
                        </span>
                        {d.title || dl.dateShort}
                      </p>
                      <span className="shrink-0 text-[10.5px] font-light text-[#5F7067]">
                        {dDone.length > 0 ? dDone.length : dSteps.length}{' '}
                        {isFr ? 'étapes' : 'steps'}
                      </span>
                    </div>
                    {memory && (
                      <p className="mt-1 line-clamp-2 text-[11.5px] font-light italic text-[#5F7067]">
                        « {memory} »
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Next Trip Wishlist Count */}
          {stats.nextTripCount > 0 && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-[#E6D9BE] bg-[#F8F3E9] px-4 py-3 text-[12px] text-[#83662F]">
              <Bookmark className="h-4 w-4 shrink-0 text-[#B39258]" />
              <span>
                {isFr
                  ? `${stats.nextTripCount} envie${stats.nextTripCount > 1 ? 's' : ''} mise${stats.nextTripCount > 1 ? 's' : ''} de côté pour votre prochain voyage à ${state.meta.destination}.`
                  : `${stats.nextTripCount} item${stats.nextTripCount > 1 ? 's' : ''} saved for your next trip to ${state.meta.destination}.`}
              </span>
            </div>
          )}

          {/* Archive Mode Toggle (Feature 4) */}
          {canToggleArchive && (
            <div className="ivy-card flex items-center justify-between gap-3 rounded-2xl p-4">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#143B2B]">
                  <Archive className="h-3.5 w-3.5 text-[#B39258]" />
                  <span>{isFr ? 'Mode Archive (lecture seule)' : 'Archive mode (read-only)'}</span>
                </p>
                <p className="mt-0.5 text-[11.5px] font-light text-[#5F7067]">
                  {isFr
                    ? 'Protège le séjour contre les modifications accidentelles.'
                    : 'Protects the trip against accidental edits.'}
                </p>
              </div>
              <button
                type="button"
                id="recap-archive-toggle-btn"
                onClick={() => setTripArchived(!isArchived)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-medium transition ${
                  isArchived
                    ? 'bg-[#143B2B] text-[#FAF8F4]'
                    : 'border border-[#ECE7DE] bg-[#FAF8F4] text-[#5F7067] hover:border-[#B39258]'
                }`}
              >
                {isArchived
                  ? isFr
                    ? 'Archivé ✓'
                    : 'Archived ✓'
                  : isFr
                    ? 'Archiver'
                    : 'Archive'}
              </button>
            </div>
          )}
        </div>
      </div>
      <SouvenirVideoModal
        open={videoModalOpen}
        onClose={() => setVideoModalOpen(false)}
      />
    </div>,
    document.body
  );
}
