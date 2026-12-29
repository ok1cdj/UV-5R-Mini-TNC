# SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
"""After a change to the page: puts the hash of its files into docs/sw.js, so that phones take the new copy.
  python3 tests/setversion.py [--check | --stamp]     --check: changes nothing, fails when the version or the list of files is not right
--stamp: after the commit of the change, puts its hash and time into docs/build.js for the foot of the page; commit that too, then push.
A change after it takes the hash out again, so the page never claims to be a commit that it is not."""
import hashlib
import os
import re
import subprocess
import sys

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../docs')
SW, BUILD = os.path.join(WEB, 'sw.js'), os.path.join(WEB, 'build.js')
files = sorted(f for f in os.listdir(WEB) if f not in ('sw.js', 'CNAME'))


def digest():
    h = hashlib.sha256()
    for f in files:
        h.update(f.encode() + open(os.path.join(WEB, f), 'rb').read())
    return h.hexdigest()[:12]


def build(commit, time):
    s = open(BUILD, encoding='utf-8').read()
    s = re.sub(r"\{ hash: '[^']*', time: '[^']*' \}", "{ hash: '%s', time: '%s' }" % (commit, time), s)
    open(BUILD, 'w', encoding='utf-8', newline='\n').write(s)


def git(*a):
    return subprocess.run(['git', '-C', WEB, *a], check=True, stdout=subprocess.PIPE, text=True, env={**os.environ, 'TZ': 'UTC'}).stdout.strip()


version = digest()
sw = open(SW, encoding='utf-8').read()
listed = sorted(set(re.findall(r"'([^']+)'", re.search(r'FILES = \[([^\]]*)\]', sw)[1])) - {'./'})
if listed != files:
    sys.exit('FILES in docs/sw.js is not what docs/ has: %s' % sorted(set(listed) ^ set(files)))
if '--check' in sys.argv:
    if re.search(r"VERSION = '([^']*)'", sw)[1] != version:
        sys.exit('docs/ changed: run python3 tests/setversion.py')
else:
    if '--stamp' in sys.argv:
        if git('status', '--porcelain', '--', '.'):
            sys.exit('docs/ is not committed yet: there is no commit to name')
        build(*git('log', '-1', '--format=%h|%cd', '--abbrev=7', '--date=format-local:%Y-%m-%d %H:%M').split('|'))
    elif re.search(r"VERSION = '([^']*)'", sw)[1] != version:
        build('', '')
    version = digest()
    open(SW, 'w', encoding='utf-8', newline='\n').write(re.sub(r"VERSION = '[^']*'", "VERSION = '%s'" % version, sw))
print(version)
