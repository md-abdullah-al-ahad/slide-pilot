"""Course documents and durable extraction for the local workspace."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
import os
from pathlib import Path
import sqlite3
from tempfile import NamedTemporaryFile
import time
from typing import Literal
from uuid import uuid4

from pypdf.errors import PyPdfError

from app.ingestion.adapters import (
    MAX_UPLOAD_BYTES,
    IngestionError,
    PdfSlideAdapter,
    extract_pdf_pages,
    get_slide_adapter,
)
from app.models import ParsedDeck

DocumentRole = Literal["syllabus", "lecture", "supporting_material", "past_paper"]
DocumentStatus = Literal["queued", "processing", "ready", "needs_ocr", "failed"]
DocumentFormat = Literal["pdf", "markdown", "txt"]

_FORMATS: dict[str, DocumentFormat] = {".pdf": "pdf", ".md": "markdown", ".markdown": "markdown", ".txt": "txt"}
_MAX_PDF_PAGES = 400
_MAX_EXTRACTED_CHARS = 2_000_000
_LEASE_SECONDS = 300


class WorkspaceNotFound(LookupError):
    """The requested resource does not belong to the current owner/course."""


class DocumentUnavailable(ValueError):
    """The document cannot currently be used as lecture material."""


@dataclass(frozen=True)
class Course:
    id: str
    name: str


@dataclass(frozen=True)
class CourseDocument:
    id: str
    course_id: str
    filename: str
    role: DocumentRole
    format: DocumentFormat
    status: DocumentStatus
    page_count: int | None
    text_page_count: int | None
    error: str | None


@dataclass(frozen=True)
class DocumentPage:
    number: int
    text: str
    first_line: int | None = None
    last_line: int | None = None


_DOCUMENT_QUERY = """
    SELECT d.id, d.course_id, d.filename, d.role, d.format,
           e.status, e.page_count, e.text_page_count, e.error
    FROM course_documents AS d
    JOIN document_extractions AS e USING (owner_id, digest, format)
    WHERE d.owner_id = ? AND d.course_id = ?
"""


class CourseLibrary:
    """SQLite metadata and private, content-addressed files scoped to one owner."""

    def __init__(self, db_path: Path, storage_dir: Path, owner_id: str = "local") -> None:
        self._db_path = db_path
        self._owner_id = owner_id
        self._storage_dir = storage_dir / sha256(owner_id.encode("utf-8")).hexdigest()

    @property
    def database_path(self) -> Path:
        return self._db_path

    @property
    def owner_id(self) -> str:
        return self._owner_id

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self._db_path)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            with conn:
                yield conn
        finally:
            conn.close()

    def initialize(self) -> None:
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS courses (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    UNIQUE (owner_id, id)
                );
                CREATE TABLE IF NOT EXISTS document_extractions (
                    owner_id TEXT NOT NULL,
                    digest TEXT NOT NULL,
                    format TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued', 'processing', 'ready', 'needs_ocr', 'failed')),
                    lease_token TEXT,
                    lease_until REAL,
                    page_count INTEGER,
                    text_page_count INTEGER,
                    error TEXT,
                    PRIMARY KEY (owner_id, digest, format)
                );
                CREATE TABLE IF NOT EXISTS course_documents (
                    id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    course_id TEXT NOT NULL,
                    digest TEXT NOT NULL,
                    format TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    role TEXT NOT NULL
                        CHECK (role IN ('syllabus', 'lecture', 'supporting_material', 'past_paper')),
                    UNIQUE (owner_id, course_id, digest, format, role),
                    FOREIGN KEY (owner_id, course_id) REFERENCES courses (owner_id, id),
                    FOREIGN KEY (owner_id, digest, format)
                        REFERENCES document_extractions (owner_id, digest, format)
                );
                CREATE TABLE IF NOT EXISTS document_pages (
                    owner_id TEXT NOT NULL,
                    digest TEXT NOT NULL,
                    format TEXT NOT NULL,
                    number INTEGER NOT NULL CHECK (number > 0),
                    text TEXT NOT NULL,
                    first_line INTEGER,
                    last_line INTEGER,
                    PRIMARY KEY (owner_id, digest, format, number),
                    FOREIGN KEY (owner_id, digest, format)
                        REFERENCES document_extractions (owner_id, digest, format)
                );
            """)

    def list_courses(self) -> list[Course]:
        with self._connect() as conn:
            return [Course(**row) for row in conn.execute(
                "SELECT id, name FROM courses WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id",
                (self._owner_id,),
            )]

    def create_course(self, name: str) -> Course:
        course = Course(str(uuid4()), name)
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO courses (id, owner_id, name) VALUES (?, ?, ?)",
                (course.id, self._owner_id, name),
            )
        return course

    def _require_course(self, conn: sqlite3.Connection, course_id: str) -> None:
        if conn.execute(
            "SELECT 1 FROM courses WHERE owner_id = ? AND id = ?",
            (self._owner_id, course_id),
        ).fetchone() is None:
            raise WorkspaceNotFound("Course not found.")

    def list_documents(self, course_id: str) -> list[CourseDocument]:
        with self._connect() as conn:
            self._require_course(conn, course_id)
            return [CourseDocument(**row) for row in conn.execute(
                _DOCUMENT_QUERY + " ORDER BY d.rowid DESC",
                (self._owner_id, course_id),
            )]

    def _store_file(self, digest: str, content: bytes) -> None:
        self._storage_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = self._storage_dir / digest
        if path.exists():
            return
        with NamedTemporaryFile(dir=self._storage_dir, delete=False) as staged:
            staged_path = Path(staged.name)
            try:
                staged.write(content)
                staged.close()
                os.replace(staged_path, path)
            finally:
                staged_path.unlink(missing_ok=True)

    def add_document(
        self, course_id: str, filename: str, role: DocumentRole, content: bytes
    ) -> CourseDocument:
        filename = Path(filename.replace("\\", "/")).name.strip()
        format = _FORMATS.get(Path(filename).suffix.lower())
        if format is None:
            raise IngestionError("Use a PDF, Markdown or TXT document.")
        if len(content) > MAX_UPLOAD_BYTES:
            raise IngestionError("The document exceeds the 15 MB upload limit.")
        if not content.strip():
            raise IngestionError("The document is empty.")
        if format == "pdf" and b"%PDF-" not in content[:1024]:
            raise IngestionError("The document does not have a valid PDF header.")

        digest = sha256(content).hexdigest()
        with self._connect() as conn:
            self._require_course(conn, course_id)
            self._store_file(digest, content)
            conn.execute("""
                INSERT INTO document_extractions (owner_id, digest, format)
                VALUES (?, ?, ?) ON CONFLICT DO NOTHING
            """, (self._owner_id, digest, format))
            conn.execute("""
                INSERT INTO course_documents (id, owner_id, course_id, digest, format, filename, role)
                VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_id, course_id, digest, format, role) DO NOTHING
            """, (str(uuid4()), self._owner_id, course_id, digest, format, filename, role))
            row = conn.execute(
                _DOCUMENT_QUERY + " AND d.digest = ? AND d.format = ? AND d.role = ?",
                (self._owner_id, course_id, digest, format, role),
            ).fetchone()
        return CourseDocument(**row)

    def get_document(self, course_id: str, document_id: str) -> CourseDocument:
        with self._connect() as conn:
            row = conn.execute(
                _DOCUMENT_QUERY + " AND d.id = ?",
                (self._owner_id, course_id, document_id),
            ).fetchone()
        if row is None:
            raise WorkspaceNotFound("Document not found.")
        return CourseDocument(**row)

    def original_path(self, course_id: str, document_id: str) -> Path:
        with self._connect() as conn:
            row = conn.execute("""
                SELECT digest FROM course_documents
                WHERE owner_id = ? AND course_id = ? AND id = ?
            """, (self._owner_id, course_id, document_id)).fetchone()
        if row is None:
            raise WorkspaceNotFound("Document not found.")
        path = self._storage_dir / row["digest"]
        if not path.is_file():
            raise WorkspaceNotFound("Original document is unavailable.")
        return path

    def get_pages(self, course_id: str, document_id: str) -> list[DocumentPage]:
        self.get_document(course_id, document_id)
        with self._connect() as conn:
            rows = conn.execute("""
                SELECT p.number, p.text, p.first_line, p.last_line
                FROM course_documents AS d
                JOIN document_pages AS p USING (owner_id, digest, format)
                WHERE d.owner_id = ? AND d.course_id = ? AND d.id = ?
                ORDER BY p.number
            """, (self._owner_id, course_id, document_id)).fetchall()
        return [DocumentPage(**row) for row in rows]

    def ct_deck(self, course_id: str, document_id: str) -> ParsedDeck:
        document = self.get_document(course_id, document_id)
        if document.role not in ("lecture", "supporting_material") or document.status != "ready":
            raise DocumentUnavailable("Select a ready lecture or supporting material with text.")
        pages = self.get_pages(course_id, document_id)
        if document.format == "pdf":
            return PdfSlideAdapter.from_pages(tuple(page.text for page in pages), document.filename)
        return get_slide_adapter(document.filename).parse(pages[0].text.encode("utf-8"), document.filename)

    def process_next(self) -> bool:
        """Claim one extraction and publish pages in a single SQLite transaction."""
        token = uuid4().hex
        now = time.time()
        with self._connect() as conn:
            job = conn.execute("""
                UPDATE document_extractions
                SET status = 'processing', lease_token = ?, lease_until = ?
                WHERE rowid = (
                    SELECT rowid FROM document_extractions
                    WHERE owner_id = ? AND (status = 'queued'
                        OR (status = 'processing' AND lease_until <= ?))
                    ORDER BY rowid LIMIT 1
                )
                RETURNING digest, format
            """, (token, now + _LEASE_SECONDS, self._owner_id, now)).fetchone()
        if job is None:
            return False

        digest, format = job["digest"], job["format"]
        error = None
        pages: list[DocumentPage] = []
        try:
            content = (self._storage_dir / digest).read_bytes()
            pages = _extract(content, format)
            text_count = sum(bool(page.text.strip()) for page in pages)
            state = "ready" if text_count else "needs_ocr"
        except IngestionError as exc:
            state, text_count, error = "failed", None, str(exc)
        except OSError:
            state, text_count, error = "failed", None, "The original document could not be read."

        with self._connect() as conn:
            published = conn.execute("""
                UPDATE document_extractions
                SET status = ?, page_count = ?, text_page_count = ?, error = ?,
                    lease_token = NULL, lease_until = NULL
                WHERE owner_id = ? AND digest = ? AND format = ? AND lease_token = ?
            """, (state, len(pages) if error is None else None, text_count, error,
                  self._owner_id, digest, format, token))
            if published.rowcount:
                conn.executemany("""
                    INSERT INTO document_pages (owner_id, digest, format, number, text, first_line, last_line)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, ((self._owner_id, digest, format, page.number, page.text, page.first_line, page.last_line)
                      for page in pages))
        return True


def local_database_path() -> Path:
    default = Path(__file__).resolve().parents[2] / "slide_pilot.db"
    return Path(os.environ.get("SLIDEPILOT_DB_PATH", default))


def local_course_library() -> CourseLibrary:
    db_path = local_database_path()
    storage_dir = Path(os.environ.get("SLIDEPILOT_WORKSPACE_DIR", db_path.parent / "workspace-data"))
    return CourseLibrary(db_path, storage_dir)


def _extract(content: bytes, format: DocumentFormat) -> list[DocumentPage]:
    if format != "pdf":
        decoded = content.decode("utf-8", errors="replace")
        if len(decoded) > _MAX_EXTRACTED_CHARS:
            raise IngestionError("The document exceeds the workspace text limit.")
        return [DocumentPage(1, decoded, 1, len(decoded.splitlines()))]

    try:
        texts = extract_pdf_pages(content, "document", max_pages=_MAX_PDF_PAGES)
    except IngestionError:
        raise
    except (PyPdfError, ValueError, KeyError, IndexError, TypeError, NotImplementedError) as exc:
        raise IngestionError("The PDF could not be read. Check that it opens and is not password protected.") from exc
    if sum(map(len, texts)) > _MAX_EXTRACTED_CHARS:
        raise IngestionError("The document exceeds the workspace text limit.")
    return [DocumentPage(number, text) for number, text in enumerate(texts, 1)]
