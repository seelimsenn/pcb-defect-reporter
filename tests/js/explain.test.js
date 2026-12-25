import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isMeasured } from "../../src/pcbreport/app/static/js/explain.js";

const summary = JSON.parse(readFileSync(new URL("../fixtures/ui/results/summary.json", import.meta.url)));

test("a summary with the fixed answer, before and after can be shown", () => {
  assert.equal(isMeasured(summary), true);
});

test("a missing or half-finished evaluation counts as not measured yet", () => {
  assert.equal(isMeasured(null), false);
  assert.equal(isMeasured({ available: false }), false);
  for (const missing of ["majority", "base", "tuned"]) {
    const { [missing]: _, ...systems } = summary.systems;
    assert.equal(isMeasured({ ...summary, systems }), false, `without ${missing}`);
  }
});

test("an extra system in the summary does no harm", () => {
  const systems = { ...summary.systems, base_json: summary.systems.base };
  assert.equal(isMeasured({ ...summary, systems }), true);
});
