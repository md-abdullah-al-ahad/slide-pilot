"""TDD tests for Modules 2 & 3: Deterministic Rules, Budget Packer, and Cross-Slide/Syllabus RAG."""

from pathlib import Path

import pytest

from app.ingestion.adapters import MarkdownSlideAdapter
from app.retrieval.rag import (
    Bm25SlideRetrievalStrategy,
    HybridLexicalCharNgramStrategy,
    get_retrieval_strategy,
)
from app.rules.engine import analyze_slides, pack_phases


def _load_demo_deck():
    fixture_dir = Path(__file__).resolve().parent.parent / "fixtures"
    raw = (fixture_dir / "adversarial_search_demo.md").read_bytes()
    return MarkdownSlideAdapter().parse(raw, "adversarial_search_demo.md")


def test_retrieval_strategies_boost_matching_syllabus_slides_and_handle_empty() -> None:
    deck = _load_demo_deck()
    syllabus = "Alpha-Beta pruning condition and best-case complexity O(b^(m/2))"

    bm25 = Bm25SlideRetrievalStrategy()
    hybrid = HybridLexicalCharNgramStrategy()

    bm25_scores = bm25.score_syllabus_relevance(deck.slides, syllabus)
    hybrid_scores = hybrid.score_syllabus_relevance(deck.slides, syllabus)

    # Slides 9, 10, 11 cover Alpha-Beta pruning; slide 15 is Thank You
    assert max(bm25_scores[9], bm25_scores[10], bm25_scores[11]) > bm25_scores[15]
    assert max(hybrid_scores[9], hybrid_scores[10], hybrid_scores[11]) > hybrid_scores[15]

    empty_scores = bm25.score_syllabus_relevance(deck.slides, "   \n ")
    assert all(score == 0.0 for score in empty_scores.values())

    with pytest.raises(ValueError, match="Unsupported retrieval strategy"):
        get_retrieval_strategy("unknown")


def test_cross_slide_prerequisites_link_only_earlier_slides() -> None:
    deck = _load_demo_deck()
    bm25 = get_retrieval_strategy("bm25")

    # Slide 9 motivates Alpha-Beta pruning referencing Minimax from earlier slides (6-8)
    alpha_beta_slide = deck.slides[8]
    earlier = [s for s in deck.slides if s.slide_no < alpha_beta_slide.slide_no]
    refs = bm25.find_prerequisites(alpha_beta_slide, earlier, top_k=2)

    assert len(refs) >= 1
    assert all(ref.from_slide_no < alpha_beta_slide.slide_no for ref in refs)
    assert all(ref.to_slide_no == alpha_beta_slide.slide_no for ref in refs)


def test_analyze_slides_assigns_skip_to_boilerplate_and_deep_dive_to_formula_code_slides() -> None:
    deck = _load_demo_deck()
    syllabus = "Minimax algorithm\nAlpha-Beta pruning"
    scores = Bm25SlideRetrievalStrategy().score_syllabus_relevance(deck.slides, syllabus)
    analyses = analyze_slides(deck, scores)

    by_no = {a.slide_no: a for a in analyses}
    assert by_no[1].depth_tier == "skip"
    assert by_no[1].recommended_minutes == 0
    assert by_no[2].depth_tier == "skip"
    assert by_no[15].depth_tier == "skip"

    # Slide 10 (Alpha-Beta Pruning Algorithm with code + formulas + syllabus match)
    assert by_no[10].depth_tier == "deep_dive"
    assert by_no[10].recommended_minutes >= 11


def test_pack_phases_enforces_strict_minute_ceiling_on_tight_15_min_budget() -> None:
    deck = _load_demo_deck()
    retrieval = get_retrieval_strategy("hybrid")
    scores = retrieval.score_syllabus_relevance(deck.slides, "Alpha-Beta pruning")
    analyses = analyze_slides(deck, scores)

    updated, phases = pack_phases(
        deck=deck,
        analyses=analyses,
        retrieval=retrieval,
        available_minutes=15,
        concentration_power=2.0,
        defer_skim_below=0.28,
    )

    total_allocated = sum(a.allocated_minutes for a in updated)
    assert total_allocated <= 15
    assert total_allocated == sum(p.allocated_minutes for p in phases)
    assert any(a.deferred for a in updated if a.depth_tier != "skip")
    assert len(phases) >= 1


def test_pack_phases_invalid_budget_raises() -> None:
    deck = _load_demo_deck()
    retrieval = get_retrieval_strategy("bm25")
    analyses = analyze_slides(deck, {s.slide_no: 0.0 for s in deck.slides})

    with pytest.raises(ValueError, match="available_minutes"):
        pack_phases(deck, analyses, retrieval, available_minutes=5)
