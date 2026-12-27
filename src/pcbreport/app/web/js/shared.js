// What both inspection screens need: small helpers, one clock and the words on screen.

import { bandOf, byType } from "./rules.js";
import { TEXT, TYPES } from "./text.js";

export const $ = (q, root = document) => root.querySelector(q);
export const make = (tag, name, parent) => {
  const el = document.createElement(tag);
  if (name) el.className = name;
  parent?.append(el);
  return el;
};
export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const station = $(".station");

/** The language, and how often the finder was right at each level of its score. */
export const state = { lang: "tr", bands: [] };
export const t = () => TEXT[state.lang];
export const kind = (type) => TYPES[type][state.lang];
export const low = (type) => kind(type).name.toLocaleLowerCase(state.lang);
export const number = (value, digits = 2) =>
  value.toLocaleString(state.lang, { maximumFractionDigits: digits });
/** "3 fare ısırığı" instead of the same name three times over. */
export function counted(items) {
  const counts = byType(items.map((item) => item.type));
  const repeated = counts.size < items.length;
  return new Intl.ListFormat(state.lang).format([...counts].map(([type, n]) => (repeated ? t().counted(n, low(type)) : low(type))));
}
export const percent = (share) =>
  share.toLocaleString(state.lang, { style: "percent", maximumFractionDigits: 1 });

/** The lowest band: about half of what the finder says there is wrong. */
export const unsure = (score) => state.bands.length > 0 && bandOf(state.bands, score) === state.bands[0];

// --- time. One view is on screen at a time, so one token is enough to stop everything ---------

export const clock = { run: 0, paused: false };
export const next = () => ++clock.run;
export const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** Movement. Runs to its end even while the line is paused. */
export function tween(ms, draw, mine) {
  return new Promise((done) => {
    const start = performance.now();
    const step = (now) => {
      if (mine !== clock.run) return done();
      const p = still ? 1 : Math.min(1, Math.max(0, (now - start) / ms));
      draw(ease(p), p);
      p < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}
export const pause = (ms, mine) => tween(ms, () => {}, mine);
/** Reading time. Stands still while the line is paused. */
export function hold(ms, draw, mine) {
  return new Promise((done) => {
    let spent = 0;
    let last = performance.now();
    const step = (now) => {
      if (mine !== clock.run) return done();
      if (!clock.paused) spent += Math.min(100, Math.max(0, now - last));
      last = now;
      draw(Math.min(1, spent / ms));
      spent < ms ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
}

// --- words -----------------------------------------------------------------------------------

/** Put a title in place; it rolls up from below its own line. */
export function roll(h, text) {
  if (h.textContent === text) return;
  h.textContent = text;
  if (!still) h.animate([{ transform: "translateY(105%)" }, { transform: "none" }], { duration: 620, easing: "cubic-bezier(.22,1,.36,1)" });
}
export function fade(p, text) {
  if (p.textContent === text) return;
  p.textContent = text;
  if (!still) p.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: 620 });
}
