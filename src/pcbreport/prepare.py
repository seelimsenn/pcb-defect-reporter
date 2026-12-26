"""Build data/processed/*.jsonl from the frozen split: python -m pcbreport.prepare"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
from collections import Counter
from pathlib import Path

from pcbreport.schema import DEFECT_TYPES
from pcbreport.targets import build_report, percent_box
from pcbreport.views import choose_window, visible_labels

SEED = 2026
SPLITS = ("train", "val", "test")
COCO = "dspcbsd/Data_COCO"
CENTRE_TOLERANCE = 0.10  # box centre this close to the image centre, as a share of its size


def load_annotations(data_dir: Path) -> dict[str, dict]:
    """file name -> {image (relative to data_dir), width, height, labels in original pixels}."""
    type_of = {kind.code: name for name, kind in DEFECT_TYPES.items()}
    images: dict[str, dict] = {}
    for folder in ("train2017", "val2017"):
        path = Path(data_dir) / COCO / "annotations" / f"instances_{folder}.json"
        coco = json.loads(path.read_text(encoding="utf-8"))
        category = {c["id"]: type_of[c["name"]] for c in coco["categories"]}
        by_id = {}
        for image in coco["images"]:
            name = image["file_name"]
            if name in images:
                raise ValueError(f"{name} appears twice in the annotations")
            images[name] = by_id[image["id"]] = {
                "image": f"{COCO}/{folder}/{name}",
                "width": image["width"],
                "height": image["height"],
                "labels": [],
            }
        for annotation in coco["annotations"]:
            x, y, w, h = annotation["bbox"]
            record = by_id[annotation["image_id"]]
            box = [
                max(0.0, x),
                max(0.0, y),
                min(float(record["width"]), x + w),
                min(float(record["height"]), y + h),
            ]
            record["labels"].append(
                {"type": category[annotation["category_id"]], "box": [round(v, 4) for v in box]}
            )
    return images


def _stable_hash(text: str) -> int:
    return int.from_bytes(hashlib.sha256(text.encode()).digest()[:8], "big")


def read_split(path: Path) -> dict[str, str]:
    lines = Path(path).read_text(encoding="utf-8").splitlines()[1:]
    return dict(line.split(",")[:2] for line in lines if line)


def make_row(name: str, split: str, record: dict) -> dict | None:
    """The fixed view of one image, seeded by its own name only."""
    rng = random.Random(_stable_hash(f"{SEED}:{name}"))
    window = choose_window(record["labels"], record["width"], record["height"], rng)
    if window is None:
        return None
    return {
        "file_name": name,
        "split": split,
        "image": record["image"],
        "width": record["width"],
        "height": record["height"],
        "labels": record["labels"],
        "window": window,
        "report": build_report(record["labels"], window),
    }


def _centred(box: list[float], frame: list[int]) -> bool:
    fx1, fy1, fx2, fy2 = frame
    dx = (box[0] + box[2]) / 2 - (fx1 + fx2) / 2
    dy = (box[1] + box[3]) / 2 - (fy1 + fy2) / 2
    return abs(dx) <= CENTRE_TOLERANCE * (fx2 - fx1) and abs(dy) <= CENTRE_TOLERANCE * (fy2 - fy1)


def _iou(a: list[float], b: list[float]) -> float:
    width = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    height = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    both = width * height
    return both / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - both)


def statistics(rows_by_split: dict[str, list[dict]], skipped: list[dict]) -> dict:
    defects = {s: dict.fromkeys(DEFECT_TYPES, 0) for s in SPLITS}
    with_type = {s: dict.fromkeys(DEFECT_TYPES, 0) for s in SPLITS}
    full_with_type: Counter = Counter()
    before, after, image_before, image_after, ious = [], [], [], [], []
    for split, rows in rows_by_split.items():
        for row in rows:
            frame = [0, 0, row["width"], row["height"]]
            types = [d["type"] for d in row["report"]["defects"]]
            for kind in types:
                defects[split][kind] += 1
            for kind in set(types):
                with_type[split][kind] += 1
                full_with_type[kind] += row["window"] == frame
            originals = [_centred(label["box"], frame) for label in row["labels"]]
            seen = visible_labels(row["labels"], row["window"])
            cropped = [_centred(label["box"], row["window"]) for label in seen]
            before += originals
            after += cropped
            image_before.append(any(originals))
            image_after.append(any(cropped))
            wx1, wy1, wx2, wy2 = row["window"]
            sx, sy = (wx2 - wx1) / 100, (wy2 - wy1) / 100
            for label in seen:
                x1, y1, x2, y2 = percent_box(label["box"], row["window"])
                rounded = [wx1 + x1 * sx, wy1 + y1 * sy, wx1 + x2 * sx, wy1 + y2 * sy]
                ious.append(_iou(rounded, label["box"]))

    def share(values: list) -> float:
        return round(sum(values) / len(values), 4) if values else 0.0

    every_row = [row for rows in rows_by_split.values() for row in rows]
    full = [row["window"] == [0, 0, row["width"], row["height"]] for row in every_row]
    images_with = {k: sum(with_type[s][k] for s in SPLITS) for k in DEFECT_TYPES}
    return {
        "seed": SEED,
        "images": {s: len(rows_by_split[s]) for s in SPLITS},
        "defects": defects,
        "images_with_type": with_type,
        "skipped": skipped,
        "centred_share": {
            "tolerance": CENTRE_TOLERANCE,
            "defects_before": share(before),
            "defects_after": share(after),
            "images_before": share(image_before),
            "images_after": share(image_after),
        },
        "full_view_share": {
            "all": share(full),
            "by_type": {
                k: round(full_with_type[k] / n, 4) if (n := images_with[k]) else 0.0
                for k in DEFECT_TYPES
            },
        },
        "mean_rounding_iou": round(sum(ious) / len(ious), 4) if ious else 0.0,
    }


def _write(path: Path, lines: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(f"{line}\n" for line in lines), encoding="utf-8", newline="\n")


def prepare(data_dir: Path = Path("data"), splits_dir: Path = Path("splits")) -> dict:
    data_dir, splits_dir = Path(data_dir), Path(splits_dir)
    annotations = load_annotations(data_dir)
    split_of = read_split(splits_dir / "split.csv")
    if set(split_of) != set(annotations):
        raise ValueError("split.csv and the annotations do not list the same images")
    rows_by_split: dict[str, list[dict]] = {s: [] for s in SPLITS}
    skipped = []
    for name in sorted(split_of):
        split = split_of[name]
        if split == "dropped":
            continue
        row = make_row(name, split, annotations[name])
        if row is None:
            skipped.append(
                {"file_name": name, "split": split, "boxes": len(annotations[name]["labels"])}
            )
        else:
            rows_by_split[split].append(row)
    for split, rows in rows_by_split.items():
        # A fixed shuffle, so that the first N rows of a file are an unbiased sample.
        rows.sort(key=lambda row: _stable_hash(f"order:{SEED}:{row['file_name']}"))
        _write(
            data_dir / "processed" / f"{split}.jsonl",
            [json.dumps(row, ensure_ascii=False) for row in rows],
        )
    views = [
        ",".join([row["file_name"], split, *map(str, row["window"])])
        for split in ("val", "test")
        for row in sorted(rows_by_split[split], key=lambda row: row["file_name"])
    ]
    _write(splits_dir / "eval_views.csv", ["file_name,split,x1,y1,x2,y2", *views])
    stats = statistics(rows_by_split, skipped)
    _write(splits_dir / "stats.json", [json.dumps(stats, indent=2)])
    return stats


def table(stats: dict) -> str:
    lines = [f"{'':30}" + "".join(f"{s:>8}" for s in SPLITS)]
    lines.append(f"{'images':30}" + "".join(f"{stats['images'][s]:>8}" for s in SPLITS))
    for kind in DEFECT_TYPES:
        lines.append(f"{kind:30}" + "".join(f"{stats['defects'][s][kind]:>8}" for s in SPLITS))
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--splits", type=Path, default=Path("splits"))
    args = parser.parse_args()
    stats = prepare(args.data, args.splits)
    print(table(stats))
    print(f"skipped images: {len(stats['skipped'])}")


if __name__ == "__main__":
    main()
