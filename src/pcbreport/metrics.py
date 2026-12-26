"""Scores for a list of reports. No model code here, so it is easy to test."""

from __future__ import annotations

import json
import re
from collections import Counter
from typing import Any

import numpy as np

from pcbreport.schema import (
    DEFECT_TYPES,
    ReportError,
    check_report,
    check_shape,
    parse_report,
    region_of,
)

TYPES = list(DEFECT_TYPES)
HIT_IOU = 0.3
Report = dict[str, Any]


def read_prediction(raw: str) -> dict[str, Any]:
    """Strict reading of one model answer."""
    try:
        return {"valid": True, "error": None, "report": parse_report(raw)}
    except ReportError as error:
        return {"valid": False, "error": str(error), "report": None}


def recover_report(raw: str) -> Report | None:
    """Forgiving reading: the first valid report found anywhere in the text."""
    decoder = json.JSONDecoder()
    start = raw.find("{")
    while start != -1:
        try:
            return check_report(decoder.raw_decode(raw, start)[0])
        except (ReportError, json.JSONDecodeError):
            start = raw.find("{", start + 1)
    return None


def read_shape(raw: str) -> Report | None:
    """Like the strict reading, but a box with no area is let through (it never hits)."""
    try:
        return check_shape(json.loads(raw))
    except (ReportError, json.JSONDecodeError):
        return None


def read_type_names(raw: str) -> Report | None:
    """Defect types named anywhere in free text. Only the types mean anything here."""
    text = raw.lower()
    found = [t for t in TYPES if re.search(rf"(?<![a-z]){t.replace('_', '[ _]')}(?![a-z])", text)]
    if not found:
        return None
    blank = {"region": "center", "box": [0, 0, 0, 0], "description": ""}
    return {"defects": [{"type": t, **blank} for t in found]}


def box_iou(a: list[float], b: list[float]) -> float:
    """Overlap of two boxes: shared area divided by joint area, 0 to 1."""
    width = min(a[2], b[2]) - max(a[0], b[0])
    height = min(a[3], b[3]) - max(a[1], b[1])
    if width <= 0 or height <= 0:
        return 0.0
    shared = width * height
    total = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - shared
    return shared / total


def match_boxes(
    truth: list[list[float]], guesses: list[list[float]]
) -> list[tuple[int | None, float]]:
    """Pair every true box with at most one guess, best overlaps first."""
    pairs = sorted(
        ((box_iou(t, g), i, j) for i, t in enumerate(truth) for j, g in enumerate(guesses)),
        key=lambda pair: (-pair[0], pair[1], pair[2]),
    )
    result: list[tuple[int | None, float]] = [(None, 0.0)] * len(truth)
    used: set[int] = set()
    for iou, i, j in pairs:
        if iou > 0 and result[i][0] is None and j not in used:
            result[i] = (j, iou)
            used.add(j)
    return result


def is_fully_right(truth: Report, guess: Report | None) -> bool:
    """Every defect named with its type and place, and nothing else."""
    wanted, found = truth["defects"], guess["defects"] if guess else []
    if len(wanted) != len(found):
        return False
    pairs = match_boxes([t["box"] for t in wanted], [g["box"] for g in found])
    return all(
        iou >= HIT_IOU and found[index]["type"] == item["type"]
        for item, (index, iou) in zip(wanted, pairs, strict=True)
    )


def _far_from_middle(box: list[float]) -> bool:
    """More than 10 percent points from the middle, sideways or up and down."""
    return abs((box[0] + box[2]) / 2 - 50) > 10 or abs((box[1] + box[3]) / 2 - 50) > 10


def _f1(hits: np.ndarray, guessed: np.ndarray, actual: np.ndarray) -> np.ndarray:
    total = guessed + actual
    return np.divide(2.0 * hits, total, out=np.zeros(np.shape(total), float), where=total > 0)


def _type_table(reports: list[Report | None]) -> np.ndarray:
    table = np.zeros((len(reports), len(TYPES)), bool)
    for row, report in enumerate(reports):
        for item in report["defects"] if report else []:
            table[row, TYPES.index(item["type"])] = True
    return table


def _macro_interval(
    actual: np.ndarray, guessed: np.ndarray, present: np.ndarray, resamples: int
) -> list[float]:
    """95% interval of macro F1, from drawing the test images again with replacement."""
    rng = np.random.default_rng(0)
    values = []
    for _ in range(resamples):
        rows = rng.integers(0, len(actual), len(actual))
        a, g = actual[rows], guessed[rows]
        values.append(_f1((a & g).sum(0), g.sum(0), a.sum(0))[present].mean())
    return [float(v) for v in np.percentile(values, [2.5, 97.5])]


def _box_habits(truths: list[Report], guesses: list[Report | None]) -> dict[str, Any] | None:
    """Whether the reported boxes follow the photo or pile up in the middle."""
    reported = [item for guess in guesses if guess for item in guess["defects"]]
    if not reported:
        return None
    labelled = [item for truth in truths for item in truth["defects"]]
    box, times = Counter(tuple(item["box"]) for item in reported).most_common(1)[0]
    return {
        "center_share": sum(i["region"] == "center" for i in reported) / len(reported),
        "label_center_share": sum(i["region"] == "center" for i in labelled) / len(labelled),
        "common_box": list(box),
        "common_box_share": times / len(reported),
    }


def score(
    truths: list[Report], guesses: list[Report | None], *, resamples: int = 1000
) -> dict[str, Any]:
    """Compare answers with the labels. `None` means the answer was not a valid report."""
    if len(truths) != len(guesses) or not truths:
        raise ValueError("need one guess per labelled image")
    actual, guessed = _type_table(truths), _type_table(guesses)
    per_type = _f1((actual & guessed).sum(0), guessed.sum(0), actual.sum(0))
    present = actual.any(0)

    ious, off_center, region_hits, correct, reported = [], [], [], 0, 0
    confusion = np.zeros((len(TYPES), len(TYPES) + 1), int)
    for truth, guess in zip(truths, guesses, strict=True):
        true_items = truth["defects"]
        items = guess["defects"] if guess else []
        reported += len(items)
        pairs = match_boxes([t["box"] for t in true_items], [g["box"] for g in items])
        for true_item, (index, iou) in zip(true_items, pairs, strict=True):
            ious.append(iou)
            off_center.append(_far_from_middle(true_item["box"]))
            correct += iou >= HIT_IOU and items[index]["type"] == true_item["type"]
        left = Counter(g["region"] for g in items)
        for true_item in true_items:
            found = left[true_item["region"]] > 0
            left[true_item["region"]] -= found
            region_hits.append(found)
        kinds = {t["type"] for t in true_items}
        if len(kinds) == 1:
            column = TYPES.index(items[0]["type"]) if items else len(TYPES)
            confusion[TYPES.index(kinds.pop()), column] += 1

    ious, away = np.array(ious), np.array(off_center)
    return {
        "images": len(truths),
        "defects": len(ious),
        "valid_json": sum(g is not None for g in guesses) / len(guesses),
        "macro_f1": float(per_type[present].mean()),
        "macro_f1_ci": _macro_interval(actual, guessed, present, resamples),
        "per_type_f1": {t: float(v) for t, v in zip(TYPES, per_type, strict=True)},
        "images_per_type": {t: int(v) for t, v in zip(TYPES, actual.sum(0), strict=True)},
        "location": {
            "mean_iou": float(ious.mean()),
            "hit_rate": float((ious >= HIT_IOU).mean()),
            "hit_rate_50": float((ious >= 0.5).mean()),
            "region_accuracy": float(np.mean(region_hits)),
            "off_center_defects": int(away.sum()),
            "off_center_hit_rate": float((ious[away] >= HIT_IOU).mean()) if away.any() else None,
        },
        "defect_f1": 2 * correct / (len(ious) + reported),
        "fully_right": sum(map(is_fully_right, truths, guesses)) / len(truths),
        "boxes": _box_habits(truths, guesses),
        "confusion": confusion.tolist(),
        "confusion_images": int(confusion.sum()),
    }


def constant_baseline(training_reports: list[Report]) -> Report:
    """Always give the same answer: the most common type, in the most typical place."""
    items = [item for report in training_reports for item in report["defects"]]
    kind = Counter(item["type"] for item in items).most_common(1)[0][0]
    box = [int(v) for v in np.median([item["box"] for item in items], axis=0)]
    return check_report(
        {
            "defects": [
                {
                    "type": kind,
                    "region": region_of(box),
                    "box": box,
                    "description": f"{DEFECT_TYPES[kind].looks_like.capitalize()}.",
                }
            ]
        }
    )
