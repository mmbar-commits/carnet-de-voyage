import type { Language } from '../types/trip';
import { isGroupLabel } from './compatibility';

export interface PeopleAssignable {
  person?: string;
  people?: string[];
  forAll?: boolean;
}

/**
 * Returns individual traveler names (excluding generic group buckets like "Famille"),
 * falling back to the raw list if no individual names exist.
 */
export function getIndividualTravelers(allPeople: string[]): string[] {
  const individuals = allPeople.filter((p) => !isGroupLabel(p));
  return individuals.length > 0 ? individuals : allPeople;
}

/**
 * Normalizes legacy `person` and modern `people`/`forAll` fields.
 */
export function resolveExpensePeople(item: PeopleAssignable): {
  forAll: boolean;
  people: string[];
} {
  if (item.forAll) {
    return { forAll: true, people: [] };
  }
  if (Array.isArray(item.people) && item.people.length > 0) {
    const clean = item.people.map((p) => p.trim()).filter(Boolean);
    if (clean.length > 0) {
      return { forAll: false, people: clean };
    }
  }
  if (item.person && item.person.trim()) {
    const trimmed = item.person.trim();
    if (trimmed === '__ALL__' || trimmed.toLowerCase() === 'tous' || trimmed.toLowerCase() === 'everyone') {
      return { forAll: true, people: [] };
    }
    return { forAll: false, people: [trimmed] };
  }
  return { forAll: false, people: [] };
}

/**
 * Human-readable badge label for an expense's assigned travelers.
 */
export function formatExpensePeopleLabel(
  item: PeopleAssignable,
  lang: Language
): string | undefined {
  const resolved = resolveExpensePeople(item);
  if (resolved.forAll) {
    return lang === 'fr' ? 'Tous' : 'Everyone';
  }
  if (resolved.people.length === 0) return undefined;
  return resolved.people.join(', ');
}
