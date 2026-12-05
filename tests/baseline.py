"""Saves reference images of the label (tests/baseline/*.png). Run once on the version you want to compare against."""
import os
from playwright.sync_api import sync_playwright
from harness import ROOT, server, operator_page, set_operator, label_png, COMBOS

OUT = os.path.join(ROOT, "tests", "baseline")
os.makedirs(OUT, exist_ok=True)

with server() as url, sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx, page, errors = operator_page(b, url)
    for c in COMBOS:
        c = dict(c); name = c.pop("name")
        set_operator(page, **c)
        label_png(page, os.path.join(OUT, name + ".png"))
        print("saved", name)
    assert not errors, errors
    b.close()
