"""The numbers in the README must be the saved ones."""

import json
from pathlib import Path

from pcbreport.detector_eval import markdown_tables

ROOT = Path(__file__).resolve().parents[1]


def test_result_tables_match_the_saved_results():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    summary, val = (
        json.loads((ROOT / "results" / f"detector_{name}.json").read_text(encoding="utf-8"))
        for name in ("summary", "val")
    )
    for table in markdown_tables(summary, val):
        assert table in readme
