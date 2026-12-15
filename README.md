# Document Sorter

A local, single-user workspace for turning a large scanned PDF into clean, OCR'd
subdocuments ready for Paperless-ngx.

It has a React frontend, a FastAPI backend, and a reproducible
[devenv](https://devenv.sh) development environment.

## What it does

1. **Upload** a PDF. Uploading and OCR start immediately; there is no separate
   start step.
2. **Keep** pages that already contain visible text exactly as-is. Scanned pages
   are stripped of their old text layer and re-OCR'd with **PP-OCRv6 medium**
   (detection + recognition, CPU by default; GPU optional). Every run
   **auto-reorients** sideways or upside-down scanned pages before OCR with the
   PP-LCNet page-orientation classifier. The app shows separate orientation and
   OCR phases, each with progress and an ETA.
3. **Apply an invisible, searchable text layer** and download the processed PDF.
4. **Split** the PDF into subdocuments with a visual page workspace. Pages can be
   assigned, moved, excluded, or split at page boundaries. Right-clicking a page
   opens actions for that page or the current selection. Coverage gaps,
   duplicates, and conflicts are highlighted. Hovering a subdocument or a page
   card scrolls the other panel to it (first page for scattered subdocuments)
   and highlights its pages. Rotate one page from the preview
   or rotate every selected page from the floating selection bar in 90° steps.
   The preview also shows the recognized OCR text beside the scan, with an
   optional overlay of the detected line boxes. Hovering either the scan or a
   text line cross-highlights and scrolls the matching line into view. The scan
   can be zoomed from the toolbar or by scrolling over it, and panned by
   clicking and dragging when zoomed. Rotating pages re-runs OCR for only those
   pages and updates their searchable layer, the OCR PDF, and every export.
5. **Import or export YAML** describing the split. Imported splits remain fully
   editable.
6. **Review** coverage and download a ZIP containing the subdocument PDFs plus a
   `manifest.yaml`.

### Coverage rules

Every page must end up in exactly one of these states:

- assigned to exactly one subdocument;
- explicitly excluded (for blank covers, separators, etc.);
- flagged as missing, duplicated, or both excluded and assigned.

ZIP export is blocked while pages are missing, duplicated, or conflicting.
Excluded pages are deliberately omitted from the ZIP and listed in the manifest.

## Quick start

Prerequisites: [devenv](https://devenv.sh/getting-started/) and Nix.

```bash
devenv shell          # installs Python, Node, OCR dependencies, and git hooks
devenv up             # backend on :8000, frontend on :5173
```

Open <http://localhost:5173>.

Both dev servers bind to `0.0.0.0`, so you can also open the app over your
Tailscale network — for example <http://server:5173>. Vite is configured to
allow the hostname `server` and `*.ts.net` hostnames; add another entry to
`server.allowedHosts` in `frontend/vite.config.ts` if your Tailscale name is
different.

The first OCR run downloads the PP-OCRv6 model weights. OCR runs on CPU by
default in a single resumable background job. The supplied 543-page test document
takes a while — progress and ETA are shown in the app, and jobs resume after a
restart.

### GPU OCR (optional)

PP-OCRv6 medium can run on an NVIDIA GPU with the same model weights; only the
PaddlePaddle build and execution device change. The default environment keeps
the CPU wheel, so GPU support is opt-in.

Inside `devenv shell`, replace the CPU build with the CUDA 12.6 build and add the
matching NVIDIA runtime libraries:

```bash
cd backend
uv pip uninstall paddlepaddle
uv pip install "paddlepaddle-gpu==3.2.2" \
  --default-index https://pypi.org/simple \
  --index https://www.paddlepaddle.org.cn/packages/stable/cu126/ \
  --index-strategy unsafe-best-match
uv pip install \
  nvidia-cuda-runtime-cu12==12.6.77 nvidia-cuda-nvrtc-cu12==12.6.77 \
  nvidia-cublas-cu12==12.6.4.1 nvidia-cudnn-cu12==9.5.1.17 \
  nvidia-cufft-cu12==11.3.0.4 nvidia-curand-cu12==10.3.7.77 \
  nvidia-cusolver-cu12==11.7.1.2 nvidia-cusparse-cu12==12.5.4.2 \
  nvidia-nvjitlink-cu12==12.6.85
```

Point the dynamic loader at those libraries and select the GPU:

```bash
export LD_LIBRARY_PATH="/usr/lib64:$(find "$PWD/../.devenv/state/venv/lib/python3.12/site-packages/nvidia" -type d -name lib | paste -sd:):$LD_LIBRARY_PATH"
export DOCSORTER_OCR_DEVICE=gpu:0
```

`/usr/lib64` provides `libcuda.so.1` on this Fedora machine. On NixOS use
`/run/opengl-driver/lib`; on Debian/Ubuntu use `/usr/lib/x86_64-linux-gnu`.

Run the backend with `uv run --no-sync` (or call the venv's `uvicorn` directly):
a normal `uv run`/`uv sync` sees that the CPU wheel from `pyproject.toml` is
missing and reinstalls it.

The `gpu-server` devenv script does that for the built app and serves it on
port 8000 without syncing the environment:

```bash
npm --prefix frontend run build
gpu-server
```

Stop `devenv up` first, since both bind port 8000. Use `DOCSORTER_OCR_DEVICE` to
override the script's default of `gpu:0`. Do the install and start
`gpu-server` in the same shell session: entering `devenv shell` again runs
`uv sync` and restores the CPU wheel.

`DOCSORTER_OCR_DEVICE` accepts `cpu` (default), `gpu`, `gpu:N` and `auto`.
`auto` uses the first visible CUDA device and falls back to CPU when no GPU is
available.

Compare CPU and GPU on the same pages:

```bash
cd backend
PYTHONPATH=. uv run --no-sync python scripts/benchmark_ocr.py \
  "../MinerU/2026-11-28 House Construction Invoices.pdf" \
  --pages 1-10 --device cpu --json /tmp/opencode/ocr-cpu.json
PYTHONPATH=. uv run --no-sync python scripts/benchmark_ocr.py \
  "../MinerU/2026-11-28 House Construction Invoices.pdf" \
  --pages 1-10 --device gpu:0 --json /tmp/opencode/ocr-gpu.json
```

The benchmark excludes PDF rasterization from the OCR timings and warms up the
model first; use the same pages and DPI for both runs.

On this machine (RTX 3060, 300 DPI, pages 1–10), OCR-only time dropped from
10.7 s/page on CPU to 0.87 s/page on GPU (about 12×). Rasterization stayed at
roughly 0.17 s/page. Recognized text matched exactly on 9 of 10 pages; one
stamped page differed by a low-confidence stray line. The Chinese/English page
100 matched exactly.

### Production-style run

Inside the devenv shell (so the Nix-provided libraries are available):

```bash
cd frontend && npm run build
cd ../backend && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

When `frontend/dist/index.html` exists, FastAPI serves the built frontend.

### Container images

GitHub Actions publishes `ghcr.io/extrange/document-sorter:cpu` and
`ghcr.io/extrange/document-sorter:gpu`. The GPU image contains the CUDA 12.6
PaddlePaddle runtime and requires the NVIDIA container toolkit. Set
`DOCSORTER_OCR_DEVICE=cpu` or `gpu` to choose the OCR device.

### Tests and checks

```bash
devenv shell
cd backend && pytest
cd ../frontend && npm run typecheck && npm run lint && npm run build
```

A real OCR smoke test on selected pages:

```bash
cd backend
PYTHONPATH=. uv run python scripts/ocr_smoke.py \
  "../MinerU/2026-11-28 House Construction Invoices.pdf" \
  --pages 1-2,100 \
  --out /tmp/opencode/ocr-smoke
```

Use `--engine mock` for a fast pipeline check without model weights.

## YAML split format

Page numbers are 1-based physical PDF pages. Ranges are inclusive. Titles are
used for ZIP filenames and PDF metadata.

```yaml
version: 1
source: "2026-11-28 House Construction Invoices.pdf"
excluded_pages: "6, 9-10"
documents:
  - title: Ersa Warranty
    pages: "1-5"
  - title: B&E Quotation
    pages: "7-8"
```

- `source` is optional and only used as a sanity check.
- `excluded_pages` is optional.
- `pages` accepts a range string or a YAML list, e.g. `[1, 2, "5-6"]`.
- Unknown keys, out-of-range pages, and reversed ranges are rejected with
  import errors in the YAML dialog.
- Missing/duplicated coverage is accepted on import so it can be fixed visually.

## Architecture

```
backend/app/
  api/documents.py       HTTP API
  services/pdf.py        Ghostscript stripping, PyMuPDF rendering/text layer/slicing
  services/ocr_engine.py PaddleOCR PP-OCRv6 adapter + mock engine
  services/ocr_pipeline.py resumable OCR job and per-page cache
  services/worker.py     single background OCR worker
  splitting.py           coverage validation
  yaml_split.py          YAML import/export
  services/exporting.py  PDF slices and ZIP manifest

frontend/src/
  pages/                 library, OCR, split workspace, review
  components/            coverage ribbon, page grid, YAML dialog, stepper
  api/                   typed API client and TanStack Query hooks
```

Runtime data lives in `data/`:

```
data/app.db
data/documents/<id>/source.pdf
data/documents/<id>/stripped.pdf         # stripped scans plus preserved text pages
data/documents/<id>/text_pages.json      # pages kept as-is because they already have text
data/documents/<id>/oriented.pdf         # only when auto-reorient changed pages
data/documents/<id>/orientation.json     # per-page detected angles and confidence
data/documents/<id>/render.pdf           # oriented copy plus manual page rotations
data/documents/<id>/ocr.pdf
data/documents/<id>/ocr_pages/*.json     # resumable OCR cache
data/documents/<id>/thumbnails/
data/documents/<id>/previews/
```

`data/` is gitignored. Deleting a document from the UI removes its directory.

## Configuration

All settings can be overridden with environment variables prefixed
`DOCSORTER_`:

| Variable                                   | Default                | Purpose                                |
| ------------------------------------------ | ---------------------- | -------------------------------------- |
| `DOCSORTER_DATA_DIR`                       | `<repo>/data`          | Runtime data directory                 |
| `DOCSORTER_FRONTEND_DIST`                  | `<repo>/frontend/dist` | Built frontend location                |
| `DOCSORTER_MAX_UPLOAD_MB`                  | `512`                  | Upload limit                           |
| `DOCSORTER_OCR_ENGINE`                     | `ppocrv6`              | Set to `mock` for UI development/tests |
| `DOCSORTER_OCR_DEVICE`                     | `cpu`                  | `cpu`, `gpu`, `gpu:N` or `auto`        |
| `DOCSORTER_OCR_DPI`                        | `300`                  | Render/OCR resolution                  |
| `DOCSORTER_OCR_TEXTLINE_ORIENTATION`       | `true`                 | Enable the text-line orientation model |
| `DOCSORTER_OCR_MIN_CONFIDENCE`             | `0.2`                  | Drop low-confidence OCR lines          |
| `DOCSORTER_OCR_ORIENTATION_DPI`            | `150`                  | Page render resolution for orientation |
| `DOCSORTER_OCR_ORIENTATION_MIN_CONFIDENCE` | `0.9`                  | Rotate only above this confidence      |
| `DOCSORTER_OCR_SKIP_EXISTING_TEXT`         | `true`                 | Keep pages that already have text      |
| `DOCSORTER_OCR_VISIBLE_TEXT_MIN_CHARS`     | `20`                   | Visible text needed to keep a page     |
| `DOCSORTER_OCR_SCAN_IMAGE_COVERAGE`        | `0.35`                 | Image coverage treated as a scan       |
| `DOCSORTER_GS_TIMEOUT_SECONDS`             | `1800`                 | Ghostscript timeout                    |

## Notes and limitations

- Splits are at page boundaries only. A subdocument cannot start halfway down a
  page.
- Pages that already contain visible text (or a native text layer on a page that
  is not a full-page scan) are kept untouched. Hidden OCR layers on scans do not
  count as visible text, so those pages are still re-OCR'd. The thresholds are
  configurable with the environment variables above.
- Auto-reorient always runs for scanned pages and is conservative: the PP-LCNet
  classifier only corrects 90°/180°/270° turns, and low-confidence pages are
  left as scanned. It does not deskew slightly crooked scans. Missed pages can
  be corrected manually from the splitter preview.
- Manual page rotations are stored per document and applied relative to the
  base orientation. Rotating pages, individually or as a selection, triggers an
  OCR refresh for each affected page; a full OCR re-run also applies manual
  rotations before recognition, so they do not double-rotate.
- The preview text panel reads the per-line OCR cache, so checking recognition
  does not run OCR again. Line confidence is shown for each recognized line.
- Page OCR repairs survive a backend restart; pending pages are requeued when
  the worker starts.
- OCR is optimized for scanned pages; the source PDF is always kept intact.
- The runtime is pinned to PaddlePaddle 3.2.2: 3.3.x has a oneDNN/PIR
  regression that crashes PP-OCRv6 inference on CPU. The optional GPU build uses
  the same version.
- Text is inserted invisibly line by line, using a built-in CJK-capable font so
  Chinese and Latin text remain searchable.
- Ghostscript's `FILTERTEXT` is used first to remove old text while retaining the
  original page images. If that fails or leaves text behind, the pipeline falls
  back to rebuilding pages from 300 DPI rasters.
- There is no authentication. Run it on localhost or a trusted network.
- PDF processing uses Ghostscript and PyMuPDF (both AGPL) and PaddleOCR
  (Apache-2.0). Check the licenses before distributing the app.

## OCR engine comparison

`ocr-comparison/` is gitignored and holds two generated comparison reports:

- [PP-OCRv6 vs PaddleOCR-VL on Eng Essays](ocr-comparison/ppocrv6-vs-paddleocr-vl-eng-essays.md)
- [PP-OCRv6 vs PaddleOCR-VL on the MinerU document](ocr-comparison/ppocrv6-vs-paddleocr-vl-mineru.md)

Each report contains the engine outputs, timings, and page-by-page notes.

## Test document

The `MinerU/` directory contains a 543-page English/Chinese test scan, including
an existing poor Tesseract text layer and a MinerU OCR reference. It is useful
for validating text stripping, multilingual OCR, and large-document splitting.
It is gitignored because of its size.
