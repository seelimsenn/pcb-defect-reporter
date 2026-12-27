import json
from pathlib import Path

from PIL import Image

from pcbreport.gallery import (
    PHOTOS,
    SEED,
    band_table,
    counts,
    enlarge,
    judged,
    random_order,
    type_rows,
)
from pcbreport.metrics import TYPES

ROOT = Path(__file__).resolve().parents[1]


def row(number, kind="spur", box=(10, 10, 40, 30)):
    return {
        "file_name": f"{number:03}.jpg",
        "report": {"defects": [{"type": kind, "box": list(box)}]},
    }


def box(kind, x, score=None):
    item = {"type": kind, "box": [x, 10, x + 20, 30]}
    return item if score is None else {**item, "score": score}


def test_the_order_is_random_but_the_same_every_time():
    rows = [row(i) for i in range(200)]
    first = random_order(rows)
    assert first == random_order(list(reversed(rows)))
    assert [r["file_name"] for r in first] != [r["file_name"] for r in rows]


def test_a_box_is_right_only_with_the_place_and_the_type():
    truth = [box("open", 10), box("spur", 60)]
    found = [box("open", 12), box("short", 60), box("open", 40)]
    assert judged(truth, found) == ["right", "type", "extra"]


def test_one_labelled_flaw_cannot_make_two_boxes_right():
    assert judged([box("open", 10)], [box("open", 11), box("open", 14)]) == ["right", "extra"]


def test_counts_add_up_over_the_photos():
    photos = [
        {"new": [box("open", 10, 0.9)], "truth": [box("open", 10), box("spur", 60)]},
        {"new": [box("short", 10, 0.5), box("open", 70, 0.5)], "truth": [box("open", 10)]},
        {"new": [], "truth": [box("open", 10)]},
    ]
    assert counts(photos) == {
        "photos": 3,
        "found": 3,
        "labelled": 4,
        "right": 1,
        "wrong_type": 1,
        "missed": 2,
        "extra": 1,
        "empty": 1,
    }


def test_confidence_bands_count_how_often_the_finder_is_right():
    scored = [(0.48, True), (0.5, False), (0.55, True), (0.64, True), (0.65, False), (0.9, True)]
    assert band_table(scored, (0.48, 0.55, 0.65)) == [
        {"from": 0.48, "right": 1, "of": 2},
        {"from": 0.55, "right": 2, "of": 2},
        {"from": 0.65, "right": 1, "of": 2},
    ]


def test_every_type_gets_one_picture_large_enough_to_see():
    rows = [row(i, TYPES[i % len(TYPES)], (10, 10, 14, 13)) for i in range(30)]
    rows += [row(100 + i, kind) for i, kind in enumerate(TYPES)]
    chosen = type_rows(rows)
    assert [r["file_name"] for r in chosen] == [f"{100 + i}.jpg" for i in range(len(TYPES))]


def test_enlarging_makes_the_page_size():
    assert enlarge(Image.new("RGB", (158, 158), "green")).size == (474, 474)


def test_the_saved_examples_are_the_ones_the_page_describes():
    saved = json.loads((ROOT / "examples" / "examples.json").read_text(encoding="utf-8"))
    assert saved["seed"] == SEED and len(saved["photos"]) == PHOTOS
    assert saved["counts"] == counts(saved["photos"])
    assert saved["counts"] == {
        "photos": 120,
        "found": 173,
        "labelled": 201,
        "right": 141,
        "wrong_type": 18,
        "missed": 42,
        "extra": 14,
        "empty": 3,
    }
    for photo in saved["photos"]:
        for name in (photo["image"], photo["small"]):
            assert (ROOT / "examples" / name).is_file(), name
    assert [t["type"] for t in saved["types"]] == list(TYPES)
    for item in saved["types"]:
        assert (ROOT / "examples" / item["image"]).is_file()


def test_the_saved_confidence_matches_its_own_rule():
    saved = json.loads((ROOT / "results" / "confidence.json").read_text(encoding="utf-8"))
    assert saved["split"] == "val" and saved["photos"] == 763
    assert [b["from"] for b in saved["bands"]] == [saved["threshold"], 0.55, 0.65]
    assert all(0 < b["right"] <= b["of"] for b in saved["bands"])
