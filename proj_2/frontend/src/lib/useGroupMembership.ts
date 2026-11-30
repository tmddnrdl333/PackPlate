"use client";

// Which member of a group this browser is (Project 3, M1): {id, token} kept in
// localStorage per group code, so reopening the link edits instead of joining
// twice. Built like profileStore.ts: other tabs see changes through the
// "storage" event, and the server render always sees "not joined".
import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  browserStorage,
  forgetMembership,
  loadMembership,
  saveMembership,
  type Membership,
} from "./groupSessions";

const listeners = new Set<() => void>();
// Fallback when the browser refuses storage (private mode, blocked site data):
// the member can still edit until this page is closed.
const inMemory = new Map<string, Membership>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function notify() {
  listeners.forEach((listener) => listener());
}

export function useGroupMembership(code: string): {
  membership: Membership | null;
  remember: (membership: Membership) => boolean;
  forget: () => void;
} {
  // A string snapshot, so React sees the same value until storage changes.
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      const saved =
        loadMembership(browserStorage(), code) ?? inMemory.get(code) ?? null;
      return saved ? `${saved.id}:${saved.token}` : "";
    },
    () => "",
  );
  const membership = useMemo<Membership | null>(() => {
    if (!raw) return null;
    const split = raw.indexOf(":");
    return { id: Number(raw.slice(0, split)), token: raw.slice(split + 1) };
  }, [raw]);

  const remember = useCallback(
    (next: Membership) => {
      const saved = saveMembership(browserStorage(), code, next);
      inMemory.set(code, next);
      notify();
      return saved;
    },
    [code],
  );
  const forget = useCallback(() => {
    forgetMembership(browserStorage(), code);
    inMemory.delete(code);
    notify();
  }, [code]);

  return { membership, remember, forget };
}
