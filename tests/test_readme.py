"""The numbers in both READMEs must be the saved ones."""

import json
import re
from pathlib import Path

from pcbreport.detector_eval import markdown_tables

ROOT = Path(__file__).resolve().parents[1]
ENGLISH = (ROOT / "README.en.md").read_text(encoding="utf-8")
TURKISH = (ROOT / "README.md").read_text(encoding="utf-8")


def saved(path: str) -> dict:
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def comma(value: float) -> str:
    return str(value).replace(".", ",")


def test_result_tables_match_the_saved_results():
    turkish_rows = {
        tuple(re.findall(r"\d+(?:,\d+)?", line))
        for line in TURKISH.splitlines()
        if line.startswith("|")
    }
    for table in markdown_tables(
        saved("results/detector_summary.json"), saved("results/detector_val.json")
    ):
        assert table in ENGLISH
        for line in table.splitlines():
            row = tuple(comma(n) for n in re.findall(r"\d+(?:\.\d+)?", line))
            if any("," in number for number in row):
                assert row in turkish_rows, line


def test_page_numbers_match_the_saved_results():
    examples, speed = saved("examples/examples.json"), saved("results/speed.json")
    counts, seed = examples["counts"], examples["seed"]
    assert f"first {counts['photos']} in one random order with seed {seed}" in ENGLISH
    assert f"tohumu {seed} olan rastgele bir sıranın ilk {counts['photos']} fotoğrafı" in TURKISH
    assert f"reports {counts['found']} defects; the labels have {counts['labelled']}" in ENGLISH
    assert (
        f"bunlarda {counts['found']} kusur bildiriyor; etiketlerde {counts['labelled']} kusur var"
        in TURKISH
    )
    assert (
        f"gets {counts['right']} of the labelled ones right, gives {counts['wrong_type']}"
        in ENGLISH
    )
    assert (
        f"kusurların {counts['right']} tanesini doğru buluyor, {counts['wrong_type']} tanesinin"
        in TURKISH
    )
    assert f"misses {counts['missed']}, and reports {counts['extra']}" in ENGLISH
    assert (
        f"{counts['missed']} tanesini kaçırıyor ve etiketlerde olmayan {counts['extra']} kusur"
        in TURKISH
    )
    for band in saved("results/confidence.json")["bands"]:
        right, of = band["right"], band["of"]
        assert f"{right} of {of} ({right / of:.0%})" in ENGLISH
        assert re.search(rf"{of} bulgunun {right}'\w+ \(%{right / of * 100:.0f}\)", TURKISH)
    median, slowest = speed["median_seconds"], speed["slowest_seconds"]
    assert f"takes {median} seconds (median; the slowest {slowest})" in ENGLISH
    assert f"{comma(median)} saniye sürüyor (ortanca; en yavaşı {comma(slowest)})" in TURKISH
    assert f"{speed['threads']} threads" in ENGLISH and speed["machine"] in ENGLISH
    assert f"{speed['threads']} iş parçacığıyla" in TURKISH and speed["machine"] in TURKISH
