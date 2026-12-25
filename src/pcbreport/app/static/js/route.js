// Routes copper traces like a board designer: horizontal, vertical and 45 degree runs only.
//
// Every trace has the same shape: from the item straight out to a lane, along the lane to the
// height of its box, into the photo, and if needed a last 45 degree step onto the box edge.
// Six numbers describe it, so a trace can be moved by blending two sets of numbers and every
// moment in between is still a proper trace.
//
// The work is done for a photo on the left and items on the right. For a photo above the items
// the same work is done with x and y swapped.

const CORNER = 16;
const GAP = 12;
const EDGE = 8; // traces keep this far from the edge of the photo
const CROSSING = 100;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const swapPoint = ({ x, y }) => ({ x: y, y: x });
const swapBox = (b) => ({ x1: b.y1, y1: b.x1, x2: b.y2, y2: b.x2 });

/** The corners of a trace before they are cut at 45 degrees. */
function corners({ sx, sy, lane, run, ax, ay }) {
  return [
    { x: sx, y: sy },
    { x: lane, y: sy },
    { x: lane, y: run },
    { x: ax + Math.abs(ay - run), y: run },
  ];
}

function cutCorners(points, size) {
  const length = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const toward = (from, to, distance) => ({
    x: from.x + Math.sign(to.x - from.x) * distance,
    y: from.y + Math.sign(to.y - from.y) * distance,
  });
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const cut = Math.min(size, length(a, b) / 2, length(b, c) / 2);
    result.push(toward(b, a, cut), toward(b, c, cut));
  }
  result.push(points.at(-1));
  return result;
}

/** The points of one trace, first point at the report item, last point on the box. */
export function tracePoints(route, corner = CORNER) {
  const points = [...cutCorners(corners(route), corner), { x: route.ax, y: route.ay }];
  const distinct = points.filter(
    (p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 1e-6,
  );
  return route.axis === "y" ? distinct.map(swapPoint) : distinct;
}

export function toPath(points) {
  return points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join("");
}

export function pathLength(points) {
  return points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
}

/** A trace part of the way between two others. */
export function blend(from, to, t) {
  const mix = (key) => (t >= 1 ? to[key] : from[key] + (to[key] - from[key]) * t);
  const route = { axis: to.axis, open: to.open };
  for (const key of ["sx", "sy", "lane", "run", "ax", "ay"]) route[key] = mix(key);
  return route;
}

const segments = (route) => corners(route).slice(1).map((b, i) => [corners(route)[i], b]);

/** 0 if two straight runs are clear of each other, 1 if too close side by side, 2 if they cross. */
function conflict([a, b], [c, d]) {
  const flat = (p, q) => Math.abs(p.y - q.y) < 1e-6;
  const between = (v, p, q) => v > Math.min(p, q) + 1e-6 && v < Math.max(p, q) - 1e-6;
  if (flat(a, b) !== flat(c, d)) {
    const [h, v] = flat(a, b) ? [[a, b], [c, d]] : [[c, d], [a, b]];
    const cross = between(v[0].x, h[0].x, h[1].x) && between(h[0].y, v[0].y, v[1].y);
    return cross ? 2 : 0;
  }
  const [along, across] = flat(a, b) ? ["x", "y"] : ["y", "x"];
  const start = Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
  const end = Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along]));
  return end - start > 1 && Math.abs(a[across] - c[across]) < GAP - 1 ? 1 : 0;
}

/** How many times the given traces cross. */
export function crossings(routes) {
  let count = 0;
  routes.forEach((one, i) =>
    routes.slice(i + 1).forEach((two) => {
      for (const s of segments(one)) for (const t of segments(two)) count += conflict(s, t) === 2;
    }),
  );
  return count;
}

/** Ways to reach a box: straight into its near edge, or around and onto an edge at 45 degrees. */
function approaches(box, photo, level) {
  const middle = (box.y1 + box.y2) / 2;
  const height = box.y2 - box.y1;
  const land = Math.max(box.x2 - Math.min(18, (box.x2 - box.x1) / 2), (box.x1 + box.x2) / 2);
  const list = [{ run: middle, ax: box.x2, ay: middle, cost: 0 }];
  // Level with the item already: one straight line, unless that spot is needed by another trace.
  if (level > box.y1 + EDGE && level < box.y2 - EDGE) {
    list.push({ run: level, ax: box.x2, ay: level, cost: -1 });
  }
  for (const side of [-1, 1]) {
    if (height > 3 * GAP) {
      const run = middle + side * (height / 4);
      list.push({ run, ax: box.x2, ay: run, cost: 1 });
    }
    const edge = side < 0 ? box.y1 : box.y2;
    for (const [step, cost] of [[14, 3], [28, 4], [42, 5]]) {
      list.push({ run: edge + side * step, ax: land, ay: edge, cost });
    }
  }
  const detour = ({ cost, run, ax, ay }) =>
    cost < 2 ||
    (run > photo.y1 + EDGE && run < photo.y2 - EDGE && ax + Math.abs(ay - run) < photo.x2 - EDGE);
  return list.filter(detour).map((way) => ({ ...way, turn: way.ax + Math.abs(way.ay - way.run) }));
}

const runThrough = (way, box, photo) =>
  way.run > box.y1 - 4 && way.run < box.y2 + 4 && box.x2 > way.turn && box.x1 < photo.x2;

function* orders(values) {
  if (values.length < 2) return yield values;
  for (let i = 0; i < values.length; i += 1) {
    const rest = values.filter((_, j) => j !== i);
    for (const tail of orders(rest)) yield [values[i], ...tail];
  }
}

function cheapest(options, cost) {
  let best = null;
  let lowest = Infinity;
  for (const option of options) {
    const price = cost(option);
    if (price < lowest) [best, lowest] = [option, price];
  }
  return best;
}

function pickApproaches(starts, boxes, photo) {
  const lists = boxes.map((box, i) => {
    const ways = box ? approaches(box, photo, starts[i].y) : [{ cost: 0 }];
    return ways.map((way) => {
      if (!box) return { ...way, i };
      const blocked = boxes.filter((other, j) => other && j !== i && runThrough(way, other, photo));
      const climb = Math.abs(way.run - starts[i].y) * 0.004;
      return { ...way, i, cost: way.cost + climb + blocked.length * CROSSING };
    });
  });
  const together = (a, b) => {
    if (a.run === undefined || b.run === undefined) return 0;
    const ahead = (starts[a.i].y - starts[b.i].y) * (a.run - b.run);
    return (ahead < 0 ? CROSSING : 0) + (Math.abs(a.run - b.run) < GAP ? CROSSING / 2 : 0);
  };
  let best = null;
  let lowest = Infinity;
  const search = (chosen, price) => {
    if (price >= lowest) return;
    if (chosen.length === lists.length) {
      [best, lowest] = [chosen, price];
      return;
    }
    for (const way of lists[chosen.length]) {
      const extra = chosen.reduce((sum, other) => sum + together(other, way), way.cost);
      search([...chosen, way], price + extra);
    }
  };
  search([], 0);
  return best;
}

/**
 * Plan one trace per item.
 * @param starts one point per item  @param boxes one box in page units per item, or null
 * @param axis "x" when the photo is left of the items, "y" when it is above them
 * @param clear width of the empty strip beside the photo where lanes may run
 */
export function planRoutes({ starts, boxes, photo, axis, clear = Infinity }) {
  if (axis === "y") {
    const routes = planRoutes({
      starts: starts.map(swapPoint),
      boxes: boxes.map((b) => b && swapBox(b)),
      photo: swapBox(photo),
      axis: "x",
      clear,
    });
    return routes.map((route) => ({ ...route, axis: "y" }));
  }
  const channel = Math.min(Math.min(...starts.map((s) => s.x)) - photo.x2, clear);
  const count = starts.length;
  const gap = Math.min(GAP, (channel - 8) / (count + 1));
  const centre = photo.x2 + Math.max(channel * 0.42, ((count + 1) * gap) / 2);
  const lanes = starts.map((_, i) => centre + (i - (count - 1) / 2) * gap);
  const ways = pickApproaches(starts, boxes, photo);

  const build = (order) =>
    starts.map((s, i) => {
      const lane = order[i];
      if (!boxes[i]) {
        const stop = photo.x2 + clamp(channel * 0.42 + CORNER + 4, 24, Math.max(channel - 8, 24));
        return { axis, open: true, sx: s.x, sy: s.y, lane, run: s.y, ax: stop, ay: s.y };
      }
      const { run, ax, ay } = ways[i];
      return { axis, open: false, sx: s.x, sy: s.y, lane, run, ax, ay };
    });
  const best = cheapest(orders(lanes), (order) => {
    const routes = build(order);
    let price = 0;
    routes.forEach((one, i) =>
      routes.slice(i + 1).forEach((two) => {
        for (const s of segments(one)) for (const t of segments(two)) price += conflict(s, t);
      }),
    );
    return price;
  });
  return build(best);
}
