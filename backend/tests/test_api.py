from __future__ import annotations

import io
import time
import zipfile
from pathlib import Path

import pymupdf as fitz
import pytest
from app.main import create_app
from app.services.pdf import extract_text_by_page
from fastapi.testclient import TestClient
from PIL import Image


def _wait_for_ocr(client: TestClient, document_id: str, timeout: float = 20.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        response = client.get(f"/api/documents/{document_id}")
        assert response.status_code == 200
        payload = response.json()
        if payload["ocr"]["status"] in {"done", "failed", "cancelled"}:
            return payload
        time.sleep(0.05)
    raise AssertionError("OCR did not finish in time")


def _wait_for_page_ocr(client: TestClient, document_id: str, timeout: float = 20.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        response = client.get(f"/api/documents/{document_id}")
        assert response.status_code == 200
        payload = response.json()
        page_ocr = payload["page_ocr"]
        if not page_ocr["pending_pages"]:
            assert not page_ocr["errors"], page_ocr
            return payload
        time.sleep(0.05)
    raise AssertionError("Page OCR did not finish in time")


def test_upload_ocr_split_and_export(settings, scanned_pdf: Path) -> None:
    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/documents",
            files={"file": ("sample.pdf", scanned_pdf.read_bytes(), "application/pdf")},
        )
        assert response.status_code == 201, response.text
        document = response.json()
        document_id = document["id"]
        assert document["page_count"] == 3
        assert document["split"]["documents"] == []
        assert document["validation"]["unassigned_pages"] == [1, 2, 3]
        assert not document["validation"]["can_export"]
        assert document["ocr"]["device"] == "cpu"
        assert document["page_ocr"] == {"pending_pages": [], "errors": {}}

        response = client.post(f"/api/documents/{document_id}/ocr", json={"force": False})
        assert response.status_code == 202, response.text

        document = _wait_for_ocr(client, document_id)
        assert document["ocr"]["status"] == "done", document
        assert document["ocr_pdf_available"]
        assert document["ocr"]["can_download"]

        response = client.get(f"/api/documents/{document_id}/files/ocr.pdf")
        assert response.status_code == 200
        ocr_path = Path(settings.data_dir) / "downloaded-ocr.pdf"
        ocr_path.write_bytes(response.content)
        text = "\n".join(extract_text_by_page(ocr_path))
        assert "Mock OCR text for page 1" in text

        response = client.put(
            f"/api/documents/{document_id}/split",
            json={
                "documents": [
                    {"title": "First", "pages": [1, 2]},
                    {"title": "Second", "pages": [3]},
                ],
                "excluded_pages": [],
            },
        )
        assert response.status_code == 200, response.text
        assert response.json()["validation"]["can_export"]

        response = client.get(f"/api/documents/{document_id}/export.zip")
        assert response.status_code == 200, response.text
        archive = zipfile.ZipFile(io.BytesIO(response.content))
        names = archive.namelist()
        assert "manifest.yaml" in names
        assert any(name.startswith("001 - First") for name in names)
        assert any(name.startswith("002 - Second") for name in names)

        yaml_response = client.get(f"/api/documents/{document_id}/split.yaml")
        assert yaml_response.status_code == 200
        assert "documents:" in yaml_response.text


def test_document_with_existing_text_skips_ocr(settings, sample_pdf: Path) -> None:
    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/documents",
            files={"file": ("sample.pdf", sample_pdf.read_bytes(), "application/pdf")},
        )
        assert response.status_code == 201, response.text
        document_id = response.json()["id"]

        response = client.post(f"/api/documents/{document_id}/ocr", json={"force": False})
        assert response.status_code == 202, response.text

        document = _wait_for_ocr(client, document_id)
        assert document["ocr"]["status"] == "done"
        assert document["ocr"]["pages_done"] == 0
        assert document["ocr"]["pages_to_ocr"] == 0
        assert document["ocr"]["pages_skipped"] == 3
        assert document["ocr"]["progress"] == 1.0
        assert "already had text" in document["ocr"]["message"]

        response = client.get(f"/api/documents/{document_id}/pages/1/text")
        assert response.status_code == 200, response.text
        page_text = response.json()
        assert page_text["skipped"] is True
        assert page_text["lines"] == []

        response = client.get(f"/api/documents/{document_id}/files/ocr.pdf")
        assert response.status_code == 200
        ocr_path = Path(settings.data_dir) / "skipped-ocr.pdf"
        ocr_path.write_bytes(response.content)
        text = "\n".join(extract_text_by_page(ocr_path))
        assert "Invoice page 1" in text
        assert "Invoice page 3" in text
        assert "Mock OCR text" not in text


def test_manual_page_rotation(settings, scanned_pdf: Path) -> None:
    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/documents",
            files={"file": ("sample.pdf", scanned_pdf.read_bytes(), "application/pdf")},
        )
        document_id = response.json()["id"]
        client.post(f"/api/documents/{document_id}/ocr", json={"force": False})
        assert _wait_for_ocr(client, document_id)["ocr"]["status"] == "done"

        response = client.put(
            f"/api/documents/{document_id}/pages/2/rotation",
            json={"rotation": 90},
        )
        assert response.status_code == 200, response.text
        assert response.json()["page_rotations"] == {"2": 90}
        _wait_for_page_ocr(client, document_id)

        preview = client.get(f"/api/documents/{document_id}/pages/2/preview")
        assert preview.status_code == 200
        image = Image.open(io.BytesIO(preview.content))
        assert image.width > image.height

        # Detail crop: left half of the rotated (595x420pt) page at w=600.
        detail = client.get(
            f"/api/documents/{document_id}/pages/2/preview/detail",
            params={"x0": 0, "y0": 0, "x1": 0.5, "y1": 1, "w": 600},
        )
        assert detail.status_code == 200, detail.text
        detail_image = Image.open(io.BytesIO(detail.content))
        assert detail_image.width == 600
        assert detail_image.height == pytest.approx(847, abs=3)

        invalid = client.get(
            f"/api/documents/{document_id}/pages/2/preview/detail",
            params={"x0": 0.5, "y0": 0, "x1": 0.5, "y1": 1},
        )
        assert invalid.status_code == 422
        missing = client.get(f"/api/documents/{document_id}/pages/2/preview/detail")
        assert missing.status_code == 422

        response = client.get(f"/api/documents/{document_id}/files/ocr.pdf")
        rotated_path = Path(settings.data_dir) / "rotated-ocr.pdf"
        rotated_path.write_bytes(response.content)
        rotated = fitz.open(rotated_path)
        try:
            assert [page.rotation for page in rotated] == [0, 90, 0]
            assert "Mock OCR text for page 2" in rotated[1].get_text()
        finally:
            rotated.close()

        response = client.put(
            f"/api/documents/{document_id}/pages/2/rotation",
            json={"rotation": 45},
        )
        assert response.status_code == 422

        response = client.put(
            f"/api/documents/{document_id}/pages/2/rotation",
            json={"rotation": 0},
        )
        assert response.status_code == 200, response.text
        assert response.json()["page_rotations"] == {}
        _wait_for_page_ocr(client, document_id)

        response = client.get(f"/api/documents/{document_id}/files/ocr.pdf")
        rotated_path.write_bytes(response.content)
        rotated = fitz.open(rotated_path)
        try:
            assert [page.rotation for page in rotated] == [0, 0, 0]
        finally:
            rotated.close()

        response = client.post(f"/api/documents/{document_id}/pages/2/ocr")
        assert response.status_code == 200, response.text
        _wait_for_page_ocr(client, document_id)


def test_page_text_and_batch_rotation(settings, scanned_pdf: Path) -> None:
    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/documents",
            files={"file": ("sample.pdf", scanned_pdf.read_bytes(), "application/pdf")},
        )
        document_id = response.json()["id"]

        response = client.get(f"/api/documents/{document_id}/pages/1/text")
        assert response.status_code == 409, response.text

        client.post(f"/api/documents/{document_id}/ocr", json={"force": False})
        assert _wait_for_ocr(client, document_id)["ocr"]["status"] == "done"

        response = client.get(f"/api/documents/{document_id}/pages/1/text")
        assert response.status_code == 200, response.text
        text = response.json()
        assert text["page"] == 1
        assert text["engine"] == "mock"
        assert text["image_width"] > 0
        assert text["image_height"] > 0
        assert text["lines"][0]["text"] == "Mock OCR text for page 1"
        assert text["lines"][0]["score"] > 0.9
        assert len(text["lines"][0]["box"]) == 4
        assert text["average_score"] > 0.9

        app.state.database.add_stale_page(document_id, 1)
        response = client.get(f"/api/documents/{document_id}/pages/1/text")
        assert response.status_code == 409, response.text
        response = client.post(
            f"/api/documents/{document_id}/pages/rotate",
            json={"pages": [1], "mode": "right"},
        )
        assert response.status_code == 409, response.text
        app.state.database.remove_stale_page(document_id, 1)

        response = client.post(
            f"/api/documents/{document_id}/pages/rotate",
            json={"pages": [1, 3], "mode": "right"},
        )
        assert response.status_code == 200, response.text
        assert response.json()["page_rotations"] == {"1": 90, "3": 90}
        _wait_for_page_ocr(client, document_id)

        response = client.get(f"/api/documents/{document_id}/files/ocr.pdf")
        rotated_path = Path(settings.data_dir) / "batch-rotated-ocr.pdf"
        rotated_path.write_bytes(response.content)
        rotated = fitz.open(rotated_path)
        try:
            assert [page.rotation for page in rotated] == [90, 0, 90]
            assert "Mock OCR text for page 1" in rotated[0].get_text()
            assert "Mock OCR text for page 3" in rotated[2].get_text()
        finally:
            rotated.close()

        response = client.post(
            f"/api/documents/{document_id}/pages/rotate",
            json={"pages": [1, 3], "mode": "reset"},
        )
        assert response.status_code == 200, response.text
        assert response.json()["page_rotations"] == {}
        _wait_for_page_ocr(client, document_id)

        response = client.get(f"/api/documents/{document_id}/files/ocr.pdf")
        rotated_path.write_bytes(response.content)
        rotated = fitz.open(rotated_path)
        try:
            assert [page.rotation for page in rotated] == [0, 0, 0]
        finally:
            rotated.close()

        response = client.post(
            f"/api/documents/{document_id}/pages/rotate",
            json={"pages": [4], "mode": "right"},
        )
        assert response.status_code == 404

        response = client.get(f"/api/documents/{document_id}/pages/4/text")
        assert response.status_code == 404


def test_exclusions_and_duplicate_validation(settings, sample_pdf: Path) -> None:
    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/documents",
            files={"file": ("sample.pdf", sample_pdf.read_bytes(), "application/pdf")},
        )
        document_id = response.json()["id"]

        response = client.put(
            f"/api/documents/{document_id}/split",
            json={
                "documents": [{"title": "Only", "pages": [1, 2]}],
                "excluded_pages": [3],
            },
        )
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["validation"]["can_export"]
        assert payload["validation"]["excluded_count"] == 1

        response = client.put(
            f"/api/documents/{document_id}/split",
            json={
                "documents": [
                    {"title": "A", "pages": [1, 2]},
                    {"title": "B", "pages": [2, 3]},
                ],
                "excluded_pages": [],
            },
        )
        assert response.status_code == 200, response.text
        validation = response.json()["validation"]
        assert not validation["can_export"]
        assert validation["duplicate_pages"][0]["page"] == 2

        response = client.get(f"/api/documents/{document_id}/export.zip")
        assert response.status_code == 409


def test_yaml_import(settings, sample_pdf: Path) -> None:
    app = create_app(settings)
    with TestClient(app) as client:
        response = client.post(
            "/api/documents",
            files={"file": ("sample.pdf", sample_pdf.read_bytes(), "application/pdf")},
        )
        document_id = response.json()["id"]

        yaml_text = """\
version: 1
excluded_pages: "3"
documents:
  - title: Imported
    pages: "1-2"
"""
        response = client.post(
            f"/api/documents/{document_id}/split/import",
            json={"yaml": yaml_text},
        )
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["document"]["split"]["documents"][0]["title"] == "Imported"
        assert payload["document"]["validation"]["can_export"]

        response = client.post(
            f"/api/documents/{document_id}/split/import",
            json={"yaml": "documents:\n  - title: X\n    pages: 9\n"},
        )
        assert response.status_code == 422
        assert response.json()["detail"]["errors"]
