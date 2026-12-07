"""Raster -> layered SVG conversion for the JunLuo hand-drawn asset set.

Uses vtracer (colour mode, spline fitting) so the crayon silhouettes survive as
vector shapes. Output keeps the transparent canvas and is normalised to a
square viewBox so callers can render at any size.

Usage:
  python tools/vectorize.py --dry-run            # list what would be converted
  python tools/vectorize.py                      # convert everything
  python tools/vectorize.py --only icon-memory   # convert one asset (substring)
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import vtracer
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_DIRS = [ROOT / "assets" / "images", ROOT / "assets" / "voice-call"]
OUT_DIR = ROOT / "assets" / "vector"

# Tuned for soft line art: keep small specks (eyes, blush) but drop stray dots.
TRACE_OPTS = dict(
    clustering="color-cluster",
    hierarchical="stacked",
    mode="spline",
    filter_speckle=2,
    color_precision=6,
    layer_difference=16,
    corner_threshold=60,
    length_threshold=3.0,
    max_iterations=10,
    splice_threshold=45,
    path_precision=2,
)


def iter_sources():
    for base in SRC_DIRS:
        if not base.exists():
            continue
        for path in sorted(base.rglob("*.png")):
            yield path


def trim_alpha(im: Image.Image) -> Image.Image:
    """Crop fully transparent borders so the vector shape fills the viewBox."""
    if im.mode != "RGBA":
        im = im.convert("RGBA")
    bbox = im.getchannel("A").getbbox()
    return im.crop(bbox) if bbox else im


def normalise_svg(svg: str, size: int) -> str:
    """Force a square viewBox and strip fixed width/height attributes."""
    svg = re.sub(r'\swidth="[^"]*"', "", svg, count=1)
    svg = re.sub(r'\sheight="[^"]*"', "", svg, count=1)
    if "viewBox=" in svg:
        svg = re.sub(r'viewBox="[^"]*"', f'viewBox="0 0 {size} {size}"', svg, count=1)
    else:
        svg = svg.replace("<svg", f'<svg viewBox="0 0 {size} {size}"', 1)
    return svg.replace("\r\n", "\n")


def convert(path: Path) -> dict:
    rel = path.relative_to(ROOT / "assets")
    out = OUT_DIR / rel.with_suffix(".svg")
    out.parent.mkdir(parents=True, exist_ok=True)

    im = trim_alpha(Image.open(path))
    # Pad to square so every pose shares one viewBox and can be swapped safely.
    side = max(im.size)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(im, ((side - im.width) // 2, (side - im.height) // 2))

    tmp = out.with_suffix(".tmp.png")
    canvas.save(tmp)
    try:
        vtracer.convert_file(str(tmp), str(out), config=vtracer.Config(**TRACE_OPTS))
    finally:
        tmp.unlink(missing_ok=True)

    svg = normalise_svg(out.read_text(encoding="utf-8"), side)
    out.write_text(svg, encoding="utf-8")

    return {
        "source": str(path.relative_to(ROOT)),
        "svg": str(out.relative_to(ROOT)),
        "viewBox": f"0 0 {side} {side}",
        "paths": svg.count("<path"),
        "bytes": out.stat().st_size,
        "png_bytes": path.stat().st_size,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", default=None, help="substring filter on the file stem")
    args = ap.parse_args()

    sources = [p for p in iter_sources() if not args.only or args.only in p.stem]
    if args.dry_run:
        for p in sources:
            print(p.relative_to(ROOT))
        print(f"{len(sources)} assets")
        return 0

    results, failures = [], []
    for p in sources:
        try:
            results.append(convert(p))
            print(f"ok   {p.stem:34s} paths={results[-1]['paths']:4d} "
                  f"{results[-1]['bytes'] // 1024:4d}KB")
        except Exception as exc:  # keep going, report at the end
            failures.append({"source": str(p), "error": str(exc)})
            print(f"FAIL {p.stem}: {exc}", file=sys.stderr)

    report = OUT_DIR / "report.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps({"results": results, "failures": failures}, indent=2), encoding="utf-8")

    total_svg = sum(r["bytes"] for r in results)
    total_png = sum(r["png_bytes"] for r in results)
    print(f"\n{len(results)} converted, {len(failures)} failed")
    print(f"svg total {total_svg / 1024:.0f} KB vs png {total_png / 1024:.0f} KB")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
