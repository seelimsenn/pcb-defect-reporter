import io
import struct
import zlib

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from pcbreport.app import server
from pcbreport.app.server import create_app

ADDRESS = "http://127.0.0.1:8573"
FOUND = [{"type": "open", "box": [6.0, 4.0, 30.0, 20.0], "score": 0.91234}]


class FakeFinder:
    def __init__(self, found=FOUND, error=None):
        self.found, self.error = found, error
        self.seen = []

    def inspect(self, image):
        self.seen.append((image.size, image.mode))
        if self.error:
            raise self.error
        return self.found, [
            *self.found,
            {"type": "spur", "box": [0.0, 0.0, 90.0, 9.0], "score": 0.1},
        ]


def photo(size=(60, 40), kind="PNG", mode="RGB"):
    buffer = io.BytesIO()
    Image.new(mode, size).save(buffer, kind)
    return buffer.getvalue()


def client_for(root, finder=None, ready=True):
    app = create_app(
        root,
        finder_factory=lambda _: finder or FakeFinder(),
        ready=lambda _: ready,
    )
    return TestClient(app, base_url=ADDRESS)


def inspect(client, data=None, name="a.png", kind="image/png"):
    files = {"photo": (name, photo() if data is None else data, kind)}
    return client.post("/api/inspect", files=files)


@pytest.fixture
def root(tmp_path):
    (tmp_path / "examples" / "images").mkdir(parents=True)
    (tmp_path / "results").mkdir()
    (tmp_path / "examples" / "images" / "a.webp").write_bytes(photo(kind="WEBP"))
    (tmp_path / "examples" / "examples.json").write_text('{"photos": [{"id": "a"}]}')
    (tmp_path / "results" / "detector_summary.json").write_text('{"test_images": 3}')
    (tmp_path / "results" / "confidence.json").write_text(
        '{"photos": 5, "bands": [{"from": 0.48, "right": 1, "of": 2}]}'
    )
    (tmp_path / "results" / "speed.json").write_text('{"median_seconds": 0.2}')
    (tmp_path / "secret.txt").write_text("secret")
    return tmp_path


def test_page_and_assets_come_from_this_server(root):
    client = client_for(root)
    page = client.get("/")
    assert page.status_code == 200 and "<html" in page.text
    assert page.headers["Content-Security-Policy"].startswith("default-src 'self'")
    assert client.get("/static/style.css").status_code == 200
    for name in ("main", "belt", "panel", "own", "about", "shared", "rules", "text", "theme"):
        assert client.get(f"/static/js/{name}.js").status_code == 200, name
    assert "<style" not in page.text and "<script>" not in page.text  # the policy forbids inline


def test_saved_examples_and_results(root):
    client = client_for(root)
    assert client.get("/api/examples").json() == {"photos": [{"id": "a"}]}
    assert client.get("/api/results").json() == {"test_images": 3}
    assert client.get("/examples/images/a.webp").status_code == 200
    for name in ("missing.webp", "..%2F..%2Fsecret.txt", "secret.txt"):
        assert client.get(f"/examples/images/{name}").status_code == 404


def test_measured_numbers_come_from_the_results(root):
    assert client_for(root).get("/api/measured").json() == {
        "bands": [{"from": 0.48, "right": 1, "of": 2}],
        "checked": 5,
        "seconds": 0.2,
    }


def test_missing_files_give_empty_answers(tmp_path):
    client = client_for(tmp_path)
    # an empty list under the name the page reads, so that it can say what is wrong
    assert client.get("/api/examples").json() == {"photos": [], "types": []}
    (tmp_path / "examples").mkdir()
    (tmp_path / "examples" / "examples.json").write_text("{broken")
    assert client.get("/api/examples").json() == {"photos": [], "types": []}
    assert client.get("/api/results").json() == {"available": False}
    assert client.get("/api/measured").json() == {"bands": [], "checked": 0, "seconds": 0}


def test_status_says_whether_the_finder_can_run(root):
    assert client_for(root).get("/api/status").json() == {"ready": True}
    assert client_for(root, ready=False).get("/api/status").json() == {"ready": False}


def test_a_photo_comes_back_with_boxes_in_percent(root):
    finder = FakeFinder()
    answer = inspect(client_for(root, finder), photo(kind="JPEG", mode="L"), "a.jpg").json()
    assert finder.seen == [((60, 40), "RGB")]
    assert (answer["width"], answer["height"]) == (60, 40)
    assert answer["found"] == [{"type": "open", "box": [10.0, 10.0, 50.0, 50.0], "score": 0.912}]
    assert answer["proposed"] == 2
    assert answer["candidates"] == [[10.0, 10.0, 50.0, 50.0], [0.0, 0.0, 100.0, 22.5]]


def test_no_weights_means_no_live_answers(root):
    response = inspect(client_for(root, ready=False))
    assert response.status_code == 503 and response.json() == {"code": "not_ready"}


def test_a_failing_finder_gives_a_plain_message(root):
    response = inspect(client_for(root, FakeFinder(error=RuntimeError("inside detail"))))
    assert response.status_code == 500 and response.json() == {"code": "failed"}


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
        (b"", 400, "missing_photo"),
        (b"not a picture", 415, "unsupported_type"),
        (photo(kind="GIF"), 415, "unsupported_type"),
        (png_claiming(50_000, 50_000), 413, "too_many_pixels"),
        (png_claiming(6001, 10), 413, "too_many_pixels"),
        (photo()[:60], 400, "unreadable"),
    ],
)
def test_bad_files_are_refused(root, data, status, code):
    response = inspect(client_for(root), data)
    assert (response.status_code, response.json()["code"]) == (status, code)


def test_too_large_a_file_is_refused(root, monkeypatch):
    monkeypatch.setattr(server, "MAX_BYTES", 100)
    assert inspect(client_for(root), photo((200, 200))).status_code == 413


def test_other_sites_cannot_use_the_server(root):
    client = client_for(root)
    files = {"photo": ("a.png", photo(), "image/png")}
    refused = client.post("/api/inspect", files=files, headers={"origin": "https://example.com"})
    assert refused.status_code == 403
    assert client.get("/", headers={"host": "example.com"}).status_code == 400
