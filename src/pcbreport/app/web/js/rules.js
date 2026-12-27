// The sums the page does, without the page: boxes are [x1, y1, x2, y2] in percent of the photo.

export const overlap = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - w * h);
};

/** The square piece of a photo around a box: its corner and its side. */
export function piece(b) {
  const side = Math.min(100, Math.max(16, (b[2] - b[0]) * 1.25, (b[3] - b[1]) * 1.25));
  const from = (lo, hi) => Math.min(100 - side, Math.max(0, (lo + hi - side) / 2));
  return { side, x: from(b[0], b[2]), y: from(b[1], b[3]) };
}

/**
 * What the data set says about each box, and which of its flaws no box covers. Best overlaps
 * pair first, as in the measured results. A photo of your own has no labels: `truth` is null.
 */
export function compare(photo) {
  const boxes = photo.new.map(() => ({ ok: false, type: null }));
  const truth = photo.truth ?? [];
  const pairs = [];
  const taken = new Set();
  photo.new.forEach((n, i) => truth.forEach((t, j) => pairs.push([overlap(n.box, t.box), i, j])));
  for (const [share, i, j] of pairs.sort((a, b) => b[0] - a[0])) {
    if (share < 0.3 || boxes[i].type || taken.has(j)) continue;
    taken.add(j);
    boxes[i] = { ok: truth[j].type === photo.new[i].type, type: truth[j].type };
  }
  return { boxes, missed: truth.filter((_, j) => !taken.has(j)) };
}

/** What went wrong on one labelled photo. */
export function mistakes(photo) {
  const { boxes, missed } = compare(photo);
  return {
    missed: missed.length,
    extra: boxes.filter((b) => !b.type).length,
    wrongType: boxes.filter((b) => b.type && !b.ok).length,
  };
}

/** How many of each type, in the order they first appear. */
export function byType(types) {
  const counts = new Map();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
}

/** The level of the score a box falls in; `bands` start at the lowest score a box can have. */
export const bandOf = (bands, score) => bands.findLast((b) => score >= b.from) ?? bands[0];

/** A box of a photo as percent of the square that holds the whole photo, centred. */
export function squared([x1, y1, x2, y2], width, height) {
  const side = Math.max(width, height);
  const across = (v) => (100 * (side - width)) / 2 / side + (v * width) / side;
  const down = (v) => (100 * (side - height)) / 2 / side + (v * height) / side;
  return [across(x1), down(y1), across(x2), down(y2)];
}

/**
 * Columns and side of the photos on the panel: as large as fits in W by H. With `full`, only
 * column counts that leave a whole rectangle are tried.
 */
export function grid(n, W, H, gap, { most = Infinity, full = false } = {}) {
  let best = { c: 1, s: Math.min(most, W), h: 0 };
  for (let c = full ? Math.min(4, n) : 1; c <= n; c += 1) {
    if (full && n % c) continue;
    const s = Math.min(most, (W - gap * (c - 1)) / c);
    best = { c, s, h: Math.ceil(n / c) * (s + gap) - gap };
    if (best.h <= H) break;
  }
  return best;
}

/** A spreadsheet file. A cell that a spreadsheet would run as a formula is kept as text. */
export function toCsv(rows) {
  const cell = (value) => {
    let text = String(value);
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
}

const PHOTO = /\.(jpe?g|png|webp)$/i;
export const MOST_BYTES = 10 * 1024 * 1024;
export const MOST_FILES = 500;

/**
 * Which chosen files go to the finder. Hidden files are passed over in silence; the others that
 * cannot be inspected are listed with the reason.
 */
export function sortFiles(files) {
  const named = files
    .map((file) => ({ file, name: file.webkitRelativePath || file.name }))
    .filter(({ file }) => !file.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const take = [];
  const skipped = [];
  for (const { file, name } of named) {
    if (!PHOTO.test(file.name)) skipped.push({ name, code: "unsupported_type" });
    else if (file.size > MOST_BYTES) skipped.push({ name, code: "too_large" });
    else if (take.length === MOST_FILES) skipped.push({ name, code: "too_many" });
    else take.push({ file, name });
  }
  return { take, skipped };
}

/** The server answers with no photos when examples.json is missing or cannot be read. */
export const missingExamples = (saved) => !saved?.photos?.length;
