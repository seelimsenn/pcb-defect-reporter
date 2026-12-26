from PIL import Image

from pcbreport.gallery import MISSES, SAMPLES, enlarge, plan, random_order, shares_of, short
from pcbreport.metrics import TYPES


def row(number, kind="spur", box=(10, 10, 40, 30)):
    return {
        "file_name": f"{number:03}.jpg",
        "report": {"defects": [{"type": kind, "box": list(box)}]},
    }


def rows():
    return [row(i, TYPES[i % len(TYPES)]) for i in range(200)]


def test_the_order_is_random_but_the_same_every_time():
    first = random_order(rows())
    assert first == random_order(list(reversed(rows())))
    assert [r["file_name"] for r in first] != [r["file_name"] for r in rows()]


def test_examples_are_the_first_of_the_order_right_or_wrong():
    order = random_order(rows())
    right = {r["file_name"]: i % 3 != 0 for i, r in enumerate(order)}
    chosen = plan(order, right)
    assert chosen["hero"] == [order[1]]  # the first one the new method got right
    assert chosen["sample"] == [order[1], order[0], *order[2:SAMPLES]]
    assert len(chosen["miss"]) == MISSES
    assert not any(right[r["file_name"]] for r in chosen["miss"])


def test_every_type_gets_one_picture_that_is_not_already_used():
    order = random_order(rows())
    chosen = plan(order, {r["file_name"]: False for r in order})
    assert [r["report"]["defects"][0]["type"] for r in chosen["type"]] == list(TYPES)
    used = [r["file_name"] for part in ("sample", "miss", "type") for r in chosen[part]]
    assert len(used) == len(set(used))


def test_tiny_flaws_are_not_used_to_explain_a_type():
    order = [row(i, "open", (10, 10, 14, 13)) for i in range(30)] + [row(99, "open")]
    chosen = plan(order, {r["file_name"]: False for r in order})
    assert [r["file_name"] for r in chosen["type"]] == ["099.jpg"]


def test_the_opening_photo_has_flaws_large_enough_to_see():
    order = [row(i, "open", (10, 10, 14, 13)) for i in range(SAMPLES + 3)] + [row(99, "open")]
    chosen = plan(order, {r["file_name"]: True for r in order})
    assert chosen["hero"] == [order[-1]]
    assert chosen["sample"] == [order[-1], *order[:SAMPLES]]
    assert "099.jpg" not in [r["file_name"] for r in chosen["type"]]


def test_enlarging_keeps_the_shape():
    assert enlarge(Image.new("RGB", (158, 158), "green"), 4).size == (632, 632)


def test_boxes_become_shares_of_the_view():
    assert shares_of([0, 39.5, 79, 158], 158, 158) == [0.0, 25.0, 50.0, 100.0]


def test_only_type_and_box_are_passed_on():
    assert short(None) == []
    assert short({"defects": [{"type": "open", "box": [1, 2, 3, 4], "region": "center"}]}) == [
        {"type": "open", "box": [1, 2, 3, 4]}
    ]
