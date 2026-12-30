// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
import assert from 'node:assert/strict';
import { Stations, distance, mobile, read, via } from '../docs/aprs.js';
import { symbol } from '../docs/symbols.js';
import { frame, message, parse, position } from '../docs/packet.js';

const E = s => Uint8Array.from(s, c => c.charCodeAt(0));
const ui = (info, from = 'OK1XYZ-9', to = 'APRS', path = []) => ({ ...parse(frame({ from, to, info: typeof info === 'string' ? E(info) : info })), path });
const near = (a, lat, lon, by = 1e-4) => assert.ok(a && Math.abs(a.lat - lat) < by && Math.abs(a.lon - lon) < by, JSON.stringify(a));

// the examples of the APRS 1.0.1 text
let r = read(ui('!4903.50N/07201.75W-Test 001234'));
near(r.at, 49.05833, -72.02917);
assert.deepEqual([r.at.sym, r.note, r.kind], ['/-', 'Test 001234', 'station']);
r = read(ui('@092345z4903.50N/07201.75W>088/036/A=001234hi'));
near(r.at, 49.05833, -72.02917);
assert.deepEqual([r.at.course, r.at.speed, r.at.alt, r.note], [88, 67, 376, 'hi']);
near(read(ui('!49  .  N/072  .  W-')).at, 49.5, -72.5);              // left out on purpose: the middle
near(read(ui('!4903.5 N/07201.7 W-')).at, 49.05917, -72.02917, 2e-4);
r = read(ui('=/5L!!<*e7>7P[comp'));                                  // compressed: 49 30 N, 72 45 W, course 88, 36.2 knots
near(r.at, 49.5, -72.75, 1e-3);
assert.deepEqual([r.at.sym, r.at.course, r.at.speed, r.note], ['/>', 88, 67, 'comp']);
assert.equal(read(ui('=/5L!!<*e7OS]Q')).at.alt, Math.round(10004.52 * .3048));
r = read(ui(';LEADER   *092345z4903.50N/07201.75W>088/036', 'OK0BAF'));
assert.deepEqual([r.name, r.kind, r.from, r.gone, r.at.course], ['LEADER', 'object', 'OK0BAF', false, 88]);
assert.ok(read(ui(';LEADER   _092345z4903.50N/07201.75W>')).gone);
r = read(ui(')AID #2!4903.50N/07201.75WA'));
assert.deepEqual([r.name, r.kind], ['AID #2', 'object']);
r = read(ui('`(_fn"Oj/', 'OK1MOB-9', 'S32U6T'));                     // Mic-E: 33 25.64 N, 12 07.74 W, 20 knots, 251 degrees
near(r.at, 33.42733, -12.129);
near(read(ui('`(_fn"Oj/', 'OK1MOB-9', 'S32UVT')).at, 33.42733, -112.129);           // and 100 degrees more
assert.deepEqual([r.at.sym, r.at.speed, r.at.course], ['/j', 37, 251]);
assert.equal(read(ui('`(_fn"Oj/]"4T}Hi=', 'OK1MOB-9', 'S32U6T')).at.alt, 61);
assert.equal(read(ui('`(_fn"Oj/]"4T}Hi=', 'OK1MOB-9', 'S32U6T')).note, 'Hi');
near(read(ui('OK0NAG digi !4903.50N/07201.75W#')).at, 49.05833, -72.02917);
r = read(ui('}OK2ABC-7>APRS,TCPIP,OK0BAF*:!4903.50N/07201.75W-net', 'OK0BAF'));
assert.deepEqual([r.name, r.by, r.note], ['OK2ABC-7', 'OK0BAF', 'net']);
assert.equal(read(ui('>092345zNet Control')).note, 'Net Control');
assert.deepEqual(read(ui(message('ok1cdj-7', 'zdar', 12))).message, { to: 'OK1CDJ-7', text: 'zdar', no: '12', ack: null });
assert.equal(read(ui('>Žluť'.replace(/[^\x00-\x7F]/g, c => String.fromCharCode(...new TextEncoder().encode(c))))).note, 'Žluť');
// what this page sends comes out as it went in
for (const [lat, lon] of [[50.08354, 14.42211], [-33.9, 18.4], [0.001, -179.99], [-0.99999, 9.99999]]) near(read(ui(position({ lat, lon }, '/[', 'x'))).at, lat, lon, 1.1e-4);
// as heard on the air, with other call signs
r = read(ui('`(_fn"Oj/`"4T}Hi_4\r', 'OK1MOB-9', 'S32U6T'));
assert.deepEqual([r.note, r.at.alt], ['Hi', 61]);
assert.equal(read(ui('`(_fn"Oj/\'"4T}|\'Y%I\'R|!w7@!|3', 'OK1MOB-9', 'S32U6T')).note, '');
assert.equal(read(ui('!4903.50N107201.75W#PHG2530iGate\r\n')).note, 'iGate');
r = read(ui('}OK2ABC-1>APMI06,TCPIP,OK0BAF*:@291332z4903.50N/07201.75W', 'OK0BAF'));
near(r.at, 49.05833, -72.02917);
assert.deepEqual([r.name, r.at.sym], ['OK2ABC-1', null]);
assert.equal(read(ui('!4903.50N/07201.75W_000/010g012t034r000b10164h93XPIC E2496')).note, '1 °C · 93 % · 1016 hPa · 16 km/h');
assert.equal(read(ui('!4903.50N/07201.75W_.../...g...t-04h00')).note, '-20 °C · 100 %');
assert.equal(read(ui('!4903.50N/07201.75W_that is all')).note, 'that is all');
// nonsense: no place, and never an exception
for (const s of ['!', '!9903.50N/07201.75W-', '!4903.50N/19901.75W-', '=/', ';short', ')x', '`', "'abc", '}', '}x>y', ':', '/092345z', '@', 'T#1', '\x1C\x1C'])
  assert.equal(read(ui(s))?.at ?? null, null, s);
let seed = 1;
const rnd = n => (seed = seed * 48271 % 2147483647) % n;
for (let i = 0; i < 40000; i++) {
  const r = read(ui(Uint8Array.from({ length: 1 + rnd(60) }, (_, j) => j ? rnd(256) : '!=/@`\';):>}T'.charCodeAt(rnd(12))), 'OK1XYZ', ['S32U6T', 'APRS', 'T7SVVP'][rnd(3)]));
  if (r?.at) assert.ok(Math.abs(r.at.lat) <= 90 && Math.abs(r.at.lon) <= 180);
}

assert.deepEqual([via([]), via(['WIDE1-1']), via(['OK0BAF-2*', 'WIDE1*', 'WIDE2-1']), via(['WIDE1*'])], ['', '', 'OK0BAF-2', '?']);
let d = distance({ lat: 50.0755, lon: 14.4378 }, { lat: 49.1951, lon: 16.6068 });   // Prague to Brno
assert.ok(Math.abs(d.km - 184) < 2 && Math.abs(d.deg - 121) < 2, JSON.stringify(d));

const s = new Stations(null, 0);
s.hear(ui('!5005.12N/01425.33E>one', 'OK1AAA', 'APRS', ['OK0BAF-2*', 'WIDE1*']), 'ok1cdj-7', 1000);
s.hear(ui('!4950.10N/01410.20E#digi', 'OK0BAF-2'), 'OK1CDJ-7', 2000);
s.hear(ui('>QRV', 'OK1AAA'), 'OK1CDJ-7', 3000);
assert.equal(s.hear(ui('!5005.01N/01425.33E[', 'OK1CDJ-7', 'APRS', ['OK0BAF-2*']), 'ok1cdj-7', 4000), null);   // one's own, given back
let l = s.list();
assert.deepEqual(l.map(e => [e.name, e.n, e.via, e.note, !!e.at]), [['OK1AAA', 2, '', 'QRV', true], ['OK0BAF-2', 1, '', 'digi', true]]);
assert.deepEqual([s.list('far', { lat: 49.83, lon: 14.17 })[0].name, s.list('name')[0].name], ['OK0BAF-2', 'OK0BAF-2']);
s.hear(ui(';RALLY    *092345z4903.50N/01401.75E>', 'OK0BAF-2'), '', 5000);
assert.equal(s.list()[0].from, 'OK0BAF-2');
s.hear(ui(';RALLY    _092345z4903.50N/01401.75E>', 'OK0BAF-2'), '', 6000);
assert.equal(s.list().length, 2);
assert.deepEqual(new Stations(s.save(), 7000).list(), s.list());
assert.equal(new Stations(s.save(), 1999 + 90 * 24 * 3600e3).list().length, 1);     // the digipeater, not the car

// What moves is kept for an hour, the rest for 90 days
const H = 3600e3, m = new Stations(null, 0), say = (from, x, at = 0) => m.hear(ui(x, from), '', at), names = () => m.list('name').map(e => e.name).join();
say('OK1CAR', '!5005.12N/01425.33E>');  say('OK1WLK-7', '>hi');  say('OK1HOM', '!5005.12N/01425.33E-');  say('OK1TXT', '>hi');
say('OK1DIG', '!5005.12N/01425.33E#');  say('OK1IGT-10', '!5005.12NL01425.33E&');  say('OK1WX-9', '!5005.12N/01425.33E_090/010g012t034');
say('OK1TRK', '!5005.12N/01425.33E-');  say('OK1TRK', '!5015.12N/01425.33E-');
assert.deepEqual(m.list('name').filter(mobile).map(e => e.name), ['OK1CAR', 'OK1TRK', 'OK1WLK-7']);
assert.ok(!m.prune(H - 1) && m.prune(H));
assert.equal(names(), 'OK1DIG,OK1HOM,OK1IGT-10,OK1TXT,OK1WX-9');
say('OK1CAR', '!5005.12N/01425.33E>', 2 * H);
assert.ok(names().includes('OK1CAR') && !new Stations(m.save(), 3 * H).list().some(e => e.name === 'OK1CAR'));
assert.ok(m.prune(91 * 24 * H) && !names());
for (const bad of ['', 'x', '{}', '[1,null,{}]', undefined]) assert.equal(new Stations(bad).list().length, 0);
for (let i = 0; i < 1100; i++) s.hear(ui('>x', `O${i}A`), '', 8000 + i);
assert.ok(s.list().length === 1000 && s.list()[0].name === 'O1099A');
assert.deepEqual([symbol('/!'), symbol('/>'), symbol('\\K'), symbol('1#'), symbol('Lr')], [[[0, 0, 0]], [[0, 13, 1]], [[1, 10, 2]], [[2, 0, 1], [1, 2, 0]], [[2, 11, 2], [1, 1, 5]]]);   // table, column, row
for (const none of [null, undefined, '', '/', '/\x7F', 'á>']) assert.deepEqual(symbol(none), [[1, 13, 0]]);
console.log('PASS');
