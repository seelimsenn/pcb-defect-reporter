import assert from "node:assert/strict";
import { test } from "node:test";
import { blend, crossings, planRoutes, tracePoints } from "../../src/pcbreport/app/static/js/route.js";

const PHOTO = { x1: 0, y1: 0, x2: 700, y2: 700 };
const starts = (...ys) => ys.map((y) => ({ x: 880, y }));
const box = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });
const wide = (from, boxes) => planRoutes({ starts: from, boxes, photo: PHOTO, axis: "x" });

function assertBoardAngles(points) {
  for (let i = 1; i < points.length; i += 1) {
    const dx = Math.abs(points[i].x - points[i - 1].x);
    const dy = Math.abs(points[i].y - points[i - 1].y);
    const fine = dx < 0.01 || dy < 0.01 || Math.abs(dx - dy) < 0.01;
    assert.ok(fine, `segment ${i} runs ${dx.toFixed(2)} by ${dy.toFixed(2)}`);
  }
}

function onEdge(p, b) {
  const near = (a, c) => Math.abs(a - c) < 0.01;
  const inX = p.x >= b.x1 - 0.01 && p.x <= b.x2 + 0.01;
  const inY = p.y >= b.y1 - 0.01 && p.y <= b.y2 + 0.01;
  return (inX && (near(p.y, b.y1) || near(p.y, b.y2))) || (inY && (near(p.x, b.x1) || near(p.x, b.x2)));
}

function random(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

test("one trace runs from the item to the edge of its box", () => {
  const target = box(300, 200, 360, 250);
  const [route] = wide(starts(420), [target]);
  const points = tracePoints(route);
  assertBoardAngles(points);
  assert.deepEqual(points[0], { x: 880, y: 420 });
  assert.ok(onEdge(points.at(-1), target));
});

test("a small height difference is still drawn with 45 degree corners", () => {
  for (const dy of [0, 1, 5, 12, 27, 28, 29, 60]) {
    assertBoardAngles(tracePoints(wide(starts(225 + dy), [box(300, 200, 360, 250)])[0]));
  }
});

test("an item level with its box gets a straight line, not a tiny kink", () => {
  const points = tracePoints(wide(starts(231), [box(300, 200, 360, 250)])[0]);
  assert.deepEqual(points.map((p) => p.y), points.map(() => 231));
});

test("a trace never leaves the photo and turns back into it", () => {
  const routes = wide(starts(494, 674), [box(424, 149, 697, 457), box(543, 65, 612, 133)]);
  for (const route of routes) {
    const xs = tracePoints(route).map((p) => p.x);
    xs.slice(1).forEach((x, i) => assert.ok(x <= xs[i] + 0.01, "every step goes toward the photo"));
    assert.ok(route.ax + Math.abs(route.ay - route.run) <= PHOTO.x2);
  }
});

test("traces in the same order as their boxes do not cross", () => {
  const cases = [
    [[300, 420, 540, 660], [box(50, 20, 90, 60), box(400, 90, 460, 140), box(200, 200, 260, 250), box(500, 300, 540, 340)]],
    [[80, 200, 320], [box(100, 500, 150, 540), box(300, 560, 350, 600), box(500, 640, 550, 680)]],
    [[100, 600], [box(100, 300, 150, 340), box(300, 400, 350, 440)]],
  ];
  for (const [ys, boxes] of cases) {
    const routes = wide(starts(...ys), boxes);
    routes.forEach((route) => assertBoardAngles(tracePoints(route)));
    assert.equal(crossings(routes), 0);
  }
});

test("two boxes side by side get their own lines", () => {
  const left = box(20, 300, 120, 400);
  const right = box(300, 300, 400, 400);
  const routes = wide(starts(200, 330), [left, right]);
  assert.equal(crossings(routes), 0);
  const [a, b] = routes;
  assert.ok(Math.abs(a.run - b.run) >= 10, "the lines need a visible gap");
  assert.ok(onEdge(tracePoints(a).at(-1), left));
  const through = tracePoints(a).some((p) => p.x > right.x1 && p.x < right.x2 && p.y > right.y1 && p.y < right.y2);
  assert.equal(through, false);
  assert.ok(a.run < right.y1 || a.run > right.y2, "the far line passes around the near box");
});

test("an answer that points nowhere stops before the photo", () => {
  const [route] = wide(starts(300), [null]);
  const points = tracePoints(route);
  assertBoardAngles(points);
  assert.equal(route.open, true);
  assert.ok(points.at(-1).x > PHOTO.x2 + 20);
  assert.ok(points.at(-1).x < 880);
});

test("random layouts always keep board angles, separate lanes and land on the box", () => {
  const next = random(11);
  for (let round = 0; round < 300; round += 1) {
    const count = 1 + Math.floor(next() * 4);
    const boxes = Array.from({ length: count }, () => {
      const x1 = next() * 600;
      const y1 = next() * 600;
      return box(x1, y1, x1 + 12 + next() * (688 - x1), y1 + 12 + next() * (688 - y1));
    });
    const routes = wide(starts(...boxes.map((_, i) => 250 + i * 118)), boxes);
    assert.equal(new Set(routes.map((r) => Math.round(r.lane))).size, count);
    routes.forEach((route, i) => {
      const points = tracePoints(route);
      assertBoardAngles(points);
      assert.ok(onEdge(points.at(-1), boxes[i]));
    });
  }
});

test("every moment of a move is itself a proper trace", () => {
  const from = wide(starts(300), [box(100, 500, 160, 560)])[0];
  const to = wide(starts(340), [box(560, 40, 640, 90)])[0];
  const open = wide(starts(300), [null])[0];
  for (let t = 0; t <= 1.0001; t += 0.05) {
    assertBoardAngles(tracePoints(blend(from, to, t)));
    assertBoardAngles(tracePoints(blend(open, to, t)));
  }
  assert.deepEqual(tracePoints(blend(from, to, 1)), tracePoints(to));
});

test("under the photo, traces leave upwards", () => {
  const photo = { x1: 0, y1: 0, x2: 390, y2: 390 };
  const from = [{ x: 30, y: 560 }, { x: 18, y: 700 }];
  const boxes = [box(200, 40, 240, 80), box(60, 200, 100, 240)];
  const routes = planRoutes({ starts: from, boxes, photo, axis: "y" });
  routes.forEach((route, i) => {
    const points = tracePoints(route);
    assertBoardAngles(points);
    assert.deepEqual(points[0], from[i]);
    assert.equal(points[1].x, from[i].x);
    assert.ok(points[1].y < from[i].y);
    assert.ok(onEdge(points.at(-1), boxes[i]));
  });
});
