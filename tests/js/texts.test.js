import assert from "node:assert/strict";
import { test } from "node:test";
import { REGIONS, STRINGS, TYPES, describe, explainError, percent, pickLanguage } from "../../src/pcbreport/app/static/js/texts.js";
import { explainResults } from "../../src/pcbreport/app/static/js/explain.js";
import { GLYPHS } from "../../src/pcbreport/app/static/js/lettering-data.js";

test("both languages have the same strings", () => {
  assert.deepEqual(Object.keys(STRINGS.tr).sort(), Object.keys(STRINGS.en).sort());
  for (const key of Object.keys(STRINGS.en)) assert.equal(typeof STRINGS.tr[key], typeof STRINGS.en[key], key);
});

test("every defect name can be drawn in strokes", () => {
  for (const names of Object.values(TYPES)) {
    for (const letter of names.tr + names.en) assert.ok(GLYPHS[letter], `no strokes for ${letter}`);
  }
  assert.equal(Object.keys(TYPES).length, 9);
  assert.equal(Object.keys(REGIONS).length, 9);
});

test("a rule sentence has a Turkish equivalent, anything else stays as written", () => {
  assert.deepEqual(describe("Medium break that interrupts a conductor.", "tr"), {
    text: "İletkeni kesen orta boy kopukluk.",
    lang: "tr",
  });
  assert.equal(describe("Large copper bridge joining two conductors.", "tr").lang, "tr");
  assert.deepEqual(describe("A strange mark.", "tr"), { text: "A strange mark.", lang: "en" });
  assert.equal(describe("Medium break that interrupts a conductor.", "en").text, "Medium break that interrupts a conductor.");
});

test("server errors become plain sentences", () => {
  const prose = explainError("not JSON: Expecting value at character 0", "The image shows a board.", "en");
  assert.match(prose, /ordinary text/);
  const cut = explainError("not JSON: Unterminated string at character 40", '{"defects": [{"type": "op', "en");
  assert.match(cut, /stops before/);
  assert.match(explainError("defects.1.type: 'x' is not one of [...]", "{}", "en"), /Defect 2.*type/);
  assert.match(explainError("defects.0.box: the box has no area", "{}", "tr"), /1\. hata/);
  assert.match(explainError("defects: [] should be non-empty", "{}", "en"), /between 1 and 4/);
  assert.doesNotMatch(explainError("defects: 'none' is not of type 'array'", "{}", "en"), /between/);
  assert.ok(explainError("something new", "{}", "tr").length > 10);
  assert.ok(explainError(null, "", "en").length > 10);
});

test("numbers follow the language", () => {
  assert.equal(percent(0.923, "en"), "92%");
  assert.equal(percent(0.923, "tr"), "%92");
});

test("the browser language picks the default", () => {
  assert.equal(pickLanguage(null, "tr-TR"), "tr");
  assert.equal(pickLanguage(null, "de-DE"), "en");
  assert.equal(pickLanguage("en", "tr-TR"), "en");
  assert.equal(pickLanguage("xx", undefined), "en");
});

const types = ["open", "short", "spur"];
const system = (valid, f1, per) => ({
  valid_json: valid,
  macro_f1: f1,
  macro_f1_ci: [f1 - 0.03, f1 + 0.03],
  location: { mean_iou: 0.4, hit_rate: 0.5 },
  per_type_f1: Object.fromEntries(types.map((t, i) => [t, per[i]])),
});
const summary = {
  test_images: 90,
  types,
  systems: {
    majority: system(1, 0.1, [0.3, 0, 0]),
    base: system(0.02, 0.01, [0, 0, 0]),
    tuned: system(0.98, 0.6, [0.9, 0.6, 0.3]),
  },
  confusion: {
    base: [[0, 0, 0, 30], [0, 0, 0, 30], [0, 0, 0, 30]],
    tuned: [[27, 1, 1, 1], [3, 20, 6, 1], [4, 15, 10, 1]],
  },
};

test("the results sentence is computed from the numbers", () => {
  const text = explainResults(summary, "en").join(" ");
  assert.match(text, /2%.*98%/);
  assert.match(text, /0\.01.*0\.60/);
  assert.match(text, /weakest.*Spur/i);
  assert.match(text, /Short.*15 of 30/);
  assert.match(explainResults(summary, "tr").join(" "), /%98.*Çıkıntı/s);
});

test("the results sentence does not claim a gain that is not there", () => {
  const worse = structuredClone(summary);
  worse.systems.tuned = system(0.01, 0.005, [0.01, 0, 0]);
  const text = explainResults(worse, "en").join(" ");
  assert.doesNotMatch(text, /rose/);
  assert.match(text, /below the fixed answer|does not beat|worse than the fixed answer/i);
});

test("the not-measured note asks for every score the page needs", () => {
  for (const lang of ["en", "tr"]) {
    const { notMeasuredNote, majority } = STRINGS[lang];
    assert.ok(notMeasuredNote.toLocaleLowerCase(lang).includes(majority.toLocaleLowerCase(lang)), lang);
  }
});
