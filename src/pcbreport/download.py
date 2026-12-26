"""Fetch and check the dataset: python -m pcbreport.download

DsPCBSD+ (CC BY 4.0) and its leakage-safer V3 split (CC BY 4.0), both from figshare.
Only the COCO images and annotations are extracted; nothing in the archive is ever run.
"""

from __future__ import annotations

import argparse
import hashlib
import shutil
import ssl
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from pcbreport.prepare import COCO, load_annotations

ARCHIVE = (
    "DsPCBSD+.zip",
    "https://ndownloader.figshare.com/files/44069552",
    "508334b65bdaea7336f4c1b5d5a80a81",
)
SPLIT = (
    "v3_split.csv",
    "https://ndownloader.figshare.com/files/69941970",
    "c377f7a6a42a41b508a2a92a7e5bf087",
)


class DownloadError(RuntimeError):
    """The data on disk or on the server is not the data this project was built on."""


def _md5(path: Path) -> str:
    digest = hashlib.md5(usedforsecurity=False)
    with open(path, "rb") as file:
        while block := file.read(1 << 20):
            digest.update(block)
    return digest.hexdigest()


def _context() -> ssl.SSLContext:
    try:
        import certifi
    except ImportError:
        return ssl.create_default_context()
    return ssl.create_default_context(cafile=certifi.where())


def open_url(url: str, start: int):
    """(stream, resumed): resumed is False when the server sends the file from the beginning."""
    headers = {"User-Agent": "pcb-defect-reporter"}
    if start:
        headers["Range"] = f"bytes={start}-"
    request = urllib.request.Request(url, headers=headers)
    response = urllib.request.urlopen(request, timeout=60, context=_context())
    return response, response.status == 206


def fetch(url: str, path: Path, md5: str, opener=open_url) -> None:
    path = Path(path)
    if path.exists():
        if _md5(path) != md5:
            raise DownloadError(f"{path}: MD5 does not match {md5}; delete it and run again")
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    start = part.stat().st_size if part.exists() else 0
    if not (start and _md5(part) == md5):
        stream, resumed = opener(url, start)
        with stream, open(part, "ab" if resumed else "wb") as file:
            shutil.copyfileobj(stream, file, 1 << 20)
        if _md5(part) != md5:
            raise DownloadError(
                f"{part}: MD5 does not match {md5}. Run again to resume; if it fails again, "
                "delete the file."
            )
    part.rename(path)


def extract(archive: Path, target: Path) -> None:
    """Extract Data_COCO/**.jpg|json only, refusing paths that could leave the target folder."""
    with zipfile.ZipFile(archive) as zipped:
        wanted = []
        for name in zipped.namelist():
            path = PurePosixPath(name)
            if "Data_COCO" not in path.parts or path.suffix.lower() not in (".jpg", ".json"):
                continue
            if path.is_absolute() or ".." in path.parts or "\\" in name:
                raise DownloadError(f"unsafe path in the archive: {name}")
            if path.parts[0] == "Data_COCO":
                wanted.append(name)
        for name in wanted:
            destination = Path(target) / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            with zipped.open(name) as source, open(destination, "wb") as file:
                shutil.copyfileobj(source, file)


def check_images(files: dict[str, Path], sha256: dict[str, str]) -> None:
    if set(files) != set(sha256):
        raise DownloadError("the images and the split file do not list the same names")
    for name, path in files.items():
        if hashlib.sha256(Path(path).read_bytes()).hexdigest() != sha256[name]:
            raise DownloadError(f"{name}: sha256 does not match the split file")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data", type=Path, default=Path("data"))
    data = parser.parse_args().data
    for name, url, md5 in (ARCHIVE, SPLIT):
        fetch(url, data / "raw" / name, md5)
        print(f"{name}: MD5 ok")
    extract(data / "raw" / ARCHIVE[0], data / Path(COCO).parent)
    lines = (data / "raw" / SPLIT[0]).read_text(encoding="utf-8").splitlines()[1:]
    sha256 = {row[0]: row[2] for row in (line.split(",") for line in lines if line)}
    files = {name: data / record["image"] for name, record in load_annotations(data).items()}
    check_images(files, sha256)
    print(f"{len(files)} images: sha256 ok")


if __name__ == "__main__":
    main()
