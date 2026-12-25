import assert from "node:assert/strict";
import { test } from "node:test";
import { placeTag } from "../../src/pcbreport/app/static/js/place-tag.js";

const frame = { x1: 0, y1: 0, x2: 400, y2: 400 };
const box = { x1: 300, y1: 40, x2: 330, y2: 70 };
const size = { width: 100, height: 24 };
const overlaps = (tag, r) => tag.x1 < r.x2 && tag.x2 > r.x1 && tag.y1 < r.y2 && tag.y2 > r.y1;

test("a name sits above its place when nothing is in the way", () => {
  const tag = placeTag(box, size, frame, { places: [box], copper: [] });
  assert.ok(tag.y2 <= box.y1);
});

test("a name steps aside instead of covering a trace", () => {
  const trace = { x1: 150, y1: 14, x2: 400, y2: 16 };
  const tag = placeTag(box, size, frame, { places: [box], copper: [trace] });
  assert.equal(overlaps(tag, trace), false);
  assert.ok(tag.y1 >= box.y2);
});

test("covering a trace is better than covering another place", () => {
  const trace = { x1: 0, y1: 14, x2: 400, y2: 16 };
  const below = { x1: 150, y1: 80, x2: 400, y2: 130 };
  const tag = placeTag(box, size, frame, { places: [box, below], copper: [trace] });
  assert.equal(overlaps(tag, below), false);
});

test("a name never leaves the photo", () => {
  const corner = { x1: 380, y1: 0, x2: 400, y2: 20 };
  const tag = placeTag(corner, size, frame, { places: [corner], copper: [] });
  assert.ok(tag.x1 >= 0 && tag.y1 >= 0 && tag.x2 <= 400 && tag.y2 <= 400);
});
