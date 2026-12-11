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


@check("operator number fields accept only numbers")
def t_numeric(browser, url):
    ctx, page, errors = operator_page(browser, url, None, scale=1)
    set_operator(page, "LEYSAN", "QAPI QANAD (E7L)")
    for sel, mode in (("#length", "decimal"), ("#pieces", "numeric"), ("#copies", "numeric")):
        assert page.get_attribute(sel, "inputmode") == mode, sel
    # typed key by key, like a phone keyboard
    cases = [("#length", "6a,5e.7x", "6.57"), ("#length", "-1+2,25", "12.25"), ("#length", "abc", ""),
             ("#pieces", "1e2-x5", "125"), ("#pieces", "4.5", "45"), ("#copies", "x3y", "3"), ("#copies", "１2", "2")]
    for sel, typed, want in cases:
        page.fill(sel, "")
        page.type(sel, typed)
        got = page.input_value(sel)
        assert got == want, (sel, typed, got, want)
    # pasted text is cleaned too
    page.fill("#pieces", "")
    page.evaluate("""() => { const el = document.getElementById('pieces'); el.focus();
        document.execCommand('insertText', false, '12 ədəd'); }""")
    assert page.input_value("#pieces") == "12", page.input_value("#pieces")
    # the preview uses the cleaned value
    page.fill("#length", ""); page.type("#length", "6,5m")
    page.fill("#pieces", ""); page.type("#pieces", "4")
    assert page.input_value("#length") == "6.5"
    assert "26" in page.text_content("#sTotal"), page.text_content("#sTotal")
    # letters in the print count can't get through; an empty count shows the message
    page.fill("#copies", ""); page.type("#copies", "abc")
    page.evaluate("window.print = () => {}")
    page.click("#printBtn")
    assert page.locator("#printMsg").is_visible()
    assert not errors, errors
    ctx.close()


def touch_page(browser, url, **kw):
    ctx = browser.new_context(has_touch=True, **kw)
    page = ctx.new_page()
    page.clock.set_fixed_time(FIXED_TIME)
    errors = attach(page, None)
    page.goto(url + "/index.html")
    page.wait_for_selector("#pv .label")
    return ctx, page, errors


@check("touch monitor on a PC: on-page number pad")
def t_numpad(browser, url):
    ctx, page, errors = touch_page(browser, url, viewport={"width": 1280, "height": 800})
    pad, K = page.locator("#numpad"), lambda k: page.tap(f'#numpad button[data-k="{k}"]')
    assert not pad.is_visible()
    # touching a number field opens the pad; the system keyboard is kept closed
    page.tap("#length")
    assert pad.is_visible() and page.get_attribute("#length", "inputmode") == "none"
    assert "Uzunluq" in page.text_content("#numpad .np-name")
    for k in "6.5": K(k)                      # first key replaces the old value
    assert page.input_value("#length") == "6.5"
    K("."); assert page.input_value("#length") == "6.5"   # only one decimal point
    K("del"); K("del"); K("."); K("2"); K("5")
    assert page.input_value("#length") == "6.25"
    assert page.text_content("#numpad .np-val") == "6.25"
    # another field: the pad follows it; no decimal point for whole numbers
    page.tap("#pieces")
    assert "ədəd" in page.text_content("#numpad .np-name")
    assert page.locator('#numpad button[data-k="."]').is_disabled()
    K("1"); K("2")
    assert page.input_value("#pieces") == "12"
    assert "75" in page.text_content("#sTotal"), page.text_content("#sTotal")   # 6.25 x 12
    K("ok")
    assert not pad.is_visible() and page.get_attribute("#pieces", "inputmode") == "numeric"
    # print count with the pad, then print
    page.tap("#copies"); K("clear"); K("2"); K("ok")
    page.evaluate("window.print = () => {}")
    page.tap("#printBtn")
    page.wait_for_function("document.querySelectorAll('#printArea .label').length === 2")
    # the ⌨ button opens it with a mouse too; tapping elsewhere closes it
    page.click('.np-field:has(#pieces) .np-btn')
    assert pad.is_visible() and "ədəd" in page.text_content("#numpad .np-name")
    page.tap("header.top", position={"x": 5, "y": 5})
    assert not pad.is_visible()
    # the pad is never printed
    page.tap("#length"); page.emulate_media(media="print")
    assert not pad.is_visible(); page.emulate_media(media="screen")
    assert not errors, errors
    ctx.close()


@check("phone: own number keyboard, no on-page pad")
def t_numpad_phone(browser, url):
    ua = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36"
    ctx, page, errors = touch_page(browser, url, viewport={"width": 390, "height": 844}, is_mobile=True, user_agent=ua)
    page.tap("#length")
    assert not page.locator("#numpad").is_visible()
    assert page.get_attribute("#length", "inputmode") == "decimal"
    assert not page.locator(".np-btn").first.is_visible()
    assert not errors, errors
    ctx.close()


def main():
    data_text = open(os.path.join(ROOT, "data", "data.json"), encoding="utf-8").read()
    with server() as url, sync_playwright() as pw:
        b = pw.chromium.launch()
        t_print(b, url)
        t_numeric(b, url)
        t_numpad(b, url)
        t_numpad_phone(b, url)
        for name, fn in TESTS:
            fn(b, url, MockGitHub(data_text))
        b.close()
    bad = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(bad)}/{len(RESULTS)} passed")
    for r in bad:
        print("  FAILED:", r[0], r[2])
    sys.exit(1 if bad else 0)


def admin_login(browser, url, gh, viewport=(1500, 1000)):
    ctx = browser.new_context(viewport={"width": viewport[0], "height": viewport[1]})
    page = ctx.new_page()
    page.clock.set_fixed_time(FIXED_TIME)
    errors = attach(page, gh)
    page.on("dialog", lambda d: d.accept())
    page.goto(url + "/admin.html")
    page.fill("#gOwner", "o"); page.fill("#gRepo", "r"); page.fill("#gToken", "github_pat_test")
    page.click("#loginForm button[type=submit]")
    page.wait_for_selector("#app:not(.hidden)")
    return ctx, page, errors


def open_designer(page):
    page.click("#tabs button[data-t=design]")
    page.wait_for_selector("#dzCanvas .label")


def slot(page, r, c):
    """Viewport coordinates of the centre of grid slot (row r, column c)."""
    return page.evaluate("""([r, c]) => {
      const ch = document.querySelector(`#dzCh [data-col="${c}"]`), rh = document.querySelector(`#dzRh [data-row="${r}"]`);
      const a = ch.getBoundingClientRect(), b = rh.getBoundingClientRect();
      return [a.left + a.width / 2, b.top + b.height / 2];
    }""", [r, c])


def click_slot(page, r, c, shift=False):
    x, y = slot(page, r, c)
    if shift: page.keyboard.down("Shift")
    page.mouse.click(x, y)
    if shift: page.keyboard.up("Shift")


def tpl(page):
    return page.evaluate("(() => { const d = Designer._state.ctx.data(), id = Designer._state.tplId; return d.layout.templates.find(t => t.id === id); })()")


def lab_text(page):
    return page.inner_text("#dzLab")


def publish(page):
    page.click("#publishBtn")
    page.locator("#appMsg.ok", has_text="Yayımlandı").wait_for(timeout=15000)


@check("weight per body colour: edit in admin, publish, operator uses the colour's kg/m")
def t_color_weight(browser, url, gh):
    ctx, page, errors = admin_login(browser, url, gh)
    assert page.text_content("#status") == "Dəyişiklik yoxdur", "colour ids must not count as a change"
    p = [x for x in gh.data()["profiles"] if x["id"] == "p01"][0]
    assert not p.get("kgByColor") and p["kgPerM"] == 1.38, p
    W = lambda cid: f'#wTable input[data-pid="p01"][data-cid="{cid}"]'
    # 1. the weights table: one column per colour, empty = standard (shown as placeholder)
    page.click("#tabs button[data-t=weights]")
    assert page.locator("#wTable thead th").count() == 2 + 4
    assert page.get_attribute(W("c2"), "placeholder") == "1,38"
    page.fill(W("c2"), "1,5")
    assert "Yayımlanmamış" in page.text_content("#status")
    page.fill(W("c3"), "1,4x")
    assert "bad" in page.get_attribute(W("c3"), "class")
    page.fill(W("c3"), "")
    # 2. renaming a colour keeps its weights
    page.click("#tabs button[data-t=bodyColors]")
    page.fill('input[data-bind="bodyColors.1.az"]', "BOZ")
    # 3. the profile dialog shows and edits the same values
    page.click("#tabs button[data-t=profiles]")
    page.click('button[data-act=editProfile][data-id="p01"]')
    assert page.input_value("#pKgC-c2") == "1,5"
    assert page.locator('label[for="pKgC-c2"]').text_content() == "BOZ"
    page.fill("#pKgC-c4", "1.6")
    page.click("#dlgSave")
    assert "+ 2 rəng" in page.locator("#view tbody tr", has=page.locator('[data-id="p01"]')).first.text_content()
    # 4. a new colour gets its own column; deleting a colour removes its weights
    page.click("#tabs button[data-t=bodyColors]")
    page.click('button[data-act=add][data-list=bodyColors]')
    page.locator("#view tbody tr:last-child input").first.fill("YAŞIL")
    page.locator("#view tbody tr:last-child input").nth(1).fill("GREEN")
    page.click("#tabs button[data-t=weights]")
    assert page.locator("#wTable thead th").count() == 2 + 5
    new_in = page.locator('#wTable input[data-pid="p01"]').last
    new_id = new_in.get_attribute("data-cid")
    new_in.fill("1,7")
    page.click("#tabs button[data-t=bodyColors]")
    page.click('button[data-act=del][data-list=bodyColors][data-i="3"]')  # 4th colour (c4)
    # 5. publish and check the data
    publish(page)
    d = gh.data()
    assert all(b.get("id") for b in d["bodyColors"]), d["bodyColors"]
    assert [b["az"] for b in d["bodyColors"]][1] == "BOZ"
    p = [x for x in d["profiles"] if x["id"] == "p01"][0]
    assert p["kgByColor"] == {"c2": 1.5, new_id: 1.7}, p
    assert p["kgPerM"] == 1.38
    assert not any("c4" in (x.get("kgByColor") or {}) for x in d["profiles"])
    # 6. operator page: the weight follows the chosen colour
    octx, op, oerr = operator_page(browser, url, gh, scale=1)
    op.select_option("#series", value=p["series"]); op.select_option("#profile", value="p01")
    op.fill("#length", "6"); op.fill("#pieces", "4")
    for body, kg, w in (("AĞ", "1,38", "33 kq"), ("BOZ", "1,5", "36 kq"), ("YAŞIL", "1,7", "41 kq")):
        op.select_option("#body", value=body)
        assert op.text_content("#sKg") == kg, (body, op.text_content("#sKg"))
        assert op.text_content("#sW") == w, (body, op.text_content("#sW"))
        assert w.split()[0] in op.text_content("#pv .label"), body
    assert not oerr and not errors, (oerr, errors)
    octx.close(); ctx.close()


@check("designer: resize, merge, style, content, format, undo/redo, insert/delete, publish, reload, operator page")
def t_designer(browser, url, gh):
    ctx, page, errors = admin_login(browser, url, gh)
    assert page.text_content("#status") == "Dəyişiklik yoxdur", "migration must not count as a change"
    open_designer(page)
    t0 = tpl(page)
    assert len(t0["cols"]) == 8 and len(t0["rows"]) == 17, (len(t0["cols"]), len(t0["rows"]))

    # 1. resize column A by dragging its border in the column header
    sep = page.locator('#dzCh [data-colsep="0"]').bounding_box()
    x, y = sep["x"] + sep["width"] / 2, sep["y"] + sep["height"] / 2
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 40, y, steps=5); page.mouse.up()
    t1 = tpl(page)
    assert t1["cols"][0] > t0["cols"][0] + 3, (t0["cols"][0], t1["cols"][0])
    assert abs(sum(t1["cols"]) - sum(t0["cols"])) < 0.01, "label width must stay the same"
    gtc = page.evaluate("document.querySelector('#dzLab .lbox').style.gridTemplateColumns")
    assert str(t1["cols"][0]) in gtc, gtc
    assert page.text_content("#status") != "Dəyişiklik yoxdur"

    # exact size by number
    click_slot(page, 0, 0)
    page.fill("#dzColW", "30")
    t1 = tpl(page)
    assert abs(t1["cols"][0] - 30) < 0.01, t1["cols"][0]

    # 2. merge A1:A2 (SERİYA ADI + SERİES NAME)
    click_slot(page, 0, 0); click_slot(page, 1, 0, shift=True)
    assert page.text_content(".dz-ref") == "A1:A2"
    page.click('[data-dz="merge"]')
    t2 = tpl(page)
    a1 = [c for c in t2["cells"] if c["r"] == 0 and c["c"] == 0][0]
    assert a1.get("rs") == 2 and not [c for c in t2["cells"] if c["r"] == 1 and c["c"] == 0]
    assert "SERİES NAME" not in lab_text(page)
    page.click('[data-dz="unmerge"]')
    assert "rs" not in [c for c in tpl(page)["cells"] if c["r"] == 0 and c["c"] == 0][0]
    page.keyboard.press("Control+z")  # undo the unmerge -> merged again
    assert [c for c in tpl(page)["cells"] if c["r"] == 0 and c["c"] == 0][0].get("rs") == 2

    # 3. style on the series value cell (B1:D2)
    click_slot(page, 0, 2)
    assert page.text_content(".dz-ref") == "B1:D2"
    page.fill("#dzFs", "5")
    page.click('[data-tg="i"]')
    page.locator("#dzColor").evaluate("(e) => { e.value = '#c8321e'; e.dispatchEvent(new Event('input', {bubbles: true})); }")
    page.click('[data-ha="left"]')
    st = page.evaluate("""(() => { const s = [...document.querySelectorAll('#dzLab .fit')].find(e => e.textContent === 'LEYSAN'); return [s.style.fontStyle, s.style.color, s.parentElement.style.justifyContent, s.dataset.fs]; })()""")
    assert st == ["italic", "rgb(200, 50, 30)", "flex-start", "5"], st

    # 4. content: KOD caption (A3) -> fixed text
    click_slot(page, 2, 0)
    page.select_option("#dzType", "text")
    page.fill("#dzText", "TEST XANA")
    assert "TEST XANA" in lab_text(page)

    # 5. format of the length value
    cell = [c for c in tpl(page)["cells"] if c.get("content", {}).get("field") == "length"][0]
    click_slot(page, cell["r"], cell["c"])
    page.fill("#dzFmt", '0.00 "metr"')
    assert "6.00 metr" in lab_text(page)

    # 6. undo / redo of the format change (canvas focused)
    page.wait_for_timeout(1300)
    page.locator("#dzCanvas").focus()
    page.keyboard.press("Control+z")
    assert "6.00 metr" not in lab_text(page) and "6.0m" in lab_text(page)
    page.keyboard.press("Control+y")
    assert "6.00 metr" in lab_text(page)

    # 7. insert a row (splits the selected row) and delete it again
    n = len(tpl(page)["rows"])
    click_slot(page, 16, 0)
    page.click('[data-dz="row-below"]')
    assert len(tpl(page)["rows"]) == n + 1
    click_slot(page, 17, 0)
    page.click('[data-dz="row-del"]')
    assert len(tpl(page)["rows"]) == n
    # insert/delete column keeps cells consistent
    click_slot(page, 0, 7)
    page.click('[data-dz="col-right"]'); assert len(tpl(page)["cols"]) == 9
    page.click('#dzCh [data-col="8"]')            # the new, empty column
    page.click('[data-dz="col-del"]'); assert len(tpl(page)["cols"]) == 8

    # 8. copy / paste format: B1 format onto the shift value cell
    click_slot(page, 0, 2); page.click('[data-dz="fmt-copy"]')
    sh = [c for c in tpl(page)["cells"] if c.get("content", {}).get("field") == "shift"][0]
    click_slot(page, sh["r"], sh["c"]); page.click('[data-dz="fmt-paste"]')
    sh = [c for c in tpl(page)["cells"] if c.get("content", {}).get("field") == "shift"][0]
    assert sh["style"].get("i") is True and sh["style"].get("fs") == 5, sh

    # 9. border preset "none"
    click_slot(page, 2, 0); page.click('[data-dz="bd-none"]')
    a3 = [c for c in tpl(page)["cells"] if c["r"] == 2 and c["c"] == 0][0]
    assert a3["style"]["bd"] == {"t": 0, "r": 0, "b": 0, "l": 0}, a3

    # 10. uploaded picture in a cell (PNG re-encoded through canvas)
    click_slot(page, 3, 0)
    with page.expect_file_chooser() as fc:
        page.select_option("#dzType", "image:custom")
    fc.value.set_files(os.path.join(ROOT, "images", "logo.png"))
    page.wait_for_selector("#dzLab img[src^='blob:']")
    path = [c for c in tpl(page)["cells"] if c["r"] == 3 and c["c"] == 0][0]["content"]["path"]
    assert path.startswith("images/layout/") and path.endswith(".png"), path

    # 11. publish (one commit) and check what was written
    publish(page)
    assert len(gh.commits) == 1, len(gh.commits)
    commit = gh.commits[0]
    assert path in commit["files"], list(commit["files"])
    assert commit["files"][path][:8] == b"\x89PNG\r\n\x1a\n"
    d = gh.data()
    t = next(x for x in d["layout"]["templates"] if x["id"] == d["layout"]["default"])
    assert any(c.get("content", {}).get("text") == "TEST XANA" for c in t["cells"])
    assert "label" not in d

    # 12. reload: auto-login from sessionStorage, the designer shows the published layout
    page.reload(); page.wait_for_selector("#app:not(.hidden)")
    assert page.text_content("#status") == "Dəyişiklik yoxdur"
    open_designer(page)
    assert "TEST XANA" in lab_text(page) and "6.00 metr" in lab_text(page)
    assert abs(tpl(page)["cols"][0] - 30) < 0.01
    assert not errors, errors
    ctx.close()

    # 13. the operator page renders the published layout
    octx, op, oerr = operator_page(browser, url, gh, scale=1)
    set_operator(op, "LEYSAN", "QAPI QANAD (E7L)")
    txt = op.inner_text("#pv")
    assert "TEST XANA" in txt and "6.00 metr" in txt, txt
    assert op.locator("#pv img[src^='images/layout/']").count() == 1
    r = print_pdf(op, 2)
    assert len(r.pages) == 2
    assert not oerr, oerr
    octx.close()


@check("designer: second template for one series (80x50), print size follows it")
def t_series_template(browser, url, gh):
    ctx, page, errors = admin_login(browser, url, gh)
    open_designer(page)
    page.click('[data-dz="tpl-dup"]')
    page.click(".dz-sec:last-child summary")
    page.fill("#dzName", "Kiçik 80×50")
    assert page.locator("#dzW").is_disabled() and page.locator("#dzH").is_disabled(), "size must be locked to the roll"
    page.click('[data-dz="size-unlock"]')  # confirm dialog is accepted by the test
    page.fill("#dzW", "80"); page.fill("#dzH", "50")
    t = tpl(page)
    assert t["width"] == 80 and t["height"] == 50 and t["name"] == "Kiçik 80×50", (t["width"], t["height"], t["name"])
    w = page.evaluate("document.querySelector('#dzLab .label').style.width")
    assert w == "80mm", w
    tid = t["id"]
    page.click("#tabs button[data-t=series]")
    page.locator("select[data-bind='series.1.layout']").select_option(tid)  # s2 = LEYSAN
    publish(page)
    d = gh.data()
    assert d["series"][1]["layout"] == tid and len(d["layout"]["templates"]) == 2
    assert not errors, errors
    ctx.close()
    octx, op, oerr = operator_page(browser, url, gh, scale=1)
    set_operator(op, "LEYSAN", "ÇƏRÇİVƏ (E7L)")
    r = print_pdf(op, 1)
    p = r.pages[0]
    assert abs(float(p.mediabox.width) / MM - 80) < 0.3 and abs(float(p.mediabox.height) / MM - 50) < 0.3
    set_operator(op, "MAXİMUS", "ÇƏRÇİVƏ (P7)")
    r = print_pdf(op, 1)
    p = r.pages[0]
    assert abs(float(p.mediabox.width) / MM - 100) < 0.3, "other series keep the default template"
    assert not oerr, oerr
    octx.close()


@check("reset to default layout reproduces the original label")
def t_reset(browser, url, gh):
    ctx, page, errors = admin_login(browser, url, gh)
    open_designer(page)
    orig = tpl(page)
    click_slot(page, 0, 0)
    page.fill("#dzColW", "40")
    page.click('[data-dz="tpl-reset"]')
    assert tpl(page) == orig
    page.click('[data-dz="undo"]')
    assert abs(tpl(page)["cols"][0] - 40) < 0.01
    assert not errors, errors
    ctx.close()


@check("small screens: designer shows a message; operator page fits a phone")
def t_small(browser, url, gh):
    ctx, page, errors = admin_login(browser, url, gh, viewport=(800, 900))
    page.click("#tabs button[data-t=design]")
    assert page.locator(".dz-small").is_visible() and not page.locator(".dz").is_visible()
    ctx.close()
    c2 = browser.new_context(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True)
    p2 = c2.new_page(); e2 = attach(p2, gh)
    p2.goto(url + "/index.html"); p2.wait_for_selector("#pv .label")
    over = p2.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 0, f"horizontal overflow {over}px"
    assert not e2 and not errors, (e2, errors)
    c2.close()


@check("designer: clicking a partly hidden canvas selects the clicked cell (no scroll jump)")
def t_click_scroll(browser, url, gh):
    ctx, page, errors = admin_login(browser, url, gh, viewport=(1500, 800))
    open_designer(page)
    x, y = slot(page, 12, 0)
    assert y < 790 and page.locator("#dzCanvas").bounding_box()["y"] + page.locator("#dzCanvas").bounding_box()["height"] > 800, y
    page.mouse.click(x, y)
    assert page.text_content(".dz-ref") == "A13", page.text_content(".dz-ref")
    assert not errors, errors
    ctx.close()


TESTS = [("colorweight", t_color_weight), ("designer", t_designer), ("clickscroll", t_click_scroll), ("series", t_series_template), ("reset", t_reset), ("small", t_small)]

if __name__ == "__main__":
    main()
