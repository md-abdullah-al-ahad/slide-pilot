"""Slide ingestion and structural feature extraction package."""

from app.ingestion.adapters import (
    IngestionError,
    MarkdownSlideAdapter,
    PdfSlideAdapter,
    SlideSourceAdapter,
    TextSlideAdapter,
    extract_slide_features,
    get_slide_adapter,
)

__all__ = [
    "IngestionError",
    "MarkdownSlideAdapter",
    "PdfSlideAdapter",
    "SlideSourceAdapter",
    "TextSlideAdapter",
    "extract_slide_features",
    "get_slide_adapter",
]
