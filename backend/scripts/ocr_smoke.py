from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
import pymupdf as fitz
from app.config import Settings
from app.services.ocr_engine import build_engine
from app.services.pdf import (
    add_text_layer,
    extract_text_by_page,
    render_page,
    slice_pdf,
    strip_text_layer,
)
from app.splitting import parse_page_ranges


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the real OCR pipeline on selected PDF pages.")
    parser.add_argument("pdf", type=Path, help="Source PDF")
    parser.add_argument(
        "--pages",
        default=None,
        help="Pages to process, for example '1-3,100'. Defaults to the first 3 pages.",
    )
    parser.add_argument("--out", type=Path, default=Path("ocr-smoke"), help="Output directory")
    parser.add_argument("--dpi", type=int, default=300)
    parser.add_argument("--engine", choices=["ppocrv6", "mock"], default="ppocrv6")
    parser.add_argument(
        "--device",
        default=None,
        help="Paddle device: cpu (default), gpu, gpu:0 or auto.",
    )
    args = parser.parse_args()

    source = args.pdf.expanduser().resolve()
    if not source.exists():
        raise SystemExit(f"Not found: {source}")
    with fitz.open(source) as document:
        page_count = document.page_count
    pages = (
        parse_page_ranges(args.pages, page_count, field="--pages")
        if args.pages
        else list(range(1, min(3, page_count) + 1))
    )

    out = args.out.expanduser().resolve()
    out.mkdir(parents=True, exist_ok=True)
    settings = Settings(
        data_dir=out,
        frontend_dist=out / "dist",
        ocr_engine=args.engine,
        ocr_dpi=args.dpi,
    )
    if args.device:
        settings.ocr_device = args.device
    sliced = out / "source.pdf"
    stripped = out / "stripped.pdf"
    ocr_pdf = out / "ocr.pdf"
    slice_pdf(source, pages, sliced, title=source.stem, subject=f"Pages {pages}")
    print(f"Selected pages: {pages}")
    print("Stripping old text layer...")
    strategy = strip_text_layer(sliced, stripped, dpi=args.dpi)
    print(f"Stripped with: {strategy}")
    print(f"OCR device: {settings.ocr_device}")
    print("Loading OCR engine...")
    engine = build_engine(settings)
    page_data = []
    started = time.perf_counter()
    for index, page_number in enumerate(pages, start=1):
        pixmap = render_page(stripped, index, dpi=args.dpi)
        image = np.frombuffer(pixmap.samples, dtype=np.uint8)
        image = image.reshape(pixmap.height, pixmap.width, pixmap.n)[:, :, :3]
        result = engine.process(image, page_number)
        page_data.append(result.to_dict())
        print(f"Page {page_number}: {len(result.lines)} lines")
        for line in result.lines[:8]:
            print(f"  {line.score:.3f}  {line.text}")
    elapsed = time.perf_counter() - started
    print(f"OCR finished in {elapsed:.1f}s")
    print("Applying invisible text layer...")
    stats = add_text_layer(stripped, ocr_pdf, page_data, title=source.stem)
    print(f"Invisible text: {stats}")
    extracted = extract_text_by_page(ocr_pdf)
    print("Extracted text sample:")
    print("\n".join(text[:1200] for text in extracted))
    print(f"Output: {ocr_pdf}")


if __name__ == "__main__":
    main()
