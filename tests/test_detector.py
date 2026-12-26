"""The parts of the finder's measurement that need no trained weights."""

import json

from pcbreport.app.server import weights_ready
from pcbreport.detector_eval import cache_key, type_in_middle, with_types


def test_a_saved_answer_is_reused_only_for_the_same_question():
    key = cache_key("a.jpg", [1.2, 2.4, 10, 12], 0.7, "abc")

    assert key == cache_key("a.jpg", [0.8, 2.0, 10, 12], 0.7, "abc")
    assert key != cache_key("a.jpg", [5, 2, 10, 12], 0.7, "abc")
    assert key != cache_key("a.jpg", [1.2, 2.4, 10, 12], 1.0, "abc")
    assert key != cache_key("a.jpg", [1.2, 2.4, 10, 12], 0.7, "def")


def test_the_model_is_asked_about_the_defect_in_the_middle_of_its_cut():
    far = {"type": "hole_breakout", "region": "top left", "box": [6, 12, 26, 31]}
    near = {"type": "spur", "region": "center", "box": [44, 44, 56, 56]}
    raw = json.dumps({"defects": [d | {"description": "x"} for d in (far, near)]})

    assert type_in_middle("not a report") is None
    assert type_in_middle(raw) == "spur"


def test_the_finders_type_stays_when_the_model_says_nothing():
    found = [[{"type": "open", "box": [0, 0, 5, 5], "score": 0.9}]]

    assert with_types(found, 0.5, [None])[0][0]["type"] == "open"
    assert with_types(found, 0.5, ["spur"])[0][0]["type"] == "spur"


def test_uploads_wait_for_both_the_weights_and_the_chosen_threshold(tmp_path):
    (tmp_path / "models" / "detector").mkdir(parents=True)
    (tmp_path / "models" / "detector" / "detector.pt").write_bytes(b"x")
    assert not weights_ready(tmp_path)

    (tmp_path / "results").mkdir()
    (tmp_path / "results" / "detector_settings.json").write_text("{}")
    assert weights_ready(tmp_path)
