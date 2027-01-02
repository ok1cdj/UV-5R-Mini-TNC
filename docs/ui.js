// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
import { DATA, HARD, ack, diag, fate, frame, head, locator, message, parse, parseCall, parseFreq, parseKeys, parsePlace, parsePresets, position, status, text, tune } from './packet.js';
import { Messages } from './messages.js';
import { Stations, read, via } from './aprs.js';
import { icon } from './symbols.js';
import { KEY } from './mapkey.js';
import { Tnc } from './ble.js';
import { Link, airtime } from './link.js';
import { TEXTS } from './texts.js';
import { BUILD } from './build.js';

const $ = id => document.getElementById(id);
const FIELDS = ['from', 'to', 'path', 'msgto', 'text', 'symbol', 'lme', 'lpeer', 'lpath', 'order'];   // kept in the browser; the place is in 'here', with its time
const WAIT = 25000;                  // ms for the radio to say that a packet went out, or that it still waits there (from 0.94)
const LINE = 6000;                   // ms without the diagnostics asked for: ask again
const SENT = 18;                     // the number in the diagnostics that counts transmitted frames (from 0.8)
const SPAN = 120000;                 // ms on the tape
const keep = { get: k => { try { return localStorage.getItem('packet.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('packet.' + k, v); } catch { /* a private window */ } } };

let lang = keep.get('lang') ?? (/^(cs|sk)/.test(navigator.language) ? 'cs' : 'en');
let name = null, base = null, waiting = [], knows = false, passed = 0, stale = false, lastline = 0, heard = 0, sent = 0, msgno = Math.floor(Math.random() * 900) + 100, asking = false, found = null, link = null, decode = null, note = ['', false];
const msgs = new Messages(keep.get('msgs'));
const stations = new Stations(keep.get('stations'));
let map = null, mapOn = !!keep.get('map'), mapComes = false, mapBad = false;
let tuning = null;                    // { hz, till }: asked of the radio, not confirmed yet; hz null: back to its own
let tunedTo = 0;                      // Hz the radio last said, 0: nothing yet
const PRESETS = [{ n: 'APRS EU', hz: 144.8e6 }, { n: 'APRS USA', hz: 144.39e6 }, { n: 'ISS', hz: 145.825e6 }];
let own = parsePresets(keep.get('freqs'));    // the user's
let naming = 0;                       // Hz that waits for its name
let keys = parseKeys(keep.get('keys'));       // the user's own command buttons
let quiet = true;                     // no packet received since the radio was connected
let bars = [];                       // { at, ms, tx }
const t = (k, ...a) => TEXTS[lang][k].replace(/\{(\d)\}/g, (_, i) => a[i]);

const tnc = new Tnc({ onframe, ongone: () => { msgs.halt(); link?.abort('radio'); settle('lostLink'); state(null); say('gone'); } });

// ---- the panel
function say(k, bad = false, ...a) { note = [k, bad, ...a]; $('note').textContent = k ? t(k, ...a) : ''; $('note').className = bad ? 'note bad' : 'note'; }

function lamp(id, on) { $('lamp-' + id).toggleAttribute('data-on', !!on); }
const flashes = {};
function flash(id, ms) { lamp(id, true); clearTimeout(flashes[id]); flashes[id] = setTimeout(() => { flashes[id] = 0; lamps(); }, ms); }
function lamps() {
  lamp('bt', name);
  if (!flashes.rx) lamp('rx', false);
  if (!flashes.tx) lamp('tx', waiting.length);
  lamp('con', link?.state === 'up');
  lamp('sta', link?.waiting);
}

function draw() {
  const c = $('tape'), w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio || 1, now = Date.now();
  if (!w) return;
  if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  const g = c.getContext('2d'), x = at => w - (now - at) / SPAN * w;
  g.setTransform(r, 0, 0, r, 0, 0);
  g.fillStyle = '#162a2d';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#46605f';
  for (let i = 1; i < 12; i++) g.fillRect(Math.round(w * i / 12), h / 2 - (i % 6 ? 3 : 7), 1, i % 6 ? 6 : 14);
  g.fillRect(0, h / 2 - .5, w, 1);
  bars = bars.filter(b => now - b.at < SPAN + b.ms);
  for (const b of bars) {
    g.fillStyle = b.tx ? '#ff7d5f' : '#54e08d';
    g.fillRect(x(b.at), b.tx ? h / 2 + 3 : 3, Math.max(2, b.ms / SPAN * w), h / 2 - 6);
  }
}
function bar(bytes, tx) {
  const ms = airtime(bytes);
  bars.push({ at: Date.now() - ms, ms, tx });
  flash(tx ? 'tx' : 'rx', tx ? 1200 : 700);
  counts();
  draw();
}
function counts() { $('heard').textContent = t('heard', heard, sent); }

function state(n) {
  name = n;
  $('connect').textContent = t(n ? 'disconnect' : 'connect');
  $('connect').toggleAttribute('data-on', !!n);
  $('start').hidden = !!n;
  $('send').disabled = $('four').disabled = $('lgo').disabled = !n;
  base = null;
  asking = knows = stale = false;
  quiet = true;
  $('dial').hidden = true;
  tuning = null;
  tunedTo = 0;
  presets();
  lamps();
}

function speak() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  $('language').textContent = t('other');
  $('connect').textContent = t(name ? 'disconnect' : 'connect');
  $('presets').setAttribute('aria-label', t('presets'));
  if (naming) $('namefor').textContent = t('nameFor', mhz(naming));
  presets();
  $('tape').setAttribute('aria-label', t('tapeLabel'));
  $('line').setAttribute('aria-label', t('line'));
  $('line').placeholder = t('line');
  $('screen').setAttribute('aria-label', t('terminal'));
  $('screen').dataset.empty = t('screenEmpty');
  const help = document.createElement('dl');
  for (const [k, v] of [...Object.entries(TEXTS[lang].lamps).map(([k, v]) => [k.toUpperCase(), v]), ...TEXTS[lang].helpMore]) {
    const a = document.createElement('dt'), b = document.createElement('dd');
    a.textContent = k;
    b.textContent = v;
    help.append(a, b);
  }
  $('help').replaceChildren(help);
  for (const [k, v] of Object.entries(TEXTS[lang].lamps)) $('lamp-' + k).title = v;
  say(...note);
  counts();
  const mark = document.createElement(BUILD.hash ? 'a' : 'span');
  mark.textContent = BUILD.hash || t('noBuild');
  if (BUILD.hash) Object.assign(mark, { href: 'https://github.com/ok1cdj/UV-5R-Mini-TNC/commit/' + BUILD.hash, target: '_blank', rel: 'noopener' });
  $('build').replaceChildren('build ', mark, BUILD.time ? ` · ${BUILD.time} UTC` : '');
  commands();
  services();
  linkText();
  kinds();
  roll();
  chat();
}

// Before anything is deleted. The page's own window: a browser may keep confirm() quiet, and nothing could be deleted then
function sure(k, ...a) {
  const d = $('sure');
  $('surewhat').textContent = t(k, ...a);
  d.showModal();
  return new Promise(done => {
    const end = yes => { done(yes); d.close(); };
    $('sureyes').onclick = () => end(true);
    $('sureno').onclick = () => end(false);
    d.onclose = () => done(false);     // Esc
  });
}

function view(v) {
  $('main').dataset.view = v;
  for (const b of document.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', b.dataset.view === v);
  mapping();
  chat();
}

// ---- the traffic
const lines = b => text(b).replace(/<0D><0A>|<0D>|<0A>/g, '⏎');
const SHOWN = 200, KEPT = 5000;      // rows in the window; packets for the file
let past = [];                       // { at, cls, says, mark }
function row(cls, title, body, mark, whole = body) {
  const li = document.createElement('li'), at = document.createElement('time'), h = document.createElement('b'), m = document.createElement('em');
  li.className = cls;
  at.textContent = new Date().toLocaleTimeString('cs-CZ');
  h.textContent = title;
  m.textContent = mark ? t(mark) : '';
  li.append(at, h, m);
  if (body) {
    const p = document.createElement('p');
    p.textContent = body;
    li.append(p);
  }
  $('empty').hidden = true;
  $('log').prepend(li);
  li.past = { at: new Date(), cls, says: title + (whole ? ':' + whole : ''), mark: '' };
  past.push(li.past);
  if (past.length > KEPT) past.shift();
  $('savelog').disabled = false;
  while ($('log').children.length > SHOWN) $('log').lastChild.remove();
  return li;
}

function onframe({ cmd, data }) {
  if (cmd === HARD) {
    const d = diag(data);
    if (d) counted(d);
    return;
  }
  if (cmd !== DATA) return;
  quiet = false;
  const p = parse(data);
  heard++;
  bar(data.length, false);
  if (p) {
    row('rx', head(p), p.info ? lines(p.info) : '', '', p.info ? text(p.info) : '');
    echo(p);
    link?.receive(p);
    lamps();
    if (p.from !== $('lme').value.trim().toUpperCase()) {
      const r = msgs.hear(read(p), $('from').value);
      if (r) {
        chat();
        if (r.what !== 'answer' && r.m.no && $('autoack').checked) setTimeout(() => $('autoack').checked && confirm(r.m), ANSWER);
      }
      stations.hear(p, $('from').value);
      keep.set('stations', stations.save());
      roll();
    }
  } else row('rx', t('unreadable'), Array.from(data, b => b.toString(16).padStart(2, '0')).join(' '));
}

// One's own packet given back by a digipeater: the only proof that it was heard
let gone = [];                       // { key, at, w }: what went to the radio in the last two minutes
const keyOf = p => `${p.from}>${p.to}:${p.info ? text(p.info) : ''}`;
function echo(p) {
  gone = gone.filter(x => Date.now() - x.at < 120000);
  const x = p.type === 'UI' && gone.findLast(x => x.key === keyOf(p)), by = x && via(p.path);
  if (!by || by === '?' || x.w.by) return;
  x.w.by = by;
  if (waiting.includes(x.w)) {       // so it did go out, whatever the count says; that comes later and is not for the next one
    waiting = waiting.filter(w => w !== x.w);
    if (!knows) base++;
    if (!waiting.length) ask(false);
  }
  if (x.w.mark !== t('sent')) { mark(x.w, 'sent', 'ok'); x.w.out?.(true); }
  x.w.li.classList.remove('no');
  x.w.li.classList.add('ok');
  label(x.w);
  lamps();
  x.w.echoed?.(by);
}
function label(w) { w.li.querySelector('em').textContent = w.li.past.mark = [w.mark ?? '', w.by ? t('byDigi', w.by) : ''].filter(Boolean).join(', '); }

function hand(f, mark) {             // a frame to the radio
  const p = parse(f), w = { li: row('tx', head(p), p.info ? lines(p.info) : '', mark, p.info ? text(p.info) : '') };
  gone.push({ key: keyOf(p), at: Date.now(), w });
  sent++;
  bar(f.length, true);
  return w;
}

function counted(d) {
  const f = fate(d), first = base === null;
  lastline = Date.now();
  if (d.length <= SENT) {
    ask(false);
    settle('oldApp');
    return;
  }
  if (first) {
    knows = !!f;
    passed = f?.came ?? 0;
    if (f?.wire) say('onWire', true);
    else say(!f ? 'readyOld' : f.allowed ? 'readyOn' : 'readyOff', false, f?.freq);
  } else if (f) {                    // from 0.94: each frame has its number
    for (const w of [...waiting]) {
      const s = f.last(w.no);
      if (s === 'sent') finish(w, 'sent');
      else if (s === 'refused') finish(w, 'no' + f.why);
      else if (s === 'waits') arm(w);
    }
  } else {                           // a count alone: * on the radio starts it from 0
    for (let n = d[SENT] < base ? d[SENT] : d[SENT] - base; n > 0 && waiting.length; n--) finish(waiting[0], 'sent');
  }
  base = d[SENT];
  stale = false;
  for (const go of fresh.splice(0)) go();
  if (f) tuned(f);
  if (!waiting.length && !tuning) ask(false);
  lamps();
}

// The diagnostics cost the radio's audio samples: only on while something waits
function ask(on) {
  if (asking === on) return;
  asking = on;
  lastline = Date.now();
  tnc.send(HARD, new TextEncoder().encode(on ? 'D' : 'd')).catch(() => { asking = !on; });
}
setInterval(() => {                  // the question or its answer got lost
  if (!name || !asking || Date.now() - lastline < LINE) return;
  asking = false;
  ask(true);
}, 1000);

function mark(w, k, cls) {
  clearTimeout(w.timer);
  w.mark = t(k in TEXTS[lang] ? k : 'no0');
  label(w);
  if (cls) w.li.classList.add(cls);
}

function finish(w, k) {              // it went out ('sent'), or why not
  waiting = waiting.filter(x => x !== w);
  mark(w, k, k === 'sent' ? 'ok' : 'no');
  w.out?.(k === 'sent', k);
  if (!waiting.length) ask(false);
  lamps();
}

function arm(w) {                    // the radio should say within w.ms that this one went out
  clearTimeout(w.timer);
  w.timer = setTimeout(() => {
    finish(w, knows ? 'notCame' : 'notSent');
    if (knows && !waiting.length) base = null, ask(true);     // the numbers may not agree any more: from the start
  }, w.ms);
}

// The frequency (from 0.94). The radio reads nothing after the command before it is there, so the diagnostics asked for behind it tell the new one
function tuned(f) {
  $('dial').hidden = false;
  if (tunedTo !== f.hz) {             // else what is typed there stays
    tunedTo = f.hz;
    $('mhz').value = mhz(f.hz);
    presets();
  }
  if (!tuning) return;
  if (tuning.hz === null ? f.hz === tuning.was : f.hz !== tuning.hz) {
    if (Date.now() < tuning.till) return;
    if (tuning.hz !== null) { tuning = null; return say('notTuned', true); }
  }
  tuning = null;
  say(f.allowed ? 'readyOn' : 'readyOff', false, f.freq);
}
function retune(hz) {
  if (!name || !knows || base === null) return say('waitState', true);
  tuning = { hz, was: tunedTo, till: Date.now() + (hz === null ? 5000 : 15000) };     // packets waiting there go out first, 10 s at most
  say('tuning');
  tnc.send(HARD, tune(hz)).catch(failed);
  asking = false;                    // asked anew, behind the command
  ask(true);
}
$('tune').onsubmit = e => {
  e.preventDefault();
  const hz = parseFreq($('mhz').value);
  $('mhz').blur();
  if (hz) retune(hz); else say('badFreq', true);
};
$('untune').onclick = () => retune(null);

const mhz = hz => (hz / 1e6).toFixed(5).replace(/0{1,2}$/, '');
function presets() {
  $('presets').replaceChildren(...[...PRESETS, ...own].map((p, i) => {
    const box = document.createElement('span'), go = document.createElement('button'), b = document.createElement('b');
    go.type = 'button';
    b.textContent = p.n;
    go.append(b, mhz(p.hz));
    go.setAttribute('aria-pressed', p.hz === tunedTo);
    go.onclick = () => { $('mhz').value = mhz(p.hz); retune(p.hz); };
    box.append(go);
    if (i >= PRESETS.length) {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '×';
      x.setAttribute('aria-label', t('forget', p.n));
      x.title = t('forget', p.n);
      x.onclick = () => { own = own.filter(o => o !== p); keepOwn(); };
      box.append(x);
    }
    return box;
  }));
}
function keepOwn() { keep.set('freqs', JSON.stringify(own)); presets(); }
function nameIt(hz) {                 // 0: no more
  naming = hz;
  $('naming').hidden = !hz;
  if (!hz) return;
  $('namefor').textContent = t('nameFor', mhz(hz));
  $('fname').value = own.find(o => o.hz === hz)?.n ?? '';
  $('fname').focus();
}
$('store').onclick = () => { const hz = parseFreq($('mhz').value); if (hz) nameIt(hz); else say('badFreq', true); };
$('unstore').onclick = () => nameIt(0);
$('naming').onsubmit = e => {
  e.preventDefault();
  const n = $('fname').value.trim(), old = own.find(o => o.hz === naming);
  if (!n) return;
  if (old) old.n = n; else own = [...own, { n, hz: naming }].slice(-20);     // one name for a frequency
  keepOwn();
  nameIt(0);
};

// Before 0.94 the count is all there is: what went out unwatched must not be taken for the next frame
let fresh = [];
async function recount() {
  if (knows || !stale) return;
  ask(true);
  await new Promise(done => { fresh.push(done); setTimeout(done, 3 * LINE); });
}

// A frame to the radio, watched. out(true or false, why): did the radio transmit it
async function transmit(f, { ms = WAIT, out, echoed } = {}) {
  const w = Object.assign(hand(f, 'sending'), { ms, out, echoed });
  await recount();
  if (!name) return finish(w, 'lostLink');
  waiting.push(w);
  w.no = ++passed;
  lamps();
  try { await tnc.send(DATA, f); } catch (e) {
    if (waiting.includes(w)) finish(w, 'notWritten');
    throw e;
  }
  if (!waiting.includes(w)) return;
  mark(w, 'waits');
  arm(w);
  ask(true);
}
// One that nobody waits for: the connection in the terminal asks again by itself
function pass(f) {
  hand(f, '');
  passed++;
  stale = true;
  tnc.send(DATA, f).catch(failed);
}

function settle(k) { for (const w of waiting.splice(0)) { mark(w, k, 'no'); w.out?.(k === 'oldApp', k); } }

class Bad extends Error {}
const need = (ok, k) => { if (!ok) throw new Bad(k); };
const list = v => v.split(',').map(x => x.trim()).filter(Boolean);
const failed = e => e instanceof Bad ? say(e.message, true) : say('failed', true, e.message);

// ---- call signs: one's own once for both tabs, and the stations used before are offered
function mine() {
  for (const [a, b] of [['from', 'lme'], ['lme', 'from']]) if (!$(a).value.trim() && parseCall($(b).value)) keep.set(a, $(a).value = $(b).value.trim().toUpperCase());
}
const known = k => { try { const l = JSON.parse(keep.get(k)); return Array.isArray(l) ? l.filter(x => typeof x === 'string') : []; } catch { return []; } };
function used(k, call) {
  call = call.trim().toUpperCase();
  keep.set(k, JSON.stringify([call, ...known(k).filter(x => x !== call)].slice(0, 20)));
  offer();
}
function offer() {
  const fill = (id, l) => $(id).replaceChildren(...[...new Set(l)].map(c => { const o = document.createElement('option'); o.value = c; return o; }));
  fill('nodes', known('nodes'));
  fill('mates', [...known('mates'), ...stations.list().filter(e => e.kind === 'station' && parseCall(e.name)).map(e => e.name)]);
}

// ---- the terminal
function put(s, cls) {
  const e = $('screen'), end = e.scrollHeight - e.scrollTop - e.clientHeight < 40;
  if (cls) {
    const x = document.createElement('span');
    x.className = cls;
    x.textContent = (e.textContent && !e.textContent.endsWith('\n') ? '\n' : '') + s + '\n';
    e.append(x);
  } else e.append(s);
  while (e.childNodes.length > 3000) e.firstChild.remove();
  if (end) e.scrollTop = e.scrollHeight;
}

function linkText() {
  const s = link?.state ?? 'off';
  $('lstate').textContent = s === 'off' ? '' : t({ connecting: 'calling', up: 'linked', closing: 'closing' }[s], link.peer);
  $('lgo').textContent = t({ off: 'call', closing: 'hangNow' }[s] ?? 'hang');
  $('lform').toggleAttribute('data-up', s !== 'off');
  $('line').disabled = $('lsend').disabled = s !== 'up';
  for (const b of $('keys').querySelectorAll('[data-go]')) b.disabled = s !== 'up';
}

function linked(s, why) {
  if (s === 'up' && !why) { put(t('upWith', link.peer), 'info'); }
  if (why && s !== 'closing') put(TEXTS[lang].why[why], 'info');
  if (s === 'off') link = null;
  linkText();
  lamps();
  if (s === 'up' && !why) $('line').focus();
}

// BBSs end a line with CR, some with CR LF; the rest of the control characters are left out
const shown = b => decode.decode(b, { stream: true }).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '');

$('lform').onsubmit = e => {
  e.preventDefault();
  if (link) return link.close();
  try {
    const me = $('lme').value, peer = $('lpeer').value, path = list($('lpath').value);
    need(parseCall(me), 'badMe');
    need(parseCall(peer), 'badPeer');
    need(path.length <= 2 && path.every(parseCall), 'badVia');
    need(base !== null, 'waitState');
    for (const f of ['lme', 'lpeer', 'lpath']) keep.set(f, $(f).value);
    used('nodes', peer);
    decode = new TextDecoder();
    let first = true, calls = 0;
    link = new Link({ me, peer, path, onstate: linked, ondata: b => put(shown(b)), send: f => {
      if (link?.state === 'connecting' && ++calls === 4 && quiet) put(t('hearsNothing'), 'info');
      if (!first) return pass(f);
      first = false;                 // does the radio transmit at all?
      transmit(f, { ms: 12000, out: (ok, why) => { if (!ok && why !== 'lostLink') put(knows ? t('noTxWhy', t(why)) : t('noTx'), 'info'); } }).catch(failed);
    } });
    say('');
    link.connect();
  } catch (x) { failed(x); }
};
function typed(v) {
  if (!link?.write(new TextEncoder().encode(v + '\r'))) return false;
  put(v, 'mine');
  lamps();
  return true;
}
$('tform').onsubmit = e => {
  e.preventDefault();
  if (typed($('line').value)) $('line').value = '';
};

// Command buttons, an idea of Charles, G4GBA (codgerchat.org.uk). The commands are those of BPQ; more: filled in, the user ends it
const NODE = ['BBS', 'INFO', 'NODES', 'PORTS', 'ROUTES', 'USERS', 'MHEARD', '?', 'BYE'].map(c => ({ c }));
const BBS = [['keyNew', 'L'], ['keyMine', 'LM'], ['keyRead', 'RM'], ['keyReadNo', 'R ', true], ['keyWrite', 'SP ', true], ['keyEnd', '/EX'], ['keyLeave', 'B']].map(([k, c, more]) => ({ k, c, more }));
function commands() {
  const shut = known('shut'), open = !$('keyform').hidden;
  $('keys').replaceChildren(...[['keysNode', NODE], ['keysBbs', BBS], ['keysOwn', keys]].map(([title, l]) => {
    const d = document.createElement('details'), s = document.createElement('summary'), box = document.createElement('div');
    d.open = !shut.includes(title);
    d.ontoggle = () => keep.set('shut', JSON.stringify([...known('shut').filter(x => x !== title), ...(d.open ? [] : [title])]));
    s.textContent = t(title);
    for (const k of l) {
      const both = document.createElement('span'), b = document.createElement('button');
      b.type = 'button';
      b.dataset.go = k.c;
      b.textContent = k.k ? t(k.k) : k.n ?? k.c;
      if (k.k || k.n) { const c = document.createElement('code'); c.textContent = k.c.trim() + (k.more ? ' …' : ''); b.append(c); }
      b.onclick = () => { if (k.more) { $('line').value = k.c; $('line').focus(); } else typed(k.c); };
      both.append(b);
      if (l === keys) {
        const x = document.createElement('button');
        x.type = 'button';
        x.textContent = '×';
        x.title = t('keyForget', k.n);
        x.setAttribute('aria-label', x.title);
        x.onclick = () => { keys = keys.filter(o => o !== k); keepKeys(); };
        both.append(x);
      }
      box.append(both);
    }
    if (l === keys) {
      const add = document.createElement('button');
      add.type = 'button';
      add.id = 'keyadd';
      add.textContent = t('keyAdd');
      add.hidden = open || keys.length >= 20;
      add.onclick = () => { $('keyform').hidden = false; commands(); $('keyname').focus(); };
      const both = document.createElement('span');
      both.hidden = add.hidden;
      both.append(add);
      box.append(both);
    }
    d.append(s, box);
    return d;
  }));
  linkText();
}
function keepKeys() { keep.set('keys', JSON.stringify(keys)); commands(); }
$('keyno').onclick = () => { $('keyform').hidden = true; commands(); };
$('keyform').onsubmit = e => {
  e.preventDefault();
  const more = $('keymore').checked, n = $('keyname').value.trim(), c = $('keytext').value.trim() + (more ? ' ' : '');
  if (!n || !c.trim()) return;
  keys = [...keys.filter(k => k.n !== n), { n, c, more }].slice(0, 20);      // one button for a name
  $('keyform').reset();
  $('keyform').hidden = true;
  keepKeys();
};

// ---- APRS
// Robots that answer an APRS message, an idea of PocketPacket (github.com/BubsGarage/PocketPacket). Texts as in their own instructions:
// github.com/joergschultzelutter/mpad, aprs.ro/doc/WxYo.php, aprslive.com/wxnow, github.com/hemna/aprsd-repeat-plugins.
// @: the locator of the place on this page. The button only fills the message in, Transmit is the user's
const SERVICES = [['svWeather', 'MPAD', 'grid @'], ['svForecast', 'WXYO', '@ 24'], ['svTown', 'MPAD', ''], ['svStations', 'WXNOW', 'n 3'], ['svAirport', 'MPAD', 'metar'], ['svIss', 'MPAD', 'vispass iss'], ['svRepeaters', 'REPEAT', 'n 3'], ['svWhere', 'MPAD', 'whereami']];
function services() {
  const d = document.createElement('details'), s = document.createElement('summary'), box = document.createElement('div'), hint = document.createElement('p');
  d.open = !known('shut').includes('services');
  d.ontoggle = () => keep.set('shut', JSON.stringify([...known('shut').filter(x => x !== 'services'), ...(d.open ? [] : ['services'])]));
  s.textContent = t('services');
  hint.className = 'hint';
  hint.textContent = t('svHint');
  for (const [k, who, what] of SERVICES) {
    const both = document.createElement('span'), b = document.createElement('button'), c = document.createElement('code');
    b.type = 'button';
    b.dataset.ask = k;
    c.textContent = who;
    b.append(t(k), c);
    b.onclick = () => {
      const at = parsePlace($('place').value), v = what ? what.replace('@', at ? locator(at) : '') : t('svTownText'), i = what.indexOf('@');
      $('msgto').value = who;
      $('text').value = v;
      chat();
      say(i >= 0 && !at ? 'svNoPlace' : '', i >= 0 && !at);
      $('text').focus();
      if (!what) $('text').setSelectionRange(0, v.indexOf(';'));      // the town, to be typed over
      else if (i >= 0 && !at) $('text').setSelectionRange(i, i);
    };
    both.append(b);
    box.append(both);
  }
  d.append(s, box, hint);
  $('services').replaceChildren(d);
}

const kind = () => document.querySelector('[name=kind]:checked').value;

function build() {
  const from = $('from').value, to = $('to').value, path = list($('path').value), v = $('text').value;
  need(parseCall(from), 'badMe');
  need(parseCall(to), 'badTo');
  need(path.length <= 8 && path.every(parseCall), 'badPath');
  let info;
  if (kind() === 'message') {
    need(parseCall($('msgto').value), 'badMsgTo');
    need(v.length <= 67 && !/[|~{\n]/.test(v), 'badMessage');
    info = message($('msgto').value, v, msgno++);
  } else if (kind() === 'position') {
    const at = parsePlace($('place').value);
    need(at, 'badPlace');
    need(new TextEncoder().encode(v).length <= 43 && !/[|~\n]/.test(v), 'badComment');
    return frame({ to, from, path, info: position(at, $('symbol').value, v) });
  } else info = kind() === 'status' ? status(v) : new TextEncoder().encode(v);
  need(v.length && info.length <= 256, 'badText');
  return frame({ to, from, path, info });
}

function kinds() {
  const k = kind();
  $('msgrow').hidden = $('services').hidden = $('talkbox').hidden = k !== 'message';
  $('posrow').hidden = k !== 'position';
  $('four').hidden = k === 'position' || k === 'message';     // the same place four times helps nobody, messages repeat by themselves
  $('textname').textContent = t(k === 'position' ? 'comment' : 'text');
  chat();
  $('found').textContent = found?.m === undefined ? '' : t('found', new Date(found.at).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' }), found.m);
  $('locate').textContent = t(parsePlace($('place').value) ? 'locateAgain' : 'locate');
}

// Asked for only on the button and shown before anything is transmitted. Kept in this browser with the time it was found, until the field
// is emptied: it leaves only in a packet that the user transmits
function placed(m) {
  const v = $('place').value.trim();
  if (v && !parsePlace(v)) return;               // half typed
  found = v ? { v, at: Date.now(), m } : null;
  keep.set('here', v ? JSON.stringify(found) : '');
}
$('locate').onclick = () => {
  if (!navigator.geolocation) return say('noPlace', true);
  $('locate').disabled = $('here').disabled = true;
  say('locating');
  navigator.geolocation.getCurrentPosition(p => {
    $('locate').disabled = $('here').disabled = false;
    $('place').value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`;
    placed(Math.round(p.coords.accuracy));
    say('');
    kinds();
    roll();
  }, e => {
    $('locate').disabled = $('here').disabled = false;
    say(e.code === 1 ? 'placeDenied' : 'noPlace', true);
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
};
$('place').oninput = () => { found = null; placed(); kinds(); roll(); };

// ---- the stations heard
const ago = at => { const m = Math.floor((Date.now() - at) / 60000); return m < 1 ? t('now') : m < 60 ? t('minutes', m) : m < 2880 ? t('hours', Math.floor(m / 60)) : t('days', Math.floor(m / 1440)); };

function about(e) {                  // a station in words: { box, button or null }
  const box = document.createElement('div'), b = document.createElement('b');
  const add = (cls, s) => { const p = document.createElement('p'); p.className = cls; p.textContent = s; box.append(p); };
  b.textContent = e.name;
  box.append(b);
  if (e.kind === 'object') { const s = document.createElement('small'); s.textContent = ' ' + t('object', e.from); b.append(s); }
  const far = e.km === undefined ? '' : `${e.km.toLocaleString(lang, { maximumFractionDigits: e.km < 10 ? 1 : 0 })} km ${t('compass').split(' ')[Math.round(e.deg / 45) % 8]}`;
  const way = e.via === '' ? t('direct') : e.via === '?' ? t('digi') : t('through', e.via);
  add('more', [ago(e.last), e.at ? far : t('noPos'), e.at?.speed ? `${e.at.speed} km/h` : '', e.at?.alt !== undefined ? `${e.at.alt} m` : '', way, t('packets', e.n)].filter(Boolean).join(' · '));
  if (e.note) add('', e.note);
  if (e.kind !== 'station' || !parseCall(e.name)) return { box, button: null };
  const w = document.createElement('button');
  w.type = 'button';
  w.className = 'plain';
  w.dataset.call = e.name;
  w.textContent = t('write');
  w.setAttribute('aria-label', t('writeTo', e.name));
  w.onclick = () => write(e.name);
  return { box, button: w };
}

function roll() {
  if (stations.prune()) keep.set('stations', stations.save());
  const here = parsePlace($('place').value), l = stations.list($('order').value, here), had = document.activeElement?.closest('#stations') && document.activeElement.dataset.call;
  offer();
  $('nobody').hidden = l.length > 0;
  $('here').hidden = !!here;
  $('herehint').textContent = here ? t('hereIs', $('place').value) : t('noHere');
  $('stations').replaceChildren(...l.map(e => {
    const li = document.createElement('li'), { box, button } = about(e);
    li.append(icon(e.at?.sym), box, ...(button ? [button] : []));
    return li;
  }));
  if (had) [...$('stations').querySelectorAll('button')].find(b => b.dataset.call === had)?.focus();
  $('mapgo').textContent = t(mapOn ? 'hideMap' : 'showMap');
  $('mapsays').textContent = mapOn && mapBad ? t('noMap') : '';
  if (mapOn) map?.show(l, here);
}

// The map and Leaflet are taken when it is first seen, not with the page
async function mapping() {
  $('mapgo').hidden = !KEY;
  $('map').hidden = !(KEY && mapOn);
  $('mapgo').setAttribute('aria-expanded', !$('map').hidden);
  if ($('map').hidden || map || mapComes || $('main').dataset.view !== 'stations') return;
  mapComes = true;
  try {
    const { createMap } = await import('./map.js');
    map = createMap($('map'), {
      about: e => { const { box, button } = about(e); if (button) box.append(button); return box; },
      ontiles: ok => { if (mapBad === !ok) return; mapBad = !ok; $('mapsays').textContent = ok ? '' : t('noMap'); },
    });
  } catch { mapBad = true; }
  mapComes = false;
  roll();
}
$('mapgo').onclick = () => { mapOn = !mapOn; keep.set('map', mapOn ? '1' : ''); mapping(); roll(); };

function write(call) {               // only fills the form in: Transmit is the user's
  map?.close();
  document.querySelector('[name=kind][value=message]').checked = true;
  $('msgto').value = call;
  $('text').value = '';
  kinds();
  view('aprs');
  $('text').focus();
}

$('order').onchange = () => { keep.set('order', $('order').value); roll(); };
$('here').onclick = () => $('locate').click();
$('forget').onclick = async () => {
  if (!stations.list().length || !await sure('sureStations')) return;
  stations.clear();
  keep.set('stations', stations.save());
  roll();
};
setInterval(roll, 30000);

// ---- messages
const air = (f, out, echoed) => transmit(f, { out: (ok, why) => { out(ok, why); chat(); }, echoed: by => { echoed?.(by); chat(); } });
// The path and the destination as they were when the message was written; half typed ones are not used
const good = (k, ok) => ok($(k).value) ? $(k).value : keep.get(k) ?? $(k).defaultValue;
const ways = () => ({ to: good('to', parseCall), path: good('path', v => list(v).length <= 8 && list(v).every(parseCall)) });
const carry = (m, info, w = ways()) => frame({ to: w.to, from: m.me, path: list(w.path), info });
const post = m => air(carry(m, message(m.who, m.text, m.no), m.way), (ok, why) => msgs.out(m, ok, Date.now(), why), by => { m.by = by; });
const ANSWER = 5000;                 // ms: digipeaters still repeat the message, they would not hear the answer
const confirming = new Map();        // a message comes from more digipeaters: one answer in 10 s

function confirm(m) {
  if (!name || base === null || Date.now() - (confirming.get(m) ?? 0) < 10000) return;
  confirming.set(m, Date.now());
  try { air(carry(m, ack(m.who, m.no)), ok => { m.acked ||= ok; }).catch(failed); } catch (e) { failed(e); }
}

function again(m) {
  try { need(name && base !== null, 'waitState'); msgs.resend(m); m.way = ways(); post(m).catch(failed); } catch (e) { msgs.stop(m); failed(e); }
  chat();
}

setInterval(() => {
  if (!name || base === null) return;
  const l = msgs.due();
  for (const m of l) try { post(m).catch(failed); } catch (e) { msgs.stop(m); failed(e); }
  chat();
}, 1000);

let drawn = '';
function chat() {
  const who = $('msgto').value.trim().toUpperCase(), open = $('main').dataset.view === 'aprs' && kind() === 'message';
  if (open && !document.hidden) msgs.seen(who);
  const all = msgs.save(), now = [all, who, lang, open].join();
  if (now === drawn) return;         // the buttons stay as they are while nothing changes
  drawn = now;
  keep.set('msgs', all);
  const threads = msgs.threads(), unread = threads.reduce((n, x) => n + x.unread, 0), talk = msgs.talk(who);
  $('unread').hidden = !unread;
  $('unread').textContent = unread;
  $('unread').title = t('unread', unread);
  $('threads').replaceChildren(...threads.map(x => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = x.who + (x.unread ? ` (${x.unread})` : '');
    b.setAttribute('aria-pressed', x.who === who);
    b.onclick = () => { $('msgto').value = x.who; chat(); $('text').focus(); };
    return b;
  }));
  $('forgettalk').hidden = !talk.length;
  $('talk').hidden = !talk.length;
  $('talk').replaceChildren(...talk.map(m => {
    const li = document.createElement('li'), s = document.createElement('small');
    let says = !m.mine ? (m.acked ? t('msgWasAcked') : '') : m.state === 'sent' ? t('msgSent', m.tries) : t({ waits: 'waits', notSent: m.why && m.why in TEXTS[lang] ? m.why : 'notSent', acked: 'msgAcked', rejected: 'msgRejected', silent: 'msgSilent' }[m.state]);
    li.className = (m.mine ? 'mine' : '') + (m.state === 'acked' ? ' ok' : ['notSent', 'rejected', 'silent'].includes(m.state) ? ' no' : '');
    if (m.mine && m.by) says += ' · ' + t('byDigi', m.by);
    s.textContent = [new Date(m.at).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' }), says].filter(Boolean).join(' · ');
    li.append(m.text, s);
    const button = (k, f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'plain'; b.textContent = t(k); b.onclick = f; li.append(b); };
    if (m.mine && m.state === 'sent') button('msgStop', () => { msgs.stop(m); chat(); });
    if (m.mine && ['notSent', 'silent'].includes(m.state)) button('msgAgain', () => again(m));
    if (!m.mine && m.no && !m.acked) button('msgAck', () => { if (name && base !== null) confirm(m); else say('waitState', true); });
    return li;
  }));
  $('talk').scrollTop = $('talk').scrollHeight;
}
$('msgto').oninput = chat;
$('forgettalk').onclick = async () => {
  const who = $('msgto').value.trim().toUpperCase();
  if (!await sure('sureTalk', who)) return;
  msgs.forget(who);
  chat();
};
$('autoack').checked = !!keep.get('autoack');
$('autoack').onchange = () => keep.set('autoack', $('autoack').checked ? '1' : '');
document.addEventListener('visibilitychange', chat);

async function send(times) {
  try {
    if (kind() === 'message') {
      const no = msgno, v = $('text').value;
      need(v, 'badText');
      build();                       // checks the fields
      need(base !== null, 'waitState');
      for (const f of ['from', 'to', 'path', 'msgto']) keep.set(f, $(f).value);
      used('mates', $('msgto').value);
      const m = msgs.write($('msgto').value, $('from').value, v, no);
      m.way = ways();
      $('text').value = '';
      say('');
      chat();
      return await post(m);
    }
    const frames = Array.from({ length: times }, build);
    need(base !== null, 'waitState');
    for (const f of ['from', 'to', 'path', 'msgto', 'text', 'symbol']) keep.set(f, $(f).value);
    say('');
    await Promise.all(frames.map(f => transmit(f, { ms: WAIT * times })));
  } catch (e) { failed(e); }
}

$('connect').onclick = async () => {
  if (tnc.dev) return tnc.disconnect();
  if (!navigator.bluetooth) return say('noBluetooth', true);
  $('connect').disabled = true;
  say('pick');
  try {
    state(await tnc.connect());
    say('ready');
    for (const [k, v] of [[1, 30], [2, 63], [3, 10]]) tnc.send(k, [v]).catch(() => {});     // TXDELAY, P, SLOTTIME: another program may have left its own
    ask(true);                       // once, for the count to start from
  } catch (e) {
    state(null);
    if (e.name === 'NotFoundError') say('notPicked');
    else say('failed', true, e.message);
  }
  $('connect').disabled = false;
};
$('form').onsubmit = e => { e.preventDefault(); send(1); };
$('four').onclick = () => send(4);
$('savelog').onclick = () => {        // a line a packet, bytes that can't be seen as <XX>
  const two = n => String(n).padStart(2, '0'), day = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time = (d, c) => [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(c);
  const all = past.map(x => `${day(x.at)} ${time(x.at, ':')} ${x.cls.toUpperCase()} ${x.says}${x.mark ? `   [${x.mark}]` : ''}\r\n`);
  const a = document.createElement('a'), now = new Date();
  a.href = URL.createObjectURL(new Blob(all, { type: 'text/plain;charset=utf-8' }));
  a.download = `tnc-${day(now)}-${time(now, '')}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$('wipe').onclick = async () => { if (await sure('sureScreen')) $('screen').replaceChildren(); };
$('clear').onclick = async () => {
  if (!past.length || !await sure('sureLog')) return;
  past = [];
  $('savelog').disabled = true;
  $('log').replaceChildren();
  $('empty').hidden = false;
  heard = sent = 0;
  counts();
};
$('language').onclick = () => { lang = lang === 'cs' ? 'en' : 'cs'; keep.set('lang', lang); speak(); };
for (const r of document.querySelectorAll('[name=kind]')) r.onchange = kinds;
for (const b of document.querySelectorAll('[role=tab]')) b.onclick = () => view(b.dataset.view);

for (const f of FIELDS) $(f).value = keep.get(f) ?? $(f).value;
try {
  const h = JSON.parse(keep.get('here'));
  if (parsePlace(h.v)) { found = h; $('place').value = h.v; }
} catch { /* nothing kept yet, or not ours */ }
mine();

// The usual paths to pick from; #path stays what is sent, seen only when it is none of them
function paths() {
  const v = list($('path').value).join().toUpperCase(), o = [...$('pathpick').options].find(x => x.value === v);
  $('pathpick').value = o ? v : 'x';
  $('pathrow').hidden = !!o;
}
$('pathpick').onchange = () => {
  const v = $('pathpick').value;
  $('pathrow').hidden = v !== 'x';
  if (v === 'x') return $('path').focus();
  $('path').value = v;
  keep.set('path', v);
};
paths();
for (const f of ['from', 'lme', 'to', 'msgto', 'lpeer', 'path', 'lpath']) $(f).addEventListener('change', () => {
  const v = $(f).value.trim().toUpperCase();
  if (!list(v).every(parseCall)) return;         // half a call sign is not worth keeping
  keep.set(f, v);
  mine();
  chat();
});
$('symbol').onchange = () => keep.set('symbol', $('symbol').value);
state(null);
view('term');
if (!navigator.bluetooth) note = ['noBluetooth', true];
speak();
draw();
setInterval(draw, 1000);
addEventListener('resize', draw);
if (location.protocol === 'https:') navigator.serviceWorker?.register('sw.js');
