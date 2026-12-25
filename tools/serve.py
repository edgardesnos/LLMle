"""Try the web version on this computer, or on a phone on the same Wi-Fi.

    python tools/serve.py
"""

import socket
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8000
WEB = Path(__file__).parents[1] / "web"


class Handler(SimpleHTTPRequestHandler):
    # Windows can report the wrong type for .js, and browsers then refuse to run it.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")  # always show the latest edit
        super().end_headers()

    def log_message(self, *args):
        pass


def local_address() -> str | None:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("192.0.2.1", 9))  # sends nothing, only picks a network
            return probe.getsockname()[0]
        except OSError:
            return None


def main() -> None:
    server = ThreadingHTTPServer(("", PORT), partial(Handler, directory=str(WEB)))
    print(f"On this computer: http://localhost:{PORT}")
    if address := local_address():
        print(f"On your phone:    http://{address}:{PORT}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
