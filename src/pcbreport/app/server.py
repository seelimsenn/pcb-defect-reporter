"""The page's server: saved examples, results, and the live model when it is installed.

    uv run pcb-report            then open http://127.0.0.1:8573

It listens on this computer only. The model library is imported only when it is needed, so the
page also works on machines that cannot run the model.
"""

from __future__ import annotations

import argparse
import io
import json
import re
import threading
import time
from collections.abc import AsyncIterator, Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from queue import SimpleQueue
from typing import Any, Protocol
from urllib.parse import urlsplit

import anyio.to_thread
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException
from starlette.middleware.trustedhost import TrustedHostMiddleware

from pcbreport.schema import ReportError, parse_report

ROOT = Path(__file__).resolve().parents[3]
STATIC = Path(__file__).resolve().parent / "static"
PORT = 8573
MAX_BYTES = 10 * 1024 * 1024
MAX_SIDE = 6000
FORMATS = ("JPEG", "PNG", "WEBP")
IMAGE_NAME = re.compile(r"[\w-][\w.-]*\.(png|jpe?g|webp)", re.IGNORECASE)
CONTENT_POLICY = (
    "default-src 'self'; img-src 'self' blob:; object-src 'none'; "
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
)


class Reporter(Protocol):
    def stream(self, image: Image.Image, system: str) -> Iterator[str]: ...


class Refused(Exception):
    """A request the page can explain to the reader: `code` never changes, wording may."""

    def __init__(self, status: int, code: str, **details: Any) -> None:
        super().__init__(code)
        self.status = status
        self.body = {"code": code, **details}


# --- the model ------------------------------------------------------------------------------


def _model_module():
    from pcbreport import model

    return model


def model_availability() -> dict[str, Any]:
    try:
        return _model_module().availability()
    except ImportError:
        return {"ready": False, "reason": "packages"}


def load_reporter() -> Reporter:
    return _model_module().Reporter.load()


def check_answer(raw: str) -> dict[str, Any]:
    try:
        return {"valid": True, "error": None, "report": parse_report(raw)}
    except ReportError as error:
        return {"valid": False, "error": str(error), "report": None}


class Job:
    """One answer being written. Events: ("text", …)*, then ("done", …) or ("failed", …)."""

    def __init__(self) -> None:
        self.queue: SimpleQueue[tuple[str, dict[str, Any]] | None] = SimpleQueue()
        self.stop = threading.Event()
        self.future: Future[None] | None = None

    async def events(self) -> AsyncIterator[tuple[str, dict[str, Any]]]:
        try:
            while (
                event := await anyio.to_thread.run_sync(self.queue.get, abandon_on_cancel=True)
            ) is not None:
                yield event
        finally:
            self.stop.set()  # finished, or the reader left: either way write nothing more


class Worker:
    """Runs one job at a time, always in the same thread, because MLX arrays belong to a thread."""

    def __init__(self, reporter_factory: Callable[[], Reporter]) -> None:
        self._factory = reporter_factory
        self._reporter: Reporter | None = None
        self._thread = ThreadPoolExecutor(max_workers=1, thread_name_prefix="model")
        self._lock = threading.Lock()
        self._job: Job | None = None

    @property
    def busy(self) -> bool:
        return self._job is not None

    def start(self, image: Image.Image, system: str) -> Job:
        with self._lock:
            if self._job is not None:
                raise Refused(409, "busy")
            job = self._job = Job()
        job.future = self._thread.submit(self._run, job, image, system)
        return job

    def close(self) -> None:
        if job := self._job:
            job.stop.set()
        self._thread.shutdown(wait=False, cancel_futures=True)

    def _run(self, job: Job, image: Image.Image, system: str) -> None:
        last: tuple[str, dict[str, Any]] | None = None
        try:
            if self._reporter is None:
                self._reporter = self._factory()
            started = time.perf_counter()
            pieces: list[str] = []
            for piece in () if job.stop.is_set() else self._reporter.stream(image, system):
                pieces.append(piece)
                job.queue.put(("text", {"text": piece}))
                if job.stop.is_set():
                    break
            raw = "".join(pieces)
            seconds = round(time.perf_counter() - started, 2)
            last = ("done", {"raw": raw, **check_answer(raw), "seconds": seconds})
        except Exception as error:  # the page shows a plain message, the terminal the details
            print(f"The model stopped with an error: {error!r}", flush=True)
            last = ("failed", {"reason": "failed"})
        finally:
            self._job = None
            if last:
                job.queue.put(last)
            job.queue.put(None)


# --- uploads --------------------------------------------------------------------------------


async def read_upload(request: Request) -> tuple[bytes, str]:
    too_large = Refused(413, "too_large")
    if int(request.headers.get("content-length") or 0) > MAX_BYTES + 100_000:
        raise too_large
    try:
        form = await request.form(max_files=1, max_fields=4)
    except MultiPartException as error:
        raise Refused(400, "missing_photo") from error
    photo, system = form.get("photo"), form.get("system")
    if system not in ("base", "tuned"):
        raise Refused(400, "bad_system")
    data = await photo.read(MAX_BYTES + 1) if isinstance(photo, UploadFile) else b""
    if not data:
        raise Refused(400, "missing_photo")
    if len(data) > MAX_BYTES:
        raise too_large
    return data, system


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
    reporter_factory: Callable[[], Reporter] = load_reporter,
    availability: Callable[[], dict[str, Any]] = model_availability,
) -> FastAPI:
    """`root` is the folder that holds gallery/ and results/."""
    worker = Worker(reporter_factory)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        worker.close()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.worker = worker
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
        return {**availability(), "busy": worker.busy}

    @app.get("/api/gallery")
    def gallery() -> dict[str, Any]:
        return read_json(root / "gallery" / "gallery.json", {"items": []})

    @app.get("/gallery/images/{name}")
    def gallery_image(name: str) -> Response:
        path = root / "gallery" / "images" / name
        if not IMAGE_NAME.fullmatch(name) or not path.is_file():
            return JSONResponse({"code": "not_found"}, 404)
        return FileResponse(path)

    @app.get("/api/results")
    def results() -> dict[str, Any]:
        return read_json(root / "results" / "summary.json", {"available": False})

    @app.post("/api/inspect")
    async def inspect(request: Request) -> StreamingResponse:
        state = availability()
        if not state["ready"]:
            raise Refused(503, "not_ready", reason=state["reason"])
        data, system = await read_upload(request)
        image = await anyio.to_thread.run_sync(open_photo, data)
        job = worker.start(image, system)

        async def lines() -> AsyncIterator[str]:
            async for name, body in job.events():
                yield f"event: {name}\ndata: {json.dumps(body, ensure_ascii=False)}\n\n"

        return StreamingResponse(lines(), media_type="text/event-stream")

    app.mount("/static", StaticFiles(directory=STATIC), name="static")
    return app


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="pcb-report", description="Open the defect report page.")
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument(
        "--root", type=Path, default=ROOT, help="folder that holds gallery/ and results/"
    )
    args = parser.parse_args(argv)
    print(f"Open http://127.0.0.1:{args.port} in a browser. Stop with Ctrl+C.", flush=True)
    app = create_app(args.root.resolve())
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
