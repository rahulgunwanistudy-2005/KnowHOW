"""Verify a running KNOWHOW ZERO preview in headless Chromium."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

URL = os.getenv("KNOWHOW_PREVIEW_URL", "http://127.0.0.1:4173")
BASE = Path(os.getenv("KNOWHOW_SCREENSHOT_DIR", "docs/qa"))
BASE.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.getenv("KNOWHOW_BROWSER_EXECUTABLE"))
    page = browser.new_page(viewport={"width": 1320, "height": 940})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(URL)
    page.wait_for_load_state("networkidle")
    expect(page.get_by_role("heading", name="Knowledge continuity")).to_be_visible()
    page.goto(URL + "/#/component/%ZZ")
    expect(page.get_by_role("heading", name="Knowledge continuity")).to_be_visible()
    page.get_by_role("button", name="Create demo company").click()
    ledger = page.get_by_role("button", name="Ledger KPAY")
    expect(ledger).to_be_visible(timeout=10000)
    page.screenshot(path=f"{BASE}/portfolio-light.png", full_page=True, animations="disabled")
    ledger.click()
    expect(page.get_by_role("heading", name="Survival simulation")).to_be_visible()
    expect(page.locator(".replay-metrics").get_by_text("36%", exact=True)).to_be_visible()
    expect(page.locator(".simulation-footer").get_by_text("1", exact=True)).to_be_visible()
    page.get_by_role("button", name="Show the breaking set").click()
    expect(page.get_by_text("Below threshold")).to_be_visible()
    expect(page.get_by_text("3 unavailable facts")).to_be_visible()
    page.screenshot(path=f"{BASE}/survival-light.png", full_page=True, animations="disabled")
    page.get_by_role("button", name="Ledger replay double-posted payments").click()
    expect(page.get_by_role("heading", name="Ledger replay double-posted payments")).to_be_visible()
    page.get_by_role("button", name="Calibration", exact=True).click()
    expect(page.get_by_text("100%", exact=True)).to_be_visible()
    expect(page.get_by_text("0%", exact=True)).to_be_visible()
    page.get_by_role("button", name="The Replay", exact=True).click()
    page.get_by_role("button", name="Dark theme").click()
    expect(page.locator("html")).to_have_attribute("data-color-mode", "dark")
    page.screenshot(path=f"{BASE}/replay-dark.png", full_page=True, animations="disabled")
    for token, text in [
        ("ledger_replay_lock", "Hold the advisory lock `ledger_replay_lock` throughout reconciliation."),
        ("LEDGER_WRITE_MODE=shadow", "Set `LEDGER_WRITE_MODE=shadow` before the first replay batch."),
    ]:
        row = page.locator(".replay-row").filter(has=page.get_by_role("heading").filter(has_text=token))
        row.get_by_text("Capture this fact").click()
        row.get_by_label("Recovery guidance").fill(text)
        row.get_by_role("button", name="Write it down").click()
        expect(row.get_by_text("Recovery note saved.", exact=False)).to_be_visible()
    page.get_by_role("button", name="Re-run against today").click()
    expect(page.locator(".replay-metrics").get_by_text("55%", exact=True)).to_be_visible(timeout=10000)
    page.get_by_role("button", name="‹ Component").click()
    expect(page.locator(".simulation-footer").get_by_text("3", exact=True)).to_be_visible()
    page.get_by_role("button", name="Admin", exact=True).click()
    expect(page.get_by_role("heading", name="Admin settings")).to_be_visible()
    expect(page.get_by_text("Capture runbook fact", exact=True)).to_have_count(2)
    page.screenshot(path=f"{BASE}/admin-dark.png", full_page=True, animations="disabled")
    issue = browser.new_page(viewport={"width": 420, "height": 860})
    issue.on("pageerror", lambda error: errors.append(str(error)))
    issue.goto(URL + "/?issue=KPAY-67")
    issue.wait_for_load_state("networkidle")
    expect(issue.get_by_role("button", name="Use this fix as a drill")).to_be_visible()
    issue.screenshot(path=f"{BASE}/issue-panel-mobile.png", full_page=True, animations="disabled")
    issue.get_by_role("button", name="Use this fix as a drill").click()
    expect(issue.get_by_role("heading", name="Confirm the answer key")).to_be_visible()
    quote = issue.get_by_label("Exact resolution quote").first
    original_quote = quote.input_value()
    quote.fill("A fabricated quote absent from the source.")
    issue.get_by_role("button", name="Confirm and run drill").click()
    expect(issue.get_by_role("alert")).to_contain_text("requires an exact resolution quote")
    quote.fill(original_quote)
    issue.get_by_role("button", name="Confirm and run drill").click()
    expect(issue.get_by_role("button", name="Re-run against today")).to_be_visible(timeout=12000)
    assert not errors, errors
    print("Browser checks passed: demo, light/dark, departure, replay, calibration, capture, rerun 36% → 55% and bus factor 1 → 3, admin, mobile issue and answer confirmation.")
    browser.close()
