import type { KidCompatibility, Language, TripStep } from '../types/trip';

export interface TravelerProfile {
  name: string;
  age?: number;
}

export interface TravelerCompatibility {
  name: string;
  age?: number;
  rating: KidCompatibility;
  note: string;
  isAuto: boolean;
  belowMinAge?: boolean;
}

const GROUP_LABELS = new Set(['famille', 'family', 'groupe', 'group', 'tous', 'all']);

export function isGroupLabel(name: string): boolean {
  return GROUP_LABELS.has(name.trim().toLowerCase());
}

export function getTravelersWithAges(
  people: string[],
  travelerAges?: Record<string, number>
): TravelerProfile[] {
  return people.map((name) => {
    const raw = travelerAges?.[name];
    const age =
      typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 120
        ? Math.floor(raw)
        : undefined;
    return { name, age };
  });
}

export function getAgedTravelers(
  people: string[],
  travelerAges?: Record<string, number>
): Array<{ name: string; age: number }> {
  return getTravelersWithAges(people, travelerAges).filter(
    (t): t is { name: string; age: number } => typeof t.age === 'number'
  );
}

export function getYoungestTravelerAge(
  people: string[],
  travelerAges?: Record<string, number>
): number | undefined {
  const aged = getAgedTravelers(people, travelerAges);
  if (aged.length === 0) return undefined;
  return Math.min(...aged.map((t) => t.age));
}

export function formatTravelersForAi(
  people: string[],
  travelerAges: Record<string, number> | undefined,
  lang: Language
): string[] {
  return getTravelersWithAges(people, travelerAges).map((t) => {
    if (typeof t.age === 'number') {
      return lang === 'fr' ? `${t.name} (${t.age} ans)` : `${t.name} (${t.age} yo)`;
    }
    return t.name;
  });
}

function parseStartHour(timeStart?: string): number | null {
  if (!timeStart) return null;
  const match = timeStart.match(/(\d{1,2})\s*[h:]/i);
  if (!match) return null;
  const h = Number(match[1]);
  return Number.isFinite(h) ? h : null;
}

const KID_FAVORITE_RE =
  /\b(parc|park|zoo|aquarium|plage|beach|jeux|playground|man[eè]ge|disney|legoland|ferme|farm|glace|ice cream|bateau|boat|piscine|pool|toboggan|science|dinosaure|dinosaur|jouet|toy|hamleys|carrousel|carousel|cirque|circus)\b/i;

const CULTURAL_RE =
  /\b(mus[eé]e|museum|galerie|gallery|cath[eé]drale|cathedral|abbaye|abbey|palais|palace|ch[aâ]teau|castle|monument|op[eé]ra|opera|th[eé][aâ]tre|theater|theatre|concert|exposition|exhibition|architecture|quartier|balade|shopping|march[eé]|market|souk|m[eé]dina|medina)\b/i;

const ADULT_ONLY_RE =
  /\b(bar [aà] vin|wine tasting|d[eé]gustation|cocktail|nightclub|bo[iî]te de nuit|rooftop bar|casino|speakeasy)\b/i;

const TEEN_PLUS_RE =
  /\b(spa|hammam|massage|escape game|escape room|randonn[eé]e|trek|hike|via ferrata|kayak|quad|buggy)\b/i;

function computeAutoForAge(
  step: TripStep,
  age: number,
  lang: Language
): { rating: KidCompatibility; note: string; belowMinAge?: boolean } {
  const text = `${step.title} ${step.description ?? ''} ${step.location ?? ''}`;
  const isMeal = step.kind === 'repas';
  const startHour = parseStartHour(step.timeStart);

  // 1. Explicit minimum age set on the step
  if (typeof step.minAge === 'number' && step.minAge > 0) {
    if (age < step.minAge) {
      return {
        rating: 'Calme',
        belowMinAge: true,
        note:
          lang === 'fr'
            ? `Recommandé dès ${step.minAge} ans (${age} ans actuellement).`
            : `Recommended from age ${step.minAge} (currently ${age}).`,
      };
    }
    if (age >= step.minAge + 2) {
      return {
        rating: 'Top',
        note:
          lang === 'fr'
            ? `Idéal à ${age} ans (dès ${step.minAge} ans).`
            : `Ideal at age ${age} (from age ${step.minAge}).`,
      };
    }
    return {
      rating: 'Adapté',
      note:
        lang === 'fr'
          ? `Compatible à ${age} ans (âge min. ${step.minAge} ans).`
          : `Suitable at age ${age} (min. age ${step.minAge}).`,
    };
  }

  // 2. Adult-oriented venues
  if (ADULT_ONLY_RE.test(text)) {
    if (age < 18) {
      return {
        rating: 'Calme',
        belowMinAge: true,
        note:
          lang === 'fr'
            ? `Plutôt réservé aux adultes (${age} ans).`
            : `Mainly suited for adults (age ${age}).`,
      };
    }
    return {
      rating: 'Top',
      note:
        lang === 'fr'
          ? `Parfait pour les adultes.`
          : `Great for adults.`,
    };
  }

  // 3. Meals
  if (isMeal) {
    if (age <= 5 && startHour !== null && startHour >= 20) {
      return {
        rating: 'Calme',
        note:
          lang === 'fr'
            ? `Dîner tardif pour ${age} ans — prévoir une collation avant.`
            : `Late dinner for age ${age} — bring a snack beforehand.`,
      };
    }
    if (age <= 10) {
      return {
        rating: 'Adapté',
        note:
          lang === 'fr'
            ? `Pause repas conviviale adaptée à ${age} ans.`
            : `Family-friendly meal break suited for age ${age}.`,
      };
    }
    return {
      rating: 'Top',
      note:
        lang === 'fr'
          ? `Pause gourmande adaptée à ${age} ans.`
          : `Enjoyable meal stop suited for age ${age}.`,
    };
  }

  // 4. Kid-favorite activities or explicit top_4_ans tag
  if (step.tags?.includes('top_4_ans') || KID_FAVORITE_RE.test(text)) {
    if (age <= 12) {
      return {
        rating: 'Top',
        note:
          lang === 'fr'
            ? `Activité ludique idéale à ${age} ans.`
            : `Fun, engaging activity ideal for age ${age}.`,
      };
    }
    return {
      rating: 'Adapté',
      note:
        lang === 'fr'
          ? `Sortie familiale agréable à ${age} ans.`
          : `Enjoyable family outing for age ${age}.`,
    };
  }

  // 5. Teen / active / wellness activities
  if (TEEN_PLUS_RE.test(text)) {
    if (age < 8) {
      return {
        rating: 'Calme',
        belowMinAge: true,
        note:
          lang === 'fr'
            ? `Activité intense ou peu adaptée à ${age} ans.`
            : `May be intense or less suited for age ${age}.`,
      };
    }
    if (age < 13) {
      return {
        rating: 'Adapté',
        note:
          lang === 'fr'
            ? `Accessible à ${age} ans avec un rythme adapté.`
            : `Accessible at age ${age} with an adapted pace.`,
      };
    }
    return {
      rating: 'Top',
      note:
        lang === 'fr'
          ? `Parfaitement adapté à ${age} ans.`
          : `Great match for age ${age}.`,
    };
  }

  // 6. Cultural / walking / sightseeing
  if (CULTURAL_RE.test(text)) {
    if (age <= 4) {
      return {
        rating: 'Calme',
        note:
          lang === 'fr'
            ? `Visite calme — prévoir pauses ou poussette à ${age} ans.`
            : `Calm visit — plan short breaks or a stroller at age ${age}.`,
      };
    }
    if (age <= 10) {
      return {
        rating: 'Adapté',
        note:
          lang === 'fr'
            ? `Découverte intéressante à ${age} ans.`
            : `Engaging discovery at age ${age}.`,
      };
    }
    return {
      rating: 'Top',
      note:
        lang === 'fr'
          ? `Visite culturelle idéale à ${age} ans.`
          : `Ideal cultural visit at age ${age}.`,
    };
  }

  // 7. Generic fallback based on age
  if (age <= 3) {
    return {
      rating: 'Calme',
      note:
        lang === 'fr'
          ? `Prévoir un rythme doux adapté à ${age} ans.`
          : `Keep a gentle pace suited for age ${age}.`,
    };
  }
  if (age <= 11) {
    return {
      rating: 'Adapté',
      note:
        lang === 'fr'
          ? `Compatible pour un enfant de ${age} ans.`
          : `Suitable for a ${age}-year-old.`,
    };
  }
  return {
    rating: 'Top',
    note:
      lang === 'fr'
        ? `Adapté à ${age} ans.`
        : `Well suited for age ${age}.`,
  };
}

/**
 * Computes per-traveler compatibility for a Planning step.
 * - Uses travelers with an age defined in the trip's traveler list.
 * - Respects manual overrides stored in step.travelerRatings / step.travelerNotes.
 * - Preserves handcrafted Aya / Adam notes on the default London trip.
 * - Never fabricates Aya/Adam on custom trips where they aren't travelers.
 */
export function computeStepCompatibility(
  step: TripStep,
  people: string[],
  travelerAges: Record<string, number> | undefined,
  isLondonDefault: boolean | undefined,
  lang: Language
): TravelerCompatibility[] {
  if (step.kind === 'transport') return [];

  const aged = getAgedTravelers(people, travelerAges);
  if (aged.length === 0) return [];

  // Prioritize children/youth (< 18) when both adults and children have ages,
  // unless an explicit minAge or adult-only check applies, so cards stay clean and scannable.
  const kids = aged.filter((t) => t.age < 18);
  const targets = kids.length > 0 ? kids : aged;

  return targets.map(({ name, age }) => {
    const manualRating = step.travelerRatings?.[name];
    const manualNote = step.travelerNotes?.[name];
    if (manualRating) {
      const auto = computeAutoForAge(step, age, lang);
      return {
        name,
        age,
        rating: manualRating,
        note: manualNote?.trim() || auto.note,
        isAuto: false,
        belowMinAge:
          typeof step.minAge === 'number' && step.minAge > 0 && age < step.minAge,
      };
    }

    // Preserve rich handcrafted notes for Aya & Adam on London default trip
    if (isLondonDefault) {
      const lower = name.trim().toLowerCase();
      if (lower === 'aya' && step.ayaNote && typeof step.minAge !== 'number') {
        return {
          name,
          age,
          rating: step.ayaRating,
          note: step.ayaNote,
          isAuto: false,
        };
      }
      if (lower === 'adam' && step.adamNote && typeof step.minAge !== 'number') {
        return {
          name,
          age,
          rating: step.adamRating,
          note: step.adamNote,
          isAuto: false,
        };
      }
    }

    const auto = computeAutoForAge(step, age, lang);
    return {
      name,
      age,
      rating: auto.rating,
      note: manualNote?.trim() || auto.note,
      isAuto: true,
      belowMinAge: auto.belowMinAge,
    };
  });
}
