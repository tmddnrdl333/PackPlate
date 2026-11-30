// Which meal is being served now, in campus time.
//
// This is the rule the Menus page already used to open the current meal's tab
// (MenuView): before 10:30 is breakfast, before 4:00 pm is lunch, then dinner.
// NC State publishes no meal times, so it is a rule of thumb. It lives here so
// the "What should I eat now?" recommendation (P3 M4) counts matches for the
// same meal the menu link then opens.
import type { ItemResult } from "./types";

export type Meal = "Breakfast" | "Lunch" | "Dinner";

export const BREAKFAST_ENDS = 10 * 60 + 30; // minutes after midnight
export const LUNCH_ENDS = 16 * 60;

// Menus NC State serves only at one time of day. Any other menu name, like
// "Daily" or "Gluten Friendly", is treated as served all day.
const TIMED = new Set([
  "breakfast",
  "brunch",
  "lunch",
  "dinner",
  "late night",
  "night owl",
]);

/** Today's date (YYYY-MM-DD) and minutes after midnight, on campus (Raleigh). */
export function campusClock(at: Date = new Date()): {
  date: string;
  minutes: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export function mealAt(minutes: number): Meal {
  if (minutes < BREAKFAST_ENDS) return "Breakfast";
  if (minutes < LUNCH_ENDS) return "Lunch";
  return "Dinner";
}

/** Whether a menu with this meal name is being served during `now`. */
export function servedDuring(menuMeal: string, now: Meal): boolean {
  const meal = menuMeal.trim().toLowerCase();
  if (meal === now.toLowerCase()) return true;
  if (meal === "brunch") return now !== "Dinner"; // weekend brunch replaces both
  return !TIMED.has(meal); // all-day menus are always served
}

/**
 * How many items on the menus served during `now` fit the profile.
 *
 * Counts items the way the group filter does (each item once per menu), using
 * the first profile's verdict, as returned by `POST /filters/locations/{id}/menus`.
 */
export function currentMatches(
  menus: readonly {
    meal: string;
    items: readonly { results?: readonly ItemResult[] }[];
  }[],
  now: Meal,
): number {
  return menus
    .filter((menu) => servedDuring(menu.meal, now))
    .reduce(
      (total, menu) =>
        total +
        menu.items.filter((item) => item.results?.[0]?.verdict === "fits")
          .length,
      0,
    );
}
