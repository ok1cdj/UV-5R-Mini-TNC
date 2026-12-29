// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
import { DATA, HARD, diag, frame, head, message, parse, parseCall, parsePlace, position, status, text } from './packet.js';
import { Stations, sign } from './aprs.js';
import { KEY } from './mapkey.js';
import { Tnc } from './ble.js';
import { Link, airtime } from './link.js';
import { TEXTS } from './texts.js';

const $ = id => document.getElementById(id);
const FIELDS = ['from', 'to', 'path', 'msgto', 'text', 'symbol', 'lme', 'lpeer', 'lpath', 'order'];   // kept in the browser. The place is not, on purpose
const WAIT = 25000;                  // ms for the radio to say that a packet went out
const SENT = 18;                     // the number in the diagnostics that counts transmitted frames (from 0.8)
const SPAN = 120000;                 // ms on the tape
const keep = { get: k => { try { return localStorage.getItem('packet.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('packet.' + k, v); } catch { /* a private window */ } } };

let lang = keep.get('lang') ?? (/^(cs|sk)/.test(navigator.language) ? 'cs' : 'en');
let name = null, base = null, waiting = [], heard = 0, sent = 0, msgno = Math.floor(Math.random() * 900) + 100, asking = false, found = null, link = null, decode = null, note = ['', false];
const stations = new Stations(keep.get('stations'));
let map = null, mapOn = !!keep.get('map'), mapComes = false, mapBad = false;
let bars = [];                       // { at, ms, tx }
const t = (k, ...a) => TEXTS[lang][k].replace(/\{(\d)\}/g, (_, i) => a[i]);

const tnc = new Tnc({ onframe, ongone: () => { link?.abort('radio'); settle('lostLink'); state(null); say('gone'); } });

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
  asking = false;
  lamps();
}

function speak() {
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  $('language').textContent = t('other');
  $('connect').textContent = t(name ? 'disconnect' : 'connect');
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
  linkText();
  kinds();
  roll();
}

function view(v) {
  $('main').dataset.view = v;
  for (const b of document.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', b.dataset.view === v);
  mapping();
}

// ---- the traffic
const lines = b => text(b).replace(/<0D><0A>|<0D>|<0A>/g, '⏎');
function row(cls, title, body, mark) {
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
  while ($('log').children.length > 500) $('log').lastChild.remove();
  return li;
}

function onframe({ cmd, data }) {
  if (cmd === HARD) {
    const d = diag(data);
    if (d) counted(d);
    return;
  }
  if (cmd !== DATA) return;
  const p = parse(data);
  heard++;
  bar(data.length, false);
  if (p) {
    row('rx', head(p), p.info ? lines(p.info) : '');
    link?.receive(p);
    lamps();
    if (p.from !== $('lme').value.trim().toUpperCase()) {
      stations.hear(p, $('from').value);
      keep.set('stations', stations.save());
      roll();
    }
  } else row('rx', t('unreadable'), Array.from(data, b => b.toString(16).padStart(2, '0')).join(' '));
}

function hand(f, mark) {             // a frame to the radio
  const p = parse(f), w = { li: row('tx', head(p), p.info ? lines(p.info) : '', mark) };
  sent++;
  bar(f.length, true);
  return w;
}

function counted(d) {
  if (d.length <= SENT) {
    ask(false);
    settle('oldApp');
    return;
  }
  if (base !== null)
    for (let n = d[SENT] - base; n > 0 && waiting.length; n--) mark(waiting.shift(), 'sent', 'ok');
  base = d[SENT];
  if (!waiting.length) ask(false);
  lamps();
}

// The diagnostics cost the radio's audio samples: only on while something waits
function ask(on) {
  if (asking === on) return;
  asking = on;
  tnc.send(HARD, new TextEncoder().encode(on ? 'D' : 'd')).catch(() => {});
}

function mark(w, k, cls) {
  clearTimeout(w.timer);
  w.li.querySelector('em').textContent = t(k);
  w.li.classList.add(cls);
}

function expect(w, ms, k, then = () => {}) {   // the radio should say within ms that this one went out
  waiting.push(w);
  w.timer = setTimeout(() => {
    waiting = waiting.filter(x => x !== w);
    mark(w, k, 'no');
    if (!waiting.length) ask(false);
    lamps();
    then();
  }, ms);
}

function settle(k) { for (const w of waiting.splice(0)) mark(w, k, 'no'); }

class Bad extends Error {}
const need = (ok, k) => { if (!ok) throw new Bad(k); };
const list = v => v.split(',').map(x => x.trim()).filter(Boolean);
const failed = e => e instanceof Bad ? say(e.message, true) : say('failed', true, e.message);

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
    decode = new TextDecoder();
    let first = true;
    link = new Link({ me, peer, path, onstate: linked, ondata: b => put(shown(b)), send: f => {
      const w = hand(f, first ? 'waits' : '');
      if (first) expect(w, 12000, 'notConfirmed', () => put(t('noTx'), 'info'));   // does the radio transmit at all?
      first = false;
      tnc.send(DATA, f).catch(() => {});
      if (waiting.length) ask(true);
    } });
    say('');
    link.connect();
  } catch (x) { failed(x); }
};
$('tform').onsubmit = e => {
  e.preventDefault();
  const v = $('line').value;
  if (!link?.write(new TextEncoder().encode(v + '\r'))) return;
  put(v, 'mine');
  $('line').value = '';
  lamps();
};

// ---- APRS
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
  $('msgrow').hidden = k !== 'message';
  $('posrow').hidden = k !== 'position';
  $('four').hidden = k === 'position';     // the same place four times helps nobody
  $('textname').textContent = t(k === 'position' ? 'comment' : 'text');
  $('found').textContent = found ? t('found', found.at, found.m) : '';
}

// Asked for only on the button, shown before anything is transmitted, and never kept
$('locate').onclick = () => {
  if (!navigator.geolocation) return say('noPlace', true);
  $('locate').disabled = $('here').disabled = true;
  say('locating');
  navigator.geolocation.getCurrentPosition(p => {
    $('locate').disabled = $('here').disabled = false;
    $('place').value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`;
    found = { at: new Date().toLocaleTimeString('cs-CZ'), m: Math.round(p.coords.accuracy) };
    say('');
    kinds();
    roll();
  }, e => {
    $('locate').disabled = $('here').disabled = false;
    say(e.code === 1 ? 'placeDenied' : 'noPlace', true);
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
};
$('place').oninput = () => { found = null; kinds(); roll(); };

// ---- the stations heard
const ago = at => { const m = Math.floor((Date.now() - at) / 60000); return m < 1 ? t('now') : m < 60 ? t('minutes', m) : t('hours', Math.floor(m / 60)); };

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
  const here = parsePlace($('place').value), l = stations.list($('order').value, here), had = document.activeElement?.closest('#stations') && document.activeElement.dataset.call;
  $('nobody').hidden = l.length > 0;
  $('herehint').textContent = here ? t('hereIs', $('place').value) : t('noHere');
  $('stations').replaceChildren(...l.map(e => {
    const li = document.createElement('li'), icon = document.createElement('i'), { box, button } = about(e);
    icon.textContent = sign(e.at?.sym);
    icon.setAttribute('aria-hidden', 'true');
    li.append(icon, box, ...(button ? [button] : []));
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
$('forget').onclick = () => { stations.clear(); keep.set('stations', stations.save()); roll(); };
setInterval(roll, 30000);

async function send(times) {
  try {
    const frames = Array.from({ length: times }, build);
    need(base !== null, 'waitState');
    for (const f of ['from', 'to', 'path', 'msgto', 'text', 'symbol']) keep.set(f, $(f).value);
    say('');
    for (const f of frames) {
      expect(hand(f, 'waits'), WAIT * times, 'notSent');
      await tnc.send(DATA, f);
    }
    if (waiting.length) ask(true);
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
$('clear').onclick = () => { $('log').replaceChildren(); $('empty').hidden = false; heard = sent = 0; counts(); };
$('language').onclick = () => { lang = lang === 'cs' ? 'en' : 'cs'; keep.set('lang', lang); speak(); };
for (const r of document.querySelectorAll('[name=kind]')) r.onchange = kinds;
for (const b of document.querySelectorAll('[role=tab]')) b.onclick = () => view(b.dataset.view);

for (const f of FIELDS) $(f).value = keep.get(f) ?? $(f).value;
state(null);
view('term');
if (!navigator.bluetooth) note = ['noBluetooth', true];
speak();
draw();
setInterval(draw, 1000);
addEventListener('resize', draw);
if (location.protocol === 'https:') navigator.serviceWorker?.register('sw.js');
