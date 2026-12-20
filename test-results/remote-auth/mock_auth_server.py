import base64, http.server, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site")
USER = "testuser"
PASS = "testpass"
EXPECT = "Basic " + base64.b64encode(f"{USER}:{PASS}".encode()).decode()
LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mock_requests.log")

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(fmt % args + "\n")

    def _auth_ok(self):
        auth = self.headers.get("Authorization", "")
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(f"AUTH_HEADER={auth!r} PATH={self.path}\n")
        return auth == EXPECT

    def _respond(self, method):
        if not self._auth_ok():
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="mock"')
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Unauthorized")
            return False
        return True

    def do_GET(self):
        if self._respond("GET"):
            super().do_GET()

    def do_HEAD(self):
        if self._respond("HEAD"):
            super().do_HEAD()

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 18080
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
