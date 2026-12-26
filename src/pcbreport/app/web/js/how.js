// The three steps of finding, shown on one photo with the finder's real candidate boxes.

import { Board } from "./board.js";
import { TEXT, TYPES } from "./text.js";

const $ = (id) => document.getElementById(id);

export function setupHow(state, marksFor) {
  const item = state.gallery.items.find((entry) => entry.id === state.gallery.hero);
  const section = $("how");
  if (!item?.candidates) {
    section.hidden = true;
    return null;
  }
  const board = new Board($("how-board"));
  const lens = document.createElement("div");
  lens.className = "lens";
  $("how-board").append(lens);
  let step = -1;

  const boxes = () => {
    if (step === 0) {
      return item.candidates.map((c, i) => ({
        key: `c-${i}`,
        box: c.box,
        kind: "new candidate",
        opacity: Math.min(1, 0.18 + c.score),
        delay: i * 45,
      }));
    }
    return marksFor(item, "new", { labels: step === 2 });
  };

  /** A round magnifier showing the camera's own pixels around the first box. */
  const magnify = () => {
    const found = item.new[0];
    lens.classList.toggle("on", step === 2 && Boolean(found));
    if (!found) return;
    const [x1, y1, x2, y2] = found.box;
    const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
    const zoom = Math.min(5, Math.max(1.8, 30 / Math.max(x2 - x1, y2 - y1)));
    lens.style.backgroundImage = `url("/examples/${item.pixels}")`;
    // The lens is 46% of the board wide; the picture inside it is `zoom` boards wide.
    lens.style.backgroundSize = `${(zoom / 0.46) * 100}%`;
    const share = 0.46 / zoom;
    const at = (c) => (100 * Math.min(1, Math.max(0, (c / 100 - share / 2) / (1 - share)))).toFixed(2);
    lens.style.backgroundPosition = `${at(cx)}% ${at(cy)}%`;
    // Put the lens in the corner farthest from the flaw.
    lens.style.left = cx < 50 ? "58%" : "-4%";
    lens.style.top = cy < 50 ? "58%" : "-4%";
  };

  const number = (value) => value.toLocaleString(state.lang, { maximumFractionDigits: 2 });

  const figure = (value, note, className = "big") => [
    Object.assign(document.createElement("span"), { className, textContent: number(value) }),
    Object.assign(document.createElement("span"), { className: "small", textContent: note }),
  ];

  /** The right side: each step's own numbers, then the report's words. */
  const written = () => {
    const t = TEXT[state.lang];
    const threshold = state.results?.settings.threshold;
    if (step === 0) return $("written").replaceChildren(...figure(item.proposed, t.proposed));
    if (step === 1 && threshold) {
      const scores = new Intl.ListFormat(state.lang).format(item.scores.map(number));
      const note = t.kept(item.scores.length, scores, number(threshold));
      return $("written").replaceChildren(...figure(item.scores.length, note, "big is-new"));
    }
    $("written").replaceChildren(
      ...item.new.flatMap((d) => {
        const [name, what] = TYPES[d.type][state.lang];
        const kind = Object.assign(document.createElement("p"), { className: "kind", textContent: name });
        const region = regionOf(d.box);
        const plain = Object.assign(document.createElement("p"), {
          className: "plain",
          textContent: `${t.inPlace(t.where[region])}. ${what}`,
        });
        return [kind, plain];
      }),
    );
  };

  const show = (next, animate = true) => {
    if (next === step && animate) return;
    step = next;
    section.dataset.step = step;
    for (const [i, li] of [...$("steps").children].entries()) li.classList.toggle("on", i === step);
    board.draw(boxes(), { animate });
    magnify();
    written();
  };

  const scrolled = () => {
    const room = section.offsetHeight - innerHeight;
    const progress = Math.min(1, Math.max(0, (scrollY - section.offsetTop) / room));
    show(progress < 0.28 ? 0 : progress < 0.62 ? 1 : 2);
  };

  const render = () => {
    const t = TEXT[state.lang];
    board.show(`/examples/${item.image}`, t.photo);
    $("step1-note").textContent = t.step1Note(item.proposed, item.candidates.length);
    const threshold = state.results?.settings.threshold;
    $("step2-note").textContent = threshold ? t.step2Note(number(threshold)) : "";
    show(Math.max(0, step), false);
  };

  addEventListener("scroll", scrolled, { passive: true });
  render();
  scrolled();
  return { render };
}

export function regionOf([x1, y1, x2, y2]) {
  const column = Math.min(2, Math.floor((x1 + x2) / 2 / (100 / 3)));
  const row = Math.min(2, Math.floor((y1 + y2) / 2 / (100 / 3)));
  return [
    ["top left", "top center", "top right"],
    ["middle left", "center", "middle right"],
    ["bottom left", "bottom center", "bottom right"],
  ][row][column];
}
