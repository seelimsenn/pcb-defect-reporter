"""Build static/fonts/*.woff2: only the letters this page needs, served by the page itself.

    uv run --with fonttools --with brotli python -m pcbreport.app.tools.build_fonts \
        --source-sans DIR --jetbrains-mono DIR

Both families are under the SIL Open Font License. It asks that changed copies of Source Sans do
not carry the reserved name "Source", so the shortened copy is called "Report Sans".
"""

from __future__ import annotations

import argparse
from pathlib import Path

FONTS = Path(__file__).resolve().parents[1] / "static" / "fonts"
UNICODES = [
    *range(0x20, 0x7F),  # basic Latin
    *range(0xA0, 0x180),  # Latin-1 and Latin Extended-A: covers Turkish
    *(0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026, 0x2192, 0x2212),
]
FEATURES = ["kern", "liga", "locl", "mark", "mkmk", "ccmp", "tnum", "lnum", "pnum", "zero"]


def subset(source: Path, target: Path, family: str, style: str) -> None:
    from fontTools import subset as tool
    from fontTools.ttLib import TTFont

    font = TTFont(source)
    options = tool.Options(layout_features=FEATURES, name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14])
    cutter = tool.Subsetter(options)
    cutter.populate(unicodes=UNICODES)
    cutter.subset(font)
    names = {1: family, 2: style, 3: f"{family} {style} subset", 4: f"{family} {style}"}
    names[6] = f"{family}-{style}".replace(" ", "")
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID]
    font.flavor = "woff2"
    font.save(target)
    print(target.name, target.stat().st_size, "bytes")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source-sans", type=Path, required=True)
    parser.add_argument("--jetbrains-mono", type=Path, required=True)
    args = parser.parse_args()
    for style in ("Light", "Regular", "Semibold"):
        source = args.source_sans / f"SourceSansPro-{style}.ttf"
        subset(source, FONTS / f"report-sans-{style.lower()}.woff2", "Report Sans", style)
    mono = args.jetbrains_mono / "JetBrainsMono-Regular.ttf"
    subset(mono, FONTS / "jetbrains-mono-regular.woff2", "JetBrains Mono", "Regular")


if __name__ == "__main__":
    main()
