"""Build the example gallery from real answers of the real model.

    python -m pcbreport.gallery

The photos are not picked by hand. For each defect type it takes the first test photo the
trained model got fully right and the first one it got wrong, so mistakes are always on show.
Because of that the gallery has about as many mistakes as successes: it is not a score.
Both answers are then written again by the model, one photo at a time, to get honest timings.
"""

from __future__ import annotations

import json
import time
from datetime import date
from pathlib import Path
from typing import Any

from pcbreport.metrics import HIT_IOU, TYPES, Report, match_boxes, read_prediction
from pcbreport.model import MODEL_ID, ROOT, Reporter
from pcbreport.predict import read_answers
from pcbreport.rows import load_rows, render


def verdict(truth: Report, guess: Report | None) -> str:
    """Say "right" when the report names the same defects in the same places, else "wrong"."""
    wanted, found = truth["defects"], guess["defects"] if guess else []
    if len(wanted) != len(found):
        return "wrong"
    pairs = match_boxes([t["box"] for t in wanted], [g["box"] for g in found])
    same = all(
        iou >= HIT_IOU and found[index]["type"] == item["type"]
        for item, (index, iou) in zip(wanted, pairs, strict=True)
    )
    return "right" if same else "wrong"


def choose(rows: list[dict], answers: dict[str, str]) -> list[dict]:
    """For each type: the first photo answered fully right, then the first answered wrong."""
    picked: list[dict] = []
    for kind in TYPES:
        for wanted in ("right", "wrong"):
            for row in rows:
                kinds = {item["type"] for item in row["report"]["defects"]}
                guess = read_prediction(answers[row["file_name"]])["report"]
                if kinds == {kind} and row not in picked:
                    if verdict(row["report"], guess) == wanted:
                        picked.append(row)
                        break
    return picked


def ask(reporter: Reporter, image, system: str) -> dict[str, Any]:
    started = time.perf_counter()
    raw = "".join(reporter.stream(image, system))
    seconds = round(time.perf_counter() - started, 2)
    return {"raw": raw, **read_prediction(raw), "seconds": seconds}


def main() -> None:
    summary = json.loads((ROOT / "results" / "summary.json").read_text())
    rows = load_rows("test", ROOT / "data")[: summary["test_images"]]
    answers = read_answers(ROOT / "results" / "predictions" / "test_tuned.jsonl")
    folder = ROOT / "gallery"
    (folder / "images").mkdir(parents=True, exist_ok=True)
    reporter = Reporter.load()
    chosen = choose(rows, answers)
    for system in ("base", "tuned"):  # the first answer also loads the model: do not time it
        ask(reporter, render(chosen[0], ROOT / "data"), system)
    items = []
    for row in chosen:
        image = render(row, ROOT / "data")
        name = Path(row["file_name"]).stem
        image.save(folder / "images" / f"{name}.png", optimize=True)
        items.append(
            {
                "id": name,
                "image": f"images/{name}.png",
                "width": image.width,
                "height": image.height,
                "truth": row["report"],
                "outputs": {s: ask(reporter, image, s) for s in ("base", "tuned")},
            }
        )
        right = verdict(row["report"], items[-1]["outputs"]["tuned"]["report"])
        print(name, right, items[-1]["outputs"]["tuned"]["seconds"], "s", flush=True)
    gallery = {"model": MODEL_ID, "created": date.today().isoformat(), "items": items}
    (folder / "gallery.json").write_text(json.dumps(gallery, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(items)} photos written")


if __name__ == "__main__":
    main()
