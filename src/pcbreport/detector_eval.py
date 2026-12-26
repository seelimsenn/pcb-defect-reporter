"""Measure the object finder.

Two measurements, kept apart:

* mAP50 per type on whole photos, the usual object detection score;
* the report score of the first version of this project (`metrics.score`), on the same fixed
  off-centre views the language model was scored on, so before and after can be compared.

Run on validation first (it chooses the threshold and the method), then once on test:

    python -m pcbreport.detector_eval val
    python -m pcbreport.detector_eval test

`val` also needs the first method's answers on the validation photos:
`python -m pcbreport.predict --split val --system tuned`.
"""

from __future__ import annotations

import argparse
import contextlib
import functools
import hashlib
import io
import json
from pathlib import Path

from PIL import Image, ImageStat
from pycocotools.coco import COCO
from pycocotools.cocoeval import COCOeval

from pcbreport.detector import ROOT, SETTINGS, TYPES, WEIGHTS, Finder, keep, report_from
from pcbreport.detector_data import split_records
from pcbreport.metrics import constant_baseline, read_prediction, score
from pcbreport.rows import load_rows, render

BATCH = 16


def find_all(finder: Finder, images, batch: int = BATCH) -> list[list[dict]]:
    """Candidates for every photo; `images` is an iterable of pictures."""
    found, waiting = [], []
    for image in images:
        waiting.append(image)
        if len(waiting) == batch:
            found += finder.find(waiting)
            waiting = []
    return found + (finder.find(waiting) if waiting else [])


def _photos(records: list[dict], data_dir: Path):
    for record in records:
        with Image.open(Path(data_dir) / record["image"]) as image:
            yield image.convert("RGB")


def average_precision(found: list[list[dict]], records: list[dict]) -> dict:
    """AP at 50% overlap for each type, and their mean, computed by pycocotools."""
    truth = {
        "images": [{"id": i} for i in range(len(records))],
        "categories": [{"id": c + 1, "name": name} for c, name in enumerate(TYPES)],
        "annotations": [],
    }
    for i, record in enumerate(records):
        for label in record["labels"]:
            x1, y1, x2, y2 = label["box"]
            truth["annotations"].append(
                {
                    "id": len(truth["annotations"]) + 1,
                    "image_id": i,
                    "category_id": TYPES.index(label["type"]) + 1,
                    "bbox": [x1, y1, x2 - x1, y2 - y1],
                    "area": (x2 - x1) * (y2 - y1),
                    "iscrowd": 0,
                }
            )
    guesses = [
        {
            "image_id": i,
            "category_id": TYPES.index(item["type"]) + 1,
            "bbox": [b[0], b[1], b[2] - b[0], b[3] - b[1]],
            "score": item["score"],
        }
        for i, items in enumerate(found)
        for item in items
        for b in [item["box"]]
    ]
    with contextlib.redirect_stdout(io.StringIO()):
        labelled = COCO()
        labelled.dataset = truth
        labelled.createIndex()
        if not guesses:
            return {"map50": 0.0, "per_type": dict.fromkeys(TYPES, 0.0)}
        run = COCOeval(labelled, labelled.loadRes(guesses), "bbox")
        run.params.iouThrs = run.params.iouThrs[:1]  # 0.50 only
        run.evaluate()
        run.accumulate()
    # precision is indexed [overlap, recall step, type, box size, detections per photo]
    table = run.eval["precision"][0, :, :, 0, -1]
    per_type = {name: float(table[:, c].mean()) for c, name in enumerate(TYPES)}
    return {"map50": sum(per_type.values()) / len(per_type), "per_type": per_type}


def measure_map(finder: Finder, records: list[dict], data_dir: Path) -> dict:
    return average_precision(find_all(finder, _photos(records, data_dir)), records)


def find_in_views(finder: Finder, rows: list[dict], data_dir: Path) -> list[list[dict]]:
    return find_all(finder, (render(row, data_dir) for row in rows))


def reports_from_views(found: list[list[dict]], rows: list[dict], threshold: float) -> list:
    reports = []
    for items, row in zip(found, rows, strict=True):
        x1, y1, x2, y2 = row["window"]
        reports.append(report_from(keep(items, threshold), x2 - x1, y2 - y1))
    return reports


def choose_threshold(found, rows, steps=tuple(i / 100 for i in range(10, 71, 2))) -> dict:
    """The score a box needs to be reported: the one with the best type-and-place F1."""
    truths = [row["report"] for row in rows]
    tried = {}
    for threshold in steps:
        result = score(truths, reports_from_views(found, rows, threshold), resamples=1)
        tried[threshold] = result["defect_f1"]
    best = max(tried, key=tried.get)
    return {"threshold": best, "tried": tried}


# --- the finder's place, the language model's type ------------------------------------------


def crop_around(view: Image.Image, box: list[float], share: float) -> Image.Image:
    """A square cut with `box` in its middle, `share` of the view wide. What would fall outside
    the view is filled with the view's mean colour, so the defect stays in the middle."""
    side = round(share * view.width)
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    colour = tuple(int(v) for v in ImageStat.Stat(view).mean)
    canvas = Image.new("RGB", (side, side), colour)
    canvas.paste(view, (round(side / 2 - cx), round(side / 2 - cy)))
    return canvas


def type_in_middle(raw: str) -> str | None:
    """The type the language model gives to whatever is nearest the middle of its cut."""
    report = read_prediction(raw)["report"]
    if report is None:
        return None
    nearest = min(
        report["defects"],
        key=lambda d: (
            (d["box"][0] + d["box"][2] - 100) ** 2 + (d["box"][1] + d["box"][3] - 100) ** 2
        ),
    )
    return nearest["type"]


def cache_key(file_name: str, box: list[float], share: float, adapter: str) -> str:
    """Names one question exactly, so a saved answer is never reused for another cut."""
    place = ",".join(str(round(v)) for v in box)
    return f"{file_name}@{place}@{share}@{adapter}"


@functools.cache
def _adapter_tag() -> str:
    from pcbreport.model import ADAPTER_DIR

    weights = b"".join(p.read_bytes() for p in sorted(ADAPTER_DIR.glob("*.safetensors")))
    return hashlib.sha256(weights).hexdigest()[:12]


@functools.cache
def _reporter():
    from pcbreport.model import Reporter

    return Reporter.load()


def ask_types(found, rows, threshold, data_dir: Path, share: float, out: Path) -> list:
    """For every reported box, what the trained language model calls it. Answers are kept in
    `out`, so an interrupted run continues."""
    from pcbreport.predict import read_answers

    wanted = []
    for items, row in zip(found, rows, strict=True):
        view = None
        for item in keep(items, threshold):
            key = cache_key(row["file_name"], item["box"], share, _adapter_tag())
            view = view or render(row, data_dir)
            wanted.append((key, view, item["box"]))
    known = read_answers(out)
    todo = [w for w in wanted if w[0] not in known]
    if todo:
        out.parent.mkdir(parents=True, exist_ok=True)
        reporter = _reporter()
        with open(out, "a", encoding="utf-8") as lines:
            for i in range(0, len(todo), 8):
                part = todo[i : i + 8]
                answers = reporter.answer_all(
                    [crop_around(view, box, share) for _, view, box in part], "tuned"
                )
                for (key, _, _), raw in zip(part, answers, strict=True):
                    lines.write(json.dumps({"file_name": key, "raw": raw}) + "\n")
                lines.flush()
                print(f"{i + len(part)}/{len(todo)}", flush=True)
        known = read_answers(out)
    return [type_in_middle(known[key]) for key, _, _ in wanted]


def with_types(found, threshold: float, types: list) -> list[list[dict]]:
    """The reported boxes with the language model's types; its silence keeps the finder's."""
    answers = iter(types)
    result = []
    for items in found:
        kept = []
        for item in keep(items, threshold):
            named = next(answers)
            kept.append({**item, "type": named or item["type"]})
        result.append(kept)
    return result


# --- the two runs ---------------------------------------------------------------------------


SHARES = {"with_model_70": 0.7, "with_model_100": 1.0}


def _old_reports(rows: list[dict], path: Path) -> list:
    from pcbreport.predict import read_answers

    answers = read_answers(path)
    missing = sum(row["file_name"] not in answers for row in rows)
    if missing:
        raise SystemExit(f"{path} lacks {missing} answers; run pcbreport.predict first")
    return [read_prediction(answers[row["file_name"]])["report"] for row in rows]


def _measure(rows, reports) -> dict:
    result = score([row["report"] for row in rows], reports)
    result["found_nothing"] = sum(report is None for report in reports) / len(reports)
    return result


def run_val(finder: Finder, data: Path, results: Path, runs: Path) -> None:
    rows = load_rows("val", data)
    found = find_in_views(finder, rows, data)
    choice = choose_threshold(found, rows)
    threshold = choice["threshold"]
    systems = {
        "old": _measure(rows, _old_reports(rows, results / "predictions" / "val_tuned.jsonl")),
        "finder": _measure(rows, reports_from_views(found, rows, threshold)),
    }
    for name, share in SHARES.items():
        types = ask_types(found, rows, threshold, data, share, runs / f"val_{name}.jsonl")
        systems[name] = _measure(
            rows, reports_from_views(with_types(found, threshold, types), rows, 0.0)
        )
    best = max(("finder", *SHARES), key=lambda name: systems[name]["defect_f1"])
    settings = {"threshold": threshold, "method": best, "chosen_on": "val"}
    (results / "detector_settings.json").write_text(json.dumps(settings, indent=1) + "\n")
    report = {
        "split": "val",
        "images": len(rows),
        "settings": settings,
        "thresholds_tried": choice["tried"],
        "map50": measure_map(finder, split_records("val", data), data),
        "systems": systems,
    }
    (results / "detector_val.json").write_text(json.dumps(report, indent=1) + "\n")
    print(table(systems))
    print(f"threshold {threshold}, method {best}, mAP50 {report['map50']['map50']:.3f}")


def run_test(finder: Finder, data: Path, results: Path, runs: Path) -> None:
    settings = json.loads((results / "detector_settings.json").read_text())
    threshold, method = settings["threshold"], settings["method"]
    rows = load_rows("test", data)
    found = find_in_views(finder, rows, data)
    baseline = constant_baseline([row["report"] for row in load_rows("train", data)])
    systems = {
        "majority": _measure(rows, [baseline] * len(rows)),
        "old": _measure(rows, _old_reports(rows, results / "predictions" / "test_tuned.jsonl")),
        "finder": _measure(rows, reports_from_views(found, rows, threshold)),
    }
    if method in SHARES:
        types = ask_types(
            found, rows, threshold, data, SHARES[method], runs / f"test_{method}.jsonl"
        )
        systems[method] = _measure(
            rows, reports_from_views(with_types(found, threshold, types), rows, 0.0)
        )
    records = split_records("test", data)
    summary = {
        "split": "test",
        "test_images": len(rows),
        "settings": settings,
        "systems": systems,
        "map50": {"images": len(records), **measure_map(finder, records, data)},
        "paper": json.loads((results / "paper_baseline.json").read_text()),
    }
    (results / "detector_summary.json").write_text(json.dumps(summary, indent=1) + "\n")
    print(table(systems))
    print(f"mAP50 on {len(records)} whole test photos: {summary['map50']['map50']:.3f}")


def table(systems: dict) -> str:
    lines = ["system           type F1  found  found off-centre  type+place F1  fully right"]
    for name, s in systems.items():
        place = s["location"]
        lines.append(
            f"{name:16} {s['macro_f1']:7.3f}  {place['hit_rate']:5.1%}"
            f"  {place['off_center_hit_rate']:16.1%}  {s['defect_f1']:13.3f}"
            f"  {s['fully_right']:11.1%}"
        )
    return "\n".join(lines)


NAMES = {
    "majority": "Always the most common type, typical place",
    "old": "First version (language model)",
    "finder": "Object finder",
    "with_model_70": "Finder's place, language model's type (cut 70% of the photo)",
    "with_model_100": "Finder's place, language model's type (cut 100% of the photo)",
}


def _rows(systems: dict, order: tuple[str, ...]) -> list[str]:
    lines = [
        "| Method | Type, macro F1 (95% interval) | Place found | Place found, off-centre"
        " defects | Type and place, F1 | Whole report right |",
        "|---|---|---|---|---|---|",
    ]
    for name in order:
        s = systems[name]
        low, high = s["macro_f1_ci"]
        place = s["location"]
        lines.append(
            f"| {NAMES[name]} | {s['macro_f1']:.3f} ({low:.3f} to {high:.3f})"
            f" | {place['hit_rate']:.1%} | {place['off_center_hit_rate']:.1%}"
            f" | {s['defect_f1']:.3f} | {s['fully_right']:.1%} |"
        )
    return lines


def markdown_tables(summary: dict, val: dict) -> list[str]:
    """The README's tables, built from the saved results: test, validation, per type."""
    paper = summary["paper"]["models"]
    detail = [
        "| Defect type | This project | Co-DETR (paper) | YOLOv6-L6 (paper) |",
        "|---|---|---|---|",
    ]
    for kind in TYPES:
        values = [summary["map50"]["per_type"][kind]]
        values += [paper[m]["per_type"][kind] for m in ("Co-DETR", "YOLOv6-L6")]
        label = kind.replace("_", " ").capitalize()
        detail.append(f"| {label} | " + " | ".join(f"{v:.3f}" for v in values) + " |")
    means = [summary["map50"]["map50"], paper["Co-DETR"]["map50"], paper["YOLOv6-L6"]["map50"]]
    detail.append("| **Mean (mAP50)** | " + " | ".join(f"**{v:.3f}**" for v in means) + " |")
    return [
        "\n".join(_rows(summary["systems"], ("majority", "old", "finder"))),
        "\n".join(_rows(val["systems"], ("old", "finder", *SHARES))),
        "\n".join(detail),
    ]


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("split", choices=["val", "test"])
    parser.add_argument("--weights", type=Path, default=WEIGHTS)
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    parser.add_argument("--results", type=Path, default=SETTINGS.parent)
    parser.add_argument("--runs", type=Path, default=ROOT / "runs" / "detector")
    args = parser.parse_args(argv)
    finder = Finder.load(args.weights)
    run = run_val if args.split == "val" else run_test
    run(finder, args.data, args.results, args.runs)


if __name__ == "__main__":
    main()
