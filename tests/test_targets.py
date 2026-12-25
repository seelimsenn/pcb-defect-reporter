from pcbreport.schema import check_report
from pcbreport.targets import build_report


def label(kind, *box):
    return {"type": kind, "box": list(map(float, box))}


def test_box_region_and_description_relative_to_the_window():
    report = build_report([label("mouse_bite", 60, 60, 70, 75)], [50, 50, 150, 150])
    assert report == {
        "defects": [
            {
                "type": "mouse_bite",
                "region": "top left",
                "box": [10, 10, 20, 25],
                "description": "Medium notch in the edge of a conductor.",
            }
        ]
    }


def test_size_words_use_the_longest_side():
    def first_word(width):
        item = build_report([label("spur", 40, 40, 40 + width, 45)], [0, 0, 100, 100])
        return item["defects"][0]["description"].split()[0]

    assert [first_word(w) for w in (9, 10, 29, 30)] == ["Small", "Medium", "Medium", "Large"]


def test_items_are_in_reading_order():
    labels = [
        label("open", 80, 80, 90, 90),
        label("spur", 70, 5, 80, 15),
        label("short", 10, 20, 20, 30),
        label("mouse_bite", 5, 45, 15, 55),
    ]
    report = build_report(labels, [0, 0, 100, 100])
    assert [d["type"] for d in report["defects"]] == ["short", "spur", "mouse_bite", "open"]


def test_thin_boxes_keep_an_area_and_stay_in_range():
    labels = [label("spur", 0, 0, 0.3, 0.3), label("open", 225.8, 225.8, 226, 226)]
    report = build_report(labels, [0, 0, 226, 226])
    assert [d["box"] for d in report["defects"]] == [[0, 0, 1, 1], [99, 99, 100, 100]]
    assert check_report(report)


def test_boxes_outside_the_window_are_not_reported_and_cut_boxes_are_clipped():
    labels = [label("spur", 80, 10, 105, 30), label("open", 150, 150, 160, 160)]
    report = build_report(labels, [0, 0, 100, 100])
    assert [d["box"] for d in report["defects"]] == [[80, 10, 100, 30]]
