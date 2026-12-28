// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Kiss, diag, frame, head, kiss, message, parse, parseCall, status, text } from '../docs/packet.js';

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
assert.throws(() => message('OK1XYZ', 'x'.repeat(68), 1));
assert.equal(text(Uint8Array.from([0xE9, 1])), 'é<01>');
assert.deepEqual(diag(new TextEncoder().encode('D 1 22 3')), [1, 22, 3]);
assert.equal(diag(new TextEncoder().encode('Dx')), null);
if (process.argv[2]) {                          // a folder with kiss_send.py: the same frame but for the C bit, from another implementation
  const hex = execFileSync('python3', ['-B', '-c', `import sys;sys.path.insert(0,sys.argv[1]);from kiss_send import ui_frame;print(ui_frame('OK1CDJ-7','APZUV5','WIDE1-1',b'>ahoj').hex())`, process.argv[2]], { encoding: 'utf8' }).trim();
  const g = f.slice(); g[6] &= 0x7F;
  assert.equal(Buffer.from(g).toString('hex'), hex);
}
console.log('PASS');
