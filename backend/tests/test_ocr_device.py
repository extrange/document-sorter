from __future__ import annotations

import paddle
import pytest
from app.config import Settings
from app.services.ocr_engine import resolve_device


def test_cpu_device() -> None:
    assert resolve_device(Settings(ocr_device="cpu")) == "cpu"


def test_unsupported_device() -> None:
    with pytest.raises(RuntimeError, match="Unsupported DOCSORTER_OCR_DEVICE"):
        resolve_device(Settings(ocr_device="tpu"))


def test_gpu_requires_cuda_build(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paddle.device, "is_compiled_with_cuda", lambda: False)

    with pytest.raises(RuntimeError, match="CPU-only build"):
        resolve_device(Settings(ocr_device="gpu"))


def test_auto_falls_back_to_cpu(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paddle.device, "is_compiled_with_cuda", lambda: True)
    monkeypatch.setattr(paddle.device.cuda, "device_count", lambda: 0)

    assert resolve_device(Settings(ocr_device="auto")) == "cpu"


def test_auto_uses_first_gpu(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paddle.device, "is_compiled_with_cuda", lambda: True)
    monkeypatch.setattr(paddle.device.cuda, "device_count", lambda: 2)

    assert resolve_device(Settings(ocr_device="auto")) == "gpu:0"
    assert resolve_device(Settings(ocr_device="gpu")) == "gpu:0"
    assert resolve_device(Settings(ocr_device="gpu:1")) == "gpu:1"


def test_gpu_index_must_exist(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paddle.device, "is_compiled_with_cuda", lambda: True)
    monkeypatch.setattr(paddle.device.cuda, "device_count", lambda: 1)

    with pytest.raises(RuntimeError, match="not available"):
        resolve_device(Settings(ocr_device="gpu:1"))


def test_gpu_index_must_be_a_number(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paddle.device, "is_compiled_with_cuda", lambda: True)
    monkeypatch.setattr(paddle.device.cuda, "device_count", lambda: 1)

    with pytest.raises(RuntimeError, match="Invalid GPU device"):
        resolve_device(Settings(ocr_device="gpu:first"))
