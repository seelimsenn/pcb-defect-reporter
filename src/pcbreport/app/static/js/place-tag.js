// Where the name of a labelled place goes: beside its box, inside the photo, covering as little
// as it can.

const GAP = 14;
const MARGIN = 4;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

/**
 * @param places rectangles that should stay readable: labelled boxes and names already placed
 * @param copper thin rectangles along the traces; covering one is the lesser harm
 * @returns the rectangle of the name
 */
export function placeTag(box, { width, height }, frame, { places, copper }) {
  const spots = [box.y1 - height - GAP, box.y2 + GAP].flatMap((y) =>
    [box.x1, box.x2 - width].map((x) => {
      const x1 = clamp(x, frame.x1 + MARGIN, frame.x2 - width - MARGIN);
      const y1 = clamp(y, frame.y1 + MARGIN, frame.y2 - height - MARGIN);
      return { x1, y1, x2: x1 + width, y2: y1 + height };
    }),
  );
  const hit = (spot, list) =>
    list.filter((r) => r.x1 < spot.x2 && r.x2 > spot.x1 && r.y1 < spot.y2 && r.y2 > spot.y1).length;
  const cost = (spot) => hit(spot, places) * 100 + hit(spot, copper);
  return spots.reduce((best, spot) => (cost(spot) < cost(best) ? spot : best));
}
