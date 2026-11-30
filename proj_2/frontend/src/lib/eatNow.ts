import { distancesFrom, type Coordinates } from "./campusDistance.ts";
import type { CrowdLevel, GroupLocation, LocationSummary } from "./types";

// Distance equivalents balance a shorter walk against a quieter location.
const crowdPenalty: Record<CrowdLevel | "unknown", number> = {
  not_busy: 0,
  moderate: 160,
  unknown: 240,
  crowded: 480,
};

/**
 * The group-filter matches with each location's fit count replaced by its
 * count for the meal being served now (lib/mealTime.currentMatches). A
 * location missing from `counts` gets 0, so it can't be recommended on the
 * strength of another meal's dishes.
 */
export function withCurrentMeal(
  matches: readonly GroupLocation[],
  counts: ReadonlyMap<number, number>,
): GroupLocation[] {
  return matches.map((match) => ({
    ...match,
    profiles: match.profiles.map((profile, i) =>
      i === 0 ? { ...profile, fits: counts.get(match.id) ?? 0 } : profile,
    ),
  }));
}

/** Locations worth checking for the current meal: open now, with any match today. */
export function openWithMatches(
  locations: readonly LocationSummary[],
  matches: readonly GroupLocation[],
): LocationSummary[] {
  const fitsToday = new Set(
    matches.filter((m) => (m.profiles[0]?.fits ?? 0) > 0).map((m) => m.id),
  );
  return locations.filter(
    (location) => location.is_open === true && fitsToday.has(location.id),
  );
}

export function recommendLocation(
  locations: readonly LocationSummary[],
  matches: readonly GroupLocation[],
  origin: Coordinates | null,
) {
  const fits = new Map(
    matches.map((match) => [match.id, match.profiles[0]?.fits ?? 0]),
  );
  const distances = distancesFrom(origin, locations);
  const candidates = locations.flatMap((location) => {
    const fitCount = fits.get(location.id) ?? 0;
    if (location.is_open !== true || fitCount === 0) return [];
    const meters = distances.get(location.id);
    const penalty = crowdPenalty[location.crowd.level ?? "unknown"];
    return [{ location, fitCount, meters, score: (meters ?? 0) + penalty }];
  });
  candidates.sort(
    (a, b) =>
      Number(a.meters === undefined) - Number(b.meters === undefined) ||
      a.score - b.score ||
      b.fitCount - a.fitCount ||
      a.location.id - b.location.id,
  );
  return candidates[0] ?? null;
}
