"""The page's server: saved examples, measured results, and the defect finder on your own photos.

    uv run pcb-report            then open http://127.0.0.1:8573

It listens on this computer only. The finder runs on the processor, so it needs no graphics card;
it needs the trained weights, which are built by `python -m pcbreport.detector_train`.
"""

from __future__ import annotations

import argparse
import io
import json
import re
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import urlsplit

import anyio.to_thread
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException
from starlette.middleware.trustedhost import TrustedHostMiddleware

ROOT = Path(__file__).resolve().parents[3]
STATIC = Path(__file__).resolve().parent / "web"
PORT = 8573
THREADS = 4  # of the processor, as in the measured time per photo (results/speed.json)
CANDIDATES = 40  # boxes sent along for the page to draw before the finder's choice
MAX_BYTES = 10 * 1024 * 1024
MAX_SIDE = 6000
FORMATS = ("JPEG", "PNG", "WEBP")
IMAGE_NAME = re.compile(r"[\w-][\w.-]*\.(png|jpe?g|webp)", re.IGNORECASE)
CONTENT_POLICY = (
    "default-src 'self'; img-src 'self' blob:; object-src 'none'; "
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
)


class Inspector(Protocol):
    def inspect(self, image: Image.Image) -> tuple[list[dict], list[dict]]:
        """The boxes worth reporting, and every candidate they were chosen from."""


class Refused(Exception):
    """A request the page can explain to the reader: `code` never changes, wording may."""

    def __init__(self, status: int, code: str, **details: Any) -> None:
        super().__init__(code)
        self.status = status
        self.body = {"code": code, **details}


# --- the finder -----------------------------------------------------------------------------


def weights_ready(root: Path) -> bool:
    needed = ("models/detector/detector.pt", "results/detector_settings.json")
    return all((root / name).is_file() for name in needed)


class LoadedFinder:
    """The trained finder with the report threshold that was chosen on the validation split."""

    def __init__(self, root: Path) -> None:
        import torch

        from pcbreport.detector import Finder, keep

        torch.set_num_threads(THREADS)
        settings = json.loads((root / "results" / "detector_settings.json").read_text("utf-8"))
        self.threshold = settings["threshold"]
        self.finder = Finder.load(root / "models" / "detector" / "detector.pt", where="cpu")
        self._keep = keep

    def inspect(self, image: Image.Image) -> tuple[list[dict], list[dict]]:
        candidates = self.finder.find([image])[0]
        return self._keep(candidates, self.threshold), candidates


def as_percent(found: list[dict], width: int, height: int) -> list[dict]:
    """Boxes as percent of the photo, which is what the page draws."""
    result = []
    for item in found:
        x1, y1, x2, y2 = item["box"]
        box = [100 * x1 / width, 100 * y1 / height, 100 * x2 / width, 100 * y2 / height]
        result.append(
            {
                "type": item["type"],
                "box": [round(min(100.0, max(0.0, v)), 1) for v in box],
                "score": round(item["score"], 3),
            }
        )
    return result


# --- uploads --------------------------------------------------------------------------------


async def read_upload(request: Request) -> bytes:
    too_large = Refused(413, "too_large")
    length = request.headers.get("content-length", "")
    if not length.isdigit():  # without it the whole body would be stored before its size is known
        raise Refused(411, "missing_photo")
    if int(length) > MAX_BYTES + 100_000:
        raise too_large
    try:
        form = await request.form(max_files=1, max_fields=1)
    except MultiPartException as error:
        raise Refused(400, "missing_photo") from error
    photo = form.get("photo")
    data = await photo.read(MAX_BYTES + 1) if isinstance(photo, UploadFile) else b""
    if not data:
        raise Refused(400, "missing_photo")
    if len(data) > MAX_BYTES:
        raise too_large
    return data


def open_photo(data: bytes) -> Image.Image:
    """Decode an untrusted file. The size is read from the header before any pixel is decoded."""
    try:
        image = Image.open(io.BytesIO(data), formats=FORMATS)
    except Image.DecompressionBombError as error:
        raise Refused(413, "too_many_pixels") from error
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as error:
        raise Refused(415, "unsupported_type") from error
    if max(image.size) > MAX_SIDE:
        raise Refused(413, "too_many_pixels")
    try:
        return ImageOps.exif_transpose(image).convert("RGB")
    except Exception as error:
        raise Refused(400, "unreadable") from error


# --- the web application --------------------------------------------------------------------


def read_json(path: Path, otherwise: dict[str, Any]) -> dict[str, Any]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return otherwise


def create_app(
    root: Path = ROOT,
    finder_factory: Callable[[Path], Inspector] = LoadedFinder,
    ready: Callable[[Path], bool] = weights_ready,
) -> FastAPI:
    """`root` is the folder that holds examples/, results/ and models/."""
    loaded: list[Inspector] = []
    one_at_a_time = threading.Lock()

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.middleware("http")
    async def guard(request: Request, call_next) -> Response:
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc != request.headers.get("host"):
            return JSONResponse({"code": "other_site"}, 403)
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = CONTENT_POLICY
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers.setdefault("Cache-Control", "no-cache")
        return response

    @app.exception_handler(Refused)
    async def refused(_: Request, error: Refused) -> JSONResponse:
        return JSONResponse(error.body, error.status)

    @app.get("/")
    def page() -> FileResponse:
        return FileResponse(STATIC / "index.html")

    @app.get("/api/status")
    def status() -> dict[str, Any]:
        return {"ready": ready(root)}

    @app.get("/api/examples")
    def examples() -> dict[str, Any]:
        return read_json(root / "examples" / "examples.json", {"photos": [], "types": []})

    @app.get("/examples/images/{name}")
    def example_image(name: str) -> Response:
        path = root / "examples" / "images" / name
        if not IMAGE_NAME.fullmatch(name) or not path.is_file():
            return JSONResponse({"code": "not_found"}, 404)
        return FileResponse(path)

    @app.get("/api/measured")
    def measured() -> dict[str, Any]:
        """How often the finder was right at each level of its score, and its time per photo."""
        sure = read_json(root / "results" / "confidence.json", {})
        timing = read_json(root / "results" / "speed.json", {})
        return {
            "bands": sure.get("bands", []),
            "checked": sure.get("photos", 0),
            "seconds": timing.get("median_seconds", 0),
        }

    @app.get("/api/results")
    def results() -> dict[str, Any]:
        return read_json(root / "results" / "detector_summary.json", {"available": False})

    def look(data: bytes) -> dict[str, Any]:
        image = open_photo(data)
        with one_at_a_time:
            if not loaded:
                loaded.append(finder_factory(root))
            started = time.perf_counter()
            found, candidates = loaded[0].inspect(image)
            seconds = round(time.perf_counter() - started, 2)
        shown = as_percent(candidates[:CANDIDATES], image.width, image.height)
        return {
            "width": image.width,
            "height": image.height,
            "seconds": seconds,
            "found": as_percent(found, image.width, image.height),
            "proposed": len(candidates),
            "candidates": [c["box"] for c in shown],
        }

    @app.post("/api/inspect")
    async def inspect(request: Request) -> dict[str, Any]:
        if not ready(root):
            raise Refused(503, "not_ready")
        data = await read_upload(request)
        try:
            return await anyio.to_thread.run_sync(look, data)
        except Refused:
            raise
        except Exception as error:  # the page shows a plain message, the terminal the details
            print(f"The finder stopped with an error: {error!r}", flush=True)
            raise Refused(500, "failed") from error

    app.mount("/static", StaticFiles(directory=STATIC), name="static")
    return app


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="pcb-report", description="Open the defect report page.")
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument(
        "--root", type=Path, default=ROOT, help="folder that holds examples/, results/ and models/"
    )
    args = parser.parse_args(argv)
    print(f"Open http://127.0.0.1:{args.port} in a browser. Stop with Ctrl+C.", flush=True)
    app = create_app(args.root.resolve())
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
