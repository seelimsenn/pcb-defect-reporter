// One photo at a time: the lamp reads it, the finder names what is on it, the belt moves on.

import { bandOf, byType, overlap, piece } from "./rules.js";
import { $, clock, fade, hold, kind, low, next as turn, pause, roll, state, station, still, t, tween, unsure } from "./shared.js";

const TELL = 4600, SUM = 2200; // how long a flaw, and the count of flaws, stay on screen
const one = $(".one"), belt = $(".belt"), track = $(".track"), trace = $(".trace"), steps = $(".steps");
const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}, parent) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent?.append(el);
  return el;
};
let photos = [], N = 0, SPARE = 0, own = false, seen = [];
let line = () => [""]; // the words on screen, kept so that they can be said again in the other language

let at = 0, box = 0, looked = 0, near = false, first = true;
let marks = [], hole;
let lost = null; // a labelled flaw the model missed, while it is being shown
const focus = () => lost?.box ?? photos[at].new[box]?.box;

const mix = (a, b, t) => a + (b - a) * t;
const mixBox = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

// --- boxes -----------------------------------------------------------------------------------

const put = (el, [x1, y1, x2, y2]) => {
  el.setAttribute("x", x1); el.setAttribute("y", y1);
  el.setAttribute("width", Math.max(0, x2 - x1)); el.setAttribute("height", Math.max(0, y2 - y1));
};
const wide = ([a, b, c, d]) => [a - 3, b - 3, c + 3, d + 3];

// --- build -----------------------------------------------------------------------------------

function slotFor(i, spare) {
  const slot = document.createElement("div"), zoom = document.createElement("div"), img = new Image();
  slot.className = "slot"; zoom.className = "zoom";
  img.loading = "lazy"; img.src = photos[i].image; img.alt = spare ? "" : t().alt(photos[i].id);
  img.dataset.id = photos[i].id;
  zoom.append(img); slot.append(zoom);
  if (spare) slot.setAttribute("aria-hidden", "true");
  else { const lamp = document.createElement("div"); lamp.className = "lamp"; slot.append(lamp); }
  slot.addEventListener("click", () => {
    if (i !== at) return go(i, true);
    if (station.dataset.phase !== "tell") return;
    looked = clock.run; stop(true); look(!near);
  });
  return slot;
}

/** Put another line of photos on the belt. */
export function load(set) {
  turn();
  one.querySelectorAll(".chip").forEach((chip) => chip.remove());
  ({ photos, own } = set);
  N = photos.length;
  seen = photos.map(() => false);
  at = 0; box = 0; near = false; first = true; lost = null; marks = [];
  trace.classList.remove("drawn", "missed");
  belt.replaceChildren(); track.replaceChildren(); steps.replaceChildren();
  photos.forEach((photo, i) => {
    belt.append(slotFor(i));
    const pad = document.createElement("button");
    pad.type = "button"; pad.className = "pad"; pad.append(document.createElement("i"));
    pad.style.setProperty("--n", Math.max(1, photo.new.length));
    pad.style.setProperty("--gap", photo.new.length > 1 ? "22deg" : "0deg");
    pad.setAttribute("aria-label", t().photo(i + 1));
    pad.addEventListener("click", () => go(i, true));
    track.append(pad);
  });
  // The belt has no ends: copies of the last photos wait before the first, and the other way round.
  SPARE = N > 1 ? Math.min(2, N) : 0;
  belt.prepend(...photos.slice(N - SPARE).map((_, j) => slotFor(N - SPARE + j, true)));
  belt.append(...photos.slice(0, SPARE).map((_, j) => slotFor(j, true)));
}
const slotNow = () => belt.children[at + SPARE];

function layMarks(photo) {
  belt.querySelectorAll("svg").forEach((s) => s.remove());
  lost = null;
  const s = svg("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none" }, $(".zoom", slotNow()));
  const defs = svg("defs", {}, s);
  const blur = svg("filter", { id: "soft", x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
  svg("feGaussianBlur", { stdDeviation: 2.4 }, blur);
  const mask = svg("mask", { id: "hole" }, defs);
  svg("rect", { width: 100, height: 100, fill: "#fff" }, mask);
  hole = svg("rect", { fill: "#000", filter: "url(#soft)", rx: 2 }, mask);
  svg("rect", { class: "shade", width: 100, height: 100, mask: "url(#hole)" }, s);
  marks = photo.new.map((n) => {
    const g = svg("g", { class: unsure(n.score) ? "mark unsure" : "mark", opacity: 0 }, s);
    ["edge", "core"].forEach((c) => put(svg("rect", { class: c, rx: 0.4 }, g), n.box));
    return g;
  });
  steps.replaceChildren(...photo.new.map((n, j) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-label", t().flaw(j + 1, kind(n.type).name));
    b.addEventListener("click", () => {
      if (station.dataset.phase === "arrive") return;
      const fresh = station.dataset.phase !== "tell";
      turn(); stop(true); story(j, fresh);
    });
    return b;
  }));
  return s;
}
const fill = (j, p) => [...steps.children].forEach((b, i) => b.style.setProperty("--p", i < j ? 1 : i > j ? 0 : p));

// --- the trace: straight runs and 45 degree corners, like a routed board ----------------------

function ends(b) {
  const home = one.getBoundingClientRect(), frame = slotNow().getBoundingClientRect();
  const zoom = $(".zoom", slotNow()).getBoundingClientRect(), name = $(".name").getBoundingClientRect();
  const line = parseFloat(getComputedStyle($(".name")).fontSize) * 1.2;
  const x = zoom.left + ((b[0] + b[2]) / 200) * zoom.width, y = zoom.top + (b[3] / 100) * zoom.height;
  return {
    x0: Math.min(frame.right - 8, Math.max(frame.left + 8, x)) - home.left,
    y0: Math.min(frame.bottom, y) - home.top,
    edge: frame.bottom - home.top,
    x1: name.left + 7 - home.left,
    y1: name.top + line / 2 + 1 - home.top,
  };
}
function route({ x0, y0, edge, x1, y1 }) {
  const dx = x1 - x0, side = Math.sign(dx) || 1, lane = edge + Math.min(20, (y1 - edge) * 0.42);
  const c = Math.min(12, Math.abs(dx) / 2, lane - edge);
  return {
    on: `M${x0} ${y0}V${edge}`,
    off: `M${x0} ${edge}V${lane - c}L${x0 + side * c} ${lane}H${x1 - side * c}L${x1} ${lane + c}V${y1 - 7}`,
  };
}
function drawWire(w, shown = 1) {
  const { on, off } = route(w);
  const a = Math.max(0, w.edge - w.y0), [h, p, q] = trace.querySelectorAll("path");
  h.setAttribute("d", on); p.setAttribute("d", on); q.setAttribute("d", off);
  const b = q.getTotalLength(), far = shown * (a + b);
  for (const el of [h, p]) el.style.strokeDasharray = `${Math.min(a, far)} ${a + 1}`;
  h.style.opacity = p.style.opacity = a > 0.5 ? 1 : 0;
  q.style.strokeDasharray = `${Math.max(0, far - a)} ${b + 1}`;
  const via = $(".via");
  via.setAttribute("cx", w.x1); via.setAttribute("cy", w.y1);
  via.style.opacity = shown > 0.97 ? 1 : 0;
}

// --- words -----------------------------------------------------------------------------------

/** `words` gives [title, plain, trust] in whatever language is chosen when it is called. */
function say(words) {
  line = words;
  const [title, plain = "", trust = ""] = words();
  roll($(".name h2"), title); fade($(".plain"), plain); fade($(".trust"), trust);
}
/** How often the finder turns out right when it is this sure; measured on the validation photos. */
function trust(score) {
  if (!state.bands.length) return "";
  const band = bandOf(state.bands, score), right = Math.round((100 * band.right) / band.of);
  const start = unsure(score) ? t().notSure : right > 95 ? t().sure : t().fairly;
  return `${start} ${t().howOften(right)}`;
}
function tally(photo) { // "2 delik kaçıklığı, 1 çıkıntı"
  return [...byType(photo.new.map((n) => n.type))].map(([type, n]) => `${n} ${low(type)}`).join(", ");
}
function count() {
  const inspected = seen.filter(Boolean).length, flaws = photos.reduce((n, p, i) => n + (seen[i] ? p.new.length : 0), 0);
  $(".count").textContent = inspected ? t().seen(inspected, flaws) : t().waiting(N);
}
function label(pad, i) {
  const words = seen[i] ? tally(photos[i]) || t().noneShort : "";
  pad.title = words;
  pad.setAttribute("aria-label", words ? `${t().photo(i + 1)}: ${words}` : t().photo(i + 1));
}

/** Say everything again, after the language has changed. */
export function translate() {
  if (!N) return;
  belt.querySelectorAll("img").forEach((img) => { if (img.alt) img.alt = t().alt(img.dataset.id); });
  [...track.children].forEach(label);
  [...steps.children].forEach((b, j) => b.setAttribute("aria-label", t().flaw(j + 1, kind(photos[at].new[j].type).name)));
  $(".pause span").textContent = clock.paused ? t().resume : t().pause;
  count(); say(line);
}

// --- the line -------------------------------------------------------------------------------

function phase(name) {
  station.dataset.phase = name;
  slotNow().classList.toggle("asking", name === "tell");
}
function place(v = at) {
  const step = belt.children[0].offsetWidth + parseFloat(getComputedStyle(belt).columnGap);
  belt.style.transform = `translateX(${-(v + SPARE) * step}px)`;
  track.style.transform = `translateX(${-(v % N) * track.children[0].offsetWidth}px)`;
  [...belt.children].forEach((s, i) => s.classList.toggle("now", i === v + SPARE));
  [...track.children].forEach((p, i) => p.classList.toggle("now", i === v % N));
}
function jump(v) { // the same, without the ride
  station.classList.add("cut"); place(v); void station.offsetWidth; station.classList.remove("cut");
}
function stop(v) {
  clock.paused = v;
  $(".pause span").textContent = v ? t().resume : t().pause;
}

async function go(i, byHand) {
  if (i < 0 || i >= N) return;
  const mine = turn(), photo = photos[i];
  if (byHand) stop(true);
  look(false, true);
  phase("arrive");
  trace.classList.remove("drawn", "missed");
  fill(-1, 0);
  const round = !byHand && i === 0 && at === N - 1 && SPARE > 0;
  if (round) { // roll on to the copy of the first photo, then change it for the real one
    place(N);
    await pause(960, mine);
    if (mine !== clock.run) return;
    at = 0; jump(0);
  } else { at = i; place(); }
  box = 0;
  const s = layMarks(photo);
  count();
  if (!seen[i]) say(() => [t().inspecting, t().looking(photo.proposed, photo.candidates.length)]);
  if (!round) await pause(first ? 500 : 850, mine);
  if (mine !== clock.run) return;
  if (!seen[i]) { await scan(photo, s, mine); if (mine !== clock.run) return; }
  first = false;
  marks.forEach((g) => g.setAttribute("opacity", 1));
  if (!photo.new.length) {
    return nothing(mine);
  }
  if (photo.new.length > 1) {
    phase("sum");
    say(() => [t().found(photo.new.length), `${tally(photo)}.`]);
    await hold(SUM, () => {}, mine);
    if (mine !== clock.run) return;
  }
  story(0, true);
}

/** The lamp passes, candidates light up behind it, then gather into what the model kept. */
async function scan(photo, s, mine) {
  const lamp = $(".lamp", slotNow()), kept = photo.new.map((n) => n.box);
  const maybe = photo.candidates.map((b) => {
    const el = svg("rect", { class: "maybe" }, s);
    put(el, b);
    return { el, b, home: kept.length ? kept.reduce((best, k) => (overlap(b, k) > overlap(b, best) ? k : best)) : b, x: (b[0] + b[2]) / 200 };
  });
  await tween(1300, (_, p) => {
    lamp.style.opacity = p < 1 ? 1 : 0;
    lamp.style.transform = `translateX(${mix(-100, 218, p)}%)`;
    const front = mix(0, 1.46, p);
    maybe.forEach((m) => (m.el.style.opacity = front > m.x ? Math.min(0.55, (front - m.x) * 3) : 0));
  }, mine);
  await tween(850, (t) => {
    maybe.forEach((m) => { put(m.el, mixBox(m.b, m.home, t)); m.el.style.opacity = 0.55 * (1 - t * (kept.length ? 0.6 : 1)); });
  }, mine);
  lamp.style.opacity = 0;
  maybe.forEach((m) => m.el.remove());
}

async function nothing(mine) {
  phase("sum");
  const { proposed } = photos[at];
  say(() => [t().nothing, t().nothingPlain(proposed)]);
  await hold(3200, () => {}, mine);
  if (mine === clock.run) leave(mine);
}
async function story(from, fresh) {
  if (lost) { lost = null; $(".mark.lost")?.remove(); trace.classList.remove("missed"); }
  const mine = clock.run, photo = photos[at];
  for (let j = from; j < photo.new.length; j++) {
    await tell(j, fresh && j === from);
    if (mine !== clock.run) return;
  }
  leave(mine);
}
/** Point at one flaw, name it, and bring the camera to it. */
async function tell(j, fresh) {
  const mine = clock.run, photo = photos[at], from = photo.new[box].box, b = photo.new[j].box;
  box = j;
  marks.forEach((g, i) => g.classList.toggle("current", i === j));
  phase("tell");
  const flaw = photo.new[j];
  say(() => [kind(flaw.type).name, kind(flaw.type).plain, trust(flaw.score)]);
  if (fresh) {
    put(hole, wide(b));
    trace.classList.add("drawn");
    tween(700, (t) => drawWire(ends(b), t), mine).then(() => pause(450, mine))
      .then(() => { if (mine === clock.run && box === j && looked !== mine) look(true); });
  } else {
    look(true, true);
    tween(720, (t) => { const m = mixBox(from, b, t); put(hole, wide(m)); drawWire(ends(m), 1); }, mine);
  }
  await hold(TELL, (p) => fill(j, p), mine);
}
/** Camera out, the flaws go down to the log, and the belt moves on. */
async function leave(mine) {
  const photo = photos[at];
  if (near && photo.new.length) { look(false); await pause(760, mine); }
  if (mine !== clock.run) return;
  marks.forEach((g) => g.classList.remove("current"));
  phase("done");
  trace.classList.remove("drawn");
  if (!seen[at]) {
    await send(photo);
    if (mine !== clock.run) return;
    seen[at] = true; count(); label(track.children[at], at);
  }
  let next = seen.findIndex((s, i) => i > at && !s);
  if (next < 0) next = seen.indexOf(false);
  if (next < 0) { // every photo has been inspected
    const sum = byType(photos.flatMap((p) => p.new.map((n) => n.type)));
    const most = [...sum].sort((p, q) => q[1] - p[1])[0];
    const all = [...sum.values()].reduce((p, q) => p + q, 0);
    say(() => [t().roundTitle(N), most ? t().round(all, low(most[0]), most[1]) : t().roundNone]);
    if (own) return stop(true); // your own photos stay on the line
    await hold(5000, () => {}, mine);
    if (mine !== clock.run) return;
    next = 0; seen.fill(false);
    for (const [i, pad] of [...track.children].entries()) { pad.classList.remove("done", "clean"); $("i", pad).removeAttribute("style"); label(pad, i); }
  }
  go(next);
}

function cut(photo, b) {
  const { side, x, y } = piece(b), part = (v) => (side < 100 ? (v / (100 - side)) * 100 : 0);
  return { side, x, y, css: { backgroundImage: `url(${photo.image})`, backgroundSize: `${10000 / side}%`, backgroundPosition: `${part(x)}% ${part(y)}%` } };
}
async function send(photo) { // every flaw travels into the card's place in the log
  const pad = track.children[at], pieces = photo.new.map((n) => ({ b: n.box, ...cut(photo, n.box) }));
  if (!still) {
    const home = one.getBoundingClientRect(), zoom = $(".zoom", slotNow()).getBoundingClientRect(), goal = pad.getBoundingClientRect();
    const gx = goal.left + goal.width / 2 - home.left, gy = goal.top + goal.height / 2 - home.top;
    await Promise.all(pieces.map(async ({ b, side, x, y, css }, j) => {
      const px = (side / 100) * zoom.width, w = ends(b), lane = w.edge + 14;
      const cx = zoom.left + ((x + side / 2) / 100) * zoom.width - home.left, cy = zoom.top + ((y + side / 2) / 100) * zoom.height - home.top;
      const chip = document.createElement("div");
      chip.className = "chip";
      Object.assign(chip.style, css, { offsetPath: `path("M${cx} ${cy}L${w.x0} ${lane - 10}Q${w.x0} ${lane} ${mix(w.x0, w.x1, 0.2)} ${lane}L${mix(w.x0, w.x1, 0.8)} ${lane}Q${w.x1} ${lane} ${w.x1} ${lane + 20}L${w.x1} ${gy - 40}Q${w.x1} ${gy} ${mix(w.x1, gx, 0.3)} ${gy}L${gx} ${gy}")` });
      one.append(chip);
      // transform, not scale: scale would shrink the path as well
      await chip.animate([
        { offsetDistance: "0%", transform: `scale(${px / 100})`, borderRadius: "3px" },
        { offsetDistance: "12%", transform: `scale(${Math.min(0.9, px / 100)})`, borderRadius: "20%", offset: 0.25 },
        { offsetDistance: "100%", transform: "scale(0.4)", borderRadius: "50%" },
      ], { duration: 950, delay: j * 130, easing: "cubic-bezier(.6,0,.25,1)", fill: "both" }).finished;
      chip.remove();
    }));
  }
  if (pieces.length) Object.assign($("i", pad).style, pieces.at(-1).css);
  pad.classList.add(pieces.length ? "done" : "clean");
}

/** Move the camera in on the current flaw, or back out. */
function look(close, quiet) {
  const slot = slotNow(), z = $(".zoom", slot);
  near = close;
  slot.classList.toggle("near", close);
  const b = focus(), size = slot.offsetWidth;
  const k = close && b ? Math.min(2.8, Math.max(1.25, 46 / Math.max(b[2] - b[0], b[3] - b[1]))) : 1;
  const shift = (c) => Math.min(0, Math.max(size * (1 - k), size / 2 - (c / 100) * size * k));
  z.style.setProperty("--z", k);
  if (!b) return void (z.style.transform = "none");
  z.style.transform = close ? `translate(${shift((b[0] + b[2]) / 2)}px, ${shift((b[1] + b[3]) / 2)}px) scale(${k})` : "none";
  if (quiet || station.dataset.phase !== "tell") return;
  tween(720, () => drawWire(ends(b), 1), clock.run);
}

// --- hands ----------------------------------------------------------------------------------

$(".pause").addEventListener("click", () => stop(!clock.paused));
addEventListener("keydown", (e) => {
  if (one.hidden || e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input")) return;
  if (e.key === " " && !e.target.closest("button, a")) { e.preventDefault(); stop(!clock.paused); }
  else if (e.key === "ArrowRight") go(at + 1, true);
  else if (e.key === "ArrowLeft") go(at - 1, true);
});
addEventListener("resize", () => {
  if (one.hidden || !N) return;
  jump(at);
  if (station.dataset.phase === "tell") { look(near, true); drawWire(ends(focus()), 1); }
});

// --- for the other view ----------------------------------------------------------------------

export const slot = () => slotNow();
export const current = () => at;
/** Stand still on one card, everything on it already drawn. */
export function rest(i) {
  turn(); stop(true); look(false, true); phase("arrive");
  trace.classList.remove("drawn", "missed");
  at = i; box = 0; first = false;
  layMarks(photos[i]); jump(i); fill(-1, 0); count();
  marks.forEach((g) => g.setAttribute("opacity", 1));
}
/** Tell the flaws of the photo we stand on: from flaw j, or first the one the model missed. */
export async function explain(j, missed) {
  const mine = clock.run;
  if (!missed) return j < 0 ? nothing(mine) : story(j, true);
  lost = missed;
  const g = svg("g", { class: "mark lost current" }, $("svg", slotNow()));
  ["edge", "core"].forEach((c) => put(svg("rect", { class: c, rx: 0.4 }, g), missed.box));
  put(hole, wide(missed.box));
  phase("tell");
  say(() => [t().missedOne(low(missed.type)), kind(missed.type).plain, t().missedNote]);
  trace.classList.add("drawn", "missed");
  tween(700, (t) => drawWire(ends(missed.box), t), mine).then(() => pause(450, mine))
    .then(() => { if (mine === clock.run && lost && looked !== mine) look(true); });
  await hold(TELL, () => {}, mine);
  if (mine !== clock.run) return;
  if (photos[at].new.length) { look(false); await pause(760, mine); if (mine === clock.run) story(0, true); }
  else nothing(mine);
}
export function start(i = at) {
  stop(still); // with reduced motion nothing moves on until asked
  layMarks(photos[i]); jump(i); go(i);
}
/** The first flaw of a card, or -1 when it has none. */
export { firstOf as first };
const firstOf = (i) => (photos[i].new.length ? 0 : -1);
