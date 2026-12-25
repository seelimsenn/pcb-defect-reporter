"""Freeze the train/val/test split: python -m pcbreport.split

Starts from the published V3 split and removes views that leak across splits. The inspection
machine photographs one defect several times with shifted, partly overlapping frames, so two
images are compared under every shift and all 8 flips/rotations:

1. shortlist: small tiles of each val/test thumbnail are searched in every position of every
   other split's thumbnail (normalised cross-correlation as one matrix product);
2. confirm: the best candidates are aligned at full resolution and accepted only if the whole
   overlap agrees and holds two-dimensional structure (parallel traces alone prove nothing).

Memory stays well under 1.5 GB per process: windows are built one database chunk at a time.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, sobel

from pcbreport.prepare import load_annotations, read_split

FACTOR = 8  # thumbnail shrink factor
TILE = 12  # tile side in thumbnail pixels (about 96 original pixels)
FLAT_STD = 4.0  # gray levels; flatter tiles say nothing
KEEP = 10  # candidates confirmed per val/test image
SHORTLIST_MIN = 0.60
FRAME_MIN = 0.85  # whole-thumbnail correlation that is worth a full-resolution look
CHUNK_IMAGES = 100  # database images turned into windows at a time
QUERY_BLOCK = 16  # val/test images per matrix product

# Acceptance thresholds, calibrated on contact sheets of real candidate pairs. Above a worst block
# of 0.6 the looked-at pairs were other boards of the same design (other drill holes, defects).
MIN_NCC = 0.90  # correlation over the whole overlap
MIN_OVERLAP = 0.15  # share of the smaller image
MIN_TWO_D = 0.08  # smaller / larger eigenvalue of the gradient structure tensor
MAX_WORST_BLOCK = 0.60  # largest local mean difference, in standard deviations of the overlap
# Second rule: near-identical pixels. Scratches along one direction are real evidence but have
# little two-dimensional structure. It also drops some look-alike straight traces (safe side).
EXACT_NCC = 0.995
EXACT_WORST_BLOCK = 0.15
EXACT_TWO_D = 0.002

LIMIT = (
    "The check errs towards dropping: in spot checks many dropped pairs were look-alikes (the "
    "same design elsewhere), not provably the same photo, so 'confirmed' means it passed the "
    "thresholds. Other boards of the same design remain across splits. Candidates come from "
    "8x shrunk thumbnails (shifted views: at most 10 per val/test image), so shifted overlaps "
    "told apart only by faint fine detail can be missed. Photos of the same physical board "
    "that do not overlap cannot be detected from the published files (no board or batch "
    "identifiers), nor can overlaps below about 96 px per side or overlaps that hold only flat "
    "copper or parallel traces."
)


def thumbnail(gray: np.ndarray) -> np.ndarray:
    size = (round(gray.shape[1] / FACTOR), round(gray.shape[0] / FACTOR))
    small = Image.fromarray(gray).resize(size, Image.Resampling.BOX)
    return np.asarray(small, np.float32)


def turn(a: np.ndarray, k: int) -> np.ndarray:
    """The same 8 flips/rotations as rows.transform_image, for arrays."""
    if k >= 4:
        a = a[:, ::-1]
    return np.rot90(a, k % 4)


def _unit(tiles: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Zero-mean, unit-length rows; flat rows become all zero."""
    tiles = tiles - tiles.mean(-1, keepdims=True)
    norm = np.linalg.norm(tiles, axis=-1, keepdims=True)
    textured = norm > FLAT_STD * TILE
    return np.where(textured, tiles / np.maximum(norm, 1e-6), 0), textured[..., 0]


def _query_tiles(small: np.ndarray) -> tuple[list[np.ndarray], list[tuple[int, int, int]]]:
    """Corner and centre tiles of all 8 turns, with (turn, row, column) of each."""
    tiles, where = [], []
    for k in range(8):
        turned = turn(small, k)
        high, wide = turned.shape[0] - TILE, turned.shape[1] - TILE
        spots = {(0, 0), (0, wide), (high, 0), (high, wide), (high // 2, wide // 2)}
        for y, x in sorted(spots):
            tile, textured = _unit(turned[y : y + TILE, x : x + TILE].reshape(-1))
            if textured:
                tiles.append(tile)
                where.append((k, y, x))
    return tiles, where


def _windows(small: np.ndarray) -> tuple[np.ndarray, int]:
    view = np.lib.stride_tricks.sliding_window_view(small, (TILE, TILE))
    return _unit(view.reshape(-1, TILE * TILE))[0], view.shape[1]


def _best_per_image(scores: np.ndarray, lengths: list[int]) -> np.ndarray:
    """Largest score over each image's windows (the rows of scores)."""
    if len(set(lengths)) == 1:  # the usual case, and several times faster than reduceat
        return scores.reshape(len(lengths), lengths[0], -1).max(1)
    return np.maximum.reduceat(scores, np.cumsum([0] + lengths[:-1]), axis=0)


def shortlist(thumbs: dict[str, np.ndarray], split: dict[str, str]) -> list[tuple]:
    """(a, b, turn, dy, dx, score): a is val/test, b is in another split."""
    database = sorted(  # by size first: nearly every chunk then has equal window counts
        (n for n in thumbs if split[n] in ("train", "val")), key=lambda n: (thumbs[n].shape, n)
    )
    queries, tiles, where = [], [], []
    for name in sorted(thumbs):
        if split[name] in ("val", "test"):
            own_tiles, own_where = _query_tiles(thumbs[name])
            if own_tiles:
                queries.append(name)
                tiles.append(np.stack(own_tiles))
                where.append(own_where)
    best = np.full((len(queries), len(database)), -1, np.float32)
    tile_of = np.zeros(best.shape, np.int16)
    for first in range(0, len(database), CHUNK_IMAGES):
        chunk = [_windows(thumbs[n])[0] for n in database[first : first + CHUNK_IMAGES]]
        lengths = [len(w) for w in chunk]
        columns = slice(first, first + len(chunk))
        chunk = np.concatenate(chunk)
        for block in range(0, len(queries), QUERY_BLOCK):
            own = tiles[block : block + QUERY_BLOCK]
            scores = _best_per_image(chunk @ np.concatenate(own).T, lengths)
            at = 0
            for row, part in enumerate(own, block):
                mine = scores[:, at : at + len(part)]
                at += len(part)
                top = mine.argmax(1)
                best[row, columns] = mine[np.arange(len(top)), top]
                tile_of[row, columns] = top
    found = []
    for row, a in enumerate(queries):
        kept = 0
        for column in np.argsort(-best[row], kind="stable"):
            b, score = database[column], float(best[row, column])
            if score < SHORTLIST_MIN or kept == KEEP:
                break
            if split[a] == split[b]:
                continue
            tile = tile_of[row, column]
            k, y, x = where[row][tile]
            windows, per_row = _windows(thumbs[b])
            spot = int((windows @ tiles[row][tile]).argmax())
            found.append((a, b, k, spot // per_row - y, spot % per_row - x, score))
            kept += 1
    return found


def whole_frame(thumbs: dict[str, np.ndarray], split: dict[str, str]) -> list[tuple]:
    """(a, b, turn, 0, 0, score) for pictures that look alike as a whole, without any shift.

    The tile search keeps only a few candidates per image, so a plain copy of a very common
    pattern can be crowded out. This pass has no such limit.
    """
    found = []
    for shape in sorted({t.shape for t in thumbs.values()}):
        names = [n for n in sorted(thumbs) if thumbs[n].shape == shape]
        queries = [n for n in names if split[n] in ("val", "test")]
        database = [n for n in names if split[n] in ("train", "val")]
        if not queries or not database:
            continue
        others, _ = _unit(np.stack([thumbs[n].reshape(-1) for n in database]))
        best = np.full((len(queries), len(database)), -1, np.float32)
        turn_of = np.zeros(best.shape, np.int8)
        for k in range(8):
            if turn(thumbs[queries[0]], k).shape != shape:
                continue
            mine, _ = _unit(np.stack([turn(thumbs[n], k).reshape(-1) for n in queries]))
            scores = mine @ others.T
            turn_of[scores > best] = k
            best = np.maximum(best, scores)
        for row, column in zip(*np.nonzero(best >= FRAME_MIN), strict=True):
            a, b = queries[row], database[column]
            if split[a] != split[b]:
                found.append((a, b, int(turn_of[row, column]), 0, 0, float(best[row, column])))
    return found


def _overlap(a: np.ndarray, b: np.ndarray, dy: int, dx: int):
    """Parts of a and b that coincide when a's pixel (y, x) is b's (y + dy, x + dx)."""
    y0, y1 = max(0, -dy), min(a.shape[0], b.shape[0] - dy)
    x0, x1 = max(0, -dx), min(a.shape[1], b.shape[1] - dx)
    if y1 - y0 < 8 or x1 - x0 < 8:
        return None
    return a[y0:y1, x0:x1], b[y0 + dy : y1 + dy, x0 + dx : x1 + dx]


def _ncc(u: np.ndarray, v: np.ndarray) -> float:
    u, v = u - u.mean(), v - v.mean()
    scale = np.sqrt((u * u).sum() * (v * v).sum())
    return float((u * v).sum() / scale) if scale > 0 else 0.0


def _search(a, b, cy: int, cx: int, radius: int, least: float) -> tuple[float, int, int]:
    best = (-2.0, cy, cx)
    for dy in range(cy - radius, cy + radius + 1):
        for dx in range(cx - radius, cx + radius + 1):
            parts = _overlap(a, b, dy, dx)
            if parts is None or parts[0].size < least:
                continue
            score = _ncc(*parts)
            if score > best[0]:
                best = (score, dy, dx)
    return best


def confirm(a: np.ndarray, b: np.ndarray, k: int, dy: int, dx: int) -> dict | None:
    """Align two smoothed images from a thumbnail guess and measure how well they agree."""
    a = turn(a, k)
    scale = a.shape[1] / round(a.shape[1] / FACTOR)
    least = MIN_OVERLAP * min(a.size, b.size)
    half_a, half_b = a[::2, ::2], b[::2, ::2]
    _, cy, cx = _search(half_a, half_b, round(dy * scale / 2), round(dx * scale / 2), 5, least / 4)
    score, y, x = _search(a, b, 2 * cy, 2 * cx, 2, least)
    if score <= -2:
        return None
    u, v = _overlap(a, b, y, x)
    difference = np.abs((u - u.mean()) - (v - v.mean()))
    worst = max(
        float(difference[i : i + 20, j : j + 20].mean())
        for i in range(0, max(1, u.shape[0] - 19), 10)
        for j in range(0, max(1, u.shape[1] - 19), 10)
    )
    gy, gx = sobel(u, 0), sobel(u, 1)
    tensor = [[(gx * gx).sum(), (gx * gy).sum()], [(gx * gy).sum(), (gy * gy).sum()]]
    low, high = np.linalg.eigvalsh(np.array(tensor))
    return {
        "ncc": round(score, 4),
        "overlap": round(u.size / min(a.size, b.size), 3),
        "two_d": round(float(low / high), 4) if high > 0 else 0.0,
        "worst_block": round(worst / max(float(u.std()), 1e-6), 3),
        "turn": k,
        "shift": [y, x],
    }


def is_duplicate(m: dict) -> bool:
    agrees = m["ncc"] >= MIN_NCC and m["two_d"] >= MIN_TWO_D and m["worst_block"] <= MAX_WORST_BLOCK
    identical = (
        m["ncc"] >= EXACT_NCC
        and m["two_d"] >= EXACT_TWO_D
        and m["worst_block"] <= EXACT_WORST_BLOCK
    )
    return m["overlap"] >= MIN_OVERLAP and (agrees or identical)


def _gray(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.array(image.convert("L"))


@lru_cache(maxsize=256)
def _smooth(path: str) -> np.ndarray:
    return gaussian_filter(_gray(path).astype(np.float32), 1.0)


def _confirm_job(job: tuple) -> dict | None:
    a, b, path_a, path_b, k, dy, dx, score = job
    measured = confirm(_smooth(path_a), _smooth(path_b), k, dy, dx)
    return measured and {"a": a, "b": b, "coarse": round(score, 4), **measured}


def measure_pairs(files: dict[str, Path], split: dict[str, str], workers: int = 4) -> list[dict]:
    thumbs = {name: thumbnail(_gray(path)) for name, path in files.items()}
    jobs = [
        (a, b, str(files[a]), str(files[b]), k, dy, dx, score)
        for a, b, k, dy, dx, score in shortlist(thumbs, split) + whole_frame(thumbs, split)
    ]
    if workers > 1:
        with Pool(workers) as pool:
            measured = pool.map(_confirm_job, jobs, chunksize=50)
    else:
        measured = list(map(_confirm_job, jobs))
    return [m for m in measured if m]


def resolve(pairs: list[dict], split: dict[str, str]) -> dict[str, dict]:
    """Which images to drop. Val gives way to test; train gives way to val and test."""
    dropped: dict[str, dict] = {}
    rank = {"train": 0, "val": 1, "test": 2}
    ordered = sorted(pairs, key=lambda p: (-p["ncc"], p["a"], p["b"]))
    for losing in ("val", "train"):
        for pair in ordered:
            low, high = sorted((pair["a"], pair["b"]), key=lambda n: rank[split[n]])
            if split[low] != losing or split[high] == losing:
                continue
            if low in dropped or high in dropped:
                continue
            dropped[low] = {
                "split": split[low],
                "partner": high,
                "partner_split": split[high],
                **{key: pair[key] for key in ("ncc", "overlap", "turn", "shift") if key in pair},
            }
    return dropped


def exact_pairs(files: dict[str, Path], split: dict[str, str]) -> list[dict]:
    first: dict[str, list[str]] = {}
    for name in sorted(files):
        digest = hashlib.sha256(Path(files[name]).read_bytes()).hexdigest()
        first.setdefault(digest, []).append(name)
    return [
        {"a": a, "b": b, "ncc": 1.0}
        for names in first.values()
        for i, a in enumerate(names)
        for b in names[i + 1 :]
        if split[a] != split[b]
    ]


def audit(
    files: dict[str, Path], split: dict[str, str], workers: int = 4, pairs: list | None = None
) -> tuple[dict[str, str], dict]:
    exact = exact_pairs(files, split)
    measured = measure_pairs(files, split, workers) if pairs is None else pairs
    leaks = [m for m in measured if is_duplicate(m)]
    dropped = resolve(exact + leaks, split)
    new = {name: "dropped" if name in dropped else split[name] for name in split}
    between = Counter("-".join(sorted((split[p["a"]], split[p["b"]]))) for p in leaks)
    report = {
        "source": "DsPCBSD+ leakage-safer V3 split, doi 10.6084/m9.figshare.34355967.v1",
        "method": "thumbnail tile correlation under shifts and 8 flips/rotations, plus an "
        "unlimited whole-picture comparison without shift, then "
        "full-resolution confirmation on the overlap",
        "thresholds": {
            "shortlist_min": SHORTLIST_MIN,
            "whole_picture_min": FRAME_MIN,
            "candidates_per_image": KEEP,
            "min_ncc": MIN_NCC,
            "min_overlap": MIN_OVERLAP,
            "min_two_d": MIN_TWO_D,
            "max_worst_block": MAX_WORST_BLOCK,
            "near_identical": {
                "min_ncc": EXACT_NCC,
                "max_worst_block": EXACT_WORST_BLOCK,
                "min_two_d": EXACT_TWO_D,
            },
        },
        "limit": LIMIT,
        "exact_duplicates_across_splits": len(exact),
        "candidates_checked": len(measured),
        "confirmed_cross_split_pairs": dict(sorted(between.items())),
        "images_before": dict(sorted(Counter(split.values()).items())),
        "images_after": dict(sorted(Counter(new.values()).items())),
        "dropped": dict(sorted(dropped.items())),
    }
    return new, report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--splits", type=Path, default=Path("splits"))
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    split = read_split(args.data / "raw" / "v3_split.csv")
    annotations = load_annotations(args.data)
    if set(split) != set(annotations):
        raise ValueError("v3_split.csv and the annotations do not list the same images")
    files = {name: args.data / record["image"] for name, record in annotations.items()}
    new, report = audit(files, split, args.workers)
    args.splits.mkdir(parents=True, exist_ok=True)
    lines = ["file_name,split", *(f"{name},{new[name]}" for name in sorted(new))]
    (args.splits / "split.csv").write_text("\n".join(lines) + "\n", newline="\n")
    (args.splits / "audit.json").write_text(json.dumps(report, indent=2) + "\n", newline="\n")
    print(json.dumps({key: report[key] for key in report if key != "dropped"}, indent=2))


if __name__ == "__main__":
    main()
