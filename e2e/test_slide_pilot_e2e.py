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
from selenium.common.exceptions import StaleElementReferenceException, TimeoutException
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import Select, WebDriverWait
import uvicorn

from app.final_exam.service import FinalExamService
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
    opts.set_capability("goog:loggingPrefs", {"browser": "ALL"})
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
def live_server_url(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("SLIDEPILOT_FINAL_GEMINI_MODEL", raising=False)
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


class BrowserFlow:
    def __init__(self, browser, base, tmp_path=None):
        self.browser = browser
        self.base = base
        self.tmp_path = tmp_path
        self.wait = WebDriverWait(browser, 15, ignored_exceptions=(StaleElementReferenceException,))
        self.browser.execute_cdp_cmd("Emulation.setEmulatedMedia", {
            "features": [{"name": "prefers-reduced-motion", "value": "reduce"}],
        })

    def show(self, css):
        return self.wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, css)))

    def text(self, text, css="main"):
        try:
            return self.wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, css), text))
        except TimeoutException as exc:
            content = self.browser.find_element(By.TAG_NAME, "main").text
            raise AssertionError(f"Expected {text!r} in {css} at {self.browser.current_url}. Visible workspace: {content[:1800]}") from exc

    def click(self, locator):
        def click_current(driver):
            element = EC.element_to_be_clickable(locator)(driver)
            if not element:
                return False
            element.click()
            return True

        self.wait.until(click_current)

    def press(self, label, role=None):
        tag = f"//*[@role='{role}']" if role else "//button"
        self.click((By.XPATH, f"{tag}[normalize-space()='{label}' or @aria-label='{label}']"))

    def link(self, label):
        self.click((By.LINK_TEXT, label))

    def summary(self, text):
        self.click((By.XPATH, f"//summary[contains(normalize-space(), '{text}')]"))

    def set(self, css, value):
        target = self.show(css)
        if target.get_attribute("type") in ("date", "time"):
            self.browser.execute_script("arguments[0].value = arguments[1]", target, str(value))
        else:
            target.clear()
            target.send_keys(str(value))

    def viewport(self, width=1440, height=900):
        self.browser.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": height, "deviceScaleFactor": 1, "mobile": width < 800,
        })

    def capture(self, name):
        """Capture optional visual evidence from the same synthetic browser flows."""
        destination = os.getenv("SLIDEPILOT_SCREENSHOTS")
        self.browser.execute_async_script("const done = arguments[0]; document.fonts.ready.then(() => requestAnimationFrame(() => done()))")
        assert self.browser.execute_script("""
            const main = document.querySelector('main');
            return document.documentElement.scrollWidth <= innerWidth
                && main.scrollWidth <= main.clientWidth + 1
                && Array.from(document.querySelectorAll('[role=tablist]')).every(list =>
                    Array.from(list.querySelectorAll('[role=tab]')).every(tab =>
                        tab.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1
                    )
                );
        """)
        errors = [entry["message"] for entry in self.browser.get_log("browser") if entry["level"] == "SEVERE"
                  and "Failed to load resource" not in entry["message"]]
        assert not errors, errors
        if destination:
            path = Path(destination) / f"{name}.png"
            self.browser.save_screenshot(str(path))

    def assess_materials(self, name, documents):
        self.browser.get(self.base + "/courses")
        self.press("New course")
        self.show("#course-name").send_keys(name)
        self.press("Create course")
        self.text(name, "h1")
        self.press("Upload documents")
        paths = []
        for filename, _, content in documents:
            path = self.tmp_path / filename
            if isinstance(content, bytes):
                path.write_bytes(content)
            else:
                path.write_text(content, encoding="utf-8")
            paths.append(str(path))
        self.browser.find_element(By.CSS_SELECTOR, "[role='dialog'] input[type=file]").send_keys("\n".join(paths))
        roles = {"syllabus": "Syllabus", "lecture": "Lecture", "past_paper": "Past examination paper", "supporting_material": "Supporting material"}
        for filename, role, _ in documents:
            if role == "lecture":
                continue
            self.press("Role for " + filename, "combobox")
            self.press(roles[role], "option")
        self.press(f"Upload files ({len(documents)})")
        self.text("Queued", "[role='dialog']")
        self.press("Done")
        self.process()
        self.link("Final Exam Preparation")
        self.text("Examination analysis")
        return self.browser.current_url

    def process(self):
        backend = Path(__file__).resolve().parent.parent / "backend"
        env = {**os.environ,
               "SLIDEPILOT_DB_PATH": str(self.tmp_path / "e2e.db"),
               "SLIDEPILOT_WORKSPACE_DIR": str(self.tmp_path / "files"),
               "SLIDEPILOT_FINAL_GEMINI_MODEL": ""}
        env.pop("GEMINI_API_KEY", None)
        worker = subprocess.run(
            [sys.executable, "-m", "app.workspace.worker", "--once"],
            cwd=backend, env=env, capture_output=True, text=True, timeout=15, check=False,
        )
        assert worker.returncode == 0, worker.stderr

    def analyze(self, screenshot=None):
        self.press("Analyze course")
        self.text("Analysis queued")
        # The analysis link must recover the queued job after refresh.
        self.browser.refresh()
        self.text("Analysis queued")
        if screenshot:
            self.capture(screenshot)
        if screenshot and os.getenv("SLIDEPILOT_SCREENSHOTS"):
            library = CourseLibrary(self.tmp_path / "e2e.db", self.tmp_path / "files")
            service = FinalExamService(library)
            analyze = service._analyze
            release = threading.Event()

            def delayed_analysis(*args, **kwargs):
                release.wait(timeout=15)
                return analyze(*args, **kwargs)

            # Pause a real worker after it claims the job so Chromium can capture its processing state.
            from unittest.mock import patch
            with patch.object(service, "_analyze", side_effect=delayed_analysis):
                thread = threading.Thread(target=service.process_next)
                thread.start()
                try:
                    self.text("Analysis processing")
                    self.capture("analysis-processing-light")
                finally:
                    release.set()
                    thread.join(timeout=15)
        else:
            self.process()
        self.text("Syllabus coverage", "[role=tabpanel][data-state=active]")

    def theme(self, theme):
        self.press("Change theme")
        self.press(theme, "menuitemradio")
        self.wait.until(lambda driver: ("dark" in driver.find_element(By.TAG_NAME, "html").get_attribute("class")) == (theme == "Dark"))


def test_full_phased_study_workflow_in_browser(live_server_url: str) -> None:
    with webdriver.Chrome(options=_chrome_options()) as browser:
        flow = BrowserFlow(browser, live_server_url)
        browser.get(live_server_url + "/ct")
        flow.press("Use sample deck")
        flow.press("Generate study plan")
        flow.text("/60 min", "main header")
        flow.press("Slide depth matrix", "tab")
        row1 = flow.show("table tbody tr:nth-child(1)")
        assert "skip" in row1.text.lower()
        row10 = flow.show("table tbody tr:nth-child(10)")
        assert "deep dive" in row10.text.lower()

        flow.press("Study phases", "tab")
        flow.press("Adjust time")
        flow.set("[role=dialog] input[type=number]", "20")
        flow.press("CT Preparation", "combobox")
        flow.press("Quick Cram", "option")
        flow.press("Regenerate plan")
        flow.text("/20 min", "main header")

        flow.show("#phase-complete").click()
        flow.text("Progress saved", "article")
        flow.wait.until(lambda driver: float(driver.find_element(By.CSS_SELECTOR, "[role=progressbar]").get_attribute("aria-valuenow")) > 0)
        flow.wait.until(EC.element_to_be_clickable((By.ID, "phase-confidence"))).click()
        flow.press("2 · Low", "option")
        flow.text("Needs review", "article")
        flow.press("Export")
        flow.press("Calendar (.ics)", "menuitem")
        flow.text("BEGIN:VCALENDAR", "pre[aria-label='Export preview']")


def test_final_library_document_can_be_used_in_ct(live_server_url: str, tmp_path: Path) -> None:
    documents = [("synthetic-lecture.md", "lecture",
                  "# Sampling\n\nA worked example with x = 3.\n\n---\n\n# Transform\n\nCompare two signals.\n")]
    with webdriver.Chrome(options=_chrome_options()) as browser:
        flow = BrowserFlow(browser, live_server_url, tmp_path)
        flow.assess_materials("Synthetic Engineering Course", documents)
        flow.text("Add a current syllabus")
        flow.viewport(390, 844)
        flow.capture("final-entry-missing-materials-mobile")
        flow.viewport()
        flow.link("Manage documents")
        flow.press("synthetic-lecture.md")
        flow.text("A worked example with x = 3.", "[aria-label='Document details'] pre")
        flow.text("Lines 1", "[aria-label='Document details']")
        flow.link("Use in CT Preparation")
        flow.text("synthetic-lecture.md")
        flow.press("Generate study plan")
        flow.text("Sampling", "h1")
        assert "Sampling" in browser.find_element(By.CSS_SELECTOR, "main h1").text
        browser.refresh()
        flow.text("Sampling", "h1")
        flow.press("Inspect lecture source")
        flow.text("A worked example with x = 3.", "[role=dialog] pre")
        flow.press("Close")
        flow.link("Saved plans")
        flow.text("Sampling")


def test_final_exam_intelligence_and_review_in_browser(live_server_url: str, tmp_path: Path) -> None:
    documents = [
        ("syllabus.md", "syllabus", "# Syllabus\n## Signal processing\n- Sampling (core)\n- Quantization\n"),
        ("lecture.md", "lecture", "# Sampling\nSampling is the method of turning a continuous signal into a discrete representation.\n"),
        ("exam.txt", "past_paper",
         "Academic Year: 2024\nSession: Spring\nTotal Marks: 10\n"
         "Section A\nAnswer all questions.\n1. Compute the sampling response for x = 4.\n"),
    ]
    with webdriver.Chrome(options=_chrome_options()) as browser:
        flow = BrowserFlow(browser, live_server_url, tmp_path)
        flow.viewport()
        flow.assess_materials("Synthetic signals", documents)
        flow.show("main form select")
        flow.capture("final-entry-light")
        flow.analyze("analysis-queued-light")
        original_analysis = browser.current_url
        flow.text("Missing", "[role=tabpanel][data-state=active]")
        syllabus_text = browser.find_element(By.CSS_SELECTOR, "[role=tabpanel][data-state=active]").text
        assert "Sampling" in syllabus_text
        assert "complete" in syllabus_text.casefold()
        assert "missing" in syllabus_text.casefold()
        flow.summary("Sampling")
        flow.capture("syllabus-coverage-light")
        flow.viewport(390, 844)
        flow.capture("syllabus-coverage-mobile")
        flow.viewport()
        flow.press("Topic priorities", "tab")
        flow.show("table[aria-label='Topic priorities']")
        flow.press("Sampling")
        flow.capture("topic-priorities-light")
        flow.press("Exam patterns", "tab")
        flow.text("0 with reconciled offered marks")
        flow.capture("historical-analysis-light")
        flow.press("Exam structure", "tab")
        flow.summary("2024")
        flow.capture("exam-structure-light")

        flow.link("Question Bank")
        flow.summary("More filters")
        flow.set("input[name=min_marks]", "10")
        flow.set("input[name=max_marks]", "1")
        flow.press("Apply filters")
        flow.text("The lower marks bound must not exceed the upper bound.")
        flow.capture("question-bank-filter-error-light")
        flow.press("Reset filters")
        flow.wait.until(lambda driver: "min_marks" not in driver.current_url)
        flow.set("input[name=search]", "response")
        flow.summary("More filters")
        Select(flow.show("select[name=year]")).select_by_visible_text("2024")
        flow.press("Apply filters")
        assert "x = 4" in flow.show("table tbody tr").text
        flow.capture("question-bank-light")
        flow.show("table tbody button").click()
        flow.text("x = 4", "[role=dialog]")
        flow.capture("question-detail-light")
        flow.press("Original question · exam.txt · line 6")
        flow.text("x = 4", "[aria-label='Extracted source text']")
        links = browser.find_elements(By.PARTIAL_LINK_TEXT, "Open original")
        assert any("/original" in link.get_attribute("href") for link in links)
        browser.switch_to.active_element.send_keys("\ue00c")
        flow.summary("Correct marks or topic mapping")
        flow.set("input[name=marks]", "10")
        flow.press("Save question correction")
        flow.text("Analysis queued")
        flow.process()
        flow.text("Review evidence", "[role=tabpanel][data-state=active]")
        flow.capture("evidence-review-light")
        flow.press("Exam patterns", "tab")
        flow.text("1 with reconciled offered marks")
        flow.link("Question Bank")
        flow.show("table tbody button").click()
        flow.text("10 marks", "[role=dialog]")
        flow.press("Close")
        flow.link("Final Exam Preparation")
        flow.text("Examination analysis ready")
        flow.capture("final-overview-light")
        browser.get(original_analysis + "&view=review")
        flow.text("Review evidence", "[role=tabpanel][data-state=active]")
        flow.summary("Review questions with unresolved marks")
        flow.summary("Correct marks or topic mapping")
        flow.capture("evidence-review-flagged-light")


def test_study_roadmap_replans_and_exports_in_browser(live_server_url: str, tmp_path: Path) -> None:
    from datetime import date, timedelta
    from urllib.request import urlopen

    documents = [
        ("scope.md", "syllabus", "# Syllabus\n## Signals\n- Sampling (core)\n- Quantization\n"),
        ("sampling.md", "lecture", "# Sampling\nSampling converts a continuous signal to a discrete signal.\n"),
        ("exam.txt", "past_paper", "Academic Year: 2024\nSession: Spring\nTotal Marks: 15\n"
         "Answer all questions.\n1. Compute the sampling response for x = 4. [15]\n"),
    ]
    downloads = tmp_path / "downloads"
    downloads.mkdir()
    options = _chrome_options()
    options.add_experimental_option("prefs", {"download.default_directory": str(downloads), "download.prompt_for_download": False})
    with webdriver.Chrome(options=options) as browser:
        flow = BrowserFlow(browser, live_server_url, tmp_path)
        flow.viewport(1280, 800)
        flow.assess_materials("Synthetic study plan", documents)
        flow.analyze()
        flow.link("Study Roadmap")
        flow.set("input[name=exam_date]", date.today() + timedelta(days=7))
        flow.capture("roadmap-configuration-laptop")
        flow.press("Generate roadmap")
        flow.text("Master roadmap", "[role=tabpanel][data-state=active]")
        flow.summary("Sampling")
        flow.capture("master-roadmap-laptop")
        flow.press("Daily study plan", "tab")
        flow.press("Mark task complete")
        flow.text("Study progress saved.")
        flow.capture("daily-plan-laptop")
        browser.refresh()
        flow.text("Daily study plan", "[role=tabpanel][data-state=active]")
        flow.text("Completed", "nav[aria-label='Scheduled tasks']")
        flow.press("Master roadmap", "tab")
        flow.summary("Sampling")
        flow.summary("Question 1 ·")
        flow.text("x = 4", "[role=tabpanel][data-state=active]")
        flow.press("Original question · exam.txt · line 5")
        assert "/original" in flow.show("[role=dialog] a[href*='/original']").get_attribute("href")
        flow.press("Close")
        Select(flow.show("select[name=outcome]")).select_by_value("stuck")
        flow.press("Log question practice")
        flow.text("Practice outcome recorded.")
        flow.press("Progress and replanning", "tab")
        flow.text("1 unique attempted overall")
        flow.text("Got stuck")
        flow.capture("roadmap-progress-laptop")
        flow.summary("Adjust the schedule")
        flow.set("input[name=exam_date]", date.today() + timedelta(days=4))
        flow.set("input[name=hours]", "1")
        flow.capture("roadmap-replanning-laptop")
        flow.press("Replan remaining work")
        flow.text("Revision 2", "main header")
        flow.text("Examination moved")
        flow.text("Got stuck")
        flow.text("Preserved completed work")
        flow.summary("Compare topic allocations")
        flow.text("min ·", "[role=tabpanel][data-state=active]")
        flow.capture("roadmap-allocation-comparison-light")
        initial = browser.current_url
        for fmt, extension, marker, media in (
            ("markdown", "md", "# ", "text/markdown"),
            ("json", "json", '"schedule"', "application/json"),
            ("ics", "ics", "BEGIN:VCALENDAR", "text/calendar"),
        ):
            flow.press("Export")
            link = flow.show(f"[role=menu] a[href*='format={fmt}']")
            with urlopen(link.get_attribute("href"), timeout=5) as exported:
                assert media in exported.headers["Content-Type"]
                assert marker in exported.read().decode()
            link.click()
            downloaded = downloads / f"study-roadmap-r2.{extension}"
            flow.wait.until(lambda _: downloaded.exists())
            assert marker in downloaded.read_text(encoding="utf-8")
        assert browser.current_url == initial
        flow.theme("Dark")
        flow.viewport(768, 900)
        flow.capture("roadmap-progress-tablet-dark")
        flow.viewport(390, 844)
        flow.press("Daily study plan", "tab")
        flow.capture("daily-plan-mobile-dark")


def test_examination_blueprint_mock_simulation_and_review_in_browser(live_server_url: str, tmp_path: Path) -> None:
    from datetime import date, timedelta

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
    with webdriver.Chrome(options=_chrome_options()) as browser:
        flow = BrowserFlow(browser, live_server_url, tmp_path)
        flow.viewport()
        flow.assess_materials("Mock Simulation Course", documents)
        flow.analyze()
        flow.press("Exam patterns", "tab")
        flow.text("2 with reconciled offered marks")
        flow.capture("historical-analysis-two-papers-light")
        flow.link("Study Roadmap")
        flow.set("input[name=exam_date]", date.today() + timedelta(days=7))
        flow.press("Generate roadmap")
        flow.text("Master roadmap", "[role=tabpanel][data-state=active]")
        flow.link("Exam Practice")
        flow.text("Historically inferred")
        flow.summary("Section B")
        flow.capture("examination-blueprint-light")
        flow.press("Adjust blueprint")
        flow.capture("blueprint-adjustment-light")
        flow.set("input[name=title]", "Confirmed practice blueprint")
        flow.press("Save blueprint adjustment")
        flow.text("Student-adjusted")
        flow.press("Historical practice", "tab")
        flow.capture("practice-configuration-light")
        Select(flow.show("select[name=paper]")).select_by_index(1)
        flow.press("Create practice set")
        flow.text("Practice preview")
        flow.link("Back to configuration")
        flow.press("Mock examinations", "tab")
        flow.capture("mock-generation-light")
        if os.getenv("SLIDEPILOT_SCREENSHOTS"):
            browser.execute_script("""
                const original = window.fetch;
                const gate = new Promise(resolve => { window.releaseMock = resolve; });
                window.fetch = async (...args) => {
                    const response = await original(...args);
                    if (String(args[0]).endsWith('/mocks')) await gate;
                    return response;
                };
            """)
        flow.press("Generate historical mock")
        if os.getenv("SLIDEPILOT_SCREENSHOTS"):
            flow.text("Generating examination")
            flow.capture("mock-generating-light")
            browser.execute_script("window.releaseMock()")
        flow.text("Examination preview")
        flow.capture("historical-mock-light")
        flow.press("Start examination session")
        flow.show("[role=timer]")
        flow.text("Selected marks: 10 / 20")
        flow.capture("exam-session-light")
        assert len(browser.find_elements(By.CSS_SELECTOR, "nav[aria-label='Examination questions'] button")) == 1
        Select(flow.show("nav[aria-label='Examination questions'] select")).select_by_index(1)
        assert len(browser.find_elements(By.CSS_SELECTOR, "nav[aria-label='Examination questions'] button")) == 2
        flow.show("label:has(input[type=checkbox]) input[type=checkbox]").click()
        flow.text("Selected marks: 20 / 20")
        flow.press("Pause")
        flow.text("Session paused")
        paused = flow.show("[role=timer]").text
        browser.refresh()
        flow.text("Session paused")
        assert flow.show("[role=timer]").text == paused
        flow.text("Selected marks: 20 / 20")
        flow.press("Resume")
        flow.wait.until(lambda _: flow.show("[role=timer]").text != paused)
        flow.theme("Dark")
        flow.viewport(390, 844)
        flow.capture("exam-session-mobile-dark")
        flow.viewport()
        flow.press("Complete examination")
        flow.press("Finish session")
        flow.text("Post-examination review")
        flow.capture("post-exam-entry-dark")
        Select(flow.show("select[name^='outcome-']")).select_by_value("stuck")
        flow.press("Save post-exam review")
        flow.text("self-reported by the student")
        flow.text("Reviewed")
        flow.capture("post-exam-review-dark")
        flow.link("Review study roadmap")
        flow.text("Got stuck")
        flow.text("Weak topics")
        flow.link("Exam Practice")
        flow.press("Attempt history", "tab")
        flow.text("Reviewed")
        flow.capture("attempt-history-dark")
        flow.press("Mock examinations", "tab")
        flow.press("Generate AI mock")
        flow.text("Practice fallback")
        flow.text("external semantic provider is not configured")
        assert "Examination preview" not in flow.show("main").text
        flow.capture("practice-fallback-dark")


def test_final_analysis_and_roadmap_without_past_papers(live_server_url: str, tmp_path: Path) -> None:
    from datetime import date, timedelta

    documents = [
        ("syllabus.md", "syllabus", "# Syllabus\n## Circuit analysis\n- Node voltage (core)\n- Loop current\n"),
        ("lecture.md", "lecture", "# Node voltage\nNode voltage analysis uses current balance at independent nodes.\n"),
    ]
    with webdriver.Chrome(options=_chrome_options()) as browser:
        flow = BrowserFlow(browser, live_server_url, tmp_path)
        flow.assess_materials("Synthetic circuits", documents)
        flow.text("Past papers are optional.")
        flow.analyze()
        flow.text("Node voltage", "[role=tabpanel][data-state=active]")
        flow.link("Question Bank")
        flow.text("No historical questions were extracted")
        flow.link("Exam Practice")
        flow.text("Insufficient evidence")
        flow.link("Study Roadmap")
        flow.set("input[name=exam_date]", date.today() + timedelta(days=4))
        flow.press("Generate roadmap")
        flow.text("Master roadmap", "[role=tabpanel][data-state=active]")
        flow.text("Node voltage", "[role=tabpanel][data-state=active]")
        flow.link("Final Exam overview")
        flow.text("Study roadmap ready")
        flow.viewport()
        flow.capture("final-overview-with-roadmap-light")
