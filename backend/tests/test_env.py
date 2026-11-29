"""Tests for lightweight local .env loading."""

import os
from pathlib import Path

from app.env import load_local_env


def test_load_local_env_populates_unset_variables_and_skips_pytest_by_default(
    tmp_path: Path, monkeypatch
) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "# comment\n"
        "GEMINI_API_KEY='test-key'\n"
        'export GEMINI_MODEL="gemini-3.8-flash"\n'
        "SLIDEPILOT_FINAL_GEMINI_MODEL=gemini-3.8-flash\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(os, "environ", {"GEMINI_MODEL": "existing-model"})

    # Skipped by default under pytest
    load_local_env(paths=(env_file,))
    assert "GEMINI_API_KEY" not in os.environ

    # When forced, loads unset vars without overriding existing env vars
    load_local_env(force=True, paths=(env_file,))
    assert os.environ["GEMINI_API_KEY"] == "test-key"
    assert os.environ["GEMINI_MODEL"] == "existing-model"
    assert os.environ["SLIDEPILOT_FINAL_GEMINI_MODEL"] == "gemini-3.8-flash"
