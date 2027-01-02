# SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
"""The page in a headless Chrome with a made-up radio (page_mock.js). Needs Chrome or Chromium.
  python3 tests/page_e2e.py [--shots DIR]      --shots: pictures of it, no test"""
import functools
import html
import http.server
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = next((c for c in ('google-chrome-stable', 'google-chrome', 'chromium', 'chrome') if shutil.which(c)), None) or sys.exit('no Chrome')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):                    # map.js in the test asks here, not Mapy.com
        if not self.path.startswith(('/v1/maptiles/', '/img/api/')):
            return super().do_GET()
        svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path fill="#dfe8d5" stroke="#9ab08c" d="M0 0h256v256H0z"/></svg>'
        self.send_response(200)
        self.send_header('Content-Type', 'image/svg+xml')
        self.send_header('Content-Length', str(len(svg)))
        self.end_headers()
        self.wfile.write(svg)


with tempfile.TemporaryDirectory() as d:
    web = os.path.join(d, 'web')
    shutil.copytree(os.path.join(HERE, '../docs'), web)
    shutil.copy(os.path.join(HERE, 'page_mock.js'), web)
    p = os.path.join(web, 'index.html')
    s = open(p, encoding='utf-8').read()
    assert s.count('src="ui.js"') == 1
    s = re.sub(r'<script defer src="https:.*?</script>', '', s)      # no visits from a test
    assert 'data-website-id' not in s
    open(p, 'w', encoding='utf-8').write(s.replace('src="ui.js"', 'src="page_mock.js"'))
    for name, was, now in (('map.js', "'https://api.mapy.com/'", "'/'"), ('mapkey.js', "KEY = '", "KEY = 'test")):
        f = os.path.join(web, name)
        s = open(f, encoding='utf-8').read()
        assert s.count(was) == 1
        open(f, 'w', encoding='utf-8').write(s.replace(was, now))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=web))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    n = 0

    def chrome(*a, tag=''):
        global n
        n += 1
        return subprocess.Popen([CHROME, '--headless=new', '--hide-scrollbars', '--user-data-dir=%s/profile%d' % (d, n), *a, 'http://127.0.0.1:%d/%s' % (srv.server_port, tag)],
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)

    if '--shots' in sys.argv:
        to = sys.argv[sys.argv.index('--shots') + 1]
        os.makedirs(to, exist_ok=True)
        dark = '--blink-settings=preferredColorScheme=0'
        jobs = [chrome('--virtual-time-budget=62000', '--window-size=' + size, '--screenshot=' + os.path.join(to, name + '.png'), *more, tag='#' + tag)
                for name, size, tag, more in (('sure', '1280,1150', 'shot-view-stations-sure', []), ('page', '1280,860', 'shot', []), ('page-en', '1280,860', 'shot-en', []), ('dark', '1280,860', 'shot', [dark]), ('start', '1280,860', 'idle', []),
                                              ('narrow', '500,900', 'shot', []), ('narrow-pos', '500,1000', 'shot-view-aprs-pos', []), ('pos', '1280,860', 'shot-view-aprs-pos', []), ('stations', '1280,1150', 'shot-view-stations-map-pos', []), ('stations-dark', '1280,1150', 'shot-view-stations-map-pos', [dark]), ('narrow-map', '500,1150', 'shot-view-stations-map', []), ('narrow-stations', '500,900', 'shot-view-stations', []), ('talk', '1280,1000', 'shot-view-aprs-talk', []), ('narrow-talk', '500,1100', 'shot-view-aprs-talk', []), ('ask', '1280,1000', 'shot-view-aprs-ask', []), ('narrow-ask', '500,1200', 'shot-view-aprs-ask', []), ('narrow-mon', '500,900', 'shot-view-mon', []), ('narrow-aprs', '500,900', 'shot-view-aprs', []), ('aprs', '1280,860', 'shot-view-aprs', []))]
        for j in jobs:
            j.communicate(timeout=100)
        sys.exit()
    jobs = [chrome('--virtual-time-budget=20000', '--dump-dom', tag='#kept'), chrome('--virtual-time-budget=900000', '--dump-dom')] + [chrome('--virtual-time-budget=900000', '--dump-dom', tag='#' + t) for t in ('fate', 'fate-v94', 'wire-v94')]
    outs = [j.communicate(timeout=200)[0] for j in jobs]
bad = False
for out in outs:
    m = re.search(r'<pre id="result">(.*?)</pre>', out, re.S)
    r = html.unescape(m[1]) if m else 'the page never got to the end'
    print(r)
    bad |= not r.endswith('END') or 'FAIL' in r
sys.exit(bad)
