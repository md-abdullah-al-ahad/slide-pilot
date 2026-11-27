"""TDD tests for Module 1: Slide Ingestion & Structure Parser."""

from io import BytesIO

import pytest
from pypdf import PdfWriter

from app.ingestion.adapters import (
    IngestionError,
    MarkdownSlideAdapter,
    PdfSlideAdapter,
    TextSlideAdapter,
    get_slide_adapter,
)


def _make_pdf_bytes(page_texts: list[str]) -> bytes:
    """Create a minimal valid multi-page PDF with embedded text or blank pages."""
    writer = PdfWriter()
    for text in page_texts:
        page = writer.add_blank_page(width=612, height=792)
        if text:
            # Minimal PDF content stream drawing ASCII text via Helvetica Type1 font
            from pypdf.generic import (
                ArrayObject,
                DecodedStreamObject,
                DictionaryObject,
                NameObject,
            )

            font_dict = DictionaryObject(
                {
                    NameObject("/Type"): NameObject("/Font"),
                    NameObject("/Subtype"): NameObject("/Type1"),
                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                }
            )
            font_ref = writer._add_object(font_dict)
            resources = DictionaryObject(
                {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref})}
            )
            page[NameObject("/Resources")] = resources

            lines = text.splitlines()
            commands = ["BT", "/F1 12 Tf", "72 720 Td", "14 TL"]
            for idx, line in enumerate(lines):
                escaped = (
                    line.replace("\\", "\\\\")
                    .replace("(", "\\(")
                    .replace(")", "\\)")
                )
                if idx == 0:
                    commands.append(f"({escaped}) Tj")
                else:
                    commands.append(f"T* ({escaped}) Tj")
            commands.append("ET")
            stream = DecodedStreamObject()
            stream.set_data("\n".join(commands).encode("latin-1"))
            stream_ref = writer._add_object(stream)
            page[NameObject("/Contents")] = ArrayObject([stream_ref])

    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_markdown_adapter_splits_horizontal_rules_and_extracts_features() -> None:
    md = (
        "# Lecture 1: Search\n\nCSE 3207 AI\n\n---\n\n"
        "# Minimax Algorithm\n\n"
        "- Zero-sum optimal play: U(s) = max_a min_b f(s)\n"
        "- Time complexity O(b^m)\n\n"
        "```python\n"
        "def minimax(s):\n"
        "    return max(actions(s))\n"
        "```\n\n---\n\n"
        "# Thank You\n\nQuestions?"
    )
    deck = MarkdownSlideAdapter().parse(md.encode("utf-8"), "lecture1.md")

    assert deck.source_format == "markdown"
    assert deck.title == "Lecture 1: Search"
    assert len(deck.slides) == 3

    assert deck.slides[0].is_boilerplate is True
    assert deck.slides[1].title == "Minimax Algorithm"
    assert deck.slides[1].bullet_count >= 2
    assert deck.slides[1].formula_token_count >= 2
    assert deck.slides[1].code_line_count >= 2
    assert deck.slides[1].is_boilerplate is False
    assert deck.slides[2].is_boilerplate is True


def test_markdown_adapter_splits_headings_when_no_dividers_present() -> None:
    md = (
        "# Intro Slide\nOverview of course.\n\n"
        "## Core Theorem\nStatement of theorem with proof details and examples.\n\n"
        "## Complexity\nRuntime is O(n log n) across all balanced inputs."
    )
    deck = MarkdownSlideAdapter().parse(md.encode("utf-8"), "notes.md")

    assert len(deck.slides) == 3
    assert [s.slide_no for s in deck.slides] == [1, 2, 3]
    assert deck.slides[1].title == "Core Theorem"


def test_text_adapter_splits_slide_markers_and_blank_blocks() -> None:
    txt = (
        "Slide 1: Agenda\n- Topics\n- Schedule\n\n"
        "Slide 2: Alpha-Beta Pruning\n"
        "Maintain alpha <= beta bounds to prune redundant subtrees in O(b^(m/2))."
    )
    deck = TextSlideAdapter().parse(txt.encode("utf-8"), "slides.txt")

    assert deck.source_format == "txt"
    assert len(deck.slides) == 2
    assert deck.slides[0].is_boilerplate is True
    assert deck.slides[1].title == "Alpha-Beta Pruning"
    assert deck.slides[1].formula_token_count >= 1


def test_pdf_adapter_extracts_multi_page_text() -> None:
    pdf_bytes = _make_pdf_bytes(
        [
            "Outline\n- Minimax\n- Alpha-Beta",
            "Minimax Complexity\nTime complexity is O(b^m) and space is O(b*m).\n"
            "Formula: U(s) = max(v1, v2) where v1 >= 0.",
        ]
    )
    deck = PdfSlideAdapter().parse(pdf_bytes, "game_ai.pdf")

    assert deck.source_format == "pdf"
    assert len(deck.slides) == 2
    assert deck.slides[0].is_boilerplate is True
    assert deck.slides[1].slide_no == 2
    assert deck.slides[1].formula_token_count >= 2


def test_pdf_adapter_rejects_image_only_zero_text_pdf() -> None:
    blank_pdf = _make_pdf_bytes(["", "   "])
    with pytest.raises(IngestionError, match="no extractable text"):
        PdfSlideAdapter().parse(blank_pdf, "scanned.pdf")


def test_dense_slide_with_outline_title_is_not_boilerplate() -> None:
    body = " ".join(["concept"] * 40)
    md = f"# Outline\n\n{body}"
    deck = MarkdownSlideAdapter().parse(md.encode("utf-8"), "dense_outline.md")

    assert deck.slides[0].word_count >= 35
    assert deck.slides[0].is_boilerplate is False


def test_lecture_outline_heading_detected_as_boilerplate() -> None:
    md = "# Course Title\n\nCSE 3207\n\n---\n\n# Lecture Outline\n\n- Topic A\n- Topic B\n- Topic C"
    deck = MarkdownSlideAdapter().parse(md.encode("utf-8"), "outline.md")

    assert deck.slides[1].word_count < 35
    assert deck.slides[1].is_boilerplate is True


def test_adapter_factory_and_validation_reject_bad_inputs() -> None:
    assert isinstance(get_slide_adapter("deck.PDF"), PdfSlideAdapter)
    assert isinstance(get_slide_adapter("notes.md"), MarkdownSlideAdapter)
    assert isinstance(get_slide_adapter("raw.txt"), TextSlideAdapter)

    with pytest.raises(IngestionError, match="Unsupported file format"):
        get_slide_adapter("slides.pptx")

    with pytest.raises(IngestionError, match="empty"):
        MarkdownSlideAdapter().parse(b"   \n\t ", "empty.md")

    oversized = b"a" * (15 * 1024 * 1024 + 1)
    with pytest.raises(IngestionError, match="exceeds"):
        TextSlideAdapter().parse(oversized, "huge.txt")
