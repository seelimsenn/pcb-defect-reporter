"""Training photos for the object finder, cut and turned differently every time they are used.

The inspection machine cuts its photos around the defect, so a finder that only ever saw whole
photos would learn "look in the middle". Every training photo is therefore shifted, zoomed,
flipped and turned first, so that a defect can be anywhere.
"""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path

import torch
from PIL import Image, ImageEnhance, ImageStat
from torch.utils.data import Dataset, Sampler

from pcbreport.detector import SIZE, TYPES, to_tensor
from pcbreport.prepare import load_annotations
from pcbreport.rows import transform_box, transform_image

SIDE_RANGE = (0.5, 1.2)  # side of the cut, as a share of the photo
SPILL = 0.2  # how far the cut may reach past the photo's edge
VISIBLE = 0.4  # a box stays a label when this much of its area is still in the cut


def split_records(split: str, data_dir: Path = Path("data")) -> list[dict]:
    """Every photo of one split with its full labels, including photos with many defects."""
    records = load_annotations(data_dir)
    with open(Path(__file__).resolve().parents[2] / "splits" / "split.csv", newline="") as lines:
        names = [row["file_name"] for row in csv.DictReader(lines) if row["split"] == split]
    return [{"file_name": name, **records[name]} for name in sorted(names)]


def augment(image: Image.Image, labels: list[dict], rng: random.Random, size: int = SIZE):
    width, height = image.size
    side = rng.uniform(*SIDE_RANGE) * width
    x0 = rng.uniform(min(0, width - side) - SPILL * width, max(0, width - side) + SPILL * width)
    y0 = rng.uniform(min(0, height - side) - SPILL * height, max(0, height - side) + SPILL * height)
    colour = tuple(int(v) for v in ImageStat.Stat(image).mean)
    canvas = image.transform(
        (size, size),
        Image.Transform.AFFINE,
        (side / size, 0, x0, 0, side / size, y0),
        resample=Image.Resampling.BILINEAR,
        fillcolor=colour,
    )
    boxes, kinds = [], []
    scale = size / side
    k = rng.randrange(8)
    for label in labels:
        x1, y1, x2, y2 = label["box"]
        moved = [(x1 - x0) * scale, (y1 - y0) * scale, (x2 - x0) * scale, (y2 - y0) * scale]
        clipped = [min(size, max(0.0, v)) for v in moved]
        w, h = clipped[2] - clipped[0], clipped[3] - clipped[1]
        area = (moved[2] - moved[0]) * (moved[3] - moved[1])
        if w < 2 or h < 2 or w * h < VISIBLE * area:
            continue
        boxes.append(transform_box(clipped, k, size, size))
        kinds.append(TYPES.index(label["type"]))
    canvas = transform_image(canvas, k)
    for enhance in (ImageEnhance.Brightness, ImageEnhance.Contrast, ImageEnhance.Color):
        canvas = enhance(canvas).enhance(rng.uniform(0.75, 1.25))
    target = {
        "boxes": torch.tensor(boxes, dtype=torch.float32).reshape(-1, 4),
        "labels": torch.tensor(kinds, dtype=torch.int64),
    }
    return canvas, target


class TrainingPhotos(Dataset):
    """Item (index, number) is photo `index` cut the way draw `number` says, so a resumed
    run sees exactly the photos it would have seen without the stop."""

    def __init__(self, records: list[dict], data_dir: Path, seed: int) -> None:
        self.records, self.data_dir, self.seed = records, Path(data_dir), seed

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, key: tuple[int, int]):
        index, number = key
        record = self.records[index]
        with Image.open(self.data_dir / record["image"]) as image:
            canvas, target = augment(
                image.convert("RGB"), record["labels"], random.Random(f"{self.seed}:{number}")
            )
        return to_tensor(canvas), target


class Batches(Sampler):
    """Batches from step `start` to `stop`; each pass over the photos is shuffled anew."""

    def __init__(self, photos: int, batch: int, start: int, stop: int, seed: int) -> None:
        self.photos, self.batch, self.start, self.stop, self.seed = photos, batch, start, stop, seed

    def __len__(self) -> int:
        return self.stop - self.start

    def __iter__(self):
        per_epoch = self.photos // self.batch
        order, loaded = [], -1
        for step in range(self.start, self.stop):
            epoch, at = divmod(step, per_epoch)
            if epoch != loaded:
                order, loaded = list(range(self.photos)), epoch
                random.Random(f"{self.seed}:epoch:{epoch}").shuffle(order)
            yield [(order[at * self.batch + i], step * self.batch + i) for i in range(self.batch)]


def together(items):
    return [image for image, _ in items], [target for _, target in items]


def read_jsonl(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as lines:
        return [json.loads(line) for line in lines]
