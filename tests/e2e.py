"""End-to-end tests. Run: python tests/e2e.py  (needs playwright, pillow, pypdf)."""
import io, json, os, sys, traceback
from pypdf import PdfReader
from playwright.sync_api import sync_playwright
from harness import ROOT, server, operator_page, set_operator, attach, MockGitHub, FIXED_TIME

MM = 72 / 25.4
RESULTS = []


def check(name):
    def deco(fn):
        def run(*a, **k):
            try:
                fn(*a, **k); RESULTS.append((name, True, "")); print("PASS", name)
            except Exception as e:  # noqa
                RESULTS.append((name, False, repr(e))); print("FAIL", name); traceback.print_exc()
        return run
    return deco


def print_pdf(page, copies):
    page.evaluate("window.print = () => {}")
    page.fill("#copies", str(copies))
    page.click("#printBtn")
    page.wait_for_function(f"document.querySelectorAll('#printArea .label').length === {copies}")
    page.print_bg = page.evaluate("getComputedStyle(document.querySelector('#printArea .lc[style*=background]')).backgroundColor")
    pdf = page.pdf(prefer_css_page_size=True, print_background=True)
    return PdfReader(io.BytesIO(pdf))


@check("print PDF: 100x76 mm, one label per page")
def t_print(browser, url, gh=None, size=(100, 76), copies=3):
    ctx, page, errors = operator_page(browser, url, gh, scale=1)
    set_operator(page, "LEYSAN", "QAPI QANAD (E7L)")
    r = print_pdf(page, copies)
    assert len(r.pages) == copies, f"{len(r.pages)} pages"
    for p in r.pages:
        w, h = float(p.mediabox.width) / MM, float(p.mediabox.height) / MM
        assert abs(w - size[0]) < 0.3 and abs(h - size[1]) < 0.3, (w, h)
    # the background colour of highlighted cells must be printed
    hl = page.print_bg
    assert hl not in ("rgba(0, 0, 0, 0)", "transparent"), hl
    assert not errors, errors
    ctx.close()


def main():
    data_text = open(os.path.join(ROOT, "data", "data.json"), encoding="utf-8").read()
    with server() as url, sync_playwright() as pw:
        b = pw.chromium.launch()
        t_print(b, url)
        for name, fn in TESTS:
            fn(b, url, MockGitHub(data_text))
        b.close()
    bad = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(bad)}/{len(RESULTS)} passed")
    for r in bad:
        print("  FAILED:", r[0], r[2])
    sys.exit(1 if bad else 0)


TESTS = []

if __name__ == "__main__":
    main()
