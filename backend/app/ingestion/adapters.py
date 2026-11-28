"""Adapters and deterministic structural extractors for lecture slide decks."""

from abc import ABC, abstractmethod
from io import BytesIO
from pathlib import Path
import re

from pypdf import PdfReader

from app.models import ParsedDeck, SlideContent

MAX_UPLOAD_BYTES = 15 * 1024 * 1024

_STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "that",
        "this",
        "from",
        "into",
        "when",
        "where",
        "which",
        "while",
        "are",
        "was",
        "were",
        "can",
        "will",
        "not",
        "all",
        "any",
        "one",
        "two",
        "use",
        "used",
        "using",
        "each",
        "such",
        "than",
        "then",
        "only",
        "also",
        "both",
        "more",
        "most",
        "have",
        "has",
        "had",
        "slide",
        "lecture",
    }
)

_BOILERPLATE_RE = re.compile(
    r"\b(?:outline|agenda|table of contents|contents|objectives|learning objectives|"
    r"references|bibliography|thank you|thanks|questions|q\s*&\s*a|summary|recap)\b|"
    r"^(?:lecture|week|module)\s*\d+\b",
    re.IGNORECASE,
)
_FORMULA_RE = re.compile(
    r"(?:\$\$?[^$\n]+\$\$?|"
    r"\bO\([^)\n]+\)|"
    r"(?:<=|>=|==|!=|=|\\sum|\\max|\\min|\\alpha|\\beta|\\approx|\\cdot))",
    re.IGNORECASE,
)
_BULLET_RE = re.compile(r"^\s*(?:[-*\u2022]|\d+[.)])\s+")
_CODE_LINE_RE = re.compile(r"^\s*(?:def |class |return |for |while |if |elif |else:|import |from )")


class IngestionError(ValueError):
    """Raised when an uploaded slide deck fails format or hygiene rules."""


def _validate_raw_bytes(raw_bytes: bytes, filename: str) -> None:
    """Enforce upload size and non-empty payload rules."""
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise IngestionError(f"File '{filename}' exceeds the 15 MB upload limit.")
    if not raw_bytes or not raw_bytes.strip():
        raise IngestionError(f"File '{filename}' is empty.")


def _clean_text(raw: str) -> str:
    """Normalize line endings and strip trailing whitespace."""
    return "\n".join(line.rstrip() for line in raw.replace("\r\n", "\n").splitlines()).strip()


def _extract_code_and_plain_lines(text: str) -> tuple[int, list[str]]:
    """Count lines inside fenced code blocks or code-like syntax and return non-fence lines."""
    in_fence = False
    code_lines = 0
    plain_lines: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            if stripped:
                code_lines += 1
            continue
        if _CODE_LINE_RE.match(line):
            code_lines += 1
        plain_lines.append(line)
    return code_lines, plain_lines


def _extract_key_terms(title: str, body: str, limit: int = 12) -> tuple[str, ...]:
    """Extract ordered, deduplicated domain terms from title, backticks, and body tokens."""
    seen: set[str] = set()
    ordered: list[str] = []

    def add_term(term: str) -> None:
        cleaned = term.strip(".,:;!?()[]{}\"'` ")
        lowered = cleaned.lower()
        if len(cleaned) < 3 or lowered in _STOPWORDS or lowered in seen:
            return
        seen.add(lowered)
        ordered.append(cleaned)

    for match in re.findall(r"`([^`\n]{2,40})`", f"{title}\n{body}"):
        add_term(match)

    for token in re.findall(r"[A-Za-z][A-Za-z0-9_-]{2,}", title):
        add_term(token)

    for token in re.findall(r"[A-Za-z][A-Za-z0-9_-]{3,}", body):
        add_term(token)
        if len(ordered) >= limit:
            break

    return tuple(ordered[:limit])


def extract_slide_features(slide_no: int, title: str, body: str) -> SlideContent:
    """Build a SlideContent with deterministic structural metrics for one slide."""
    clean_title = title.strip() or f"Slide {slide_no}"
    clean_body = _clean_text(body)
    combined = f"{clean_title}\n{clean_body}".strip()

    code_line_count, plain_lines = _extract_code_and_plain_lines(clean_body)
    bullet_count = sum(1 for line in plain_lines if _BULLET_RE.match(line))
    formula_token_count = len(_FORMULA_RE.findall(combined))
    words = re.findall(r"\b\w+\b", combined)
    word_count = len(words)

    is_boilerplate = word_count < 35 and (
        bool(_BOILERPLATE_RE.search(clean_title))
        or (slide_no == 1 and word_count < 20 and formula_token_count == 0 and code_line_count == 0)
    )

    return SlideContent(
        slide_no=slide_no,
        title=clean_title,
        raw_text=combined,
        word_count=word_count,
        bullet_count=bullet_count,
        formula_token_count=formula_token_count,
        code_line_count=code_line_count,
        key_terms=_extract_key_terms(clean_title, clean_body),
        is_boilerplate=is_boilerplate,
    )


def _split_heading_and_body(block: str, slide_no: int) -> tuple[str, str]:
    """Extract the first non-empty heading/line as title and remaining text as body."""
    lines = [line for line in block.splitlines() if line.strip() or True]
    title = ""
    body_start = 0
    for idx, line in enumerate(lines):
        stripped = line.strip()
        if not stripped:
            continue
        title = re.sub(r"^#{1,6}\s+", "", stripped)
        title = re.sub(r"^Slide\s+\d+\s*[:.-]\s*", "", title, flags=re.IGNORECASE)
        body_start = idx + 1
        break
    body = "\n".join(lines[body_start:]).strip()
    return (title or f"Slide {slide_no}"), body


class SlideSourceAdapter(ABC):
    """Adapter interface normalizing different lecture deck formats into a ParsedDeck."""

    @abstractmethod
    def parse(self, raw_bytes: bytes, filename: str) -> ParsedDeck:
        """Parse raw file bytes into a validated ParsedDeck."""


def extract_pdf_pages(
    raw_bytes: bytes, filename: str, *, max_pages: int | None = None
) -> tuple[str, ...]:
    """Extract text in physical page order, including pages with no text layer."""
    try:
        reader = PdfReader(BytesIO(raw_bytes))
    except Exception as exc:
        raise IngestionError(f"Failed to read PDF '{filename}': {exc}") from exc

    if not reader.pages:
        raise IngestionError(f"PDF '{filename}' has no pages.")
    if max_pages is not None and len(reader.pages) > max_pages:
        raise IngestionError(f"PDF exceeds the {max_pages}-page workspace limit.")
    return tuple(_clean_text(page.extract_text() or "") for page in reader.pages)


class PdfSlideAdapter(SlideSourceAdapter):
    """Extracts per-page text from text-embedded PDF lecture slides."""

    def parse(self, raw_bytes: bytes, filename: str) -> ParsedDeck:
        _validate_raw_bytes(raw_bytes, filename)
        return self.from_pages(extract_pdf_pages(raw_bytes, filename), filename)

    @staticmethod
    def from_pages(pages: tuple[str, ...], filename: str) -> ParsedDeck:
        """Project physical pages to the existing CT slide numbering."""
        slides: list[SlideContent] = []
        for extracted in pages:
            if not extracted:
                continue
            slide_no = len(slides) + 1
            title, body = _split_heading_and_body(extracted, slide_no)
            slides.append(extract_slide_features(slide_no, title, body))

        if not slides:
            raise IngestionError(
                f"PDF '{filename}' contains no extractable text; scanned image-only PDFs are not supported."
            )

        deck_title = slides[0].title or Path(filename).stem
        return ParsedDeck(title=deck_title, source_format="pdf", slides=tuple(slides))


class MarkdownSlideAdapter(SlideSourceAdapter):
    """Splits Markdown decks on '---' dividers or top-level headings outside code fences."""

    def parse(self, raw_bytes: bytes, filename: str) -> ParsedDeck:
        _validate_raw_bytes(raw_bytes, filename)
        text = _clean_text(raw_bytes.decode("utf-8", errors="replace"))
        if not text:
            raise IngestionError(f"Markdown file '{filename}' is empty.")

        blocks = self._split_blocks(text)
        slides = tuple(
            extract_slide_features(idx, *(_split_heading_and_body(block, idx)))
            for idx, block in enumerate(blocks, start=1)
        )
        if not slides:
            raise IngestionError(f"Markdown file '{filename}' has no readable slides.")
        return ParsedDeck(title=slides[0].title or Path(filename).stem, source_format="markdown", slides=slides)

    def _split_blocks(self, text: str) -> list[str]:
        has_divider = bool(re.search(r"(?m)^\s*---\s*$", text))
        blocks: list[str] = []
        current: list[str] = []
        in_fence = False

        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("```"):
                in_fence = not in_fence
            if not in_fence:
                if has_divider and stripped == "---":
                    chunk = "\n".join(current).strip()
                    if chunk:
                        blocks.append(chunk)
                    current = []
                    continue
                if not has_divider and re.match(r"^#{1,2}\s+", stripped) and any(c.strip() for c in current):
                    blocks.append("\n".join(current).strip())
                    current = [line]
                    continue
            current.append(line)

        tail = "\n".join(current).strip()
        if tail:
            blocks.append(tail)
        return blocks


class TextSlideAdapter(SlideSourceAdapter):
    """Splits plain text decks on 'Slide N:' markers or blank-line sections."""

    def parse(self, raw_bytes: bytes, filename: str) -> ParsedDeck:
        _validate_raw_bytes(raw_bytes, filename)
        text = _clean_text(raw_bytes.decode("utf-8", errors="replace"))
        if not text:
            raise IngestionError(f"Text file '{filename}' is empty.")

        if re.search(r"(?im)^Slide\s+\d+\s*[:.-]", text):
            raw_blocks = re.split(r"(?im)(?=^Slide\s+\d+\s*[:.-])", text)
        else:
            raw_blocks = re.split(r"\n\s*\n", text)

        blocks = [b.strip() for b in raw_blocks if b.strip()]
        slides = tuple(
            extract_slide_features(idx, *(_split_heading_and_body(block, idx)))
            for idx, block in enumerate(blocks, start=1)
        )
        if not slides:
            raise IngestionError(f"Text file '{filename}' has no readable slides.")
        return ParsedDeck(title=slides[0].title or Path(filename).stem, source_format="txt", slides=slides)


def get_slide_adapter(filename: str) -> SlideSourceAdapter:
    """Select the appropriate SlideSourceAdapter for the uploaded filename."""
    ext = Path(filename).suffix.lower()
    if ext == ".pdf":
        return PdfSlideAdapter()
    if ext in {".md", ".markdown"}:
        return MarkdownSlideAdapter()
    if ext == ".txt":
        return TextSlideAdapter()
    raise IngestionError(f"Unsupported file format '{ext or 'unknown'}'. Use .pdf, .md, or .txt.")
