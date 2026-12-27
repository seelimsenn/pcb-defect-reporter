import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { bandOf, byType, compare, grid, missingExamples, mistakes, overlap, piece, sortFiles, squared, toCsv } from "../../src/pcbreport/app/web/js/rules.js";
import { TEXT, TYPES } from "../../src/pcbreport/app/web/js/text.js";

const web = new URL("../../src/pcbreport/app/web/", import.meta.url);
const examples = JSON.parse(await readFile(new URL("../../examples/examples.json", import.meta.url), "utf8"));
const at = (type, x) => ({ type, box: [x, 10, x + 20, 30] });

test("the page counts the saved examples as the builder did", () => {
  const sum = { photos: 0, found: 0, labelled: 0, right: 0, wrong_type: 0, missed: 0, extra: 0, empty: 0 };
  for (const photo of examples.photos) {
    const { boxes, missed } = compare(photo);
    sum.photos += 1;
    sum.found += photo.new.length;
    sum.labelled += photo.truth.length;
    sum.right += boxes.filter((b) => b.ok).length;
    sum.wrong_type += boxes.filter((b) => b.type && !b.ok).length;
    sum.extra += boxes.filter((b) => !b.type).length;
    sum.missed += missed.length;
    sum.empty += photo.new.length ? 0 : 1;
  }
  assert.deepEqual(sum, examples.counts);
});

test("a mistake is counted as missed, extra or wrongly named", () => {
  const count = (truth, found) => mistakes({ truth, new: found });
  assert.deepEqual(count([at("open", 10)], [at("open", 12)]), { missed: 0, extra: 0, wrongType: 0 });
  assert.deepEqual(count([at("open", 10)], [at("short", 12)]), { missed: 0, extra: 0, wrongType: 1 });
  assert.deepEqual(count([at("open", 10), at("spur", 60)], [at("open", 10)]), { missed: 1, extra: 0, wrongType: 0 });
  assert.deepEqual(count([at("open", 10)], [at("open", 70)]), { missed: 1, extra: 1, wrongType: 0 });
});

test("a photo without labels has nothing to miss", () => {
  assert.deepEqual(compare({ new: [at("open", 10)], truth: null }), { boxes: [{ ok: false, type: null }], missed: [] });
});

test("the piece around a box is square and stays on the photo", () => {
  assert.equal(overlap([0, 0, 10, 10], [20, 20, 30, 30]), 0);
  assert.equal(overlap([0, 0, 10, 10], [0, 0, 10, 10]), 1);
  assert.deepEqual(piece([0, 0, 4, 4]), { side: 16, x: 0, y: 0 });
  assert.deepEqual(piece([90, 40, 100, 80]), { side: 50, x: 50, y: 35 });
});

test("a box of a wide or tall photo lands on the same spot of its square", () => {
  assert.deepEqual(squared([0, 0, 100, 100], 200, 100), [0, 25, 100, 75]);
  assert.deepEqual(squared([50, 0, 100, 50], 100, 200), [50, 0, 75, 50]);
  assert.deepEqual(squared([10, 20, 30, 40], 90, 90), [10, 20, 30, 40]);
});

test("a score belongs to the highest level it reaches", () => {
  const bands = [{ from: 0.48 }, { from: 0.55 }, { from: 0.65 }];
  assert.equal(bandOf(bands, 0.48), bands[0]);
  assert.equal(bandOf(bands, 0.6), bands[1]);
  assert.equal(bandOf(bands, 0.9), bands[2]);
});

test("the wall of photos fits the room and can take any number", () => {
  const whole = grid(120, 1400, 700, 2, { full: true });
  assert.equal(120 % whole.c, 0);
  assert.ok(whole.h <= 700 && whole.c * (whole.s + 2) - 2 <= 1400.001);
  const odd = grid(7, 1400, 700, 2, { most: 250 });
  assert.ok(odd.s <= 250 && odd.h <= 700);
  assert.equal(grid(1, 360, 600, 2, { most: 250 }).s, 250);
  assert.ok(grid(13, 360, 500, 2, { most: 250 }).c < 13);
});

test("types are counted in the order they appear", () => {
  assert.deepEqual([...byType(["spur", "open", "spur"])], [["spur", 2], ["open", 1]]);
});

test("the table cannot smuggle a formula into a spreadsheet", () => {
  const file = toCsv([["photo", "n"], ["=1+1;x", -3], ['a"b', ""]]);
  assert.equal(file, '\ufeffphoto;n\r\n"\'=1+1;x";-3\r\n"a""b";');
});

test("files that cannot be inspected are named with the reason", () => {
  const file = (name, size = 10, path = "") => ({ name, size, webkitRelativePath: path });
  const { take, skipped } = sortFiles([
    file("b.jpg"), file("a.PNG"), file(".DS_Store"), file("notes.txt"), file("big.webp", 11 * 1024 * 1024),
  ]);
  assert.deepEqual(take.map((t) => t.name), ["a.PNG", "b.jpg"]);
  assert.deepEqual(skipped, [{ name: "big.webp", code: "too_large" }, { name: "notes.txt", code: "unsupported_type" }]);
  const many = Array.from({ length: 502 }, (_, i) => file(`${i}.jpg`, 10, `set/${i}.jpg`));
  const over = sortFiles(many);
  assert.equal(over.take.length, 500);
  assert.deepEqual(over.skipped.map((s) => s.name), ["set/500.jpg", "set/501.jpg"]);
});

test("both languages say the same things", () => {
  assert.deepEqual(Object.keys(TEXT.tr).sort(), Object.keys(TEXT.en).sort());
  assert.deepEqual(Object.keys(TEXT.tr.errors).sort(), Object.keys(TEXT.en.errors).sort());
  assert.equal(TEXT.tr.limitList.length, TEXT.en.limitList.length);
  for (const [key, value] of Object.entries(TEXT.tr)) assert.equal(typeof value, typeof TEXT.en[key], key);
});

test("every type has a name and descriptions in both languages", () => {
  assert.equal(Object.keys(TYPES).length, 9);
  for (const type of Object.values(TYPES)) {
    for (const lang of ["en", "tr"]) assert.deepEqual(Object.keys(type[lang]), ["name", "plain", "what", "why"]);
  }
});

test("every word the page asks for exists", async () => {
  const page = await readFile(new URL("index.html", web), "utf8");
  for (const [, key] of page.matchAll(/data-(?:text|label)="(\w+)"/g)) assert.ok(TEXT.tr[key] !== undefined, key);
  for (const name of ["belt", "panel", "own", "about", "main"]) {
    const script = await readFile(new URL(`js/${name}.js`, web), "utf8");
    for (const [, key] of script.matchAll(/(?<![./\w])(?:t\(\)|text)\.([a-zA-Z_]\w*)/g)) {
      if (key === "length") continue;
      assert.ok(TEXT.tr[key] !== undefined, `${name}.js: ${key}`);
    }
  }
});

test("a missing examples file is told apart and explained in both languages", () => {
  // what the server answers when examples.json is missing (tests/test_server.py checks the same)
  assert.equal(missingExamples({ photos: [], types: [] }), true);
  assert.equal(missingExamples({ items: [], types: [] }), true);
  assert.equal(missingExamples({ photos: [{ id: "a" }] }), false);
  for (const words of Object.values(TEXT)) assert.match(words.noExamples, /examples\/examples\.json.*pcbreport\.gallery/);
});
