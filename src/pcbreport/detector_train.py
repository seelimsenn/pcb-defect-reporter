"""Train the object finder: python -m pcbreport.detector_train [--max-minutes 30]

It can be stopped at any time and started again with the same command; it continues where it
left off. Progress is checked on the validation split, never on the test split.
"""

from __future__ import annotations

import argparse
import copy
import faulthandler
import json
import math
import time
from pathlib import Path

import torch
from torch.utils.data import DataLoader

from pcbreport.detector import SIZE, WEIGHTS, Finder, build, device
from pcbreport.detector_data import Batches, TrainingPhotos, split_records, together
from pcbreport.detector_eval import measure_map

SEED = 2026
STALL_SECONDS = 600  # a run that makes no step for this long ends itself and frees the machine


def learning_rate(step: int, total: int, peak: float, warmup: int) -> float:
    if step < warmup:
        return peak * (step + 1) / warmup
    done = (step - warmup) / max(1, total - warmup)
    return peak * (0.01 + 0.99 * 0.5 * (1 + math.cos(math.pi * min(1.0, done))))


def export(model: torch.nn.Module, path: Path) -> None:
    """The small file the page loads: the weights at half precision and the photo size."""
    path.parent.mkdir(parents=True, exist_ok=True)
    state = {
        k: v.half().cpu() if v.is_floating_point() else v.cpu()
        for k, v in model.state_dict().items()
    }
    torch.save({"model": state, "size": SIZE}, path)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--out", type=Path, default=Path("runs/detector"))
    parser.add_argument("--log", type=Path, default=Path("results/logs/detector_training.jsonl"))
    parser.add_argument("--export", type=Path, default=WEIGHTS)
    parser.add_argument("--steps", type=int, default=12000)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--lr", type=float, default=5e-4)
    parser.add_argument("--warmup", type=int, default=500)
    parser.add_argument("--eval-every", type=int, default=1500)
    parser.add_argument("--save-every", type=int, default=200)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--max-minutes", type=float, default=None)
    args = parser.parse_args(argv)

    torch.manual_seed(SEED)
    where = device()
    train, val = split_records("train", args.data), split_records("val", args.data)
    model = build().to(where)
    average = copy.deepcopy(model).eval()
    decay = [p for p in model.parameters() if p.ndim > 1]
    plain = [p for p in model.parameters() if p.ndim <= 1]
    optimizer = torch.optim.AdamW(
        [{"params": decay, "weight_decay": 0.05}, {"params": plain, "weight_decay": 0.0}],
        lr=args.lr,
    )
    # Half precision makes a step about 2.4 times faster on Apple's GPU.
    scaler = torch.amp.GradScaler(where, enabled=where != "cpu")
    args.out.mkdir(parents=True, exist_ok=True)
    args.log.parent.mkdir(parents=True, exist_ok=True)
    last, best_file = args.out / "last.pt", args.out / "best.pt"
    step, best = 0, -1.0
    if last.exists():
        state = torch.load(last, map_location="cpu", weights_only=True)
        model.load_state_dict(state["model"])
        average.load_state_dict(state["average"])
        optimizer.load_state_dict(state["optimizer"])
        scaler.load_state_dict(state["scaler"])
        step, best = state["step"], state["best"]
        print(f"continuing from step {step}", flush=True)
    if step >= args.steps:
        print(f"already trained for {step} steps", flush=True)
        return

    def log(**entry) -> None:
        with open(args.log, "a", encoding="utf-8") as lines:
            lines.write(json.dumps({"step": step, **entry}) + "\n")
        print(json.dumps({"step": step, **entry}), flush=True)

    def save() -> None:
        partial = last.with_suffix(".tmp")
        torch.save(
            {
                "model": model.state_dict(),
                "average": average.state_dict(),
                "optimizer": optimizer.state_dict(),
                "scaler": scaler.state_dict(),
                "step": step,
                "best": best,
            },
            partial,
        )
        partial.replace(last)

    if step == 0:
        log(
            settings={
                "photos": len(train),
                "val_photos": len(val),
                "size": SIZE,
                "seed": SEED,
                **{k: getattr(args, k) for k in ("steps", "batch", "lr", "warmup")},
            }
        )
    loader = DataLoader(
        TrainingPhotos(train, args.data, SEED),
        batch_sampler=Batches(len(train), args.batch, step, args.steps, SEED),
        num_workers=args.workers,
        collate_fn=together,
        persistent_workers=args.workers > 0,
    )
    started = window_started = time.perf_counter()
    losses: list[float] = []
    model.train()
    faulthandler.dump_traceback_later(STALL_SECONDS, exit=True)
    for images, targets in loader:
        for group in optimizer.param_groups:
            group["lr"] = learning_rate(step, args.steps, args.lr, args.warmup)
        images = [image.to(where) for image in images]
        targets = [{k: v.to(where) for k, v in target.items()} for target in targets]
        with torch.autocast(where, dtype=torch.float16, enabled=where != "cpu"):
            loss = sum(model(images, targets).values())
        if not torch.isfinite(loss):
            raise RuntimeError(f"the loss became {loss.item()} at step {step}")
        optimizer.zero_grad(set_to_none=True)
        scaler.scale(loss).backward()
        scaler.unscale_(optimizer)
        torch.nn.utils.clip_grad_norm_(model.parameters(), 10.0)
        scaler.step(optimizer)
        scaler.update()
        step += 1
        faulthandler.dump_traceback_later(STALL_SECONDS, exit=True)  # progress: start over
        keep = min(0.998, step / (step + 10))
        with torch.no_grad():
            new = model.state_dict()
            for name, value in average.state_dict().items():
                if value.is_floating_point():
                    value.mul_(keep).add_(new[name], alpha=1 - keep)
                else:
                    value.copy_(new[name])
        losses.append(loss.item())
        if step % 100 == 0:
            now = time.perf_counter()
            log(
                loss=round(sum(losses) / len(losses), 4),
                lr=optimizer.param_groups[0]["lr"],
                seconds_per_step=round((now - window_started) / len(losses), 3),
            )
            losses, window_started = [], now
        out_of_time = (
            args.max_minutes is not None and time.perf_counter() - started > 60 * args.max_minutes
        )
        if step % args.eval_every == 0 or step == args.steps:
            result = measure_map(Finder(average, where), val, args.data)
            log(
                val_map50=round(result["map50"], 4),
                val_per_type={k: round(v, 4) for k, v in result["per_type"].items()},
            )
            if result["map50"] > best:
                best = result["map50"]
                export(average, best_file)
            model.train()
            window_started = time.perf_counter()
        if step % args.save_every == 0 or step == args.steps or out_of_time:
            save()
        if out_of_time and step < args.steps:
            print(f"paused at step {step} of {args.steps}; run the same command to go on")
            return

    args.export.parent.mkdir(parents=True, exist_ok=True)
    args.export.write_bytes(best_file.read_bytes())
    print(f"done: {step} steps, best validation mAP50 {best:.4f}, weights in {args.export}")


if __name__ == "__main__":
    main()
