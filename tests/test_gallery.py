from pcbreport.gallery import choose, verdict
from pcbreport.schema import dump_report, region_of


def item(kind, box):
    return {"type": kind, "region": region_of(box), "box": box, "description": "x."}


def report(*items):
    return {"defects": list(items)}


SPUR = item("spur", [10, 10, 20, 20])
OPEN = item("open", [70, 70, 80, 80])


def test_verdict_needs_the_same_defects_in_the_same_places():
    assert verdict(report(SPUR, OPEN), report(OPEN, SPUR)) == "right"
    assert verdict(report(SPUR, OPEN), report(SPUR)) == "wrong"
    assert verdict(report(SPUR), report(SPUR, OPEN)) == "wrong"
    assert verdict(report(SPUR), report(item("spur", [70, 70, 80, 80]))) == "wrong"
    assert verdict(report(SPUR), report(item("open", [10, 10, 20, 20]))) == "wrong"
    assert verdict(report(SPUR), None) == "wrong"


def test_choose_takes_the_first_right_and_the_first_wrong_photo_of_each_type():
    rows = [
        {"file_name": f"{name}.jpg", "report": report(*items)}
        for name, items in [
            ("a", [SPUR]),
            ("b", [SPUR]),
            ("c", [SPUR]),
            ("d", [OPEN]),
            ("e", [SPUR, OPEN]),
        ]
    ]
    answers = {
        "a.jpg": dump_report(report(OPEN)),
        "b.jpg": dump_report(report(SPUR)),
        "c.jpg": "nothing useful",
        "d.jpg": dump_report(report(OPEN)),
        "e.jpg": dump_report(report(SPUR, OPEN)),
    }
    picked = [row["file_name"] for row in choose(rows, answers)]
    assert picked == ["b.jpg", "a.jpg", "d.jpg"]
