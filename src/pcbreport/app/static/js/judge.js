// Compares a report with the dataset's label, by the same rule the evaluation uses:
// boxes are paired by best overlap first, and a hit needs IoU of at least 0.3 and the same type.

export const HIT_IOU = 0.3;

export function iou(a, b) {
  const width = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const height = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (width <= 0 || height <= 0) return 0;
  const shared = width * height;
  const area = (box) => (box[2] - box[0]) * (box[3] - box[1]);
  return shared / (area(a) + area(b) - shared);
}

function kindOf(claim, label, overlap) {
  const sameType = claim.type === label.type;
  if (overlap >= HIT_IOU) return sameType ? "match" : "type";
  return sameType ? "place" : "both";
}

/**
 * For every claim: kind is "match", "type" (wrong type), "place" (wrong place), "both" or "extra";
 * label is the index of the true defect it was compared with, or null.
 */
export function judge(report, truth) {
  const claims = report.defects;
  const labels = truth.defects;
  const partner = claims.map(() => null);
  const taken = new Set();

  const pair = (claim, label) => {
    partner[claim] = label;
    taken.add(label);
  };
  claims
    .flatMap((c, i) => labels.map((l, j) => ({ i, j, overlap: iou(c.box, l.box) })))
    .filter((p) => p.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || a.j - b.j || a.i - b.i)
    .forEach(({ i, j }) => {
      if (partner[i] === null && !taken.has(j)) pair(i, j);
    });
  // No overlap at all: compare with a free label, of the same type if there is one.
  for (const sameType of [true, false]) {
    claims.forEach((claim, i) => {
      if (partner[i] !== null) return;
      const j = labels.findIndex((l, k) => !taken.has(k) && (!sameType || l.type === claim.type));
      if (j !== -1) pair(i, j);
    });
  }

  const items = claims.map((claim, i) => {
    if (partner[i] === null) return { kind: "extra", label: null, overlap: 0 };
    const label = labels[partner[i]];
    const overlap = iou(claim.box, label.box);
    return { kind: kindOf(claim, label, overlap), label: partner[i], overlap };
  });
  return {
    items,
    matched: items.filter((item) => item.kind === "match").length,
    missed: labels.map((_, j) => j).filter((j) => !taken.has(j)),
  };
}
