"""The object finder: where the defects are and which of the nine types each one is.

A small FCOS detector (torchvision) on a ResNet-18 backbone, trained here from random weights
on the training split only. Boxes are [x1, y1, x2, y2] in the pixels of the photo passed in.
"""

from __future__ import annotations

import os

# Box clean-up (non-maximum suppression) has no Apple GPU version; let it run on the processor.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

from pathlib import Path

import numpy as np
import torch
from PIL import Image
from torch import nn
from torchvision.models.detection import FCOS
from torchvision.models.detection.backbone_utils import resnet_fpn_backbone
from torchvision.ops import nms
from torchvision.ops.feature_pyramid_network import LastLevelP6P7

from pcbreport.schema import DEFECT_TYPES, MAX_DEFECTS, check_report, region_of
from pcbreport.targets import _describe, _reading_order, percent_box

ROOT = Path(__file__).resolve().parents[2]
WEIGHTS = ROOT / "models" / "detector" / "detector.pt"
SETTINGS = ROOT / "results" / "detector_settings.json"
TYPES = list(DEFECT_TYPES)
SIZE = 384  # every photo is resized to SIZE x SIZE before the detector sees it
SAME_PLACE = 0.6  # two boxes overlapping this much are one defect, whatever their types


def build(size: int = SIZE) -> FCOS:
    backbone = resnet_fpn_backbone(
        backbone_name="resnet18",
        weights=None,
        norm_layer=nn.BatchNorm2d,
        trainable_layers=5,
        returned_layers=[2, 3, 4],
        extra_blocks=LastLevelP6P7(256, 256),
    )
    return FCOS(
        backbone,
        num_classes=len(TYPES),
        min_size=size,
        max_size=size,
        score_thresh=0.01,
        nms_thresh=0.5,
        detections_per_img=100,
    )


def device() -> str:
    return "mps" if torch.backends.mps.is_available() else "cpu"


def to_tensor(image: Image.Image) -> torch.Tensor:
    pixels = np.asarray(image.convert("RGB"), dtype=np.float32) / 255.0
    return torch.from_numpy(pixels.copy()).permute(2, 0, 1)


class Finder:
    def __init__(self, model: nn.Module, where: str | None = None) -> None:
        self.where = where or device()
        self.model = model.to(self.where).eval()

    @classmethod
    def load(cls, weights: Path = WEIGHTS, where: str | None = None) -> Finder:
        state = torch.load(weights, map_location="cpu", weights_only=True)
        model = build(state["size"])
        model.load_state_dict(
            {k: v.float() if v.is_floating_point() else v for k, v in state["model"].items()}
        )
        return cls(model, where)

    @torch.inference_mode()
    def find(self, images: list[Image.Image]) -> list[list[dict]]:
        """Every candidate for each photo, best first: {type, box, score}."""
        out = self.model([to_tensor(image).to(self.where) for image in images])
        results = []
        for found in out:
            boxes = found["boxes"].float().cpu().tolist()
            results.append(
                [
                    {"type": TYPES[label], "box": box, "score": score}
                    for box, label, score in zip(
                        boxes, found["labels"].tolist(), found["scores"].tolist(), strict=True
                    )
                ]
            )
        return results


def keep(candidates: list[dict], threshold: float, limit: int | None = MAX_DEFECTS) -> list[dict]:
    """The candidates worth reporting: sure enough, one per place, at most `limit`."""
    strong = [c for c in candidates if c["score"] >= threshold]
    if not strong:
        return []
    order = nms(
        torch.tensor([c["box"] for c in strong], dtype=torch.float32),
        torch.tensor([c["score"] for c in strong], dtype=torch.float32),
        SAME_PLACE,
    ).tolist()
    return [strong[i] for i in order][:limit]


def report_from(found: list[dict], width: int, height: int) -> dict | None:
    """The same report format the language model writes, or None when nothing was found."""
    frame = [0, 0, width, height]
    items = []
    for item in found[:MAX_DEFECTS]:
        box = percent_box(item["box"], frame)
        items.append(
            {
                "type": item["type"],
                "region": region_of(box),
                "box": box,
                "description": _describe(item["type"], box),
            }
        )
    if not items:
        return None
    return check_report({"defects": sorted(items, key=_reading_order)})
