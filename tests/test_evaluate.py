import json

import pytest

from pcbreport.evaluate import evaluate, markdown_table
from pcbreport.schema import dump_report, region_of


def report(kind, box):
    return {"defects": [{"type": kind, "region": region_of(box), "box": box, "description": "x."}]}


@pytest.fixture
def setup(tmp_path):
    truth = [report("spur", [10, 10, 20, 20]), report("open", [70, 70, 80, 80])]
    folder = tmp_path / "data" / "processed"
    folder.mkdir(parents=True)
    for split in ("train", "test"):
        lines = [json.dumps({"file_name": f"{i}.jpg", "report": r}) for i, r in enumerate(truth)]
        (folder / f"{split}.jsonl").write_text("\n".join(lines) + "\n")
    answers = tmp_path / "predictions"
    answers.mkdir()

    def save(system, raws):
        lines = [json.dumps({"file_name": f"{i}.jpg", "raw": raw}) for i, raw in enumerate(raws)]
        (answers / f"test_{system}.jsonl").write_text("\n".join(lines) + "\n")

    save("tuned", [dump_report(r) for r in truth])
    save("base", ["a spur", "```json\n" + dump_report(truth[1]) + "\n```"])
    return tmp_path, answers


def test_evaluate_scores_every_saved_system(setup):
    root, answers = setup
    result = evaluate("test", 0, root / "data", answers)
    assert result["test_images"] == 2
    assert set(result["systems"]) == {"majority", "base", "tuned"}
    assert result["systems"]["tuned"]["macro_f1"] == 1
    assert result["systems"]["base"]["valid_json"] == 0
    assert result["systems"]["base"]["forgiving"]["valid_json"] == 0.5
    assert result["systems"]["majority"]["valid_json"] == 1
    assert len(result["confusion"]["tuned"]) == 9
    assert len(result["confusion"]["tuned"][0]) == 10


def test_evaluate_refuses_an_incomplete_answer_file(setup):
    root, answers = setup
    path = answers / "test_tuned.jsonl"
    path.write_text(path.read_text().splitlines()[0] + "\n")
    with pytest.raises(SystemExit, match="missing"):
        evaluate("test", 0, root / "data", answers)


def test_table_lists_the_systems(setup):
    root, answers = setup
    table = markdown_table(evaluate("test", 0, root / "data", answers))
    assert table.count("\n") == 4
    assert "100.0%" in table
