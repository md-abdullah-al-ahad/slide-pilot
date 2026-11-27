"""Headless Selenium end-to-end tests for SlidePilot."""

from pathlib import Path
import shutil
import socket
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

    app = create_app(
        repository=SqliteStudyRepository(tmp_path / "e2e.db"),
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
