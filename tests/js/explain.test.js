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

test("when saved, the format-forced untrained score is told too", () => {
  const forced = { ...summary.systems.base, macro_f1: 0.12 };
  const told = explainResults({ ...summary, systems: { ...summary.systems, base_json: forced } }, "en");
  assert.ok(told.some((s) => s.includes("forced to follow the report format") && s.includes("0.12")));
  assert.ok(!explainResults(summary, "en").some((s) => s.includes("forced")));
});

test("the forced score ignores the box rule when that reading is saved", () => {
  const forced = { ...summary.systems.base, macro_f1: 0, forgiving: { macro_f1: 0.12 } };
  const told = explainResults({ ...summary, systems: { ...summary.systems, base_json: forced } }, "en");
  assert.ok(told.some((s) => s.includes("forced to follow the report format") && s.includes("0.12")));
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
