"""Stage 2 browser coverage using only synthetic course materials."""

from pathlib import Path
from urllib.request import urlopen

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import Select, WebDriverWait

from app.workspace.library import CourseLibrary
from test_slide_pilot_e2e import _chrome_options, live_server_url


def synthetic_pdf(path: Path, text: str = "") -> None:
    writer = PdfWriter()
    writer.add_blank_page(612, 792)
    if text:
        page = writer.add_blank_page(612, 792)
        font = DictionaryObject({
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        })
        page[NameObject("/Resources")] = DictionaryObject({
            NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)}),
        })
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 16 Tf 40 700 Td ({text}) Tj ET".encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    writer.write(path)


def test_documents_upload_poll_inspect_and_isolate(live_server_url: str, tmp_path: Path) -> None:
    library = CourseLibrary(tmp_path / "e2e.db", tmp_path / "files")
    signals = library.create_course("Synthetic Signals")
    circuits = library.create_course("Synthetic Circuits")
    notes = tmp_path / "lecture.md"
    notes.write_text("# Sampling\n\nSynthetic lecture text.", encoding="utf-8")
    slides = tmp_path / "slides.pdf"
    synthetic_pdf(slides, "Physical page two")
    scanned = tmp_path / "scan.pdf"
    synthetic_pdf(scanned)
    invalid = tmp_path / "invalid.pdf"
    invalid.write_text("This is not PDF content.", encoding="utf-8")
    failure = tmp_path / "damaged.pdf"
    failure.write_bytes(b"%PDF-1.4\n%%EOF")

    with webdriver.Chrome(options=_chrome_options()) as browser:
        browser.execute_cdp_cmd("Emulation.setEmulatedMedia", {
            "features": [{"name": "prefers-reduced-motion", "value": "reduce"}],
        })
        wait = WebDriverWait(browser, 15)

        def visible(css):
            return wait.until(EC.visibility_of_element_located((By.CSS_SELECTOR, css)))

        def click(text):
            wait.until(EC.element_to_be_clickable(
                (By.XPATH, f"//button[normalize-space()='{text}' or @aria-label='{text}']")
            )).click()

        def choose(label, value, role="option"):
            click(label)
            wait.until(EC.element_to_be_clickable(
                (By.XPATH, f"//*[@role='{role}' and normalize-space()='{value}']")
            )).click()

        def text_in(css, value):
            wait.until(EC.text_to_be_present_in_element((By.CSS_SELECTOR, css), value))

        browser.get(f"{live_server_url}/courses/{signals.id}/documents")
        text_in("main", "No documents yet")
        click("Upload documents")
        browser.find_element(By.CSS_SELECTOR, "input[type=file]").send_keys(
            "\n".join(str(path) for path in (notes, slides, scanned, invalid, failure))
        )
        choose("Role for scan.pdf", "Past examination paper")
        choose("Role for damaged.pdf", "Syllabus")
        click("Upload files (5)")
        text_in("[role='dialog']", "The document does not have a valid PDF header.")
        text_in("[role='dialog']", "Queued")
        click("Done")
        text_in("table", "lecture.md")

        while library.process_next():
            pass
        text_in("table", "Ready")
        text_in("table", "Needs OCR")
        text_in("table", "Extraction failed")
        choose("Sort documents", "Name A to Z")
        assert browser.find_element(By.CSS_SELECTOR, "table tbody tr button").get_attribute("aria-label") == "damaged.pdf"
        choose("Filter by role", "Past examination paper")
        assert "lecture.md" not in visible("table").text
        click("scan.pdf")
        text_in("aside[aria-label='Document details']", "No extractable text was found")
        text_in("aside[aria-label='Document details']", "Needs OCR")
        click("Close document details")
        choose("Filter by role", "All roles")

        click("slides.pdf")
        panel = "aside[aria-label='Document details']"
        frame = visible(panel + " iframe")
        assert frame.get_attribute("src").endswith("#page=1")
        Select(visible("#physical-page")).select_by_value("2")
        wait.until(lambda driver: driver.find_element(By.CSS_SELECTOR, panel + " iframe").get_attribute("src").endswith("#page=2"))
        original_url = browser.find_element(By.LINK_TEXT, "Open original").get_attribute("href")
        with urlopen(original_url) as response:
            assert response.headers["Content-Type"] == "application/pdf"
            assert response.read(5) == b"%PDF-"
        click("Extracted text")
        text_in(panel + " pre", "Physical page two")
        click("Previous physical page")
        text_in(panel, "No extracted text on this physical page.")

        browser.find_element(By.LINK_TEXT, "Use in CT Preparation").click()
        text_in("main", "Selected lecture material")
        text_in("main", "slides.pdf")
        browser.refresh()
        text_in("main", "Selected lecture material")
        browser.find_element(By.LINK_TEXT, "Back to course documents").click()
        text_in(panel, "slides.pdf")

        choose("Select course", "Synthetic Circuits", role="menuitem")
        text_in("main", "Synthetic Circuits")
        browser.find_element(By.LINK_TEXT, "Open library").click()
        text_in("main", "No documents yet")
        assert f"/courses/{circuits.id}/documents" in browser.current_url
        assert "slides.pdf" not in visible("main").text
