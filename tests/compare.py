"""Renders the label with the current code and compares it with tests/baseline/*.png.
Fails if more than 0.5 % of pixels differ noticeably. Diff images go to tests/out/."""
import os, sys
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
from harness import ROOT, server, operator_page, set_operator, label_png, COMBOS

BASE = os.path.join(ROOT, "tests", "baseline")
OUT = os.path.join(ROOT, "tests", "out")
os.makedirs(OUT, exist_ok=True)


def diff(a_path, b_path, out_path):
    a = Image.open(a_path).convert("L"); b = Image.open(b_path).convert("L")
    if a.size != b.size:
        b = b.resize(a.size)
    d = ImageChops.difference(a, b)
    hist = d.histogram()
    bad = sum(hist[64:])
    d.point(lambda x: 255 if x >= 64 else 0).save(out_path)
    return bad / (a.size[0] * a.size[1]), a.size


def run(limit=0.005):
    fails = []
    with server() as url, sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx, page, errors = operator_page(b, url)
        for c in COMBOS:
            c = dict(c); name = c.pop("name")
            set_operator(page, **c)
            now = os.path.join(OUT, name + ".png")
            label_png(page, now)
            frac, size = diff(os.path.join(BASE, name + ".png"), now, os.path.join(OUT, name + "-diff.png"))
            print(f"{name}: {frac * 100:.3f}% pixels differ (size {size})")
            if frac > limit:
                fails.append(name)
        b.close()
        if errors:
            fails.append("console errors: " + "; ".join(errors))
    return fails


if __name__ == "__main__":
    f = run()
    print("FAIL" if f else "OK", f)
    sys.exit(1 if f else 0)
