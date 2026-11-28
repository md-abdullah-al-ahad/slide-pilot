"""Text and source ranges shared by Final Exam extractors."""

from collections.abc import Iterable
from dataclasses import dataclass
from hashlib import sha256
import re
import unicodedata

from app.final_exam.models import PageEvidence, Source


def stable_id(prefix: str, *parts: str) -> str:
    return prefix + "-" + sha256("\0".join(parts).encode()).hexdigest()[:20]


def normalized(text: str) -> str:
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold()))


def phrase_in(phrase: str, text: str) -> bool:
    return bool(phrase) and f" {phrase} " in f" {text} "


@dataclass(frozen=True)
class Line:
    page: int
    number: int
    text: str


def lines(pages: Iterable[PageEvidence]) -> Iterable[Line]:
    for page in pages:
        for number, text in enumerate(page.text.splitlines(), 1):
            if text.strip():
                yield Line(page.number, number, text.rstrip())


def source(document_id: str, first: Line, last: Line | None = None, quote: str | None = None) -> Source:
    return Source(
        document_id=document_id, page=first.page, first_line=first.number,
        last_line=(last or first).number, quote=(first.text.strip() if quote is None else quote)[:500],
    )
