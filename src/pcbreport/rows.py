"""Read prepared rows and turn them into model inputs.

A row describes one photo: its labels in original pixels, one fixed window and the report
for that window. Training draws a fresh window and flip/rotation each time instead.
"""

from __future__ import annotations

import json
import random
from pathlib import Path

from PIL import Image

from pcbreport.targets import build_report
from pcbreport.views import choose_window, visible_labels


def load_rows(split: str, data_dir: Path = Path("data")) -> list[dict]:
    path = Path(data_dir) / "processed" / f"{split}.jsonl"
    with open(path, encoding="utf-8") as lines:
        return [json.loads(line) for line in lines]


def _crop(row: dict, window: list[int], data_dir: Path) -> Image.Image:
    with Image.open(Path(data_dir) / row["image"]) as image:
        return image.convert("RGB").crop(tuple(window))


def render(row: dict, data_dir: Path = Path("data")) -> Image.Image:
    return _crop(row, row["window"], data_dir)


def transform_image(image: Image.Image, k: int) -> Image.Image:
    """One of the 8 flips/rotations: mirror if k >= 4, then k % 4 quarter turns."""
    if k >= 4:
        image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    for _ in range(k % 4):
        image = image.transpose(Image.Transpose.ROTATE_90)
    return image


def transform_box(box: list[float], k: int, width: float, height: float) -> list[float]:
    """Where a box lands when its picture goes through transform_image."""
    x1, y1, x2, y2 = box
    if k >= 4:
        x1, x2 = width - x2, width - x1
    for _ in range(k % 4):  # one quarter turn counterclockwise
        x1, y1, x2, y2 = y1, width - x2, y2, width - x1
        width, height = height, width
    return [x1, y1, x2, y2]


def training_example(
    row: dict, rng: random.Random, data_dir: Path = Path("data")
) -> tuple[Image.Image, dict]:
    window = choose_window(row["labels"], row["width"], row["height"], rng) or row["window"]
    k = rng.randrange(8)
    wx1, wy1, wx2, wy2 = window
    width, height = wx2 - wx1, wy2 - wy1
    labels = []
    for label in visible_labels(row["labels"], window):
        x1, y1, x2, y2 = label["box"]
        box = transform_box([x1 - wx1, y1 - wy1, x2 - wx1, y2 - wy1], k, width, height)
        labels.append({"type": label["type"], "box": box})
    if k % 2:
        width, height = height, width
    report = build_report(labels, [0, 0, width, height])
    return transform_image(_crop(row, window, data_dir), k), report
