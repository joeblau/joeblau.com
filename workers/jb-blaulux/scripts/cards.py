# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright==1.66.0"]
# ///
"""Capture both social previews using the real specimen and local webfont."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

PUBLIC = Path(__file__).resolve().parents[1] / 'public'
BASE = 'http://localhost:33008'


def capture(browser, url, filename, width, height, scale, styles):
    page = browser.new_page(viewport={'width': width, 'height': height}, device_scale_factor=scale)
    page.goto(BASE + url)
    page.locator('#sample').wait_for()
    page.add_style_tag(content=styles)
    page.locator('#edit-text span').evaluate("el => el.textContent = 'Try the font'")
    page.evaluate('document.fonts.ready')
    assert page.evaluate("document.fonts.check('100px Blaulux')")
    page.screenshot(path=PUBLIC / filename)
    page.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    capture(browser, '/', 'og.png', 1200, 630, 1, """
        header, .controls, #glyphs, #about { display: none; }
        .stage { height: 630px; margin-block: 0; }
    """)
    # Leave the middle clear for X's own play button.
    capture(browser, '/player/', 'player.png', 480, 480, 2, """
        header, .controls label, .actions { display: none; }
        #specimen { padding: 0; grid-template-rows: 56% 44%; }
        .controls { display: flex; justify-content: center; }
        #edit-text { margin: 0; font-size: 29px; letter-spacing: -.04em; gap: 14px; }
        #edit-text svg { width: 30px; height: 30px; }
    """)
    browser.close()
