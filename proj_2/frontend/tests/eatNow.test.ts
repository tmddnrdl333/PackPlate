import assert from "node:assert/strict";
import { test } from "node:test";
import { recommendLocation } from "../src/lib/eatNow.ts";
import type {
  CrowdLevel,
  GroupLocation,
  LocationSummary,
} from "../src/lib/types";

const origin = { latitude: 0, longitude: 0 };

function location(
  id: number,
  level: CrowdLevel | null,
  longitude: number | null,
  isOpen: boolean | null = true,
): LocationSummary {
  return {
    id,
    name: `Location ${id}`,
    description: null,
    dining_url: null,
    is_open: isOpen,
    closes_at: null,
    opens_next_at: null,
    today: { date: "2026-10-12", status: "open", periods: [], raw_text: null },
    crowd: { level, report_count: level ? 1 : 0, last_reported_at: null },
    coordinates: longitude === null ? null : { latitude: 0, longitude },
  };
}

function match(id: number, fits = 1): GroupLocation {
  return {
    id,
    name: `Location ${id}`,
    is_open: true,
    closes_at: null,
    opens_next_at: null,
    items_checked: 3,
    everyone_fits: fits > 0,
    profiles: [{ name: null, fits, incomplete: 1, conflicts: 0 }],
  };
}

test("requires known open hours and at least one confirmed dietary match", () => {
  const locations = [
    location(1, "not_busy", 0, false),
    location(2, "not_busy", 0, null),
    location(3, "not_busy", 0),
    location(4, "not_busy", 0),
    location(5, "crowded", 0.005),
  ];
  const matches = [match(1), match(2), match(3, 0), match(5)];
  assert.equal(recommendLocation(locations, matches, origin)?.location.id, 5);
  assert.equal(recommendLocation(locations.slice(0, 4), matches, origin), null);
});

test("balances crowd reports against walking distance", () => {
  const matches = [match(1), match(2)];
  const busy = location(1, "crowded", 0);
  const nearbyQuiet = location(2, "not_busy", 0.002);
  const distantQuiet = location(2, "not_busy", 0.01);
  assert.equal(
    recommendLocation([busy, nearbyQuiet], matches, origin)?.location.id,
    2,
  );
  assert.equal(
    recommendLocation([busy, distantQuiet], matches, origin)?.meters,
    0,
  );
});

test("falls back to crowd reports if location permission is unavailable", () => {
  const locations = [location(1, null, 0), location(2, "not_busy", 0.01)];
  const result = recommendLocation(locations, [match(1, 3), match(2)], null);
  assert.equal(result?.location.id, 2);
  assert.equal(result?.meters, undefined);
});

test("missing coordinates never count as a zero-length walk", () => {
  const locations = [
    location(1, "not_busy", null),
    location(2, "crowded", 0.002),
  ];
  assert.equal(
    recommendLocation(locations, [match(1), match(2)], origin)?.location.id,
    2,
  );
});

test("ties favor more matches, then stable location ID", () => {
  const locations = [
    location(3, null, null),
    location(2, null, null),
    location(1, null, null),
  ];
  const matches = [match(1), match(2, 2), match(3, 2)];
  assert.equal(recommendLocation(locations, matches, null)?.location.id, 2);
});
