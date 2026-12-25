"""Build static/js/lettering-data.js: single-stroke letters for the defect names.

The letters are the Hershey "simplex" alphabet, drawn with a pen, one line per stroke, like the
printed legend on a circuit board. Turkish letters are composed here from the same strokes.

    uv run --with Hershey-Fonts python -m pcbreport.app.tools.build_lettering
"""

from __future__ import annotations

import json
import math
from pathlib import Path

Point = tuple[float, float]
Stroke = list[Point]

OUTPUT = Path(__file__).resolve().parents[1] / "static" / "js" / "lettering-data.js"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
BASELINE = 9  # Hershey y coordinate of the baseline; y grows downwards
SIDE = 2.6  # white space on each side of a letter, in font units
SPACE = 11.0
X_TOP, CAP_TOP = -14.0, -21.0  # after moving the baseline to y = 0

CREDIT = (
    "The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the "
    "U. S. National Bureau of Standards. The format of the Font data in the original distribution "
    "was created by James Hurt, Cognition, Inc., 900 Technology Park Drive, Billerica, MA 01821"
)


def smooth(points: Stroke) -> str:
    """SVG path: soft where the original approximates a curve, sharp where it has a real corner."""

    def number(value: float) -> str:
        return f"{value:.2f}".rstrip("0").rstrip(".")

    def at(point: Point) -> str:
        return f"{number(point[0])} {number(point[1])}"

    def is_corner(a: Point, b: Point, c: Point) -> bool:
        turn = math.atan2(c[1] - b[1], c[0] - b[0]) - math.atan2(b[1] - a[1], b[0] - a[0])
        turn = abs((turn + math.pi) % (2 * math.pi) - math.pi)
        return turn > math.radians(62)

    def middle(a: Point, b: Point) -> Point:
        return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)

    closed = len(points) > 3 and points[0] == points[-1]
    if closed:
        ring = points[:-1]
        start = middle(ring[-1], ring[0])
        path = f"M{at(start)}"
        for index, point in enumerate(ring):
            path += f"Q{at(point)} {at(middle(point, ring[(index + 1) % len(ring)]))}"
        return path + "Z"
    path = f"M{at(points[0])}"
    for index in range(1, len(points) - 1):
        a, b, c = points[index - 1 : index + 2]
        if is_corner(a, b, c):
            path += f"L{at(b)}"
        else:
            path += f"L{at(middle(a, b))}Q{at(b)} {at(middle(b, c))}"
    return path + f"L{at(points[-1])}"


def dot(x: float, y: float) -> Stroke:
    return [(x, y), (x + 0.01, y)]


def shifted(strokes: list[Stroke], dx: float) -> list[Stroke]:
    return [[(x + dx, y) for x, y in stroke] for stroke in strokes]


def base_letters() -> dict[str, list[Stroke]]:
    from HersheyFonts import HersheyFonts

    font = HersheyFonts()
    font.load_default_font("futural")
    letters = {}
    for letter in LETTERS:
        strokes = [
            [(float(x), float(y - BASELINE)) for x, y in stroke]
            for stroke in font.strokes_for_text(letter)
        ]
        if letter in "ij":  # the original dot is a tiny diamond; the pen simply touches down
            strokes = [s for s in strokes if min(y for _, y in s) > CAP_TOP - 0.5]
            strokes = [dot(4 if letter == "i" else 6, -21), *strokes]
        letters[letter] = strokes
    return letters


def turkish_letters(base: dict[str, list[Stroke]]) -> dict[str, list[Stroke]]:
    def centre(letter: str) -> float:
        xs = [x for stroke in base[letter] for x, _ in stroke]
        return (min(xs) + max(xs)) / 2

    def two_dots(letter: str, y: float) -> list[Stroke]:
        c = centre(letter)
        return [*base[letter], dot(c - 3.2, y), dot(c + 3.2, y)]

    def breve(letter: str, y: float) -> list[Stroke]:
        c = centre(letter)
        arc = [(-4.0, 0.0), (-3.2, 2.2), (-1.4, 3.4), (1.4, 3.4), (3.2, 2.2), (4.0, 0.0)]
        return [*base[letter], [(c + x, y + dy) for x, dy in arc]]

    def cedilla(letter: str) -> list[Stroke]:
        c = centre(letter)
        tail = [(0.0, 0.0), (0.0, 1.8), (2.0, 2.4), (2.6, 4.0), (1.6, 5.6), (-1.6, 5.8)]
        return [*base[letter], [(c + x, y) for x, y in tail]]

    return {
        "ı": base["i"][1:],
        "İ": [*base["I"], dot(centre("I"), CAP_TOP - 6)],
        "ö": two_dots("o", X_TOP - 5.5),
        "ü": two_dots("u", X_TOP - 5.5),
        "Ö": two_dots("O", CAP_TOP - 5.5),
        "Ü": two_dots("U", CAP_TOP - 5.5),
        "ğ": breve("g", X_TOP - 7.5),
        "Ğ": breve("G", CAP_TOP - 7),
        "ş": cedilla("s"),
        "Ş": cedilla("S"),
        "ç": cedilla("c"),
        "Ç": cedilla("C"),
    }


def build() -> dict[str, dict]:
    base = base_letters()
    glyphs = {" ": {"w": SPACE, "s": []}}
    for letter, strokes in sorted({**base, **turkish_letters(base)}.items()):
        # Space letters by their ink, not by the wide boxes of the 1960s plotter tables.
        xs = [x for stroke in strokes for x, _ in stroke]
        left = min(xs)
        glyphs[letter] = {
            "w": round(max(xs) - left + 2 * SIDE, 2),
            "s": [smooth(stroke) for stroke in shifted(strokes, SIDE - left)],
        }
    return glyphs


def main() -> None:
    body = json.dumps(build(), ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_text(
        f"// Generated by pcbreport/app/tools/build_lettering.py. Do not edit.\n// {CREDIT}\n"
        f"export const CAP_HEIGHT = 21;\nexport const GLYPHS = {body};\n",
        encoding="utf-8",
    )
    print(OUTPUT, OUTPUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
