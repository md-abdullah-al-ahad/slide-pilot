"""Headless Selenium end-to-end tests for SlidePilot."""

import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import threading
import time

import pytest
from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import Select, WebDriverWait
import uvicorn

from app.generation.synthesizer import GroundedLocalSynthesizerAdapter
from app.main import create_app
from app.workspace.library import CourseLibrary
from app.workspace.repository import SqliteStudyRepository


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _chrome_options() -> Options:
    opts = Options()
    opts.add_argument("--headless=new")
    opts.add_argument("--no-sandbox")
    opts.add_argument("--disable-dev-shm-usage")
    opts.add_argument("--window-size=1440,960")
    for candidate in (
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
    ):
        if candidate:
            opts.binary_location = candidate
            break
    return opts


@pytest.fixture()
def live_server_url(tmp_path: Path):
    repo_root = Path(__file__).resolve().parent.parent
    dist_dir = repo_root / "frontend" / "dist"
    if not (dist_dir / "index.html").exists():
        pytest.fail("frontend/dist/index.html missing; run npm run build before E2E tests.")

    db_path = tmp_path / "e2e.db"
    app = create_app(
        repository=SqliteStudyRepository(db_path),
        course_library=CourseLibrary(db_path, tmp_path / "files"),
        synthesizer_adapter=GroundedLocalSynthesizerAdapter(),
        static_dir=dist_dir,
    )
    port = _free_port()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    deadline = time.time() + 10.0
    while not server.started and time.time() < deadline:
        time.sleep(0.05)
    if not server.started:
        pytest.fail("Uvicorn E2E server failed to start within timeout.")

    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(timeout=5.0)


def test_full_phased_study_workflow_in_browser(live_server_url: str) -> None:
    driver = webdriver.Chrome(options=_chrome_options())
    wait = WebDriverWait(driver, 15)
    try:
        driver.get(live_server_url)

        load_btn = wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, '[data-testid="load-demo-btn"]')))
        load_btn.click()

        wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, '[data-testid="phase-card-0"]')))
        summary_mins = driver.find_element(By.CSS_SELECTOR, '[data-testid="summary-allocated-minutes"]').text
        assert "/ 60 min" in summary_mins

        # Inspect slide-by-slide depth matrix
        driver.find_element(By.CSS_SELECTOR, '[data-testid="tab-slides"]').click()
        row1 = wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, '[data-testid="slide-row-1"]')))
        assert "skip" in row1.text.lower()
        row10 = driver.find_element(By.CSS_SELECTOR, '[data-testid="slide-row-10"]')
        assert "deep_dive" in row10.text.lower()

        # Re-budget to 20 min quick_cram
        driver.find_element(By.CSS_SELECTOR, '[data-testid="tab-phases"]').click()
        slider = driver.find_element(By.CSS_SELECTOR, '[data-testid="minutes-slider"]')
        driver.execute_script(
            """
            const el = arguments[0];
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(el, '20');
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            """,
            slider,
        )
        Select(driver.find_element(By.CSS_SELECTOR, '[data-testid="mode-select"]')).select_by_value("quick_cram")
        driver.find_element(By.CSS_SELECTOR, '[data-testid="rebudget-btn"]').click()

        wait.until(
            lambda d: "/ 20 min"
            in d.find_element(By.CSS_SELECTOR, '[data-testid="summary-allocated-minutes"]').text
        )

        # Mark Phase 1 complete and shaky confidence -> triggers Needs Review & completion > 0%
        driver.find_element(By.CSS_SELECTOR, '[data-testid="phase-complete-0"]').click()
        Select(driver.find_element(By.CSS_SELECTOR, '[data-testid="phase-confidence-0"]')).select_by_value("2")

        wait.until(
            lambda d: d.find_element(By.CSS_SELECTOR, '[data-testid="summary-completion-pct"]').text != "0%"
        )
        phase0_text = driver.find_element(By.CSS_SELECTOR, '[data-testid="phase-card-0"]').text
        assert "needs review" in phase0_text.lower()

        # Switch to Export tab and preview ICS calendar
        driver.find_element(By.CSS_SELECTOR, '[data-testid="tab-export"]').click()
        Select(driver.find_element(By.CSS_SELECTOR, '[data-testid="export-format-select"]')).select_by_value("ics")
        wait.until(
            lambda d: "BEGIN:VCALENDAR"
            in d.find_element(By.CSS_SELECTOR, '[data-testid="export-preview"]').text
        )
    finally:
        driver.quit()


def test_final_library_document_can_be_used_in_ct(live_server_url: str, tmp_path: Path) -> None:
    lecture = tmp_path / "synthetic-lecture.md"
    lecture.write_text(
        "# Sampling\n\nA worked example with x = 3.\n\n---\n\n# Transform\n\nCompare two signals.\n",
        encoding="utf-8",
    )
    driver = webdriver.Chrome(options=_chrome_options())
    wait = WebDriverWait(driver, 15)
    try:
        driver.get(live_server_url)
        mode = wait.until(EC.element_to_be_clickable((By.LINK_TEXT, "Final Exam Preparation")))
        mode.click()
        assert driver.current_url.endswith("/final")
        driver.set_window_size(390, 800)

        course_input = wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "input[maxlength='120']")))
        course_input.send_keys("Synthetic Engineering Course")
        driver.find_element(By.XPATH, "//button[normalize-space()='Create course']").click()
        file_input = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, "input[type=file]")))
        file_input.send_keys(str(lecture))
        driver.find_element(By.XPATH, "//button[normalize-space()='Upload document']").click()
        wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".course-document")))
        assert "queued" in driver.find_element(By.CSS_SELECTOR, ".course-document").text.lower()
        assert driver.execute_script(
            "return document.documentElement.scrollWidth <= window.innerWidth"
        )

        backend_dir = Path(__file__).resolve().parent.parent / "backend"
        env = {
            **os.environ,
            "SLIDEPILOT_DB_PATH": str(tmp_path / "e2e.db"),
            "SLIDEPILOT_WORKSPACE_DIR": str(tmp_path / "files"),
        }
        worker = subprocess.run(
            [sys.executable, "-m", "app.workspace.worker", "--once"],
            cwd=backend_dir,
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        assert worker.returncode == 0, worker.stderr

        wait.until(EC.element_to_be_clickable((By.XPATH, "//button[normalize-space()='Inspect pages']"))).click()
        extracted = wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".source-pages pre")))
        assert "A worked example with x = 3." in extracted.text
        assert "Lines 1" in driver.find_element(By.CSS_SELECTOR, ".source-pages").text

        driver.find_element(By.LINK_TEXT, "Use in CT").click()
        wait.until(
            EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".library-deck-selection"), lecture.name)
        )
        driver.find_element(By.CSS_SELECTOR, '[data-testid="generate-plan-btn"]').click()
        wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, '[data-testid="phase-card-0"]')))
        assert "Sampling" in driver.find_element(By.CSS_SELECTOR, ".summary-bar").text

        driver.refresh()
        wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, ".library-deck-selection")))
        wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, '[aria-label="Saved study plans"]')))
    finally:
        driver.quit()
