#!/usr/bin/env python3
"""Build the bundled Xiaolai subset.

The full font is a 21 MB CJK handwriting face; the app only ships UI strings and
user chat text. The subset keeps GB2312 + Latin + punctuation + every character
that appears in the repository's text sources. Unknown characters fall back to
the platform font, so chat is not limited to the subset.

Usage (from app/):
    python scripts/subset-font.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

APP = Path(__file__).resolve().parent.parent
SOURCE = APP / "assets" / "fonts" / "Xiaolai-Regular.ttf"
OUTPUT = APP / "assets" / "fonts" / "Xiaolai-Subset.ttf"
REPORT = APP / "assets" / "fonts" / "Xiaolai-Subset.report.json"


def gb2312_chars() -> set[str]:
    chars: set[str] = set()
    for high in range(0xA1, 0xF8):
        for low in range(0xA1, 0xFF):
            try:
                chars.add(bytes((high, low)).decode("gb2312"))
            except UnicodeDecodeError:
                pass
    return chars


def repository_chars() -> set[str]:
    chars: set[str] = set()
    suffixes = {".ts", ".tsx", ".js", ".cjs", ".json", ".md", ".xml", ".kt", ".java", ".gradle", ".properties"}
    for path in (APP / "src").rglob("*"):
        if path.is_file() and path.suffix in suffixes:
            chars.update(path.read_text("utf-8", errors="ignore"))
    for name in ("App.tsx", "index.ts", "app.json"):
        path = APP / name
        if path.is_file():
            chars.update(path.read_text("utf-8", errors="ignore"))
    return chars


def main() -> int:
    if not SOURCE.is_file():
        print(f"missing source font: {SOURCE}", file=sys.stderr)
        return 1
    chars = set(chr(cp) for cp in range(0x20, 0x7F))
    chars |= {chr(cp) for cp in range(0xFF01, 0xFF5F)}
    chars |= gb2312_chars()
    chars |= repository_chars()
    chars |= set("，。！？；：、“”‘’（）【】《》〈〉…—·～￥·•×÷±°′″№℃℉←→↑↓↔⇒√∞≈≠≤≥■□●○◆◇★☆♥♡✓✔✕✖")
    text = "".join(sorted(chars))

    options = subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.name_legacy = True
    options.name_languages = ["*"]
    options.notdef_glyph = True
    options.notdef_outline = True
    options.recommended_glyphs = True
    options.symbol_cmap = True
    options.legacy_cmap = True
    options.glyph_names = True
    options.drop_tables = []
    options.passthrough_tables = False

    font = TTFont(SOURCE)
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    font.save(OUTPUT)

    check = TTFont(OUTPUT)
    source_font = TTFont(SOURCE)
    source_cmap = source_font.getBestCmap() or {}
    output_cmap = check.getBestCmap() or {}
    # Characters absent from the source font are expected to fall back to the
    # platform font (emoji, rare scripts). Only subset regressions are failures.
    expected = [ch for ch in chars if ord(ch) in source_cmap]
    missing = [ch for ch in expected if ord(ch) not in output_cmap and not ch.isspace()]
    source_missing = [ch for ch in chars if ord(ch) not in source_cmap and not ch.isspace()]
    report = {
        "source": SOURCE.name,
        "output": OUTPUT.name,
        "requestedCharacters": len(chars),
        "sourceCoveredCharacters": len(expected),
        "glyphs": len(check.getGlyphOrder()),
        "missingCharacters": len(missing),
        "missingSample": missing[:40],
        "fallbackCharacters": len(source_missing),
        "fallbackSample": source_missing[:20],
        "sourceBytes": SOURCE.stat().st_size,
        "outputBytes": OUTPUT.stat().st_size,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0 if not missing else 2


if __name__ == "__main__":
    raise SystemExit(main())
