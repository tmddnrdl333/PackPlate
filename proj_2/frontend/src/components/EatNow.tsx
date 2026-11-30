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
import { campusClock, currentMatches, mealAt, type Meal } from "@/lib/mealTime";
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
    };

function getPosition(): Promise<Coordinates | null> {
  return new Promise((resolve) => {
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
      const counts = new Map(
        await Promise.all(
          openWithMatches(locations, matches).map(
            async (location) =>
              [
                location.id,
                currentMatches(
                  await api.filterMenus(location.id, [profile], date),
                  meal,
                ),
              ] as const,
          ),
        ),
      );
      setSearch({
        status: "done",
        result: recommendLocation(
          locations,
          withCurrentMeal(matches, counts),
          origin,
        ),
        meal,
      });
    } catch (error) {
      setSearch({ status: "error", message: errorMessage(error) });
    }
  }

  const result = search.status === "done" ? search.result : null;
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
            No open location has a confirmed match on the current{" "}
            {search.meal.toLowerCase()} menu.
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
              {result.fitCount}{" "}
              {result.fitCount === 1 ? "item matches" : "items match"} on the
              current{" "}
              {search.status === "done" ? search.meal.toLowerCase() : ""} menu.
            </p>
            <div className="row-links">
              <Link
                href={`/menus?location=${result.location.id}${constrained ? "&matches=confirmed" : ""}`}
              >
                {constrained ? "View matching menu" : "View menu"}
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
