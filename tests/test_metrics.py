import json

import pytest

from pcbreport.metrics import (
    box_iou,
    constant_baseline,
    match_boxes,
    read_prediction,
    read_shape,
    read_type_names,
    recover_report,
    score,
)
from pcbreport.schema import DEFECT_TYPES, dump_report, region_of


def item(kind, box):
    return {"type": kind, "region": region_of(box), "box": box, "description": "x."}


def report(*items):
    return {"defects": list(items)}


def test_box_iou():
    assert box_iou([0, 0, 10, 10], [0, 0, 10, 10]) == 1
    assert box_iou([0, 0, 10, 10], [5, 0, 15, 10]) == pytest.approx(1 / 3)
    assert box_iou([0, 0, 10, 10], [10, 0, 20, 10]) == 0


def test_match_boxes_uses_each_prediction_once():
    truth = [[0, 0, 10, 10], [1, 0, 11, 10]]
    assert match_boxes(truth, [[0, 0, 10, 10]]) == [(0, 1.0), (None, 0.0)]


def test_match_boxes_ignores_boxes_that_do_not_touch():
    assert match_boxes([[0, 0, 5, 5]], [[50, 50, 60, 60]]) == [(None, 0.0)]


def test_read_prediction_keeps_the_reason_for_failure():
    good = report(item("spur", [10, 10, 20, 20]))
    assert read_prediction(dump_report(good)) == {"valid": True, "error": None, "report": good}
    bad = read_prediction("A board.")
    assert bad["valid"] is False and bad["report"] is None and "not JSON" in bad["error"]


def test_recover_report_accepts_code_fences_and_text_around():
    good = report(item("spur", [10, 10, 20, 20]))
    assert recover_report(f"Sure:\n```json\n{dump_report(good)}\n```\nDone") == good
    assert recover_report("nothing here {") is None


def test_perfect_answers_score_one():
    truths = [report(item(kind, [10, 10, 20, 20])) for kind in DEFECT_TYPES]
    result = score(truths, truths, resamples=20)
    assert result["valid_json"] == 1
    assert result["macro_f1"] == 1
    assert result["location"]["mean_iou"] == 1
    assert result["location"]["hit_rate"] == 1
    assert result["location"]["region_accuracy"] == 1
    assert result["defect_f1"] == 1
    assert all(sum(row) == 1 and row[i] == 1 for i, row in enumerate(result["confusion"]))


def test_missing_answers_count_as_wrong_not_skipped():
    truths = [report(item("spur", [10, 10, 20, 20])), report(item("open", [10, 10, 20, 20]))]
    result = score(truths, [truths[0], None], resamples=20)
    assert result["valid_json"] == 0.5
    assert result["per_type_f1"]["open"] == 0
    assert result["location"]["hit_rate"] == 0.5
    open_row = list(DEFECT_TYPES).index("open")
    assert result["confusion"][open_row][-1] == 1


def test_macro_f1_averages_over_types_present_in_the_truth():
    truths = [report(item("spur", [10, 10, 20, 20])), report(item("open", [10, 10, 20, 20]))]
    guess = report(item("spur", [10, 10, 20, 20]))
    result = score(truths, [guess, guess], resamples=20)
    assert result["per_type_f1"]["spur"] == pytest.approx(2 / 3)
    assert result["macro_f1"] == pytest.approx(1 / 3)


def test_right_place_with_wrong_type_is_a_location_hit_but_not_a_correct_defect():
    truth = report(item("spur", [10, 10, 20, 20]))
    guess = report(item("open", [10, 10, 20, 20]))
    result = score([truth], [guess], resamples=20)
    assert result["location"]["hit_rate"] == 1
    assert result["defect_f1"] == 0


def test_images_with_two_different_types_stay_out_of_the_confusion_matrix():
    truth = report(item("spur", [10, 10, 20, 20]), item("open", [60, 60, 70, 70]))
    result = score([truth], [truth], resamples=20)
    assert sum(map(sum, result["confusion"])) == 0
    assert result["confusion_images"] == 0


def test_interval_contains_the_estimate():
    truths = [report(item(kind, [10, 10, 20, 20])) for kind in DEFECT_TYPES] * 4
    guesses = [t if i % 3 else None for i, t in enumerate(truths)]
    result = score(truths, guesses, resamples=200)
    low, high = result["macro_f1_ci"]
    assert low <= result["macro_f1"] <= high and low < high


def test_constant_baseline_repeats_the_most_common_type_and_the_median_box():
    truths = [
        report(item("spur", [40, 40, 50, 50])),
        report(item("spur", [42, 42, 52, 52])),
        report(item("open", [80, 80, 90, 90])),
    ]
    answer = constant_baseline(truths)
    assert answer["defects"][0]["type"] == "spur"
    assert answer["defects"][0]["box"] == [42, 42, 52, 52]


def test_defects_away_from_the_middle_are_also_counted_on_their_own():
    truth = report(item("spur", [45, 45, 55, 55]), item("spur", [80, 80, 90, 90]))
    guess = report(item("spur", [45, 45, 55, 55]))
    location = score([truth], [guess], resamples=20)["location"]
    assert location["hit_rate"] == 0.5
    assert location["off_center_defects"] == 1
    assert location["off_center_hit_rate"] == 0


def spur(box):
    return {"type": "spur", "region": region_of(box), "box": box, "description": "x."}


def test_read_shape_keeps_a_report_whose_only_fault_is_a_flat_box():
    flat = json.dumps({"defects": [spur([0, 0, 100, 0])]})
    assert read_prediction(flat)["report"] is None
    assert read_shape(flat)["defects"][0]["type"] == "spur"
    assert read_shape("a spur") is None
    assert read_shape('{"defects": []}') is None
    assert read_shape(flat.replace('"spur"', '"dent"')) is None


def test_fully_right_needs_every_defect_in_type_and_place():
    truth = {"defects": [spur([0, 0, 20, 20])]}
    moved = {"defects": [spur([60, 60, 80, 80])]}
    result = score([truth, truth], [truth, moved], resamples=10)
    assert result["fully_right"] == 0.5


def test_type_names_are_read_from_free_text_as_whole_words():
    found = read_type_names('"spurious_copper", "mouse bite".')
    assert [item["type"] for item in found["defects"]] == ["spurious_copper", "mouse_bite"]
    assert read_type_names("a spurious opening") is None


def test_score_says_how_often_boxes_fall_in_the_middle():
    truth = {"defects": [spur([0, 0, 20, 20])]}
    middle = {"defects": [spur([46, 46, 54, 54])]}
    boxes = score([truth, truth], [middle, truth], resamples=10)["boxes"]
    assert boxes["center_share"] == 0.5 and boxes["label_center_share"] == 0
    assert boxes["common_box_share"] == 0.5
    assert score([truth], [None], resamples=10)["boxes"] is None
