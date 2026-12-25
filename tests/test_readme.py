"""The numbers in the README must be the saved ones."""

import json
from pathlib import Path

import pytest

from pcbreport.evaluate import markdown_table

ROOT = Path(__file__).resolve().parents[1]
SUMMARY = ROOT / "results" / "summary.json"


@pytest.mark.skipif(not SUMMARY.exists(), reason="no saved test results yet")
def test_results_table_matches_the_saved_results():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert markdown_table(json.loads(SUMMARY.read_text())) in readme
