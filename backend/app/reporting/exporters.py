"""Factory Method exporters producing Markdown, JSON, and ICS calendar schedules."""

from abc import ABC, abstractmethod
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
import json

from app.models import StudyPlan


class StudyPlanExporter(ABC):
    """Abstract exporter formatting a StudyPlan into a concrete output artifact."""

    content_type: str
    file_extension: str

    @abstractmethod
    def export(self, plan: StudyPlan) -> str:
        """Render the StudyPlan as a formatted string."""


class MarkdownPlanExporter(StudyPlanExporter):
    content_type = "text/markdown; charset=utf-8"
    file_extension = "md"

    def export(self, plan: StudyPlan) -> str:
        lines = [
            f"# Study Plan: {plan.title}",
            "",
            f"- **Mode:** {plan.study_mode}",
            f"- **Retrieval:** {plan.retrieval_strategy}",
            f"- **Budget:** {plan.total_allocated_minutes} / {plan.available_minutes} min",
            "",
            "## Study Phases",
            "",
        ]
        for phase in plan.phases:
            slide_span = (
                f"Slide {phase.slide_numbers[0]}"
                if len(phase.slide_numbers) == 1
                else f"Slides {phase.slide_numbers[0]}-{phase.slide_numbers[-1]}"
            )
            status = "[x]" if phase.completed else "[ ]"
            lines.extend(
                [
                    f"### {status} {phase.phase_title} ({slide_span} | {phase.allocated_minutes} min | {phase.primary_depth})",
                    f"- **Concepts:** {', '.join(phase.concepts_to_study)}",
                    f"- **Focus:** {phase.what_to_focus}",
                    f"- **Skim:** {phase.what_to_skim}",
                ]
            )
            if phase.cross_refs:
                lines.append(
                    f"- **Prerequisites:** {' '.join(r.note for r in phase.cross_refs)}"
                )
            lines.append("- **Self-Check:**")
            for q in phase.self_check_questions:
                lines.append(f"  - {q}")
            lines.append("")
        return "\n".join(lines).strip() + "\n"


class JsonPlanExporter(StudyPlanExporter):
    content_type = "application/json; charset=utf-8"
    file_extension = "json"

    def export(self, plan: StudyPlan) -> str:
        payload = {
            "id": plan.id,
            "title": plan.title,
            "study_mode": plan.study_mode,
            "retrieval_strategy": plan.retrieval_strategy,
            "available_minutes": plan.available_minutes,
            "total_allocated_minutes": plan.total_allocated_minutes,
            "created_at": plan.created_at,
            "slide_analyses": [asdict(a) for a in plan.slide_analyses],
            "phases": [asdict(p) for p in plan.phases],
        }
        return json.dumps(payload, indent=2)


class IcsCalendarExporter(StudyPlanExporter):
    content_type = "text/calendar; charset=utf-8"
    file_extension = "ics"

    def export(self, plan: StudyPlan) -> str:
        try:
            cursor = datetime.fromisoformat(plan.created_at.replace("Z", "+00:00"))
        except ValueError:
            cursor = datetime.now(timezone.utc)

        lines = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//SlidePilot//CSE3206//EN",
        ]
        for phase in plan.phases:
            duration = max(1, phase.allocated_minutes)
            end = cursor + timedelta(minutes=duration)
            summary = f"{phase.phase_title} ({phase.primary_depth})".replace(",", "\\,")
            desc = f"Concepts: {', '.join(phase.concepts_to_study)}".replace(",", "\\,")
            lines.extend(
                [
                    "BEGIN:VEVENT",
                    f"UID:{phase.id}@slidepilot.local",
                    f"DTSTAMP:{cursor.strftime('%Y%m%dT%H%M%SZ')}",
                    f"DTSTART:{cursor.strftime('%Y%m%dT%H%M%SZ')}",
                    f"DTEND:{end.strftime('%Y%m%dT%H%M%SZ')}",
                    f"SUMMARY:{summary}",
                    f"DESCRIPTION:{desc}",
                    "END:VEVENT",
                ]
            )
            cursor = end + timedelta(minutes=5)
        lines.append("END:VCALENDAR")
        return "\r\n".join(lines) + "\r\n"


class PlanExporterFactory:
    """Creational Factory Method instantiating StudyPlanExporter by format."""

    @staticmethod
    def create(fmt: str) -> StudyPlanExporter:
        key = fmt.strip().lower()
        if key in {"md", "markdown"}:
            return MarkdownPlanExporter()
        if key == "json":
            return JsonPlanExporter()
        if key == "ics":
            return IcsCalendarExporter()
        raise ValueError(f"Unsupported export format '{fmt}'. Use markdown, json, or ics.")
