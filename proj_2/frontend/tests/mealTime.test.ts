import assert from "node:assert/strict";
import { test } from "node:test";
import {
  openWithMatches,
  recommendLocation,
  withCurrentMeal,
} from "../src/lib/eatNow.ts";
import {
  BREAKFAST_ENDS,
  LUNCH_ENDS,
  campusClock,
  currentMatches,
  mealAt,
  servedDuring,
} from "../src/lib/mealTime.ts";
import type { GroupLocation, LocationSummary, Verdict } from "../src/lib/types";

// --- Which meal is now -------------------------------------------------------

test("meal boundaries: breakfast until 10:30, lunch until 4:00 pm, then dinner", () => {
  assert.equal(mealAt(0), "Breakfast");
  assert.equal(mealAt(BREAKFAST_ENDS - 1), "Breakfast");
  assert.equal(mealAt(BREAKFAST_ENDS), "Lunch");
  assert.equal(mealAt(LUNCH_ENDS - 1), "Lunch");
  assert.equal(mealAt(LUNCH_ENDS), "Dinner");
  assert.equal(mealAt(23 * 60 + 59), "Dinner");
});

test("the boundaries are the Menus page's original 10:30 and 4:00 pm", () => {
  assert.equal(BREAKFAST_ENDS, 630);
  assert.equal(LUNCH_ENDS, 960);
});

test("campus clock uses Raleigh time, not the browser's", () => {
  // 2026-11-30 17:15 UTC is 12:15 pm EST.
  assert.deepEqual(campusClock(new Date("2026-11-30T17:15:00Z")), {
    date: "2026-11-30",
    minutes: 12 * 60 + 15,
  });
  // 03:30 UTC on Dec 1 is still Nov 30 on campus (10:30 pm EST).
  assert.deepEqual(campusClock(new Date("2026-12-01T03:30:00Z")), {
    date: "2026-11-30",
    minutes: 22 * 60 + 30,
  });
});

test("campus clock follows daylight saving time", () => {
  // 2026-07-01 16:00 UTC is noon EDT (UTC-4).
  assert.equal(campusClock(new Date("2026-07-01T16:00:00Z")).minutes, 12 * 60);
});

// --- Which menus are served now ------------------------------------------------

test("a timed menu is served only at its own meal", () => {
  assert.equal(servedDuring("Lunch", "Lunch"), true);
  assert.equal(servedDuring("Dinner", "Lunch"), false);
  assert.equal(servedDuring("Breakfast", "Dinner"), false);
});

test("meal names match regardless of case and spaces", () => {
  assert.equal(servedDuring(" lunch ", "Lunch"), true);
  assert.equal(servedDuring("DINNER", "Dinner"), true);
});

test("weekend brunch counts for breakfast and lunch, not dinner", () => {
  assert.equal(servedDuring("Brunch", "Breakfast"), true);
  assert.equal(servedDuring("Brunch", "Lunch"), true);
  assert.equal(servedDuring("Brunch", "Dinner"), false);
});

test("late-night menus are never the current meal", () => {
  assert.equal(servedDuring("Night Owl", "Dinner"), false);
  assert.equal(servedDuring("Late Night", "Lunch"), false);
});

test("all-day menus (Daily, station menus) are always served", () => {
  for (const meal of ["Breakfast", "Lunch", "Dinner"] as const) {
    assert.equal(servedDuring("Daily", meal), true);
    assert.equal(servedDuring("Gluten Friendly", meal), true);
  }
});

// --- Counting current-meal matches --------------------------------------------

function menu(meal: string, verdicts: (Verdict | null)[]) {
  return {
    meal,
    items: verdicts.map((verdict) =>
      verdict === null ? {} : { results: [{ verdict, reasons: [] }] },
    ),
  };
}

test("counts only fits on the menus served now", () => {
  const menus = [
    menu("Breakfast", ["fits", "fits"]),
    menu("Lunch", ["fits", "conflicts", "incomplete"]),
    menu("Dinner", ["fits", "fits", "fits"]),
    menu("Daily", ["fits"]),
  ];
  assert.equal(currentMatches(menus, "Breakfast"), 3);
  assert.equal(currentMatches(menus, "Lunch"), 2);
  assert.equal(currentMatches(menus, "Dinner"), 4);
});

test("dinner-only matches count as zero at lunch", () => {
  const menus = [menu("Lunch", ["conflicts"]), menu("Dinner", ["fits"])];
  assert.equal(currentMatches(menus, "Lunch"), 0);
});

test("items without a verdict never count", () => {
  assert.equal(currentMatches([menu("Lunch", [null, "fits"])], "Lunch"), 1);
});

test("no menus means no matches", () => {
  assert.equal(currentMatches([], "Lunch"), 0);
});

// --- Feeding the counts into Mahek's ranking ----------------------------------

function location(id: number, isOpen: boolean | null = true): LocationSummary {
  return {
    id,
    name: `Location ${id}`,
    description: null,
    dining_url: null,
    is_open: isOpen,
    closes_at: null,
    opens_next_at: null,
    today: { date: "2026-11-30", status: "open", periods: [], raw_text: null },
    crowd: { level: null, report_count: 0, last_reported_at: null },
    coordinates: null,
  };
}

function match(id: number, fits: number): GroupLocation {
  return {
    id,
    name: `Location ${id}`,
    is_open: true,
    closes_at: null,
    opens_next_at: null,
    items_checked: 10,
    everyone_fits: fits > 0,
    profiles: [{ name: null, fits, incomplete: 0, conflicts: 0 }],
  };
}

test("only open locations with a match today are rechecked", () => {
  const locations = [
    location(1),
    location(2, false),
    location(3),
    location(4, null),
  ];
  const matches = [match(1, 5), match(2, 5), match(3, 0), match(4, 5)];
  assert.deepEqual(
    openWithMatches(locations, matches).map((l) => l.id),
    [1],
  );
});

test("current-meal counts replace the whole-day counts", () => {
  const out = withCurrentMeal(
    [match(1, 9), match(2, 4)],
    new Map([
      [1, 2],
      [2, 4],
    ]),
  );
  assert.deepEqual(
    out.map((m) => m.profiles[0].fits),
    [2, 4],
  );
});

test("a location missing from the recount gets zero", () => {
  const [out] = withCurrentMeal([match(1, 9)], new Map());
  assert.equal(out.profiles[0].fits, 0);
});

test("the recount leaves the input untouched", () => {
  const original = [match(1, 9)];
  withCurrentMeal(original, new Map([[1, 1]]));
  assert.equal(original[0].profiles[0].fits, 9);
});

test("lunch never recommends a place whose only matches are at dinner", () => {
  // Location 1 has 9 matches today, all at dinner; location 2 has 1 at lunch.
  const locations = [location(1), location(2)];
  const matches = [match(1, 9), match(2, 1)];
  const lunch = new Map([
    [1, 0],
    [2, 1],
  ]);
  assert.equal(
    recommendLocation(locations, withCurrentMeal(matches, lunch), null)
      ?.location.id,
    2,
  );
});

test("no recommendation when nothing matches the current meal", () => {
  const locations = [location(1)];
  const matches = withCurrentMeal([match(1, 9)], new Map([[1, 0]]));
  assert.equal(recommendLocation(locations, matches, null), null);
});

test("the recommendation reports the current-meal count", () => {
  const result = recommendLocation(
    [location(1)],
    withCurrentMeal([match(1, 9)], new Map([[1, 3]])),
    null,
  );
  assert.equal(result?.fitCount, 3);
});
