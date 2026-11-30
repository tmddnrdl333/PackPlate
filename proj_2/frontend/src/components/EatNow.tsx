"use client";

import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { walkingEstimate, type Coordinates } from "@/lib/campusDistance";
import { hasConstraints, toRequestProfile } from "@/lib/diet";
import { recommendLocation } from "@/lib/eatNow";
import { formatTime } from "@/lib/format";
import { useHydrated, useSavedProfile } from "@/lib/profileStore";
import { CrowdBadge, StatusPill } from "./Badges";
import { StateMessage } from "./StateMessage";

type Search =
  | { status: "idle" | "loading" }
  | { status: "error"; message: string }
  | { status: "done"; result: ReturnType<typeof recommendLocation> };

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
      const at = new Date().toISOString();
      const profile = toRequestProfile({ ...saved, name: undefined });
      const [locations, matches, origin] = await Promise.all([
        api.locations(at),
        api.filterGroup([profile], at),
        getPosition(),
      ]);
      setSearch({
        status: "done",
        result: recommendLocation(locations, matches, origin),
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
            No confirmed open location has a matching menu today.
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
              {result.fitCount === 1 ? "item matches" : "items match"} on
              today’s menus. Check the meal period before heading over.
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
