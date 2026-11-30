import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { API_URL, ApiError } from "../src/lib/api.ts";
import { groupApi } from "../src/lib/groupSessionApi.ts";

interface Call {
  url: string;
  method: string;
  body: unknown;
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

// Replaces fetch with one that records the call and answers `status`/`payload`.
function answer(status: number, payload: unknown): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? "GET",
      body:
        init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    return new Response(JSON.stringify(payload), { status });
  }) as typeof fetch;
  return calls;
}

const RESTRICTIONS = {
  avoid: ["nuts" as const],
  diets: [],
  min_protein_g: null,
  max_calories: null,
  max_sodium_mg: null,
};

test("create posts to /group-sessions", async () => {
  const calls = answer(201, { code: "K7MP3Q", expires_at: "x" });
  assert.deepEqual(await groupApi.create(), {
    code: "K7MP3Q",
    expires_at: "x",
  });
  assert.deepEqual(calls, [
    { url: `${API_URL}/group-sessions`, method: "POST", body: {} },
  ]);
});

test("get reads the session", async () => {
  const calls = answer(200, { code: "K7MP3Q" });
  await groupApi.get("K7MP3Q");
  assert.deepEqual(calls, [
    { url: `${API_URL}/group-sessions/K7MP3Q`, method: "GET", body: undefined },
  ]);
});

test("join sends the nickname and restrictions", async () => {
  const calls = answer(201, { id: 1, nickname: "Sam", token: "t" });
  const joined = await groupApi.join("K7MP3Q", "Sam", RESTRICTIONS);
  assert.equal(joined.token, "t");
  assert.deepEqual(calls, [
    {
      url: `${API_URL}/group-sessions/K7MP3Q/members`,
      method: "POST",
      body: { nickname: "Sam", restrictions: RESTRICTIONS },
    },
  ]);
});

test("updateRestrictions posts the token and the full form", async () => {
  const calls = answer(200, { id: 4, nickname: "Sam", restrictions: {} });
  await groupApi.updateRestrictions("K7MP3Q", 4, "secret", RESTRICTIONS);
  assert.deepEqual(calls, [
    {
      url: `${API_URL}/group-sessions/K7MP3Q/members/4/restrictions`,
      method: "POST",
      body: { token: "secret", restrictions: RESTRICTIONS },
    },
  ]);
});

test("codes are escaped in the path", async () => {
  const calls = answer(404, { detail: "nope" });
  await assert.rejects(groupApi.get("A/B"));
  assert.equal(calls[0].url, `${API_URL}/group-sessions/A%2FB`);
});

for (const [status, detail] of [
  [404, "This group doesn't exist or has expired."],
  [409, "That nickname is taken."],
  [409, "This group is full (10 people)."],
  [403, "You can only change your own restrictions."],
] as const) {
  test(`a ${status} carries the server's message: ${detail}`, async () => {
    answer(status, { detail });
    await assert.rejects(groupApi.join("K7MP3Q", "Sam", RESTRICTIONS), (e) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.status, status);
      assert.equal(e.message, detail);
      return true;
    });
  });
}

test("a 422 (detail is a list) falls back to a generic message", async () => {
  answer(422, { detail: [{ msg: "bad" }] });
  await assert.rejects(groupApi.join("K7MP3Q", "", RESTRICTIONS), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.status, 422);
    assert.equal(e.message, "Something went wrong (422).");
    return true;
  });
});

test("an unreachable server is status 0", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  await assert.rejects(groupApi.get("K7MP3Q"), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.status, 0);
    assert.match(e.message, /Can’t reach the PackPlate server/);
    return true;
  });
});
