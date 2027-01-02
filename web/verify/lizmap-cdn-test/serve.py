# 検証用ローカル配信 + Lizmap WMS CORS プロキシ。
# /test.kasc      … 検証プロジェクト(CORS/PNA 許可ヘッダ付き)
# /proxy/...      … lizmap.yamakun.net への WMS リレー。 ACAO:* を付与して
#                   「Lizmap サーバ管理者が CORS を有効化した状態」をシミュレートする。
import http.server, sys, urllib.request, urllib.parse

UPSTREAM = "https://lizmap.yamakun.net/lizmap/index.php/lizmap/service/"

class H(http.server.SimpleHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
    def end_headers(self):
        self._cors()
        super().end_headers()
    def do_OPTIONS(self):
        self.send_response(200)
        self._cors()
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.end_headers()
    def do_GET(self):
        if self.path.startswith("/proxy/"):
            qs = self.path[len("/proxy/"):]
            url = UPSTREAM + qs
            try:
                with urllib.request.urlopen(url, timeout=30) as r:
                    body = r.read()
                    self.send_response(200)
                    self.send_header("Content-Type", r.headers.get("Content-Type", "image/png"))
                    self._cors()
                    self.end_headers()
                    self.wfile.write(body)
            except Exception as e:
                self.send_response(502); self._cors(); self.end_headers()
                self.wfile.write(str(e).encode())
            return
        super().do_GET()
    def log_message(self, *a): pass

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8521
http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
