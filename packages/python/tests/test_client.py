import json
import secrets
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from vaultys_wallet_auth import Verifier, VerifierError


class VerifierTest(unittest.TestCase):
    def setUp(self):
        self.requests = []
        self.redirect = False
        test = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format, *args):
                pass

            def do_GET(self):
                self.handle_request()

            def do_POST(self):
                self.handle_request()

            def handle_request(self):
                size = int(self.headers.get("Content-Length", "0"))
                body = json.loads(self.rfile.read(size)) if size else None
                test.requests.append((self.path, self.headers.get("Authorization"), body))
                if test.redirect and self.path == "/v1/metadata":
                    self.send_response(302)
                    self.send_header("Location", "/do-not-forward")
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"wallet": null}')

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()
        self.token = secrets.token_urlsafe(32)
        self.client = Verifier(f"http://127.0.0.1:{self.server.server_port}", self.token)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def test_consume_preserves_the_browser_binding(self):
        binding = secrets.token_urlsafe(32)
        attempt = "a" * 32
        self.assertIsNone(self.client.consume(attempt, binding))
        self.assertEqual(self.requests, [
            (f"/v1/attempt/{attempt}/consume", f"Bearer {self.token}", {"browserSession": binding}),
        ])

    def test_never_follows_a_redirect_with_the_verifier_token(self):
        self.redirect = True
        with self.assertRaisesRegex(VerifierError, "HTTP 302"):
            self.client.metadata()
        self.assertEqual([path for path, _, _ in self.requests], ["/v1/metadata"])

    def test_rejects_invalid_routes_and_insecure_remote_urls(self):
        with self.assertRaises(ValueError):
            Verifier("http://example.test", self.token)
        with self.assertRaises(ValueError):
            self.client.status("../metadata", secrets.token_urlsafe(32))
        with self.assertRaises(ValueError):
            self.client.wallet_frame("wrong", "AA==")
        self.assertEqual(self.requests, [])
