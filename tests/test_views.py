import random

from pcbreport.views import choose_window, visible_labels, window_side


def label(*box, kind="spur"):
    return {"type": kind, "box": list(map(float, box))}


def test_window_side_is_seventy_percent():
    assert window_side(226) == 158
    assert window_side(108) == 76


def test_boxes_inside_are_kept_and_clipped():
    labels = [label(10, 10, 30, 30), label(90, 20, 110, 40)]
    assert visible_labels(labels, [0, 0, 106, 106]) == [
        label(10, 10, 30, 30),
        label(90, 20, 106, 40),
    ]


def test_box_outside_or_touching_by_one_pixel_is_left_out():
    labels = [label(10, 10, 30, 30), label(99, 10, 140, 30), label(150, 150, 160, 160)]
    assert visible_labels(labels, [0, 0, 100, 100]) == [label(10, 10, 30, 30)]


def test_window_that_cuts_a_box_is_rejected():
    assert visible_labels([label(80, 10, 120, 30)], [0, 0, 100, 100]) is None


def test_exactly_three_quarters_inside_is_enough():
    assert visible_labels([label(70, 10, 110, 30)], [0, 0, 100, 100]) == [label(70, 10, 100, 30)]


def test_window_needs_one_to_four_boxes():
    assert visible_labels([label(150, 150, 160, 160)], [0, 0, 100, 100]) is None
    five = [label(i * 10, 0, i * 10 + 5, 5) for i in range(5)]
    assert visible_labels(five, [0, 0, 100, 100]) is None
    assert len(visible_labels(five[:4], [0, 0, 100, 100])) == 4


def test_chosen_window_is_an_acceptable_integer_square():
    labels = [label(100, 100, 126, 126)]
    rng = random.Random(1)
    seen = set()
    for _ in range(200):
        window = choose_window(labels, 226, 226, rng)
        x1, y1, x2, y2 = window
        assert all(type(v) is int for v in window)
        assert 0 <= x1 and 0 <= y1 and x2 <= 226 and y2 <= 226
        assert x2 - x1 == y2 - y1 in (158, 226)
        assert visible_labels(labels, window)
        seen.add(tuple(window))
    assert len(seen) > 50


def test_full_image_is_chosen_on_purpose_about_a_fifth_of_the_time():
    rng = random.Random(2)
    windows = [choose_window([label(100, 100, 126, 126)], 226, 226, rng) for _ in range(2000)]
    share = sum(w == [0, 0, 226, 226] for w in windows) / len(windows)
    assert 0.17 < share < 0.23


def test_full_image_is_the_fallback_when_no_crop_works():
    labels = [label(0, 0, 226, 226)]
    assert choose_window(labels, 226, 226, random.Random(3)) == [0, 0, 226, 226]


def test_image_is_skipped_when_nothing_works():
    five = [label(0, 0, 226, 226) for _ in range(5)]
    assert choose_window(five, 226, 226, random.Random(4)) is None
