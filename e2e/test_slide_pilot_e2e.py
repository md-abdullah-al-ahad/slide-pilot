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


def test_final_exam_intelligence_and_review_in_browser(live_server_url: str, tmp_path: Path) -> None:
    documents = [
        ("syllabus.md", "syllabus", "# Syllabus\n## Signal processing\n- Sampling (core)\n- Quantization\n"),
        ("lecture.md", "lecture", "# Sampling\nSampling is the method of turning a continuous signal into a discrete representation.\n"),
        ("exam.txt", "past_paper",
         "Academic Year: 2024\nSession: Spring\nTotal Marks: 10\n"
         "Section A\nAnswer all questions.\n1. Compute the sampling response for x = 4.\n"),
    ]
    driver = webdriver.Chrome(options=_chrome_options())
    wait = WebDriverWait(driver, 15)
    try:
        driver.get(live_server_url + "/final")
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "input[maxlength='120']"))).send_keys("Synthetic signals")
        driver.find_element(By.XPATH, "//button[normalize-space()='Create course']").click()
        input_locator = (By.CSS_SELECTOR, "input[type=file]")
        role_locator = (By.XPATH, "//label[contains(normalize-space(.), 'Document role')]/select")
        for name, role, content in documents:
            path = tmp_path / name
            path.write_text(content, encoding="utf-8")
            Select(wait.until(EC.element_to_be_clickable(role_locator))).select_by_value(role)
            wait.until(EC.element_to_be_clickable(input_locator)).send_keys(str(path))
            driver.find_element(By.XPATH, "//button[normalize-space()='Upload document']").click()
            wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".course-documents"), name))

        wait.until(EC.element_to_be_clickable((By.XPATH, "//button[normalize-space()='Analyze course']"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".exam-panel"), "Analysis queued"))
        backend = Path(__file__).resolve().parent.parent / "backend"
        worker_env = {
            **os.environ,
            "SLIDEPILOT_DB_PATH": str(tmp_path / "e2e.db"),
            "SLIDEPILOT_WORKSPACE_DIR": str(tmp_path / "files"),
            "SLIDEPILOT_FINAL_GEMINI_MODEL": "",
        }

        def process_pending() -> None:
            process = subprocess.run(
                [sys.executable, "-m", "app.workspace.worker", "--once"],
                cwd=backend, env=worker_env, timeout=15, capture_output=True, text=True, check=False,
            )
            assert process.returncode == 0, process.stderr

        process_pending()
        wait.until(EC.visibility_of_element_located((By.ID, "exam-syllabus-heading")))
        assert "Sampling" in driver.find_element(By.CSS_SELECTOR, ".exam-tree").text
        assert "complete" in driver.find_element(By.CSS_SELECTOR, ".exam-tree").text
        assert "missing" in driver.find_element(By.CSS_SELECTOR, ".exam-tree").text
        driver.set_window_size(390, 800)
        assert driver.execute_script("return document.documentElement.scrollWidth <= window.innerWidth")
        driver.set_window_size(1440, 960)

        driver.find_element(By.XPATH, "//button[normalize-space()='Exam patterns']").click()
        wait.until(EC.visibility_of_element_located((By.ID, "exam-pattern-heading")))
        assert "0 with reconciled offered marks" in driver.find_element(By.CSS_SELECTOR, ".exam-panel").text

        driver.find_element(By.XPATH, "//button[normalize-space()='Question bank']").click()
        wait.until(EC.visibility_of_element_located((By.CLASS_NAME, "exam-question-text")))
        driver.find_element(By.CSS_SELECTOR, "input[name=search]").send_keys("response")
        driver.find_element(By.XPATH, "//button[normalize-space()='Apply filters']").click()
        row = wait.until(EC.visibility_of_element_located((By.CLASS_NAME, "exam-question-text")))
        assert "x = 4" in row.text
        link = driver.find_element(By.CSS_SELECTOR, ".exam-list .exam-sources a")
        assert "/original" in link.get_attribute("href")

        driver.find_element(By.XPATH, "//summary[normalize-space()='Correct marks or topic mapping']").click()
        mark = wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "input[name=marks]")))
        mark.send_keys("10")
        driver.find_element(By.XPATH, "//button[normalize-space()='Save question correction']").click()
        wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".exam-panel"), "Analysis queued"))
        process_pending()
        wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".exam-panel"), "10 marks"))
        driver.find_element(By.XPATH, "//button[normalize-space()='Exam patterns']").click()
        assert "1 with reconciled offered marks" in driver.find_element(By.CSS_SELECTOR, ".exam-panel").text
    finally:
        driver.quit()


def test_study_roadmap_replans_and_exports_in_browser(live_server_url: str, tmp_path: Path) -> None:
    from datetime import date, timedelta
    from urllib.request import urlopen

    documents = [
        ("scope.md", "syllabus", "# Syllabus\n## Signals\n- Sampling (core)\n- Quantization\n"),
        ("sampling.md", "lecture", "# Sampling\nSampling is the method of converting a continuous signal to a discrete signal.\n"),
        ("exam.txt", "past_paper",
         "Academic Year: 2024\nSession: Spring\nTotal Marks: 15\n"
         "Answer all questions.\n1. Compute the sampling response for x = 4. [15]\n"),
    ]
    driver = webdriver.Chrome(options=_chrome_options())
    wait = WebDriverWait(driver, 15)

    def button(label):
        return By.XPATH, f"//button[normalize-space()='{label}']"

    def set_date(value):
        control = driver.find_element(By.CSS_SELECTOR, "input[name=exam_date]")
        driver.execute_script("arguments[0].value = arguments[1]", control, value.isoformat())

    try:
        driver.get(live_server_url + "/final")
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "input[maxlength='120']"))).send_keys("Synthetic study plan")
        wait.until(EC.element_to_be_clickable(button("Create course"))).click()
        for name, role, content in documents:
            path = tmp_path / name
            path.write_text(content, encoding="utf-8")
            role_select = wait.until(EC.element_to_be_clickable((By.XPATH, "//label[contains(normalize-space(.), 'Document role')]/select")))
            Select(role_select).select_by_value(role)
            driver.find_element(By.CSS_SELECTOR, "input[type=file]").send_keys(str(path))
            wait.until(EC.element_to_be_clickable(button("Upload document"))).click()
            wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".course-documents"), name))

        wait.until(EC.element_to_be_clickable(button("Analyze course"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".exam-panel"), "Analysis queued"))
        worker = subprocess.run(
            [sys.executable, "-m", "app.workspace.worker", "--once"],
            cwd=Path(__file__).resolve().parent.parent / "backend",
            env={**os.environ, "SLIDEPILOT_DB_PATH": str(tmp_path / "e2e.db"),
                 "SLIDEPILOT_WORKSPACE_DIR": str(tmp_path / "files"), "SLIDEPILOT_FINAL_GEMINI_MODEL": ""},
            capture_output=True, text=True, timeout=15, check=False,
        )
        assert worker.returncode == 0, worker.stderr
        wait.until(EC.element_to_be_clickable(button("Study roadmap"))).click()
        wait.until(EC.presence_of_element_located((By.NAME, "exam_date")))
        set_date(date.today() + timedelta(days=7))
        wait.until(EC.element_to_be_clickable(button("Generate roadmap"))).click()
        wait.until(EC.visibility_of_element_located((By.ID, "preparation-overview")))
        assert "Upcoming study tasks" in driver.find_element(By.CLASS_NAME, "preparation").text
        driver.set_window_size(390, 800)
        assert driver.execute_script("return document.documentElement.scrollWidth <= window.innerWidth")
        driver.set_window_size(1440, 960)

        wait.until(EC.element_to_be_clickable(button("Daily study plan"))).click()
        wait.until(EC.element_to_be_clickable(button("Mark task complete"))).click()
        wait.until(EC.text_to_be_present_in_element((By.ID, "daily-study"), "Daily study plan"))
        wait.until(EC.invisibility_of_element_located((By.XPATH, "//*[text()='Saving preparation…']")))
        wait.until(EC.element_to_be_clickable(button("Master roadmap"))).click()
        topic = wait.until(EC.element_to_be_clickable((By.XPATH, "//summary[starts-with(normalize-space(),'Sampling ·')]")))
        topic.click()
        question = wait.until(EC.element_to_be_clickable((By.XPATH, "//summary[starts-with(normalize-space(),'Question 1 ·')]")))
        question.click()
        assert "x = 4" in driver.find_element(By.CSS_SELECTOR, ".preparation .exam-question-text").text
        assert "/original" in driver.find_element(By.CSS_SELECTOR, ".preparation details[open] .exam-sources a").get_attribute("href")
        Select(driver.find_element(By.NAME, "outcome")).select_by_value("stuck")
        wait.until(EC.element_to_be_clickable(button("Log question practice"))).click()
        wait.until(EC.invisibility_of_element_located((By.XPATH, "//*[text()='Saving preparation…']")))

        wait.until(EC.element_to_be_clickable(button("Progress and replanning"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CLASS_NAME, "preparation"), "1 distinct questions attempted"))
        set_date(date.today() + timedelta(days=4))
        control = driver.find_element(By.NAME, "hours")
        control.clear()
        control.send_keys("1")
        wait.until(EC.element_to_be_clickable(button("Replan remaining work"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CLASS_NAME, "preparation-toolbar"), "Revision 2"))
        wait.until(EC.element_to_be_clickable(button("Progress and replanning"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CLASS_NAME, "preparation"), "Got stuck"))
        assert "Examination moved" in driver.find_element(By.CLASS_NAME, "preparation").text

        calendar = driver.find_element(By.LINK_TEXT, "Calendar").get_attribute("href")
        with urlopen(calendar, timeout=5) as exported:
            assert "text/calendar" in exported.headers["Content-Type"]
            assert b"BEGIN:VCALENDAR" in exported.read()
    finally:
        driver.quit()


def test_examination_blueprint_mock_simulation_and_review_in_browser(live_server_url: str, tmp_path: Path) -> None:
    documents = [
        ("syllabus.md", "syllabus", "# Syllabus\n## Signals\n- Sampling (core)\n- Quantization\n"),
        ("lecture.md", "lecture", "# Sampling\nSampling converts continuous signals.\n# Quantization\nQuantization maps amplitude levels.\n"),
        ("2023.txt", "past_paper",
         "Academic Year: 2023\nSession: Spring\nDuration: 2 hours\nTotal Marks: 20\n"
         "Section A\nAnswer all questions.\n1. Define sampling clearly. [10]\n"
         "Section B\nAnswer any one question.\n2. Compute sampling output for x = 4. [10]\n3. Explain quantization error. [10]\n"),
        ("2024.txt", "past_paper",
         "Academic Year: 2024\nSession: Spring\nDuration: 2 hours\nTotal Marks: 20\n"
         "Section A\nAnswer all questions.\n1. State sampling theorem conditions. [10]\n"
         "Section B\nAnswer any one question.\n2. Calculate quantization levels for b = 4. [10]\n3. Compare sampling and quantization. [10]\n"),
    ]
    driver = webdriver.Chrome(options=_chrome_options())
    wait = WebDriverWait(driver, 15)

    def button(label):
        return By.XPATH, f"//button[normalize-space()='{label}']"

    try:
        driver.get(live_server_url + "/final")
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "input[maxlength='120']"))).send_keys("Mock Simulation Course")
        wait.until(EC.element_to_be_clickable(button("Create course"))).click()
        for name, role, content in documents:
            path = tmp_path / name
            path.write_text(content, encoding="utf-8")
            role_select = wait.until(EC.element_to_be_clickable((By.XPATH, "//label[contains(normalize-space(.), 'Document role')]/select")))
            Select(role_select).select_by_value(role)
            driver.find_element(By.CSS_SELECTOR, "input[type=file]").send_keys(str(path))
            wait.until(EC.element_to_be_clickable(button("Upload document"))).click()
            wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".course-documents"), name))

        wait.until(EC.element_to_be_clickable(button("Analyze course"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".exam-panel"), "Analysis queued"))
        worker = subprocess.run(
            [sys.executable, "-m", "app.workspace.worker", "--once"],
            cwd=Path(__file__).resolve().parent.parent / "backend",
            env={**os.environ, "SLIDEPILOT_DB_PATH": str(tmp_path / "e2e.db"),
                 "SLIDEPILOT_WORKSPACE_DIR": str(tmp_path / "files"), "SLIDEPILOT_FINAL_GEMINI_MODEL": ""},
            capture_output=True, text=True, timeout=15, check=False,
        )
        assert worker.returncode == 0, worker.stderr

        wait.until(EC.element_to_be_clickable(button("Exam simulation"))).click()
        wait.until(EC.visibility_of_element_located((By.ID, "blueprint-heading")))
        assert "Historically inferred" in driver.find_element(By.CSS_SELECTOR, ".simulation-panel").text

        wait.until(EC.element_to_be_clickable(button("Generate historical mock"))).click()
        wait.until(EC.element_to_be_clickable(button("Start examination session"))).click()
        wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, '[data-testid="sim-timer"]')))
        assert "Selected marks: 10 / 20" in driver.find_element(By.CSS_SELECTOR, ".simulation-timer-bar").text

        # Navigate to first Section B optional question and select it
        nav_buttons = driver.find_elements(By.CSS_SELECTOR, ".simulation-nav-btn")
        assert len(nav_buttons) == 3
        nav_buttons[1].click()
        sel_checkbox = wait.until(EC.element_to_be_clickable((By.XPATH, "//label[contains(., 'Selected for attempt')]/input")))
        sel_checkbox.click()
        wait.until(lambda d: "Selected marks: 20 / 20" in d.find_element(By.CSS_SELECTOR, ".simulation-timer-bar").text)

        wait.until(EC.element_to_be_clickable(button("Complete examination"))).click()
        wait.until(EC.visibility_of_element_located((By.ID, "post-review-heading")))
        Select(driver.find_element(By.CSS_SELECTOR, "select[name^='outcome-']")).select_by_value("stuck")
        wait.until(EC.element_to_be_clickable(button("Save post-exam review"))).click()
        wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, ".simulation-panel"), "Self-reported assessment"))
        assert "Reviewed" in driver.find_element(By.CSS_SELECTOR, ".simulation-panel").text
    finally:
        driver.quit()
