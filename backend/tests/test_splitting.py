from __future__ import annotations

from app.schemas import Segment, SplitState
from app.splitting import (
    SplitValidationError,
    default_split,
    format_ranges,
    normalize_split,
    parse_page_ranges,
    validate_split,
)
from app.yaml_split import YamlImportError, dump_split_yaml, parse_split_yaml


def test_format_and_parse_ranges() -> None:
    assert format_ranges([1, 2, 3, 5, 7, 8]) == "1-3, 5, 7-8"
    assert parse_page_ranges("1-3, 5, 7-8", 10) == [1, 2, 3, 5, 7, 8]
    assert parse_page_ranges([1, "4-5", 7], 10) == [1, 4, 5, 7]
    assert parse_page_ranges("", 10) == []


def test_parse_ranges_rejects_bad_values() -> None:
    try:
        parse_page_ranges("4-2", 10)
    except SplitValidationError as exc:
        assert "backwards" in str(exc)
    else:
        raise AssertionError("expected validation error")

    try:
        parse_page_ranges("0-2", 10)
    except SplitValidationError as exc:
        assert "outside" in str(exc)
    else:
        raise AssertionError("expected validation error")


def test_validation_handles_missing_duplicates_and_exclusions() -> None:
    split = SplitState(
        documents=[
            Segment(id="a", title="A", pages=[1, 2, 3]),
            Segment(id="b", title="B", pages=[2, 3, 6]),
        ],
        excluded_pages=[4],
    )
    result = validate_split(split, 8)
    assert result.unassigned_pages == [5, 7, 8]
    assert [item.page for item in result.duplicate_pages] == [2, 3]
    assert not result.can_export
    assert result.excluded_count == 1

    valid = SplitState(
        documents=[
            Segment(id="a", title="A", pages=[1, 2, 3]),
            Segment(id="b", title="B", pages=[5, 6]),
        ],
        excluded_pages=[4],
    )
    result = validate_split(valid, 6)
    assert result.can_export
    assert result.missing_ranges == []
    assert result.excluded_ranges == ["4"]


def test_normalize_split_assigns_ids_and_sorts() -> None:
    split = normalize_split(
        SplitState(
            documents=[Segment(id="a", title="", pages=[3, 1, 2, 2])],
            excluded_pages=[4, 4],
        ),
        4,
    )
    assert split.documents[0].title == "Document 1"
    assert split.documents[0].pages == [1, 2, 3]
    assert split.excluded_pages == [4]


def test_default_split_starts_unassigned() -> None:
    split = default_split("Example.pdf", 4)
    assert split.documents == []
    assert split.excluded_pages == []
    validation = validate_split(split, 4)
    assert validation.unassigned_pages == [1, 2, 3, 4]
    assert not validation.can_export


def test_yaml_round_trip_with_exclusions() -> None:
    source = """\
version: 1
source: source.pdf
excluded_pages: "6, 9-10"
documents:
  - title: First
    pages: "1-5"
  - title: Second
    pages: "7-8"
"""
    split, warnings = parse_split_yaml(source, page_count=10, source_filename="source.pdf")
    assert not warnings
    assert format_ranges(split.excluded_pages) == "6, 9-10"
    assert format_ranges(split.documents[0].pages) == "1-5"

    dumped = dump_split_yaml(split, source_filename="source.pdf")
    reparsed, _ = parse_split_yaml(dumped, page_count=10, source_filename="source.pdf")
    assert reparsed.excluded_pages == split.excluded_pages
    assert [document.title for document in reparsed.documents] == ["First", "Second"]


def test_yaml_import_reports_errors_and_warnings() -> None:
    source = """\
version: 1
source: different.pdf
documents:
  - title: First
    pages: "1-3"
  - title: Second
    pages: "4"
"""
    split, warnings = parse_split_yaml(source, page_count=5, source_filename="source.pdf")
    assert split.documents[0].pages == [1, 2, 3]
    assert any("does not match" in warning for warning in warnings)

    try:
        parse_split_yaml(
            "documents:\n  - title: X\n    pages: 9\n",
            page_count=5,
            source_filename="source.pdf",
        )
    except YamlImportError as exc:
        assert "outside" in str(exc)
    else:
        raise AssertionError("expected YAML validation error")

    try:
        parse_split_yaml(
            "documents:\n  - title: X\n    pages: 1\nextra_key: nope\n",
            page_count=5,
            source_filename="source.pdf",
        )
    except YamlImportError as exc:
        assert "Unknown top-level key" in str(exc)
    else:
        raise AssertionError("expected unknown key error")
