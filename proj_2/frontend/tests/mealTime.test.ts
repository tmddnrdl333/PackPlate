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
  bestMenu,
  isAllDayMenu,
  isMealMenu,
  mealAt,
  servedMenus,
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

test("the boundaries stay pinned to the Menus page's original 10:30 and 4:00 pm", () => {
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

function menu(meal: string, verdicts: (Verdict | null)[]) {
  return {
    meal,
    items: verdicts.map((verdict) =>
      verdict === null ? {} : { results: [{ verdict, reasons: [] }] },
    ),
  };
}

const names = (menus: { meal: string }[]) => menus.map((m) => m.meal);

test("a meal menu is its own meal, or brunch for breakfast and lunch", () => {
  assert.equal(isMealMenu("Lunch", "Lunch"), true);
  assert.equal(isMealMenu("Dinner", "Lunch"), false);
  assert.equal(isMealMenu("Brunch", "Breakfast"), true);
  assert.equal(isMealMenu("Brunch", "Lunch"), true);
  assert.equal(isMealMenu("Brunch", "Dinner"), false);
  assert.equal(isMealMenu("Night Owl", "Dinner"), false);
});

test("meal names match regardless of case and spaces", () => {
  assert.equal(isMealMenu(" lunch ", "Lunch"), true);
  assert.equal(isAllDayMenu(" DAILY "), true);
});

test("only Daily and Gluten Friendly are all-day menus", () => {
  assert.equal(isAllDayMenu("Daily"), true);
  assert.equal(isAllDayMenu("Gluten Friendly"), true);
  assert.equal(isAllDayMenu("Event 3"), false);
  assert.equal(isAllDayMenu("Lunch"), false);
});

test("a dining hall serves its meal menu plus its all-day menus", () => {
  const hall = [
    menu("Breakfast", []),
    menu("Lunch", []),
    menu("Dinner", []),
    menu("Daily", []),
    menu("Gluten Friendly", []),
  ];
  assert.deepEqual(names(servedMenus(hall, "Lunch")), [
    "Lunch",
    "Daily",
    "Gluten Friendly",
  ]);
});

test("an event menu isn't counted when the meal's menu exists", () => {
  const hall = [menu("Lunch", []), menu("Event 3", [])];
  assert.deepEqual(names(servedMenus(hall, "Lunch")), ["Lunch"]);
});

test("a place whose only menu is Lunch serves it in the evening (Talley)", () => {
  // Review bug: Jason's Deli, Los Lobos and Tuffy's list one "Lunch" menu but
  // are open until 8-10 pm. The Menus page shows a lone menu as "All Day".
  assert.deepEqual(names(servedMenus([menu("Lunch", [])], "Dinner")), [
    "Lunch",
  ]);
});

test("a cafe with breakfast and lunch menus counts both at dinner time", () => {
  const cafe = [menu("Breakfast", []), menu("Lunch", [])];
  assert.deepEqual(names(servedMenus(cafe, "Dinner")), ["Breakfast", "Lunch"]);
});

test("with no menu for the meal, all-day menus are what's served", () => {
  const hall = [menu("Breakfast", []), menu("Daily", [])];
  assert.deepEqual(names(servedMenus(hall, "Lunch")), ["Daily"]);
});

test("served menus keep their order and leave the input alone", () => {
  const hall = [menu("Daily", []), menu("Lunch", [])];
  const served = servedMenus(hall, "Lunch");
  assert.deepEqual(names(served), ["Daily", "Lunch"]);
  assert.notEqual(served, hall);
});

// --- Counting current-meal matches --------------------------------------------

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

test("a lunch-only place still counts its matches at dinner", () => {
  assert.equal(currentMatches([menu("Lunch", ["fits", "fits"])], "Dinner"), 2);
});

test("items without a verdict never count", () => {
  assert.equal(currentMatches([menu("Lunch", [null, "fits"])], "Lunch"), 1);
});

test("no menus means no matches", () => {
  assert.equal(currentMatches([], "Lunch"), 0);
});

// --- Which tab the menu link opens --------------------------------------------

test("the link opens the served tab with the most matches", () => {
  // Review bug: University Towers' only lunch match was on Gluten Friendly,
  // but the link opened the empty Lunch tab.
  const ut = [
    menu("Lunch", ["conflicts"]),
    menu("Daily", ["incomplete"]),
    menu("Gluten Friendly", ["fits"]),
  ];
  assert.equal(bestMenu(ut, "Lunch"), "Gluten Friendly");
});

test("the tab is always one the count came from", () => {
  const hall = [
    menu("Lunch", ["fits"]),
    menu("Dinner", ["fits", "fits", "fits"]),
  ];
  assert.equal(bestMenu(hall, "Lunch"), "Lunch");
});

test("ties keep the menus' order (the meal's own tab first)", () => {
  const hall = [menu("Lunch", ["fits"]), menu("Daily", ["fits"])];
  assert.equal(bestMenu(hall, "Lunch"), "Lunch");
});

test("no tab when nothing served now matches", () => {
  assert.equal(bestMenu([menu("Lunch", ["conflicts"])], "Lunch"), null);
  assert.equal(bestMenu([], "Lunch"), null);
});

test("a lunch-only place opens its Lunch tab at dinner", () => {
  assert.equal(bestMenu([menu("Lunch", ["fits"])], "Dinner"), "Lunch");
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
