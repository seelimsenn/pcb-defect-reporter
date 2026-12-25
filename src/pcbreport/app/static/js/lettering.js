// Draws a defect name with single pen strokes, in the same weight as the copper traces.
import { CAP_HEIGHT, GLYPHS } from "./lettering-data.js";
import { calm, svg } from "./dom.js";

const PEN = 2.9; // stroke width in CSS pixels
const LINE = 1.72; // line height as a multiple of the cap height
const DESCENT = 0.36;
const WRITING_MS = 480;

export const canDraw = (text) => [...text].every((letter) => GLYPHS[letter]);

const widthOf = (text) => [...text].reduce((sum, letter) => sum + GLYPHS[letter].w, 0);

function wrap(text, limit) {
  const lines = [];
  for (const word of text.split(" ")) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && widthOf(longer) <= limit) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** @returns {SVGElement} the drawn text, at most `width` pixels wide */
export function letter(text, { width, cap }) {
  const scale = cap / CAP_HEIGHT;
  const lines = wrap(text, width / scale);
  const drawnWidth = Math.max(...lines.map(widthOf)) * scale;
  const height = cap * (1 + LINE * (lines.length - 1) + DESCENT) + PEN;
  const picture = svg("svg", {
    class: "lettering",
    width: drawnWidth.toFixed(1),
    height: height.toFixed(1),
    "stroke-width": (PEN / scale).toFixed(2),
    "aria-hidden": "true",
    focusable: "false",
  });
  lines.forEach((line, row) => {
    let x = 0;
    const y = PEN / 2 + cap * (1 + LINE * row);
    for (const symbol of line) {
      const glyph = GLYPHS[symbol];
      const place = `translate(${(x * scale).toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)})`;
      picture.append(
        svg("g", { transform: place }, ...glyph.s.map((d) => svg("path", { d, pathLength: 1 }))),
      );
      x += glyph.w;
    }
  });
  return picture;
}

/** Write the strokes one after another, the way a pen would. */
export function writeIn(picture) {
  if (calm()) return;
  const strokes = [...picture.querySelectorAll("path")];
  const each = WRITING_MS / (strokes.length + 2);
  strokes.forEach((stroke, i) => {
    stroke.animate(
      [
        { strokeDasharray: "1 1", strokeDashoffset: 1, opacity: 0 },
        { strokeDasharray: "1 1", strokeDashoffset: 0.9, opacity: 1, offset: 0.1 },
        { strokeDasharray: "1 1", strokeDashoffset: 0, opacity: 1 },
      ],
      { duration: each * 3, delay: each * i, easing: "ease-out", fill: "backwards" },
    );
  });
}
