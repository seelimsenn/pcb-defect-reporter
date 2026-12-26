// Puts the saved examples, the measured results and your own photo on the page.

import { Board, ease, pairKeys } from "./board.js";
import { setupHow } from "./how.js";
import { renderMisses, renderTypes, renderResults } from "./sections.js";
import { setupTry } from "./try.js";
import { TEXT, TYPES } from "./text.js";

const $ = (id) => document.getElementById(id);
const stored = () => {
  try {
    return localStorage.getItem("language");
  } catch {
    return null;
  }
};
const asked = new URLSearchParams(location.search).get("lang");
const state = {
  lang: [asked, stored(), navigator.language.slice(0, 2)].find((l) => l === "tr" || l === "en") ?? "en",
  gallery: { items: [], types: [] },
  results: null,
  current: null,
  compare: false,
  method: "new",
  truth: false,
};

export const words = () => TEXT[state.lang];
export const typeName = (type) => TYPES[type][state.lang][0];

const board = new Board($("board"));
let timer = 0;

/** The boxes to draw for one example, keyed so that old boxes slide into new ones. */
export function marksFor(item, method, { truth = false, labels = true } = {}) {
  const keys = pairKeys(item.old ?? [], item.new);
  const list =
    method === "old"
      ? (item.old ?? []).map((d, i) => ({ key: keys.olds[i], box: d.box, kind: "old", label: labels ? typeName(d.type) : null }))
      : item.new.map((d, i) => ({ key: keys.news[i], box: d.box, kind: "new", label: labels ? typeName(d.type) : null }));
  if (truth) item.truth.forEach((d, i) => list.push({ key: `truth-${i}`, box: d.box, kind: "truth" }));
  return list;
}

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function describeNamed(item) {
  const t = words();
  const named = $("named");
  if (!item.new.length) {
    named.replaceChildren(el("p", "kind", t.nothing), el("p", "plain", t.nothingPlain));
  } else if (item.new.length === 1) {
    const [name, what] = TYPES[item.new[0].type][state.lang];
    named.replaceChildren(el("p", "kind", name), el("p", "plain", what));
  } else {
    const names = [...new Set(item.new.map((d) => typeName(d.type)))].join(", ");
    named.replaceChildren(el("p", "kind", t.found(item.new.length)), el("p", "plain", names));
  }
}

let shownRate = null;
function showRate() {
  const results = state.results;
  const box = $("rate");
  if (!results) return box.replaceChildren();
  const system = state.method === "old" ? results.systems.old : results.systems[results.settings.method];
  const target = Math.round(100 * system.location.hit_rate);
  let big = box.querySelector(".big");
  if (!big) {
    big = el("span", "big");
    box.replaceChildren(big, el("span", "small"));
  }
  box.querySelector(".small").textContent = words().rateSmall;
  big.classList.toggle("is-new", state.method === "new");
  const from = shownRate ?? target;
  shownRate = target;
  const started = performance.now();
  const count = (now) => {
    const k = ease(Math.min(1, (now - started) / 850));
    big.textContent = Math.round(from + (target - from) * k);
    if (k < 1 && shownRate === target) requestAnimationFrame(count);
  };
  count(started);
}

function paint(options) {
  const item = state.current;
  if (!item) return;
  board.show(`/examples/${item.image}`, words().photo);
  const method = state.compare ? state.method : "new";
  board.draw(marksFor(item, method, { truth: state.compare && state.truth }), options);
  describeNamed(item);
  $("compare-says").textContent = state.method === "old" ? words().compareOld : words().compareNew;
  for (const radio of document.querySelectorAll('input[name="method"]')) radio.checked = radio.value === state.method;
  $("truth").textContent = state.truth ? words().hideTruth : words().showTruth;
  $("truth").setAttribute("aria-pressed", state.truth);
  for (const button of $("samples").children) button.setAttribute("aria-pressed", button.value === item.id);
  showRate();
}

/** Start from the old method's box and slide to the new one: the page's one gesture. */
function slide(after = 700) {
  clearTimeout(timer);
  state.method = "old";
  paint({ animate: false });
  timer = setTimeout(() => {
    state.method = "new";
    paint();
  }, after);
}

function choose(item) {
  state.current = item;
  clearTimeout(timer);
  board.clear();
  paint();
}

function samples() {
  const items = state.gallery.items.filter((item) => item.section === "sample").slice(0, 8);
  $("samples").replaceChildren(
    ...items.map((item, i) => {
      const button = el("button");
      button.type = "button";
      button.value = item.id;
      button.setAttribute("aria-label", words().sample(i + 1));
      const image = el("img");
      image.src = `/examples/${item.image}`;
      image.alt = "";
      button.append(image);
      button.addEventListener("click", () => choose(item));
      return button;
    }),
  );
}

let how = null;
function translate() {
  const t = words();
  document.documentElement.lang = state.lang;
  document.title = t.title;
  for (const node of document.querySelectorAll("[data-text]")) node.textContent = t[node.dataset.text];
  for (const node of document.querySelectorAll("[data-label]")) node.setAttribute("aria-label", t[node.dataset.label]);
  for (const button of document.querySelectorAll(".languages button")) button.setAttribute("aria-pressed", button.value === state.lang);
  samples();
  renderTypes($("type-list"), state.gallery, state.lang);
  renderResults(state.results, state.lang);
  renderMisses($("miss-list"), state.gallery, state.lang, marksFor);
  how?.render();
  paint({ animate: false });
}

function scrolled() {
  const opening = $("opening");
  const room = opening.offsetHeight - innerHeight;
  const compare = room > 0 && scrollY - opening.offsetTop > room * 0.35;
  if (compare === state.compare) return;
  state.compare = compare;
  $("pane").classList.toggle("compare", compare);
  if (compare) slide(1100);
  else {
    clearTimeout(timer);
    state.method = "new";
    paint();
  }
}

const get = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
};

async function start() {
  for (const button of document.querySelectorAll(".languages button")) {
    button.addEventListener("click", () => {
      state.lang = button.value;
      try {
        localStorage.setItem("language", state.lang);
      } catch {
        /* private windows may refuse; the page still switches */
      }
      translate();
    });
  }
  for (const radio of document.querySelectorAll('input[name="method"]')) {
    radio.addEventListener("change", () => {
      clearTimeout(timer);
      state.method = radio.value;
      paint();
    });
  }
  $("truth").addEventListener("click", () => {
    state.truth = !state.truth;
    paint();
  });
  $("down").addEventListener("click", () => {
    const opening = $("opening");
    scrollTo({ top: opening.offsetTop + (opening.offsetHeight - innerHeight) * 0.7, behavior: "smooth" });
  });

  const [gallery, results, status] = await Promise.all([get("/api/examples"), get("/api/results"), get("/api/status")]);
  state.gallery = gallery;
  state.results = results.available === false ? null : results;
  state.current = gallery.items.find((item) => item.id === gallery.hero) ?? gallery.items[0] ?? null;
  how = setupHow(state, marksFor);
  setupTry(state, status.ready);
  translate();
  if (state.current) slide();
  addEventListener("scroll", scrolled, { passive: true });
  addEventListener("resize", scrolled);
  scrolled();
}

start();
