import asyncio
import io
import json
import struct
import threading
import zlib

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from pcbreport.app import server
from pcbreport.app.server import create_app

REPORT = {
    "defects": [
        {
            "type": "open",
            "region": "center",
            "box": [40, 40, 60, 60],
            "description": "Medium break that interrupts a conductor.",
        }
    ]
}
GOOD = json.dumps(REPORT)
ADDRESS = "http://127.0.0.1:8573"


class FakeReporter:
    def __init__(self, pieces):
        self.pieces = pieces
        self.calls = []

    def stream(self, image, system):
        self.calls.append((image.size, image.mode, system))
        yield from self.pieces


def photo(size=(60, 40), kind="PNG", mode="RGB"):
    buffer = io.BytesIO()
    Image.new(mode, size).save(buffer, kind)
    return buffer.getvalue()


def client_for(root, reporter=None, ready=True, reason=None):
    app = create_app(
        root,
        reporter_factory=lambda: reporter or FakeReporter([GOOD[:20], GOOD[20:]]),
        availability=lambda: {"ready": ready, "reason": reason},
    )
    return TestClient(app, base_url=ADDRESS)


def inspect(client, data=None, system="tuned", name="a.png", kind="image/png"):
    files = {"photo": (name, photo() if data is None else data, kind)}
    return client.post("/api/inspect", files=files, data={"system": system})


def events(text):
    result = []
    for block in text.strip().split("\n\n"):
        name, data = block.split("\n", 1)
        result.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return result


@pytest.fixture
def root(tmp_path):
    (tmp_path / "gallery" / "images").mkdir(parents=True)
    (tmp_path / "results").mkdir()
    (tmp_path / "gallery" / "images" / "a.png").write_bytes(photo())
    (tmp_path / "gallery" / "gallery.json").write_text('{"created": "x", "items": [{"id": "a"}]}')
    (tmp_path / "results" / "summary.json").write_text('{"test_images": 3}')
    (tmp_path / "secret.txt").write_text("secret")
    return tmp_path


def test_page_and_assets_come_from_this_server(root):
    client = client_for(root)
    page = client.get("/")
    assert page.status_code == 200
    assert "<!doctype html>" in page.text.lower()
    assert "https://" not in page.text.split("<body")[0]
    assert client.get("/static/js/main.js").headers["content-type"].startswith("text/javascript")
    policy = page.headers["content-security-policy"]
    assert "default-src 'self'" in policy


def test_status_reports_what_is_missing(root):
    assert client_for(root).get("/api/status").json() == {
        "ready": True,
        "reason": None,
        "busy": False,
    }
    missing = client_for(root, ready=False, reason="weights").get("/api/status").json()
    assert missing == {"ready": False, "reason": "weights", "busy": False}


def test_status_without_the_model_module(root, monkeypatch):
    monkeypatch.setattr(server, "_model_module", lambda: (_ for _ in ()).throw(ImportError()))
    status = TestClient(create_app(root), base_url=ADDRESS).get("/api/status").json()
    assert status["ready"] is False
    assert status["reason"] == "packages"


def test_gallery_and_results_are_read_from_disk(root):
    client = client_for(root)
    assert client.get("/api/gallery").json()["items"] == [{"id": "a"}]
    assert client.get("/gallery/images/a.png").status_code == 200
    assert client.get("/api/results").json() == {"test_images": 3}


def test_missing_files_are_a_normal_state(tmp_path):
    client = client_for(tmp_path)
    assert client.get("/api/gallery").json() == {"items": []}
    assert client.get("/api/results").json() == {"available": False}
    assert client.get("/gallery/images/a.png").status_code == 404


def test_a_half_written_file_is_not_an_error_page(root):
    (root / "results" / "summary.json").write_text('{"test_im')
    assert client_for(root).get("/api/results").json() == {"available": False}


@pytest.mark.parametrize(
    "path", ["../../secret.txt", "..%2F..%2Fsecret.txt", "%2e%2e/gallery.json"]
)
def test_images_cannot_reach_outside_their_folder(root, path):
    response = client_for(root).get(f"/gallery/images/{path}")
    assert response.status_code == 404
    assert "secret" not in response.text


def test_inspect_streams_text_then_the_checked_report(root):
    reporter = FakeReporter([GOOD[:20], GOOD[20:]])
    response = inspect(client_for(root, reporter), system="base")
    assert response.headers["content-type"].startswith("text/event-stream")
    received = events(response.text)
    assert [name for name, _ in received] == ["text", "text", "done"]
    assert "".join(data["text"] for name, data in received if name == "text") == GOOD
    done = received[-1][1]
    assert done["valid"] is True
    assert done["error"] is None
    assert done["raw"] == GOOD
    assert done["report"] == REPORT
    assert done["seconds"] >= 0
    assert reporter.calls == [((60, 40), "RGB", "base")]


def test_an_invalid_answer_is_a_result_not_a_failure(root):
    received = events(inspect(client_for(root, FakeReporter(["The board ", "is fine."]))).text)
    name, done = received[-1]
    assert name == "done"
    assert done["valid"] is False
    assert done["report"] is None
    assert done["error"].startswith("not JSON")


def test_a_crash_is_reported_without_details_and_frees_the_model(root):
    class Broken:
        def stream(self, image, system):
            yield "a"
            raise RuntimeError("/private/path")

    client = client_for(root, Broken())
    response = inspect(client)
    assert events(response.text)[-1] == ("failed", {"reason": "failed"})
    assert "/private" not in response.text
    assert client.get("/api/status").json()["busy"] is False


def test_the_model_is_loaded_once(root):
    loads = []

    def factory():
        loads.append(1)
        return FakeReporter([GOOD])

    ready = {"ready": True, "reason": None}
    app = create_app(root, reporter_factory=factory, availability=lambda: ready)
    client = TestClient(app, base_url=ADDRESS)
    inspect(client)
    inspect(client)
    assert loads == [1]


def png_claiming(width, height):
    """A tiny PNG file whose header promises a huge picture."""

    def chunk(name, body):
        return (
            struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    pixels = zlib.compress(b"\0" * 100)
    return (
        b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")
    )


@pytest.mark.parametrize(
    ("data", "status", "code"),
    [
        (b"not a photo", 415, "unsupported_type"),
        (photo(kind="GIF", mode="P"), 415, "unsupported_type"),
        (b"", 400, "missing_photo"),
        (b"\xff" * (10 * 1024 * 1024 + 1), 413, "too_large"),
        (png_claiming(50_000, 50_000), 413, "too_many_pixels"),
        (png_claiming(6001, 10), 413, "too_many_pixels"),
        (photo(size=(300, 300))[:-60], 400, "unreadable"),
    ],
)
def test_bad_uploads_get_a_stable_code(root, data, status, code):
    response = inspect(client_for(root), data=data)
    assert response.status_code == status
    assert response.json() == {"code": code}


def test_missing_fields_get_a_stable_code(root):
    client = client_for(root)
    assert client.post("/api/inspect", data={"system": "tuned"}).json() == {"code": "missing_photo"}
    response = inspect(client, system="other")
    assert response.status_code == 400
    assert response.json() == {"code": "bad_system"}


def test_jpeg_and_webp_are_accepted_whatever_the_name_says(root):
    client = client_for(root)
    for kind in ("JPEG", "WEBP"):
        assert (
            inspect(client, data=photo(kind=kind), name="x.bin", kind="application/x").status_code
            == 200
        )


def test_without_the_model_inspect_says_not_ready(root):
    response = inspect(client_for(root, ready=False, reason="adapter"))
    assert response.status_code == 503
    assert response.json() == {"code": "not_ready", "reason": "adapter"}


def test_a_second_request_is_told_the_model_is_busy(root):
    started, finish = threading.Event(), threading.Event()

    class Slow:
        def stream(self, image, system):
            started.set()
            yield "a"
            finish.wait(5)
            yield "b"

    client = client_for(root, Slow())
    first = threading.Thread(target=inspect, args=(client,))
    first.start()
    assert started.wait(5)
    second = inspect(client)
    assert client.get("/api/status").json()["busy"] is True
    finish.set()
    first.join(5)
    assert second.status_code == 409
    assert second.json() == {"code": "busy"}
    assert inspect(client).status_code == 200


def test_a_reader_who_leaves_stops_the_generation(root):
    written = []
    allow = threading.Event()

    class Endless:
        def stream(self, image, system):
            for index in range(10_000):
                written.append(index)
                yield "x"
                allow.wait(0.002)

    app = create_app(
        root,
        reporter_factory=Endless,
        availability=lambda: {"ready": True, "reason": None},
    )
    job = app.state.worker.start(Image.new("RGB", (8, 8)), "tuned")

    async def read_two_and_leave():
        stream = job.events()
        await anext(stream)
        await anext(stream)
        await stream.aclose()

    asyncio.run(read_two_and_leave())
    job.future.result(timeout=5)
    assert len(written) < 1000
    assert app.state.worker.busy is False


def test_only_this_computer_can_reach_the_server(root, monkeypatch):
    seen = {}
    monkeypatch.setattr(server.uvicorn, "run", lambda app, **options: seen.update(options))
    server.main(["--port", "9001", "--root", str(root)])
    assert seen["host"] == "127.0.0.1"
    assert seen["port"] == 9001


def test_requests_for_another_host_name_are_refused(root):
    response = client_for(root).get("/api/status", headers={"host": "evil.example"})
    assert response.status_code == 400


def test_another_site_cannot_start_the_model(root):
    files = {"photo": ("a.png", photo(), "image/png")}
    headers = {"origin": "https://evil.example"}
    response = client_for(root).post("/api/inspect", files=files, headers=headers)
    assert response.status_code == 403
