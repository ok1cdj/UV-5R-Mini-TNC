// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// KISS and AX.25 for the page. Nothing here touches the browser: tests/packet_test.mjs runs it in Node.
const FEND = 0xC0, FESC = 0xDB, TFEND = 0xDC, TFESC = 0xDD;
export const DATA = 0, HARD = 6;

export function kiss(cmd, data) {
  const o = [FEND, cmd];
  for (const b of data) {
    if (b === FEND) o.push(FESC, TFEND);
    else if (b === FESC) o.push(FESC, TFESC);
    else o.push(b);
  }
  o.push(FEND);
  return Uint8Array.from(o);
}

// feed() takes any piece of the stream and gives the whole frames that ended in it: [{ cmd, data }]
export class Kiss {
  constructor() { this.b = null; this.esc = false; }
  feed(bytes) {
    const out = [];
    for (let b of bytes) {
      if (b === FEND) {
        if (this.b && this.b.length) out.push({ cmd: this.b[0], data: Uint8Array.from(this.b.slice(1)) });
        this.b = [];
        this.esc = false;
      } else if (this.b) {
        if (b === FESC) { this.esc = true; continue; }
        if (this.esc) b = b === TFEND ? FEND : b === TFESC ? FESC : b;
        this.esc = false;
        if (this.b.length < 1024) this.b.push(b);
      }
    }
    return out;
  }
}

// 'OK1CDJ-7' -> { call, ssid }, or null
export function parseCall(t) {
  const m = /^([A-Z0-9]{1,6})(?:-(\d{1,2}))?$/.exec(String(t).trim().toUpperCase());
  return m && +(m[2] || 0) <= 15 ? { call: m[1], ssid: +(m[2] || 0) } : null;
}

function address(t, last, c) {
  const a = parseCall(t);
  if (!a) throw new Error(`not a call sign: ${t}`);
  return [...a.call.padEnd(6)].map(x => x.charCodeAt(0) << 1).concat((c ? 0x80 : 0) | 0x60 | a.ssid << 1 | (last ? 1 : 0));
}

// A frame without the FCS (the radio adds it). ctl: the control byte; info only with a PID. command: the C bits of AX.25 2.0
export function frame({ to, from, path = [], ctl = 0x03, pid = 0xF0, info = null, command = true }) {
  if (path.length > 8) throw new Error('more than 8 digipeaters');
  const calls = [to, from, ...path];
  const o = calls.flatMap((c, i) => address(c, i === calls.length - 1, i === 0 ? command : i === 1 ? !command : false));
  o.push(ctl);
  if (info) o.push(pid, ...info);
  return Uint8Array.from(o);
}

const U = { 0x2F: 'SABM', 0x6F: 'SABME', 0x43: 'DISC', 0x0F: 'DM', 0x63: 'UA', 0x87: 'FRMR', 0x03: 'UI' };
const SUP = { 1: 'RR', 5: 'RNR', 9: 'REJ' };

// -> { to, from, path: ['OK0NAG*'], type, ns, nr, pf, command, pid, info } or null
export function parse(f) {
  const calls = [];
  let n = 0;
  for (;;) {
    if (n + 7 > f.length || calls.length === 10) return null;
    const a = f.subarray(n, n + 7);
    const ssid = a[6] >> 1 & 15;
    calls.push({ t: String.fromCharCode(...a.subarray(0, 6).map(c => c >> 1)).trimEnd() + (ssid ? `-${ssid}` : ''), h: a[6] >> 7 });
    n += 7;
    if (a[6] & 1) break;
  }
  if (calls.length < 2 || n >= f.length) return null;
  const c = f[n++];
  const r = { to: calls[0].t, from: calls[1].t, path: calls.slice(2).map(x => x.t + (x.h ? '*' : '')),
    pf: c >> 4 & 1, command: !!calls[0].h, pid: null, info: null };
  if (!(c & 1)) Object.assign(r, { type: 'I', ns: c >> 1 & 7, nr: c >> 5 });
  else if ((c & 3) === 1) Object.assign(r, { type: SUP[c & 15] || 'S?', nr: c >> 5 });
  else r.type = U[c & 0xEF] || 'U?';
  if (r.type === 'I' || r.type === 'UI') {
    if (n >= f.length) return null;
    r.pid = f[n++];
  }
  if (n < f.length) r.info = f.slice(n);
  return r;
}

// UTF-8 where it is that, else each byte as a character; what can't be seen as <XX>
export function text(b) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = Array.from(b, c => String.fromCharCode(c)).join(''); }
  return t.replace(/[\x00-\x1F\x7F-\x9F]/g, c => `<${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}>`);
}

export function head(p) {
  const s = p.type === 'UI' ? '' : ` ${p.type}${p.ns === undefined ? '' : ` S${p.ns}`}${p.nr === undefined ? '' : ` R${p.nr}`}${p.pf ? (p.command ? ' P' : ' F') : ''}`;
  return `${p.from}>${[p.to, ...p.path].join(',')}${s}`;
}

export const status = t => new TextEncoder().encode('>' + t);

// '50.08354, 14.42211', also with N S E W behind or before the numbers -> { lat, lon }, or null
export function parsePlace(t) {
  const m = /^([NS]?)\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS]?)[\s,;]+([EW]?)\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW]?)$/.exec(String(t).trim().toUpperCase());
  if (!m) return null;
  const lat = +m[2] * ((m[1] || m[3]) === 'S' ? -1 : 1), lon = +m[5] * ((m[4] || m[6]) === 'W' ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

// The Maidenhead locator of six characters, some 5 km: enough for the weather, and no address in it
export function locator({ lat, lon }) {
  const a = Math.min(lon + 180, 359.9999), b = Math.min(lat + 90, 179.9999), c = (n, from) => String.fromCharCode(from + n);
  return c(Math.floor(a / 20), 65) + c(Math.floor(b / 10), 65) + Math.floor(a % 20 / 2) + Math.floor(b % 10) + c(Math.floor(a % 2 * 12), 97) + c(Math.floor(b % 1 * 24), 97);
}

// An APRS position without time: hundredths of a minute, so within some 10 m. symbol: the table and the sign, like '/['
export function position({ lat, lon }, symbol, comment = '') {
  const part = (v, digits, signs) => {
    const n = Math.round(Math.abs(v) * 6000);           // rounded as a whole: never 60.00 minutes
    return String(Math.floor(n / 6000)).padStart(digits, '0') + (n % 6000 / 100).toFixed(2).padStart(5, '0') + signs[v < 0 ? 1 : 0];
  };
  const c = new TextEncoder().encode(comment);
  if (c.length > 43) throw new Error('an APRS position: a comment of up to 43 bytes');
  return Uint8Array.from([...new TextEncoder().encode('!' + part(lat, 2, 'NS') + symbol[0] + part(lon, 3, 'EW') + symbol[1]), ...c]);
}

export function message(to, t, n) {
  if (!parseCall(to)) throw new Error(`not a call sign: ${to}`);
  if (/[|~{]/.test(t) || t.length > 67) throw new Error('an APRS message: up to 67 characters, not | ~ {');
  return new TextEncoder().encode(`:${to.trim().toUpperCase().padEnd(9)}:${t}{${n}`);
}

export const ack = (to, no) => new TextEncoder().encode(`:${to.trim().toUpperCase().padEnd(9)}:ack${no}`);

// The diagnostics' numbers from 0.94 -> { came, last, why, allowed, freq (MHz) }, or null. came: frames that came from the phone;
// wire: it listens to the soldered wire (told from 0.95);
// last(n): what became of number n: 'waits', 'sent', 'refused', or null when it is not known (any more)
export function fate(d) {
  if (d.length < 26) return null;
  const [came, bits, why, allowed, freq, wire] = d.slice(21);
  const last = n => { const k = came - n; return k < 0 || k > 14 ? null : ['waits', 'sent', 'refused'][bits >> 2 * k & 3] ?? null; };
  return { came, last, why, allowed: !!allowed, wire: !!wire, hz: freq * 10, freq: (freq / 1e5).toFixed(3) };
}

// '144.8', '144,800' or '144800' (kHz) -> Hz, in the radio's steps of 10, or null outside 130 to 520 MHz
export function parseFreq(t) {
  const m = /^(\d{3})(?:[.,](\d{1,5}))?$|^(\d{6})$/.exec(String(t).trim());
  const hz = !m ? 0 : m[3] ? +m[3] * 1000 : +m[1] * 1e6 + +(m[2] ?? '').padEnd(6, '0');
  return hz >= 130e6 && hz <= 520e6 ? hz : null;
}
// The user's own presets as they were kept, [{ n: name, hz }]: what is not one is left out
export function parsePresets(t) {
  let a = null;
  try { a = JSON.parse(t); } catch { /* damaged */ }
  return (Array.isArray(a) ? a : []).filter(p => p && typeof p.n === 'string' && p.n.trim() && Number.isInteger(p.hz) && p.hz >= 130e6 && p.hz <= 520e6)
    .slice(0, 20).map(p => ({ n: p.n.trim().slice(0, 16), hz: p.hz }));
}
// The user's own command buttons of the terminal: n on the button, c the command; more: only filled in, the user ends it
export function parseKeys(t) {
  let a = null;
  try { a = JSON.parse(t); } catch { /* damaged */ }
  return (Array.isArray(a) ? a : []).filter(k => k && typeof k.n === 'string' && k.n.trim() && typeof k.c === 'string' && k.c.trim())
    .slice(0, 20).map(k => ({ n: k.n.trim().slice(0, 16), c: k.c.slice(0, 64), more: !!k.more }));
}
// SetHardware of github.com/islandmagic/kiss-tnc-hw-cmd: listen there; null: back to what was chosen on the radio
export const tune = hz => hz === null ? [0xEB] : [0xEA, hz >>> 24, hz >> 16 & 255, hz >> 8 & 255, hz & 255];

// The app's diagnostics: "D 74087 162 ..." -> the numbers, or null
export function diag(b) {
  const t = String.fromCharCode(...b);
  return /^D( \d+)+$/.test(t.trim()) ? t.trim().split(' ').slice(1).map(Number) : null;
}
