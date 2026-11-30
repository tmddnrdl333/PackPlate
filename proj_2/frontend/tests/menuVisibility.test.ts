import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleSizes } from "../src/lib/menuVisibility.ts";
import type { ItemResult, Verdict } from "../src/lib/types";

interface Size {
  id: number;
  results?: ItemResult[];
}

function size(id: number, verdict: Verdict): Size {
  return { id, results: [{ verdict, reasons: [] }] };
}

const fits = size(1, "fits");
const incomplete = size(2, "incomplete");
const conflict = size(3, "conflicts");
const unchecked: Size = { id: 4 };

test("confirmed matches keep only individually matching serving sizes", () => {
  const sizes = Object.freeze([conflict, fits, incomplete, unchecked]);
  assert.deepEqual(visibleSizes(sizes, "confirmed"), [fits]);
  assert.deepEqual(
    visibleSizes([conflict, incomplete, unchecked], "confirmed"),
    [],
  );
});

test("hide known conflicts preserves size warnings on visible dishes", () => {
  const mixed = [conflict, incomplete, fits];
  assert.equal(visibleSizes(mixed, "without-conflicts"), mixed);
  assert.deepEqual(visibleSizes([conflict], "without-conflicts"), []);
  assert.deepEqual(visibleSizes([unchecked], "without-conflicts"), [unchecked]);
});

test("all items also includes unchecked sizes when profile filtering is off", () => {
  const sizes = [fits, incomplete, conflict, unchecked];
  assert.equal(visibleSizes(sizes, "all"), sizes);
});
