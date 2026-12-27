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


def test_page_numbers_match_the_saved_results():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    saved = {
        name: json.loads((ROOT / path).read_text(encoding="utf-8"))
        for name, path in (
            ("examples", "examples/examples.json"),
            ("confidence", "results/confidence.json"),
            ("speed", "results/speed.json"),
        )
    }
    counts, speed = saved["examples"]["counts"], saved["speed"]
    assert (
        f"first {counts['photos']} in one random order with seed {saved['examples']['seed']}"
        in readme
    )
    assert f"reports {counts['found']} defects; the labels have {counts['labelled']}" in readme
    assert (
        f"gets {counts['right']} of the labelled ones right, gives {counts['wrong_type']}" in readme
    )
    assert f"misses {counts['missed']}, and reports {counts['extra']}" in readme
    for band in saved["confidence"]["bands"]:
        assert f"{band['right']} of {band['of']} ({band['right'] / band['of']:.0%})" in readme
    assert (
        f"takes {speed['median_seconds']} seconds (median; the slowest {speed['slowest_seconds']})"
        in readme
    )
    assert f"{speed['threads']} threads" in readme and speed["machine"] in readme
