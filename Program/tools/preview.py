"""Show the app in a browser, for development: python tools/preview.py [data folder] [port]

Without a data folder a new empty one is used, so the Database of the user is never touched.
Pass a copy of a Database folder to look at real pages. Only this computer can open the page.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from tempfile import mkdtemp

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app
import data_folder

DATA = Path(sys.argv[1] if len(sys.argv) > 1 else mkdtemp(prefix="edm-studio-")).resolve()
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8791
if DATA == app.LOT_DB.folder.resolve():
    raise SystemExit("Pass a copy of the Database folder, not the one in use.")
app.LOT_DB = app.LotDatabase(DATA)
app.PROFILES = DATA / data_folder.SETTINGS / "settings.json"
app.OLD_FLOW_FOLDER = DATA / data_folder.RECORDS / "Old_TNO_Flows"
API = app.DesktopAPI()
BRIDGE = ("<script>window.pywebview={api:{request:async(a,d)=>(await fetch('/api',{method:'POST',"
          "headers:{'X-Studio':'1'},body:JSON.stringify([a,d])})).json()}};</script>")


class Page(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def answer(self, body, kind):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        page = app.desktop_html().replace("default-src 'none'", "default-src 'none'; connect-src 'self'", 1)
        self.answer(page.replace("<head>", "<head>" + BRIDGE, 1).encode(), "text/html; charset=utf-8")

    def do_POST(self):
        if self.headers.get("X-Studio") != "1":  # Another website cannot send this header.
            return self.send_error(403)
        action, data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.answer(json.dumps(API.request(action, data), default=str).encode(), "application/json")


if __name__ == "__main__":
    print(f"http://127.0.0.1:{PORT}  data: {DATA}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Page).serve_forever()
