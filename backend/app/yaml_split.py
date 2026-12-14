from __future__ import annotations

from typing import Any

import yaml

from .schemas import Segment, SegmentInput, SplitState
from .splitting import (
    SplitValidationError,
    format_ranges,
    new_segment_id,
    normalize_split,
    parse_page_ranges,
)

TOP_LEVEL_KEYS = {"version", "source", "documents", "excluded_pages"}
DOCUMENT_KEYS = {"title", "pages"}


class YamlImportError(ValueError):
    def __init__(self, errors: list[str]) -> None:
        self.errors = errors
        super().__init__("; ".join(errors))


def _scalar_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def parse_split_yaml(
    text: str,
    *,
    page_count: int,
    source_filename: str,
) -> tuple[SplitState, list[str]]:
    warnings: list[str] = []
    errors: list[str] = []
    try:
        loaded = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise YamlImportError([f"YAML syntax error: {exc}"]) from exc

    if not isinstance(loaded, dict):
        raise YamlImportError(["The YAML root must be a mapping with a 'documents' key."])

    unknown = set(loaded) - TOP_LEVEL_KEYS
    if unknown:
        errors.append(f"Unknown top-level key(s): {', '.join(sorted(map(str, unknown)))}")

    version = loaded.get("version", 1)
    version_int = _scalar_int(version)
    if version_int != 1:
        errors.append("Unsupported YAML version; expected 'version: 1'.")

    source = loaded.get("source")
    if source is not None:
        if not isinstance(source, str):
            errors.append("'source' must be a filename string.")
        elif source.strip() not in {source_filename, source_filename.rsplit("/", 1)[-1]}:
            warnings.append(
                f"The YAML source {source.strip()!r} does not match the uploaded file "
                f"{source_filename!r}; importing anyway."
            )

    raw_documents = loaded.get("documents", [])
    if not isinstance(raw_documents, list):
        errors.append("'documents' must be a list.")
        raw_documents = []

    documents: list[SegmentInput] = []
    for index, raw in enumerate(raw_documents):
        label = f"documents[{index}]"
        if not isinstance(raw, dict):
            errors.append(f"{label} must be a mapping with 'title' and 'pages'.")
            continue
        extra = set(raw) - DOCUMENT_KEYS
        if extra:
            errors.append(f"{label}: unknown key(s): {', '.join(sorted(map(str, extra)))}")
            continue
        title = raw.get("title")
        if title is None:
            auto_title = f"Document {index + 1}"
            warnings.append(f"{label} has no title; using {auto_title!r}.")
            title = auto_title
        elif not isinstance(title, str):
            errors.append(f"{label}.title must be a string.")
            continue
        if "pages" not in raw:
            errors.append(f"{label}.pages is required.")
            continue
        try:
            pages = parse_page_ranges(raw["pages"], page_count, field=f"{label}.pages")
        except SplitValidationError as exc:
            errors.append(str(exc))
            continue
        documents.append(
            SegmentInput(
                id=new_segment_id(),
                title=title.strip() or f"Document {index + 1}",
                pages=pages,
            )
        )

    excluded_raw = loaded.get("excluded_pages", [])
    try:
        excluded = parse_page_ranges(excluded_raw, page_count, field="excluded_pages")
    except SplitValidationError as exc:
        errors.append(str(exc))
        excluded = []

    if errors:
        raise YamlImportError(errors)

    provisional = SplitState(
        documents=[
            Segment(
                id=document.id or new_segment_id(),
                title=document.title,
                pages=document.pages,
            )
            for document in documents
        ],
        excluded_pages=excluded,
    )
    normalized = normalize_split(provisional, page_count)
    return normalized, warnings


def dump_split_yaml(
    split: SplitState,
    *,
    source_filename: str,
) -> str:
    payload: dict[str, Any] = {
        "version": 1,
        "source": source_filename,
    }
    if split.excluded_pages:
        payload["excluded_pages"] = format_ranges(split.excluded_pages)
    payload["documents"] = [
        {
            "title": document.title,
            "pages": format_ranges(document.pages),
        }
        for document in split.documents
    ]
    return yaml.safe_dump(
        payload,
        allow_unicode=True,
        default_flow_style=False,
        sort_keys=False,
        width=100,
    )
