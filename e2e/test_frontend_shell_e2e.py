"""Browser coverage for the Stage 1 frontend shell."""

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

from test_slide_pilot_e2e import _chrome_options, live_server_url


def test_course_workspace_and_mobile_navigation(live_server_url: str) -> None:
    with webdriver.Chrome(options=_chrome_options()) as browser:
        wait = WebDriverWait(browser, 15)

        def heading(text: str):
            return wait.until(
                EC.visibility_of_element_located((By.XPATH, f"//h1[normalize-space()='{text}']"))
            )

        def button(text: str):
            return wait.until(EC.element_to_be_clickable(
                (By.XPATH, f"//button[normalize-space()='{text}' or @aria-label='{text}']")
            ))

        browser.get(live_server_url)
        heading("My Courses")
        button("New course").click()
        wait.until(EC.element_to_be_clickable((By.ID, "course-name"))).send_keys("Synthetic Signals")
        button("Create course").click()
        heading("Synthetic Signals")

        nav = browser.find_element(By.CSS_SELECTOR, "nav[aria-label='Workspace navigation']")
        nav.find_element(By.LINK_TEXT, "Documents").click()
        heading("Documents")
        assert browser.current_url.endswith("/documents")

        button("Change theme").click()
        wait.until(EC.element_to_be_clickable((By.XPATH, "//*[@role='menuitemradio' and normalize-space()='Dark']"))).click()
        wait.until(lambda driver: driver.find_element(By.TAG_NAME, "html").get_attribute("class") == "dark")
        browser.refresh()
        heading("Documents")
        assert browser.find_element(By.TAG_NAME, "html").get_attribute("class") == "dark"

        button("Toggle sidebar").click()
        assert button("Toggle sidebar").get_attribute("aria-expanded") == "false"
        button("Toggle sidebar").click()
        assert button("Toggle sidebar").get_attribute("aria-expanded") == "true"

        browser.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True,
        })
        wait.until(EC.invisibility_of_element_located((By.CSS_SELECTOR, "nav[aria-label='Workspace navigation']")))
        button("Toggle sidebar").click()
        wait.until(EC.element_to_be_clickable((By.LINK_TEXT, "Study Roadmap"))).click()
        heading("Study Roadmap")
        wait.until(EC.invisibility_of_element_located((By.CSS_SELECTOR, "[role='dialog']")))
        assert browser.execute_script("return document.documentElement.scrollWidth <= window.innerWidth")

        browser.get(live_server_url + "/dev/design-system")
        wait.until(EC.text_to_be_present_in_element((By.TAG_NAME, "main"), "Page not found"))
