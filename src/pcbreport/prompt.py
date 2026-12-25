"""The question every system gets. The same text is used before and after training."""

from pcbreport.schema import DEFECT_TYPES, MAX_DEFECTS, REGIONS

PROMPT = f"""Inspect this close-up photo of a printed circuit board and report every visible defect.
Reply with JSON only, in exactly this form:
{{"defects": [{{"type": "...", "region": "...", "box": [x1, y1, x2, y2], "description": "..."}}]}}
type: one of {", ".join(DEFECT_TYPES)}.
region: one of {", ".join(REGIONS)}.
box: whole numbers from 0 to 100, percent of the image width and height, from the top left corner.
description: one short sentence.
List 1 to {MAX_DEFECTS} defects."""
