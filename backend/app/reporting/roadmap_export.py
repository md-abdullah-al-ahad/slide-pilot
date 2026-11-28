"""Markdown, JSON and calendar exports for Final Exam roadmaps."""

from datetime import timedelta, timezone
from urllib.parse import quote

from app.final_exam.models import Source
from app.preparation.models import RoadmapView
from app.preparation.scheduler import day_start

_FORMATS = {
    "markdown": ("text/markdown; charset=utf-8", "md"),
    "json": ("application/json; charset=utf-8", "json"),
    "ics": ("text/calendar; charset=utf-8", "ics"),
}


def _source(
    ref: Source, base: str, course_id: str, documents: dict[str, tuple[str, str]],
) -> tuple[str, str]:
    name, kind = documents.get(ref.document_id, ("Original document", "pdf"))
    url = f"{base}/api/courses/{quote(course_id, safe='')}/documents/{quote(ref.document_id, safe='')}/original"
    if kind == "pdf":
        return f"{name}, page {ref.page}", url + f"#page={ref.page}"
    lines = f", lines {ref.first_line}–{ref.last_line}" if ref.first_line else ""
    return name + lines, url


def _escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


def _fold(line: str) -> str:
    rows = []
    current = ""
    size = 0
    for char in line:
        length = len(char.encode("utf-8"))
        if size + length > 75:
            rows.append(current)
            current, size = " ", 1
        current += char
        size += length
    rows.append(current)
    return "\r\n".join(rows)


def export_roadmap(
    fmt: str, view: RoadmapView, base: str, course_id: str, documents: dict[str, tuple[str, str]],
) -> tuple[str, str, str]:
    key = "markdown" if fmt == "md" else fmt
    if key not in _FORMATS:
        raise ValueError("Use markdown, json, or ics for the export format.")
    media, extension = _FORMATS[key]
    revision = view.revision
    schedule = revision.schedule
    if key == "json":
        return view.model_dump_json(indent=2), media, extension

    def anchor(ref: Source) -> tuple[str, str]:
        return _source(ref, base, course_id, documents)

    questions = {item.id: item for item in schedule.questions}
    topic_map = {topic.id: topic for topic in schedule.topics}
    if key == "markdown":
        text = [
            "# Final Exam Preparation Roadmap", "",
            f"Examination date **{revision.settings.exam_date}** · Revision **{revision.number}** · {revision.settings.timezone}",
            f"Strategy **{schedule.strategy.replace('_', ' ')}**. {schedule.strategy_reason}",
            f"Scheduled **{schedule.scheduled_minutes} of {schedule.available_minutes} available minutes**.", "",
            "## Topics and risks", "",
        ]
        for topic in schedule.topics:
            text += [
                f"### {topic.title}",
                f"- Academic Importance {topic.academic_importance:g} · Exam Preparation Priority {topic.exam_priority:g}",
                f"- {topic.status.capitalize()} · {(topic.scheduled_depth or topic.target_depth).replace('_', ' ')} · {topic.scheduled_minutes} minutes",
                f"- {topic.explanation}",
            ]
            if topic.prerequisite_ids:
                text.append("- Prerequisites " + ", ".join(topic_map[key].title for key in topic.prerequisite_ids if key in topic_map))
            text.extend(f"- {risk}" for risk in (topic.academic_risk, topic.exam_risk) if risk)
            for action in topic.guidance.actions:
                text.extend([f"- {action.instruction}", f"  - Completion check. {action.completion}"])
            text.extend(f"- [{label}]({url})" for label, url in map(anchor, topic.guidance.sources))
            for identifier in topic.question_ids:
                item = questions[identifier]
                text.append(f"- Question {item.label} ({item.year or 'year unknown'}) · {item.role.replace('_', ' ')}. {item.text}")
                text.extend(f"  - [{label}]({url})" for label, url in map(anchor, item.sources))
            text.append("")
        text.extend(["## Daily schedule", ""])
        for day in schedule.days:
            text.append(f"### {day.date} · {day.scheduled_minutes}/{day.available_minutes} minutes")
            for task in day.tasks:
                text.append(f"- **{task.title}** · {task.minutes} minutes")
                text.extend(f"  - {item}" for item in task.instructions)
                text.append(f"  - Completion check. {task.completion}")
                text.extend(f"  - [{label}]({url})" for label, url in map(anchor, task.sources))
            text.append("")
        if schedule.warnings:
            text += ["## Warnings", "", *(f"- {message}" for message in schedule.warnings)]
        return "\n".join(text).rstrip() + "\n", media, extension

    stamp = revision.created_at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SlidePilot//Final Exam Roadmap//EN", "CALSCALE:GREGORIAN"]
    for day in schedule.days:
        for task in day.tasks:
            start = day_start(day.date, revision.settings) + timedelta(minutes=task.start_minute)
            end = start + timedelta(minutes=task.minutes)
            details = [*task.instructions, "Completion check. " + task.completion]
            details.extend(
                f"{item.title} · Academic {item.academic_importance:g} · Exam priority {item.exam_priority:g}"
                for identifier in task.topic_ids if (item := topic_map.get(identifier))
            )
            details.extend(f"Question {questions[key].label} ({questions[key].year or 'year unknown'})"
                           for key in task.question_ids if key in questions)
            details.extend(f"{label} — {url}" for label, url in map(anchor, task.sources))
            lines.extend([
                "BEGIN:VEVENT", f"UID:{revision.id}-{task.id}@slidepilot.local", f"DTSTAMP:{stamp}",
                f"DTSTART:{start.strftime('%Y%m%dT%H%M%SZ')}", f"DTEND:{end.strftime('%Y%m%dT%H%M%SZ')}",
                f"SUMMARY:{_escape(task.title)}", f"DESCRIPTION:{_escape(chr(10).join(details))}", "END:VEVENT",
            ])
    lines.append("END:VCALENDAR")
    return "\r\n".join(map(_fold, lines)) + "\r\n", media, extension
