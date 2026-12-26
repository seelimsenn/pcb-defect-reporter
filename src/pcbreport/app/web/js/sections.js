// The nine types, the measured results and the mistakes.

import { Board, tally } from "./board.js";
import { TEXT, TYPES } from "./text.js";

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function picture(url, alt, marks) {
  const figure = el("figure", { className: "board" });
  const board = new Board(figure);
  board.show(url, alt);
  board.draw(marks, { animate: false });
  return { figure, board };
}

/** "3 fare ısırığı" instead of the same name three times over. */
export function countNames(types, lang) {
  const counts = new Map();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  const repeated = counts.size < types.length;
  return [...counts]
    .map(([type, n]) => {
      const name = TYPES[type][lang][0];
      if (!repeated) return name;
      const low = name.toLocaleLowerCase(lang);
      return lang === "tr" ? `${n} ${low}` : `${n} × ${low}`;
    })
    .join(", ");
}

export function renderTypes(list, gallery, lang) {
  list.replaceChildren(
    ...(gallery.types ?? []).map((example) => {
      const [name, what, why] = TYPES[example.type][lang];
      const { figure } = picture(`/examples/${example.image}`, name, [
        { key: "label", box: example.box, kind: "new" },
      ]);
      return el("li", {}, figure, el("div", {}, el("h3", { textContent: name }), el("p", { textContent: what }), el("p", { textContent: why })));
    }),
  );
}

const out100 = (share) => String(Math.round(100 * share));

export function renderResults(results, lang) {
  const t = TEXT[lang];
  $("results").hidden = !results;
  if (!results) return;
  const before = results.systems.old;
  const after = results.systems[results.settings.method];
  $("results-lead").textContent = t.resultsLead(results.test_images.toLocaleString(lang));
  const rows = [
    [t.rowPlace, (s) => s.location.hit_rate, t.rowPlaceHow],
    [t.rowType, (s) => s.macro_f1, t.rowTypeHow],
    [t.rowFull, (s) => s.fully_right, t.rowFullHow],
  ];
  $("numbers").replaceChildren(
    el(
      "table",
      { className: "numbers" },
      el("thead", {}, el("tr", {}, el("td"), el("th", { scope: "col", textContent: t.oldHead }), el("th", { scope: "col", textContent: t.newHead }))),
      el(
        "tbody",
        {},
        ...rows.map(([name, value, how]) =>
          el(
            "tr",
            {},
            el("th", { scope: "row" }, el("span", { textContent: name }), el("small", { textContent: how })),
            el("td", { className: "is-old", textContent: out100(value(before)) }),
            el("td", { className: "is-new", textContent: out100(value(after)) }),
          ),
        ),
      ),
    ),
  );
  $("results-note").textContent = t.resultsNote(100 - Math.round(100 * after.location.hit_rate));

  const paper = Object.entries(results.paper.models);
  const number = (v) => v.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const line = (name, values, head = false) =>
    el(
      "tr",
      {},
      el(head ? "th" : "td", { textContent: name }),
      ...values.map((v, i) => el(head ? "th" : "td", { className: !head && i === 0 ? "is-new" : "", textContent: typeof v === "number" ? number(v) : v })),
    );
  $("detail").replaceChildren(
    el("p", { textContent: t.detailMap }),
    el(
      "div",
      { className: "scroll" },
      el(
        "table",
        {},
        el("thead", {}, line(t.typeHead, [t.oursHead, ...paper.map(([name]) => name)], true)),
        el(
          "tbody",
          {},
          ...Object.keys(TYPES).map((type) =>
            line(TYPES[type][lang][0], [results.map50.per_type[type], ...paper.map(([, m]) => m.per_type[type])]),
          ),
          line(t.mean, [results.map50.map50, ...paper.map(([, m]) => m.map50)]),
        ),
      ),
    ),
    el("p", {
      textContent: t.detailMore(
        `${out100(before.location.off_center_hit_rate)}%`,
        `${out100(after.location.off_center_hit_rate)}%`,
        `${out100(results.systems.majority.location.hit_rate)}%`,
      ),
    }),
  );
}

export function renderMisses(list, gallery, lang, marksFor) {
  const t = TEXT[lang];
  const misses = gallery.items.filter((item) => item.section === "miss");
  $("misses").hidden = !misses.length;
  const names = (items) => countNames(items.map((d) => d.type), lang) || t.nothingShort;
  list.replaceChildren(
    ...misses.map((item) => {
      const marks = marksFor(item, "new", { truth: true, labels: false });
      const { figure } = picture(`/examples/${item.image}`, t.photo, marks);
      const wrong = el("p", { className: "wrong", textContent: t.wrong(tally(item.truth, item.new)) });
      return el("li", {}, figure, wrong, el("p", { textContent: t.said(names(item.new)) }), el("p", { textContent: t.label(names(item.truth)) }));
    }),
  );
}
