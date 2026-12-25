import json
import random

import numpy as np
import pytest

from pcbreport.train import (
    Settings,
    example_plan,
    learning_rate,
    lora_targets,
    other_photo,
    same_settings,
    spread,
    trim_log,
)


def test_every_image_is_used_once_per_pass_and_the_order_changes():
    first = [example_plan(n, 7, seed=1)[0] for n in range(7)]
    second = [example_plan(n, 7, seed=1)[0] for n in range(7, 14)]
    assert sorted(first) == sorted(second) == list(range(7))
    assert first != second


def test_plan_depends_only_on_the_example_number():
    index, rng = example_plan(123, 50, seed=4)
    again, rng_again = example_plan(123, 50, seed=4)
    assert (index, rng.random()) == (again, rng_again.random())
    assert isinstance(rng, random.Random)


def test_learning_rate_warms_up_then_falls():
    settings = Settings(steps=100, warmup=10, learning_rate=1.0)
    rates = [learning_rate(step, settings) for step in range(100)]
    assert rates[0] == pytest.approx(0.1)
    assert max(rates) == pytest.approx(1.0)
    assert rates[9] == pytest.approx(1.0)
    assert all(a >= b for a, b in zip(rates[10:], rates[11:], strict=False))
    assert 0 < rates[-1] < 0.2


def test_resume_drops_log_lines_written_after_the_last_checkpoint(tmp_path):
    log = tmp_path / "log.jsonl"
    log.write_text("".join(json.dumps({"step": s}) + "\n" for s in (10, 20, 30)))
    trim_log(log, 20)
    assert [json.loads(line)["step"] for line in log.read_text().splitlines()] == [10, 20]


def test_a_run_cannot_continue_with_other_settings(tmp_path):
    path = tmp_path / "settings.json"
    same_settings(path, Settings())
    same_settings(path, Settings())
    with pytest.raises(SystemExit):
        same_settings(path, Settings(rank=99))


def test_check_rows_are_spread_over_the_whole_split():
    assert spread(list(range(10)), 5) == [0, 2, 4, 6, 8]
    assert spread(list(range(3)), 5) == [0, 1, 2]


def test_wrong_photo_check_gives_every_answer_another_photo():
    pixels = np.arange(4).reshape(4, 1)
    assert not np.any(other_photo(pixels) == pixels)


def test_the_layer_that_links_photo_to_text_always_learns():
    nn = pytest.importorskip("mlx.nn")

    class Part(nn.Module):
        def __init__(self):
            super().__init__()
            self.layers = [nn.Linear(2, 2)]

    class Model(nn.Module):
        def __init__(self):
            super().__init__()
            self.language_model = Part()
            self.connector = Part()
            self.vision_model = nn.Module()
            self.vision_model.encoder = Part()

    assert lora_targets(Model(), vision=False) == [
        "connector.layers.0",
        "language_model.layers.0",
    ]
    assert "vision_model.encoder.layers.0" in lora_targets(Model(), vision=True)
