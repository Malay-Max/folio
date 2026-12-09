#!/usr/bin/env python3
"""
Extract named visual regions (maps, diagrams, illustrations) from a scanned PDF
using normalized bounding boxes [ymin, xmin, ymax, xmax] on a 0-1000 scale.

Usage:
    python scripts/extract_pdf_figures.py \
        --pdf "path/to/book.pdf" \
        --manifest "path/to/manifest.json" \
        --out "path/to/assets" \
        --dpi 300
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

import pymupdf
from PIL import Image


def clamp_norm(val: float) -> float:
    return max(0.0, min(1000.0, float(val)))


def extract_figures(
    pdf_path: str,
    manifest_path: str,
    out_dir: str,
    dpi: int = 200,
    pad_px: int = 6,
    max_colors: int = 128,
) -> list[dict]:
    with open(manifest_path, encoding="utf-8") as f:
        manifest = json.load(f)

    items = manifest["figures"] if isinstance(manifest, dict) else manifest
    os.makedirs(out_dir, exist_ok=True)

    doc = pymupdf.open(pdf_path)
    page_cache: dict[int, Image.Image] = {}
    results: list[dict] = []

    for entry in items:
        page_num = int(entry["page"])  # 1-based
        name = entry["name"]
        bbox = entry["bbox"]  # [ymin, xmin, ymax, xmax] on 0..1000 scale

        if page_num < 1 or page_num > len(doc):
            raise ValueError(f"Page {page_num} out of range (1..{len(doc)}) for {name}")

        if page_num not in page_cache:
            pix = doc[page_num - 1].get_pixmap(dpi=dpi)
            page_cache[page_num] = Image.frombytes(
                "RGB", [pix.width, pix.height], pix.samples
            )

        img = page_cache[page_num]
        w, h = img.size

        ymin, xmin, ymax, xmax = [clamp_norm(v) for v in bbox]
        left = max(0, int(w * xmin / 1000.0) - pad_px)
        top = max(0, int(h * ymin / 1000.0) - pad_px)
        right = min(w, int(w * xmax / 1000.0) + pad_px)
        bottom = min(h, int(h * ymax / 1000.0) + pad_px)

        cropped = img.crop((left, top, right, bottom))
        if max_colors > 0:
            cropped = cropped.quantize(colors=max_colors, method=Image.Quantize.FASTOCTREE)
        out_path = str(Path(out_dir) / name)
        cropped.save(out_path, format="PNG", optimize=True)

        results.append(
            {
                "name": name,
                "page": page_num,
                "size": [cropped.width, cropped.height],
                "path": out_path,
            }
        )
        print(f"Saved {name} (page {page_num}, {cropped.width}x{cropped.height}px)")

    return results


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Crop and name figures from PDF using Vision bounding boxes."
    )
    parser.add_argument("--pdf", required=True, help="Input PDF path")
    parser.add_argument("--manifest", required=True, help="JSON manifest path")
    parser.add_argument("--out", required=True, help="Output assets directory")
    parser.add_argument("--dpi", type=int, default=200, help="Render DPI (default 200)")
    parser.add_argument("--pad", type=int, default=6, help="Padding in pixels")
    parser.add_argument("--max-colors", type=int, default=128, help="Quantize PNG colors (0 disables)")
    args = parser.parse_args()

    extract_figures(
        args.pdf,
        args.manifest,
        args.out,
        dpi=args.dpi,
        pad_px=args.pad,
        max_colors=args.max_colors,
    )


if __name__ == "__main__":
    main()
