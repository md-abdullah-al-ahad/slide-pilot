"""Lightweight .env loader for local API and worker runs."""

import os
from pathlib import Path
import sys

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_REPO_ROOT = _BACKEND_DIR.parent


def load_local_env(*, force: bool = False, paths: tuple[Path, ...] | None = None) -> None:
    """Populate unset environment variables from local .env files.

    Skips automatic loading under pytest so unit and E2E suites stay offline unless forced.
    """
    if not force and ("pytest" in sys.modules or os.getenv("PYTEST_CURRENT_TEST")):
        return

    candidates = paths if paths is not None else (_BACKEND_DIR / ".env", _REPO_ROOT / ".env")
    for env_path in candidates:
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("export "):
                line = line[len("export ") :].strip()
            if "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
                value = value[1:-1]
            if key:
                os.environ.setdefault(key, value)
