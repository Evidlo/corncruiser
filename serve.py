#!/usr/bin/env python3
"""Serve the game and relay multiplayer messages, with no internet connection needed.

The site root is the landing page with a chat room (landing.html); the game is index.html.

A drop-in for ``python -m http.server``: static files plus a tiny publish/subscribe
endpoint that the game finds at ``mp/`` next to its page. Riders on the same network
(e.g. a laptop hotspot) open ``http://<this machine's address>:8000/`` and see each other.

    GET  .../mp/ping     -> "chambana-mp" (lets the game know it is offline-capable)
    GET  .../mp/<topic>  -> server-sent events: every message posted to <topic>
                            (topic "chat" first replays its last messages)
    POST .../mp/<topic>  -> body is relayed to every listener of <topic>

Usage:
    python3 serve.py [PORT] [DIRECTORY]

A copy made by ``tools/build_offline.py`` carries the game itself and ignores DIRECTORY.
"""

import base64
import functools
import gzip
import io
import json
import mimetypes
import queue
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import zipfile
from pathlib import Path

# Game files built into this script by tools/build_offline.py (base64 zip), else None.
BUNDLE = None
MAX_BODY = 64 * 1024
HISTORY = 100
listeners = {}  # topic -> set of queues
history = []    # recent chat messages, replayed to whoever joins
lock = threading.Lock()


def mp_topic(path):
    """Topic named by a ``.../mp/<topic>`` path, or None for any other path."""
    head, sep, topic = path.split('?', 1)[0].rpartition('/mp/')
    return topic if sep and topic and '/' not in topic else None


def is_chat_message(text):
    """Whether ``text`` is a chat message (kept for latecomers) rather than presence."""
    try:
        return json.loads(text).get('k') == 'msg'
    except (ValueError, AttributeError):
        return False


class Handler(SimpleHTTPRequestHandler):
    """Static files, plus the message relay under ``mp/``."""

    protocol_version = 'HTTP/1.1'
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript',
                      '.gz': 'application/octet-stream', '.bin': 'application/octet-stream'}

    def log_message(self, fmt, *args):
        if mp_topic(self.path) is None:
            super().log_message(fmt, *args)

    def reply(self, code, body=b'', kind='text/plain'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        topic = mp_topic(self.path)
        path, sep, query = self.path.partition('?')
        if path == '/':
            self.path = f'/landing.html{sep}{query}'
        if topic is None:
            return self.serve_bundled() if FILES else super().do_GET()
        if topic == 'ping':
            return self.reply(200, b'chambana-mp')
        self.stream(topic)

    def serve_bundled(self):
        """A file from the built-in bundle; a missing ``x`` is served from ``x.gz``."""
        name = self.path.split('?', 1)[0].split('#', 1)[0].lstrip('/') or 'index.html'
        name = name + 'index.html' if name.endswith('/') else name
        body = FILES.get(name)
        if body is None and name + '.gz' in FILES:
            body = gzip.decompress(FILES[name + '.gz'])
        if body is None:
            return self.reply(404, b'not found')
        kind = self.extensions_map.get(Path(name).suffix) or mimetypes.guess_type(name)[0]
        self.reply(200, body, kind or 'application/octet-stream')

    def stream(self, topic):
        """Send every message posted to ``topic`` until the client goes away."""
        q = queue.Queue(maxsize=500)
        with lock:
            listeners.setdefault(topic, set()).add(q)
            for text in history if topic == 'chat' else ():
                q.put_nowait(text)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Connection', 'close')
        self.end_headers()
        self.close_connection = True
        try:
            self.wfile.write(b'retry: 2000\n\n')
            self.wfile.flush()
            while True:
                try:
                    text = q.get(timeout=15)
                    chunk = ''.join(f'data: {line}\n' for line in text.split('\n')) + '\n'
                except queue.Empty:
                    chunk = ': keepalive\n\n'
                self.wfile.write(chunk.encode())
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with lock:
                listeners.get(topic, set()).discard(q)

    def do_POST(self):
        topic = mp_topic(self.path)
        size = int(self.headers.get('Content-Length') or 0)
        if topic is None or size > MAX_BODY:
            return self.reply(404 if topic is None else 413)
        text = self.rfile.read(size).decode('utf-8', 'replace')
        with lock:
            if topic == 'chat' and is_chat_message(text):
                history.append(text)
                del history[:-HISTORY]
            targets = list(listeners.get(topic, ()))
        for q in targets:
            try:
                q.put_nowait(text)
            except queue.Full:
                pass
        self.reply(204)


def unpack(bundle):
    """Files of a base64 zip, by path."""
    if not bundle:
        return {}
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(bundle))) as z:
        return {n: z.read(n) for n in z.namelist()}


FILES = unpack(BUNDLE)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    root = Path(sys.argv[2] if len(sys.argv) > 2 else Path(__file__).parent).resolve()
    server = ThreadingHTTPServer(('0.0.0.0', port),
                                 functools.partial(Handler, directory=str(root)))
    server.daemon_threads = True
    root = '(built-in game files)' if FILES else root
    print(f'Serving {root} on http://0.0.0.0:{port}/ (multiplayer relay at mp/)')
    server.serve_forever()


if __name__ == '__main__':
    main()
