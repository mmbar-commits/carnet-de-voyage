import type { Language, TransportMode } from '../types/trip';

export type { TransportMode };

export interface TransportModeOption {
  id: TransportMode;
  labelFr: string;
  labelEn: string;
}

export const TRANSPORT_MODES: TransportModeOption[] = [
  { id: 'avion', labelFr: 'Avion', labelEn: 'Flight' },
  { id: 'train', labelFr: 'Train', labelEn: 'Train' },
  { id: 'metro', labelFr: 'Métro', labelEn: 'Metro' },
  { id: 'voiture', labelFr: 'Voiture', labelEn: 'Car' },
  { id: 'taxi', labelFr: 'Taxi / VTC', labelEn: 'Taxi / Ride' },
  { id: 'bus', labelFr: 'Bus / Car', labelEn: 'Bus / Coach' },
  { id: 'ferry', labelFr: 'Bateau', labelEn: 'Ferry' },
  { id: 'marche', labelFr: 'À pied', labelEn: 'Walk' },
  { id: 'autre', labelFr: 'Autre', labelEn: 'Other' },
];

const TRANSPORT_MODE_MAP: Record<TransportMode, TransportModeOption> =
  Object.fromEntries(
    TRANSPORT_MODES.map((mode) => [mode.id, mode])
  ) as Record<TransportMode, TransportModeOption>;

export function isValidTransportMode(value: unknown): value is TransportMode {
  return typeof value === 'string' && value in TRANSPORT_MODE_MAP;
}

export function getTransportModeLabel(
  mode: TransportMode,
  lang: Language
): string {
  const option = TRANSPORT_MODE_MAP[mode] ?? TRANSPORT_MODE_MAP.autre;
  return lang === 'fr' ? option.labelFr : option.labelEn;
}

export const DEFAULT_ACCESS_MODE_ORDER: TransportMode[] = [
  'marche',
  'metro',
  'bus',
  'taxi',
  'voiture',
  'train',
  'ferry',
  'avion',
  'autre',
];

const RECENT_MODES_STORAGE_KEY = 'carnet-recent-transport-modes-v1';

export function getRecentTransportModes(): TransportMode[] {
  if (typeof window === 'undefined') return [...DEFAULT_ACCESS_MODE_ORDER];
  try {
    const raw = window.localStorage.getItem(RECENT_MODES_STORAGE_KEY);
    if (!raw) return [...DEFAULT_ACCESS_MODE_ORDER];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_ACCESS_MODE_ORDER];
    const valid = parsed.filter((m): m is TransportMode => isValidTransportMode(m));
    return Array.from(new Set([...valid, ...DEFAULT_ACCESS_MODE_ORDER]));
  } catch {
    return [...DEFAULT_ACCESS_MODE_ORDER];
  }
}

export function recordRecentTransportMode(mode: TransportMode): TransportMode[] {
  const current = getRecentTransportModes();
  const next: TransportMode[] = [mode, ...current.filter((m) => m !== mode)];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_MODES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function matchTransportModeLabel(raw: string): TransportMode | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  for (const opt of TRANSPORT_MODES) {
    if (
      opt.labelFr.toLowerCase() === normalized ||
      opt.labelEn.toLowerCase() === normalized ||
      opt.id === normalized
    ) {
      return opt.id;
    }
  }
  return null;
}
