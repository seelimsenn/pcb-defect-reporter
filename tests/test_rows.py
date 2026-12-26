import json
import random

import pytest
from PIL import Image, ImageDraw

from pcbreport import prepare, rows
from pcbreport.schema import check_report
from pcbreport.targets import build_report

RED = (255, 0, 0)


def make_picture(path, box, size=226):
    image = Image.new("RGB", (size, size), (0, 0, 0))
    ImageDraw.Draw(image).rectangle([box[0], box[1], box[2] - 1, box[3] - 1], fill=RED)
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)


def make_row(box, window):
    labels = [{"type": "spur", "box": [float(v) for v in box]}]
    return {
        "file_name": "a.png",
        "split": "train",
        "image": "img/a.png",
        "width": 226,
        "height": 226,
        "labels": labels,
        "window": window,
        "report": build_report(labels, window),
    }


def red_percent_box(image):
    x1, y1, x2, y2 = image.split()[0].point(lambda v: 255 if v > 127 else 0).getbbox()
    w, h = image.size
    return [round(100 * x1 / w), round(100 * y1 / h), round(100 * x2 / w), round(100 * y2 / h)]


def test_render_crops_the_window_at_native_size(tmp_path):
    make_picture(tmp_path / "img/a.png", [100, 90, 130, 110])
    row = make_row([100, 90, 130, 110], [60, 50, 218, 208])
    image = rows.render(row, tmp_path)
    assert image.size == (158, 158) and image.mode == "RGB"
    assert red_percent_box(image) == row["report"]["defects"][0]["box"]


class FixedTransform(random.Random):
    """A real random generator whose transform number is fixed."""

    def __init__(self, seed, transform):
        super().__init__(seed)
        self.transform = transform

    def randrange(self, *args):
        return self.transform if args == (8,) else super().randrange(*args)


@pytest.mark.parametrize("transform", range(8))
def test_training_example_report_matches_the_picture(tmp_path, transform):
    box = [100, 90, 140, 110]  # wider than tall, off centre
    make_picture(tmp_path / "img/a.png", box)
    row = make_row(box, [0, 0, 226, 226])
    for seed in range(5):
        image, report = rows.training_example(row, FixedTransform(seed, transform), tmp_path)
        assert check_report(report)
        assert red_percent_box(image) == pytest.approx(report["defects"][0]["box"], abs=1)


def test_the_eight_transforms_are_all_different(tmp_path):
    make_picture(tmp_path / "img/a.png", [20, 40, 80, 60])
    image = Image.open(tmp_path / "img/a.png").convert("RGB")
    results = {rows.transform_image(image, k).tobytes() for k in range(8)}
    assert len(results) == 8


def test_training_example_draws_new_windows(tmp_path):
    make_picture(tmp_path / "img/a.png", [100, 100, 126, 126])
    row = make_row([100, 100, 126, 126], [0, 0, 226, 226])
    rng = random.Random(0)
    boxes = {
        tuple(rows.training_example(row, rng, tmp_path)[1]["defects"][0]["box"]) for _ in range(40)
    }
    assert len(boxes) > 10


def make_dataset(root):
    """A tiny dataset in the real layout: COCO files plus a split file."""
    data, splits = root / "data", root / "splits"
    coco = data / "dspcbsd/Data_COCO"
    (coco / "annotations").mkdir(parents=True)
    splits.mkdir()
    lines = ["file_name,split"]
    for folder, names in (("train2017", range(0, 8)), ("val2017", range(8, 12))):
        images, annotations = [], []
        for number in names:
            name = f"{number}.jpg"
            make_picture(coco / folder / name, [100, 100, 126, 126])
            images.append({"id": number, "file_name": name, "width": 226, "height": 226})
            annotations.append({"image_id": number, "category_id": 2, "bbox": [100, 100, 26, 26]})
            split = ("train", "val", "test", "dropped")[number % 4]
            lines.append(f"{name},{split}")
        content = {
            "images": images,
            "annotations": annotations,
            "categories": [{"id": 2, "name": "SP"}],
        }
        (coco / f"annotations/instances_{folder}.json").write_text(json.dumps(content))
    (splits / "split.csv").write_text("\n".join(lines) + "\n")
    return data, splits


def outputs(data, splits):
    paths = [
        *sorted((data / "processed").glob("*.jsonl")),
        splits / "eval_views.csv",
        splits / "stats.json",
    ]
    return {p.name: p.read_bytes() for p in paths}


def test_prepare_is_deterministic_and_loadable(tmp_path):
    data, splits = make_dataset(tmp_path)
    prepare.prepare(data, splits)
    first = outputs(data, splits)
    prepare.prepare(data, splits)
    assert outputs(data, splits) == first

    train = rows.load_rows("train", data)
    assert sorted(r["file_name"] for r in train) == ["0.jpg", "4.jpg", "8.jpg"]
    assert train[0]["image"].startswith("dspcbsd/Data_COCO/")
    assert train[0]["labels"] == [{"type": "spur", "box": [100.0, 100.0, 126.0, 126.0]}]
    assert train[0]["report"] == build_report(train[0]["labels"], train[0]["window"])
    views = (splits / "eval_views.csv").read_text().splitlines()
    assert views[0] == "file_name,split,x1,y1,x2,y2"
    assert len(views) == 1 + 3 + 3
    stats = json.loads((splits / "stats.json").read_text())
    assert stats["images"] == {"train": 3, "val": 3, "test": 3}
    assert stats["defects"]["train"]["spur"] == 3
    assert stats["skipped"] == []
    assert stats["centred_share"]["defects_before"] == 1.0
    assert 0.9 < stats["mean_rounding_iou"] <= 1.0


def test_a_row_does_not_depend_on_the_other_images(tmp_path):
    data, splits = make_dataset(tmp_path)
    prepare.prepare(data, splits)
    before = {r["file_name"]: r for r in rows.load_rows("train", data)}
    text = (splits / "split.csv").read_text().replace("0.jpg,train", "0.jpg,dropped", 1)
    (splits / "split.csv").write_text(text)
    prepare.prepare(data, splits)
    after = {r["file_name"]: r for r in rows.load_rows("train", data)}
    assert after == {name: row for name, row in before.items() if name != "0.jpg"}
