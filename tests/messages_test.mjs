// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
import assert from 'node:assert/strict';
import { Messages, TRIES } from '../docs/messages.js';
import { read } from '../docs/aprs.js';
import { ack, frame, message, parse, text } from '../docs/packet.js';

const got = (info, from = 'OK1XYZ-9') => read(parse(frame({ from, to: 'APRS', info: typeof info === 'string' ? new TextEncoder().encode(info) : info })));
assert.equal(text(ack('ok1xyz-9', '12')), ':OK1XYZ-9 :ack12');
let s = new Messages(null, 0);
const me = 'ok1cdj-7';
let r = s.hear(got(message('OK1CDJ-7', 'zdar', 5)), me, 0);
assert.deepEqual([r.what, r.m.who, r.m.text, r.m.no], ['new', 'OK1XYZ-9', 'zdar', '5']);
assert.equal(s.hear(got(message('OK1CDJ-7', 'zdar', 5)), me, 5000).what, 'again');       // another digipeater, or our ack got lost
assert.equal(s.hear(got(message('OK1CDJ-7', 'zdar', 6)), me, 6000).what, 'new');
for (const [m, from, my] of [[message('OK1CDJ', 'x', 1), 'OK1XYZ-9', me], [message('OK1CDJ-7', 'x', 1), 'OK1CDJ-7', me], [message('OK1CDJ-7', 'x', 1), 'OK1XYZ-9', ''], ['>x', 'OK1XYZ-9', me]])
  assert.equal(s.hear(got(m, from), my, 0), null);
assert.deepEqual(s.threads(), [{ who: 'OK1XYZ-9', unread: 2 }]);
assert.ok(s.seen('ok1xyz-9') && !s.seen('ok1xyz-9'));

// no answer: four times, then silence
let m = s.write('ok1xyz-9', me, 'jak se vede', 101, 0), now = 0, n = 1;
assert.deepEqual(s.due(1e9), []);                 // not while the radio has it
for (; ; n++) {
  s.out(m, true, now);
  assert.deepEqual(s.due(now + 29e3), []);
  now += 120e3;
  if (!s.due(now).length) break;
}
assert.deepEqual([n, m.state], [TRIES, 'silent']);
assert.equal(s.hear(got(ack('OK1CDJ-7', '101')), me, now).what, 'answer');                // late, but it did come
assert.equal(m.state, 'acked');
assert.equal(s.hear(got(ack('OK1CDJ-7', '101')), me, now), null);
assert.equal(s.hear(got(ack('OK1CDJ-7', '999')), me, now), null);
// quicker than the word of the radio
m = s.write('OK1XYZ-9', me, 'a', 102, 0); s.hear(got(ack('OK1CDJ-7', '102')), me, 0); s.out(m, true, 0);
assert.deepEqual([m.state, s.due(1e9).length], ['acked', 0]);
// somebody else's ack, a refusal, an ack inside a message
m = s.write('OK1XYZ-9', me, 'b', 103, 0); s.out(m, true, 0);
assert.equal(s.hear(got(ack('OK1CDJ-7', '103'), 'OK2ABC'), me, 0), null);
s.hear(got(':OK1CDJ-7 :rej103'), me, 0);
assert.equal(m.state, 'rejected');
m = s.write('OK1XYZ-9', me, 'c', 'AB', 0); s.out(m, true, 0);
r = s.hear(got(':OK1CDJ-7 :dobre{7}AB'), me, 0);
assert.deepEqual([r.what, r.m.text, r.m.no, m.state], ['new', 'dobre', '7', 'acked']);
// only a whole acknowledgement is one
for (const x of ['rejoin us at 18', 'acknowledged, thanks']) assert.equal(s.hear(got(':OK1CDJ-7 :' + x), me, 0).what, 'new');
m = s.write('OK1XYZ-9', me, 'e', '105', 0); s.out(m, true, 0); s.hear(got(':OK1CDJ-7 :ack105}'), me, 0);
assert.equal(m.state, 'acked');
// not confirmed, but a digipeater repeated it
m = s.write('OK1XYZ-9', me, 'f', 106, 0); s.out(m, false, 0, 'no1'); assert.deepEqual([m.state, m.why], ['notSent', 'no1']); s.out(m, true, 0);
assert.equal(m.state, 'sent'); s.stop(m);
// key 0 not pressed: never again by itself. Neither after stop, a lost radio or a new start of the page
m = s.write('OK1XYZ-9', me, 'd', 104, 0); s.out(m, false, 0);
assert.deepEqual([m.state, s.due(1e9).length], ['notSent', 0]);
s.resend(m); s.out(m, true, 0); s.stop(m);
assert.equal(s.due(1e9).length, 0);
s.resend(m); s.out(m, true, 0);
const again = new Messages(s.save(), 1000);
assert.equal(again.due(1e9).length, 0);
assert.equal(again.all.length, s.all.length);
assert.equal(new Messages(s.save(), 8 * 24 * 3600e3).all.length, 0);
s.halt();
assert.equal(s.due(1e9).length, 0);
s.forget('OK1XYZ-9');
assert.equal(s.all.length, 0);
for (const bad of ['', 'x', '{}', '[1,null,{}]', undefined]) assert.equal(new Messages(bad).all.length, 0);
for (let i = 0; i < 400; i++) s.write('OK1A', me, 'x', i);
assert.equal(s.all.length, 300);
console.log('PASS');
