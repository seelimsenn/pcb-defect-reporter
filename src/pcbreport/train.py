"""Teach the model with LoRA: the big model stays frozen, small added layers learn.

    python -m pcbreport.train --run main --max-minutes 20

Running the same command again continues from the last checkpoint. Which photo, crop and flip
is used at which step depends only on the seed and the step number, so a run that was
interrupted sees exactly the same examples as one that was not.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, fields
from functools import lru_cache
from pathlib import Path

import numpy as np

from pcbreport import rows as row_files
from pcbreport.model import ADAPTER_DIR, ROOT, embed, encode, load_model
from pcbreport.schema import dump_report

CHECK_IMAGES = 64  # validation photos looked at during training
CHECK_EVERY = 250


@dataclass(frozen=True)
class Settings:
    steps: int = 4000
    batch_size: int = 4
    learning_rate: float = 5e-4
    warmup: int = 100
    rank: int = 16
    alpha: float = 32.0
    vision: bool = False  # also add small layers to the image half of the model
    image_side: int = 512
    images: int = 0  # use only the first N training rows; 0 means all
    seed: int = 7


@lru_cache(maxsize=2)
def _order(epoch: int, size: int, seed: int) -> tuple[int, ...]:
    order = list(range(size))
    random.Random(f"order:{seed}:{epoch}").shuffle(order)
    return tuple(order)


def example_plan(number: int, size: int, seed: int) -> tuple[int, random.Random]:
    """Row index and random source of the number-th training example."""
    row = _order(number // size, size, seed)[number % size]
    return row, random.Random(f"example:{seed}:{number}")


def learning_rate(step: int, settings: Settings) -> float:
    """Straight warm-up, then a cosine fall to 5% of the top rate."""
    if step < settings.warmup:
        return settings.learning_rate * (step + 1) / settings.warmup
    progress = (step - settings.warmup) / max(1, settings.steps - settings.warmup)
    return settings.learning_rate * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * progress)))


def trim_log(path: Path, step: int) -> None:
    if path.exists():
        lines = [x for x in path.read_text().splitlines() if json.loads(x)["step"] <= step]
        path.write_text("".join(f"{x}\n" for x in lines))


def same_settings(path: Path, settings: Settings) -> None:
    """A run keeps the settings it started with."""
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(asdict(settings), indent=2) + "\n")
    elif json.loads(path.read_text()) != asdict(settings):
        raise SystemExit(f"{path} was written with other settings; use another --run name")


class Batches:
    """Turns step numbers into model inputs, a few steps ahead of the training loop."""

    def __init__(self, processor, settings: Settings, data_dir: Path) -> None:
        self.rows = row_files.load_rows("train", data_dir)[: settings.images or None]
        self.processor, self.settings, self.data_dir = processor, settings, data_dir
        self.pool = ThreadPoolExecutor(3)
        self.waiting: dict[int, object] = {}

    def example(self, number: int) -> tuple[np.ndarray, np.ndarray, list[int]]:
        index, rng = example_plan(number, len(self.rows), self.settings.seed)
        image, report = row_files.training_example(self.rows[index], rng, self.data_dir)
        return encode_example(self.processor, image, report)

    def _build(self, step: int) -> dict[str, np.ndarray]:
        size = self.settings.batch_size
        return collate([self.example(step * size + i) for i in range(size)])

    def get(self, step: int) -> dict[str, np.ndarray]:
        for ahead in range(step, min(step + 4, self.settings.steps)):
            if ahead not in self.waiting:
                self.waiting[ahead] = self.pool.submit(self._build, ahead)
        return self.waiting.pop(step).result()


def encode_example(processor, image, report) -> tuple[np.ndarray, np.ndarray, list[int]]:
    inputs = encode(processor, image)
    answer = processor.tokenizer(
        " " + dump_report(report) + "<end_of_utterance>", add_special_tokens=False
    )["input_ids"]
    return inputs["pixels"], inputs["question"], answer


def collate(examples: list[tuple[np.ndarray, np.ndarray, list[int]]]) -> dict[str, np.ndarray]:
    """Same question for everyone, answers padded on the right to a shared length."""
    longest = max(len(answer) for _, _, answer in examples)
    width = math.ceil(longest / 16) * 16
    answers = np.zeros((len(examples), width), np.int32)
    keep = np.zeros((len(examples), width), np.float32)
    for i, (_, _, answer) in enumerate(examples):
        answers[i, : len(answer)] = answer
        keep[i, : len(answer)] = 1
    return {
        "pixels": np.stack([pixels for pixels, _, _ in examples]),
        "question": np.stack([ids for _, ids, _ in examples]),
        "answer": answers,
        "keep": keep,
    }


def answer_logits(model, pixels, question, answer):
    """Scores for each answer token, skipping the costly scoring of the question."""
    import mlx.core as mx
    from mlx_vlm.models.base import create_attention_mask

    language = model.language_model
    hidden = mx.concatenate(
        [embed(model, pixels, question), language.embed_tokens(answer[:, :-1])], axis=1
    )
    mask = create_attention_mask(hidden, [None])
    for layer in language.layers:
        hidden = layer(hidden, mask, None)
    return language.lm_head(language.norm(hidden[:, question.shape[1] - 1 :]))


def loss_of(model, pixels, question, answer, keep):
    """Average surprise per answer token; the question itself is not scored."""
    import mlx.core as mx
    import mlx.nn as nn

    logits = answer_logits(model, pixels, question, answer).astype(mx.float32)
    losses = nn.losses.cross_entropy(logits, answer)
    return (losses * keep).sum() / keep.sum()


def spread(rows: list, count: int) -> list:
    """Rows taken at even distances, so a small check covers the whole split."""
    step = max(1, len(rows) // count)
    return rows[::step][:count]


def other_photo(pixels):
    """Give every answer the photo of its neighbour in the batch."""
    return np.roll(pixels, 1, axis=0)


def check_batches(processor, settings: Settings, data_dir: Path) -> list[dict[str, np.ndarray]]:
    """Fixed validation examples, the same at every check of every run."""
    rows = spread(row_files.load_rows("val", data_dir), CHECK_IMAGES)
    examples = [
        encode_example(processor, row_files.render(row, data_dir), row["report"]) for row in rows
    ]
    return [collate(examples[i : i + 4]) for i in range(0, len(examples), 4)]


def check(model, batches: list[dict[str, np.ndarray]]) -> dict[str, float]:
    """Validation loss with the right photo and with someone else's photo.

    A model that only learned the form of a report scores the same both ways. The wider the
    gap, the more of the answer comes from looking at the picture.
    """
    import mlx.core as mx

    model.eval()
    totals = {"val_loss": 0.0, "val_loss_wrong_photo": 0.0}
    for batch in batches:
        for name, pixels in zip(
            totals, (batch["pixels"], other_photo(batch["pixels"])), strict=True
        ):
            loss = loss_of(
                model,
                mx.array(pixels),
                mx.array(batch["question"]),
                mx.array(batch["answer"]),
                mx.array(batch["keep"]),
            )
            totals[name] += loss.item() / len(batches)
    model.train()
    return {name: round(value, 5) for name, value in totals.items()}


def lora_targets(model, vision: bool) -> list[str]:
    import mlx.nn as nn

    # The connector turns what the photo half sees into the language half's numbers. It sits
    # after the photo layers, so teaching it costs next to nothing.
    places = ["language_model.layers.", "connector."]
    if vision:
        places.append("vision_model.encoder.layers.")
    return sorted(
        name
        for name, module in model.named_modules()
        if isinstance(module, nn.Linear) and name.startswith(tuple(places))
    )


def save_checkpoint(folder: Path, model, optimizer, step: int, settings: Settings) -> None:
    """Write next to the old checkpoint, then swap, so a crash never leaves half a file."""
    import mlx.core as mx
    from mlx.utils import tree_flatten

    fresh, old = folder.with_name("checkpoint.new"), folder.with_name("checkpoint.old")
    shutil.rmtree(fresh, ignore_errors=True)
    fresh.mkdir(parents=True)
    mx.save_safetensors(
        str(fresh / "adapters.safetensors"), dict(tree_flatten(model.trainable_parameters()))
    )
    mx.save_safetensors(str(fresh / "optimizer.safetensors"), dict(tree_flatten(optimizer.state)))
    config = model._vlm_adapter_config | {"image_side": settings.image_side, "trained_steps": step}
    (fresh / "adapter_config.json").write_text(json.dumps(config, indent=2) + "\n")
    shutil.rmtree(old, ignore_errors=True)
    if folder.exists():
        folder.rename(old)
    fresh.rename(folder)
    shutil.rmtree(old, ignore_errors=True)


def latest_checkpoint(folder: Path) -> Path | None:
    """The newest complete checkpoint, also after a crash in the middle of a swap."""
    for candidate in (folder, folder.with_name("checkpoint.old")):
        if (candidate / "adapter_config.json").is_file():
            return candidate
    return None


def train(run_dir: Path, settings: Settings, data_dir: Path, max_minutes: float | None) -> bool:
    """Train until done or out of time. Returns True when all steps are done."""
    import mlx.core as mx
    import mlx.nn as nn
    import mlx.optimizers as optim
    from mlx.utils import tree_unflatten
    from mlx_vlm.trainer import prepare_model_for_training
    from mlx_vlm.trainer.core import grad_checkpoint

    same_settings(run_dir / "settings.json", settings)
    folder, log = run_dir / "checkpoint", run_dir / "log.jsonl"
    checkpoint = latest_checkpoint(folder)
    mx.random.seed(settings.seed)
    model, processor = load_model(image_side=settings.image_side)
    if checkpoint:
        prepare_model_for_training(model, checkpoint_path=checkpoint)
        step = json.loads((checkpoint / "adapter_config.json").read_text())["trained_steps"]
    else:
        prepare_model_for_training(
            model,
            lora_rank=settings.rank,
            lora_alpha=settings.alpha,
            target_modules=lora_targets(model, settings.vision),
        )
        step = 0
    # Recompute each layer on the way back instead of storing it: slower on paper, but without it
    # one step needs over 10 GB and a 16 GB machine starts writing memory to disk.
    grad_checkpoint(model.vision_model.encoder.layers[0])
    grad_checkpoint(model.language_model.layers[0])
    model.train()
    optimizer = optim.AdamW(learning_rate=settings.learning_rate, weight_decay=0.01)
    optimizer.init(model.trainable_parameters())
    if checkpoint:
        state = mx.load(str(checkpoint / "optimizer.safetensors"))
        optimizer.state = tree_unflatten(list(state.items()))
    trim_log(log, step)
    if step >= settings.steps:
        print("already finished")
        return True

    batches = Batches(processor, settings, data_dir)
    checks = check_batches(processor, settings, data_dir)
    value_and_grad = nn.value_and_grad(model, loss_of)
    started = mark = time.perf_counter()
    first, recent = step, []
    while step < settings.steps:
        batch = {key: mx.array(value) for key, value in batches.get(step).items()}
        optimizer.learning_rate = learning_rate(step, settings)
        loss, gradients = value_and_grad(
            model, batch["pixels"], batch["question"], batch["answer"], batch["keep"]
        )
        gradients, _ = optim.clip_grad_norm(gradients, 1.0)
        optimizer.update(model, gradients)
        mx.eval(model.trainable_parameters(), optimizer.state, loss)
        recent.append(loss.item())
        step += 1
        if step % 10 == 0 or step == settings.steps:
            now = time.perf_counter()
            line = {
                "step": step,
                "loss": round(sum(recent) / len(recent), 5),
                "learning_rate": float(optimizer.learning_rate),
                "seconds_per_step": round((now - mark) / len(recent), 3),
                "peak_gb": round(mx.get_peak_memory() / 1e9, 2),
            }
            with open(log, "a", encoding="utf-8") as out:
                out.write(json.dumps(line) + "\n")
            print(json.dumps(line), flush=True)
            recent, mark = [], now
        if step % CHECK_EVERY == 0 or step == settings.steps:
            line = {"step": step, **check(model, checks)}
            with open(log, "a", encoding="utf-8") as out:
                out.write(json.dumps(line) + "\n")
            print(json.dumps(line), flush=True)
            mark = time.perf_counter()
        out_of_time = max_minutes and time.perf_counter() - started > max_minutes * 60
        if step % 100 == 0 or step == settings.steps or out_of_time:
            save_checkpoint(folder, model, optimizer, step, settings)
        if out_of_time and step < settings.steps:
            print(f"paused at step {step} of {settings.steps} ({step - first} in this part)")
            return False
    print("finished")
    return True


def export(run_dir: Path, target: Path = ADAPTER_DIR) -> None:
    """Copy the trained layers to the place the app and the evaluation read."""
    target.mkdir(parents=True, exist_ok=True)
    for name in ("adapters.safetensors", "adapter_config.json"):
        shutil.copy2(run_dir / "checkpoint" / name, target / name)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--run", default="main")
    parser.add_argument("--max-minutes", type=float)
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    for field in fields(Settings):
        flag = "--" + field.name.replace("_", "-")
        if field.type == "bool":
            parser.add_argument(flag, action=argparse.BooleanOptionalAction, default=field.default)
        else:
            parser.add_argument(flag, type=type(field.default), default=field.default)
    args = parser.parse_args()
    settings = Settings(**{field.name: getattr(args, field.name) for field in fields(Settings)})
    run_dir = ROOT / "runs" / args.run
    if train(run_dir, settings, args.data, args.max_minutes) and args.run == "main":
        export(run_dir)
        print(f"trained layers copied to {os.path.relpath(ADAPTER_DIR, ROOT)}")


if __name__ == "__main__":
    main()
