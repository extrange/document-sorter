from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import asdict, dataclass, field
from typing import Any, Protocol

import numpy as np

from ..config import Settings

logger = logging.getLogger(__name__)


@dataclass
class OcrLine:
    text: str
    score: float
    box: list[float]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class OcrPage:
    image_width: int
    image_height: int
    engine: str
    lines: list[OcrLine] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "image_width": self.image_width,
            "image_height": self.image_height,
            "engine": self.engine,
            "lines": [line.to_dict() for line in self.lines],
        }


class OcrEngine(Protocol):
    name: str
    slug: str

    def process(self, image_rgb: np.ndarray, page_number: int) -> OcrPage: ...

    def warm_up(self) -> None:
        """Load models eagerly so the first page does not pay construction cost."""
        ...


class MockOcrEngine:
    name = "Mock OCR (development)"
    slug = "mock"

    def warm_up(self) -> None:
        return None

    def process(self, image_rgb: np.ndarray, page_number: int) -> OcrPage:
        height, width = image_rgb.shape[:2]
        return OcrPage(
            image_width=width,
            image_height=height,
            engine=self.slug,
            lines=[
                OcrLine(
                    text=f"Mock OCR text for page {page_number}",
                    score=0.99,
                    box=[width * 0.08, height * 0.08, width * 0.72, height * 0.12],
                ),
                OcrLine(
                    text="Document Sorter development engine",
                    score=0.98,
                    box=[width * 0.08, height * 0.14, width * 0.55, height * 0.18],
                ),
            ],
        )


def _result_to_mapping(result: Any) -> dict[str, Any]:
    data = getattr(result, "json", None)
    if callable(data):
        data = data()
    if isinstance(data, str):
        data = json.loads(data)
    if not isinstance(data, dict):
        data = getattr(result, "res", None)
    if isinstance(data, dict) and isinstance(data.get("res"), dict):
        data = data["res"]
    if not isinstance(data, dict):
        raise RuntimeError("Unexpected result shape from PaddleOCR")
    return data


def _boxes_from_result(data: dict[str, Any], count: int) -> list[list[float]]:
    boxes = data.get("rec_boxes")
    if boxes is None:
        boxes = data.get("rec_polys")
    if boxes is None:
        boxes = data.get("dt_polys")
    if boxes is None:
        return []

    output: list[list[float]] = []
    for item in list(boxes)[:count]:
        array = np.asarray(item, dtype=float)
        if array.size == 4:
            x0, y0, x1, y1 = array.reshape(-1)[:4].tolist()
            output.append([min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)])
        elif array.ndim == 2 and array.shape[1] == 2:
            output.append(
                [
                    float(array[:, 0].min()),
                    float(array[:, 1].min()),
                    float(array[:, 0].max()),
                    float(array[:, 1].max()),
                ]
            )
    return output


def resolve_device(settings: Settings) -> str:
    """Return the Paddle device string for the configured OCR device.

    Accepts ``cpu``, ``gpu``, ``gpu:N``, ``cuda``/``cuda:N`` and ``auto``.
    ``auto`` uses the first GPU when the installed PaddlePaddle build can see
    one, otherwise it falls back to CPU.
    """
    configured = (settings.ocr_device or "cpu").strip().lower()
    configured = {"cuda": "gpu:0", "cuda:0": "gpu:0"}.get(configured, configured)

    if configured == "cpu":
        return configured
    if configured != "auto" and not configured.startswith("gpu"):
        raise RuntimeError(
            f"Unsupported DOCSORTER_OCR_DEVICE={settings.ocr_device!r}. "
            "Use 'cpu', 'gpu', 'gpu:0' or 'auto'."
        )

    import paddle

    compiled_with_cuda = paddle.device.is_compiled_with_cuda()
    if not compiled_with_cuda:
        device_count = 0
    else:
        try:
            device_count = paddle.device.cuda.device_count()
        except Exception as exc:
            raise RuntimeError(
                "PaddlePaddle cannot query CUDA devices. Check the NVIDIA driver "
                "and CUDA libraries (see README)."
            ) from exc

    if configured == "auto":
        return "gpu:0" if device_count > 0 else "cpu"

    if not compiled_with_cuda:
        raise RuntimeError(
            "DOCSORTER_OCR_DEVICE requests a GPU, but the installed PaddlePaddle "
            "is the CPU-only build. Install paddlepaddle-gpu (see README) or set "
            "DOCSORTER_OCR_DEVICE=cpu."
        )
    if device_count == 0:
        raise RuntimeError(
            "DOCSORTER_OCR_DEVICE requests a GPU, but PaddlePaddle cannot see a "
            "CUDA device. Check the NVIDIA driver and CUDA libraries."
        )

    try:
        index = int(configured.partition(":")[2]) if ":" in configured else 0
    except ValueError as exc:
        raise RuntimeError(
            f"Invalid GPU device {settings.ocr_device!r}; use 'gpu' or 'gpu:N'."
        ) from exc
    if index >= device_count:
        raise RuntimeError(
            f"DOCSORTER_OCR_DEVICE={settings.ocr_device!r} is not available; "
            f"PaddlePaddle sees {device_count} CUDA device(s)."
        )
    return f"gpu:{index}"


class PaddleOcrEngine:
    name = "PP-OCRv6 medium"
    slug = "ppocrv6-medium"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.device: str | None = None
        self._ocr: Any | None = None
        self._init_lock = threading.Lock()

    def _initialize(self) -> Any:
        if self._ocr is not None:
            return self._ocr
        with self._init_lock:
            if self._ocr is not None:
                return self._ocr
            started = time.perf_counter()
            device = resolve_device(self.settings)
            logger.info("Loading PaddleOCR PP-OCRv6 medium models on %s", device)
            from paddleocr import PaddleOCR

            self._ocr = PaddleOCR(
                text_detection_model_name="PP-OCRv6_medium_det",
                text_recognition_model_name="PP-OCRv6_medium_rec",
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=self.settings.ocr_textline_orientation,
                device=device,
            )
            self.device = device
            logger.info(
                "PP-OCRv6 medium is ready on %s (loaded in %.1fs)",
                device,
                time.perf_counter() - started,
            )
            return self._ocr

    def warm_up(self) -> None:
        self._initialize()

    def process(self, image_rgb: np.ndarray, page_number: int) -> OcrPage:
        ocr = self._initialize()
        height, width = image_rgb.shape[:2]
        started = time.perf_counter()
        # PaddleOCR's image pipeline follows OpenCV conventions (BGR).
        bgr = np.ascontiguousarray(image_rgb[:, :, ::-1])
        results = ocr.predict(bgr)
        lines: list[OcrLine] = []
        for result in results:
            data = _result_to_mapping(result)
            texts = [str(text) for text in data.get("rec_texts", [])]
            scores = [float(score) for score in data.get("rec_scores", [])]
            boxes = _boxes_from_result(data, len(texts))
            for index, text in enumerate(texts):
                score = scores[index] if index < len(scores) else 0.0
                if score < self.settings.ocr_min_confidence or not text.strip():
                    continue
                box = boxes[index] if index < len(boxes) else None
                if not box:
                    box = [0.0, 0.0, float(width), float(height) * 0.05]
                lines.append(OcrLine(text=text, score=score, box=box))
        logger.debug(
            "Page %s OCR predict took %.2fs (%s lines)",
            page_number,
            time.perf_counter() - started,
            len(lines),
        )
        return OcrPage(
            image_width=width,
            image_height=height,
            engine=self.slug,
            lines=lines,
        )


class OrientationDetector(Protocol):
    def detect(self, image_rgb: np.ndarray, page_number: int) -> tuple[int, float]: ...


class MockOrientationDetector:
    """Deterministic detector for tests and mock OCR runs."""

    def detect(self, image_rgb: np.ndarray, page_number: int) -> tuple[int, float]:
        return 0, 1.0


def _orientation_from_result(data: dict[str, Any]) -> tuple[int, float]:
    labels = data.get("label_names")
    scores = data.get("scores")
    if labels is None or scores is None:
        return 0, 0.0
    try:
        label = str(np.asarray(labels).reshape(-1)[0])
        score = float(np.asarray(scores, dtype=float).reshape(-1)[0])
        angle = int(label) % 360
    except (TypeError, ValueError, IndexError):
        return 0, 0.0
    if angle not in {0, 90, 180, 270}:
        return 0, 0.0
    return angle, score


class PaddleOrientationDetector:
    """PP-LCNet document orientation classifier (0/90/180/270).

    The returned angle is the clockwise rotation the page already appears to
    have. Subtracting it from the PDF page rotation makes the page upright.
    """

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._detector: Any | None = None

    def _initialize(self) -> Any:
        if self._detector is not None:
            return self._detector
        device = resolve_device(self.settings)
        logger.info("Loading PP-LCNet_x1_0_doc_ori on %s", device)
        from paddleocr import DocImgOrientationClassification

        self._detector = DocImgOrientationClassification(
            model_name="PP-LCNet_x1_0_doc_ori",
            device=device,
        )
        return self._detector

    def detect(self, image_rgb: np.ndarray, page_number: int) -> tuple[int, float]:
        detector = self._initialize()
        # PaddleOCR's image pipeline follows OpenCV conventions (BGR).
        bgr = np.ascontiguousarray(image_rgb[:, :, ::-1])
        for result in detector.predict(bgr):
            angle, score = _orientation_from_result(_result_to_mapping(result))
            logger.debug(
                "Orientation page %s: %s degrees (confidence %.3f)",
                page_number,
                angle,
                score,
            )
            return angle, score
        return 0, 0.0


def build_engine(settings: Settings) -> OcrEngine:
    if settings.ocr_engine.lower() in {"mock", "none", "test"}:
        logger.warning("Using mock OCR engine")
        return MockOcrEngine()
    return PaddleOcrEngine(settings)


def build_orientation_detector(settings: Settings) -> OrientationDetector:
    if settings.ocr_engine.lower() in {"mock", "none", "test"}:
        return MockOrientationDetector()
    return PaddleOrientationDetector(settings)
