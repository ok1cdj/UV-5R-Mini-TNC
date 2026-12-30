// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// What APRS packets say (APRS 1.0.1): positions, objects, Mic-E, and the stations heard. Nothing here touches the browser: tests/aprs_test.mjs.
import { text } from './packet.js';

const raw = b => Array.from(b, c => String.fromCharCode(c)).join('');      // a character a byte: Mic-E has unprintable ones
const clean = s => text(Uint8Array.from(s, c => c.charCodeAt(0))).trim();
const words = s => clean(s.replace(/\|[\x21-\x7B]{4,14}\|/, '').replace(/![\x21-\x7B][\x20-\x7B]{2}!/, ''));     // without telemetry and the finer digits
const ok = p => p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? p : null;
const b91 = s => [...s].reduce((n, c) => n * 91 + c.charCodeAt(0) - 33, 0);
const KNOT = 1.852, FOOT = .3048;

// The position at the start of s: { lat, lon, sym, note, course, speed (km/h), alt (m) }, or null
function place(s) {
  let m = /^(\d\d)([0-7 ][\d ])\.([\d ]{2})([NSns])([\x21-\x7E])([01]\d\d)([0-7 ][\d ])\.([\d ]{2})([EWew])([\x21-\x7E]|$)/.exec(s);
  if (m) {                                       // blanks: digits left out on purpose. The middle of what they may be
    const part = (d, a, h) => {
      const t = `${a}.${h}`, i = ['  .  ', ' .  ', '.  ', ' '].findIndex(x => t.endsWith(x));
      return +d + (+t.replace(/ /g, '0') + (i < 0 ? 0 : [60, 10, 1, .1][i] / 2)) / 60;
    };
    const lat = part(m[1], m[2], m[3]) * (/s/i.test(m[4]) ? -1 : 1), lon = part(m[6], m[7], m[8]) * (/w/i.test(m[9]) ? -1 : 1);
    return more({ lat, lon, sym: m[10] ? m[5] + m[10] : null }, s.slice(m[0].length));
  }
  m = /^([/\\A-Za-j])([\x21-\x7B]{4})([\x21-\x7B]{4})([\x21-\x7E])([\x20-\x7B])([\x21-\x7B ])([\x21-\x7E ])/.exec(s);
  if (!m) return null;
  const p = { lat: 90 - b91(m[2]) / 380926, lon: -180 + b91(m[3]) / 190463, sym: m[1].replace(/[a-j]/, c => String.fromCharCode(c.charCodeAt(0) - 49)) + m[4] };
  const c = m[5].charCodeAt(0) - 33, v = m[6].charCodeAt(0) - 33;
  if (m[5] !== ' ') {
    if (((m[7].charCodeAt(0) - 33) & 0x18) === 0x10) p.alt = Math.round(1.002 ** (c * 91 + v) * FOOT);
    else if (c < 90) { p.course = c * 4 || 360; p.speed = Math.round((1.08 ** v - 1) * KNOT); }
  }
  return more(p, s.slice(13));
}

// Weather, after the sign _: '000/000g000t034b10164h93XPIC' -> '1 °C · 93 % · 1016 hPa · 0 km/h'. What follows names the station's program
function weather(s) {
  const wind = /^\d{3}\/(\d{3})/.exec(s), get = k => { const m = new RegExp(`^(?:.{3}/.{3})?(?:[a-zA-Z#][\\d. -]+)*?${k}(-?\\d+)`).exec(s); return m && +m[1]; };
  const t = get('t'), h = get('h'), b = get('b');
  return [t !== null && `${Math.round((t - 32) / 1.8)} °C`, h !== null && `${h || 100} %`, b !== null && `${Math.round(b / 10)} hPa`, wind && `${Math.round(+wind[1] * 1.609)} km/h`].filter(Boolean).join(' · ');
}

function more(p, s) {                            // course and speed, height, the rest is the comment
  const w = p.sym?.[1] === '_' && weather(s);
  if (w) { p.note = w; return ok(p); }
  const m = p.sym?.[1] !== '_' && /^(\d{3})\/(\d{3})/.exec(s);
  if (m) {
    if (+m[1] <= 360 && +m[1]) { p.course = +m[1]; p.speed = Math.round(+m[2] * KNOT); }
    s = s.slice(7);
  }
  s = s.replace(/\/A=(-?\d{5,6})/, (_, a) => { p.alt = Math.round(+a * FOOT); return ''; });
  p.note = words(s.replace(/^PHG\d{4}\/?/, ''));
  return ok(p);
}

// Mic-E: the latitude is in the destination, the rest in the information field
function mice(to, s) {
  const d = to.split('-')[0];
  if (!/^[0-9A-LP-Z]{3}[0-9LP-Z]{3}$/.test(d) || s.length < 9) return null;
  const n = [...d].map(c => /\d/.test(c) ? +c : c <= 'J' ? c.charCodeAt(0) - 65 : /[KLZ]/.test(c) ? null : c.charCodeAt(0) - 80), hi = i => d[i] >= 'P';
  const [a, b, c2, d2, e, f] = n.map((x, i) => x ?? (i === 2 ? 3 : 5));    // left out: the middle
  const b3 = [1, 2, 3, 4, 5, 6].map(i => s.charCodeAt(i) - 28);
  if (b3.some(x => x < 0 || x > 99)) return null;
  let lon = b3[0] + (hi(4) ? 100 : 0);
  if (lon >= 180 && lon <= 189) lon -= 80;
  else if (lon >= 190) lon -= 190;
  const p = { lat: (a * 10 + b + (c2 * 10 + d2 + (e * 10 + f) / 100) / 60) * (hi(3) ? 1 : -1), lon: (lon + ((b3[1] >= 60 ? b3[1] - 60 : b3[1]) + b3[2] / 100) / 60) * (hi(5) ? -1 : 1), sym: s[8] + s[7] };
  let speed = b3[3] * 10 + Math.floor(b3[4] / 10), course = b3[4] % 10 * 100 + b3[5];
  if (speed >= 800) speed -= 800;
  if (course >= 400) course -= 400;
  if (course) { p.course = course; p.speed = Math.round(speed * KNOT); }
  let t = s.slice(9);
  const kind = /^[>\]`']/.test(t) ? t[0] : '';   // the kind of radio: a sign in front, one or two behind
  t = t.slice(kind.length);
  if (kind === '`' || kind === "'") t = t.slice(0, -2);
  else if (kind) t = t.replace(/[=^&]$/, '');
  t = t.replace(/^([\x21-\x7B]{3})\}/, (_, x) => { p.alt = b91(x) - 10000; return ''; });
  p.note = words(t);
  return ok(p);
}

const TIME = /^\d{6}[zh/]/;

// p: a frame from packet.js parse(). -> { from, path, name, kind: 'station' | 'object', gone, at: a place or null, note, message }, or null
export function read(p) {
  if (!p || p.type !== 'UI' || !p.info?.length || p.pid !== 0xF0) return null;
  return body(p.from, p.to, p.path, raw(p.info).replace(/[\r\n]+$/, ''), 0);
}

function body(from, to, path, s, deep) {
  const r = { from, path, name: from, kind: 'station', gone: false, at: null, note: '' };
  const k = s[0];
  if (k === '}' && deep < 2) {                   // passed on for somebody else, from the internet mostly
    const m = /^\}([A-Z0-9-]{1,9})>([A-Z0-9-]{1,9})((?:,[A-Z0-9*-]{1,10})*):(.+)$/s.exec(s);
    const x = m && body(m[1], m[2], path, m[4], deep + 1);
    return x && { ...x, by: from };
  }
  if (k === '!' || k === '=') r.at = place(s.slice(1));
  else if ((k === '/' || k === '@') && TIME.test(s.slice(1))) r.at = place(s.slice(8));
  else if (k === '`' || k === "'" || k === '\x1C' || k === '\x1D') r.at = mice(to, s);
  else if (k === ';') {
    const m = /^;([\x20-\x7E]{9})([*_])(\d{6}[zh/])(.+)$/s.exec(s);
    if (!m) return r;
    Object.assign(r, { name: m[1].trim(), kind: 'object', gone: m[2] === '_', at: place(m[4]) });
  } else if (k === ')') {
    const m = /^\)([\x20\x22-\x5E\x60-\x7E]{3,9})([!_])(.+)$/s.exec(s);
    if (!m) return r;
    Object.assign(r, { name: m[1].trim(), kind: 'object', gone: m[2] === '_', at: place(m[3]) });
  } else if (k === '>') r.note = clean(s.slice(TIME.test(s.slice(1)) ? 8 : 1));
  else if (k === ':') {
    const m = /^:([\x20-\x7E]{9}):(.*)$/s.exec(s), x = m && /^(.*?)(?:\{([A-Za-z0-9]{1,5})(?:\}([A-Za-z0-9]{0,5}))?)?$/s.exec(m[2]);
    if (m) r.message = { to: m[1].trim(), text: clean(x[1]), no: x[2] ?? null, ack: x[3] || null };
  }
  if (!r.at && k !== ';' && k !== ')') {          // old digipeaters have their name in front of it
    const i = s.indexOf('!');
    if (i > 0 && i < 40 && !':>`\''.includes(k)) r.at = place(s.slice(i + 1));
  }
  if (r.kind === 'object' && !r.name) return null;
  if (r.at) r.note = r.at.note;
  return r;
}

// Which digipeater it was heard from: '' direct, a call sign, or '?' where they left none
export function via(path) {
  const used = path.filter(x => x.endsWith('*')).map(x => x.slice(0, -1));
  return used.length ? used.filter(x => !/^(WIDE|TRACE|RELAY|TCPIP)/.test(x)).pop() ?? '?' : '';
}

export function distance(a, b) {                 // km, and the bearing from a to b
  const r = Math.PI / 180, dl = (b.lon - a.lon) * r, p = a.lat * r, q = b.lat * r;
  const h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(dl / 2) ** 2;
  const c = Math.atan2(Math.sin(dl) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(dl));
  return { km: 12742 * Math.asin(Math.min(1, Math.sqrt(h))), deg: (Math.round(c / r) + 360) % 360 };
}

const MOST = 1000, KEEP = 90 * 24 * 3600e3, MOVING = 3600e3, FAR = 1;      // FAR: km, more than the digits left out of a place make

// Does it move about? Digipeaters, gateways and weather stations never do. Others by the symbol, the speed, a place that has changed,
// and by the call sign's number where no place is known
export function mobile(e) {
  const [table, code] = e.at?.sym ?? '';
  if (code && '#&_'.includes(code)) return false;
  if (e.moved || e.at?.speed > 0) return true;
  if (code) return (table === '/' ? "$'()*<=>CFOPRSUXY[^abefgjkpsuv" : '>OS[^ksuv').includes(code);
  return !e.at && e.kind === 'station' && /-(5|7|8|9|11|14)$/.test(e.name);
}

export class Stations {
  constructor(saved, now = Date.now()) {
    this.all = new Map();
    let l = [];
    try { l = JSON.parse(saved) ?? []; } catch { /* nothing kept yet, or not ours */ }
    if (Array.isArray(l)) for (const e of l) if (typeof e?.name === 'string' && typeof e.from === 'string') this.all.set(e.name, e);
    this.prune(now);
  }
  // Out with those not heard for long: an hour for what moves, 90 days for the rest. True when any went
  prune(now = Date.now()) {
    const n = this.all.size;
    for (const [k, e] of this.all) if (!(now - e.last < (mobile(e) ? MOVING : KEEP))) this.all.delete(k);
    return this.all.size < n;
  }
  // me: one's own call sign. A digipeater gives one's own packets back: they are not kept, the place in them least of all
  hear(p, me = '', now = Date.now()) {
    const r = read(p), own = me.trim().toUpperCase();
    const from = r?.from ?? p?.from;
    if (!from || p.type !== 'UI' || from === own || r?.by === own) return null;
    const name = r?.name ?? from;
    if (r?.gone) { this.all.delete(name); return null; }
    const e = this.all.get(name) ?? { name, n: 0, at: null, note: '' };
    this.all.delete(name);
    Object.assign(e, { from, kind: r?.kind ?? 'station', last: now, n: e.n + 1, via: via(p.path) });
    if (r?.at) { const { note, ...at } = r.at; if (e.at && distance(e.at, at).km > FAR) e.moved = true; Object.assign(e, { at, placed: now }); }
    if (r?.note) e.note = r.note;
    this.all.set(name, e);
    this.prune(now);
    for (const k of this.all.keys()) if (this.all.size > MOST) this.all.delete(k);   // the oldest are first
    return e;
  }
  list(by = 'last', here = null) {
    const l = [...this.all.values()].map(e => ({ ...e, ...(here && e.at ? distance(here, e.at) : {}) })).reverse();
    if (by === 'name') l.sort((a, b) => a.name < b.name ? -1 : 1);
    if (by === 'far') l.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
    return l;
  }
  clear() { this.all.clear(); }
  save() { return JSON.stringify([...this.all.values()]); }
}
