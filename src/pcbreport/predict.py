"""Save the raw answers of one system for the first N rows of a split.

    python -m pcbreport.predict --split val --system tuned --limit 200

Answers are appended as they come, so an interrupted run continues where it stopped.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from pcbreport.model import ADAPTER_DIR, ROOT, Reporter
from pcbreport.rows import load_rows, render


def read_answers(path: Path) -> dict[str, str]:
    """file name -> raw text"""
    if not path.exists():
        return {}
    lines = path.read_text(encoding="utf-8").splitlines()
    return {item["file_name"]: item["raw"] for item in map(json.loads, lines)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--split", choices=["val", "test"], required=True)
    parser.add_argument("--system", choices=["base", "base_json", "tuned"], required=True)
    parser.add_argument("--limit", type=int, default=0, help="0 means every row")
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--adapter", type=Path, default=ADAPTER_DIR)
    parser.add_argument("--image-side", type=int, help="default: the side used in training")
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    parser.add_argument(
        "--out", type=Path, help="default: results/predictions/<split>_<system>.jsonl"
    )
    parser.add_argument("--max-minutes", type=float)
    args = parser.parse_args()

    out = args.out or ROOT / "results" / "predictions" / f"{args.split}_{args.system}.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    known = read_answers(out)
    rows = load_rows(args.split, args.data)[: args.limit or None]
    todo = [row for row in rows if row["file_name"] not in known]
    if not todo:
        print("already finished")
        return
    reporter = Reporter.load(args.adapter if args.system == "tuned" else None, args.image_side)
    started = time.perf_counter()
    with open(out, "a", encoding="utf-8") as lines:
        for i in range(0, len(todo), args.batch):
            if args.max_minutes and time.perf_counter() - started > args.max_minutes * 60:
                print(f"paused with {len(todo) - i} left")
                return
            part = todo[i : i + args.batch]
            answers = reporter.answer_all([render(row, args.data) for row in part], args.system)
            for row, raw in zip(part, answers, strict=True):
                lines.write(json.dumps({"file_name": row["file_name"], "raw": raw}) + "\n")
            lines.flush()
            done = i + len(part)
            pace = (time.perf_counter() - started) / done
            print(f"{done}/{len(todo)}  {pace:.2f} s per photo", flush=True)
    print("finished")


if __name__ == "__main__":
    main()
