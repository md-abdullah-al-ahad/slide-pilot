"""Stage 3 browser coverage against FastAPI and the offline CT synthesizer."""

from pathlib import Path
from urllib.request import urlopen

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

from app.workspace.library import CourseLibrary
from test_document_library_e2e import synthetic_pdf
from test_slide_pilot_e2e import _chrome_options, live_server_url


def test_ct_upload_prepare_reopen_adjust_export_and_delete(live_server_url: str, tmp_path: Path) -> None:
    lecture = tmp_path / "sampling.md"
    slide_text = " ".join(
        f"{term} describes changing a continuous signal into a sequence. "
        "Derive the sampling equation and compare the reconstruction methods. "
        for term in ("Frequency", "Reconstruction", "Interpolation", "Aliasing", "Filtering")
    )
    lecture.write_text("\n\n---\n\n".join(
        f"# {title}\n\n{slide_text}"
        for title in ("Sampling and Reconstruction", "Sampling Frequency", "Aliasing", "Interpolation", "Reconstruction Filters")
    ), encoding="utf-8")

    downloads = tmp_path / "downloads"
    downloads.mkdir()
    options = _chrome_options()
    options.add_experimental_option("prefs", {
        "download.default_directory": str(downloads),
        "download.prompt_for_download": False,
    })
    with webdriver.Chrome(options=options) as browser:
        wait = WebDriverWait(browser, 15)
        browser.execute_cdp_cmd("Emulation.setEmulatedMedia", {
            "features": [{"name": "prefers-reduced-motion", "value": "reduce"}],
        })

        def visible(css):
            return wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, css)))

        def click(text, role=None):
            target = f"//*[@role='{role}']" if role else "//button"
            wait.until(EC.element_to_be_clickable(
                (By.XPATH, f"{target}[normalize-space()='{text}' or @aria-label='{text}']")
            )).click()

        def text_in(css, text):
            wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, css), text))

        browser.get(live_server_url + "/ct")
        text_in("h1", "CT Preparation")
        click("Generate study plan")
        text_in("[role='alert']", "Choose a lecture file")
        visible("#ct-file").send_keys(str(lecture))
        visible("#ct-syllabus").send_keys("sampling, reconstruction, interpolation, filtering")
        visible("summary").click()
        click("BM25 lexical matching")
        click("Hybrid (BM25 + character n-grams)", "option")
        click("Generate study plan")
        text_in("h1", "Sampling and Reconstruction")
        plan_url = browser.current_url
        assert "/ct/plans/" in plan_url
        text_in("main", "Original file preview unavailable")

        phases = browser.find_elements(By.CSS_SELECTOR, "nav[aria-label='Study phases'] ol button")
        assert len(phases) > 1
        phases[1].click()
        assert phases[1].get_attribute("aria-current") == "step"
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "article summary"))).click()
        assert visible("article details ol li").text
        click("Slide depth matrix", "tab")
        text_in("table", "Classification details")
        click("All depths")
        click("Core", "option")
        core_cells = browser.find_elements(By.CSS_SELECTOR, "tbody tr td:nth-child(3)")
        assert core_cells and all(cell.text == "Core" for cell in core_cells)
        click("Study phases", "tab")

        browser.find_element(By.CSS_SELECTOR, "nav[aria-label='Study phases'] ol button").click()
        visible("#phase-complete").click()
        text_in("main header", "1/")
        wait.until(EC.element_to_be_clickable((By.ID, "phase-confidence"))).click()
        click("2 · Low", "option")
        text_in("article footer", "Needs review")
        browser.refresh()
        text_in("main header", "1/")
        browser.find_element(By.CSS_SELECTOR, "nav[aria-label='Study phases'] ol button").click()
        wait.until(lambda driver: driver.find_element(By.ID, "phase-complete").get_attribute("aria-checked") == "true")
        text_in("article footer", "2 · Low")
        browser.find_element(By.LINK_TEXT, "Saved plans").click()
        text_in("h1", "Saved study plans")
        text_in("main", "phases complete")
        wait.until(EC.element_to_be_clickable(
            (By.XPATH, "//a[.//div[normalize-space()='Sampling and Reconstruction']]")
        )).click()
        assert browser.current_url == plan_url

        click("Adjust time")
        text_in("[role='dialog']", "60 min")
        minutes = visible("[role='dialog'] input[type=number]")
        minutes.clear()
        minutes.send_keys("30")
        text_in("[role='dialog']", "30 min")
        click("Regenerate plan")
        text_in("main", "Budget 60 → 30 min")
        assert browser.current_url == plan_url
        visible("main [role='status'] + details summary").click()
        text_in("main", "Previous plan")
        text_in("main", "Updated plan")

        for label, fragment, content_type in (
            ("Markdown", "# ", "text/markdown"),
            ("JSON", '"phases"', "application/json"),
            ("Calendar (.ics)", "BEGIN:VCALENDAR", "text/calendar"),
        ):
            click("Export")
            click(label, "menuitem")
            text_in("[aria-label='Export preview']", fragment)
            download = browser.find_element(By.PARTIAL_LINK_TEXT, "Download ")
            with urlopen(download.get_attribute("href"), timeout=5) as response:
                assert content_type in response.headers["Content-Type"]
                attachment = response.headers["Content-Disposition"]
                assert "attachment" in attachment
                assert fragment in response.read().decode()
            saved_file = downloads / attachment.split('filename="', 1)[1].split('"', 1)[0]
            download.click()
            wait.until(lambda _: saved_file.exists())
            assert fragment in saved_file.read_text(encoding="utf-8")
            click("Close")

        browser.find_element(By.LINK_TEXT, "Saved plans").click()
        click("Actions for Sampling and Reconstruction")
        click("Delete plan", "menuitem")
        text_in("[role='dialog']", "This action is permanent.")
        click("Delete plan")
        text_in("main", "No saved study plans")
        browser.refresh()
        text_in("main", "No saved study plans")


def test_ct_uses_shared_source_and_maps_blank_pdf_pages(live_server_url: str, tmp_path: Path) -> None:
    library = CourseLibrary(tmp_path / "e2e.db", tmp_path / "files")
    course = library.create_course("Synthetic Signals")
    lecture = tmp_path / "slides.pdf"
    synthetic_pdf(
        lecture,
        r"Sampling on physical page two\nModel sampling as an impulse train. "
        "Derive the frequency of each spectral copy and explain aliasing "
        "when two copies overlap above the sampling limit.",
    )
    library.add_document(course.id, lecture.name, "lecture", lecture.read_bytes())
    while library.process_next():
        pass

    with webdriver.Chrome(options=_chrome_options()) as browser:
        wait = WebDriverWait(browser, 15)
        browser.get(f"{live_server_url}/ct?course={course.id}")
        wait.until(EC.element_to_be_clickable((By.LINK_TEXT, "slides.pdf"))).click()
        wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "main"), "Selected lecture material"))
        wait.until(EC.element_to_be_clickable((By.XPATH, "//button[normalize-space()='Generate study plan']"))).click()
        wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "h1"), "Sampling on physical page two"))
        browser.refresh()
        wait.until(EC.element_to_be_clickable((By.XPATH, "//button[normalize-space()='Inspect lecture source']"))).click()
        frame = wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, "[role='dialog'] iframe")))
        assert frame.get_attribute("src").endswith("#page=2")
        assert f"?course={course.id}" in browser.current_url
        assert "Physical page 2" in browser.find_element(By.CSS_SELECTOR, "[role='dialog']").text
