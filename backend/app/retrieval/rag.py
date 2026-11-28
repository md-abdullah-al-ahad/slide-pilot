"""Cross-slide prerequisite and syllabus relevance RAG strategies."""

from abc import ABC, abstractmethod
from collections import Counter
from collections.abc import Sequence
import math
import re

from app.models import CrossReference, SlideContent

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


def _tokenize(text: str) -> list[str]:
    """Extract normalized search tokens from slide or syllabus text."""
    tokens = [
        tok.lower()
        for tok in re.findall(r"[A-Za-z0-9]+", text)
        if len(tok) >= 2 and tok.lower() not in _STOPWORDS
    ]
    return tokens


def _char_trigrams(text: str) -> Counter[str]:
    cleaned = re.sub(r"\s+", " ", text.lower()).strip()
    if len(cleaned) < 3:
        return Counter([cleaned]) if cleaned else Counter()
    return Counter(cleaned[i : i + 3] for i in range(len(cleaned) - 2))


def _cosine_similarity(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    common = set(a.keys()) & set(b.keys())
    if not common:
        return 0.0
    dot = sum(a[k] * b[k] for k in common)
    norm_a = math.sqrt(sum(v * v for v in a.values()))
    norm_b = math.sqrt(sum(v * v for v in b.values()))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class RetrievalStrategy(ABC):
    """Strategy interface for syllabus matching and cross-slide prerequisite retrieval."""

    name: str

    @abstractmethod
    def score_syllabus_relevance(
        self, slides: Sequence[SlideContent], syllabus_text: str
    ) -> dict[int, float]:
        """Return normalized [0.0, 1.0] relevance scores per slide number."""

    @abstractmethod
    def find_prerequisites(
        self,
        target_slide: SlideContent,
        earlier_slides: Sequence[SlideContent],
        top_k: int = 2,
    ) -> tuple[CrossReference, ...]:
        """Find earlier foundational slides referenced by or prerequisite to target_slide."""


def _split_queries(syllabus_text: str) -> list[str]:
    return [line.strip() for line in syllabus_text.splitlines() if line.strip()]


def _bm25_scores(docs: list[list[str]], query_tokens: list[str], k1: float = 1.5, b: float = 0.75) -> list[float]:
    n_docs = len(docs)
    if n_docs == 0 or not query_tokens:
        return [0.0] * n_docs

    avg_dl = sum(len(d) for d in docs) / n_docs or 1.0
    df: Counter[str] = Counter()
    tfs: list[Counter[str]] = []
    for doc in docs:
        tf = Counter(doc)
        tfs.append(tf)
        for term in tf:
            df[term] += 1

    scores: list[float] = []
    unique_query = list(dict.fromkeys(query_tokens))
    for doc, tf in zip(docs, tfs):
        dl = len(doc)
        total = 0.0
        for q in unique_query:
            freq = tf.get(q, 0)
            if freq == 0:
                continue
            idf = math.log(1.0 + (n_docs - df[q] + 0.5) / (df[q] + 0.5))
            denom = freq + k1 * (1.0 - b + b * (dl / avg_dl))
            total += idf * ((freq * (k1 + 1.0)) / denom)
        scores.append(total)
    return scores


def rank_passages(query: str, passages: dict[str, str]) -> list[tuple[str, str]]:
    """Return positively matched passages in BM25 order with deterministic ties."""
    scores = _bm25_scores([_tokenize(text) for text in passages.values()], _tokenize(query))
    ranked = sorted(zip(passages, scores), key=lambda entry: (-entry[1], entry[0]))
    return [(key, passages[key]) for key, score in ranked if score > 0]


def _build_cross_ref(
    earlier: SlideContent, target: SlideContent, score: float
) -> CrossReference:
    shared = tuple(
        sorted(
            set(t.lower() for t in earlier.key_terms)
            & set(_tokenize(target.raw_text)),
            key=str.lower,
        )[:4]
    )
    if not shared:
        shared = tuple(
            sorted(set(_tokenize(earlier.title)) & set(_tokenize(target.raw_text)))[:3]
        )
    terms_str = ", ".join(shared) if shared else earlier.title
    return CrossReference(
        from_slide_no=earlier.slide_no,
        to_slide_no=target.slide_no,
        shared_terms=shared,
        score=round(score, 4),
        note=f"Review '{earlier.title}' (Slide {earlier.slide_no}) for background on {terms_str}.",
    )


class Bm25SlideRetrievalStrategy(RetrievalStrategy):
    """Okapi BM25 lexical retrieval across slides and syllabus topics."""

    name = "bm25"

    def score_syllabus_relevance(
        self, slides: Sequence[SlideContent], syllabus_text: str
    ) -> dict[int, float]:
        queries = _split_queries(syllabus_text)
        result = {s.slide_no: 0.0 for s in slides}
        if not queries or not slides:
            return result

        docs = [[] if s.is_boilerplate else _tokenize(s.raw_text) for s in slides]
        max_raw_per_slide = [0.0] * len(slides)
        for query in queries:
            q_tokens = _tokenize(query)
            scores = _bm25_scores(docs, q_tokens)
            for idx, val in enumerate(scores):
                if val > max_raw_per_slide[idx]:
                    max_raw_per_slide[idx] = val

        peak = max(max_raw_per_slide, default=0.0)
        if peak <= 0.0:
            return result
        for slide, raw in zip(slides, max_raw_per_slide):
            result[slide.slide_no] = round(raw / peak, 4)
        return result

    def find_prerequisites(
        self,
        target_slide: SlideContent,
        earlier_slides: Sequence[SlideContent],
        top_k: int = 2,
    ) -> tuple[CrossReference, ...]:
        candidates = [
            s for s in earlier_slides if s.slide_no < target_slide.slide_no and not s.is_boilerplate
        ]
        if not candidates or target_slide.is_boilerplate:
            return ()

        docs = [_tokenize(s.raw_text) for s in candidates]
        query_tokens = _tokenize(f"{target_slide.title} {' '.join(target_slide.key_terms)}")
        scores = _bm25_scores(docs, query_tokens)
        peak = max(scores, default=0.0)
        if peak <= 0.0:
            return ()

        ranked = sorted(
            ((score / peak, cand) for cand, score in zip(candidates, scores) if score > 0.0),
            key=lambda item: (-item[0], item[1].slide_no),
        )
        return tuple(_build_cross_ref(cand, target_slide, sc) for sc, cand in ranked[:top_k] if sc >= 0.25)


class HybridLexicalCharNgramStrategy(RetrievalStrategy):
    """Combines BM25 lexical matching with character 3-gram cosine similarity."""

    name = "hybrid"

    def __init__(self) -> None:
        self._bm25 = Bm25SlideRetrievalStrategy()

    def score_syllabus_relevance(
        self, slides: Sequence[SlideContent], syllabus_text: str
    ) -> dict[int, float]:
        bm25_norm = self._bm25.score_syllabus_relevance(slides, syllabus_text)
        queries = _split_queries(syllabus_text)
        if not queries or not slides:
            return bm25_norm

        query_grams = [_char_trigrams(q) for q in queries]
        raw_hybrid: dict[int, float] = {}
        for slide in slides:
            if slide.is_boilerplate:
                raw_hybrid[slide.slide_no] = 0.0
                continue
            s_gram = _char_trigrams(slide.raw_text)
            ngram_score = max((_cosine_similarity(s_gram, qg) for qg in query_grams), default=0.0)
            raw_hybrid[slide.slide_no] = 0.55 * bm25_norm[slide.slide_no] + 0.45 * ngram_score

        peak = max(raw_hybrid.values(), default=0.0)
        if peak <= 0.0:
            return {s.slide_no: 0.0 for s in slides}
        return {k: round(v / peak, 4) for k, v in raw_hybrid.items()}

    def find_prerequisites(
        self,
        target_slide: SlideContent,
        earlier_slides: Sequence[SlideContent],
        top_k: int = 2,
    ) -> tuple[CrossReference, ...]:
        candidates = [
            s for s in earlier_slides if s.slide_no < target_slide.slide_no and not s.is_boilerplate
        ]
        if not candidates or target_slide.is_boilerplate:
            return ()

        bm25_docs = [_tokenize(s.raw_text) for s in candidates]
        bm25_raw = _bm25_scores(bm25_docs, _tokenize(target_slide.raw_text))
        bm25_peak = max(bm25_raw, default=0.0) or 1.0
        target_gram = _char_trigrams(target_slide.raw_text)

        scored: list[tuple[float, SlideContent]] = []
        for cand, raw in zip(candidates, bm25_raw):
            combined = 0.6 * (raw / bm25_peak) + 0.4 * _cosine_similarity(_char_trigrams(cand.raw_text), target_gram)
            if combined >= 0.25:
                scored.append((combined, cand))

        scored.sort(key=lambda item: (-item[0], item[1].slide_no))
        return tuple(_build_cross_ref(cand, target_slide, sc) for sc, cand in scored[:top_k])


def get_retrieval_strategy(name: str) -> RetrievalStrategy:
    """Resolve retrieval strategy implementation by name."""
    key = name.strip().lower()
    if key == "bm25":
        return Bm25SlideRetrievalStrategy()
    if key == "hybrid":
        return HybridLexicalCharNgramStrategy()
    raise ValueError(f"Unsupported retrieval strategy '{name}'. Use 'bm25' or 'hybrid'.")
