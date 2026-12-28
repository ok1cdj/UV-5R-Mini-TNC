# SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
"""The radio app on the PC (app_host.c), on the DAC's output and on the wire, each also with the sanitizers. Needs gcc.
  python3 tests/app_host.py [REC.s16]      REC.s16: also count the packets of a recording, 16 bit mono at 24 kHz"""
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
# the firmware's sources: UV5R_FW, or a clone next to this repository
FW = next((d for d in [os.environ.get('UV5R_FW', '')] + [os.path.join(HERE, '../..', n) for n in ('Open-UV5R-Mini-SQ3A', 'Open-UV5R-Mini')]
           if d and os.path.isfile(os.path.join(d, 'src/app/userapp.h'))), None)
if not FW:
    sys.exit('clone https://github.com/kosonowski/Open-UV5R-Mini-SQ3A next to this repository, or set UV5R_FW to it')
APP = os.path.join(HERE, '../softtnc')
man = json.load(open(os.path.join(APP, 'manifest.json'), encoding='utf-8'))
src = open(os.path.join(APP, 'softtnc.c'), encoding='utf-8').read()
if re.search(r'APP_VERSION "([^"]*)"', src)[1] != man['version']:
    sys.exit('the version in manifest.json is not that of softtnc.c')
if len(man['description']) > 600:
    sys.exit('manifest.json: the site cuts the description at 600 characters')
with tempfile.TemporaryDirectory() as d:
    base = ['gcc', '-std=gnu11', '-Wall', '-Wextra', '-Werror', '-I' + os.path.join(FW, 'src'), os.path.join(HERE, 'app_host.c'), os.path.join(APP, 'softtnc_ble.c')]
    kinds = {'plain': ['-O2'], 'sanitized': ['-O1', '-g', '-fsanitize=address,undefined', '-fno-sanitize-recover=undefined']}
    built = [subprocess.Popen(base + f + ['-o', os.path.join(d, k), '-lm']) for k, f in kinds.items()]
    if any([p.wait() for p in built]):
        sys.exit('it does not build')
    runs = {(k, w): subprocess.Popen([os.path.join(d, k)] + (['--wire'] if w == 'wire' else []) + sys.argv[1:], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            for k in kinds for w in ('DAC', 'wire')}
    bad = 0
    for (k, w), p in runs.items():
        out = p.communicate()[0]
        ok = not p.returncode and 'PASS' in out
        bad += not ok
        print('ok  ' if ok else 'FAIL', k, w)
        if not ok or sys.argv[1:]:
            print('\n'.join(out.splitlines()[-15:]))
sys.exit(bool(bad))
