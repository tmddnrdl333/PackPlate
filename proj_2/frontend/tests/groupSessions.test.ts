import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  currentMember,
  describeRestrictions,
  forgetMembership,
  groupPath,
  isFull,
  isGone,
  isValidCode,
  joinGroup,
  loadMembership,
  normalizeCode,
  parseCodeInput,
  profileFromMember,
  ResponseOrder,
  saveMembership,
  shouldPoll,
  splitResults,
  toRestrictions,
  youPanelView,
  type GroupSessionView,
} from "../src/lib/groupSessions.ts";
import type { GroupLocation } from "../src/lib/types.ts";
import { ApiError } from "../src/lib/api.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const blockedStorage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

const NO_RESTRICTIONS = {
  avoid: [],
  diets: [],
  min_protein_g: null,
  max_calories: null,
  max_sodium_mg: null,
};

function session(memberIds: number[]): GroupSessionView {
  return {
    code: "K7MP3Q",
    created_at: "2026-11-28T12:00:00Z",
    expires_at: "2026-11-29T12:00:00Z",
    max_members: 10,
    members: memberIds.map((id) => ({
      id,
      nickname: `Person ${id}`,
      restrictions: NO_RESTRICTIONS,
    })),
    results: [],
  };
}

// Codes

test("the code alphabet matches the backend and has no look-alikes", () => {
  assert.equal(CODE_ALPHABET, "ABCDEFGHJKMNPQRSTUVWXYZ23456789");
  assert.equal(CODE_LENGTH, 6);
  for (const lookAlike of "0O1IL") {
    assert.ok(!CODE_ALPHABET.includes(lookAlike), lookAlike);
  }
});

for (const [typed, expected] of [
  ["k7mp3q", "K7MP3Q"],
  [" K7MP3Q ", "K7MP3Q"],
  ["k7m-p3q", "K7MP3Q"],
  ["K7M P3Q\n", "K7MP3Q"],
]) {
  test(`normalizes the typed code ${JSON.stringify(typed)}`, () => {
    assert.equal(normalizeCode(typed), expected);
  });
}

test("valid codes are 6 characters from the alphabet", () => {
  assert.ok(isValidCode("K7MP3Q"));
  assert.ok(!isValidCode("K7MP3"));
  assert.ok(!isValidCode("K7MP3QQ"));
  assert.ok(!isValidCode("K7MP3O")); // O is a look-alike, never issued
  assert.ok(!isValidCode("k7mp3q")); // normalize first
  assert.ok(!isValidCode(""));
});

test("a typed code opens only if it is a real code shape", () => {
  assert.deepEqual(parseCodeInput(" k7m-p3q "), { code: "K7MP3Q" });
  assert.deepEqual(parseCodeInput(""), { error: "Enter the group’s code." });
  assert.deepEqual(parseCodeInput("   "), { error: "Enter the group’s code." });
  for (const bad of ["K7MP3", "K7MP3QQ", "K7MP3O", "K7/P3Q"]) {
    const result = parseCodeInput(bad);
    assert.ok("error" in result, bad);
    assert.match(result.error, /6 letters and numbers/);
  }
});

test("group paths are URL-safe", () => {
  assert.equal(groupPath("K7MP3Q"), "/group/K7MP3Q");
  assert.equal(groupPath("A/B?C"), "/group/A%2FB%3FC");
});

// Restrictions

test("restrictions always carry the full form and never a name", () => {
  assert.deepEqual(
    toRestrictions({ name: "Sam", avoid: ["nuts"], diets: [] }),
    { ...NO_RESTRICTIONS, avoid: ["nuts"] },
  );
  const full = toRestrictions({
    name: "",
    avoid: ["dairy", "egg"],
    diets: ["vegan"],
    min_protein_g: 30,
    max_calories: 800,
    max_sodium_mg: 1500,
  });
  assert.deepEqual(full, {
    avoid: ["dairy", "egg"],
    diets: ["vegan"],
    min_protein_g: 30,
    max_calories: 800,
    max_sodium_mg: 1500,
  });
  assert.ok(!("name" in full));
});

test("cleared goals are sent as null, so the server clears them too", () => {
  const cleared = toRestrictions({
    avoid: [],
    diets: [],
    min_protein_g: undefined,
    max_calories: null,
  });
  assert.deepEqual(cleared, NO_RESTRICTIONS);
  assert.deepEqual(Object.keys(cleared).sort(), [
    "avoid",
    "diets",
    "max_calories",
    "max_sodium_mg",
    "min_protein_g",
  ]);
});

test("restrictions do not share arrays with the form", () => {
  const profile = { avoid: ["nuts" as const], diets: [] };
  const restrictions = toRestrictions(profile);
  restrictions.avoid.push("soy");
  assert.deepEqual(profile.avoid, ["nuts"]);
});

test("a member prefills the edit form with their nickname and restrictions", () => {
  const restrictions = { ...NO_RESTRICTIONS, diets: ["halal" as const] };
  const profile = profileFromMember({ id: 3, nickname: "Sam", restrictions });
  assert.deepEqual(profile, { name: "Sam", ...restrictions });
  assert.deepEqual(toRestrictions(profile), restrictions);
});

// Membership storage

test("membership round-trips, keyed by the normalized code", () => {
  const storage = memoryStorage();
  assert.ok(saveMembership(storage, "k7mp3q", { id: 4, token: "abc" }));
  assert.deepEqual(loadMembership(storage, "K7MP3Q"), { id: 4, token: "abc" });
  assert.deepEqual([...storage.data.keys()], ["packplate.group.K7MP3Q.v1"]);
});

test("each group keeps its own membership", () => {
  const storage = memoryStorage();
  saveMembership(storage, "AAAAAA", { id: 1, token: "a" });
  saveMembership(storage, "BBBBBB", { id: 2, token: "b" });
  assert.deepEqual(loadMembership(storage, "AAAAAA"), { id: 1, token: "a" });
  assert.deepEqual(loadMembership(storage, "BBBBBB"), { id: 2, token: "b" });
  forgetMembership(storage, "AAAAAA");
  assert.equal(loadMembership(storage, "AAAAAA"), null);
  assert.deepEqual(loadMembership(storage, "BBBBBB"), { id: 2, token: "b" });
});

test("not joined yet", () => {
  assert.equal(loadMembership(memoryStorage(), "K7MP3Q"), null);
});

for (const raw of [
  "not json",
  "null",
  "[]",
  '"abc"',
  '{"id": 4}',
  '{"token": "abc"}',
  '{"id": "4", "token": "abc"}',
  '{"id": 0, "token": "abc"}',
  '{"id": 1.5, "token": "abc"}',
  '{"id": 4, "token": ""}',
  '{"id": 4, "token": 7}',
]) {
  test(`malformed stored membership ${raw} counts as not joined`, () => {
    const storage = memoryStorage();
    storage.setItem("packplate.group.K7MP3Q.v1", raw);
    assert.equal(loadMembership(storage, "K7MP3Q"), null);
  });
}

test("blocked or missing storage never throws", () => {
  for (const storage of [blockedStorage, null]) {
    assert.equal(
      saveMembership(storage, "K7MP3Q", { id: 1, token: "t" }),
      false,
    );
    assert.equal(loadMembership(storage, "K7MP3Q"), null);
    assert.doesNotThrow(() => forgetMembership(storage, "K7MP3Q"));
  }
});

test("the saved member is found only while still in the group", () => {
  const membership = { id: 2, token: "t" };
  assert.equal(currentMember(session([1, 2, 3]), membership)?.id, 2);
  assert.equal(currentMember(session([1, 3]), membership), null);
  assert.equal(currentMember(session([1, 2]), null), null);
});

// Polling

test("polls only while visible and the group still exists", () => {
  assert.equal(shouldPoll({ hidden: false, gone: false }), true);
  assert.equal(shouldPoll({ hidden: true, gone: false }), false);
  assert.equal(shouldPoll({ hidden: false, gone: true }), false);
  assert.equal(shouldPoll({ hidden: true, gone: true }), false);
});

test("only a 404 means the group is gone", () => {
  assert.ok(isGone(404));
  for (const status of [0, 403, 409, 422, 500, 503]) {
    assert.ok(!isGone(status), String(status));
  }
});

// Display

test("describes restrictions in one line, in a fixed order", () => {
  assert.equal(describeRestrictions(NO_RESTRICTIONS), "No restrictions");
  assert.equal(
    describeRestrictions({
      avoid: ["nuts", "dairy"],
      diets: ["vegan", "halal"],
      min_protein_g: 30,
      max_calories: 800,
      max_sodium_mg: 1500,
    }),
    "Avoids nuts, dairy · Vegan · Halal · 30 g+ protein · under 800 cal · under 1500 mg sodium",
  );
  assert.equal(
    describeRestrictions({ ...NO_RESTRICTIONS, max_calories: 0 }),
    "under 0 cal", // 0 is a real limit, not "no limit"
  );
});

test("every allergen and diet has a label", () => {
  const all = describeRestrictions({
    ...NO_RESTRICTIONS,
    avoid: [
      "dairy",
      "egg",
      "gluten",
      "nuts",
      "pork",
      "seafood",
      "sesame",
      "soy",
    ],
    diets: ["halal", "vegan", "vegetarian"],
  });
  assert.ok(!all.includes("undefined"), all);
});

test("a group is full at max_members", () => {
  const nine = session([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(isFull(nine), false);
  assert.equal(isFull(session([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), true);
  assert.equal(isFull({ ...nine, max_members: 9 }), true);
});

// Out-of-order responses

test("a response older than the last one applied is dropped", () => {
  const order = new ResponseOrder();
  const poll = order.next();
  const afterSave = order.next();
  assert.ok(order.accept(afterSave)); // the newer one lands first
  assert.ok(!order.accept(poll)); // the older poll must not overwrite it
});

test("responses in order are all applied", () => {
  const order = new ResponseOrder();
  const ids = [order.next(), order.next(), order.next()];
  assert.deepEqual(
    ids.map((id) => order.accept(id)),
    [true, true, true],
  );
});

test("a skipped response does not block later ones", () => {
  const order = new ResponseOrder();
  const first = order.next();
  const second = order.next();
  const third = order.next();
  assert.ok(order.accept(first));
  assert.ok(order.accept(third)); // second never came back
  assert.ok(!order.accept(second));
});

// Results order (M3 distance sort)

function location(id: number, everyone_fits: boolean): GroupLocation {
  return {
    id,
    name: `Location ${id}`,
    is_open: true,
    closes_at: null,
    opens_next_at: null,
    items_checked: 1,
    everyone_fits,
    profiles: [],
  };
}

// Server order: everyone-fits first (1, 2, 3), then the rest (4, 5, 6).
const SERVER_ORDER = [
  location(1, true),
  location(2, true),
  location(3, true),
  location(4, false),
  location(5, false),
  location(6, false),
];
const ids = (list: GroupLocation[]) => list.map((l) => l.id);

test("without distances the server's ranking is kept", () => {
  const { everyone, others } = splitResults(SERVER_ORDER, new Map());
  assert.deepEqual(ids(everyone), [1, 2, 3]);
  assert.deepEqual(ids(others), [4, 5, 6]);
});

test("with distances each list is sorted nearest first", () => {
  const distances = new Map([
    [1, 900],
    [2, 100],
    [3, 500],
    [4, 50], // nearest overall, but not everyone fits
    [5, 700],
    [6, 300],
  ]);
  const { everyone, others } = splitResults(SERVER_ORDER, distances);
  assert.deepEqual(ids(everyone), [2, 3, 1]);
  assert.deepEqual(ids(others), [4, 6, 5]);
});

test("locations without coordinates go last, in server order", () => {
  const distances = new Map([
    [3, 200],
    [5, 100],
  ]);
  const { everyone, others } = splitResults(SERVER_ORDER, distances);
  assert.deepEqual(ids(everyone), [3, 1, 2]);
  assert.deepEqual(ids(others), [5, 4, 6]);
});

test("sorting never moves a location between the lists", () => {
  const distances = new Map(SERVER_ORDER.map((l) => [l.id, 1000 - l.id]));
  const { everyone, others } = splitResults(SERVER_ORDER, distances);
  assert.ok(everyone.every((l) => l.everyone_fits));
  assert.ok(others.every((l) => !l.everyone_fits));
  assert.equal(everyone.length + others.length, SERVER_ORDER.length);
});

test("the server's results are not changed", () => {
  const before = ids(SERVER_ORDER);
  splitResults(SERVER_ORDER, new Map([[6, 1]]));
  assert.deepEqual(ids(SERVER_ORDER), before);
});

test("no results, no lists", () => {
  assert.deepEqual(splitResults([], new Map([[1, 10]])), {
    everyone: [],
    others: [],
  });
});

// Joining

function joinDeps(overrides: Partial<Parameters<typeof joinGroup>[1]> = {}) {
  const events: string[] = [];
  const deps = {
    join: async (code: string, nickname: string, restrictions: unknown) => {
      events.push(`join ${code} ${nickname} ${JSON.stringify(restrictions)}`);
      return { id: 7, nickname, token: "tok" };
    },
    remember: (m: { id: number; token: string }) => {
      events.push(`remember ${m.id} ${m.token}`);
      return true;
    },
    refresh: async () => {
      events.push("refresh");
    },
    ...overrides,
  };
  return { events, deps };
}

test("join: joins with the trimmed nickname and full form, remembers, then refreshes", async () => {
  const { events, deps } = joinDeps();
  const outcome = await joinGroup(
    {
      code: "K7MP3Q",
      nickname: "  Kevin ",
      profile: { avoid: ["nuts"], diets: [] },
    },
    deps,
  );
  assert.deepEqual(outcome, { status: "joined", memberId: 7, stored: true });
  assert.deepEqual(events, [
    `join K7MP3Q Kevin ${JSON.stringify({ ...NO_RESTRICTIONS, avoid: ["nuts"] })}`,
    "remember 7 tok",
    "refresh",
  ]);
});

test("join: resolves only after the refresh, so the button resets with the member shown", async () => {
  let finishRefresh = () => {};
  const { deps } = joinDeps({
    refresh: () => new Promise<void>((resolve) => (finishRefresh = resolve)),
  });
  let settled = false;
  const pending = joinGroup(
    { code: "K7MP3Q", nickname: "Kevin", profile: { avoid: [], diets: [] } },
    deps,
  ).then((outcome) => {
    settled = true;
    return outcome;
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(settled, false); // still waiting on the refresh
  finishRefresh();
  assert.deepEqual(await pending, {
    status: "joined",
    memberId: 7,
    stored: true,
  });
});

test("join: a failed refresh still counts as joined", async () => {
  const { deps } = joinDeps({
    refresh: async () => {
      throw new Error("offline");
    },
  });
  const outcome = await joinGroup(
    { code: "K7MP3Q", nickname: "Kevin", profile: { avoid: [], diets: [] } },
    deps,
  );
  assert.deepEqual(outcome, { status: "joined", memberId: 7, stored: true });
});

test("join: blocked storage is reported, but the join stands", async () => {
  const { deps } = joinDeps({ remember: () => false });
  const outcome = await joinGroup(
    { code: "K7MP3Q", nickname: "Kevin", profile: { avoid: [], diets: [] } },
    deps,
  );
  assert.deepEqual(outcome, { status: "joined", memberId: 7, stored: false });
});

test("join: a server error is returned as its message, with nothing remembered", async () => {
  const { events, deps } = joinDeps({
    join: async () => {
      throw new ApiError("That nickname is taken.", 409, null);
    },
  });
  const outcome = await joinGroup(
    { code: "K7MP3Q", nickname: "Sam", profile: { avoid: [], diets: [] } },
    deps,
  );
  assert.deepEqual(outcome, {
    status: "error",
    message: "That nickname is taken.",
  });
  assert.deepEqual(events, []);
});

test("join: a blank nickname never reaches the server", async () => {
  const { events, deps } = joinDeps();
  const outcome = await joinGroup(
    { code: "K7MP3Q", nickname: "   ", profile: { avoid: [], diets: [] } },
    deps,
  );
  assert.equal(outcome.status, "error");
  assert.deepEqual(events, []);
});

// The "you" panel after joining

const ME = { id: 7, token: "tok" };

test("panel: joined but not listed yet says updating, never the join form", () => {
  assert.equal(youPanelView(session([1, 2]), ME, 7), "updating");
});

test("panel: updating even if the stale list looks full", () => {
  const ten = session([1, 2, 3, 4, 5, 6, 8, 9, 10, 11]);
  assert.equal(youPanelView(ten, ME, 7), "updating");
});

test("panel: once a refresh lists the new member, it is theirs", () => {
  assert.equal(youPanelView(session([1, 2, 7]), ME, 7), "member");
  assert.equal(youPanelView(session([1, 2, 7]), ME, null), "member");
});

test("panel: a saved membership the group doesn't list still offers the form", () => {
  // Not joined on this page (say, from an old database): join again.
  assert.equal(youPanelView(session([1, 2]), ME, null), "join");
  assert.equal(youPanelView(session([1, 2]), { id: 9, token: "x" }, 7), "join");
});

test("panel: after the token is forgotten, the join form comes back", () => {
  assert.equal(youPanelView(session([1, 2, 7]), null, 7), "join");
});

test("panel: not joined shows the form, or full when the group is", () => {
  assert.equal(youPanelView(session([1, 2]), null, null), "join");
  const ten = session([1, 2, 3, 4, 5, 6, 8, 9, 10, 11]);
  assert.equal(youPanelView(ten, null, null), "full");
});

test("join: a refresh that doesn't list you yet still returns the new member id", async () => {
  const { deps } = joinDeps({ refresh: async () => {} }); // like a stale poll
  const outcome = await joinGroup(
    { code: "K7MP3Q", nickname: "Kevin", profile: { avoid: [], diets: [] } },
    deps,
  );
  assert.ok(outcome.status === "joined");
  assert.equal(youPanelView(session([1, 2]), ME, outcome.memberId), "updating");
});
