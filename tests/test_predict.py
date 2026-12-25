import pytest

from pcbreport.predict import check_stamp, stamp


def test_answers_of_another_model_are_not_reused(tmp_path):
    adapter = tmp_path / "adapter"
    adapter.mkdir()
    (adapter / "adapters.safetensors").write_bytes(b"first")
    out = tmp_path / "val_tuned.jsonl"
    check_stamp(out, stamp("tuned", adapter, 512))
    out.write_text("{}\n")
    check_stamp(out, stamp("tuned", adapter, 512))
    with pytest.raises(SystemExit, match="other settings"):
        check_stamp(out, stamp("tuned", adapter, 1024))
    (adapter / "adapters.safetensors").write_bytes(b"second")
    with pytest.raises(SystemExit, match="other settings"):
        check_stamp(out, stamp("tuned", adapter, 512))


def test_answers_without_a_record_of_their_model_are_refused(tmp_path):
    out = tmp_path / "val_base.jsonl"
    out.write_text("{}\n")
    with pytest.raises(SystemExit, match="other settings"):
        check_stamp(out, stamp("base", None, 512))
