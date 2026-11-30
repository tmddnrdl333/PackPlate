import { distancesFrom, type Coordinates } from "./campusDistance.ts";
import type { CrowdLevel, GroupLocation, LocationSummary } from "./types";

// Distance equivalents balance a shorter walk against a quieter location.
const crowdPenalty: Record<CrowdLevel | "unknown", number> = {
  not_busy: 0,
  moderate: 160,
  unknown: 240,
  crowded: 480,
};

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
