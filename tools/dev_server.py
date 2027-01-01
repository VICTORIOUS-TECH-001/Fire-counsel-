"""Development-only static server with a same-origin, loopback-only API proxy.

Run `npm --prefix backend start` separately, then `python3 tools/dev_server.py`.
Never use Python's unrestricted directory server for this credential-bearing repo.
"""
import argparse
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
# Matches the maximum backend raw document upload ceiling (DOCUMENT_MAX_FILE_MB <= 60).
MAX_PROXY_BODY = 62 * 1024 * 1024
PROXY_TIMEOUT_SECONDS = 150

_MANIFEST = json.loads((ROOT / "public-files.json").read_text(encoding="utf-8"))
PUBLIC_FILES = set(_MANIFEST["files"])
ASSET_EXTENSIONS = set(_MANIFEST["assetExtensions"])
REDIRECTS = dict(_MANIFEST["redirects"])
STUDENT_WORKSPACE_BUNDLE = ROOT / _MANIFEST.get("studentWorkspaceBundle", "assets/student-workspace")
STUDENT_WORKSPACE_EXTENSIONS = set(_MANIFEST.get("studentWorkspaceExtensions", [".html", ".js", ".mjs", ".css", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".woff2"]))
WORKSPACE_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
}
# Pages that may use several threads (see backend/src/website.js).
ISOLATED_FILES = {f"/{name}" for name in _MANIFEST["isolatedFiles"]}

READER_LINK = re.compile(_MANIFEST["readerLink"])

MODULES_ROOT = ROOT / "backend" / "node_modules"
PDFJS_ROOT = MODULES_ROOT / "pdfjs-dist"
VENDOR_FILES = dict(_MANIFEST["vendorFiles"])
PDFJS_FILES = {folder: re.compile(pattern) for folder, pattern in _MANIFEST["pdfjsFiles"].items()}
PDFJS_TYPES = {".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm"}
PROXIED_HEADERS = ("Content-Type", "Content-Disposition", "Retry-After")


def _is_proxied_read(url_path):
    return (
        url_path.startswith("/api/")
        or url_path.startswith("/media/")
        or url_path.startswith("/case-files/")
        or url_path.startswith("/cases/files/")
        or url_path in ("/healthz", "/sitemap.xml", "/robots.txt", "/llms.txt")
    )


def pdfjs_file(url_path):
    """Mirror of backend/src/website.js resolvePdfjsFile: /vendor/pdfjs/<folder>/<file>."""
    match = re.match(r"^/vendor/pdfjs/([a-z_]+)/([^/]+)$", url_path)
    if not match or match.group(1) not in PDFJS_FILES or not PDFJS_FILES[match.group(1)].match(match.group(2)):
        return None
    folder = "legacy/build" if match.group(1) == "build" else match.group(1)
    target = PDFJS_ROOT / folder / match.group(2)
    return target if target.is_file() else None


def vendor_file(url_path):
    """Mirror of backend/src/website.js resolveVendorFile."""
    if url_path in VENDOR_FILES:
        target = MODULES_ROOT / VENDOR_FILES[url_path]
        return target if target.is_file() else None
    return pdfjs_file(url_path)


class FireCounselDevHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        url_path = urlsplit(getattr(self, "path", "")).path
        if url_path in ISOLATED_FILES or vendor_file(url_path) is not None:
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        super().end_headers()

    def send_head(self):
        url_path = urlsplit(self.path).path
        case_portal = url_path == "/cases/" or re.fullmatch(
            r"/cases/[a-z0-9]+(?:-[a-z0-9]+)*/?", url_path
        )
        publication_clean = url_path == "/publications/" or re.fullmatch(
            r"/publications/[a-z0-9]+(?:-[a-z0-9]+)*/?", url_path
        )
        legacy_case_entry = url_path in ("/cases", "/cases.html")
        reader = None if case_portal or legacy_case_entry else READER_LINK.match(url_path)
        case_query = urlsplit(self.path).query
        canonical_case_url = f"/cases/?{case_query}" if case_query else "/cases/"
        # A plain 301 to the canonical page must keep the query string; the
        # reader hint and redirects that carry their own query are complete on
        # their own and win.
        plain = REDIRECTS.get(url_path)
        merged = None
        if plain:
            if case_query and "?" not in plain:
                merged = f"{plain}?{case_query}"
            elif case_query:
                merged = f"{plain}&{case_query}"
            else:
                merged = plain
        redirect = canonical_case_url if legacy_case_entry else (None if case_portal or publication_clean else (
            f"/library.html?view=reader&doc={reader.group(1)}" if reader else merged
        ))
        # The retired Saved Library view keeps an honest home.
        if url_path == "/publications/library":
            redirect = "/publications/"
        if redirect:
            self.send_response(301)
            self.send_header("Location", redirect)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return BytesIO(b"")
        if url_path == "/exam-results":
            target = "/exam-results/dashboard" + (f"?{case_query}" if case_query else "")
            self.send_response(301)
            self.send_header("Location", target)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return BytesIO(b"")
        # The replacement Case Portal is one static SPA shell. Keep clean case
        # links in the address bar and let the offline React app select the case.
        # Clean page addresses are served in place, mirroring the production
        # Express server (backend/src/website.js): /ai serves ai.html at the
        # clean address, and the .html file itself keeps working.
        if re.fullmatch(r"/[a-z0-9][a-z0-9-]*", url_path):
            candidate = f"{url_path.lstrip('/')}.html"
            if candidate in PUBLIC_FILES:
                self.path = f"/{candidate}"
                url_path = self.path
        if case_portal:
            self.path = "/cases/index.html"
        if publication_clean:
            self.path = "/publications/index.html"
        if re.fullmatch(r"/exam-results/(?:dashboard|[0-9a-fA-F-]{36})", url_path):
            # Preserve the browser URL (so the module can read the attempt ID),
            # but serve the single Results Centre shell through the public allowlist.
            self.path = "/exam-results.html"
        if url_path == "/student-workspace" or url_path.startswith("/student-workspace/"):
            inner = "index.html" if url_path in ("/student-workspace", "/student-workspace/") else url_path[len("/student-workspace/"):]
            if not inner or "\\" in inner or "\x00" in inner or any(seg.startswith(".") for seg in inner.split("/")):
                self.send_error(404)
                return None
            rel_target = (STUDENT_WORKSPACE_BUNDLE / inner).resolve()
            try:
                rel_inner = rel_target.relative_to(STUDENT_WORKSPACE_BUNDLE.resolve())
            except ValueError:
                self.send_error(404)
                return None
            if rel_target.is_dir() or not rel_target.is_file() or rel_target.suffix.lower() not in STUDENT_WORKSPACE_EXTENSIONS:
                self.send_error(404)
                return None
            data = rel_target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", WORKSPACE_TYPES.get(rel_target.suffix.lower(), "application/octet-stream"))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return BytesIO(data)
        vendor = vendor_file(url_path)
        if vendor is not None:
            data = vendor.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", PDFJS_TYPES.get(vendor.suffix, "application/octet-stream"))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return BytesIO(data)
        target = Path(self.translate_path(self.path)).resolve()
        try:
            relative = target.relative_to(ROOT)
        except ValueError:
            self.send_error(404)
            return None
        parts = relative.parts
        path = relative.as_posix()
        is_asset = (
            len(parts) > 1 and parts[0] == "assets"
            and target.suffix.lower() in ASSET_EXTENSIONS
        )
        if any(part.startswith(".") for part in parts) or not (
            relative == Path(".") or path in PUBLIC_FILES or is_asset
        ):
            self.send_error(404)
            return None
        return super().send_head()

    def _json_error(self, status, message, code):
        payload = json.dumps({"error": message, "code": code}).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def _proxy_api(self):
        url_path = urlsplit(self.path).path
        allowed = _is_proxied_read(url_path) if self.command in ("GET", "HEAD") else url_path.startswith("/api/")
        if not allowed:
            self.send_error(404)
            return
        # HTTPConnection does not decode chunked input for this handler. Reject
        # ambiguous framing instead of silently forwarding an incomplete body.
        lengths = self.headers.get_all("Content-Length", [])
        if self.headers.get("Transfer-Encoding") or len(lengths) > 1:
            self._json_error(400, "Unsupported or ambiguous request framing.", "INVALID_BODY")
            return
        try:
            length = int(lengths[0]) if lengths else 0
            if length < 0:
                raise ValueError
        except ValueError:
            self._json_error(400, "Invalid Content-Length.", "INVALID_BODY")
            return
        if length > MAX_PROXY_BODY:
            self._json_error(413, "Request body too large.", "BODY_TOO_LARGE")
            return
        body = self.rfile.read(length) if length else None
        headers = {}
        for name in ("Authorization", "Content-Type", "Accept", "X-Fire-Counsel-Installation"):
            value = self.headers.get(name)
            if value:
                headers[name] = value
        # Replace, never forward, a browser-supplied X-Forwarded-For value. This
        # address may still be the hosting or proxy gateway, not the browser's public IP.
        headers["X-Forwarded-For"] = self.client_address[0]
        connection = HTTPConnection("127.0.0.1", self.server.api_port, timeout=PROXY_TIMEOUT_SECONDS)
        try:
            # Origin/Host/cookies are not forwarded. Firebase token verification
            # and administrator authorization still happen on the backend.
            connection.request(self.command, self.path, body=body, headers=headers)
            upstream = connection.getresponse()
            payload = upstream.read()
            self.send_response(upstream.status)
            for name in PROXIED_HEADERS:
                value = upstream.getheader(name)
                if value:
                    self.send_header(name, value)
            self.send_header("Content-Length", (upstream.getheader("Content-Length") or "0") if self.command == "HEAD" else str(len(payload)))
            self.end_headers()
            if payload and self.command != "HEAD":
                self.wfile.write(payload)
        except (OSError, HTTPException):
            self._json_error(502, "Local API is not available. Start the backend and check the proxy API port.", "API_UNAVAILABLE")
        finally:
            connection.close()

    def do_GET(self):
        if _is_proxied_read(urlsplit(self.path).path):
            return self._proxy_api()
        return super().do_GET()

    def do_HEAD(self):
        if _is_proxied_read(urlsplit(self.path).path):
            return self._proxy_api()
        return super().do_HEAD()

    do_POST = _proxy_api
    do_PUT = _proxy_api
    do_PATCH = _proxy_api
    do_DELETE = _proxy_api
    do_OPTIONS = _proxy_api


def create_server(port=8080, api_port=4000, handler=FireCounselDevHandler):
    server = ThreadingHTTPServer(("0.0.0.0", port), handler)
    server.api_port = api_port
    return server


def run(handler=FireCounselDevHandler, default_port=8080):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=default_port)
    parser.add_argument("--api-port", type=int, default=4000)
    args = parser.parse_args()
    with create_server(args.port, args.api_port, handler) as server:
        print(f"FIRE COUNSEL Ai preview on port {server.server_port}; /api/*, /media/*, /healthz proxy to loopback:{args.api_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    run()
