#!/usr/bin/env python3
"""Serve a web export the way spiced.gg does, on your own machine.

    python3 tools/serve.py build/            # http://127.0.0.1:8060/
    python3 tools/serve.py build/ --no-mock  # no window.spiced, like itch.io or your own server

What it does:
  - sends spiced.gg's game Content Security Policy (no inline scripts) plus the
    cross-origin isolation headers (COOP/COEP) on every response
  - injects tools/mock-sdk.js into <head> of index.html, the way the platform injects
    the real SDK (turn off with --no-mock)
  - warns about the upload rules a build most often breaks: inline <script> blocks,
    on* event-handler attributes, a missing <head>, and boot.js missing next to
    index.html

It is a test harness, not the platform. A build that works here can still be refused
at upload for rules it doesn't check (file types, sizes, case collisions, ...): read
spiced.gg/developers/docs. Python 3.8+, standard library only.
"""
import argparse
import http.server
import ipaddress
import pathlib
import re
import sys

MOCK_PATH = "/__spiced__/mock-sdk.js"
HERE = pathlib.Path(__file__).resolve().parent

# Mirrors the policy spiced.gg serves with every game (developer docs, "HTML and
# scripts"). connect-src is 'self' here because the mock SDK makes no requests.
CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
])

# A <script> with no src and no JSON type whose body isn't empty. src must follow
# whitespace, so data-src= doesn't count; the JSON type may be quoted or not.
INLINE_SCRIPT = re.compile(
    r"<script\b(?![^>]*\ssrc\s*=)(?![^>]*\stype\s*=\s*[\"']?application/json\b)[^>]*>\s*(?!</script)\S", re.I)
HEAD_TAG = re.compile(r"<head[\s>]", re.I)  # <head> or <head ...>, not <header>
EVENT_ATTR = re.compile(r"<[a-z][^>]*\son[a-z]+\s*=", re.I)


def preflight(root: pathlib.Path) -> int:
    html = re.sub(r"<!--.*?-->", "", (root / "index.html").read_text(encoding="utf-8", errors="replace"), flags=re.S)
    problems = []
    if len(HEAD_TAG.findall(html)) != 1:
        problems.append("index.html must have exactly one <head> (the SDK is injected into it)")
    if INLINE_SCRIPT.search(html):
        problems.append("inline <script> block found: spiced.gg refuses it. Use the kit's shell/")
    if EVENT_ATTR.search(html):
        problems.append("on* event-handler attribute found (onclick, onload, ...): spiced.gg refuses it")
    if 'src="boot.js"' in html and not (root / "boot.js").is_file():
        problems.append("index.html loads boot.js but it isn't in the build: enable the Spiced Web Shell plugin or copy shell/boot.js")
    for p in problems:
        print(f"!! {p}")
    if not problems:
        print("preflight: index.html looks fine for upload")
    return len(problems)


def make_handler(root: pathlib.Path, mock: bool):
    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                          ".wasm": "application/wasm", ".pck": "application/octet-stream",
                          ".js": "text/javascript"}

        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(root), **kw)

        def end_headers(self):
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            try:
                body = self._generated(path)
            except (OSError, UnicodeDecodeError) as e:
                return self.send_error(500, f"couldn't read {path}: {e}")
            if body is None:
                return super().do_GET()
            return self._send(*body)

        def _generated(self, path: str):
            """(body, type) for the mock SDK and the injected index.html, else None."""
            if mock and path == MOCK_PATH:
                return HERE.joinpath("mock-sdk.js").read_bytes(), "text/javascript"
            if path not in ("/", "/index.html"):
                return None
            html = (root / "index.html").read_text(encoding="utf-8")
            if mock:
                html = re.sub(r"(<head(?=[\s>])[^>]*>)", r'\1<script src="%s"></script>' % MOCK_PATH, html, count=1, flags=re.I)
            return html.encode("utf-8"), "text/html; charset=utf-8"

        def _send(self, body: bytes, ctype: str):
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # Quiet on success, loud on failure. send_error() calls log_error() and then
        # log_request() for the same response, so the flag keeps it to one line.
        def log_request(self, code="-", size="-"):
            already, self._error_logged = getattr(self, "_error_logged", False), False
            if isinstance(code, int) and code >= 400 and not already:
                sys.stderr.write(f"{int(code)} {self.requestline}\n")

        def log_error(self, fmt, *args):
            self._error_logged = True
            sys.stderr.write(f"{getattr(self, 'requestline', '') or '-'}: {fmt % args}\n")

    return Handler


def is_loopback(host: str) -> bool:
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("build", nargs="?", default="build", help="export folder (default: build)")
    ap.add_argument("--port", type=int, default=8060)
    ap.add_argument("--host", default="127.0.0.1", help="localhost keeps the page a secure context")
    ap.add_argument("--no-mock", action="store_true", help="don't inject the mock SDK")
    args = ap.parse_args()
    root = pathlib.Path(args.build).resolve()
    if not root.is_dir():
        sys.exit(f"error: {root} is not a folder. Export the game there first.")
    if not (root / "index.html").is_file():
        sys.exit(f"error: {root / 'index.html'} not found: the build needs index.html at its root.")
    preflight(root)
    server = http.server.ThreadingHTTPServer((args.host, args.port), make_handler(root, not args.no_mock))
    if not is_loopback(args.host):
        print(f"warning: --host {args.host} is not a loopback address, so anyone on your network can load {root}")
    host = f"[{args.host}]" if ":" in args.host else args.host
    print(f"serving {root} at http://{host}:{server.server_address[1]}/  ({'mock SDK on' if not args.no_mock else 'no SDK'})")
    print("try ?guest=1 to play signed out, ?selftest=1 with the kit example")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
