import assert from "node:assert/strict";
import { test } from "node:test";
import { iou, judge } from "../../src/pcbreport/app/static/js/judge.js";

const item = (type, box, region = "center") => ({ type, region, box, description: "x" });
const report = (...defects) => ({ defects });

test("overlap of two boxes", () => {
  assert.equal(iou([0, 0, 10, 10], [0, 0, 10, 10]), 1);
  assert.equal(iou([0, 0, 10, 10], [10, 0, 20, 10]), 0);
  assert.ok(Math.abs(iou([0, 0, 10, 10], [5, 0, 15, 10]) - 1 / 3) < 1e-9);
});

test("same type and enough overlap is a match", () => {
  const result = judge(report(item("open", [40, 40, 60, 60])), report(item("open", [42, 40, 62, 60])));
  assert.equal(result.items[0].kind, "match");
  assert.equal(result.matched, 1);
  assert.deepEqual(result.missed, []);
});

test("each kind of mistake is named", () => {
  const truth = report(item("open", [40, 40, 60, 60]));
  const kind = (guess) => judge(report(guess), truth).items[0].kind;
  assert.equal(kind(item("spur", [40, 40, 60, 60])), "type");
  assert.equal(kind(item("open", [55, 55, 75, 75])), "place");
  assert.equal(kind(item("open", [0, 0, 10, 10])), "place");
  assert.equal(kind(item("spur", [0, 0, 10, 10])), "both");
});

test("a mistake says which label it was compared with", () => {
  const truth = report(item("open", [40, 40, 60, 60]), item("short", [0, 0, 10, 10]));
  const result = judge(report(item("spur", [40, 40, 60, 60])), truth);
  assert.equal(result.items[0].label, 0);
  assert.deepEqual(result.missed, [1]);
});

test("claims beyond the labels are extra", () => {
  const truth = report(item("open", [40, 40, 60, 60]));
  const result = judge(report(item("open", [40, 40, 60, 60]), item("open", [0, 0, 10, 10])), truth);
  assert.deepEqual(result.items.map((i) => i.kind), ["match", "extra"]);
  assert.equal(result.items[1].label, null);
});

test("the best overlap is paired first, whatever the order", () => {
  const truth = report(item("open", [0, 0, 20, 20]), item("open", [15, 0, 35, 20]));
  const guess = report(item("open", [14, 0, 34, 20]), item("open", [0, 0, 20, 20]));
  const result = judge(guess, truth);
  assert.deepEqual(result.items.map((i) => i.label), [1, 0]);
  assert.equal(result.matched, 2);
});
