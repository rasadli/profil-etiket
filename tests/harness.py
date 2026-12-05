"""Shared test helpers: a static server for the repo and a mocked api.github.com.

Run the tests with a Python that has `playwright`, `pillow` and `pypdf` installed:
    python tests/baseline.py   # (once, on the old version) saves reference label images
    python tests/e2e.py        # full test run
Nothing here is used by the website itself.
"""
import base64, contextlib, hashlib, json, os, socket, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIXED_TIME = "2026-03-14T09:05:00"


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@contextlib.contextmanager
def server():
    port = free_port()
    p = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"], cwd=ROOT,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
            break
        except OSError:
            time.sleep(0.1)
    try:
        yield url
    finally:
        p.terminate()


class MockGitHub:
    """In-memory repo: answers the few Git Data API calls js/github.js makes."""

    def __init__(self, data_text):
        self.files = {"data/data.json": data_text.encode()}
        self.head = self._sha("c0")
        self.commits = []      # list of dicts {message, files:{path:bytes}, removed:[...]}
        self.blobs = {}
        self.trees = {}
        self.calls = []

    @staticmethod
    def _sha(s):
        return hashlib.sha1(str(s).encode() + str(time.time_ns()).encode()).hexdigest()

    def data(self):
        return json.loads(self.files["data/data.json"].decode())

    def handle(self, route, request):
        try:
            return self._handle(route, request)
        except Exception:  # never let a test request reach the real api.github.com
            import traceback; traceback.print_exc()
            return route.fulfill(status=500, json={"message": "mock error"})

    def _handle(self, route, request):
        path = request.url.split("api.github.com", 1)[1].split("?")[0]
        method = request.method
        self.calls.append((method, path))
        if not request.all_headers().get("authorization", "").startswith("Bearer "):
            return route.fulfill(status=401, json={"message": "Bad credentials"})
        base = "/repos/o/r"
        body = json.loads(request.post_data) if request.post_data else None
        if path == base:
            return route.fulfill(json={"default_branch": "main", "permissions": {"push": True}})
        if path == base + "/git/ref/heads/main":
            return route.fulfill(json={"object": {"sha": self.head}})
        if path.startswith(base + "/contents/"):
            fp = path[len(base + "/contents/"):]
            if fp not in self.files:
                return route.fulfill(status=404, json={"message": "Not Found"})
            raw = self.files[fp]
            return route.fulfill(json={"content": base64.b64encode(raw).decode(), "sha": hashlib.sha1(raw).hexdigest()})
        if path.startswith(base + "/git/commits/") and method == "GET":
            return route.fulfill(json={"tree": {"sha": "tree-" + path.rsplit("/", 1)[1]}})
        if path == base + "/git/blobs" and method == "POST":
            sha = self._sha("b")
            self.blobs[sha] = base64.b64decode(body["content"])
            return route.fulfill(status=201, json={"sha": sha})
        if path == base + "/git/trees" and method == "POST":
            sha = self._sha("t")
            self.trees[sha] = body["tree"]
            return route.fulfill(status=201, json={"sha": sha})
        if path == base + "/git/commits" and method == "POST":
            sha = self._sha("c")
            files, removed = {}, []
            for e in self.trees[body["tree"]]:
                if e["sha"] is None:
                    removed.append(e["path"])
                else:
                    files[e["path"]] = self.blobs[e["sha"]]
            self.commits.append({"sha": sha, "message": body["message"], "parent": body["parents"][0], "files": files, "removed": removed})
            return route.fulfill(status=201, json={"sha": sha})
        if path == base + "/git/refs/heads/main" and method == "PATCH":
            c = next(c for c in self.commits if c["sha"] == body["sha"])
            if c["parent"] != self.head:
                return route.fulfill(status=422, json={"message": "Update is not a fast forward"})
            self.files.update(c["files"])
            for p in c["removed"]:
                self.files.pop(p, None)
            self.head = c["sha"]
            return route.fulfill(json={"object": {"sha": self.head}})
        return route.fulfill(status=404, json={"message": "mock: unhandled " + method + " " + path})


def attach(page, gh=None, serve_data=True):
    """Route api.github.com to the mock and (optionally) serve the mock's data.json and pushed images to the site."""
    errors = []
    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    if gh:
        page.route("https://api.github.com/**", gh.handle)
        if serve_data:
            def data_route(route, request):
                path = request.url.split("/", 3)[3].split("?")[0]
                if path in gh.files and path != "data/data.json" and not os.path.exists(os.path.join(ROOT, path)):
                    return route.fulfill(body=gh.files[path], content_type="image/png")
                if path == "data/data.json":
                    return route.fulfill(body=gh.files[path], content_type="application/json")
                return route.continue_()
            page.route(lambda u: "api.github.com" not in u and ("/data/data.json" in u or "/images/" in u), data_route)
    return errors


def label_png(page, out, scale_from="#pv"):
    """Screenshot the rendered label at its true size (no preview scaling)."""
    page.evaluate("""(sel) => {
      document.getElementById('__shot')?.remove();
      const src = document.querySelector(sel + ' .label');
      const w = document.createElement('div'); w.id = '__shot';
      w.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff;padding:0';
      const c = src.cloneNode(true); c.style.transform = 'none'; c.style.position = 'static';
      w.appendChild(c); document.body.appendChild(w);
    }""", scale_from)
    page.wait_for_timeout(100)
    page.locator("#__shot .label").screenshot(path=out)
    page.evaluate("document.getElementById('__shot').remove()")


def set_operator(page, series_name, profile_az, body=None, lam_out=None, lam_in=None, length=None, pieces=None, shift=None):
    page.select_option("#series", label=series_name)
    page.select_option("#profile", label=profile_az)
    if body: page.select_option("#body", value=body)
    if lam_out: page.select_option("#lamOut", value=lam_out)
    if lam_in: page.select_option("#lamIn", value=lam_in)
    if shift: page.select_option("#shift", value=shift)
    if length is not None: page.fill("#length", str(length))
    if pieces is not None: page.fill("#pieces", str(pieces))
    page.wait_for_timeout(150)


COMBOS = [
    dict(name="c1", series_name="LEYSAN", profile_az="ÇƏRÇİVƏ (E7L)"),
    dict(name="c2", series_name="LEYSAN", profile_az="QAPI QANAD (E7L)", body="TÜND BOZ", lam_out="ALTUNMEŞƏ", lam_in="AĞ", length=6.5, pieces=6, shift="C"),
    dict(name="c3", series_name="LEYSAN", profile_az="ŞTAPİK 24MM (E7L)", body="KARAMEL", lam_out="ANTRASİT QRİ", lam_in="QARA QƏHVƏYİ", length=5.8, pieces=20, shift="B"),
    dict(name="c4", series_name="MAXİMUS", profile_az="ÇƏRÇİVƏ (P7)", body="QƏHVƏYİ", lam_out="YOXDUR", lam_in="YOXDUR", length=6, pieces=4, shift="D"),
]


def operator_page(browser, url, gh=None, scale=6):
    ctx = browser.new_context(viewport={"width": 1400, "height": 900}, device_scale_factor=scale)
    page = ctx.new_page()
    page.clock.set_fixed_time(FIXED_TIME)
    errors = attach(page, gh)
    page.goto(url + "/index.html")
    page.wait_for_selector("#pv .label")
    page.evaluate("document.fonts.ready")
    return ctx, page, errors
