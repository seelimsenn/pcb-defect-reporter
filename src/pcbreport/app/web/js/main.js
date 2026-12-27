// Puts the four screens together: which one is shown, which photos are on it, language and theme.

import * as about from "./about.js";
import * as belt from "./belt.js";
import * as own from "./own.js";
import * as panel from "./panel.js";
import { $, next, percent, state, station, still, t } from "./shared.js";
import { missingExamples } from "./rules.js";
import { TEXT } from "./text.js";

const VIEWS = { tek: ".one", toplu: ".panel", kendi: ".own", nasil: ".about" };
const root = document.documentElement;
let shown = null, target = null;
let examples = null, current = null, loaded = false, found = null; // found: the finder's share of flaws placed on the test

const store = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    /* private windows may refuse; the page still works */
  }
  return null;
};

/** Change the page inside a view transition; the photo that is in both views travels between them. */
async function morph(before, change) {
  if (still || !document.startViewTransition) return change();
  if (before) before.style.viewTransitionName = "card";
  let after;
  const v = document.startViewTransition(() => {
    if (before) before.style.viewTransitionName = "";
    after = change();
    if (after) after.style.viewTransitionName = "card";
  });
  await v.finished;
  if (after) after.style.viewTransitionName = "";
}

function mark(name) {
  shown = name;
  station.dataset.view = name;
  for (const [view, selector] of Object.entries(VIEWS)) $(selector).hidden = view !== name;
  document.querySelectorAll(".views a").forEach((a) => (a.hash === `#${name}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  note();
  scrollTo(0, 0);
}

const wanted = () => (location.hash.slice(1) in VIEWS ? location.hash.slice(1) : "tek");

async function show(name, fresh = false) {
  if (name === shown && !fresh && !target) return;
  next();
  const from = shown;
  if (!current && (name === "tek" || name === "toplu")) return mark(name);
  if (name === "toplu") {
    const photo = from === "tek" && !fresh ? belt.slot() : null;
    await morph(photo, () => { mark(name); panel.prepare(); return photo && panel.tileOf(belt.current()); });
    if (shown === name) panel.begin();
  } else if (name === "tek") {
    const to = target;
    target = null;
    const i = to ? to.i : belt.current();
    if (to) {
      await morph(to.el ?? null, () => { mark(name); belt.rest(i); return to.el ? belt.slot() : null; });
      if (shown === name) belt.explain(to.j, to.missed);
    } else if (from === "toplu" && !fresh) {
      await morph(panel.tileOf(i), () => { mark(name); belt.rest(i); return belt.slot(); });
      if (shown === name) belt.explain(belt.first(i));
    } else {
      mark(name);
      belt.start(fresh ? 0 : i);
    }
  } else await morph(null, () => mark(name));
}

/** Put another line of photos on both inspection screens. */
function use(set) {
  current = set;
  next();
  belt.load(set);
  panel.load(set);
  $(".source").hidden = !set.own;
}

function note() {
  if (!loaded) return;
  const p = $(".note");
  p.replaceChildren();
  p.hidden = shown === "kendi" && !current?.own;
  station.toggleAttribute("data-empty", !examples && !current?.own);
  if (!examples && !current?.own) { p.textContent = t().noExamples; p.hidden = false; return; }
  const mine = current?.own && (shown === "tek" || shown === "toplu" || shown === "kendi");
  const link = Object.assign(document.createElement("a"), { href: "https://doi.org/10.1038/s41597-024-03656-8", textContent: "DsPCBSD+", rel: "noreferrer" });
  if (mine) p.append(t().ownNoteBefore(found), link, t().ownNoteAfter);
  else p.append(t().noteBefore, link, t().noteAfter(found));
}

const theme = $(".theme"), lightNow = matchMedia("(prefers-color-scheme: light)");
const isLight = () => (root.dataset.theme ? root.dataset.theme === "light" : lightNow.matches);
const nameTheme = () => (theme.textContent = isLight() ? t().toDark : t().toLight);

function translate() {
  root.lang = state.lang;
  document.title = t().title;
  for (const node of document.querySelectorAll("[data-text]")) node.textContent = t()[node.dataset.text];
  for (const node of document.querySelectorAll("[data-label]")) node.setAttribute("aria-label", t()[node.dataset.label]);
  for (const button of document.querySelectorAll(".languages button")) button.setAttribute("aria-pressed", button.value === state.lang);
  nameTheme();
  belt.translate();
  panel.translate();
  own.render();
  if (examples) {
    found = percent(examples.results ? examples.results.systems[examples.results.settings.method].location.hit_rate : 0);
    about.render(examples);
  }
  note();
}

theme.addEventListener("click", async () => {
  const change = () => { root.dataset.theme = isLight() ? "dark" : "light"; store("theme", root.dataset.theme); nameTheme(); };
  if (still || !document.startViewTransition) return change();
  root.classList.add("relight");
  const v = document.startViewTransition(change);
  await v.ready;
  root.animate({ clipPath: ["inset(0 100% 0 0)", "inset(0 0 0 0)"] }, { duration: 900, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" });
  await v.finished;
  root.classList.remove("relight");
});
lightNow.addEventListener("change", nameTheme);
for (const button of document.querySelectorAll(".languages button")) {
  button.addEventListener("click", () => {
    state.lang = button.value;
    store("language", state.lang);
    translate();
  });
}

const get = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
};

async function load() {
  const [saved, measured, results, status] = await Promise.all(["/api/examples", "/api/measured", "/api/results", "/api/status"].map(get));
  state.bands = measured.bands ?? [];
  loaded = true;
  const here = (path) => `/examples/${path}`;
  if (!missingExamples(saved)) {
    examples = {
      photos: saved.photos.map((p) => ({ ...p, image: here(p.image), small: here(p.small) })),
      types: saved.types.map((type) => ({ ...type, image: here(type.image) })),
      counts: saved.counts,
      seconds: measured.seconds ?? 0,
      checked: measured.checked ?? 0,
      own: false,
      results: results.available === false ? null : results,
    };
  }
  return status.ready;
}

function begin(ready) {
  own.setup(ready, (set) => {
    use(set);
    const to = set.photos.length > 1 ? "toplu" : "tek";
    if (location.hash === `#${to}`) show(to, true);
    else { shown = "kendi"; location.hash = `#${to}`; }
  });
  panel.onOpen((piece) => { target = piece; location.hash = "#tek"; });
  about.onOpen((piece) => {
    if (current !== examples) use(examples);
    target = piece;
    location.hash = "#tek";
  });
  $(".back").addEventListener("click", () => {
    use(examples);
    const to = shown === "toplu" ? "toplu" : "tek";
    if (location.hash === `#${to}`) show(to, true);
    else location.hash = `#${to}`;
  });
  addEventListener("hashchange", () => show(wanted()));
  $(".back").hidden = !examples;
  if (examples) use(examples);
  translate();
  show(wanted(), true);
}

const asked = new URLSearchParams(location.search).get("lang");
state.lang = [asked, store("language")].find((l) => l in TEXT) ?? "tr";
translate();
load()
  .then(async (ready) => {
    await document.fonts.ready;
    begin(ready);
  })
  .catch((error) => {
    console.error(error);
    $(".note").textContent = t().loadFailed;
  });
