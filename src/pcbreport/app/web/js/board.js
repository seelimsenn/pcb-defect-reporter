// A photo with boxes drawn over it. A box that keeps its key slides to its new place: this is
// how the old method's box travels onto the flaw.

const SVG = "http://www.w3.org/2000/svg";
const DURATION = 850;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class Board {
  #marks = new Map();
  #frame = 0;

  constructor(figure) {
    this.figure = figure;
    this.image = document.createElement("img");
    this.image.alt = "";
    this.layer = document.createElementNS(SVG, "svg");
    this.layer.setAttribute("viewBox", "0 0 100 100");
    this.layer.setAttribute("preserveAspectRatio", "none");
    this.layer.setAttribute("aria-hidden", "true");
    figure.append(this.image, this.layer);
  }

  show(url, alt) {
    this.image.alt = alt;
    if (this.image.getAttribute("src") !== url) this.image.src = url;
  }

  clear() {
    for (const mark of this.#marks.values()) this.#remove(mark);
    this.#marks.clear();
  }

  /** `list`: [{key, box: [x1, y1, x2, y2] in percent, kind, label?, opacity?}] */
  draw(list, { animate = true } = {}) {
    const wanted = new Set(list.map((item) => item.key));
    for (const [key, mark] of this.#marks) {
      if (wanted.has(key)) continue;
      this.#marks.delete(key);
      if (animate && !still()) {
        mark.group.animate({ opacity: [mark.group.style.opacity || 1, 0] }, { duration: 300, fill: "forwards" });
        mark.tag?.animate({ opacity: [1, 0] }, { duration: 200, fill: "forwards" });
        setTimeout(() => this.#remove(mark), 320);
      } else this.#remove(mark);
    }
    for (const item of list) {
      let mark = this.#marks.get(item.key);
      const fresh = !mark;
      if (fresh) {
        mark = this.#create();
        this.#marks.set(item.key, mark);
        mark.now = [...item.box];
      }
      mark.from = [...mark.now];
      mark.to = item.box;
      mark.group.setAttribute("class", `mark ${item.kind}`);
      mark.group.style.opacity = item.opacity ?? 1;
      this.#label(mark, item);
      if (fresh && animate && !still()) {
        const fade = { duration: 400, delay: item.delay ?? 0, fill: "backwards" };
        mark.group.animate({ opacity: [0, item.opacity ?? 1] }, fade);
        mark.tag?.animate({ opacity: [0, 1] }, fade);
      }
    }
    cancelAnimationFrame(this.#frame);
    const started = performance.now();
    const length = animate && !still() ? DURATION : 0;
    const step = (now) => {
      const t = length ? Math.min(1, Math.max(0, (now - started) / length)) : 1;
      const k = ease(t);
      for (const mark of this.#marks.values()) {
        mark.now = mark.from.map((v, i) => v + (mark.to[i] - v) * k);
        this.#place(mark);
      }
      if (t < 1) this.#frame = requestAnimationFrame(step);
    };
    step(started);
  }

  #create() {
    const group = document.createElementNS(SVG, "g");
    const rects = ["halo", "line"].map((name) => {
      const rect = document.createElementNS(SVG, "rect");
      rect.setAttribute("class", name);
      group.append(rect);
      return rect;
    });
    this.layer.append(group);
    return { group, rects, tag: null };
  }

  #label(mark, item) {
    if (!item.label) {
      mark.tag?.remove();
      mark.tag = null;
      return;
    }
    if (!mark.tag) {
      mark.tag = document.createElement("span");
      this.figure.append(mark.tag);
    }
    mark.tag.className = item.kind === "old" ? "tag old" : "tag";
    mark.tag.textContent = item.label;
  }

  #place(mark) {
    const [x1, y1, x2, y2] = mark.now;
    for (const rect of mark.rects) {
      rect.setAttribute("x", x1);
      rect.setAttribute("y", y1);
      rect.setAttribute("width", Math.max(0, x2 - x1));
      rect.setAttribute("height", Math.max(0, y2 - y1));
    }
    if (mark.tag) {
      // Keep the name inside the photo: under the box near the top, pulled left near the right edge.
      const below = y1 < 12;
      mark.tag.classList.toggle("below", below);
      mark.tag.style.top = `${below ? y2 : y1}%`;
      const width = this.figure.clientWidth || 1;
      const most = 100 - (100 * mark.tag.offsetWidth) / width;
      mark.tag.style.left = `${Math.max(0, Math.min(x1, most))}%`;
    }
  }

  #remove(mark) {
    mark.group.remove();
    mark.tag?.remove();
  }
}

/** Give each new box the key of the old box nearest to it, so that one slides into the other. */
export function pairKeys(olds, news) {
  const centre = ([x1, y1, x2, y2]) => [(x1 + x2) / 2, (y1 + y2) / 2];
  const pairs = [];
  olds.forEach((o, i) =>
    news.forEach((n, j) => {
      const [a, b] = [centre(o.box), centre(n.box)];
      pairs.push([Math.hypot(a[0] - b[0], a[1] - b[1]), i, j]);
    }),
  );
  pairs.sort((a, b) => a[0] - b[0]);
  const keys = news.map((_, j) => `new-${j}`);
  const usedOld = new Set();
  const usedNew = new Set();
  for (const [, i, j] of pairs) {
    if (usedOld.has(i) || usedNew.has(j)) continue;
    usedOld.add(i);
    usedNew.add(j);
    keys[j] = `old-${i}`;
  }
  return { olds: olds.map((_, i) => `old-${i}`), news: keys };
}

const overlap = (a, b) => {
  const side = (i) => Math.max(0, Math.min(a[i + 2], b[i + 2]) - Math.max(a[i], b[i]));
  const shared = side(0) * side(1);
  const area = ([x1, y1, x2, y2]) => (x2 - x1) * (y2 - y1);
  return shared ? shared / (area(a) + area(b) - shared) : 0;
};

/** What went wrong on one photo, by the rule the results use: best overlaps pair first. */
export function tally(truth, found) {
  const pairs = truth.flatMap((t, i) => found.map((f, j) => [overlap(t.box, f.box), i, j]));
  pairs.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);
  const seen = new Set();
  const used = new Set();
  let placed = 0;
  let wrongType = 0;
  for (const [share, i, j] of pairs) {
    if (share < 0.3 || seen.has(i) || used.has(j)) continue;
    seen.add(i);
    used.add(j);
    placed += 1;
    if (truth[i].type !== found[j].type) wrongType += 1;
  }
  return { missed: truth.length - placed, extra: found.length - placed, wrongType };
}
