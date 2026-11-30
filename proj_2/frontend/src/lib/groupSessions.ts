// Shared group sessions (Project 3, M1): types and pure logic.
//
// The types mirror backend/app/schemas/group_sessions.py. Nothing here touches
// the network or React, so it runs under `npm test` as is. Imports use the .ts
// extension (or are type-only) so Node can load this file without Next.
import { errorMessage } from "./api.ts";
import { sortByDistance } from "./campusDistance.ts";
import { ALLERGENS, DIETS, toRequestProfile } from "./diet.ts";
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

// --- Display ----------------------------------------------------------------

const ALLERGEN_LABELS: Record<Allergen, string> = Object.fromEntries(
  ALLERGENS.map((a) => [a.key, a.label]),
) as Record<Allergen, string>;
const DIET_LABELS: Record<Diet, string> = Object.fromEntries(
  DIETS.map((d) => [d.key, d.label]),
) as Record<Diet, string>;

// One line for the member list, e.g. "Avoids nuts, dairy · Vegan · 30 g+ protein".
export function describeRestrictions(r: Restrictions): string {
  const parts: string[] = [];
  if (r.avoid.length > 0) {
    parts.push(
      `Avoids ${r.avoid.map((a) => ALLERGEN_LABELS[a].toLowerCase()).join(", ")}`,
    );
  }
  parts.push(...r.diets.map((d) => DIET_LABELS[d]));
  if (r.min_protein_g != null) parts.push(`${r.min_protein_g} g+ protein`);
  if (r.max_calories != null) parts.push(`under ${r.max_calories} cal`);
  if (r.max_sodium_mg != null) parts.push(`under ${r.max_sodium_mg} mg sodium`);
  return parts.length > 0 ? parts.join(" · ") : "No restrictions";
}

export function isFull(session: GroupSessionView): boolean {
  return session.members.length >= session.max_members;
}

// What the "you" panel shows. `joinedId` is the member this page has just
// joined as, if any: until a refresh lists that member, the panel says
// "Joined, updating…" instead of offering the join form again, so a second
// click can't create a second member. A membership saved earlier (not joined
// on this page) that the group doesn't list shows the join form as before.
export type YouPanelView = "member" | "updating" | "full" | "join";

export function youPanelView(
  session: GroupSessionView,
  membership: Membership | null,
  joinedId: number | null,
): YouPanelView {
  if (currentMember(session, membership)) return "member";
  if (joinedId !== null && membership?.id === joinedId) return "updating";
  if (isFull(session)) return "full";
  return "join";
}

// --- Responses arriving out of order ----------------------------------------

// Polls and saves overlap: a poll sent before a save can come back after it.
// Number each request with next(); apply a response only if accept() says so,
// which is false for anything older than the last response applied.
export class ResponseOrder {
  private sent = 0;
  private applied = 0;

  next(): number {
    this.sent += 1;
    return this.sent;
  }

  accept(id: number): boolean {
    if (id < this.applied) return false;
    this.applied = id;
    return true;
  }
}

// --- Results order ----------------------------------------------------------

// The two result lists. Without distances, the server's ranking (open first,
// then by name) is kept. With distances (M3's walking sort), each list is
// sorted nearest first and locations without coordinates go last. Sorting
// never moves a location between the lists.
export function splitResults(
  results: readonly GroupLocation[],
  distances: ReadonlyMap<number, number>,
): { everyone: GroupLocation[]; others: GroupLocation[] } {
  const ordered = sortByDistance(results, (r) => r.id, distances);
  return {
    everyone: ordered.filter((r) => r.everyone_fits),
    others: ordered.filter((r) => !r.everyone_fits),
  };
}

// --- Joining ----------------------------------------------------------------

export type JoinOutcome =
  | { status: "joined"; memberId: number; stored: boolean } // stored: false = storage blocked
  | { status: "error"; message: string };

// The whole join, start to finish: join, remember who you are, then wait for
// one refresh. Resolves only after that refresh, so the form can reset its
// button as soon as this returns. The refresh may not list the new member yet
// (useGroupSession's refresh keeps the old data on failure and never
// rejects), so the caller shows "Joined, updating…" for `memberId` until a
// poll does (youPanelView). A failed refresh never undoes the join.
export async function joinGroup(
  input: { code: string; nickname: string; profile: Profile },
  deps: {
    join: (
      code: string,
      nickname: string,
      restrictions: Restrictions,
    ) => Promise<MemberJoined>;
    remember: (membership: Membership) => boolean;
    refresh: () => Promise<void>;
  },
): Promise<JoinOutcome> {
  const nickname = input.nickname.trim();
  if (!nickname) {
    return {
      status: "error",
      message: "Enter a nickname so the group knows who you are.",
    };
  }
  let joined: MemberJoined;
  try {
    joined = await deps.join(
      input.code,
      nickname,
      toRestrictions(input.profile),
    );
  } catch (error) {
    return { status: "error", message: errorMessage(error) };
  }
  const stored = deps.remember({ id: joined.id, token: joined.token });
  try {
    await deps.refresh();
  } catch {
    // keep the join; polling will show the new member
  }
  return { status: "joined", memberId: joined.id, stored };
}
