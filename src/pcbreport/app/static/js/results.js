// The measured results: what changed with training, and what the model confuses.
import { el, svg } from "./dom.js";
import { explainResults, isMeasured } from "./explain.js";
import { CODES, STRINGS, decimal, percent, typeName } from "./texts.js";

const at = (value) => `${(value * 100).toFixed(2)}%`;

/** One row of the plot: a copper trace from the score before training to the score after it. */
function plot({ majority, base, tuned }, interval) {
  const line = (x1, x2, y, attributes) => svg("line", { x1: at(x1), x2: at(x2), y1: y, y2: y, ...attributes });
  const post = (x, half, name) => svg("line", { class: name, x1: at(x), x2: at(x), y1: 18 - half, y2: 18 + half });
  const grid = [0, 0.5, 1].map((x) => svg("line", { class: "grid", x1: at(x), x2: at(x), y1: "-100", y2: "200" }));
  const spread = interval
    ? [line(interval[0], interval[1], 29, { class: "spread" })]
    : [];
  return svg(
    "svg",
    { class: "plot", height: 36, "aria-hidden": "true" },
    ...grid,
    post(majority, 9, "fixed"),
    line(base, tuned, 18, { class: "run", pathLength: 1 }),
    svg("circle", { class: "ring", cx: at(base), cy: 18, r: 5 }),
    svg("circle", { class: "solid after", cx: at(tuned), cy: 18, r: 6.5 }),
    ...spread,
  );
}

function keyGlyph(kind) {
  const shape = {
    majority: () => svg("line", { class: "fixed", x1: 8, x2: 8, y1: 1, y2: 15 }),
    base: () => svg("circle", { class: "ring", cx: 8, cy: 8, r: 5 }),
    tuned: () => svg("circle", { class: "solid", cx: 8, cy: 8, r: 6.5 }),
  }[kind]();
  return svg("svg", { class: "key", viewBox: "0 0 16 16", "aria-hidden": "true" }, shape);
}

function measuresTable({ systems: saved, types }, lang) {
  const t = STRINGS[lang];
  // Before training there are no reports; its type scores come from the names in its text.
  const systems = { ...saved, base: { ...saved.base, ...saved.base.named } };
  const { tuned } = systems;
  const each = (read) => Object.fromEntries(["majority", "base", "tuned"].map((s) => [s, read(systems[s])]));
  const share = (value) => percent(value, lang);
  const score = (value) => decimal(value, lang);

  const row = (name, hint, values, format, interval) =>
    el(
      "tr",
      {},
      el("th", { scope: "row" }, name, hint ? el("small", {}, hint) : null),
      el("td", { class: "plot-cell" }, plot(values, interval)),
      ...["majority", "base", "tuned"].map((s) => el("td", { class: s }, format(values[s]))),
    );

  const [low, high] = tuned.macro_f1_ci;
  const whole = [
    row(t.validName, t.validHint, each((s) => s.valid_json), share),
    row(t.f1Name, t.f1Hint(score(low), score(high)), each((s) => s.macro_f1), score, tuned.macro_f1_ci),
    row(t.placeName, t.placeHint, each((s) => s.location.hit_rate), share),
  ];
  const ranked = [...types].sort((a, b) => tuned.per_type_f1[b] - tuned.per_type_f1[a]);
  const perType = ranked.map((type) =>
    row(typeName(type, lang), null, each((s) => s.per_type_f1[type] ?? 0), score),
  );
  const scale = el("td", { class: "scale", "aria-hidden": "true" });
  for (const value of [0, 0.5, 1]) scale.append(el("span", {}, decimal(value, lang, value === 0.5 ? 1 : 0)));
  const head = [["majority", t.majority], ["base", t.before], ["tuned", t.after]].map(([kind, name]) =>
    el("th", { scope: "col", class: kind }, keyGlyph(kind), el("span", {}, name)),
  );
  return el(
    "table",
    { class: "measures" },
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, el("span", { class: "hidden" }, t.measure)), scale, ...head)),
    el("tbody", {}, ...whole),
    el(
      "tbody",
      {},
      el("tr", { class: "group" }, el("th", { scope: "rowgroup", colspan: 5 }, t.perType)),
      ...perType,
    ),
  );
}

// Five steps of one hue. The jump in the middle keeps the numbers readable on every step.
const STEPS = [
  { upTo: 0, name: "none" },
  { upTo: 0.1, name: "low" },
  { upTo: 0.25, name: "some" },
  { upTo: 0.5, name: "half" },
  { upTo: 0.75, name: "most" },
  { upTo: 1, name: "all" },
];
const stepFor = (share) => STEPS.find((step) => share <= step.upTo + 1e-9).name;

function matrixTable({ types, confusion }, system, lang, say) {
  const t = STRINGS[lang];
  const code = (type) => CODES[type] ?? type;
  const headCell = (type) =>
    el(
      "th",
      { scope: "col" },
      el("abbr", { title: typeName(type, lang), "aria-hidden": "true" }, code(type)),
      el("span", { class: "hidden" }, typeName(type, lang)),
    );
  const none = el(
    "th",
    { scope: "col", class: "no-report" },
    el("span", { "aria-hidden": "true" }, t.noReportShort),
    el("span", { class: "hidden" }, t.noReport),
  );
  const rows = confusion[system].map((counts, r) => {
    const total = counts.reduce((sum, n) => sum + n, 0);
    const truth = typeName(types[r], lang);
    const cells = counts.map((count, c) => {
      const words = types[c] ? t.cell(count, truth, typeName(types[c], lang)) : t.cellNone(count, truth);
      const step = count ? stepFor(count / total) : "none";
      const number = el("span", { class: count ? null : "hidden" }, String(count));
      const cell = el("td", { class: `${step}${r === c ? " right" : ""}` }, number);
      cell.addEventListener("pointerenter", () => say(words));
      cell.addEventListener("click", () => say(words));
      return cell;
    });
    const name = el("th", { scope: "row" }, el("span", {}, truth), el("abbr", { "aria-hidden": "true" }, code(types[r])));
    return el("tr", {}, name, ...cells);
  });
  const head = el("tr", {}, el("th", { scope: "col" }, el("span", { class: "hidden" }, t.trueType)));
  head.append(...types.map(headCell), none);
  return el("table", { class: "matrix" }, el("thead", {}, head), el("tbody", {}, ...rows));
}

function matrixSection(summary, lang, view) {
  const t = STRINGS[lang];
  const caption = el("p", { class: "cell-words soft", "aria-live": "off" });
  const holder = el("div", { class: "matrix-holder" });
  const draw = () => {
    caption.textContent = t.matrixNote;
    const table = matrixTable(summary, view.system, lang, (words) => (caption.textContent = words));
    table.addEventListener("pointerleave", () => (caption.textContent = t.matrixNote));
    holder.replaceChildren(table);
  };
  const choice = (system, name) => {
    const input = el("input", { type: "radio", name: "matrix-system", value: system });
    input.checked = view.system === system;
    input.addEventListener("change", () => {
      view.system = system;
      draw();
    });
    return el("label", {}, input, el("span", {}, name));
  };
  draw();
  return el(
    "div",
    { class: "confusion" },
    el("h3", {}, t.matrixHeading),
    el(
      "fieldset",
      { class: "switch" },
      el("legend", { class: "hidden" }, t.whichAnswer),
      choice("base", t.base),
      choice("tuned", t.tuned),
    ),
    holder,
    el("p", { class: "matrix-key soft" }, summary.types.map((type) => `${CODES[type]} ${typeName(type, lang)}`).join(", ") + "."),
    caption,
  );
}

const view = { system: "tuned" };

export function renderResults(section, summary, lang) {
  const t = STRINGS[lang];
  const heading = el("h2", { id: "results-heading" }, t.resultsHeading);
  if (!isMeasured(summary)) {
    section.replaceChildren(
      heading,
      el("div", { class: "findings" }, el("p", {}, t.notMeasured + "."), el("p", { class: "soft" }, t.notMeasuredNote)),
    );
    return;
  }
  const isTest = summary.created === "FIXTURE";
  section.replaceChildren(
    heading,
    el(
      "div",
      { class: "findings" },
      isTest ? el("p", { class: "test-note" }, t.resultsTest) : el("p", { class: "soft" }, t.measuredOn(summary.test_images)),
      el("p", { class: "finding" }, explainResults(summary, lang).join(" ")),
    ),
    el("div", { class: "scores" }, measuresTable(summary, lang), el("p", { class: "soft" }, t.majorityNote)),
    matrixSection(summary, lang, view),
  );
}
