// The copper on the page. Each trace joins one report item to the place it talks about.
//
// A trace has a goal: the route it should take, the outline at its end, and a state:
//   "waiting"  only the pad beside the item, nothing to point at yet
//   "joined"   connected to its place
//   "open"     stops short of the photo, because the answer names no valid place
// When the goal changes, the trace moves there from wherever it is at that moment.
import { calm, svg } from "./dom.js";
import { blend, pathLength, toPath, tracePoints } from "./route.js";

const TRAVEL_MS = 640; // leave the item and reach the photo
const OUTLINE_MS = 280; // then draw the outline around the place
const SLIDE_MS = 780; // move from one place to another
const RETRACT_MS = 380;
const STAGGER_MS = 70;

const settleDown = (t) => 1 - (1 - t) ** 3;
const glide = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const part = (t, start, end) => Math.min(Math.max((t - start) / (end - start), 0), 1);
const mix = (a, b, t) => a + (b - a) * t;
const lengthOf = (route) => pathLength(tracePoints(route));

function mixBox(a, b, t) {
  const keys = ["x1", "y1", "x2", "y2"];
  return Object.fromEntries(keys.map((key) => [key, mix(a[key], b[key], t)]));
}

function sameRoute(a, b) {
  const keys = ["sx", "sy", "lane", "run", "ax", "ay"];
  return keys.every((key) => Math.abs(a[key] - b[key]) < 0.5);
}

/** A loop with 45 degree corners around a place, starting where the trace lands on it. */
function outline({ x1, y1, x2, y2 }, landing) {
  const cut = Math.min(9, (x2 - x1) / 3.4, (y2 - y1) / 3.4);
  const loop = [
    { x: x1 + cut, y: y1 },
    { x: x2 - cut, y: y1 },
    { x: x2, y: y1 + cut },
    { x: x2, y: y2 - cut },
    { x: x2 - cut, y: y2 },
    { x: x1 + cut, y: y2 },
    { x: x1, y: y2 - cut },
    { x: x1, y: y1 + cut },
  ];
  const within = (v, a, b) => v >= Math.min(a, b) - 0.6 && v <= Math.max(a, b) + 0.6;
  const side = [0, 2, 4, 6].find((i) => {
    const [a, b] = [loop[i], loop[i + 1]];
    return within(landing.x, a.x, b.x) && within(landing.y, a.y, b.y);
  });
  if (side === undefined) return toPath([...loop, loop[0]]);
  return toPath([landing, ...loop.slice(side + 1), ...loop.slice(0, side + 1), landing]);
}

class Trace {
  constructor() {
    this.lineGap = svg("path", { class: "gap" });
    this.loopGap = svg("path", { class: "gap" });
    this.line = svg("path", { pathLength: 1 });
    this.loop = svg("path", { pathLength: 1 });
    this.start = svg("circle", { r: 5 });
    this.end = svg("circle", { class: "end", r: 6 });
    const parts = [this.lineGap, this.loopGap, this.line, this.loop, this.start, this.end];
    this.node = svg("g", { class: "trace" }, ...parts);
    this.goal = null;
    this.now = null; // {route, box, drawn, ring}: what is on screen; drawn and ring go from 0 to 1
    this.move = null;
  }

  aim(goal, { layoutOnly = false, delay = 0 } = {}) {
    const before = this.goal;
    const sameClaim = before && before.key === goal.key && before.state === goal.state;
    this.goal = goal;
    if (sameClaim && this.move) return; // keep moving, toward the corrected goal
    if (calm() || goal.state === "waiting") return this.settle();
    if (sameClaim && (layoutOnly || sameRoute(before.route, goal.route))) return this.settle();
    this.move = { ...this.#plan(goal), from: this.now, begin: performance.now() + delay };
  }

  leave() {
    this.node.classList.add("is-leaving");
    this.goal = { ...this.goal, state: "gone" };
    const joined = this.now?.ring > 0 && !calm();
    this.move = { step: this.#retract, duration: joined ? RETRACT_MS : 1, from: this.now, begin: performance.now() };
  }

  #plan(goal) {
    const joined = this.now?.ring > 0;
    if (goal.state === "open" && joined) return { step: this.#retract, duration: RETRACT_MS };
    if (joined || (goal.state === "open" && this.now?.drawn > 0)) return { step: this.#slide, duration: SLIDE_MS };
    return { step: this.#travel, duration: goal.box ? TRAVEL_MS + OUTLINE_MS : TRAVEL_MS };
  }

  settle() {
    const { route, box, state, end } = this.goal;
    this.move = null;
    this.now = { route, box, drawn: state === "waiting" ? 0 : 1, ring: state === "joined" ? 1 : 0 };
    this.node.dataset.end = state === "joined" ? (end ?? "none") : "none";
    this.#draw();
  }

  /** @returns {boolean} true while the trace is still moving */
  step(time) {
    if (!this.move) return false;
    const { step, from, begin, duration } = this.move;
    const t = part(time, begin, begin + duration);
    if (t >= 1) {
      if (this.goal.state === "gone") this.node.remove();
      else this.settle();
      this.move = null;
      return false;
    }
    if (t > 0) {
      this.now = step.call(this, from, t);
      this.#draw();
    }
    return true;
  }

  // Joined to one place, moving to another. Every frame is a complete trace.
  #slide(from, t) {
    const { route, box, state } = this.goal;
    const e = glide(t);
    const between = from.box && box ? mixBox(from.box, box, e) : box;
    return { route: blend(from.route, route, e), box: between, drawn: 1, ring: state === "joined" ? 1 : 0 };
  }

  // From the item to the photo; a trace that was cut short continues from where it stopped.
  #travel(from, t) {
    this.node.dataset.end = "none";
    const { route, box } = this.goal;
    const already = from ? (lengthOf(from.route) * from.drawn) / lengthOf(route) : 0;
    const arrive = box ? TRAVEL_MS / (TRAVEL_MS + OUTLINE_MS) : 1;
    const e = glide(part(t, 0, arrive));
    const start = from ? { sx: mix(from.route.sx, route.sx, e), sy: mix(from.route.sy, route.sy, e) } : {};
    return {
      route: { ...route, ...start },
      box,
      drawn: Math.max(mix(Math.min(already, 1), 1, e), 0.001),
      ring: box ? settleDown(part(t, arrive * 0.96, 1)) : 0,
    };
  }

  // The connection is cut: back along its own path to the short stub, or to nothing.
  #retract(from, t) {
    this.node.dataset.end = "none";
    const { route, state } = this.goal;
    const left = state === "gone" ? 0.001 : Math.min(lengthOf(route) / lengthOf(from.route), 1);
    const e = settleDown(part(t, 0.15, 1));
    const start = { sx: mix(from.route.sx, route.sx, e), sy: mix(from.route.sy, route.sy, e) };
    return {
      route: { ...from.route, ...start },
      box: from.box,
      drawn: mix(from.drawn, left, e),
      ring: from.ring * (1 - part(t, 0, 0.4)),
    };
  }

  #draw() {
    const { route, box, drawn, ring } = this.now;
    const points = tracePoints(route);
    const landing = points.at(-1);
    const show = (path, amount) => {
      path.style.visibility = amount > 0 ? "visible" : "hidden";
      path.style.strokeDasharray = amount < 1 ? `${amount} 2` : "none";
    };
    for (const path of [this.line, this.lineGap]) path.setAttribute("d", toPath(points));
    show(this.line, drawn);
    this.lineGap.style.visibility = drawn >= 1 ? "visible" : "hidden";
    if (box) for (const path of [this.loop, this.loopGap]) path.setAttribute("d", outline(box, landing));
    show(this.loop, box ? ring : 0);
    this.loopGap.style.visibility = box && ring >= 1 ? "visible" : "hidden";
    for (const [pad, point] of [[this.start, points[0]], [this.end, landing]]) {
      pad.setAttribute("cx", point.x);
      pad.setAttribute("cy", point.y);
    }
  }
}

export class Copper {
  constructor(layer) {
    this.labels = svg("g");
    this.group = svg("g");
    layer.append(this.labels, this.group);
    this.traces = [];
    this.leaving = [];
    this.frame = 0;
  }

  /**
   * @param goals one {route, box, state, end, key} per item; `end` is "match", "miss" or null
   * @param layoutOnly the page moved, not the report: follow it without a show
   */
  aim(goals, { layoutOnly = false } = {}) {
    for (const trace of this.traces.splice(goals.length)) {
      trace.leave();
      this.leaving.push(trace);
    }
    goals.forEach((goal, i) => {
      if (!this.traces[i]) {
        this.traces[i] = new Trace();
        this.group.append(this.traces[i].node);
      }
      this.traces[i].aim(goal, { layoutOnly, delay: i * STAGGER_MS });
    });
    this.frame ||= requestAnimationFrame((time) => this.#tick(time));
  }

  highlight(index) {
    this.traces.forEach((trace, i) => trace.node.classList.toggle("is-focus", i === index));
  }

  showLabels(boxes) {
    const place = ({ x1, y1, x2, y2 }) => ({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
    const rows = boxes.flatMap((box) => [
      svg("rect", { class: "truth-gap", ...place(box) }),
      svg("rect", { class: "truth-line", ...place(box) }),
    ]);
    this.labels.replaceChildren(...rows);
  }

  #tick(time) {
    const moving = this.traces.map((trace) => trace.step(time)).some(Boolean);
    this.leaving = this.leaving.filter((trace) => trace.step(time));
    const more = moving || this.leaving.length > 0;
    this.frame = more ? requestAnimationFrame((next) => this.#tick(next)) : 0;
  }
}
