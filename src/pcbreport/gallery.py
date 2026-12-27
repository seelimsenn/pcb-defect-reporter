"""Build what the page shows: python -m pcbreport.gallery

Nothing is picked by hand. The test photos are put in one random order with a fixed seed:

* the first PHOTOS of that order are the ones the two inspection screens go through, right or wrong;
* each of the nine types is shown by the next photo that has exactly one flaw, of that type,
  large enough to see (its frame is the dataset's label, not an answer).

The command also measures, on the validation photos, how often the finder is right at each level
of its score (results/confidence.json), and how long one photo takes (results/speed.json).
"""

from __future__ import annotations

import argparse
import json
import platform
import random
import shutil
import statistics
import subprocess
import time
from pathlib import Path

import torch
from PIL import Image

from pcbreport.detector import ROOT, TYPES, WEIGHTS, Finder, keep
from pcbreport.metrics import HIT_IOU, match_boxes
from pcbreport.rows import load_rows, render

SEED = 27
PHOTOS = 120
LARGE = 474  # the 158 pixel view is saved three times larger
CANDIDATES = 40
EASY_TO_SEE = 12  # longest side of a type example's box, percent of the view
SURER = (0.55, 0.65)  # where the second and third level of the score start
BATCH = 8
THREADS = 4  # of the processor, the same as the page's server
TIMED = 40  # photos the time per photo is measured on


def random_order(rows: list[dict], seed: int = SEED) -> list[dict]:
    order = sorted(rows, key=lambda row: row["file_name"])
    random.Random(seed).shuffle(order)
    return order


def easy_to_see(row: dict) -> bool:
    boxes = [item["box"] for item in row["report"]["defects"]]
    return all(max(x2 - x1, y2 - y1) >= EASY_TO_SEE for x1, y1, x2, y2 in boxes)


def type_rows(rows: list[dict]) -> list[dict]:
    """For each of the nine types, the first row with one flaw of it that can be seen."""

    def first(kind: str) -> dict:
        return next(
            row
            for row in rows
            if len(row["report"]["defects"]) == 1
            and row["report"]["defects"][0]["type"] == kind
            and easy_to_see(row)
        )

    return [first(kind) for kind in TYPES]


def judged(truth: list[dict], found: list[dict]) -> list[str]:
    """For each found box: "right", "type" (right place, wrong name) or "extra" (nothing there)."""
    result = ["extra"] * len(found)
    pairs = match_boxes([t["box"] for t in truth], [f["box"] for f in found])
    for label, (index, overlap) in zip(truth, pairs, strict=True):
        if index is not None and overlap >= HIT_IOU:
            result[index] = "right" if found[index]["type"] == label["type"] else "type"
    return result


def counts(photos: list[dict]) -> dict[str, int]:
    outcomes = [o for photo in photos for o in judged(photo["truth"], photo["new"])]
    labelled = sum(len(photo["truth"]) for photo in photos)
    right, wrong_type = outcomes.count("right"), outcomes.count("type")
    return {
        "photos": len(photos),
        "found": len(outcomes),
        "labelled": labelled,
        "right": right,
        "wrong_type": wrong_type,
        "missed": labelled - right - wrong_type,
        "extra": outcomes.count("extra"),
        "empty": sum(not photo["new"] for photo in photos),
    }


def band_table(scored: list[tuple[float, bool]], starts: tuple[float, ...]) -> list[dict]:
    """How many boxes fall in each level of the score, and how many of those were right."""
    bands = [{"from": start, "right": 0, "of": 0} for start in starts]
    for score, right in scored:
        band = [b for b in bands if score >= b["from"]][-1]
        band["of"] += 1
        band["right"] += right
    return bands


def enlarge(view: Image.Image) -> Image.Image:
    """A plain resampling: nothing is invented."""
    return view.resize((LARGE, LARGE), Image.Resampling.LANCZOS)


def percent(box: list[float], side: int) -> list[float]:
    return [round(min(100.0, max(0.0, 100 * v / side)), 1) for v in box]


def find_all(finder: Finder, rows: list[dict], data: Path) -> list[list[dict]]:
    found: list[list[dict]] = []
    for start in range(0, len(rows), BATCH):
        found += finder.find([render(row, data) for row in rows[start : start + BATCH]])
    return found


def confidence(finder: Finder, data: Path, threshold: float) -> dict:
    rows = load_rows("val", data)
    scored = []
    for row, candidates in zip(rows, find_all(finder, rows, data), strict=True):
        side = row["window"][2] - row["window"][0]
        kept = keep(candidates, threshold)
        found = [{"type": c["type"], "box": percent(c["box"], side)} for c in kept]
        outcomes = judged(row["report"]["defects"], found)
        scored += [(c["score"], o == "right") for c, o in zip(kept, outcomes, strict=True)]
    return {
        "split": "val",
        "photos": len(rows),
        "threshold": threshold,
        "place_overlap": HIT_IOU,
        "bands": band_table(scored, (threshold, *SURER)),
    }


def machine() -> str:
    if platform.system() == "Darwin":
        command = ["sysctl", "-n", "machdep.cpu.brand_string"]
        return subprocess.run(command, capture_output=True, text=True, check=True).stdout.strip()
    return platform.processor() or platform.machine()


def speed(finder: Finder, images: list[Image.Image], threshold: float) -> dict:
    """One photo at a time, the way an upload arrives, after one run to warm up."""
    keep(finder.find(images[:1])[0], threshold)
    seconds = []
    for image in images:
        started = time.perf_counter()
        keep(finder.find([image])[0], threshold)
        seconds.append(time.perf_counter() - started)
    return {
        "median_seconds": round(statistics.median(seconds), 2),
        "slowest_seconds": round(max(seconds), 2),
        "photos": len(images),
        "device": finder.where,
        "threads": torch.get_num_threads(),
        "machine": machine(),
    }


def save_json(path: Path, value: dict, indent: int | None = 1) -> None:
    text = json.dumps(value, indent=indent, separators=None if indent else (",", ":"))
    path.write_text(text + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--weights", type=Path, default=WEIGHTS)
    parser.add_argument("--device", default="cpu")
    args = parser.parse_args(argv)
    data, folder, results = args.root / "data", args.root / "examples", args.root / "results"
    settings = json.loads((results / "detector_settings.json").read_text(encoding="utf-8"))
    threshold = settings["threshold"]
    if settings["method"] != "finder":
        parser.error("the page shows the finder alone; results/detector_settings.json says else")
    if args.device == "cpu":
        torch.set_num_threads(THREADS)
    finder = Finder.load(args.weights, where=args.device)

    order = random_order(load_rows("test", data))
    chosen = order[:PHOTOS]
    answers = find_all(finder, chosen, data)

    images = folder / "images"
    if images.exists():
        shutil.rmtree(images)
    images.mkdir(parents=True)

    photos = []
    for row, candidates in zip(chosen, answers, strict=True):
        name = Path(row["file_name"]).stem
        view = render(row, data)
        enlarge(view).save(images / f"{name}.webp", quality=82)
        view.save(images / f"{name}_small.webp", quality=90)
        side = view.width
        photos.append(
            {
                "id": name,
                "image": f"images/{name}.webp",
                "small": f"images/{name}_small.webp",
                "new": [
                    {
                        "type": c["type"],
                        "score": round(c["score"], 3),
                        "box": percent(c["box"], side),
                    }
                    for c in keep(candidates, threshold)
                ],
                "truth": [{"type": d["type"], "box": d["box"]} for d in row["report"]["defects"]],
                "proposed": len(candidates),
                "candidates": [percent(c["box"], side) for c in candidates[:CANDIDATES]],
            }
        )

    types = []
    for row in type_rows(order[PHOTOS:]):
        defect = row["report"]["defects"][0]
        enlarge(render(row, data)).save(images / f"type_{defect['type']}.webp", quality=82)
        types.append(
            {
                "type": defect["type"],
                "image": f"images/type_{defect['type']}.webp",
                "box": defect["box"],
            }
        )

    total = counts(photos)
    gallery = {"seed": SEED, "counts": total, "photos": photos, "types": types}
    save_json(folder / "examples.json", gallery, indent=None)

    sure = confidence(finder, data, threshold)
    save_json(results / "confidence.json", sure)
    timed = [render(row, data) for row in chosen[:TIMED]]
    timing = speed(finder, timed, threshold)
    save_json(results / "speed.json", timing)

    print(", ".join(f"{key} {value}" for key, value in total.items()))
    print("confidence:", ", ".join(f"{b['from']}: {b['right']}/{b['of']}" for b in sure["bands"]))
    print(f"seconds per photo: {timing['median_seconds']} (slowest {timing['slowest_seconds']})")


if __name__ == "__main__":
    main()
