from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import time
from pathlib import Path

import numpy as np
import pymupdf as fitz
from app.config import Settings
from app.services.ocr_engine import build_engine
from app.splitting import parse_page_ranges


def _pixmap_to_rgb(pixmap) -> np.ndarray:
    array = np.frombuffer(pixmap.samples, dtype=np.uint8)
    if pixmap.n == 3:
        return array.reshape(pixmap.height, pixmap.width, 3)
    if pixmap.n == 4:
        return array.reshape(pixmap.height, pixmap.width, 4)[:, :, :3]
    if pixmap.n == 1:
        return np.repeat(array.reshape(pixmap.height, pixmap.width, 1), 3, axis=2)
    raise RuntimeError(f"Unsupported pixmap channel count: {pixmap.n}")


def _summary(values: list[float]) -> dict[str, float]:
    return {
        "mean": round(statistics.fmean(values), 3),
        "median": round(statistics.median(values), 3),
        "min": round(min(values), 3),
        "max": round(max(values), 3),
        "total": round(sum(values), 3),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Benchmark PP-OCRv6 inference on selected PDF pages."
    )
    parser.add_argument("pdf", type=Path, help="Source PDF")
    parser.add_argument(
        "--pages",
        default="1-10",
        help="Pages to benchmark, for example '1-10' or '1,55,100'. Defaults to 1-10.",
    )
    parser.add_argument("--dpi", type=int, default=300)
    parser.add_argument(
        "--device",
        default=None,
        help="Paddle device: cpu (default), gpu, gpu:0 or auto.",
    )
    parser.add_argument(
        "--json",
        type=Path,
        default=None,
        help="Write the measurements and recognized text to this JSON file.",
    )
    args = parser.parse_args()

    source = args.pdf.expanduser().resolve()
    if not source.exists():
        raise SystemExit(f"Not found: {source}")

    with fitz.open(source) as document:
        page_count = document.page_count
        pages = parse_page_ranges(args.pages, page_count, field="--pages")

        images: list[tuple[int, np.ndarray]] = []
        raster_times: list[float] = []
        for page_number in pages:
            started = time.perf_counter()
            page = document.load_page(page_number - 1)
            pixmap = page.get_pixmap(dpi=args.dpi, alpha=False, colorspace=fitz.csRGB)
            images.append((page_number, _pixmap_to_rgb(pixmap)))
            raster_times.append(time.perf_counter() - started)

    settings = Settings(ocr_engine="ppocrv6", ocr_dpi=args.dpi)
    if args.device:
        settings.ocr_device = args.device
    engine = build_engine(settings)

    print(f"Engine: {engine.name}")
    print(f"Device requested: {settings.ocr_device}")
    print(f"Pages: {', '.join(str(number) for number in pages)} at {args.dpi} DPI")
    print("Warming up (the first call also loads the models)...")
    warmup_started = time.perf_counter()
    engine.process(images[0][1], images[0][0])
    warmup_seconds = time.perf_counter() - warmup_started
    print(f"Warm-up: {warmup_seconds:.2f}s, resolved device: {getattr(engine, 'device', None)}")

    ocr_times: list[float] = []
    page_results: list[dict[str, object]] = []
    for page_number, image in images:
        started = time.perf_counter()
        result = engine.process(image, page_number)
        elapsed = time.perf_counter() - started
        ocr_times.append(elapsed)
        text = "\n".join(line.text for line in result.lines)
        page_results.append(
            {
                "page": page_number,
                "lines": len(result.lines),
                "seconds": round(elapsed, 3),
                "text_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
                "text": text,
            }
        )
        print(f"  page {page_number:>3}: {len(result.lines):>3} lines in {elapsed:.3f}s")

    total_ocr = sum(ocr_times)
    print()
    print(f"Raster only: {_summary(raster_times)}")
    print(f"OCR only:    {_summary(ocr_times)}")
    print(f"Throughput:  {len(images) / total_ocr:.2f} pages/s")

    if args.json:
        payload = {
            "pdf": str(source),
            "engine": engine.name,
            "device": getattr(engine, "device", None),
            "dpi": args.dpi,
            "warmup_seconds": round(warmup_seconds, 3),
            "raster": _summary(raster_times),
            "ocr": _summary(ocr_times),
            "pages": page_results,
        }
        output = args.json.expanduser().resolve()
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Wrote {output}")


if __name__ == "__main__":
    main()
