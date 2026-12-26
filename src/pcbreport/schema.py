"""The report format: the only contract shared by the data, the model and the web page."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from jsonschema import Draft202012Validator


@dataclass(frozen=True)
class DefectType:
    code: str  # abbreviation used in the DsPCBSD+ labels
    name: str
    looks_like: str  # visual description only: no cause, no severity


DEFECT_TYPES: dict[str, DefectType] = {
    "short": DefectType("SH", "Short", "copper bridge joining two conductors"),
    "spur": DefectType("SP", "Spur", "copper protrusion on the edge of a conductor"),
    "spurious_copper": DefectType("SC", "Spurious copper", "stray patch of copper residue"),
    "open": DefectType("OP", "Open", "break that interrupts a conductor"),
    "mouse_bite": DefectType("MB", "Mouse bite", "notch in the edge of a conductor"),
    "hole_breakout": DefectType("HB", "Hole breakout", "hole shifted to the edge of its pad"),
    "conductor_scratch": DefectType("CS", "Conductor scratch", "scratch marks on a conductor"),
    "conductor_foreign_object": DefectType(
        "CFO", "Conductor foreign object", "foreign material or stain on a conductor"
    ),
    "base_material_foreign_object": DefectType(
        "BMFO", "Base material foreign object", "foreign material or stain on the base material"
    ),
}

REGIONS: tuple[str, ...] = (
    "top left",
    "top center",
    "top right",
    "middle left",
    "center",
    "middle right",
    "bottom left",
    "bottom center",
    "bottom right",
)

MAX_DEFECTS = 4

REPORT_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "PCB defect report",
    "type": "object",
    "additionalProperties": False,
    "required": ["defects"],
    "properties": {
        "defects": {
            "type": "array",
            "minItems": 1,
            "maxItems": MAX_DEFECTS,
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["type", "region", "box", "description"],
                "properties": {
                    "type": {"enum": list(DEFECT_TYPES)},
                    "region": {"enum": list(REGIONS)},
                    "box": {
                        "description": "x1, y1, x2, y2 as percent of image width and height",
                        "type": "array",
                        "items": {"type": "integer", "minimum": 0, "maximum": 100},
                        "minItems": 4,
                        "maxItems": 4,
                    },
                    "description": {"type": "string", "minLength": 1, "maxLength": 200},
                },
            },
        }
    },
}

_VALIDATOR = Draft202012Validator(REPORT_SCHEMA)


class ReportError(ValueError):
    """The text is not exactly one valid report."""


def _no_duplicates(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ReportError("a key appears twice")
    return result


def check_shape(report: Any) -> dict[str, Any]:
    """Check what the JSON schema can say; it cannot say that a box must have an area."""
    problem = next(iter(_VALIDATOR.iter_errors(report)), None)
    if problem is not None:
        where = ".".join(str(p) for p in problem.absolute_path) or "report"
        raise ReportError(f"{where}: {problem.message}")
    return report


def check_report(report: Any) -> dict[str, Any]:
    """Return the report unchanged, or raise ReportError saying what is wrong."""
    check_shape(report)
    for index, item in enumerate(report["defects"]):
        x1, y1, x2, y2 = item["box"]
        if any(type(value) is not int for value in item["box"]):
            raise ReportError(f"defects.{index}.box: values must be written as integers")
        if x2 <= x1 or y2 <= y1:
            raise ReportError(f"defects.{index}.box: the box has no area")
    return report


def parse_report(text: str) -> dict[str, Any]:
    """Strict reading: the whole text must be one valid report, with nothing around it."""
    try:
        report = json.loads(text, object_pairs_hook=_no_duplicates)
    except json.JSONDecodeError as error:
        raise ReportError(f"not JSON: {error.msg} at character {error.pos}") from error
    return check_report(report)


def dump_report(report: dict[str, Any]) -> str:
    """The exact text the model is trained to write."""
    return json.dumps(check_report(report), ensure_ascii=False)


def region_of(box: list[int] | tuple[float, ...]) -> str:
    """Name of the 3x3 grid cell that holds the centre of a percent box."""
    x1, y1, x2, y2 = box
    column = min(2, int((x1 + x2) / 2 / 100 * 3))
    row = min(2, int((y1 + y2) / 2 / 100 * 3))
    return REGIONS[row * 3 + column]
