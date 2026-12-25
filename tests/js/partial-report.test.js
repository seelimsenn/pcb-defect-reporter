import assert from "node:assert/strict";
import { test } from "node:test";
import { readPartial } from "../../src/pcbreport/app/static/js/partial-report.js";

const FULL =
  '{"defects": [{"type": "open", "region": "center", "box": [40, 41, 58, 60], ' +
  '"description": "Medium break that interrupts a conductor."}, ' +
  '{"type": "spur", "region": "top left", "box": [2, 3, 9, 10], "description": "Small \\"x\\"."}]}';

test("a finished report gives every field", () => {
  const { items, complete } = readPartial(FULL);
  assert.equal(complete, true);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].box, [40, 41, 58, 60]);
  assert.equal(items[1].description, 'Small "x".');
});

test("a value counts only when it is complete", () => {
  const upTo = (piece) => readPartial(FULL.slice(0, FULL.indexOf(piece) + piece.length)).items;
  assert.deepEqual(upTo('"defects": ['), []);
  assert.deepEqual(upTo('"type": "ope'), [{}]);
  assert.deepEqual(upTo('"type": "open"'), [{ type: "open" }]);
  assert.deepEqual(upTo("[40, 41, 58, 60"), [{ type: "open", region: "center" }]);
  assert.deepEqual(upTo("[40, 41, 58, 60]")[0].box, [40, 41, 58, 60]);
});

test("fields never change or disappear while the text grows", () => {
  let before = [];
  for (let end = 0; end <= FULL.length; end += 1) {
    const { items } = readPartial(FULL.slice(0, end));
    before.forEach((item, index) => {
      for (const [key, value] of Object.entries(item)) assert.deepEqual(items[index][key], value);
    });
    before = items;
  }
  assert.equal(before.length, 2);
});

test("prose, empty text and stray braces give nothing", () => {
  for (const text of ["", "   ", "The board {has} a scratch.", "[1, 2]", "{", '{"a": 1}', "null"]) {
    assert.deepEqual(readPartial(text).items, [], text);
  }
});

test("a code fence and words around the report are skipped", () => {
  const { items, complete } = readPartial("Sure! {ok}\n```json\n" + FULL + "\n```");
  assert.equal(items.length, 2);
  assert.equal(complete, true);
});

test("truncated text keeps what was finished", () => {
  const { items, complete } = readPartial(FULL.slice(0, FULL.indexOf("Small") + 3));
  assert.equal(complete, false);
  assert.deepEqual(items[1], { type: "spur", region: "top left", box: [2, 3, 9, 10] });
});

test("extra keys and wrong kinds of values are left out", () => {
  const text =
    '{"note": {"defects": 3}, "defects": [{"severity": "high", "type": 7, "region": "center", ' +
    '"box": [1, 2, 3], "description": null}, "loose text", {"type": "short"}], "more": []}';
  const { items, complete } = readPartial(text);
  assert.deepEqual(items, [{ region: "center" }, { type: "short" }]);
  assert.equal(complete, true);
});

test("broken syntax stops the reading without throwing", () => {
  const { items, complete } = readPartial('{"defects": [{"type": "open", region: "center"}]}');
  assert.deepEqual(items, [{ type: "open" }]);
  assert.equal(complete, false);
});
