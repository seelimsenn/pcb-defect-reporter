import json

import pytest

from pcbreport.schema import (
    DEFECT_TYPES,
    REGIONS,
    ReportError,
    dump_report,
    parse_report,
    region_of,
)

GOOD = {
    "defects": [
        {
            "type": "mouse_bite",
            "region": "center",
            "box": [48, 47, 53, 52],
            "description": "Small notch in the edge of a conductor.",
        }
    ]
}


def test_there_are_nine_types_and_nine_regions():
    assert len(DEFECT_TYPES) == 9
    assert len(REGIONS) == 9
    assert len({t.code for t in DEFECT_TYPES.values()}) == 9


def test_round_trip_keeps_the_report():
    assert parse_report(dump_report(GOOD)) == GOOD


@pytest.mark.parametrize(
    "text",
    [
        "",
        "There is a short circuit.",
        '{"defects": [',
        "```json\n" + json.dumps(GOOD) + "\n```",
        json.dumps(GOOD) + " and more",
        "[]",
        json.dumps({"defects": []}),
    ],
)
def test_text_that_is_not_exactly_one_report_is_rejected(text):
    with pytest.raises(ReportError):
        parse_report(text)


def _with(**changes):
    return json.dumps({"defects": [GOOD["defects"][0] | changes]})


@pytest.mark.parametrize(
    "changes",
    [
        {"type": "burnt_component"},
        {"region": "somewhere"},
        {"box": [1, 2, 3]},
        {"box": [0, 0, 101, 5]},
        {"box": [10.5, 0, 20, 5]},
        {"box": [50, 40, 50, 45]},
        {"box": [50, 40, 45, 45]},
        {"description": ""},
        {"severity": "high"},
    ],
)
def test_bad_fields_are_rejected(changes):
    with pytest.raises(ReportError):
        parse_report(_with(**changes))


def test_missing_field_is_rejected():
    item = dict(GOOD["defects"][0])
    del item["box"]
    with pytest.raises(ReportError):
        parse_report(json.dumps({"defects": [item]}))


def test_duplicate_keys_are_rejected():
    text = _with().replace('"type": "mouse_bite"', '"type": "spur", "type": "mouse_bite"')
    with pytest.raises(ReportError):
        parse_report(text)


@pytest.mark.parametrize(
    ("box", "region"),
    [
        ([0, 0, 10, 10], "top left"),
        ([45, 0, 55, 10], "top center"),
        ([90, 45, 100, 55], "middle right"),
        ([40, 40, 60, 60], "center"),
        ([90, 90, 100, 100], "bottom right"),
        ([0, 90, 10, 100], "bottom left"),
    ],
)
def test_region_follows_from_the_box_centre(box, region):
    assert region_of(box) == region
