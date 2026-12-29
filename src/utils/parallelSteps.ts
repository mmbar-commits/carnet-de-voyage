import type { TripStep } from '../types/trip';

export interface SubgroupColorTheme {
  hex: string;
  softBg: string;
  textHex: string;
  borderClass: string;
  badgeBgClass: string;
  badgeTextClass: string;
}

export const SUBGROUP_COLORS: SubgroupColorTheme[] = [
  {
    hex: '#143B2B',
    softBg: '#EEF5F1',
    textHex: '#143B2B',
    borderClass: 'border-l-[#143B2B]',
    badgeBgClass: 'bg-[#143B2B]',
    badgeTextClass: 'text-[#143B2B]',
  },
  {
    hex: '#B39258',
    softBg: '#F8F3E9',
    textHex: '#8F7038',
    borderClass: 'border-l-[#B39258]',
    badgeBgClass: 'bg-[#B39258]',
    badgeTextClass: 'text-[#8F7038]',
  },
  {
    hex: '#7C2D36',
    softBg: '#FCF5F5',
    textHex: '#7C2D36',
    borderClass: 'border-l-[#7C2D36]',
    badgeBgClass: 'bg-[#7C2D36]',
    badgeTextClass: 'text-[#7C2D36]',
  },
  {
    hex: '#2F6F55',
    softBg: '#EDF5F2',
    textHex: '#2F6F55',
    borderClass: 'border-l-[#2F6F55]',
    badgeBgClass: 'bg-[#2F6F55]',
    badgeTextClass: 'text-[#2F6F55]',
  },
];

export function getSubgroupColor(index: number): SubgroupColorTheme {
  return SUBGROUP_COLORS[index % SUBGROUP_COLORS.length];
}

export function parseTimeToMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const cleaned = timeStr.trim().toLowerCase();
  const match = cleaned.match(/^(\d{1,2})\s*[:h]\s*(\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = match[2] ? Number(match[2]) : 0;
  if (Number.isNaN(hours) || Number.isNaN(mins) || hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return null;
  }
  return hours * 60 + mins;
}

export function getStepInterval(step: TripStep): { start: number; end: number } | null {
  const start = parseTimeToMinutes(step.timeStart);
  if (start === null) return null;
  const parsedEnd = parseTimeToMinutes(step.timeEnd);
  const end = parsedEnd !== null && parsedEnd > start ? parsedEnd : start + 60;
  return { start, end };
}

function isGenericGroupName(name: string): boolean {
  const norm = name.trim().toLowerCase();
  return norm === 'famille' || norm === 'tous' || norm === 'everyone' || norm === 'all';
}

export function getEffectiveParticipants(
  step: TripStep,
  allTravelers: string[] = []
): string[] | null {
  const raw = (step.participants ?? [])
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !isGenericGroupName(p));
  if (raw.length === 0) return null;

  const unique = Array.from(new Set(raw));
  const realTravelers = allTravelers
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !isGenericGroupName(p));

  // If the selected participants cover every traveler, treat as a shared (everyone) step
  if (
    realTravelers.length > 1 &&
    realTravelers.every((t) =>
      unique.some((u) => u.toLowerCase() === t.toLowerCase())
    )
  ) {
    return null;
  }

  return unique;
}

export function makeParticipantsKey(participants: string[]): string {
  return [...participants]
    .map((p) => p.trim().toLowerCase())
    .sort()
    .join('|');
}

export function getPersonInitials(name: string, allNames: string[] = []): string {
  const clean = name.trim();
  if (!clean) return '?';
  const first = clean.charAt(0).toUpperCase();
  const hasCollision = allNames.some((other) => {
    const o = other.trim();
    return o.toLowerCase() !== clean.toLowerCase() && o.charAt(0).toUpperCase() === first;
  });
  if (hasCollision && clean.length >= 2) {
    return first + clean.charAt(1).toLowerCase();
  }
  return first;
}

export function formatParticipantsShort(
  participants: string[],
  allNames: string[] = []
): string {
  return participants.map((p) => getPersonInitials(p, allNames)).join('·');
}

export interface ParallelSubgroup {
  key: string;
  label: string;
  shortLabel: string;
  participants: string[];
  colorIndex: number;
  steps: TripStep[];
}

export type TimelineBlock =
  | { kind: 'single'; step: TripStep }
  | { kind: 'parallel'; groups: ParallelSubgroup[] };

/**
 * Groups chronologically sorted day steps into full-width single rows and
 * automatic side-by-side parallel blocks whenever 2+ distinct participant
 * subgroups have overlapping time intervals.
 */
export function groupDayStepsForTimeline(
  steps: TripStep[],
  allTravelers: string[] = []
): TimelineBlock[] {
  if (steps.length === 0) return [];

  const blocks: TimelineBlock[] = [];
  const globalGroupColorMap = new Map<string, number>();

  const getColorIdxForKey = (key: string): number => {
    const existing = globalGroupColorMap.get(key);
    if (existing !== undefined) return existing;
    const next = globalGroupColorMap.size;
    globalGroupColorMap.set(key, next);
    return next;
  };

  let i = 0;
  while (i < steps.length) {
    const current = steps[i];
    const currentParticipants = getEffectiveParticipants(current, allTravelers);
    const currentInterval = getStepInterval(current);

    if (!currentParticipants || !currentInterval) {
      blocks.push({ kind: 'single', step: current });
      i += 1;
      continue;
    }

    // Try to form a cluster of overlapping subgroup steps
    const cluster: Array<{ step: TripStep; participants: string[]; key: string }> = [
      {
        step: current,
        participants: currentParticipants,
        key: makeParticipantsKey(currentParticipants),
      },
    ];
    let clusterEnd = currentInterval.end;
    let j = i + 1;

    while (j < steps.length) {
      const candidate = steps[j];
      const candParticipants = getEffectiveParticipants(candidate, allTravelers);
      const candInterval = getStepInterval(candidate);

      if (!candParticipants || !candInterval) {
        // Common step or unscheduled step ends the parallel split
        break;
      }

      // Overlap check: candidate starts strictly before current cluster ends
      // (or starts at the exact same minute)
      if (candInterval.start < clusterEnd || candInterval.start === currentInterval.start) {
        cluster.push({
          step: candidate,
          participants: candParticipants,
          key: makeParticipantsKey(candParticipants),
        });
        if (candInterval.end > clusterEnd) {
          clusterEnd = candInterval.end;
        }
        j += 1;
      } else {
        break;
      }
    }

    const distinctKeys = Array.from(new Set(cluster.map((c) => c.key)));
    if (distinctKeys.length < 2) {
      // Only one subgroup in this window -> keep normal full-width rows
      for (const item of cluster) {
        blocks.push({ kind: 'single', step: item.step });
      }
    } else {
      // Build subgroup columns preserving first-seen order
      const groupMap = new Map<string, ParallelSubgroup>();
      for (const item of cluster) {
        let grp = groupMap.get(item.key);
        if (!grp) {
          grp = {
            key: item.key,
            label: item.participants.join(', '),
            shortLabel: formatParticipantsShort(item.participants, allTravelers),
            participants: item.participants,
            colorIndex: getColorIdxForKey(item.key),
            steps: [],
          };
          groupMap.set(item.key, grp);
        }
        grp.steps.push(item.step);
      }

      blocks.push({
        kind: 'parallel',
        groups: Array.from(groupMap.values()),
      });
    }

    i = j;
  }

  return blocks;
}
