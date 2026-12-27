// The rest of the site: how the finder decides, the nine types, the measured results, where it
// goes wrong and what it cannot do. Everything here is drawn from the saved examples and results.

import { compare, mistakes } from "./rules.js";
import { $, counted, kind, low, make, number, percent, state, still, t, unsure } from "./shared.js";
import { TYPES } from "./text.js";

const view = $(".about");
const NS = "http://www.w3.org/2000/svg";
const SHOWN_MISSES = 6;
let data = null, open = () => {}, watcher = null;
export const onOpen = (f) => (open = f);

// A bar grows the first time it is seen, from where it starts to its value, and only that once.
const grown = new Set();
let bars = null;
function grow(row, key) {
  if (still || grown.has(key)) return;
  bars ??= new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      grown.add(target.dataset.bar);
      bars.unobserve(target);
      target.classList.remove("wait");
    }
  }, { threshold: 0.9 });
  row.dataset.bar = key;
  row.classList.add("wait");
  bars.observe(row);
}

const text = (tag, content, parent, name) => Object.assign(make(tag, name, parent), { textContent: content });

/** A photo with frames on it. `marks`: [{box, name}], boxes in percent of the photo. */
function frame(src, alt, marks, parent) {
  const figure = make("figure", "frame", parent);
  const img = make("img", "", figure);
  img.src = src; img.alt = alt; img.loading = "lazy";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const { box: [x1, y1, x2, y2], name } of marks) {
    const group = document.createElementNS(NS, "g");
    group.setAttribute("class", name);
    for (const layer of name === "candidate" ? ["core"] : ["edge", "core"]) {
      const rect = document.createElementNS(NS, "rect");
      for (const [key, value] of [["class", layer], ["x", x1], ["y", y1], ["width", Math.max(0, x2 - x1)], ["height", Math.max(0, y2 - y1)]]) rect.setAttribute(key, value);
      group.append(rect);
    }
    svg.append(group);
  }
  figure.append(svg);
  return figure;
}

const section = (id, title) => {
  const part = make("section", "part", view);
  part.id = `about-${id}`;
  text("h3", title, part);
  return part;
};

/** The first photo in the line with several flaws and every box right. */
const demo = () =>
  data.photos.find((p) => p.new.length > 1 && Object.values(mistakes(p)).every((n) => !n)) ?? data.photos.find((p) => p.new.length);

const said = (n) => ({ box: n.box, name: unsure(n.score) ? "said unsure" : "said" });

function decides() {
  const part = section("decides", t().decidesTitle);
  const photo = demo();
  if (photo) {
    text("p", t().decidesLead, part, "lead");
    const list = make("ol", "steps3", part);
    const scores = new Intl.ListFormat(state.lang).format(photo.new.map((n) => number(n.score)));
    const names = counted(photo.new);
    const bar = number(state.bands[0]?.from ?? 0);
    [
      [t().step1, t().step1Note(photo.proposed, photo.candidates.length), photo.candidates.map((box) => ({ box, name: "candidate" }))],
      [t().step2, t().step2Note(bar, photo.new.length, scores), photo.new.map(said)],
      [t().step3, t().step3Note(names.charAt(0).toLocaleUpperCase(state.lang) + names.slice(1)), photo.new.map(said)],
    ].forEach(([title, note, marks], step) => {
      const item = make("li", "", list);
      const figure = frame(photo.image, t().alt(photo.id), marks, item);
      figure.dataset.step = step;
      text("h4", title, item);
      text("p", note, item);
      if (step === 2) {
        const tags = make("p", "names", item);
        [...new Set(photo.new.map((n) => n.type))].forEach((type) => {
          const [name, plain] = [kind(type).name, kind(type).plain];
          text("strong", name, tags);
          text("span", plain, tags);
        });
      }
    });
    watch(list, photo);
  }
  if (!state.bands.length) return;
  const sure = make("div", "sure", part);
  text("h4", t().sureTitle, sure);
  text("p", t().sureLead(data.checked.toLocaleString(state.lang)), sure, "lead");
  const list = make("ul", "levels", sure);
  [t().notSure, t().fairly, t().sure].forEach((words, i) => {
    const band = state.bands[i], above = state.bands[i + 1];
    const share = band.right / band.of;
    const item = make("li", i === 0 ? "unsure" : "", list);
    text("strong", words.replace(/\.$/, ""), item);
    text("span", t().sureRange(number(band.from), above ? number(above.from) : null), item, "range");
    make("i", "", item).style.setProperty("--p", share);
    grow(item, `sure${i}`);
    text("span", t().sureCount(band.right, band.of, Math.round(100 * share)), item);
  });
  text("p", t().sureDashed, sure, "fine");
}

/** When the steps come into view, the candidates light up left to right and then gather. */
function watch(list, photo) {
  watcher?.disconnect();
  if (still) return;
  watcher = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    watcher.disconnect();
    const [first, second] = list.querySelectorAll("figure");
    first.querySelectorAll("g").forEach((g, i) => {
      g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 200 + photo.candidates[i][0] * 9, fill: "backwards" });
    });
    const nearest = (box) => photo.new.reduce((best, n) => (dist(n.box, box) < dist(best.box, box) ? n : best)).box;
    second.querySelectorAll("g").forEach((g, i) => {
      // Each kept box starts as large as everything around it and closes in on its flaw.
      const around = photo.candidates.filter((c) => nearest(c) === photo.new[i].box);
      const hull = around.reduce((h, c) => [Math.min(h[0], c[0]), Math.min(h[1], c[1]), Math.max(h[2], c[2]), Math.max(h[3], c[3])], photo.new[i].box);
      for (const rect of g.children) {
        rect.animate(
          [css(hull), css(photo.new[i].box)],
          { duration: 900, delay: 1200, easing: "cubic-bezier(.65,0,.35,1)", fill: "backwards" },
        );
      }
    });
  }, { threshold: 0.6 });
  watcher.observe(list);
}
const dist = (a, b) => Math.hypot(a[0] + a[2] - b[0] - b[2], a[1] + a[3] - b[1] - b[3]);
const css = ([x1, y1, x2, y2]) => ({ x: `${x1}px`, y: `${y1}px`, width: `${x2 - x1}px`, height: `${y2 - y1}px` });

function types() {
  const part = section("types", t().typesTitle);
  text("p", t().typesLead, part, "lead");
  const list = make("ul", "types", part);
  for (const example of data.types) {
    const words = kind(example.type);
    const item = make("li", "", list);
    frame(example.image, words.name, [{ box: example.box, name: "label" }], item);
    const body = make("div", "", item);
    text("h4", words.name, body);
    text("p", words.what, body);
    text("p", words.why, body);
  }
}

function results() {
  const saved = data.results;
  if (!saved) return;
  const part = section("results", t().resultsTitle);
  const before = saved.systems.old, after = saved.systems[saved.settings.method];
  const out100 = (share) => String(Math.round(100 * share));
  text("h4", t().resultsQuestion, part);
  text("p", t().resultsLead(saved.test_images.toLocaleString(state.lang)), part, "lead");
  const table = make("table", "numbers", part);
  const head = make("tr", "", make("thead", "", table));
  make("td", "", head);
  for (const name of [t().oldHead, t().newHead]) text("th", name, head).scope = "col";
  const body = make("tbody", "", table);
  for (const [i, [name, value, how]] of [
    [t().rowPlace, (s) => s.location.hit_rate, t().rowPlaceHow],
    [t().rowType, (s) => s.macro_f1, t().rowTypeHow],
    [t().rowFull, (s) => s.fully_right, t().rowFullHow],
  ].entries()) {
    const row = make("tr", "", body);
    const th = make("th", "", row);
    th.scope = "row";
    text("span", name, th);
    text("small", how, th);
    const [was, is] = [out100(value(before)), out100(value(after))];
    text("td", was, row, "is-old").dataset.label = t().oldHead;
    text("td", is, row, "is-new").dataset.label = t().newHead;
    // Out of 100: the new method's bar, with a mark where the old method's ends.
    const gauge = make("td", "gauge", row);
    gauge.setAttribute("aria-hidden", "true");
    make("i", "", gauge);
    row.style.setProperty("--old", was / 100);
    row.style.setProperty("--new", is / 100);
    grow(row, `result${i}`);
  }
  text("p", t().resultsNote(100 - Math.round(100 * after.location.hit_rate)), part, "fine");

  text("h4", t().paperTitle, part);
  text("p", t().paperNote, part, "lead");
  const paper = Object.entries(saved.paper.models);
  const decimals = (v) => v.toLocaleString(state.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const compared = make("table", "paper", make("div", "scroll", part));
  const top = make("tr", "", make("thead", "", compared));
  for (const name of [t().typeHead, t().oursHead, ...paper.map(([name]) => name)]) text("th", name, top);
  const rows = make("tbody", "", compared);
  const line = (name, values) => {
    const row = make("tr", "", rows);
    text("td", name, row);
    values.forEach((v, i) => text("td", decimals(v), row, i === 0 ? "is-new" : ""));
  };
  for (const type of Object.keys(TYPES)) line(kind(type).name, [saved.map50.per_type[type], ...paper.map(([, m]) => m.per_type[type])]);
  line(t().mean, [saved.map50.map50, ...paper.map(([, m]) => m.map50)]);
  text("p", t().paperMore(percent(before.location.off_center_hit_rate), percent(after.location.off_center_hit_rate), percent(saved.systems.majority.location.hit_rate)), part, "fine");
}

function misses() {
  const part = section("misses", t().missesTitle);
  text("p", t().missesLead(data.photos.length, data.counts), part, "lead");
  const legend = make("p", "legend", part);
  text("span", t().legendSaid, legend, "said");
  text("span", t().legendLabel, legend, "label");
  const list = make("ul", "misses", part);
  const names = (items) => counted(items) || t().nothingShort;
  const wrong = data.photos.map((photo, i) => ({ photo, i })).filter(({ photo }) => Object.values(mistakes(photo)).some(Boolean));
  for (const { photo, i } of wrong.slice(0, SHOWN_MISSES)) {
    const item = make("li", "", list);
    frame(photo.image, t().alt(photo.id), [...photo.truth.map((d) => ({ box: d.box, name: "label" })), ...photo.new.map(said)], item);
    text("p", t().wrong(mistakes(photo)), item, "wrong");
    text("p", t().said(names(photo.new)), item);
    text("p", t().label(names(photo.truth)), item);
    const button = text("button", t().open, item);
    button.type = "button";
    button.addEventListener("click", () => open({ i, j: photo.new.length ? 0 : -1, missed: compare(photo).missed[0] }));
  }
}

function limits() {
  const part = section("limits", t().limitsTitle);
  const list = make("ul", "limits", part);
  for (const line of t().limitList) text("li", line, list);
}

export function render(saved = data) {
  data = saved;
  if (!data) return;
  bars?.disconnect();
  view.replaceChildren();
  const intro = make("div", "intro", view);
  text("h2", t().aboutTitle, intro);
  text("p", t().aboutLead, intro);
  const jump = make("nav", "jump", view);
  jump.setAttribute("aria-label", t().aboutNav);
  for (const [id, title] of [["decides", t().decidesTitle], ["types", t().typesTitle], ["results", t().resultsTitle], ["misses", t().missesTitle], ["limits", t().limitsTitle]]) {
    const button = text("button", title, jump);
    button.type = "button";
    button.addEventListener("click", () => $(`#about-${id}`).scrollIntoView({ behavior: still ? "auto" : "smooth" }));
  }
  decides();
  types();
  results();
  misses();
  limits();
}
