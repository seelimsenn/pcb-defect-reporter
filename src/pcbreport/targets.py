"""Turn labelled boxes into the report the model should write for one window."""

from __future__ import annotations

from pcbreport.schema import DEFECT_TYPES, REGIONS, check_report, region_of
from pcbreport.views import visible_labels

SMALL_BELOW = 10  # percent of the window, longest side of the box
LARGE_FROM = 30


def _percent_span(low: float, high: float, start: int, size: int) -> tuple[int, int]:
    """One side of a box as whole percent of the window, never empty, never outside 0..100."""
    a = min(100, max(0, round(100 * (low - start) / size)))
    b = min(100, max(0, round(100 * (high - start) / size)))
    if b <= a:
        a = min(a, 99)
        b = a + 1
    return a, b


def percent_box(box: list[float], window: list[int]) -> list[int]:
    wx1, wy1, wx2, wy2 = window
    x1, x2 = _percent_span(box[0], box[2], wx1, wx2 - wx1)
    y1, y2 = _percent_span(box[1], box[3], wy1, wy2 - wy1)
    return [x1, y1, x2, y2]


def _describe(kind: str, box: list[int]) -> str:
    longest = max(box[2] - box[0], box[3] - box[1])
    size = "Small" if longest < SMALL_BELOW else "Large" if longest >= LARGE_FROM else "Medium"
    return f"{size} {DEFECT_TYPES[kind].looks_like}."


def _reading_order(item: dict) -> tuple:
    x1, y1, x2, y2 = item["box"]
    row = REGIONS.index(item["region"]) // 3
    return row, x1 + x2, y1 + y2, item["type"]


def build_report(labels: list[dict], window: list[int]) -> dict:
    visible = visible_labels(labels, window)
    if visible is None:
        raise ValueError(f"window {window} is not acceptable for these labels")
    items = []
    for label in visible:
        box = percent_box(label["box"], window)
        items.append(
            {
                "type": label["type"],
                "region": region_of(box),
                "box": box,
                "description": _describe(label["type"], box),
            }
        )
    return check_report({"defects": sorted(items, key=_reading_order)})
