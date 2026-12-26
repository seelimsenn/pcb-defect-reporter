"""Build the examples the page shows: python -m pcbreport.gallery

Nothing is picked by hand. The test photos are put in one random order with a fixed seed:

* the first SAMPLES of that order are the examples, right or wrong;
* the opening photo is the first in that order that the new method got fully right and whose
  flaws are all large enough to see at a glance;
* "where it goes wrong" shows the next MISSES photos in the order that it did not get right;
* each of the nine types is shown by the next photo that has exactly one flaw, of that type,
  large enough to see (its frame is the dataset's label, not an answer).
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

from PIL import Image, ImageFilter

from pcbreport.detector import ROOT, TYPES, WEIGHTS, Finder, keep, report_from
from pcbreport.detector_eval import SHARES, ask_types, with_types
from pcbreport.metrics import is_fully_right, read_prediction
from pcbreport.predict import read_answers
from pcbreport.rows import load_rows, render

SEED = 2026
SAMPLES = 12
MISSES = 4
SHOWN_LARGER = 4  # the 158 pixel view is saved this many times larger
CANDIDATES = 40
CANDIDATE_FLOOR = 0.04
EASY_TO_SEE = 12  # longest side of a type example's box, percent of the view


def enlarge(view: Image.Image, times: int) -> Image.Image:
    """A plain resampling with a light sharpening: nothing is invented, edges stay readable."""
    larger = view.resize((view.width * times, view.height * times), Image.Resampling.LANCZOS)
    return larger.filter(ImageFilter.UnsharpMask(radius=times / 2.5, percent=60, threshold=2))


def shares_of(box: list[float], width: int, height: int) -> list[float]:
    x1, y1, x2, y2 = box
    return [
        round(v, 1)
        for v in (x1 / width * 100, y1 / height * 100, x2 / width * 100, y2 / height * 100)
    ]


def short(report: dict | None) -> list[dict]:
    """The part of a report the page draws."""
    return [{"type": d["type"], "box": d["box"]} for d in report["defects"]] if report else []


def random_order(rows: list[dict], seed: int = SEED) -> list[dict]:
    order = sorted(rows, key=lambda row: row["file_name"])
    random.Random(seed).shuffle(order)
    return order


def easy_to_see(row: dict) -> bool:
    boxes = [item["box"] for item in row["report"]["defects"]]
    return all(max(x2 - x1, y2 - y1) >= EASY_TO_SEE for x1, y1, x2, y2 in boxes)


def plan(order: list[dict], right: dict[str, bool]) -> dict[str, list[dict]]:
    """Which photo goes where. `right` says, by file name, whether the new method got it."""
    hero = next((r for r in order if right[r["file_name"]] and easy_to_see(r)), order[0])
    samples = order[:SAMPLES]
    rest = order[SAMPLES:]
    misses = [row for row in rest if not right[row["file_name"]]][:MISSES]
    taken = {row["file_name"] for row in [hero, *samples, *misses]}
    types = []
    for kind in TYPES:
        for row in rest:
            items = row["report"]["defects"]
            if (
                row["file_name"] not in taken
                and len(items) == 1
                and items[0]["type"] == kind
                and easy_to_see(row)
            ):
                types.append(row)
                taken.add(row["file_name"])
                break
    # The opening photo leads the examples, so that its thumbnail is on the first screen.
    samples = [hero, *(row for row in samples if row is not hero)]
    return {"sample": samples, "miss": misses, "type": types, "hero": [hero]}


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--weights", type=Path, default=WEIGHTS)
    args = parser.parse_args(argv)
    data, folder = args.root / "data", args.root / "examples"
    settings = json.loads((args.root / "results" / "detector_settings.json").read_text())
    threshold, method = settings["threshold"], settings["method"]
    rows = load_rows("test", data)
    old = read_answers(args.root / "results" / "predictions" / "test_tuned.jsonl")
    finder = Finder.load(args.weights)

    order = random_order(rows)
    found: dict[str, list[dict]] = {}

    def candidates(row: dict) -> list[dict]:
        if row["file_name"] not in found:
            found[row["file_name"]] = finder.find([render(row, data)])[0]
        return found[row["file_name"]]

    def answer(row: dict) -> dict | None:
        items = [candidates(row)]
        if method in SHARES:
            types = ask_types(
                items, [row], threshold, data, SHARES[method], args.root / "runs" / "gallery.jsonl"
            )
            kept = with_types(items, threshold, types)[0]
        else:
            kept = keep(items[0], threshold)
        side = row["window"][2] - row["window"][0]
        return report_from(kept, side, side)

    right: dict[str, bool] = {}
    misses, opening = 0, False
    for index, row in enumerate(order):  # only as far down the order as the plan needs
        right[row["file_name"]] = is_fully_right(row["report"], answer(row))
        misses += index >= SAMPLES and not right[row["file_name"]]
        opening = opening or (right[row["file_name"]] and easy_to_see(row))
        if misses >= MISSES and opening:
            break
    for row in order:
        right.setdefault(row["file_name"], True)
    chosen = plan(order, right)

    images = folder / "images"
    images.mkdir(parents=True, exist_ok=True)
    for stale in images.iterdir():
        stale.unlink()

    def save(row: dict, name: str, times: int) -> str:
        enlarge(render(row, data), times).save(images / name, quality=90, method=6)
        return f"images/{name}"

    hero = chosen["hero"][0]
    items = []
    for section in ("sample", "miss"):
        for row in chosen[section]:
            name = Path(row["file_name"]).stem
            report = read_prediction(old[row["file_name"]])["report"]
            item = {
                "id": name,
                "section": section,
                "image": save(row, f"{name}.webp", SHOWN_LARGER),
                "truth": short(row["report"]),
                "old": short(report),
                "new": short(answer(row)),
            }
            if row is hero:
                side = row["window"][2] - row["window"][0]
                render(row, data).save(images / f"{name}_pixels.png", optimize=True)
                item["pixels"] = f"images/{name}_pixels.png"
                item["proposed"] = len(candidates(row))
                item["scores"] = [round(c["score"], 2) for c in keep(candidates(row), threshold)]
                item["candidates"] = [
                    {"box": shares_of(c["box"], side, side), "score": round(c["score"], 3)}
                    for c in candidates(row)
                    if c["score"] >= CANDIDATE_FLOOR
                ][:CANDIDATES]
            items.append(item)
    types = [
        {
            "type": row["report"]["defects"][0]["type"],
            "image": save(row, f"type_{row['report']['defects'][0]['type']}.webp", 2),
            "box": row["report"]["defects"][0]["box"],
        }
        for row in chosen["type"]
    ]
    gallery = {
        "seed": SEED,
        "hero": Path(hero["file_name"]).stem,
        "items": items,
        "types": types,
    }
    (folder / "examples.json").write_text(json.dumps(gallery, indent=1) + "\n")
    print(f"{len(items)} examples and {len(types)} type pictures written")


if __name__ == "__main__":
    main()
