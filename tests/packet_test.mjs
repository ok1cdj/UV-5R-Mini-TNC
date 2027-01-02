// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Kiss, diag, fate, frame, head, kiss, locator, message, parse, parseCall, parseFreq, parseKeys, parsePlace, parsePresets, position, status, text, tune } from '../docs/packet.js';

const all = Uint8Array.from({ length: 256 }, (_, i) => i);
for (const size of [1, 7, 20, 600]) {            // any pieces
  const s = Uint8Array.from([1, 2, ...kiss(0, all), ...kiss(6, [68])]), k = new Kiss(), got = [];
  for (let i = 0; i < s.length; i += size) got.push(...k.feed(s.subarray(i, i + size)));
  assert.deepEqual(got.map(f => f.cmd), [0, 6]);
  assert.deepEqual(got[0].data, all);
}
const f = frame({ to: 'APZUV5', from: 'ok1cdj-7', path: ['WIDE1-1'], info: status('ahoj') });
const p = parse(f);
assert.equal(head(p), 'OK1CDJ-7>APZUV5,WIDE1-1');
assert.equal(text(p.info), '>ahoj');
const sabm = frame({ to: 'OK0NAG', from: 'OK1CDJ', ctl: 0x3F });
assert.equal(sabm.length, 15);
assert.equal(head(parse(sabm)), 'OK1CDJ>OK0NAG SABM P');
assert.equal(head(parse(frame({ to: 'A', from: 'B', ctl: 0x71, command: false }))), 'B>A RR R3 F');
assert.equal(head(parse(frame({ to: 'A', from: 'B', ctl: 0x24, info: [65] }))), 'B>A I S2 R1');
for (const bad of [[], f.subarray(0, 13), f.subarray(0, 21), f.subarray(0, 22)]) assert.equal(parse(Uint8Array.from(bad)), null);
for (const bad of ['', 'TOOLONG', 'OK1CDJ-16', 'OK 1']) assert.equal(parseCall(bad), null);
assert.equal(text(message('ok1xyz-9', 'zdar', 12)), ':OK1XYZ-9 :zdar{12');
assert.equal(text(position({ lat: 49.0583333, lon: -72.0291667 }, '/-', 'Test')), '!4903.50N/07201.75W-Test');       // the example of the APRS 1.0.1 text
assert.equal(text(position({ lat: -0.99999, lon: 9.99999 }, '/[')), '!0100.00S/01000.00E[');
assert.throws(() => position({ lat: 0, lon: 0 }, '/[', 'x'.repeat(44)));
for (const [s, lat, lon] of [['50.08354, 14.42211', 50.08354, 14.42211], ['50.5N, 14.25E', 50.5, 14.25], ['s33.9 w18.4', -33.9, -18.4], ['-1 -2', -1, -2], ['50.0835494°N, 14.4341414°E', 50.0835494, 14.4341414]])
  assert.deepEqual(parsePlace(s), { lat, lon });
for (const bad of ['', '50', '91, 0', '0, 181', '50,08 14,42', 'x, y']) assert.equal(parsePlace(bad), null, bad);
for (const [lat, lon, loc] of [[50.08354, 14.42211, 'JO70fc'], [49.1951, 16.6068, 'JN89he'], [-33.447487, -70.673676, 'FF46pn'], [90, 180, 'RR99xx'], [-90, -180, 'AA00aa']]) assert.equal(locator({ lat, lon }), loc);
assert.throws(() => message('OK1XYZ', 'x'.repeat(68), 1));
assert.equal(text(Uint8Array.from([0xE9, 1])), 'é<01>');
assert.deepEqual(diag(new TextEncoder().encode('D 1 22 3')), [1, 22, 3]);
assert.equal(diag(new TextEncoder().encode('Dx')), null);
assert.deepEqual(['144.8', '144,800', '144800', '145.825', '433.50005', '520'].map(parseFreq), [144.8e6, 144.8e6, 144.8e6, 145.825e6, 433500050, 520e6]);
for (const bad of ['', '129.9', '520.1', '14480', 'x', '144.8 MHz']) assert.equal(parseFreq(bad), null);
assert.deepEqual([tune(145827112), tune(null)], [[0xEA, 0x08, 0xB1, 0x25, 0x28], [0xEB]]);
for (const bad of [null, '', '{', '{}', '[null,1,{"n":"","hz":144800000},{"n":"x","hz":1},{"n":5,"hz":144800000}]']) assert.deepEqual(parsePresets(bad), []);
for (const bad of [null, '', '{', '{}', '[null,1,{"n":"","c":"L"},{"n":"x","c":" "},{"n":5,"c":"L"}]']) assert.deepEqual(parseKeys(bad), []);
assert.deepEqual(parseKeys('[{"n":" WX ","c":"WX"},{"n":"Cti","c":"R ","more":1}]'), [{ n: 'WX', c: 'WX', more: false }, { n: 'Cti', c: 'R ', more: true }]);
assert.deepEqual(parsePresets('[{"n":" Doma ","hz":433500000}]'), [{ n: 'Doma', hz: 433.5e6 }]);
const old = Array(21).fill(1), x = fate([...old, 5, 0b010010, 1, 1, 14480000]);      // 5 came: the last refused, the one before waits, before it sent
assert.equal(fate(old), null);
assert.deepEqual([6, 5, 4, 3, 2, -11].map(x.last), [null, 'refused', 'waits', 'sent', 'waits', null]);
assert.deepEqual([x.came, x.why, x.allowed, x.freq], [5, 1, true, '144.800']);
if (process.argv[2]) {                          // a folder with kiss_send.py: the same frame but for the C bit, from another implementation
  const hex = execFileSync('python3', ['-B', '-c', `import sys;sys.path.insert(0,sys.argv[1]);from kiss_send import ui_frame;print(ui_frame('OK1CDJ-7','APZUV5','WIDE1-1',b'>ahoj').hex())`, process.argv[2]], { encoding: 'utf8' }).trim();
  const g = f.slice(); g[6] &= 0x7F;
  assert.equal(Buffer.from(g).toString('hex'), hex);
}
console.log('PASS');
