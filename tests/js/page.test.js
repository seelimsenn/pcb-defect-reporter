import assert from "node:assert/strict";
import { test } from "node:test";
import { ease, pairKeys, tally } from "../../src/pcbreport/app/web/js/board.js";
import { regionOf } from "../../src/pcbreport/app/web/js/how.js";
import { countNames } from "../../src/pcbreport/app/web/js/sections.js";
import { TEXT, TYPES } from "../../src/pcbreport/app/web/js/text.js";

const box = (x, y) => ({ box: [x - 4, y - 4, x + 4, y + 4] });

test("each old box slides into the new box nearest to it", () => {
  const keys = pairKeys([box(50, 50), box(80, 80)], [box(82, 79), box(20, 20)]);
  assert.deepEqual(keys.olds, ["old-0", "old-1"]);
  assert.deepEqual(keys.news, ["old-1", "old-0"]);
});

test("boxes without a partner keep their own key", () => {
  assert.deepEqual(pairKeys([], [box(10, 10), box(20, 20)]).news, ["new-0", "new-1"]);
  assert.deepEqual(pairKeys([box(50, 50)], [box(48, 52), box(10, 10)]).news, ["old-0", "new-1"]);
});

test("the movement starts and ends still", () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(0.5), 0.5);
  assert.equal(ease(1), 1);
});

test("the nine places are named as the reports name them", () => {
  assert.equal(regionOf([0, 0, 10, 10]), "top left");
  assert.equal(regionOf([45, 45, 55, 55]), "center");
  assert.equal(regionOf([90, 40, 100, 60]), "middle right");
  assert.equal(regionOf([96, 96, 100, 100]), "bottom right");
});

test("both languages say the same things", () => {
  assert.deepEqual(Object.keys(TEXT.tr).sort(), Object.keys(TEXT.en).sort());
  assert.deepEqual(Object.keys(TEXT.tr.errors).sort(), Object.keys(TEXT.en.errors).sort());
  assert.deepEqual(Object.keys(TEXT.tr.where).sort(), Object.keys(TEXT.en.where).sort());
});

test("every type has a name, a description and a reason in both languages", () => {
  assert.equal(Object.keys(TYPES).length, 9);
  for (const type of Object.values(TYPES)) {
    for (const lang of ["en", "tr"]) assert.equal(type[lang].filter(Boolean).length, 3);
  }
});

test("every word the page asks for exists", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../../src/pcbreport/app/web/index.html", import.meta.url), "utf8");
  for (const [, key] of page.matchAll(/data-(?:text|label)="(\w+)"/g)) {
    assert.ok(TEXT.en[key] !== undefined, key);
  }
});

test("a mistake is counted as missed, extra or wrongly named", () => {
  const at = (type, x) => ({ type, box: [x, 10, x + 20, 30] });
  assert.deepEqual(tally([at("open", 10)], [at("open", 12)]), { missed: 0, extra: 0, wrongType: 0 });
  assert.deepEqual(tally([at("open", 10)], [at("short", 12)]), { missed: 0, extra: 0, wrongType: 1 });
  assert.deepEqual(tally([at("open", 10), at("spur", 60)], [at("open", 10)]), { missed: 1, extra: 0, wrongType: 0 });
  assert.deepEqual(tally([at("open", 10)], [at("open", 70)]), { missed: 1, extra: 1, wrongType: 0 });
});

test("a type found several times is counted, not repeated", () => {
  assert.equal(countNames(["mouse_bite", "mouse_bite", "mouse_bite"], "tr"), "3 fare ısırığı");
  assert.equal(countNames(["spur", "open", "spur"], "tr"), "2 çıkıntı, 1 açık devre");
  assert.equal(countNames(["short", "open"], "tr"), "Kısa devre, Açık devre");
  assert.equal(countNames(["short", "short"], "en"), "2 × short");
});
