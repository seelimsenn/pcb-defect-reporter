// All photos on one wall: the lamp reads them, then the pieces line up by what was found.

import { compare, grid, piece, toCsv } from "./rules.js";
import { $, clock, fade, kind, low, make, next as turn, number, roll, t, tween, unsure } from "./shared.js";

const NONE = "none", MISSED = "missed";
const view = $(".panel"), board = $(".board"), beam = $(".beam");
const title = $(".total h2"), sub = $(".total p");
const [split, check, csv, again, skip] = ["split", "check", "csv", "again", "skip"].map((k) => $(`[data-act="${k}"]`));
let photos = [], N = 0, total = 0, seconds = 0, own = false;
let mode = "new", ran = false, open = () => {};
export const onOpen = (f) => (open = f);

// --- pieces ----------------------------------------------------------------------------------

const names = new Map();
let tiles = [], mains = [], groups = [];
function tile(i, group, box, extra) {
  const el = make("button", "tile", board), pic = make("span", "pic", el), img = make("img", "", pic);
  el.type = "button"; img.src = photos[i].small; img.alt = "";
  const piece = { el, pic, i, group, box, ...extra };
  tiles.push(piece);
  el.addEventListener("click", () => open(piece));
  return piece;
}
const groupName = (group) => (group === NONE ? t().nothing : group === MISSED ? t().missedGroup : kind(group).name);
/** What the label says when it disagrees with the finder, in the chosen language. */
const verdict = ({ said }) => (!said || said.ok ? "" : said.type ? t().labelSays(low(said.type)) : t().labelNothing);

/** Put another set of photos on the panel. */
export function load(set) {
  turn();
  ({ photos, own, seconds } = set);
  N = photos.length;
  total = photos.reduce((n, p) => n + p.new.length, 0);
  mode = "new"; ran = false;
  board.querySelectorAll(".tile, .kind").forEach((el) => el.remove());
  names.clear();
  tiles = [];
  photos.forEach((photo, i) => {
    const label = compare(photo);
    if (!photo.new.length) tile(i, NONE, null, { main: true, j: -1, score: 0, ok: !photo.truth?.length });
    photo.new.forEach((n, j) => {
      const said = photo.truth ? label.boxes[j] : null;
      const made = tile(i, n.type, n.box, { main: j === 0, j, score: n.score, ok: !!said?.ok, said });
      made.doubt = unsure(n.score);
      if (j === 0) photo.new.forEach(({ box: b }) => {
        const s = make("span", "b", made.pic);
        Object.assign(s.style, { left: `${b[0]}%`, top: `${b[1]}%`, width: `${b[2] - b[0]}%`, height: `${b[3] - b[1]}%` });
      });
    });
    label.missed.forEach((m) => tile(i, MISSED, m.box, { j: -1, score: 0, ok: false, missed: m, type: m.type }));
  });
  mains = tiles.filter((p) => p.main);
  groups = [...new Set(tiles.map((p) => p.group))].map((group) => {
    const members = tiles.filter((p) => p.group === group).sort((a, b) => b.score - a.score);
    const el = make("p", "kind", board);
    make("span", "", el).textContent = groupName(group);
    make("b", "", el).textContent = members.length;
    names.set(group, el);
    return { group, members, el };
  }).sort((a, b) => (a.group === MISSED) - (b.group === MISSED) || (a.group === NONE) - (b.group === NONE) || b.members.length - a.members.length);
}

const describe = (p) => {
  const what = p.group === NONE ? t().nothing : p.missed ? t().missedTile(low(p.type)) : kind(p.group).name;
  const note = mode === "check" ? verdict(p) : "";
  return `${what}${p.doubt ? t().unsureTile : ""}${note ? `. ${note}` : ""}`;
};
export const tileOf = (i) => mains.find((p) => p.i === i).el;

// --- where everything stands -----------------------------------------------------------------

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
const room = () => Math.max(260, innerHeight - (board.getBoundingClientRect().top + scrollY) - 3.4 * rem());
const put = (t, x, y, size, wait = 0) => {
  t.x = x; t.y = y; t.size = size;
  t.el.style.setProperty("--d", `${Math.round(wait)}ms`);
  t.el.style.width = t.el.style.height = `${size}px`;
  t.el.style.translate = `${x}px ${y}px`; // not transform: scale would move it
};
const crop = (t, on) => {
  const { side, x, y } = on && t.box ? piece(t.box) : { side: 100, x: 0, y: 0 };
  t.pic.style.transform = `scale(${100 / side}) translate(${-x}%, ${-y}%)`;
};

function whole() { // the panel: a full rectangle of photos, as large as the room allows
  const W = board.clientWidth, H = (room() + 3 * rem()) * 1.03, gap = 2; // the note may slip below the fold
  // The examples fill a whole rectangle; your own photos come in any number.
  const { c, s, h } = grid(N, W, H, gap, own ? { most: 14 * rem() } : { full: true });
  for (const p of tiles) {
    put(p, (p.i % c) * (s + gap), Math.floor(p.i / c) * (s + gap), s, (p.i % c) * 14);
    crop(p, false);
  }
  names.forEach((el) => el.classList.remove("on"));
  board.style.height = `${h}px`;
  return { W, h, s };
}
function sorted(withMissed) { // one line of pieces for every kind, the surest first
  const W = board.clientWidth, H = room() + 3 * rem(), r = rem(), narrow = W < 34 * r, gap = 6;
  const side = narrow ? 0 : 15.25 * r, head = narrow ? 1.9 * r : 0, space = (narrow ? 0.9 : 0.75) * r;
  const rows = groups.filter((g) => withMissed || g.group !== MISSED);
  const lines = (g, s) => Math.ceil(g.members.length / Math.max(1, Math.floor((W - side + gap) / (s + gap))));
  const tall = (s) => rows.reduce((h, g) => h + head + Math.max(lines(g, s) * (s + gap) - gap, 1.6 * r) + space, -space);
  let s = narrow ? 34 : 56;
  while (s > (narrow ? 30 : 28) && tall(s) > H) s -= 1;
  const per = Math.max(1, Math.floor((W - side + gap) / (s + gap)));
  let y = 0;
  rows.forEach((g, n) => {
    const h = Math.max(lines(g, s) * (s + gap) - gap, 1.6 * r);
    g.el.style.transform = `translate(0, ${y + (narrow ? 0 : Math.min(h, s) / 2 - 0.8 * r)}px)`;
    g.el.style.setProperty("--d", `${n * 45 + 420}ms`);
    g.el.classList.add("on");
    g.members.forEach((p, k) => {
      put(p, side + (k % per) * (s + gap), y + head + Math.floor(k / per) * (s + gap), s, n * 45 + (k % per) * 9);
      crop(p, true);
    });
    y += head + h + space;
  });
  if (!withMissed) {
    names.get(MISSED)?.classList.remove("on");
    tiles.filter((p) => p.missed).forEach((p) => { const m = mains.find((o) => o.i === p.i); put(p, m.x, m.y, s); crop(p, true); });
  }
  board.style.height = `${y - space}px`;
}

function setMode(to) {
  mode = to;
  view.dataset.mode = to;
  const done = to !== "scan";
  [split, check, csv, again].forEach((b) => (b.hidden = !done));
  if (own) check.hidden = true; // your own photos have no labels
  skip.hidden = done;
  split.textContent = to === "whole" ? t().apart : t().together;
  check.textContent = to === "check" ? t().uncheck : t().check;
  if (to === "scan" || to === "whole") whole(); else sorted(to === "check");
  for (const p of tiles) {
    p.el.classList.toggle("off", !!(p.missed ? to !== "check" : !p.main && (to === "scan" || to === "whole")));
    p.el.classList.toggle("wrong", to === "check" && !p.ok);
    p.el.classList.toggle("missed", !!p.missed);
    p.el.classList.toggle("doubt", to === "sorted" && !!p.doubt);
    p.el.classList.toggle("right", to === "check" && p.ok);
    p.el.tabIndex = p.el.classList.contains("off") || to === "scan" ? -1 : 0;
    p.el.title = describe(p);
    p.el.setAttribute("aria-label", `${describe(p)}, ${t().photo(p.i + 1)}`);
  }
  for (const g of groups) {
    const right = g.members.filter((p) => p.ok).length;
    $("b", g.el).textContent = to === "check" && g.group !== MISSED ? `${right} / ${g.members.length}` : g.members.length;
  }
  if (to === "scan") return;
  if (to === "check") {
    const found = tiles.filter((p) => p.j >= 0), right = found.filter((p) => p.ok).length;
    const kinds = found.filter((p) => !p.ok && p.said.type).length, extra = found.length - right - kinds;
    const missed = tiles.filter((p) => p.missed).length;
    roll(title, t().rightTitle(right + kinds + missed, right));
    fade(sub, t().rightNote(kinds, missed, extra));
  } else {
    const clean = photos.filter((p) => !p.new.length).length;
    roll(title, t().inPhotos(N, total));
    const notes = [clean ? t().clean(clean) : "", t().took(number(seconds))];
    if (to === "sorted" && tiles.some((p) => p.doubt)) notes.push(t().faint);
    fade(sub, notes.filter(Boolean).join(" "));
  }
}

// --- the run ---------------------------------------------------------------------------------

const light = (on) => mains.forEach((p) => p.el.classList.toggle("lit", on));

async function scan() {
  const mine = turn();
  board.classList.add("cut"); setMode("scan"); void board.offsetWidth; board.classList.remove("cut");
  const { W } = whole(), wide = beam.offsetWidth;
  light(false);
  roll(title, t().inspectingAll(N)); fade(sub, t().lamp);
  await tween(700, () => {}, mine);
  await tween(Math.min(9000, N * seconds * 1000), (_, p) => {
    const front = p * (W + wide * 0.6);
    beam.style.transform = `translateX(${front - wide}px)`;
    let lit = 0, flaws = 0;
    for (const m of mains) {
      const on = m.x + m.size / 2 < front - wide * 0.08;
      m.el.classList.toggle("lit", on);
      if (on) { lit += 1; flaws += photos[m.i].new.length; }
    }
    sub.textContent = t().inPhotos(lit, flaws);
  }, mine);
  if (mine !== clock.run) return;
  await tween(700, () => {}, mine);
  if (mine === clock.run) finish();
}
/** Your own photos were inspected while you watched; they only have to line up. */
async function arrange() {
  const mine = turn();
  await tween(900, () => {}, mine);
  if (mine === clock.run && mode === "whole") setMode("sorted");
}
function finish() {
  turn();
  beam.style.transform = "translateX(-200%)";
  tiles.forEach((p) => p.el.classList.add("lit"));
  setMode("sorted");
}

/** Get the view ready while nobody sees it yet. */
export function prepare() {
  board.classList.add("cut");
  if (mode === "new" && own) { setMode("whole"); light(true); }
  else if (mode === "new") { setMode("scan"); tiles.forEach((p) => p.el.classList.remove("lit")); roll(title, t().inspectingAll(N)); sub.textContent = t().lamp; }
  else if (mode === "scan") finish();
  else setMode(mode);
  void board.offsetWidth; board.classList.remove("cut");
}
export function begin() {
  if (ran) return;
  ran = true;
  own ? arrange() : scan();
}

/** Say everything again, after the language has changed. */
export function translate() {
  for (const g of groups) $("span", g.el).textContent = groupName(g.group);
  if (view.hidden || mode === "new") return;
  mode === "scan" ? finish() : setMode(mode);
}

split.addEventListener("click", () => setMode(mode === "whole" ? "sorted" : "whole"));
check.addEventListener("click", () => setMode(mode === "check" ? "sorted" : "check"));
again.addEventListener("click", scan);
skip.addEventListener("click", finish);
csv.addEventListener("click", () => {
  const rows = [t().csvHead];
  photos.forEach((p) => {
    if (!p.new.length) rows.push([p.id, t().noneShort, "", "", "", "", ""]);
    p.new.forEach((n) => rows.push([p.id, low(n.type), Math.round(n.score * 100), ...n.box.map(Math.round)]));
  });
  const a = make("a");
  a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv" }));
  a.download = t().csvName; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
let wait;
addEventListener("resize", () => {
  if (view.hidden || !N) return;
  clearTimeout(wait);
  wait = setTimeout(() => (mode === "scan" ? finish() : prepare()), 120);
});
