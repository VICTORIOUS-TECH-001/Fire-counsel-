"""Synthetic HTTP checks; never read credentials or contact a live provider."""
import json
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
from threading import Thread
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dev_server import FireCounselDevHandler, MAX_PROXY_BODY, create_server
from admin_preview_server import AdminPreviewHandler


class Upstream(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def respond(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length).decode() if length else ""
        payload = json.dumps({
            "method": self.command, "path": self.path, "body": body,
            "authorization": self.headers.get("Authorization"),
            "origin": self.headers.get("Origin"), "cookie": self.headers.get("Cookie"),
            "host": self.headers.get("Host"),
            "installation": self.headers.get("X-Fire-Counsel-Installation"),
            "forwarded": self.headers.get("X-Forwarded-For"),
        }).encode()
        self.send_response(401 if self.path == "/api/protected" else 200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = respond


class QuietMain(FireCounselDevHandler):
    def log_message(self, *_args):
        pass


class QuietAdmin(AdminPreviewHandler):
    def log_message(self, *_args):
        pass


class PreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        cls.main = create_server(0, cls.upstream.server_port, QuietMain)
        cls.admin = create_server(0, cls.upstream.server_port, QuietAdmin)
        # A reserved-then-closed port gives a deterministic unavailable upstream.
        unused = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        closed_port = unused.server_port
        unused.server_close()
        cls.offline = create_server(0, closed_port, QuietMain)
        cls.servers = [cls.upstream, cls.main, cls.admin, cls.offline]
        for server in cls.servers:
            Thread(target=server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        for server in cls.servers:
            server.shutdown()
            server.server_close()

    def request(self, path, method="GET", body=None, headers=None, server=None):
        connection = HTTPConnection("127.0.0.1", (server or self.main).server_port, timeout=5)
        try:
            connection.request(method, path, body=body, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_homepage_and_all_integration_assets_are_served(self):
        for path in ["/", "/home-hero.css", "/home-learning.css", "/home-ai.css", "/home-ai.mjs", "/home-ai-access.mjs", "/home-hero.mjs", "/homepage-copy.mjs", "/admin-homepage.mjs", "/admin.html", "/auth.html", "/complete-profile.html", "/complete-profile.mjs", "/exam-results.html", "/exam-results.mjs", "/integrations.css", "/branding.css", "/request-scope.mjs", "/installation.mjs", "/auth-gate.mjs", "/admin-database.mjs", "/admin-network.mjs", "/firebase/auth-client.mjs", "/firebase/auth-errors.mjs", "/firebase/client.mjs", "/firebase/firestore-client.mjs", "/firebase/content-schema.mjs", "/firebase/firebase-config.mjs"]:
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertTrue(body)
                self.assertEqual(headers["Cache-Control"], "no-store")
                self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        for removed in ["/study.html", "/workspace.css", "/styles.css", "/app.js", "/workspace.mjs", "/workspace-config.mjs", "/admin-workspace.mjs", "/student-profile.mjs"]:
            with self.subTest(removed=removed):
                self.assertEqual(self.request(removed)[0], 404)

    def test_student_workspace_bundle_is_served_and_source_stays_private(self):
        for path in ["/student-workspace", "/student-workspace/", "/student-workspace/index.html"]:
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertIn("text/html", headers["Content-Type"])
                self.assertIn(b"Fire Counsel Ai - Student Dashboard", body)
        status, headers, body = self.request("/student-workspace/src/assets/images/fire-counsel-justice-bg.png")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "image/png")
        self.assertGreater(len(body), 1000)
        for private in ["/student-workspace/package.json", "/student-workspace/vite.config.ts", "/student-workspace/src/App.tsx", "/student-workspace/src/server/app.ts"]:
            with self.subTest(private=private):
                self.assertEqual(self.request(private)[0], 404)

    def test_exam_results_attempt_and_dashboard_paths_serve_the_same_shell(self):
        for path in ["/exam-results/00000000-0000-4000-8000-000000000001", "/exam-results/dashboard"]:
            with self.subTest(path=path):
                status, _headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertIn(b"Results Centre", body)
                self.assertIn(b"exam-results.mjs", body)
        status, headers, _body = self.request("/exam-results")
        self.assertEqual(status, 301)
        self.assertEqual(headers["Location"], "/exam-results/dashboard")

    def test_clean_page_addresses_serve_the_file_in_place_like_the_express_server(self):
        # Production serves /ai as ai.html at the clean address (no redirect)
        # and keeps the .html file working for old links and bookmarks.
        for path in ["/ai", "/auth", "/examiner"]:
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 200)
                lowered = {name.lower(): value for name, value in headers.items()}
                self.assertIn("text/html", lowered["content-type"])
                file_status, _file_headers, file_body = self.request(f"{path}.html")
                self.assertEqual(file_status, 200)
                self.assertEqual(body, file_body)

    def test_public_case_pages_keep_their_clean_address_in_the_preview(self):
        for path in ["/cases/donoghue-v-stevenson-1932", "/cases/donoghue-v-stevenson-1932/"]:
            with self.subTest(path=path):
                status, _headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertIn(b"/cases/assets/case-portal.js", body)
                self.assertIn(b'<div id="root"></div>', body)
        # The React app reads the slug from location.pathname and opens the
        # matching case from its offline library without rewriting the URL.
        self.assertNotIn(b"cases.mjs", body)
        for path in ["/cases", "/cases.html"]:
            with self.subTest(path=path):
                status, headers, _body = self.request(path)
                self.assertEqual(status, 301)
                self.assertEqual(headers["Location"], "/cases/")
        status, headers, _body = self.request("/cases?q=snail")
        self.assertEqual(status, 301)
        self.assertEqual(headers["Location"], "/cases/?q=snail")
        status, _headers, body = self.request("/cases/")
        self.assertEqual(status, 200)
        self.assertIn(b"/cases/assets/case-portal.js", body)

    def test_public_publication_pages_keep_their_clean_address_in_the_preview(self):
        for path in ["/publications/sample-article-delete-me", "/publications/sample-article-delete-me/"]:
            with self.subTest(path=path):
                status, _headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertIn(b"/publications/assets/publications.js", body)
                self.assertIn(b'<div id="root"></div>', body)
        # The retired Saved Library view keeps an honest home.
        status, headers, _body = self.request("/publications/library")
        self.assertEqual(status, 301)
        self.assertEqual(headers["Location"], "/publications/")
        for path in ["/publications", "/publications.html"]:
            with self.subTest(path=path):
                status, headers, _body = self.request(path)
                self.assertEqual(status, 301)
                self.assertEqual(headers["Location"], "/publications/")
        status, headers, _body = self.request("/publications?tag=arbitration")
        self.assertEqual(status, 301)
        self.assertEqual(headers["Location"], "/publications/?tag=arbitration")
        status, _headers, body = self.request("/publications/")
        self.assertEqual(status, 200)
        self.assertIn(b"/publications/assets/publications.js", body)

    def test_case_pdf_routes_use_the_same_origin_api_proxy(self):
        for path in ["/case-files/storer.pdf", "/cases/files/storer.pdf"]:
            with self.subTest(path=path):
                status, _headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(body)["path"], path)

    def test_backend_git_tools_rules_test_files_and_package_metadata_are_private(self):
        for server in [self.main, self.admin]:
            for path in ["/.git/HEAD", "/%2egit/HEAD", "/backend/package.json", "/backend/.env", "/backend/%2eenv", "/tools/dev_server.py", "/firebase/firestore.rules", "/firebase/package.json", "/firebase/tests/security.rules.test.mjs", "/package.json", "/package-lock.json", "/tests/frontend/page-wiring.test.mjs", "/README.md"]:
                with self.subTest(server=server.server_port, path=path):
                    self.assertEqual(self.request(path, server=server)[0], 404)

    def test_library_engines_are_served_from_an_allowlist(self):
        for path in ["/vendor/jszip/jszip.min.js", "/vendor/pdfjs/build/pdf.min.mjs"]:
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertEqual(headers["Content-Type"], "text/javascript")
                self.assertGreater(len(body), 10_000)
        for path in ["/library.html", "/library-voice-worker.mjs", "/vendor/ort/ort-wasm-simd-threaded.wasm"]:
            with self.subTest(path=path):
                status, headers, _body = self.request(path)
                self.assertEqual((status, headers["Cross-Origin-Embedder-Policy"]), (200, "require-corp"))
        self.assertNotIn("Cross-Origin-Embedder-Policy", self.request("/auth.html")[1])
        for path in ["/vendor/", "/vendor/jszip/package.json", "/vendor/jszip/../express/index.js", "/vendor/jszip/%2e%2e/express/index.js"]:
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 404)

    def test_reader_links_open_the_document_and_nothing_else(self):
        status, headers, _body = self.request("/reader/doc-1_a")
        self.assertEqual((status, headers["Location"]), (301, "/library.html?view=reader&doc=doc-1_a"))
        for path in ["/reader/a/b", "/reader/a%0d%0aX-Bad:1", "/reader//evil.invalid", "/reader/a&view=x"]:
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 404)

    def test_directory_listings_are_not_available(self):
        for path in ["/assets/", "/data/", "/firebase/", "/backend/"]:
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 404)

    def test_head_serves_static_headers_without_a_body(self):
        status, headers, body = self.request("/auth.html", method="HEAD")
        self.assertEqual(status, 200)
        self.assertGreater(int(headers["Content-Length"]), 0)
        self.assertEqual(body, b"")

    def test_proxy_preserves_auth_body_method_query_and_upstream_status(self):
        for method in ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]:
            with self.subTest(method=method):
                status, headers, body = self.request("/api/echo?q=synthetic", method=method, body='{"test":true}', headers={"Content-Type": "application/json", "Authorization": "Bearer synthetic-token"})
                data = json.loads(body)
                self.assertEqual(status, 200)
                self.assertEqual(data["authorization"], "Bearer synthetic-token")
                self.assertEqual(data["method"], method)
                self.assertEqual(data["path"], "/api/echo?q=synthetic")
                self.assertEqual(data["body"], '{"test":true}')
                self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(self.request("/api/protected")[0], 401)

    def test_browser_origin_host_and_cookies_are_not_forwarded(self):
        status, _, body = self.request("/api/echo", headers={"Origin": "https://8080-sandbox.e2b.app", "Host": "8080-sandbox.e2b.app", "Cookie": "never-forward=this"})
        data = json.loads(body)
        self.assertEqual(status, 200)
        self.assertIsNone(data["origin"])
        self.assertIsNone(data["cookie"])
        self.assertEqual(data["host"], f"127.0.0.1:{self.upstream.server_port}")

    def test_proxy_preserves_installation_but_replaces_client_asserted_ip(self):
        status, _, body = self.request("/api/v1/profile", headers={
            "X-Fire-Counsel-Installation": "a" * 43,
            "X-Forwarded-For": "203.0.113.99", "X-Real-IP": "203.0.113.88",
        })
        data = json.loads(body)
        self.assertEqual(status, 200)
        self.assertEqual(data["installation"], "a" * 43)
        self.assertEqual(data["forwarded"], "127.0.0.1")

    def test_head_api_requests_are_proxied_without_a_body(self):
        status, headers, body = self.request("/api/echo", method="HEAD")
        self.assertEqual(status, 200)
        self.assertGreater(int(headers["Content-Length"]), 0)
        self.assertEqual(body, b"")

    def test_offline_api_returns_safe_json_not_a_directory_or_traceback(self):
        status, headers, body = self.request("/api/health", server=self.offline)
        self.assertEqual(status, 502)
        self.assertEqual(json.loads(body)["code"], "API_UNAVAILABLE")
        self.assertEqual(headers["Content-Type"], "application/json; charset=utf-8")

    def test_proxy_rejects_oversized_and_invalid_content_lengths(self):
        for length, expected in [(str(MAX_PROXY_BODY + 1), 413), ("-1", 400), ("not-a-number", 400)]:
            with self.subTest(length=length):
                self.assertEqual(self.request("/api/echo", method="POST", headers={"Content-Length": length})[0], expected)

    def test_proxy_rejects_duplicate_content_length(self):
        connection = HTTPConnection("127.0.0.1", self.main.server_port, timeout=5)
        try:
            connection.putrequest("POST", "/api/echo")
            connection.putheader("Content-Length", "0")
            connection.putheader("Content-Length", "1")
            connection.endheaders()
            response = connection.getresponse()
            self.assertEqual(response.status, 400)
            response.read()
        finally:
            connection.close()

    def test_proxy_rejects_unsupported_chunked_bodies(self):
        self.assertEqual(self.request("/api/echo", method="POST", headers={"Transfer-Encoding": "chunked"})[0], 400)

    def test_proxy_does_not_accept_mutations_to_static_files(self):
        for method in ["POST", "PUT", "PATCH", "DELETE"]:
            with self.subTest(method=method):
                self.assertEqual(self.request("/data/site-content.json", method=method)[0], 404)

    def test_admin_preview_redirects_root_but_uses_the_same_protected_static_server(self):
        for method in ["GET", "HEAD"]:
            status, headers, _ = self.request("/", method=method, server=self.admin)
            self.assertEqual(status, 302)
            self.assertEqual(headers["Location"], "/admin.html")
        self.assertEqual(self.request("/api/echo", server=self.admin)[0], 200)


if __name__ == "__main__":
    unittest.main()
