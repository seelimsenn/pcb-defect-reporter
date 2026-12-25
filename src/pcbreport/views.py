"""Choose the fixed off-centre crop (the "window") through which a photo is seen.

The inspection machine crops around the defect, so on the full photo "center" is almost
always right. A random window moves the defect away from the middle.

Boxes are [x1, y1, x2, y2] in original pixels.
"""

from __future__ import annotations

import random

from pcbreport.schema import MAX_DEFECTS

SIDE_SHARE = 0.70
FULL_SHARE = 0.20
ATTEMPTS = 60
KEEP_SHARE = 0.75  # a box counts as inside when at least this much of its area is
SLIVER = 1.0  # overlap of at most this many pixels counts as none


def window_side(width: int) -> int:
    return round(SIDE_SHARE * width)


def visible_labels(labels: list[dict], window: list[int]) -> list[dict] | None:
    """Labels seen through the window, clipped to it, or None if the window is not acceptable."""
    wx1, wy1, wx2, wy2 = window
    inside = []
    for label in labels:
        x1, y1, x2, y2 = label["box"]
        clipped = [max(x1, wx1), max(y1, wy1), min(x2, wx2), min(y2, wy2)]
        width = max(0.0, clipped[2] - clipped[0])
        height = max(0.0, clipped[3] - clipped[1])
        area = (x2 - x1) * (y2 - y1)
        if width * height > 0 and width * height >= KEEP_SHARE * area:
            inside.append({"type": label["type"], "box": clipped})
        elif min(width, height) > SLIVER:
            return None
    return inside if 1 <= len(inside) <= MAX_DEFECTS else None


def choose_window(
    labels: list[dict], width: int, height: int, rng: random.Random
) -> list[int] | None:
    """A random acceptable window, sometimes the full image, or None if the image is unusable."""
    full = [0, 0, width, height]
    full_allowed = 1 <= len(labels) <= MAX_DEFECTS
    if full_allowed and rng.random() < FULL_SHARE:
        return full
    side = window_side(min(width, height))
    for _ in range(ATTEMPTS):
        x, y = rng.randint(0, width - side), rng.randint(0, height - side)
        window = [x, y, x + side, y + side]
        if visible_labels(labels, window) is not None:
            return window
    return full if full_allowed else None
