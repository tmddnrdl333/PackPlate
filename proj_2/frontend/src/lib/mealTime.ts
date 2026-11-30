// Which meal is being served now, in campus time, and which of a location's
// menus that means.
//
// The meal clock is the rule the Menus page already used to open the current
// meal's tab (MenuView): before 10:30 is breakfast, before 4:00 pm is lunch,
// then dinner. NC State publishes no meal times, so it is a rule of thumb. It
// lives here so the "What should I eat now?" recommendation (P3 M4) counts the
// same menus the menu link then opens.
import type { ItemResult } from "./types";

export type Meal = "Breakfast" | "Lunch" | "Dinner";

export const BREAKFAST_ENDS = 10 * 60 + 30; // minutes after midnight
export const LUNCH_ENDS = 16 * 60;

// Menus NC State serves all day next to the meal menus.
const ALL_DAY = new Set(["daily", "gluten friendly"]);

const norm = (meal: string) => meal.trim().toLowerCase();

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

/** A menu for this meal: its own name, or weekend brunch for breakfast and lunch. */
export function isMealMenu(menuMeal: string, now: Meal): boolean {
  const meal = norm(menuMeal);
  return meal === now.toLowerCase() || (meal === "brunch" && now !== "Dinner");
}

export function isAllDayMenu(menuMeal: string): boolean {
  return ALL_DAY.has(norm(menuMeal));
}

/**
 * The menus one open location is serving during `now`, in their given order.
 *
 * - It has a menu for this meal: that menu, plus its all-day menus.
 * - It has none, but has all-day menus: those.
 * - It has neither: everything it lists. A place open in the evening whose only
 *   menu is "Lunch" (Talley's restaurants) serves that menu all day; the Menus
 *   page shows a lone menu as "All Day" too.
 */
export function servedMenus<M extends { meal: string }>(
  menus: readonly M[],
  now: Meal,
): M[] {
  if (menus.some((m) => isMealMenu(m.meal, now))) {
    return menus.filter((m) => isMealMenu(m.meal, now) || isAllDayMenu(m.meal));
  }
  const allDay = menus.filter((m) => isAllDayMenu(m.meal));
  return allDay.length > 0 ? allDay : [...menus];
}

type CheckedMenu = {
  meal: string;
  items: readonly { results?: readonly ItemResult[] }[];
};

function fits(menu: CheckedMenu): number {
  return menu.items.filter((item) => item.results?.[0]?.verdict === "fits")
    .length;
}

/**
 * How many items on the menus served now fit the profile.
 *
 * Counts items the way the group filter does (each item once per menu), using
 * the first profile's verdict, as returned by `POST /filters/locations/{id}/menus`.
 */
export function currentMatches(
  menus: readonly CheckedMenu[],
  now: Meal,
): number {
  return servedMenus(menus, now).reduce((total, m) => total + fits(m), 0);
}

/**
 * The served menu (tab) with the most matches, for the menu link to open, or
 * null when nothing served now matches. Ties keep the menus' order.
 */
export function bestMenu(
  menus: readonly CheckedMenu[],
  now: Meal,
): string | null {
  let best: CheckedMenu | null = null;
  for (const menu of servedMenus(menus, now)) {
    if (fits(menu) > (best ? fits(best) : 0)) best = menu;
  }
  return best?.meal ?? null;
}
