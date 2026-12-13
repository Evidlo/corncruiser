#!/usr/bin/env python3
"""Write one stdlib-only Python file that serves the whole game and its multiplayer relay.

The game files are zipped into a copy of serve.py; run the result anywhere with
``python3 build.py [PORT]``, no internet needed.

Usage:
    python3 tools/build_offline.py [OUT]   (default /tmp/build.py)
"""

import base64
import io
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = ['index.html', 'landing.html', 'lib/three.module.min.js', 'bridges.json', 'food.json',
         'places.json', 'map.json.gz', 'terrain.bin.gz', 'designs/live.json.gz',
         'designs/towers.json', 'designs/handmade.json.gz']


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/build.py')
    names = FILES + sorted(p.name for p in ROOT.glob('*.js'))
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in names:
            z.write(ROOT / name, name)
    data = base64.encodebytes(buf.getvalue()).decode()
    src = (ROOT / 'serve.py').read_text()
    marker = '\nBUNDLE = None\n'
    assert src.count(marker) == 1
    out.write_text(src.replace(marker, f'\nBUNDLE = """\n{data}"""\n'))
    out.chmod(0o755)
    print(f'{out}: {len(names)} files, {out.stat().st_size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
