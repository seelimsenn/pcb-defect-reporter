import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { explainResults, isMeasured } from "../../src/pcbreport/app/static/js/explain.js";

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

const withSystems = (change) => ({ ...summary, systems: { ...summary.systems, ...change } });

test("the type names in the untrained text count as the score before training", () => {
  const base = { ...summary.systems.base, named: { macro_f1: 0.17, per_type_f1: {} } };
  const told = explainResults(withSystems({ base }), "en");
  assert.ok(told.some((s) => s.includes("from 0.17 to")), told.join(" "));
  assert.ok(told.some((s) => s.includes("type names in its text")));
  assert.ok(!explainResults(summary, "en").some((s) => s.includes("type names in its text")));
});

test("the fixed answer is compared right after the trained score", () => {
  const told = explainResults(summary, "en");
  const score = told.findIndex((s) => s.startsWith("The average type score"));
  assert.ok(told[score + 1].includes("fixed answer"), told.join(" "));
});

test("boxes that pile up in the middle are told", () => {
  const boxes = { center_share: 0.63, label_center_share: 0.41 };
  const tuned = { ...summary.systems.tuned, boxes };
  const told = explainResults(withSystems({ tuned }), "en").join(" ");
  assert.ok(told.includes("63%") && told.includes("41%"), told);
});

test("how often the box lands on the labelled spot is told", () => {
  const found = (hit_rate) => ({ ...summary.systems.tuned.location, hit_rate });
  const systems = {
    ...summary.systems,
    tuned: { ...summary.systems.tuned, location: found(0.132) },
    majority: { ...summary.systems.majority, location: found(0.058) },
  };
  const told = explainResults({ ...summary, systems }, "en").find((s) => s.startsWith("Placing is weak"));
  assert.ok(told?.includes("13%") && told.includes("6%"), told);
});
