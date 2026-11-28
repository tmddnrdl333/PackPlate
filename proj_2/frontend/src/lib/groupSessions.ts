// Shared group sessions (Project 3, M1): types and pure logic.
//
// The types mirror backend/app/schemas/group_sessions.py. Nothing here touches
// the network or React, so it runs under `npm test` as is. Imports use the .ts
// extension (or are type-only) so Node can load this file without Next.
import { toRequestProfile } from "./diet.ts";
import type { Allergen, Diet, GroupLocation, Profile } from "./types";

// schemas/group_sessions.py
export interface SessionCreated {
  code: string;
  expires_at: string;
}

export interface MemberJoined {
  id: number;
  nickname: string;
  token: string; // shown once; kept in this browser only
}

export interface Restrictions {
  avoid: Allergen[];
  diets: Diet[];
  min_protein_g: number | null;
  max_calories: number | null;
  max_sodium_mg: number | null;
}

export interface SessionMember {
  id: number;
  nickname: string;
  restrictions: Restrictions;
}

export interface GroupSessionView {
  code: string;
  created_at: string;
  expires_at: string;
  max_members: number;
  members: SessionMember[];
  results: GroupLocation[]; // as POST /filters/group; empty with no members
}

// services/group_sessions.py: no 0/O or 1/I/L.
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
export const POLL_INTERVAL_MS = 5000;

// Codes are case-insensitive; people may paste them with spaces or dashes.
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

export function isValidCode(code: string): boolean {
  return (
    code.length === CODE_LENGTH &&
    [...code].every((c) => CODE_ALPHABET.includes(c))
  );
}

// What someone typed into "Have a code?": the code to open, or why not.
export function parseCodeInput(
  input: string,
): { code: string } | { error: string } {
  const code = normalizeCode(input);
  if (code.length === 0) return { error: "Enter the group’s code." };
  if (isValidCode(code)) return { code };
  return {
    error: `Group codes are ${CODE_LENGTH} letters and numbers, like K7MP3Q.`,
  };
}

export function groupPath(code: string): string {
  return `/group/${encodeURIComponent(code)}`;
}

// Always the member's full form: an update replaces every field on the server,
// so anything left out would be cleared. Never includes a name.
export function toRestrictions(profile: Profile): Restrictions {
  const full = toRequestProfile(profile);
  return {
    avoid: [...full.avoid],
    diets: [...full.diets],
    min_protein_g: full.min_protein_g ?? null,
    max_calories: full.max_calories ?? null,
    max_sodium_mg: full.max_sodium_mg ?? null,
  };
}

// A member's saved restrictions as a Profile, to prefill the edit form.
export function profileFromMember(member: SessionMember): Profile {
  return { name: member.nickname, ...member.restrictions };
}

// --- Membership: which member this browser is, per group -------------------

export interface Membership {
  id: number;
  token: string;
}

type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const membershipKey = (code: string) =>
  `packplate.group.${normalizeCode(code)}.v1`;

// window.localStorage, or null where it is missing or blocked (private mode,
// server rendering). Every caller copes with null.
export function browserStorage(): KeyValueStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

// Returns false if the browser refused to store it.
export function saveMembership(
  storage: KeyValueStore | null,
  code: string,
  membership: Membership,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(membershipKey(code), JSON.stringify(membership));
    return true;
  } catch {
    return false;
  }
}

// Only a well-formed {id, token} counts; anything else means "not joined".
export function loadMembership(
  storage: KeyValueStore | null,
  code: string,
): Membership | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(membershipKey(code));
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const { id, token } = data as Record<string, unknown>;
    if (!Number.isInteger(id) || (id as number) <= 0) return null;
    if (typeof token !== "string" || token.length === 0) return null;
    return { id: id as number, token };
  } catch {
    return null;
  }
}

export function forgetMembership(
  storage: KeyValueStore | null,
  code: string,
): void {
  try {
    storage?.removeItem(membershipKey(code));
  } catch {
    // nothing stored, nothing to forget
  }
}

// The saved membership, if that member is still in the group. A stale one (say
// the group was recreated under the same code) is treated as not joined.
export function currentMember(
  session: GroupSessionView,
  membership: Membership | null,
): SessionMember | null {
  if (!membership) return null;
  return session.members.find((m) => m.id === membership.id) ?? null;
}

// --- Polling ----------------------------------------------------------------

// Poll only while the tab is visible, and never again once the group is gone
// (404: unknown or expired). Hidden tabs resume when they become visible.
export function shouldPoll(state: { hidden: boolean; gone: boolean }): boolean {
  return !state.hidden && !state.gone;
}

// 404 from GET means the group is unknown or expired: stop polling for good.
export function isGone(status: number): boolean {
  return status === 404;
}
