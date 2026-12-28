# SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
"""The app's files as one text for the App builder ("Open files"): python3 mkapp.py [OUT], else build/softtnc.app.txt"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'build', 'softtnc.app.txt')
with open(os.path.join(HERE, 'softtnc', 'manifest.json'), encoding='utf-8') as f:
    names = json.load(f)['sources']
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    for n in names:
        f.write('//@file %s\n%s' % (n, open(os.path.join(HERE, 'softtnc', n), encoding='utf-8').read()))
print(os.path.normpath(out))
