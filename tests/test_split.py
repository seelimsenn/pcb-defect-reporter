import hashlib
import io
import zipfile

import numpy as np
import pytest
from PIL import Image
from scipy.ndimage import gaussian_filter

from pcbreport import download, split
from pcbreport.rows import transform_image


def texture(seed, size=600, sigma=6):
    noise = gaussian_filter(np.random.default_rng(seed).standard_normal((size, size)), sigma)
    return np.clip(128 + 45 * noise / noise.std(), 0, 255).astype(np.uint8)


def crop(board, x, y, size=226):
    return Image.fromarray(board[y : y + size, x : x + size])


def run(tmp_path, pictures):
    """pictures: {name: (split, PIL image)} -> (new split, audit report)"""
    files = {}
    for name, (_, image) in pictures.items():
        files[name] = tmp_path / name
        image.save(files[name])
    return split.audit(files, {n: s for n, (s, _) in pictures.items()}, workers=1)


def others(seed=100):
    return {f"o{i}.png": ("train", crop(texture(seed + i), 100, 100)) for i in range(4)}


@pytest.mark.parametrize("k", range(8))
def test_shifted_and_turned_view_in_train_is_dropped(tmp_path, k):
    board = texture(1)
    pictures = others() | {
        "a.png": ("test", crop(board, 100, 100)),
        "b.png": ("train", transform_image(crop(board, 160, 75), k)),
    }
    new, report = run(tmp_path, pictures)
    assert new["b.png"] == "dropped" and new["a.png"] == "test"
    assert list(report["dropped"]) == ["b.png"]
    assert report["dropped"]["b.png"]["partner"] == "a.png"
    assert sum(value == "dropped" for value in new.values()) == 1


def test_views_that_do_not_overlap_are_kept(tmp_path):
    board = texture(2)
    pictures = others() | {
        "a.png": ("test", crop(board, 0, 0)),
        "b.png": ("train", crop(board, 300, 300)),
    }
    assert "dropped" not in run(tmp_path, pictures)[0].values()


def test_parallel_traces_alone_are_not_evidence(tmp_path):
    x = np.arange(600)
    stripes = np.tile(np.where((x // 25) % 2, 200, 60).astype(np.uint8), (600, 1))
    pictures = others() | {
        "a.png": ("test", crop(stripes, 0, 0)),
        "b.png": ("train", crop(stripes, 13, 40)),
    }
    assert "dropped" not in run(tmp_path, pictures)[0].values()


def test_the_same_pixels_are_a_leak_even_with_little_two_dimensional_structure():
    # Traces with faint scratches along them: hardly any structure across the other direction.
    x = np.arange(600)
    noise = gaussian_filter(np.random.default_rng(7).standard_normal((600, 600)), (6, 1))
    board = np.where((x // 25) % 2, 190, 60) + 14 * noise / noise.std()
    board = np.clip(board, 0, 255).astype(np.uint8)
    a, b = (
        gaussian_filter(np.asarray(crop(board, *at), np.float32), 1.0)
        for at in ((100, 100), (137, 160))
    )
    measured = split.confirm(a, b, 0, -8, -5)
    assert measured["two_d"] < split.MIN_TWO_D and measured["shift"] == [-60, -37]
    assert split.is_duplicate(measured)


def test_same_layout_with_a_different_defect_is_kept(tmp_path):
    board = texture(3)
    other = board.copy()
    other[180:240, 180:240] = texture(4)[:60, :60]
    pictures = others() | {
        "a.png": ("test", crop(board, 100, 100)),
        "b.png": ("train", crop(other, 100, 100)),
    }
    assert "dropped" not in run(tmp_path, pictures)[0].values()


def test_val_gives_way_to_test_and_its_train_partner_stays(tmp_path):
    board = texture(5, size=900)
    pictures = others() | {
        "t.png": ("test", crop(board, 100, 100)),
        "v.png": ("val", crop(board, 190, 100)),
        "r.png": ("train", crop(board, 310, 100)),  # overlaps v only
    }
    new, _ = run(tmp_path, pictures)
    assert (new["t.png"], new["v.png"], new["r.png"]) == ("test", "dropped", "train")


def test_pairs_inside_one_split_are_not_leaks(tmp_path):
    board = texture(6)
    pictures = others() | {
        "a.png": ("train", crop(board, 100, 100)),
        "b.png": ("train", crop(board, 140, 100)),
    }
    assert "dropped" not in run(tmp_path, pictures)[0].values()


def test_the_committed_files_say_what_cannot_be_detected(tmp_path):
    _, report = run(tmp_path, others())
    assert "do not overlap" in report["limit"]
    assert report["exact_duplicates_across_splits"] == 0


# download.py: what may be extracted and how a bad download is reported


def make_zip(path, names):
    with zipfile.ZipFile(path, "w") as archive:
        for name in names:
            archive.writestr(name, name)


def test_only_coco_images_and_annotations_are_extracted(tmp_path):
    make_zip(
        tmp_path / "a.zip",
        [
            "Data_COCO/train2017/1.jpg",
            "Data_COCO/annotations/x.json",
            "Hash.py",
            "Data_COCO/tool.py",
            "Data_YOLO/images/1.jpg",
        ],
    )
    download.extract(tmp_path / "a.zip", tmp_path / "out")
    found = sorted(
        p.relative_to(tmp_path / "out").as_posix()
        for p in (tmp_path / "out").rglob("*")
        if p.is_file()
    )
    assert found == ["Data_COCO/annotations/x.json", "Data_COCO/train2017/1.jpg"]


@pytest.mark.parametrize("name", ["Data_COCO/../../evil.jpg", "/Data_COCO/evil.jpg"])
def test_a_path_that_leaves_the_folder_is_refused(tmp_path, name):
    make_zip(tmp_path / "a.zip", [name])
    with pytest.raises(download.DownloadError, match="unsafe"):
        download.extract(tmp_path / "a.zip", tmp_path / "out")
    assert not list(tmp_path.rglob("evil.jpg"))


def test_existing_file_with_wrong_md5_is_reported(tmp_path):
    (tmp_path / "f.bin").write_bytes(b"abc")
    with pytest.raises(download.DownloadError, match="MD5"):
        download.fetch("http://unused.invalid/f", tmp_path / "f.bin", "0" * 32)


def test_correct_file_is_not_downloaded_again(tmp_path):
    (tmp_path / "f.bin").write_bytes(b"abc")
    download.fetch("http://unused.invalid/f", tmp_path / "f.bin", hashlib.md5(b"abc").hexdigest())


def test_partial_download_is_resumed(tmp_path):
    (tmp_path / "f.bin.part").write_bytes(b"hello ")
    asked = []

    def opener(url, start):
        asked.append(start)
        return io.BytesIO(b"world"), True

    download.fetch("u", tmp_path / "f.bin", hashlib.md5(b"hello world").hexdigest(), opener=opener)
    assert asked == [6] and (tmp_path / "f.bin").read_bytes() == b"hello world"


def test_every_image_is_checked_against_its_sha256(tmp_path):
    (tmp_path / "1.jpg").write_bytes(b"one")
    good = hashlib.sha256(b"one").hexdigest()
    download.check_images({"1.jpg": tmp_path / "1.jpg"}, {"1.jpg": good})
    with pytest.raises(download.DownloadError, match="1.jpg"):
        download.check_images({"1.jpg": tmp_path / "1.jpg"}, {"1.jpg": "0" * 64})
    with pytest.raises(download.DownloadError, match="do not list"):
        download.check_images({}, {"1.jpg": good})


def test_whole_picture_search_finds_a_turned_copy_however_common_its_pattern():
    rng = np.random.default_rng(0)
    original = rng.uniform(0, 255, (28, 28)).astype(np.float32)
    others = {f"train{i}": rng.uniform(0, 255, (28, 28)).astype(np.float32) for i in range(20)}
    thumbs = {
        "test": original,
        "copy": split.turn(original, 3),
        "small": original[:14, :14],
        **others,
    }
    groups = {name: "train" for name in thumbs} | {"test": "test"}
    found = split.whole_frame(thumbs, groups)
    assert [(a, b, dy, dx) for a, b, _, dy, dx, _ in found] == [("test", "copy", 0, 0)]
    assert np.allclose(split.turn(thumbs["test"], found[0][2]), thumbs["copy"])
