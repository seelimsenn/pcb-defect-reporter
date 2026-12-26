"""Turn saved answers into scores.

    python -m pcbreport.evaluate --split test

Reads results/predictions/<split>_<system>.jsonl, so the scores can be checked again without
running the model. For the test split it writes results/summary.json, which the web page and
the README use.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from pcbreport.metrics import (
    TYPES,
    constant_baseline,
    read_prediction,
    read_shape,
    read_type_names,
    recover_report,
    score,
)
from pcbreport.predict import read_answers
from pcbreport.rows import load_rows

ROOT = Path(__file__).resolve().parents[2]
SYSTEMS = {
    "majority": "Always the most common type, typical place",
    "base": "Before training",
    "base_json": "Before training, format forced",
    "tuned": "After training",
}


def evaluate(split: str, limit: int, data_dir: Path, predictions: Path) -> dict[str, Any]:
    rows = load_rows(split, data_dir)[: limit or None]
    truths = [row["report"] for row in rows]
    constant = constant_baseline([row["report"] for row in load_rows("train", data_dir)])
    scores = {"majority": score(truths, [constant] * len(rows))}
    for system in ("base", "base_json", "tuned"):
        answers = read_answers(predictions / f"{split}_{system}.jsonl")
        if not answers:
            continue
        missing = [row["file_name"] for row in rows if row["file_name"] not in answers]
        if missing:
            raise SystemExit(f"{split}_{system}: {len(missing)} answers missing, e.g. {missing[0]}")
        raws = [answers[row["file_name"]] for row in rows]
        scores[system] = score(truths, [read_prediction(raw)["report"] for raw in raws])
        if system == "base":
            loose = score(truths, [recover_report(raw) for raw in raws])
            scores[system]["forgiving"] = {k: loose[k] for k in ("valid_json", "macro_f1")}
            # It answers in free text, so also read which types it names: the kindest "before".
            named = score(truths, [read_type_names(raw) for raw in raws])
            scores[system]["named"] = {
                k: named[k] for k in ("macro_f1", "macro_f1_ci", "per_type_f1")
            }
        elif system == "base_json":
            # The forced format cannot demand a box with an area, and the untrained model
            # writes flat ones. Scoring its types anyway makes the "before" side fairer.
            loose = score(truths, [read_shape(raw) for raw in raws])
            del loose["confusion"]
            scores[system]["forgiving"] = loose
    confusion = {name: values.pop("confusion") for name, values in scores.items()}
    return {
        "split": split,
        "test_images": len(rows),
        "constant_answer": constant["defects"][0],
        "types": TYPES,
        "systems": scores,
        "confusion": confusion,
    }


def _type_score(s: dict[str, Any]) -> str:
    low, high = s["macro_f1_ci"]
    return f"{s['macro_f1']:.3f} ({low:.3f} to {high:.3f})"


def _row(title: str, s: dict[str, Any], valid: str | None = None) -> str:
    away = s["location"]["off_center_hit_rate"]
    return (
        f"| {title} | {valid or format(s['valid_json'], '.1%')} | {_type_score(s)} | "
        f"{s['location']['hit_rate']:.1%} | {'n/a' if away is None else f'{away:.1%}'} | "
        f"{s['defect_f1']:.3f} |"
    )


def markdown_table(result: dict[str, Any]) -> str:
    lines = [
        "| System | Valid report | Type, macro F1 (95% interval) | Place found | "
        "Place found, off-centre defects | Type and place, F1 |",
        "|---|---|---|---|---|---|",
    ]
    for name, title in SYSTEMS.items():
        s = result["systems"].get(name)
        if s is None:
            continue
        lines.append(_row(title, s))
        if "named" in s:
            score_of_names = _type_score(s["named"])
            lines.append(
                f"| {title}, type names read from its text | n/a | {score_of_names} "
                "| n/a | n/a | n/a |"
            )
        if name == "base_json" and "forgiving" in s:
            # Its boxes may have no area, so "valid" does not apply to this reading.
            lines.append(_row(f"{title}, box rule ignored", s["forgiving"], valid="n/a"))
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--split", choices=["val", "test"], required=True)
    parser.add_argument("--limit", type=int, default=0, help="first N rows; 0 means all")
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    parser.add_argument("--predictions", type=Path, default=ROOT / "results" / "predictions")
    args = parser.parse_args()
    result = evaluate(args.split, args.limit, args.data, args.predictions)
    name = "summary.json" if args.split == "test" else "validation.json"
    out = args.predictions.parent / name
    out.write_text(json.dumps(result, indent=1) + "\n")
    print(markdown_table(result))


if __name__ == "__main__":
    main()
