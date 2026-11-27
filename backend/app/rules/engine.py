"""Deterministic rules for slide study depth classification and time-budget packing."""

from dataclasses import replace

from app.models import CrossReference, ParsedDeck, PhaseDraft, SlideAnalysis
from app.retrieval.rag import RetrievalStrategy

_TIER_FLOOR = {"skim": 1, "core": 3, "deep_dive": 6}
_TIER_RANK = {"skim": 0, "core": 1, "deep_dive": 2}


def analyze_slides(deck: ParsedDeck, syllabus_scores: dict[int, float]) -> tuple[SlideAnalysis, ...]:
    """Score every slide deterministically and assign depth tier + raw recommended minutes."""
    analyses: list[SlideAnalysis] = []
    for slide in deck.slides:
        syllabus_score = max(0.0, min(1.0, syllabus_scores.get(slide.slide_no, 0.0)))
        if slide.is_boilerplate:
            analyses.append(
                SlideAnalysis(
                    slide_no=slide.slide_no,
                    title=slide.title,
                    density_score=0.0,
                    syllabus_score=0.0,
                    depth_tier="skip",
                    recommended_minutes=0,
                    allocated_minutes=0,
                    deferred=False,
                    reason_tags=("boilerplate",),
                )
            )
            continue

        word_norm = min(slide.word_count / 90.0, 1.0)
        bullet_norm = min(slide.bullet_count / 6.0, 1.0)
        formula_norm = min(slide.formula_token_count / 6.0, 1.0)
        code_norm = min(slide.code_line_count / 12.0, 1.0)
        base_density = 0.30 * word_norm + 0.15 * bullet_norm + 0.30 * formula_norm + 0.25 * code_norm
        density_score = round(min(1.0, base_density + 0.25 * syllabus_score), 4)

        if density_score < 0.30:
            depth_tier = "skim"
            rec_minutes = round(2 + 2 * (density_score / 0.30))
        elif density_score < 0.65:
            depth_tier = "core"
            rec_minutes = round(5 + 5 * ((density_score - 0.30) / 0.35))
        else:
            depth_tier = "deep_dive"
            rec_minutes = round(11 + 9 * ((density_score - 0.65) / 0.35))

        tags: list[str] = []
        if slide.formula_token_count > 0:
            tags.append("formulas")
        if slide.code_line_count > 0:
            tags.append("code")
        if syllabus_score >= 0.45:
            tags.append("syllabus_match")
        if density_score >= 0.65:
            tags.append("dense_concepts")
        if not tags:
            tags.append("conceptual")

        analyses.append(
            SlideAnalysis(
                slide_no=slide.slide_no,
                title=slide.title,
                density_score=density_score,
                syllabus_score=round(syllabus_score, 4),
                depth_tier=depth_tier,
                recommended_minutes=rec_minutes,
                allocated_minutes=rec_minutes,
                deferred=False,
                reason_tags=tuple(tags),
            )
        )
    return tuple(analyses)


def _priority(analysis: SlideAnalysis, concentration_power: float) -> float:
    base = max(0.05, analysis.density_score + 0.35 * analysis.syllabus_score)
    return base ** concentration_power


def _distribute_budget(
    active: list[SlideAnalysis],
    available_minutes: int,
    concentration_power: float,
) -> dict[int, int]:
    """Allocate exactly <= available_minutes across active slides respecting floors."""
    if len(active) == 1 and _TIER_FLOOR[active[0].depth_tier] > available_minutes:
        return {active[0].slide_no: available_minutes}

    alloc = {a.slide_no: _TIER_FLOOR[a.depth_tier] for a in active}
    remaining = available_minutes - sum(alloc.values())
    if remaining <= 0:
        return alloc

    weights = {a.slide_no: _priority(a, concentration_power) for a in active}
    total_weight = sum(weights.values()) or 1.0
    exact_extras = {s_no: (weights[s_no] / total_weight) * remaining for s_no in alloc}
    floored = {s_no: int(exact_extras[s_no]) for s_no in alloc}
    for s_no, extra in floored.items():
        alloc[s_no] += extra

    leftover = remaining - sum(floored.values())
    if leftover > 0:
        remainders = sorted(
            alloc.keys(),
            key=lambda s_no: (-(exact_extras[s_no] - floored[s_no]), -weights[s_no], s_no),
        )
        for s_no in remainders[:leftover]:
            alloc[s_no] += 1
    return alloc


def _group_into_phases(
    deck: ParsedDeck,
    active_analyses: list[SlideAnalysis],
    retrieval: RetrievalStrategy,
    max_slides_per_phase: int = 4,
) -> tuple[PhaseDraft, ...]:
    """Group ordered active slides into thematic Study Phases with prerequisite links."""
    if not active_analyses:
        return ()

    groups: list[list[SlideAnalysis]] = []
    current: list[SlideAnalysis] = []
    for item in active_analyses:
        should_split = False
        if len(current) >= max_slides_per_phase:
            should_split = True
        elif (
            len(current) >= 2
            and item.depth_tier == "deep_dive"
            and all(prev.depth_tier != "deep_dive" for prev in current)
        ):
            should_split = True
        elif current and (item.slide_no - current[-1].slide_no) > 2:
            should_split = True

        if should_split:
            groups.append(current)
            current = [item]
        else:
            current.append(item)
    if current:
        groups.append(current)

    slide_by_no = {s.slide_no: s for s in deck.slides}
    drafts: list[PhaseDraft] = []
    for phase_idx, group in enumerate(groups, start=1):
        slide_nums = tuple(item.slide_no for item in group)
        primary_depth = max(group, key=lambda x: _TIER_RANK[x.depth_tier]).depth_tier
        first_slide_no = slide_nums[0]
        earlier = [s for s in deck.slides if s.slide_no < first_slide_no]

        seen_pairs: set[tuple[int, int]] = set()
        refs: list[CrossReference] = []
        for s_no in slide_nums:
            for ref in retrieval.find_prerequisites(slide_by_no[s_no], earlier, top_k=1):
                pair = (ref.from_slide_no, ref.to_slide_no)
                if pair not in seen_pairs:
                    seen_pairs.add(pair)
                    refs.append(ref)

        drafts.append(
            PhaseDraft(
                phase_index=phase_idx,
                slide_numbers=slide_nums,
                allocated_minutes=sum(item.allocated_minutes for item in group),
                primary_depth=primary_depth,
                cross_refs=tuple(refs[:3]),
            )
        )
    return tuple(drafts)


def pack_phases(
    deck: ParsedDeck,
    analyses: tuple[SlideAnalysis, ...],
    retrieval: RetrievalStrategy,
    available_minutes: int,
    concentration_power: float = 1.0,
    defer_skim_below: float = 0.0,
) -> tuple[tuple[SlideAnalysis, ...], tuple[PhaseDraft, ...]]:
    """Fit non-skip slides into available_minutes and group them into ordered phases."""
    if not (15 <= available_minutes <= 360):
        raise ValueError("available_minutes must be between 15 and 360.")

    active = [a for a in analyses if a.depth_tier != "skip"]
    if not active:
        raise ValueError("Deck contains only boilerplate slides and has no studyable content.")

    deferred_nos: set[int] = set()
    if defer_skim_below > 0.0:
        for item in active:
            if (
                len(active) - len(deferred_nos) > 1
                and item.depth_tier == "skim"
                and (item.density_score + item.syllabus_score) < defer_skim_below
            ):
                deferred_nos.add(item.slide_no)

    remaining_active = [a for a in active if a.slide_no not in deferred_nos]
    while (
        len(remaining_active) > 1
        and sum(_TIER_FLOOR[a.depth_tier] for a in remaining_active) > available_minutes
    ):
        victim = min(
            remaining_active,
            key=lambda a: (
                _TIER_RANK[a.depth_tier],
                _priority(a, concentration_power),
                -a.slide_no,
            ),
        )
        deferred_nos.add(victim.slide_no)
        remaining_active = [a for a in active if a.slide_no not in deferred_nos]

    alloc_map = _distribute_budget(remaining_active, available_minutes, concentration_power)

    updated: list[SlideAnalysis] = []
    active_updated: list[SlideAnalysis] = []
    for item in analyses:
        if item.depth_tier == "skip":
            updated.append(item)
        elif item.slide_no in deferred_nos:
            updated.append(replace(item, allocated_minutes=0, deferred=True))
        else:
            new_item = replace(item, allocated_minutes=alloc_map[item.slide_no], deferred=False)
            updated.append(new_item)
            active_updated.append(new_item)

    phases = _group_into_phases(deck, active_updated, retrieval)
    return tuple(updated), phases
