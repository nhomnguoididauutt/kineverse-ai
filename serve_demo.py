"""Local-only demo server. No Python core or relay is started."""
import argparse
import functools
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import voice_ai  # optional Claude-backed voice command parsing (/api/voice)
PID_FILE = ROOT / ".demo-server.json"

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js":"application/javascript", ".mjs":"application/javascript", ".wasm":"application/wasm", ".data":"application/octet-stream"}
    def translate_path(self, path):
        clean = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        if clean == "/unity-build" or clean.startswith("/unity-build/"):
            base = (ROOT / "unity-build").resolve()
            target = (base / clean.removeprefix("/unity-build").lstrip("/")).resolve()
            if not target.is_relative_to(base):
                return str(base / "__invalid_path__")
            return str(target)
        return super().translate_path(path)
    def guess_type(self, path):
        return super().guess_type(path[:-3] if path.lower().endswith(".br") else path)
    def end_headers(self):
        if urllib.parse.urlsplit(self.path).path.lower().endswith(".br"):
            self.send_header("Content-Encoding", "br")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if urllib.parse.urlsplit(self.path).path != "/api/voice":
            return self._json(404, {"error": "not found"})
        try:
            length = min(int(self.headers.get("Content-Length") or 0), 64_000)
            body = json.loads(self.rfile.read(length) or b"{}")
            text = str(body.get("text", "")).strip()[:500]
            if not text:
                return self._json(400, {"error": "empty text"})
            parts = body.get("parts") if isinstance(body.get("parts"), list) else []
            code, out = voice_ai.understand(text, parts[:50], body.get("selected"))
            return self._json(code, out)
        except Exception as exc:
            return self._json(500, {"error": str(exc)})
    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path == "/api/voice/status":
            return self._json(200, voice_ai.status())
        if self.path == "/__demo_health":
            data = json.dumps({"demo":"happycase","pid":os.getpid()}).encode()
            self.send_response(200)
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

def port_free():
    with socket.socket() as sock:
        sock.settimeout(.5)
        return sock.connect_ex(("127.0.0.1",8000)) != 0

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--launch",action="store_true")
    ap.add_argument("--stop",action="store_true")
    args=ap.parse_args()
    if args.stop:
        if not PID_FILE.exists():
            print("Khong co demo do launcher quan ly.")
            return
        record=json.loads(PID_FILE.read_text())
        try:
            health=json.load(urllib.request.urlopen("http://127.0.0.1:8000/__demo_health",timeout=2))
            if health.get("demo") != "happycase" or health.get("pid") != record["pid"]:
                raise RuntimeError("PID/server khong khop; khong dung tien trinh.")
            subprocess.run(["taskkill","/PID",str(record["pid"]),"/T","/F"],check=True)
            print("Da dung demo.")
        except Exception as exc:
            print("Khong dung demo:",exc)
        return
    if not port_free():
        print("LOI: Cong 8000 dang bi chiem. Hay dung server cu truoc khi chay demo.")
        sys.exit(1)
    if args.launch:
        log_path=ROOT/"demo-server.log"
        with log_path.open("a",encoding="utf-8") as log:
            proc=subprocess.Popen([sys.executable,"-u",str(Path(__file__).resolve())],cwd=ROOT,stdout=log,stderr=log,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        PID_FILE.write_text(json.dumps({"pid":proc.pid}))
        for _ in range(40):
            if proc.poll() is not None:
                raise RuntimeError("Server dung; xem demo-server.log")
            try:
                health=json.load(urllib.request.urlopen("http://127.0.0.1:8000/__demo_health",timeout=.3))
                if health.get("pid")==proc.pid:
                    webbrowser.open("http://localhost:8000")
                    print("Demo: http://localhost:8000")
                    return
            except Exception:
                time.sleep(.2)
        raise RuntimeError("Server chua san sang; xem demo-server.log")
    server=ThreadingHTTPServer(("127.0.0.1",8000),functools.partial(Handler,directory=str(ROOT/"web")))
    print("Demo listening: http://localhost:8000",flush=True)
    server.serve_forever()

if __name__=="__main__":
    main()
