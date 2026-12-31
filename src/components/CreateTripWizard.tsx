import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  Check,
  CloudSun,
  Compass,
  Droplet,
  Home,
  Loader2,
  MapPin,
  Plane,
  Plus,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { CURRENCY_OPTIONS, getCurrencyChipLabel } from '../data/currencies';
import {
  buildTripDays,
  findPresetDestination,
  geocodeDestination,
} from '../data/tripFactory';
import { getWeatherConditionLabel } from '../i18n/translations';
import { loadTripStateForCode, loadUserTripState } from '../store/storage';
import {
  generateTripSetupRemote,
  searchFlightsByRouteRemote,
  type FlightLookupData,
} from '../store/sync';
import { useTrip } from '../store/TripContext';
import {
  fetchOpenMeteoWeather,
  getDefaultSeasonalWeather,
  type DayWeather,
} from '../store/weather';
import type {
  BookingStatus,
  ChecklistItem,
  CurrencyCode,
  GroceryCategory,
  GroceryItem,
  TripFlight,
  TripStep,
  TripTodoItem,
} from '../types/trip';
import { useModalBackHandler } from '../utils/backNavigation';
import { getIndividualTravelers } from '../utils/expensePeople';
import { parseStepStartMinutes } from '../utils/tripDay';
import { WeatherIcon } from './WeatherBadge';

interface CreateTripWizardProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

type DayPeriod = '' | 'morning' | 'afternoon' | 'evening';
type TransportChoice = 'avion' | 'train' | 'voiture' | 'ferry';
type AccommodationChoice = 'appartement' | 'hotel' | 'proches' | 'resort';
type PaceChoice = 'relaxed' | 'balanced' | 'packed';
type StandingChoice = 'budget' | 'comfort' | 'luxury';

interface TravelerDraft {
  id: string;
  name: string;
  ageStr: string;
}

const TOTAL_STEPS = 9;

function addDaysIso(baseIso: string, delta: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function CreateTripWizard({
  open,
  onClose,
  onCreated,
}: CreateTripWizardProps) {
  const { lang, state, authUser, trips, createNewTrip } = useTrip();
  const isFr = lang === 'fr';

  useModalBackHandler(open, onClose);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [step, setStep] = useState(1);

  // Step 1: Destination
  const [destination, setDestination] = useState('');
  const [title, setTitle] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [importNextTripTodos, setImportNextTripTodos] = useState(true);

  const matchingNextTripTodos = useMemo<{
    items: TripTodoItem[];
    sourceTitles: string[];
  }>(() => {
    const normalizeDest = (raw: string): string => {
      const base = raw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
      const aliases: Record<string, string> = {
        londres: 'london',
        rome: 'roma',
        venise: 'venice',
        florence: 'firenze',
        marrakesh: 'marrakech',
        lisbonne: 'lisbon',
        barcelone: 'barcelona',
        bruxelles: 'brussels',
        geneve: 'geneva',
        pekin: 'beijing',
      };
      return aliases[base] ?? base;
    };

    const targetNorm = normalizeDest(destination);
    if (targetNorm.length < 2) return { items: [], sourceTitles: [] };

    const seenTitles = new Set<string>();
    const collected: TripTodoItem[] = [];
    const sourceSet = new Set<string>();

    const inspectTripState = (tripState: typeof state | null | undefined) => {
      if (!tripState?.meta?.destination || !Array.isArray(tripState.todos)) return;
      const dNorm = normalizeDest(tripState.meta.destination);
      if (!dNorm || (dNorm !== targetNorm && !dNorm.includes(targetNorm) && !targetNorm.includes(dNorm))) {
        return;
      }
      const nextItems = tripState.todos.filter((td) => td.status === 'next_trip');
      if (nextItems.length === 0) return;
      if (tripState.meta.title) sourceSet.add(tripState.meta.title);
      for (const td of nextItems) {
        const key = td.title.trim().toLowerCase();
        if (!key || seenTitles.has(key)) continue;
        seenTitles.add(key);
        collected.push(td);
      }
    };

    inspectTripState(state);
    for (const summary of trips) {
      const loaded = authUser?.id
        ? loadUserTripState(authUser.id, summary.id)
        : loadTripStateForCode(summary.id);
      inspectTripState(loaded);
    }

    return { items: collected, sourceTitles: Array.from(sourceSet) };
  }, [destination, state, trips, authUser?.id]);
  const [resolvedGeo, setResolvedGeo] = useState<{
    name: string;
    lat: number;
    lng: number;
    timezone: string;
    defaultCurrency?: CurrencyCode;
  } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  // Step 2: Dates
  const [startDate, setStartDate] = useState(() => addDaysIso(todayIso, 14));
  const [endDate, setEndDate] = useState(() => addDaysIso(todayIso, 19));
  const [arrivalPeriod, setArrivalPeriod] = useState<DayPeriod>('');
  const [departurePeriod, setDeparturePeriod] = useState<DayPeriod>('');

  // Step 3: Travelers
  const [travelers, setTravelers] = useState<TravelerDraft[]>(() => {
    const existing = getIndividualTravelers(state.people);
    if (existing.length > 0) {
      return existing.map((name, i) => ({
        id: `tr-${i}`,
        name,
        ageStr:
          typeof state.travelerAges?.[name] === 'number'
            ? String(state.travelerAges[name])
            : '',
      }));
    }
    return [];
  });
  const [newTravelerName, setNewTravelerName] = useState('');
  const [newTravelerAge, setNewTravelerAge] = useState('');

  // Step 4: Transport & Accommodation
  const [transportChoice, setTransportChoice] =
    useState<TransportChoice>('avion');
  const [accommodationChoice, setAccommodationChoice] =
    useState<AccommodationChoice>('appartement');
  const [logisticsNote, setLogisticsNote] = useState('');
  const [departureCity, setDepartureCity] = useState('');
  const [flightSearchDir, setFlightSearchDir] = useState<'outbound' | 'inbound'>('outbound');
  const [flightSearching, setFlightSearching] = useState(false);
  const [flightSearchResults, setFlightSearchResults] = useState<FlightLookupData[]>([]);
  const [flightSearchError, setFlightSearchError] = useState<string | null>(null);
  const [selectedFlights, setSelectedFlights] = useState<TripFlight[]>([]);

  // Step 5: Trip Balance & Pace
  const [balanceWeights, setBalanceWeights] = useState<Record<string, number>>({
    culture: 3,
    gastronomie: 3,
    balade: 3,
    aventure: 2,
    shopping: 2,
    fete: 0,
    detente: 2,
  });
  const [pace, setPace] = useState<PaceChoice>('balanced');

  // Step 6: Dietary & Constraints
  const [dietary, setDietary] = useState<string[]>([]);
  const [specialNeeds, setSpecialNeeds] = useState<string[]>([]);
  const [freeNote, setFreeNote] = useState('');

  // Step 7: Budget & Currencies
  const [tripCurrency, setTripCurrency] = useState<CurrencyCode>('EUR');
  const [homeCurrency, setHomeCurrency] = useState<CurrencyCode>(
    state.currencies.homeCurrency || 'MAD'
  );
  const [budgetGoalStr, setBudgetGoalStr] = useState('');
  const [standing, setStanding] = useState<StandingChoice>('comfort');

  // Step 8: Weather preview
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherDays, setWeatherDays] = useState<DayWeather[]>([]);

  // Step 9: AI pre-fill choices
  const [prefillChecklist, setPrefillChecklist] = useState(true);
  const [prefillItinerary, setPrefillItinerary] = useState(true);
  const [prefillGroceries, setPrefillGroceries] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [viewportBox, setViewportBox] = useState<{
    height: number;
    offsetTop: number;
  } | null>(null);

  // Lock background scroll and pin wizard height to visualViewport so mobile keyboard never jumps the modal
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const vv = window.visualViewport;
    const syncViewport = () => {
      if (vv) {
        setViewportBox({
          height: Math.round(vv.height),
          offsetTop: Math.round(vv.offsetTop),
        });
      } else {
        setViewportBox({
          height: window.innerHeight,
          offsetTop: 0,
        });
      }
    };
    syncViewport();
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      document.body.style.overflow = prevOverflow;
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, [open]);

  // Reset wizard when reopened
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setErrorMsg(null);
    setSubmitting(false);
    setSubmitStatus('');
    setWeatherDays([]);
  }, [open]);

  // Scroll step body to top when moving between steps
  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [step]);

  // Auto-update prefillGroceries default when accommodation is apartment
  useEffect(() => {
    if (accommodationChoice === 'appartement') {
      setPrefillGroceries(true);
    }
  }, [accommodationChoice]);

  // Live currency suggestion on destination input
  useEffect(() => {
    const preset = findPresetDestination(destination);
    if (preset?.defaultCurrency) {
      setTripCurrency(preset.defaultCurrency);
    }
  }, [destination]);

  const effectiveEndDate = endDate >= startDate ? endDate : startDate;
  const previewDays = useMemo(
    () =>
      buildTripDays(
        startDate,
        effectiveEndDate,
        neighborhood.trim() || resolvedGeo?.name || destination.trim() || 'Voyage'
      ),
    [startDate, effectiveEndDate, neighborhood, resolvedGeo?.name, destination]
  );

  // Fetch destination weather automatically when entering Step 8
  useEffect(() => {
    if (!open || step !== 8) return;
    let active = true;
    const controller = new AbortController();

    const loadWeather = async () => {
      setWeatherLoading(true);
      try {
        let geo = resolvedGeo;
        if (!geo && destination.trim()) {
          geo = await geocodeDestination(destination.trim());
          if (active && geo) {
            setResolvedGeo(geo);
          }
        }
        const meta = {
          lat: geo?.lat ?? 48.8566,
          lng: geo?.lng ?? 2.3522,
          timezone: geo?.timezone ?? 'UTC',
          isLondonDefault: false,
        };
        const fetched = await fetchOpenMeteoWeather(
          `wizard-preview-${meta.lat.toFixed(2)}-${meta.lng.toFixed(2)}-${startDate}`,
          previewDays,
          meta,
          controller.signal
        );
        const map = fetched ?? getDefaultSeasonalWeather(previewDays, meta);
        if (!active) return;
        const list = previewDays
          .map((d) => map[d.id])
          .filter((w): w is DayWeather => Boolean(w));
        setWeatherDays(list);
      } catch {
        if (!active) return;
        const fallbackMap = getDefaultSeasonalWeather(previewDays, {
          lat: resolvedGeo?.lat ?? 48.8566,
          lng: resolvedGeo?.lng ?? 2.3522,
          timezone: resolvedGeo?.timezone ?? 'UTC',
        });
        setWeatherDays(
          previewDays
            .map((d) => fallbackMap[d.id])
            .filter((w): w is DayWeather => Boolean(w))
        );
      } finally {
        if (active) setWeatherLoading(false);
      }
    };

    void loadWeather();
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, step, resolvedGeo, destination, previewDays, startDate]);

  const weatherSummaryText = useMemo(() => {
    if (weatherDays.length === 0) return '';
    const minC = Math.min(...weatherDays.map((w) => w.minC));
    const maxC = Math.max(...weatherDays.map((w) => w.maxC));
    const maxRain = Math.max(...weatherDays.map((w) => w.rainPct));
    const rainyCount = weatherDays.filter(
      (w) => w.kind === 'rain' || w.kind === 'drizzle' || w.kind === 'storm' || w.rainPct >= 50
    ).length;
    const hasForecast = weatherDays.some((w) => w.isForecast);
    const kindText = hasForecast
      ? isFr
        ? 'Prévisions'
        : 'Forecast'
      : isFr
        ? 'Normales de saison'
        : 'Seasonal averages';
    return isFr
      ? `${kindText} : ${minC}°C à ${maxC}°C, pluie max ${maxRain}% (${rainyCount}/${weatherDays.length} jours humides).`
      : `${kindText}: ${minC}°C to ${maxC}°C, max rain ${maxRain}% (${rainyCount}/${weatherDays.length} wet days).`;
  }, [weatherDays, isFr]);

  const weatherAdvice = useMemo(() => {
    if (weatherDays.length === 0) return '';
    const minC = Math.min(...weatherDays.map((w) => w.minC));
    const maxC = Math.max(...weatherDays.map((w) => w.maxC));
    const wetDays = weatherDays.filter(
      (w) => w.kind === 'rain' || w.kind === 'drizzle' || w.rainPct >= 50
    ).length;
    const tips: string[] = [];
    if (minC <= 6) {
      tips.push(
        isFr
          ? 'Temps frais/froid : prévoir manteaux chauds, écharpes et gants.'
          : 'Cold weather: pack warm coats, scarves, and gloves.'
      );
    } else if (maxC >= 27) {
      tips.push(
        isFr
          ? 'Chaleur attendue : prévoir chapeaux, crème solaire et pauses à l’ombre.'
          : 'Warm/hot weather: pack hats, sunscreen, and shaded breaks.'
      );
    } else {
      tips.push(
        isFr
          ? 'Températures modérées : privilégier des couches faciles à enlever.'
          : 'Mild temperatures: pack comfortable layers.'
      );
    }
    if (wetDays >= 2) {
      tips.push(
        isFr
          ? 'Averses probables : prévoir imperméables, parapluies et quelques activités intérieures.'
          : 'Rain likely: pack raincoats, umbrellas, and indoor backup activities.'
      );
    }
    return tips.join(' ');
  }, [weatherDays, isFr]);

  if (!open) return null;

  const toggleChip = (
    list: string[],
    setter: (next: string[]) => void,
    value: string
  ) => {
    setter(
      list.includes(value) ? list.filter((x) => x !== value) : [...list, value]
    );
  };

  const handleAddTraveler = () => {
    const trimmed = newTravelerName.trim();
    if (!trimmed) return;
    if (
      travelers.some((t) => t.name.toLowerCase() === trimmed.toLowerCase())
    ) {
      setNewTravelerName('');
      return;
    }
    setTravelers((prev) => [
      ...prev,
      {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: trimmed,
        ageStr: newTravelerAge.trim(),
      },
    ]);
    setNewTravelerName('');
    setNewTravelerAge('');
  };

  const blurActiveInput = () => {
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
  };

  const handleNext = async () => {
    setErrorMsg(null);
    blurActiveInput();
    if (step === 1) {
      const cleanDest = destination.trim();
      if (!cleanDest) {
        setErrorMsg(
          isFr
            ? 'Indiquez une destination pour continuer.'
            : 'Please enter a destination to continue.'
        );
        return;
      }
      setGeoLoading(true);
      try {
        const geo = await geocodeDestination(cleanDest);
        setResolvedGeo(geo);
        const preset = findPresetDestination(geo?.name || cleanDest);
        if (preset?.defaultCurrency) {
          setTripCurrency(preset.defaultCurrency);
        }
      } catch {
        // Keep fallback
      } finally {
        setGeoLoading(false);
      }
    }
    setStep((s) => Math.min(TOTAL_STEPS, s + 1));
  };

  const handleBack = () => {
    setErrorMsg(null);
    blurActiveInput();
    setStep((s) => Math.max(1, s - 1));
  };

  const handleWizardFlightSearch = async (dir: 'outbound' | 'inbound') => {
    const destName = resolvedGeo?.name || destination.trim();
    const depName = departureCity.trim();
    if (!depName || !destName) {
      setFlightSearchError(
        isFr
          ? 'Indiquez votre ville de départ pour lister les vols.'
          : 'Enter your departure city to list flights.'
      );
      return;
    }
    setFlightSearchDir(dir);
    setFlightSearching(true);
    setFlightSearchError(null);
    setFlightSearchResults([]);
    try {
      const fromCity = dir === 'outbound' ? depName : destName;
      const toCity = dir === 'outbound' ? destName : depName;
      const searchDate = dir === 'outbound' ? startDate : effectiveEndDate;
      const list = await searchFlightsByRouteRemote({
        fromCity,
        toCity,
        date: searchDate,
        language: lang,
      });
      setFlightSearchResults(list);
      if (list.length === 0) {
        setFlightSearchError(
          isFr
            ? 'Aucun vol trouvé pour ce trajet.'
            : 'No flights found for this route.'
        );
      }
    } catch (err: unknown) {
      setFlightSearchError(
        err instanceof Error
          ? err.message
          : isFr
            ? 'Erreur lors de la recherche de vols.'
            : 'Flight search error.'
      );
    } finally {
      setFlightSearching(false);
    }
  };

  const handleSelectWizardFlight = (item: FlightLookupData) => {
    const flightDate =
      flightSearchDir === 'outbound' ? startDate : effectiveEndDate;
    const newFlight: TripFlight = {
      id: `flt-${flightSearchDir}-${Date.now()}`,
      direction: flightSearchDir,
      flightNumber: item.flightNumber,
      airline: item.airline || undefined,
      date: flightDate,
      from: item.from,
      to: item.to,
      departure: item.departure,
      arrival: item.arrival,
      fromTerminal: item.fromTerminal || undefined,
      toTerminal: item.toTerminal || undefined,
      gateNote: item.gateNote || undefined,
      statusUrl: item.statusUrl || undefined,
    };
    setSelectedFlights((prev) => [
      ...prev.filter((f) => f.direction !== flightSearchDir),
      newFlight,
    ]);
    setFlightSearchResults([]);
  };

  const handleFinalCreate = async () => {
    if (submitting) return;
    const cleanDest = destination.trim();
    if (!cleanDest) {
      setStep(1);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const geo = resolvedGeo ?? (await geocodeDestination(cleanDest));
      const finalDest = geo?.name || cleanDest;
      const finalTitle =
        title.trim() ||
        (isFr ? `${finalDest} en Famille` : `${finalDest} Family Trip`);

      const cleanTravelers = travelers
        .map((t) => {
          const parsedAge = Number(t.ageStr.trim());
          return {
            name: t.name.trim(),
            age:
              t.ageStr.trim() !== '' &&
              Number.isFinite(parsedAge) &&
              parsedAge >= 0 &&
              parsedAge <= 120
                ? Math.round(parsedAge)
                : undefined,
          };
        })
        .filter((t) => t.name.length > 0);

      const peopleList = cleanTravelers.map((t) => t.name);
      const travelerAges: Record<string, number> = {};
      for (const t of cleanTravelers) {
        if (typeof t.age === 'number') {
          travelerAges[t.name] = t.age;
        }
      }

      const parsedBudget = Number(budgetGoalStr.replace(',', '.'));
      const budgetGoalGbp =
        budgetGoalStr.trim() !== '' &&
        Number.isFinite(parsedBudget) &&
        parsedBudget > 0
          ? Math.round(parsedBudget * 100) / 100
          : undefined;

      let initialChecklist: ChecklistItem[] | undefined;
      let initialSteps: TripStep[] | undefined;
      let initialGroceries: GroceryItem[] | undefined;

      if (prefillChecklist || prefillItinerary || prefillGroceries) {
        setSubmitStatus(
          isFr
            ? 'L’IA prépare vos suggestions personnalisées…'
            : 'AI is preparing your tailored suggestions…'
        );

        const balanceCriteriaDefs = [
          { key: 'culture', fr: 'Culture & Musées', en: 'Culture & Museums' },
          { key: 'gastronomie', fr: 'Gastronomie & Cafés', en: 'Food & Cafés' },
          { key: 'balade', fr: 'Balades & Quartiers', en: 'Walks & Neighborhoods' },
          { key: 'aventure', fr: 'Aventure & Nature', en: 'Adventure & Nature' },
          { key: 'shopping', fr: 'Shopping', en: 'Shopping' },
          { key: 'fete', fr: 'Fête & Vie nocturne', en: 'Nightlife & Party' },
          { key: 'detente', fr: 'Détente & Famille', en: 'Relax & Family' },
        ];
        const totalWeight = balanceCriteriaDefs.reduce(
          (sum, c) => sum + (balanceWeights[c.key] ?? 0),
          0
        );
        const tripBalance: Record<string, number> = {};
        const derivedInterests: string[] = [];
        for (const c of balanceCriteriaDefs) {
          const w = balanceWeights[c.key] ?? 0;
          const pct = totalWeight > 0 ? Math.round((w / totalWeight) * 100) : 0;
          const label = isFr ? c.fr : c.en;
          tripBalance[label] = pct;
          if (w > 0) derivedInterests.push(label);
        }

        const aiRes = await generateTripSetupRemote({
          language: lang,
          destination: finalDest,
          neighborhood: neighborhood.trim() || undefined,
          startDate,
          endDate: effectiveEndDate,
          dayIds: previewDays.map((d) => d.id),
          arrivalPeriod,
          departurePeriod,
          travelers: cleanTravelers,
          transportMode: transportChoice,
          accommodationType: accommodationChoice,
          interests: derivedInterests,
          tripBalance,
          pace,
          dietary,
          specialNeeds,
          freeNote: freeNote.trim() || undefined,
          tripCurrency,
          budgetGoal: budgetGoalGbp,
          standing,
          weatherSummary: weatherSummaryText || undefined,
          prefillChecklist,
          prefillItinerary,
          prefillGroceries,
        });

        if (prefillChecklist && aiRes.checklist.length > 0) {
          initialChecklist = aiRes.checklist
            .filter((item) => item && typeof item.label === 'string' && item.label.trim())
            .map((item, idx) => ({
              id: `chk-ai-${Date.now()}-${idx}`,
              label: item.label.trim(),
              category:
                item.category === 'papiers' ||
                item.category === 'reservations' ||
                item.category === 'bagages' ||
                item.category === 'enfants'
                  ? item.category
                  : 'bagages',
              checked: false,
            }));
        }

        if (prefillItinerary && aiRes.steps.length > 0) {
          const validDaySet = new Set(previewDays.map((d) => d.id));
          const rawSteps: TripStep[] = aiRes.steps
            .filter(
              (s) =>
                s &&
                typeof s.title === 'string' &&
                s.title.trim() &&
                validDaySet.has(s.dayId)
            )
            .map((s, idx) => {
              const status: BookingStatus =
                s.bookingStatus === 'a_reserver' ||
                s.bookingStatus === 'reserve' ||
                s.bookingStatus === 'sur_place' ||
                s.bookingStatus === 'entree_libre'
                  ? s.bookingStatus
                  : 'sur_place';
              return {
                id: `step-ai-${Date.now()}-${idx}`,
                dayId: s.dayId,
                order: idx,
                kind:
                  s.kind === 'repas' || s.kind === 'transport'
                    ? s.kind
                    : 'activite',
                timeStart:
                  typeof s.timeStart === 'string' && s.timeStart.trim()
                    ? s.timeStart.trim()
                    : '10h00',
                timeEnd:
                  typeof s.timeEnd === 'string' && s.timeEnd.trim()
                    ? s.timeEnd.trim()
                    : undefined,
                title: s.title.trim(),
                location:
                  typeof s.location === 'string' && s.location.trim()
                    ? s.location.trim()
                    : finalDest,
                description:
                  typeof s.description === 'string' && s.description.trim()
                    ? s.description.trim()
                    : '',
                ayaRating: 'Adapté',
                ayaNote: '',
                adamRating: 'Adapté',
                adamNote: '',
                minAge:
                  typeof s.minAge === 'number' && Number.isFinite(s.minAge)
                    ? s.minAge
                    : undefined,
                bookingStatus: status,
                done: false,
                costGbp:
                  typeof s.costGbp === 'number' &&
                  Number.isFinite(s.costGbp) &&
                  s.costGbp > 0
                    ? Math.round(s.costGbp * 100) / 100
                    : undefined,
              };
            });

          // Sort chronologically per day and assign sequential order
          const byDay = new Map<string, TripStep[]>();
          for (const st of rawSteps) {
            const arr = byDay.get(st.dayId) ?? [];
            arr.push(st);
            byDay.set(st.dayId, arr);
          }
          const ordered: TripStep[] = [];
          for (const d of previewDays) {
            const list = byDay.get(d.id) ?? [];
            list.sort(
              (a, b) =>
                parseStepStartMinutes(a.timeStart) -
                parseStepStartMinutes(b.timeStart)
            );
            list.forEach((st, idx) => ordered.push({ ...st, order: idx }));
          }
          initialSteps = ordered;
        }

        if (prefillGroceries && aiRes.groceries.length > 0) {
          initialGroceries = aiRes.groceries
            .filter((g) => g && typeof g.label === 'string' && g.label.trim())
            .map((g, idx) => {
              const cat: GroceryCategory =
                g.category === 'petit_dej' ||
                g.category === 'repas' ||
                g.category === 'gouter' ||
                g.category === 'boissons' ||
                g.category === 'maison'
                  ? g.category
                  : 'repas';
              return {
                id: `groc-ai-${Date.now()}-${idx}`,
                label: g.label.trim(),
                category: cat,
                checked: false,
              };
            });
        }
      }

      setSubmitStatus(
        isFr ? 'Création de votre carnet…' : 'Creating your trip…'
      );

      const transportLabels: Record<TransportChoice, string> = {
        avion: isFr ? 'Avion' : 'Flight',
        train: isFr ? 'Train' : 'Train',
        voiture: isFr ? 'Voiture' : 'Car',
        ferry: 'Ferry',
      };
      const accommodationLabels: Record<AccommodationChoice, string> = {
        appartement: isFr ? 'Appartement / Airbnb' : 'Apartment / Airbnb',
        hotel: isFr ? 'Hôtel' : 'Hotel',
        proches: isFr ? 'Chez des proches' : 'With family / friends',
        resort: 'Resort',
      };

      const initialTodos: TripTodoItem[] | undefined =
        importNextTripTodos && matchingNextTripTodos.items.length > 0
          ? matchingNextTripTodos.items.map((item, idx) => ({
              id: `todo-imp-${Date.now()}-${idx}`,
              kind: item.kind,
              status: 'todo',
              title: item.title,
              location: item.location,
              note: item.note,
              estimatedCost: item.estimatedCost,
              createdAt: new Date().toISOString(),
            }))
          : undefined;

      const res = await createNewTrip({
        title: finalTitle,
        destination: finalDest,
        neighborhood: neighborhood.trim() || undefined,
        startDate,
        endDate: effectiveEndDate,
        lat: geo?.lat ?? 48.8566,
        lng: geo?.lng ?? 2.3522,
        timezone: geo?.timezone ?? 'UTC',
        tripCurrency,
        homeCurrency,
        people: peopleList,
        travelerAges,
        budgetGoalGbp,
        transportSummary: `${transportLabels[transportChoice]}${logisticsNote.trim() ? ` · ${logisticsNote.trim()}` : ''}`,
        accommodationSummary: `${accommodationLabels[accommodationChoice]}${neighborhood.trim() ? ` · ${neighborhood.trim()}` : ''}`,
        prefillChecklist,
        initialChecklist,
        initialSteps,
        initialGroceries,
        initialFlights:
          selectedFlights.length > 0 ? selectedFlights : undefined,
        initialTodos,
      });

      if (!res.ok) {
        setErrorMsg(
          res.error ||
            (isFr
              ? 'Erreur lors de la création du voyage.'
              : 'Error creating trip.')
        );
        return;
      }

      onCreated?.();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isFr
            ? 'Erreur inattendue.'
            : 'Unexpected error.'
      );
    } finally {
      setSubmitting(false);
      setSubmitStatus('');
    }
  };

  const progressPct = Math.round((step / TOTAL_STEPS) * 100);
  const canSkipCurrent = step === 4 || step === 5 || step === 6 || step === 7;

  const balanceCriteria = [
    { key: 'culture', label: isFr ? 'Culture' : 'Culture', color: '#143B2B' },
    { key: 'gastronomie', label: isFr ? 'Gastronomie' : 'Food & Dining', color: '#B39258' },
    { key: 'balade', label: isFr ? 'Balade' : 'Walks', color: '#4E7D63' },
    { key: 'aventure', label: isFr ? 'Aventure' : 'Adventure', color: '#2F5D50' },
    { key: 'shopping', label: 'Shopping', color: '#8F6A4A' },
    { key: 'fete', label: isFr ? 'Fête' : 'Nightlife', color: '#7C2D36' },
    { key: 'detente', label: isFr ? 'Détente & Famille' : 'Relax & Family', color: '#7A8E84' },
  ] as const;

  const balancePresets: Array<{
    id: string;
    label: string;
    weights: Record<string, number>;
  }> = [
    {
      id: 'balanced',
      label: isFr ? 'Équilibré' : 'Balanced',
      weights: { culture: 3, gastronomie: 3, balade: 3, aventure: 2, shopping: 2, fete: 0, detente: 2 },
    },
    {
      id: 'culture_food',
      label: isFr ? 'Culture & Gastro' : 'Culture & Food',
      weights: { culture: 5, gastronomie: 4, balade: 3, aventure: 0, shopping: 1, fete: 0, detente: 1 },
    },
    {
      id: 'adventure',
      label: isFr ? 'Aventure & Balade' : 'Adventure & Walks',
      weights: { culture: 1, gastronomie: 2, balade: 4, aventure: 5, shopping: 0, fete: 1, detente: 2 },
    },
    {
      id: 'city_fun',
      label: isFr ? 'Shopping & Fête' : 'Shopping & Fun',
      weights: { culture: 1, gastronomie: 3, balade: 2, aventure: 0, shopping: 5, fete: 4, detente: 1 },
    },
  ];

  const totalBalanceWeight = balanceCriteria.reduce(
    (sum, c) => sum + (balanceWeights[c.key] ?? 0),
    0
  );

  const dietaryOptions = isFr
    ? ['Halal', 'Végétarien', 'Sans gluten', 'Adapté enfants', 'Cuisine locale']
    : ['Halal', 'Vegetarian', 'Gluten-free', 'Kid-friendly', 'Local cuisine'];

  const needsOptions = isFr
    ? ['Poussette', 'Mobilité réduite', 'Sieste après-midi', 'Dîner tôt']
    : ['Stroller', 'Reduced mobility', 'Afternoon nap', 'Early dinner'];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isFr ? 'Créer un voyage' : 'Create a trip'}
      style={
        viewportBox
          ? {
              top: `${viewportBox.offsetTop}px`,
              height: `${viewportBox.height}px`,
            }
          : undefined
      }
      className="fixed inset-x-0 top-0 z-50 flex h-[100dvh] items-stretch justify-center overflow-hidden bg-[#143B2B]/40 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-[#FAF8F4] shadow-2xl sm:h-auto sm:max-h-[88vh] sm:max-w-lg sm:rounded-3xl sm:border sm:border-[#ECE7DE]">
        {/* Header + progress bar */}
        <div className="shrink-0 border-b border-[#ECE7DE] bg-white px-5 pb-3.5 pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.15em] text-[#B39258]">
              {isFr ? `Étape ${step} / ${TOTAL_STEPS}` : `Step ${step} / ${TOTAL_STEPS}`}
            </span>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label={isFr ? 'Fermer' : 'Close'}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[#ECE7DE] text-[#5F7067] transition hover:text-[#143B2B] disabled:opacity-40"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-[#ECE7DE]">
            <div
              className="h-full rounded-full bg-[#143B2B] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Scrollable body */}
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5"
        >
          {submitting ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#143B2B] text-[#FAF8F4]">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
              <p className="font-editorial mt-4 text-[22px] text-[#143B2B]">
                {submitStatus ||
                  (isFr ? 'Création en cours…' : 'Creating your trip…')}
              </p>
              <p className="mt-1.5 max-w-xs text-[12.5px] font-light text-[#5F7067]">
                {isFr
                  ? 'Cela ne prend que quelques secondes.'
                  : 'This only takes a few seconds.'}
              </p>
            </div>
          ) : (
            <>
              {/* STEP 1: DESTINATION */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <MapPin className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Où partez-vous ?' : 'Where are you going?'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr
                      ? 'Destination & nom du voyage'
                      : 'Destination & trip name'}
                  </h2>

                  <div>
                    <label
                      htmlFor="wizard-dest-input"
                      className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]"
                    >
                      {isFr ? 'Destination *' : 'Destination *'}
                    </label>
                    <input
                      id="wizard-dest-input"
                      type="text"
                      value={destination}
                      onChange={(e) => {
                        setDestination(e.target.value);
                        setResolvedGeo(null);
                      }}
                      placeholder={
                        isFr
                          ? 'Ex. Rome, Tokyo, Marrakech, Londres…'
                          : 'e.g. Rome, Tokyo, Marrakech, London…'
                      }
                      className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[14px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="wizard-title-input"
                      className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]"
                    >
                      {isFr ? 'Nom du voyage (optionnel)' : 'Trip name (optional)'}
                    </label>
                    <input
                      id="wizard-title-input"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        destination.trim()
                          ? isFr
                            ? `${destination.trim()} en Famille`
                            : `${destination.trim()} Family Trip`
                          : isFr
                            ? 'Ex. Printemps à Rome'
                            : 'e.g. Spring in Rome'
                      }
                      className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[14px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="wizard-neighborhood-input"
                      className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]"
                    >
                      {isFr
                        ? 'Quartier ou zone de séjour (optionnel)'
                        : 'Neighborhood / area (optional)'}
                    </label>
                    <input
                      id="wizard-neighborhood-input"
                      type="text"
                      value={neighborhood}
                      onChange={(e) => setNeighborhood(e.target.value)}
                      placeholder={
                        isFr ? 'Ex. Trastevere, Mayfair, Shibuya…' : 'e.g. Trastevere, Mayfair…'
                      }
                      className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[13.5px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* STEP 2: DATES */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Calendar className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Quand ?' : 'When?'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr ? 'Dates du séjour' : 'Trip dates'}
                  </h2>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        {isFr ? 'Départ' : 'Start'}
                      </label>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          if (e.target.value > endDate) {
                            setEndDate(e.target.value);
                          }
                        }}
                        className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        {isFr ? 'Retour' : 'End'}
                      </label>
                      <input
                        type="date"
                        min={startDate}
                        value={effectiveEndDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />
                    </div>
                  </div>

                  <p className="inline-flex rounded-full bg-[#EEF5F1] px-3 py-1 text-[11.5px] font-medium text-[#143B2B]">
                    {previewDays.length}{' '}
                    {isFr
                      ? `jour${previewDays.length > 1 ? 's' : ''} · ${Math.max(0, previewDays.length - 1)} nuit${previewDays.length - 1 > 1 ? 's' : ''}`
                      : `day${previewDays.length > 1 ? 's' : ''} · ${Math.max(0, previewDays.length - 1)} night${previewDays.length - 1 > 1 ? 's' : ''}`}
                  </p>

                  <div className="space-y-3 pt-1">
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        {isFr
                          ? 'Arrivée jour 1 (optionnel)'
                          : 'Day 1 arrival (optional)'}
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            ['morning', isFr ? 'Matin' : 'Morning'],
                            ['afternoon', isFr ? 'Après-midi' : 'Afternoon'],
                            ['evening', isFr ? 'Soir' : 'Evening'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              setArrivalPeriod((p) => (p === val ? '' : val))
                            }
                            className={`rounded-xl border py-2 text-[12px] transition ${
                              arrivalPeriod === val
                                ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-white text-[#5F7067]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        {isFr
                          ? 'Départ dernier jour (optionnel)'
                          : 'Last day departure (optional)'}
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            ['morning', isFr ? 'Matin' : 'Morning'],
                            ['afternoon', isFr ? 'Après-midi' : 'Afternoon'],
                            ['evening', isFr ? 'Soir' : 'Evening'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              setDeparturePeriod((p) => (p === val ? '' : val))
                            }
                            className={`rounded-xl border py-2 text-[12px] transition ${
                              departurePeriod === val
                                ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-white text-[#5F7067]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: TRAVELERS */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Users className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Qui part ?' : 'Who is going?'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr ? 'Les voyageurs' : 'Travelers'}
                  </h2>
                  <p className="text-[12.5px] font-light text-[#5F7067]">
                    {isFr
                      ? 'Indiquer les âges permet d’adapter automatiquement les activités, la check-list et les courses.'
                      : 'Adding ages tailors activities, packing checklist, and groceries.'}
                  </p>

                  {travelers.length > 0 && (
                    <ul className="divide-y divide-[#F2EDE4] rounded-2xl border border-[#ECE7DE] bg-white px-3.5">
                      {travelers.map((tr) => (
                        <li
                          key={tr.id}
                          className="flex items-center justify-between gap-2 py-2.5"
                        >
                          <span className="text-[13.5px] font-normal text-[#143B2B]">
                            {tr.name}
                          </span>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              max="120"
                              value={tr.ageStr}
                              onChange={(e) =>
                                setTravelers((prev) =>
                                  prev.map((x) =>
                                    x.id === tr.id
                                      ? { ...x, ageStr: e.target.value }
                                      : x
                                  )
                                )
                              }
                              placeholder={isFr ? 'Âge' : 'Age'}
                              className="w-16 rounded-lg border border-[#ECE7DE] bg-[#FAF8F4] px-2 py-1 text-right text-[12px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setTravelers((prev) =>
                                  prev.filter((x) => x.id !== tr.id)
                                )
                              }
                              aria-label={isFr ? 'Retirer' : 'Remove'}
                              className="p-1 text-[#5F7067]/60 hover:text-[#7C2D36]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newTravelerName}
                      onChange={(e) => setNewTravelerName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTraveler();
                        }
                      }}
                      placeholder={isFr ? 'Prénom (ex. Aya)' : 'Name (e.g. Aya)'}
                      className="min-w-0 flex-1 rounded-xl border border-[#ECE7DE] bg-white px-3 py-2 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                    <input
                      type="number"
                      min="0"
                      max="120"
                      value={newTravelerAge}
                      onChange={(e) => setNewTravelerAge(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTraveler();
                        }
                      }}
                      placeholder={isFr ? 'Âge' : 'Age'}
                      className="w-20 rounded-xl border border-[#ECE7DE] bg-white px-2.5 py-2 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddTraveler}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#143B2B] text-[#FAF8F4]"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: TRANSPORT & ACCOMMODATION */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Plane className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Logistique' : 'Logistics'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr
                      ? 'Transport & hébergement'
                      : 'Transport & accommodation'}
                  </h2>

                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr ? 'Moyen de transport principal' : 'Main transport'}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['avion', isFr ? 'Avion' : 'Flight'],
                          ['train', 'Train'],
                          ['voiture', isFr ? 'Voiture' : 'Car'],
                          ['ferry', 'Ferry'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setTransportChoice(val)}
                          className={`rounded-xl border py-2.5 text-[12.5px] transition ${
                            transportChoice === val
                              ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                              : 'border-[#ECE7DE] bg-white text-[#143B2B]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {transportChoice === 'avion' && (
                    <div className="space-y-2.5 rounded-2xl border border-[#ECE7DE] bg-white p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                          <Search className="h-3.5 w-3.5 text-[#B39258]" />
                          <span>
                            {isFr
                              ? 'Rechercher vos vols (optionnel)'
                              : 'Find your flights (optional)'}
                          </span>
                        </span>
                      </div>

                      <input
                        type="text"
                        value={departureCity}
                        onChange={(e) => setDepartureCity(e.target.value)}
                        placeholder={
                          isFr
                            ? 'Ville de départ (ex. Casablanca, Paris…)'
                            : 'Departure city (e.g. Casablanca, Paris…)'
                        }
                        className="w-full rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-3 py-2 text-[12.5px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={flightSearching || !departureCity.trim()}
                          onClick={() => void handleWizardFlightSearch('outbound')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#143B2B]/25 bg-[#FAF8F4] py-2 text-[11.5px] font-medium text-[#143B2B] transition hover:border-[#143B2B] disabled:opacity-45"
                        >
                          {flightSearching && flightSearchDir === 'outbound' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Search className="h-3.5 w-3.5 text-[#B39258]" />
                          )}
                          <span>{isFr ? 'Vols aller' : 'Outbound flights'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={flightSearching || !departureCity.trim()}
                          onClick={() => void handleWizardFlightSearch('inbound')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#143B2B]/25 bg-[#FAF8F4] py-2 text-[11.5px] font-medium text-[#143B2B] transition hover:border-[#143B2B] disabled:opacity-45"
                        >
                          {flightSearching && flightSearchDir === 'inbound' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Search className="h-3.5 w-3.5 text-[#B39258]" />
                          )}
                          <span>{isFr ? 'Vols retour' : 'Return flights'}</span>
                        </button>
                      </div>

                      {flightSearchError && (
                        <p className="rounded-xl bg-[#FCF5F5] px-2.5 py-1.5 text-[11px] text-[#7C2D36]">
                          {flightSearchError}
                        </p>
                      )}

                      {flightSearchResults.length > 0 && (
                        <div className="max-h-44 space-y-1.5 overflow-y-auto pt-1">
                          {flightSearchResults.map((item) => (
                            <button
                              key={item.flightNumber}
                              type="button"
                              onClick={() => handleSelectWizardFlight(item)}
                              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-2 text-left transition hover:border-[#B39258] hover:bg-white"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[12px] font-semibold text-[#143B2B]">
                                  {item.flightNumber}{' '}
                                  {item.airline && (
                                    <span className="font-light text-[#5F7067]">
                                      · {item.airline}
                                    </span>
                                  )}
                                </p>
                                <p className="truncate text-[10.5px] font-light text-[#5F7067]">
                                  {item.from} → {item.to}
                                </p>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <p className="text-[11px] font-medium text-[#143B2B]">
                                  {item.departure || '—'} → {item.arrival || '—'}
                                </p>
                                <span className="text-[10px] font-medium text-[#8F7038]">
                                  {isFr ? 'Choisir' : 'Select'}
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      {selectedFlights.length > 0 && (
                        <div className="space-y-1.5 border-t border-[#F2EDE4] pt-2">
                          {selectedFlights.map((flt) => (
                            <div
                              key={flt.id}
                              className="flex items-center justify-between gap-2 rounded-xl bg-[#EEF5F1] px-2.5 py-1.5 text-[11.5px] text-[#143B2B]"
                            >
                              <span className="truncate">
                                <strong>
                                  {flt.direction === 'outbound'
                                    ? isFr
                                      ? 'Aller'
                                      : 'Out'
                                    : isFr
                                      ? 'Retour'
                                      : 'Back'}
                                  {' · '}
                                  {flt.flightNumber}
                                </strong>{' '}
                                ({flt.departure || '—'}→{flt.arrival || '—'})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedFlights((prev) =>
                                    prev.filter((f) => f.id !== flt.id)
                                  )
                                }
                                aria-label={isFr ? 'Retirer' : 'Remove'}
                                className="p-0.5 text-[#5F7067] hover:text-[#7C2D36]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr ? 'Type d’hébergement' : 'Accommodation type'}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['appartement', isFr ? 'Appartement / Airbnb' : 'Apartment / Airbnb'],
                          ['hotel', isFr ? 'Hôtel' : 'Hotel'],
                          ['proches', isFr ? 'Chez des proches' : 'Family / Friends'],
                          ['resort', 'Resort'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setAccommodationChoice(val)}
                          className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-[12px] transition ${
                            accommodationChoice === val
                              ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                              : 'border-[#ECE7DE] bg-white text-[#143B2B]'
                          }`}
                        >
                          <Home className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
                          <span className="truncate">{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr
                        ? 'Vol ou adresse (optionnel)'
                        : 'Flight or address (optional)'}
                    </label>
                    <input
                      type="text"
                      value={logisticsNote}
                      onChange={(e) => setLogisticsNote(e.target.value)}
                      placeholder={
                        isFr
                          ? 'Ex. Vol AT800, arrivée 14h…'
                          : 'e.g. Flight BA123, arriving 2pm…'
                      }
                      className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* STEP 5: TRIP BALANCE & PACE */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Compass className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Votre équilibre' : 'Your balance'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr ? 'Équilibre du voyage & rythme' : 'Trip balance & pace'}
                  </h2>

                  <div className="space-y-3">
                    {/* Quick balance presets */}
                    <div className="flex flex-wrap gap-1.5">
                      {balancePresets.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setBalanceWeights({ ...preset.weights })}
                          className="rounded-full border border-[#ECE7DE] bg-white px-2.5 py-1 text-[11px] font-normal text-[#5F7067] transition hover:border-[#B39258] hover:text-[#143B2B]"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    {/* Visual stacked balance bar */}
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#ECE7DE]">
                      {totalBalanceWeight > 0 &&
                        balanceCriteria.map((c) => {
                          const w = balanceWeights[c.key] ?? 0;
                          if (w <= 0) return null;
                          const pct = (w / totalBalanceWeight) * 100;
                          return (
                            <div
                              key={c.key}
                              title={`${c.label}: ${Math.round(pct)} %`}
                              className="h-full transition-all duration-200"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: c.color,
                              }}
                            />
                          );
                        })}
                    </div>

                    {/* Sliders per criterion */}
                    <div className="space-y-2.5 rounded-2xl border border-[#ECE7DE] bg-white px-3.5 py-3">
                      {balanceCriteria.map((c) => {
                        const val = balanceWeights[c.key] ?? 0;
                        const pct =
                          totalBalanceWeight > 0
                            ? Math.round((val / totalBalanceWeight) * 100)
                            : 0;
                        return (
                          <div key={c.key} className="space-y-1">
                            <div className="flex items-center justify-between text-[12px]">
                              <span className="flex items-center gap-2 font-normal text-[#143B2B]">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{
                                    backgroundColor: val > 0 ? c.color : '#D8D2C6',
                                  }}
                                />
                                <span className={val === 0 ? 'text-[#8A9690]' : ''}>
                                  {c.label}
                                </span>
                              </span>
                              <span
                                className={`tabular-nums text-[11.5px] ${
                                  val > 0
                                    ? 'font-medium text-[#143B2B]'
                                    : 'font-light text-[#9CA6A0]'
                                }`}
                              >
                                {pct} %
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={5}
                              step={1}
                              value={val}
                              aria-label={c.label}
                              onChange={(e) =>
                                setBalanceWeights((prev) => ({
                                  ...prev,
                                  [c.key]: Number(e.target.value),
                                }))
                              }
                              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#ECE7DE] accent-[#143B2B]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr ? 'Rythme souhaité' : 'Preferred pace'}
                    </p>
                    <div className="space-y-2">
                      {(
                        [
                          [
                            'relaxed',
                            isFr ? 'Tranquille' : 'Relaxed',
                            isFr
                              ? '1 à 2 temps forts par jour, beaucoup de liberté'
                              : '1–2 highlights per day, plenty of downtime',
                          ],
                          [
                            'balanced',
                            isFr ? 'Équilibré' : 'Balanced',
                            isFr
                              ? '2 à 3 temps forts par jour + bons restaurants'
                              : '2–3 highlights per day + great meals',
                          ],
                          [
                            'packed',
                            isFr ? 'Soutenu' : 'Packed',
                            isFr
                              ? 'Journées bien remplies pour ne rien manquer'
                              : 'Full days to see as much as possible',
                          ],
                        ] as const
                      ).map(([val, lbl, desc]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setPace(val)}
                          className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition ${
                            pace === val
                              ? 'border-[#143B2B] bg-[#EEF5F1]/70'
                              : 'border-[#ECE7DE] bg-white'
                          }`}
                        >
                          <div>
                            <p className="text-[13px] font-medium text-[#143B2B]">
                              {lbl}
                            </p>
                            <p className="text-[11.5px] font-light text-[#5F7067]">
                              {desc}
                            </p>
                          </div>
                          {pace === val && (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#143B2B] text-[#FAF8F4]">
                              <Check className="h-3 w-3 stroke-[2.5]" />
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 6: DIETARY & SPECIAL NEEDS */}
              {step === 6 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Sparkles className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Sur mesure' : 'Tailored'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr
                      ? 'Alimentation & contraintes'
                      : 'Dietary & practical needs'}
                  </h2>

                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr
                        ? 'Préférences alimentaires'
                        : 'Dietary preferences'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {dietaryOptions.map((opt) => {
                        const active = dietary.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => toggleChip(dietary, setDietary, opt)}
                            className={`rounded-full border px-3 py-1.5 text-[12px] transition ${
                              active
                                ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-white text-[#5F7067]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr ? 'Besoins particuliers' : 'Special needs'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {needsOptions.map((opt) => {
                        const active = specialNeeds.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              toggleChip(specialNeeds, setSpecialNeeds, opt)
                            }
                            className={`rounded-full border px-3 py-1.5 text-[12px] transition ${
                              active
                                ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                                : 'border-[#ECE7DE] bg-white text-[#5F7067]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr ? 'Note libre (optionnel)' : 'Extra note (optional)'}
                    </label>
                    <textarea
                      rows={2}
                      value={freeNote}
                      onChange={(e) => setFreeNote(e.target.value)}
                      placeholder={
                        isFr
                          ? 'Ex. Anniversaire le J3, allergies, envie particulière…'
                          : 'e.g. Birthday on Day 3, allergies, special wish…'
                      }
                      className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* STEP 7: BUDGET & CURRENCIES */}
              {step === 7 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Wallet className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Budget' : 'Budget'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr ? 'Budget & devises' : 'Budget & currencies'}
                  </h2>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        {isFr ? 'Devise du voyage' : 'Trip currency'}
                      </label>
                      <select
                        value={tripCurrency}
                        onChange={(e) =>
                          setTripCurrency(e.target.value as CurrencyCode)
                        }
                        className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      >
                        {CURRENCY_OPTIONS.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} · {c.symbol}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                        {isFr ? 'Devise maison' : 'Home currency'}
                      </label>
                      <select
                        value={homeCurrency}
                        onChange={(e) =>
                          setHomeCurrency(e.target.value as CurrencyCode)
                        }
                        className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3 py-2.5 text-[13px] text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                      >
                        {CURRENCY_OPTIONS.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} · {c.symbol}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr
                        ? `Budget global prévu (${getCurrencyChipLabel(tripCurrency)}) — optionnel`
                        : `Global trip budget (${getCurrencyChipLabel(tripCurrency)}) — optional`}
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={budgetGoalStr}
                      onChange={(e) => setBudgetGoalStr(e.target.value)}
                      placeholder="Ex. 2500"
                      className="w-full rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[14px] tabular-nums text-[#143B2B] focus:border-[#143B2B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#5F7067]">
                      {isFr ? 'Gamme souhaitée' : 'Standing'}
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['budget', isFr ? 'Économique' : 'Budget'],
                          ['comfort', isFr ? 'Confort' : 'Comfort'],
                          ['luxury', isFr ? 'Haut de gamme' : 'Luxury'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setStanding(val)}
                          className={`rounded-xl border py-2.5 text-[12px] transition ${
                            standing === val
                              ? 'border-[#143B2B] bg-[#143B2B] font-medium text-[#FAF8F4]'
                              : 'border-[#ECE7DE] bg-white text-[#143B2B]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 8: DESTINATION WEATHER */}
              {step === 8 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <CloudSun className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Aperçu météo' : 'Weather overview'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr
                      ? `Météo à ${resolvedGeo?.name || destination.trim()}`
                      : `Weather in ${resolvedGeo?.name || destination.trim()}`}
                  </h2>

                  {weatherLoading ? (
                    <div className="flex items-center gap-2.5 rounded-2xl border border-[#ECE7DE] bg-white px-4 py-6 text-[13px] text-[#5F7067]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#B39258]" />
                      <span>
                        {isFr
                          ? 'Récupération de la météo de votre séjour…'
                          : 'Fetching weather for your dates…'}
                      </span>
                    </div>
                  ) : weatherDays.length > 0 ? (
                    <>
                      <div className="rounded-2xl border border-[#ECE7DE] bg-white p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-[#143B2B]">
                            {Math.min(...weatherDays.map((w) => w.minC))}°C /{' '}
                            {Math.max(...weatherDays.map((w) => w.maxC))}°C
                          </span>
                          <span className="rounded-full border border-[#ECE7DE] bg-[#FAF8F4] px-2.5 py-0.5 text-[10px] text-[#5F7067]">
                            {(() => {
                              const hasForecast = weatherDays.some((w) => w.isForecast);
                              const hasNormal = weatherDays.some((w) => !w.isForecast);
                              if (hasForecast && hasNormal) {
                                return isFr
                                  ? 'Prévisions + Normales'
                                  : 'Forecast + Normals';
                              }
                              if (hasForecast) {
                                return isFr ? 'Prévisions' : 'Forecast';
                              }
                              return isFr
                                ? 'Normales de saison'
                                : 'Seasonal averages';
                            })()}
                          </span>
                        </div>
                        {weatherAdvice && (
                          <p className="mt-2 text-[12.5px] font-light leading-relaxed text-[#5F7067]">
                            {weatherAdvice}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {weatherDays.map((w, idx) => (
                          <div
                            key={w.dayId}
                            className="flex items-center justify-between gap-1.5 rounded-xl border border-[#ECE7DE] bg-white px-2.5 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <WeatherIcon
                                kind={w.kind}
                                className="h-3.5 w-3.5 shrink-0 text-[#B39258]"
                              />
                              <div className="min-w-0">
                                <p className="text-[10.5px] font-medium text-[#8F7038]">
                                  {isFr ? 'J' : 'D'}
                                  {idx + 1} · {w.dayId.slice(8, 10)}/{w.dayId.slice(5, 7)}
                                </p>
                                <p className="truncate text-[10px] font-light text-[#5F7067]">
                                  {getWeatherConditionLabel(w.kind, lang)}
                                  {!w.isForecast && (
                                    <span className="ml-1 text-[9px] text-[#8A9690]">
                                      · {isFr ? 'Normale' : 'Normal'}
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <p className="text-[11px] font-medium text-[#143B2B]">
                                {w.minC}°/{w.maxC}°
                              </p>
                              <p className="inline-flex items-center gap-0.5 text-[9.5px] text-[#5F7067]">
                                <Droplet className="h-2.5 w-2.5 text-[#B39258]" />
                                {w.rainPct}%
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="rounded-2xl border border-[#ECE7DE] bg-white p-4 text-[12.5px] font-light text-[#5F7067]">
                      {isFr
                        ? 'Météo indisponible pour le moment, elle se chargera dès l’ouverture du voyage.'
                        : 'Weather unavailable right now; it will load once the trip opens.'}
                    </p>
                  )}
                </div>
              )}

              {/* STEP 9: AI PRE-FILL & VALIDATION */}
              {step === 9 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-[#B39258]">
                    <Sparkles className="h-4 w-4 stroke-[1.6]" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      {isFr ? 'Dernière étape' : 'Final step'}
                    </span>
                  </div>
                  <h2 className="font-editorial text-[26px] font-normal leading-tight text-[#143B2B]">
                    {isFr
                      ? 'Suggestions personnalisées'
                      : 'Personalized suggestions'}
                  </h2>

                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          id: 'prefill-checklist',
                          icon: Check,
                          title: isFr
                            ? 'Pré-remplir la check-list pré-départ avec des suggestions'
                            : 'Pre-fill pre-departure checklist with suggestions',
                          desc: isFr
                            ? 'Adaptée à la météo, au transport et aux voyageurs.'
                            : 'Tailored to weather, transport, and travelers.',
                          value: prefillChecklist,
                          setValue: setPrefillChecklist,
                        },
                        {
                          id: 'prefill-itinerary',
                          icon: Compass,
                          title: isFr
                            ? 'Pré-remplir un programme avec activités et restaurants'
                            : 'Pre-fill an itinerary with suggested activities & restaurants',
                          desc: isFr
                            ? 'Placé directement jour par jour dans le Planning (modifiable).'
                            : 'Added directly day by day in Planning (editable).',
                          value: prefillItinerary,
                          setValue: setPrefillItinerary,
                        },
                        {
                          id: 'prefill-groceries',
                          icon: ShoppingCart,
                          title: isFr
                            ? 'Pré-remplir la liste de courses avec des suggestions'
                            : 'Pre-fill grocery list with suggestions',
                          desc: isFr
                            ? 'Dans la section dédiée « Liste de courses » (onglet Infos).'
                            : 'In the dedicated "Grocery list" section (Infos tab).',
                          value: prefillGroceries,
                          setValue: setPrefillGroceries,
                        },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl border border-[#ECE7DE] bg-white p-3.5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-2.5">
                              <Icon className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
                              <div>
                                <p className="text-[13px] font-medium leading-snug text-[#143B2B]">
                                  {item.title}
                                </p>
                                <p className="mt-0.5 text-[11.5px] font-light text-[#5F7067]">
                                  {item.desc}
                                </p>
                              </div>
                            </div>
                          </div>
                          <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl bg-[#FAF8F4] p-1">
                            <button
                              type="button"
                              id={`${item.id}-yes`}
                              onClick={() => item.setValue(true)}
                              className={`rounded-lg py-1.5 text-[12px] transition ${
                                item.value
                                  ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                                  : 'text-[#5F7067]'
                              }`}
                            >
                              {isFr ? 'Oui' : 'Yes'}
                            </button>
                            <button
                              type="button"
                              id={`${item.id}-no`}
                              onClick={() => item.setValue(false)}
                              className={`rounded-lg py-1.5 text-[12px] transition ${
                                !item.value
                                  ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                                  : 'text-[#5F7067]'
                              }`}
                            >
                              {isFr ? 'Non' : 'No'}
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {matchingNextTripTodos.items.length > 0 && (
                      <div className="rounded-2xl border border-[#E5DEC9] bg-[#F8F3E9]/70 p-3.5">
                        <div className="flex items-start gap-2.5">
                          <Bookmark className="mt-0.5 h-4 w-4 shrink-0 stroke-[1.6] text-[#B39258]" />
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium leading-snug text-[#143B2B]">
                              {isFr
                                ? `Importer vos ${matchingNextTripTodos.items.length} envies « Prochain voyage »`
                                : `Import your ${matchingNextTripTodos.items.length} "Next trip" ideas`}
                            </p>
                            <p className="mt-0.5 text-[11.5px] font-light text-[#5F7067]">
                              {matchingNextTripTodos.items
                                .slice(0, 3)
                                .map((it) => it.title)
                                .join(' · ')}
                              {matchingNextTripTodos.items.length > 3
                                ? ` +${matchingNextTripTodos.items.length - 3}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl bg-white/80 p-1">
                          <button
                            type="button"
                            onClick={() => setImportNextTripTodos(true)}
                            className={`rounded-lg py-1.5 text-[12px] transition ${
                              importNextTripTodos
                                ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                                : 'text-[#5F7067]'
                            }`}
                          >
                            {isFr ? 'Oui' : 'Yes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setImportNextTripTodos(false)}
                            className={`rounded-lg py-1.5 text-[12px] transition ${
                              !importNextTripTodos
                                ? 'bg-[#143B2B] font-medium text-[#FAF8F4]'
                                : 'text-[#5F7067]'
                            }`}
                          >
                            {isFr ? 'Non' : 'No'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Compact summary */}
                  <div className="rounded-2xl border border-[#ECE7DE] bg-[#FAF8F4] px-3.5 py-2.5 text-[12px] font-light text-[#5F7067]">
                    <p className="font-medium text-[#143B2B]">
                      {title.trim() ||
                        `${resolvedGeo?.name || destination.trim()} ${isFr ? 'en Famille' : 'Family Trip'}`}
                    </p>
                    <p className="mt-0.5">
                      {previewDays.length} {isFr ? 'jours' : 'days'} ·{' '}
                      {travelers.length > 0
                        ? travelers.map((t) => t.name).join(', ')
                        : isFr
                          ? 'Famille'
                          : 'Family'}{' '}
                      · {tripCurrency}
                      {budgetGoalStr.trim()
                        ? ` (${budgetGoalStr.trim()} ${tripCurrency})`
                        : ''}
                    </p>
                  </div>
                </div>
              )}

              {errorMsg && (
                <p className="mt-4 rounded-xl bg-[#FCF5F5] px-3 py-2 text-[12px] text-[#7C2D36]">
                  {errorMsg}
                </p>
              )}
            </>
          )}
        </div>

        {/* Sticky footer actions */}
        {!submitting && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#ECE7DE] bg-white px-5 py-3.5">
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[12.5px] font-normal text-[#5F7067] transition hover:text-[#143B2B]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{isFr ? 'Précédent' : 'Back'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#ECE7DE] bg-white px-3.5 py-2.5 text-[12.5px] font-normal text-[#5F7067]"
              >
                {isFr ? 'Annuler' : 'Cancel'}
              </button>
            )}

            <div className="flex items-center gap-2">
              {canSkipCurrent && (
                <button
                  type="button"
                  onClick={() => void handleNext()}
                  className="rounded-xl px-3 py-2.5 text-[12px] font-light text-[#5F7067] hover:text-[#143B2B]"
                >
                  {isFr ? 'Passer' : 'Skip'}
                </button>
              )}

              {step < TOTAL_STEPS ? (
                <button
                  type="button"
                  id="wizard-next-btn"
                  disabled={geoLoading}
                  onClick={() => void handleNext()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-4 py-2.5 text-[12.5px] font-medium text-[#FAF8F4] transition disabled:opacity-50"
                >
                  <span>
                    {geoLoading
                      ? isFr
                        ? 'Recherche…'
                        : 'Looking up…'
                      : isFr
                        ? 'Suivant'
                        : 'Next'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  id="wizard-create-btn"
                  onClick={() => void handleFinalCreate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#143B2B] px-5 py-2.5 text-[12.5px] font-medium text-[#FAF8F4]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#D7BD8A]" />
                  <span>{isFr ? 'Créer le voyage' : 'Create trip'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
