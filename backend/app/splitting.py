from __future__ import annotations

import re
import uuid
from collections import defaultdict

from .schemas import (
    DuplicatePage,
    Segment,
    SegmentInput,
    SplitState,
    ValidationInfo,
)

MAX_TITLE_LENGTH = 200
_ID_SAFE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class SplitValidationError(ValueError):
    pass


def new_segment_id() -> str:
    return uuid.uuid4().hex[:12]


def format_ranges(pages: list[int] | set[int]) -> str:
    ordered = sorted(set(pages))
    if not ordered:
        return ""
    parts: list[str] = []
    start = previous = ordered[0]
    for page in ordered[1:]:
        if page == previous + 1:
            previous = page
            continue
        parts.append(str(start) if start == previous else f"{start}-{previous}")
        start = previous = page
    parts.append(str(start) if start == previous else f"{start}-{previous}")
    return ", ".join(parts)


def parse_page_ranges(value: object, page_count: int, *, field: str = "pages") -> list[int]:
    """Parse page ranges such as ``"1-3, 7, 9-11"`` or ``[1, 2, "4-5"]``."""
    raw_parts: list[str] = []

    def add_part(item: object) -> None:
        if isinstance(item, bool):
            raise SplitValidationError(f"{field}: booleans are not valid page numbers")
        if isinstance(item, int):
            raw_parts.append(str(item))
            return
        if isinstance(item, str):
            text = item.strip().replace("\u2013", "-").replace("\u2014", "-")
            if not text:
                return
            raw_parts.extend(part.strip() for part in text.split(",") if part.strip())
            return
        raise SplitValidationError(f"{field}: unsupported page value {item!r}")

    if isinstance(value, list):
        for item in value:
            add_part(item)
    else:
        add_part(value)

    pages: set[int] = set()
    for part in raw_parts:
        if re.fullmatch(r"\d+", part):
            start = end = int(part)
        else:
            match = re.fullmatch(r"(\d+)\s*-\s*(\d+)", part)
            if not match:
                raise SplitValidationError(
                    f"{field}: invalid page range {part!r}; use numbers like 3 or 4-7"
                )
            start, end = int(match.group(1)), int(match.group(2))
            if end < start:
                raise SplitValidationError(f"{field}: range {part!r} runs backwards")
        if start < 1 or end > page_count:
            raise SplitValidationError(
                f"{field}: page {start if start == end else f'{start}-{end}'} is outside "
                f"the document (1-{page_count})"
            )
        pages.update(range(start, end + 1))
    return sorted(pages)


def normalize_split(split: SplitState | object, page_count: int) -> SplitState:
    if isinstance(split, SplitState):
        raw_documents = split.documents
        raw_excluded = split.excluded_pages
    elif hasattr(split, "documents"):
        raw_documents = split.documents
        raw_excluded = getattr(split, "excluded_pages", [])
    else:
        raise TypeError("split must be a SplitState or split update")

    excluded = parse_page_ranges(raw_excluded, page_count, field="excluded_pages")

    seen_ids: set[str] = set()
    documents: list[Segment] = []
    for index, raw in enumerate(list(raw_documents)):
        if isinstance(raw, SegmentInput | Segment):
            title = raw.title
            pages = raw.pages
            proposed_id = raw.id
        else:
            raise TypeError("documents must contain Segment objects")
        clean_title = str(title or "").strip()[:MAX_TITLE_LENGTH] or f"Document {index + 1}"
        clean_pages = parse_page_ranges(pages, page_count, field=f"documents[{index}].pages")
        segment_id = (proposed_id or "").strip() if proposed_id else ""
        if not _ID_SAFE.fullmatch(segment_id) or segment_id in seen_ids:
            segment_id = new_segment_id()
        seen_ids.add(segment_id)
        documents.append(Segment(id=segment_id, title=clean_title, pages=clean_pages))

    return SplitState(documents=documents, excluded_pages=excluded)


def default_split(filename: str, page_count: int) -> SplitState:
    """Start with an empty split so every page is unassigned."""
    return SplitState(documents=[], excluded_pages=[])


def validate_split(split: SplitState, page_count: int) -> ValidationInfo:
    by_page: dict[int, list[Segment]] = defaultdict(list)
    for document in split.documents:
        for page in set(document.pages):
            by_page[page].append(document)

    assigned = {page for page in by_page if 1 <= page <= page_count}
    excluded = {page for page in split.excluded_pages if 1 <= page <= page_count}
    all_pages = set(range(1, page_count + 1))
    unassigned = sorted(all_pages - assigned - excluded)
    duplicates = [
        DuplicatePage(
            page=page,
            document_ids=[document.id for document in documents],
            titles=[document.title for document in documents],
        )
        for page, documents in sorted(by_page.items())
        if len(documents) > 1
    ]
    conflicts = sorted(assigned & excluded)
    empty_ids = [document.id for document in split.documents if not document.pages]

    issues: list[str] = []
    if not split.documents:
        issues.append("No subdocuments have been defined.")
    if unassigned:
        count = len(unassigned)
        issues.append(
            f"{count} page{' is' if count == 1 else 's are'} neither assigned nor excluded."
        )
    if duplicates:
        count = len(duplicates)
        issues.append(
            f"{count} page{' belongs' if count == 1 else 's belong'} to more than one subdocument."
        )
    if conflicts:
        count = len(conflicts)
        issues.append(f"{count} page{' is' if count == 1 else 's are'} both excluded and assigned.")
    if empty_ids:
        count = len(empty_ids)
        issues.append(f"{count} subdocument{' contains' if count == 1 else 's contain'} no pages.")

    can_export = bool(split.documents) and not unassigned and not duplicates and not conflicts
    can_export = can_export and not empty_ids

    return ValidationInfo(
        can_export=can_export,
        total_pages=page_count,
        assigned_count=len(assigned),
        excluded_count=len(excluded),
        unassigned_pages=unassigned,
        duplicate_pages=duplicates,
        conflicting_pages=conflicts,
        empty_document_ids=empty_ids,
        missing_ranges=[format_ranges(unassigned)] if unassigned else [],
        excluded_ranges=[format_ranges(excluded)] if excluded else [],
        issues=issues,
    )
