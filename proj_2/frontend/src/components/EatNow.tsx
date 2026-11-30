"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { walkingEstimate, type Coordinates } from "@/lib/campusDistance";
import { hasConstraints, toRequestProfile } from "@/lib/diet";
import {
  openWithMatches,
  recommendLocation,
  withCurrentMeal,
} from "@/lib/eatNow";
import { formatTime } from "@/lib/format";
import {
  bestMenu,
  campusClock,
  currentMatches,
  mealAt,
  type Meal,
} from "@/lib/mealTime";
import { useHydrated, useSavedProfile } from "@/lib/profileStore";
import { CrowdBadge, StatusPill } from "./Badges";
import { StateMessage } from "./StateMessage";

type Search =
  | { status: "idle" | "loading" }
  | { status: "error"; message: string }
  | {
      status: "done";
      result: ReturnType<typeof recommendLocation>;
      meal: Meal;
      tab: string | null; // the recommended location's menu with the most matches
      constrained: boolean; // whether a diet was saved when this search ran
    };

// The browser's own timeout doesn't count time spent on the permission
// prompt, so an unanswered prompt would hang the search. Give up after this.
const LOCATION_WAIT_MS = 6_000;

function getPosition(): Promise<Coordinates | null> {
  const ask = new Promise<Coordinates | null>((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => resolve({ latitude, longitude }),
      () => resolve(null),
      { timeout: 5_000, maximumAge: 60_000 },
    );
  });
  const giveUp = new Promise<null>((resolve) =>
    setTimeout(() => resolve(null), LOCATION_WAIT_MS),
  );
  return Promise.race([ask, giveUp]);
}

export function EatNow() {
  const hydrated = useHydrated();
  const saved = useSavedProfile();
  const [search, setSearch] = useState<Search>({ status: "idle" });
  const constrained = hasConstraints(saved);

  async function findRecommendation() {
    setSearch({ status: "loading" });
    try {
      const now = new Date();
      const at = now.toISOString();
      const { date, minutes } = campusClock(now);
      const meal = mealAt(minutes);
      const profile = toRequestProfile({ ...saved, name: undefined });
      const [locations, matches, origin] = await Promise.all([
        api.locations(at),
        api.filterGroup([profile], at),
        getPosition(),
      ]);
      // The group filter counts matches across all of today's menus. Recount
      // the open locations for the meal being served now, so lunch never
      // recommends a place whose only matches are at dinner.
      const candidates = openWithMatches(locations, matches);
      const checked = await Promise.allSettled(
        candidates.map((location) =>
          api.filterMenus(location.id, [profile], date),
        ),
      );
      // One location's menu failing shouldn't sink the answer: it just
      // counts as no match. Only fail when every check did.
      if (
        candidates.length > 0 &&
        checked.every((c) => c.status === "rejected")
      ) {
        throw (checked[0] as PromiseRejectedResult).reason;
      }
      const counts = new Map<number, number>();
      const tabs = new Map<number, string | null>();
      checked.forEach((c, i) => {
        if (c.status !== "fulfilled") return;
        counts.set(candidates[i].id, currentMatches(c.value, meal));
        tabs.set(candidates[i].id, bestMenu(c.value, meal));
      });
      const result = recommendLocation(
        locations,
        withCurrentMeal(matches, counts),
        origin,
      );
      setSearch({
        status: "done",
        result,
        meal,
        tab: result ? (tabs.get(result.location.id) ?? null) : null,
        constrained,
      });
    } catch (error) {
      setSearch({ status: "error", message: errorMessage(error) });
    }
  }

  const done = search.status === "done" ? search : null;
  const result = done?.result ?? null;
  return (
    <section className="panel stack" aria-label="Dining recommendation">
      <div className="button-row">
        <button
          type="button"
          className="btn"
          disabled={!hydrated || search.status === "loading"}
          onClick={findRecommendation}
        >
          What should I eat now?
        </button>
        {!constrained && <Link href="/profile">Set dietary preferences</Link>}
      </div>
      <div aria-live="polite">
        {search.status === "loading" && <p>Finding a place to eat…</p>}
        {search.status === "error" && (
          <StateMessage kind="error">{search.message}</StateMessage>
        )}
        {search.status === "done" && !result && (
          <StateMessage kind="empty">
            No open location has a confirmed match on the menus served now (
            {search.meal.toLowerCase()}).
          </StateMessage>
        )}
        {result && (
          <div className="stack">
            <div className="location-row-head">
              <h2 className="location-name">{result.location.name}</h2>
              <StatusPill isOpen={result.location.is_open} />
            </div>
            <p className="meta">
              {result.location.closes_at &&
                `Closes at ${formatTime(result.location.closes_at)} · `}
              {result.meters === undefined
                ? "Walking distance unavailable"
                : walkingEstimate(result.meters)}
            </p>
            <div>
              <CrowdBadge crowd={result.location.crowd} />
            </div>
            <p>
              {done?.constrained
                ? `${result.fitCount} ${result.fitCount === 1 ? "item matches" : "items match"} your diet on the menus served now.`
                : `${result.fitCount} ${result.fitCount === 1 ? "item" : "items"} on the menus served now. Set your diet to see which fit you.`}
            </p>
            <div className="row-links">
              <Link
                href={`/menus?location=${result.location.id}${done?.constrained ? "&matches=confirmed" : ""}${done?.tab ? `&meal=${encodeURIComponent(done.tab)}` : ""}`}
              >
                {done?.constrained ? "View matching menu" : "View menu"}
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
