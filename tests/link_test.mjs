// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// The connection on a channel where one talks at a time, frames get lost and come twice. Time is made up: hours pass in a moment.
import assert from 'node:assert/strict';
import { Link, airtime } from '../docs/link.js';
import { frame, parse } from '../docs/packet.js';

class World {
  constructor() { this.now = 0; this.q = []; this.id = 0; }
  set = (f, ms) => { const e = { at: this.now + ms, id: ++this.id, f }; this.q.push(e); return e; };
  clear = e => { this.q = this.q.filter(x => x !== e); };
  run(ms) {
    const end = this.now + ms;
    for (;;) {
      const e = this.q.reduce((a, b) => !a || b.at < a.at || (b.at === a.at && b.id < a.id) ? b : a, null);
      if (!e || e.at > end) break;
      this.clear(e);
      this.now = e.at;
      e.f();
    }
    this.now = end;
  }
}
const random = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
const enc = t => new TextEncoder().encode(t), dec = b => new TextDecoder().decode(Uint8Array.from(b));

// ---- answers byte by byte, the control bytes written out by hand from the AX.25 2.0 document
function solo() {
  const w = new World(), sent = [], got = [], states = [];
  const l = new Link({ me: 'OK1CDJ-1', peer: 'OK0NAG', send: f => sent.push([...f]), clock: w, onstate: (s, y) => states.push(y ? `${s}:${y}` : s), ondata: b => got.push(...b) });
  const from = (ctl, info, command = true) => l.receive(parse(frame({ to: 'OK1CDJ-1', from: 'OK0NAG', ctl, info, command })));
  const take = () => sent.splice(0).map(f => f[14].toString(16).padStart(2, '0') + (f[6] & 0x80 ? 'c' : 'r'));
  return { w, l, from, take, sent, got, states };
}
{
  const { w, l, from, take, got, states, sent } = solo();
  l.connect();
  assert.equal(sent[0].length, 15);
  assert.deepEqual(take(), ['3fc']);                                   // SABM, P
  from(0x73, null, false);                                             // UA, F
  assert.equal(l.state, 'up');
  l.write(enc('ahoj\r'));
  assert.deepEqual(take(), ['00c']);                                   // I, S0 R0
  from(0x21, null, false);                                             // RR 1
  assert.equal(l.waiting, 0);
  from(0x20, enc('one'));                                              // I, S0 R1
  assert.deepEqual(take(), []);
  w.run(1000);
  assert.deepEqual(take(), ['21r']);                                   // RR 1
  from(0x24, enc('three'));                                            // S2: S1 is missing
  from(0x26, enc('four'));
  assert.deepEqual(take(), ['29r']);                                   // REJ 1, once
  from(0x22, enc('two'));
  from(0x34, enc('three'));                                            // with P: an answer at once, F
  assert.deepEqual(take(), ['71r']);                                   // RR 3, F
  assert.equal(dec(got), 'onetwothree');
  from(0x20, enc('one'));                                              // an old one again: not shown twice
  w.run(1000);
  assert.deepEqual(take(), ['61r']);
  from(0x31, null, true);                                              // RR 1 as a command with P: asked how far we are
  assert.deepEqual(take(), ['71r']);
  from(0x28, enc('five'));                                             // S4: S3 is missing
  from(0x2A, enc('six'));
  assert.deepEqual(take(), ['69r']);                                   // REJ 3, once
  from(0x31, null, true);                                              // asked again
  assert.deepEqual(take(), ['71r']);
  from(0x28, enc('five'));                                             // S3 is lost again: said again, not left to its timer
  assert.deepEqual(take(), ['69r']);
  from(0x26, enc('four'));
  w.run(1000);
  assert.deepEqual(take(), ['81r']);
  assert.equal(dec(got), 'onetwothreefour');
  l.write(enc('x'.repeat(300)));                                       // three frames, two at a time
  assert.deepEqual(take(), ['82c', '84c']);
  from(0x25, null, false);                                             // RNR 1: it can't take more, and has none of them
  w.run(9000);
  assert.deepEqual(take(), ['91c']);                                   // asked: RR, P
  from(0x51, null, false);                                             // RR 2, F: only the first came
  assert.deepEqual(take(), ['84c', '86c']);
  from(0x49, null, false);                                             // REJ 2: again from 2
  assert.deepEqual(take(), ['84c', '86c']);
  from(0x81, null, false);                                             // RR 4
  assert.equal(l.waiting, 0);
  l.receive(parse(frame({ to: 'OK1CDJ-1', from: 'OK0XXX', ctl: 0x53 })));   // somebody else's DISC
  l.receive(parse(frame({ to: 'OK1CDJ-1', from: 'OK0NAG', path: ['OK0A'], ctl: 0x53 })));   // still on its way to the digipeater
  assert.equal(l.state, 'up');
  from(0x53);                                                          // DISC, P
  assert.deepEqual(take(), ['73r']);                                   // UA, F
  assert.deepEqual(states, ['connecting', 'up', 'off:remote']);
  w.run(1e6);
  assert.deepEqual(take(), []);                                        // and silence
}
{
  const { w, l, from, take } = solo();                                 // closed from within ondata: DISC, and no answer with numbers of nothing after it
  l.connect();
  from(0x73, null, false);
  l.ondata = () => l.close();
  take();
  from(0x00, enc('bye'));
  w.run(5000);
  assert.deepEqual(take(), ['53c']);
  from(0x73, null, false);
  assert.equal(l.state, 'off');
}
{                                                                      // refused; nobody there; an impossible number
  let t = solo(); t.l.connect(); t.from(0x1F, null, false); assert.equal(t.states.at(-1), 'off:refused');
  t = solo(); t.l.connect(); t.w.run(3.6e6); assert.equal(t.states.at(-1), 'off:silent'); assert.equal(t.take().length, 9);
  t = solo(); t.l.connect(); t.from(0x73, null, false); t.take(); t.from(0xA1, null, false); assert.equal(t.states.at(-1), 'off:protocol'); assert.deepEqual(t.take(), ['53c']);
  t = solo(); t.l.connect(); t.from(0x73, null, false); t.l.write(enc('bye')); t.l.close(); t.take(); assert.equal(t.l.state, 'up');
  t.from(0x21, null, false); assert.deepEqual(t.take(), ['53c']); t.from(0x73, null, false); assert.equal(t.states.at(-1), 'off:user');
}

// ---- two of them on one channel
function talk(seed, loss, twice) {
  const w = new World(), r = random(seed), ends = {};
  let free = 0, frames = 0;
  const station = (me, peer) => {
    const s = { got: [], states: [] };
    let last = 0;
    const key = f => {                                                 // the radio: a free channel, then on the air
      const at = Math.max(w.now, free) + 100, len = airtime(f.length);
      free = at + len;
      frames++;
      for (let n = r() < loss ? 0 : r() < twice ? 2 : 1; n > 0; n--) w.set(() => ends[peer]?.hear(f), at + len - w.now + n * 50);
    };
    const send = f => {                                                // Bluetooth: up to 1.8 s, the order is kept
      last = Math.max(last + 1, w.now + r() * 1800);
      w.set(() => key(f), last - w.now);
    };
    s.l = new Link({ me, peer, clock: w, send, ondata: b => s.got.push(...b), onstate: (x, y) => s.states.push(y ? `${x}:${y}` : x) });
    s.hear = f => s.l.receive(parse(f));
    return ends[me] = s;
  };
  const a = station('OK1AAA', 'OK1BBB'), b = station('OK1BBB', 'OK1AAA');
  b.hear = f => { const p = parse(f); if (b.l.state === 'off' && p.type === 'SABM' && !b.states.length) b.l.state = 'connecting'; b.l.receive(p); };
  a.l.connect();
  for (let i = 0; i < 400 && a.l.state === 'connecting'; i++) w.run(1000);
  const wa = Array.from({ length: 30 }, (_, i) => `a line ${i} ${'.'.repeat(Math.floor(r() * 200))}\r`), wb = wa.map(x => x.replace('a', 'B'));
  let sa = '', sb = '';
  for (let i = 0; i < 30; i++) {
    if (a.l.write(enc(wa[i]))) sa += wa[i];
    if (b.l.write(enc(wb[i]))) sb += wb[i];
    w.run(r() * 20000);
  }
  for (let i = 0; i < 7200 && (a.l.waiting || b.l.waiting); i++) w.run(1000);
  const done = a.l.state === 'up' && b.l.state === 'up';
  const ga = dec(b.got), gb = dec(a.got), reset = [...a.states, ...b.states].some(x => x === 'up:reset');
  if (done && !reset) { assert.equal(ga, sa, `seed ${seed}`); assert.equal(gb, sb, `seed ${seed}`); }
  else { assert.ok(sa.startsWith(ga), `seed ${seed}: wrong text`); assert.ok(sb.startsWith(gb), `seed ${seed}: wrong text`); }
  if (done) { a.l.close(); w.run(3e5); assert.equal(a.l.state, 'off'); }
  return { done, frames, minutes: w.now / 60000 };
}
for (const [loss, twice, need] of [[0, 0, 1], [0.1, 0.1, 1], [0.25, 0.1, 0.95], [0.5, 0.1, 0]]) {
  const N = 150, x = Array.from({ length: N }, (_, i) => talk(i + 1, loss, twice)), ok = x.filter(t => t.done).length;
  console.log(`lost ${loss * 100} %, twice ${twice * 100} %: ${ok} of ${N} connections held to the end, ${Math.round(x.reduce((s, t) => s + t.frames, 0) / N)} frames each`);
  assert.ok(ok >= need * N);
}
console.log('PASS');
