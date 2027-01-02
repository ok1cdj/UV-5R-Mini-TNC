// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// An AX.25 2.0 connection to one station, modulo 8. No browser, no radio: frames go out through send(), come in through receive(), and the
// timers are given, so that tests/link_test.mjs can run it on a made-up channel in made-up time.
import { frame, parseCall } from './packet.js';

const PACLEN = 128;                  // bytes of text in a frame: about a second on the air
const WINDOW = 2;                    // frames under way without an answer; the radio holds six (four up to 0.94), an answer needs room too
const RETRIES = 8;
const ACK_WAIT = 600;                // ms for another frame, or for text of ours, before an answer goes out alone
const ANSWER = 8000;                 // ms for the other side to answer, over the time on the air: Bluetooth, a busy channel, its own wait

const RR = 0x01, RNR = 0x05, REJ = 0x09, SABM = 0x2F, DISC = 0x43, UA = 0x63, PF = 0x10;
const CLOCK = { set: (f, ms) => setTimeout(f, ms), clear: t => clearTimeout(t) };
const name = t => { const c = parseCall(t); if (!c) throw new Error(`not a call sign: ${t}`); return c.call + (c.ssid ? `-${c.ssid}` : ''); };
const back = (a, b) => a - b & 7;    // from b on to a

export const airtime = bytes => 400 + (bytes + 4) * 8 * 1.05 / 1.2;   // ms at 1200 Bd, with the flags before it

export class Link {
  // state: 'off', 'connecting', 'up', 'closing'. onstate(state, why): why is one of
  // 'user', 'refused', 'silent', 'remote', 'reset', 'protocol', or what abort() was given
  constructor({ me, peer, path = [], send, onstate = () => {}, ondata = () => {}, clock = CLOCK }) {
    Object.assign(this, { me: name(me), peer: name(peer), path: path.map(name), out: send, onstate, ondata, clock });
    this.state = 'off';
    this.t1 = this.t2 = null;
    this.clear();
  }

  clear() {
    this.stop('t1');
    this.stop('t2');
    this.buf = [];                   // buf[0] is the frame numbered va; the first (vs - va) are under way
    this.va = this.vs = this.top = this.vr = 0;   // top: the furthest vs ever was, as frames are sent again from va
    this.tries = 0;
    this.busy = this.polling = this.rejected = this.finish = false;
  }

  get waiting() { return this.buf.length; }

  go(state, why) { this.state = state; this.onstate(state, why); }

  start(t, f, ms) { this.stop(t); this[t] = this.clock.set(() => { this[t] = null; f(); }, ms); }
  stop(t) { if (this[t] !== null) { this.clock.clear(this[t]); this[t] = null; } }

  tx(ctl, command, info = null) { this.out(frame({ to: this.peer, from: this.me, path: this.path, ctl, info, command })); }

  await_answer(bytes = 0) {
    const hops = 1 + this.path.length;
    this.start('t1', () => this.late(), (ANSWER + hops * (airtime(bytes) + airtime(20))) * (1 + this.tries / 2));
  }

  // ---- what the user does
  connect() {
    if (this.state !== 'off') return;
    this.clear();
    this.go('connecting');
    this.tx(SABM | PF, true);
    this.await_answer();
  }

  write(bytes) {
    if (this.state !== 'up' || this.finish) return false;
    for (let i = 0; i < bytes.length; i += PACLEN) this.buf.push(Uint8Array.from(bytes.slice(i, i + PACLEN)));
    this.pump();
    return true;
  }

  // What was written goes out first; a second call doesn't wait for it
  close() {
    if (this.state === 'up' && this.buf.length && !this.finish) { this.finish = true; return; }
    if (this.state === 'off') return;
    if (this.state === 'closing') return this.end('user');
    this.clear();
    this.go('closing', 'user');
    this.tx(DISC | PF, true);
    this.await_answer();
  }

  abort(why) { if (this.state !== 'off') this.end(why); }

  end(why) { this.clear(); this.go('off', why); }

  // ---- timers
  late() {
    if (++this.tries > (this.state === 'closing' ? 3 : RETRIES)) return this.end(this.state === 'closing' ? 'user' : 'silent');
    if (this.state === 'connecting') this.tx(SABM | PF, true);
    else if (this.state === 'closing') this.tx(DISC | PF, true);
    else {                           // ask how far the other side got: it tells, and only what is missing goes again
      this.polling = true;
      this.stop('t2');
      this.tx(RR | PF | this.vr << 5, true);
    }
    this.await_answer();
  }

  ack(final = false) {
    this.stop('t2');
    this.tx(RR | (final ? PF : 0) | this.vr << 5, false);
  }

  // ---- frames
  pump() {
    if (this.state !== 'up' || this.polling || this.busy) return;
    let sent = 0;
    for (let n; (n = back(this.vs, this.va)) < WINDOW && n < this.buf.length;) {
      const b = this.buf[n];
      this.tx(this.vs << 1 | this.vr << 5, true, b);
      this.vs = this.vs + 1 & 7;
      if (back(this.vs, this.va) > back(this.top, this.va)) this.top = this.vs;
      sent += b.length + 20;
    }
    if (sent) {
      this.stop('t2');               // the text carried the answer
      this.await_answer(sent);
    }
  }

  // nr: the other side has all up to it. False if that can't be
  heard(nr) {
    const n = back(nr, this.va);
    if (n > back(this.top, this.va)) return false;
    if (n > back(this.vs, this.va)) this.vs = nr;
    if (n) {
      this.buf.splice(0, n);
      this.va = nr;
      this.tries = 0;
    }
    if (this.va === this.vs && !this.polling && !this.busy) this.stop('t1');
    else if (n) this.await_answer();
    return true;
  }

  receive(p) {
    if (this.state === 'off' || p.from !== this.peer || p.to !== this.me || p.path.some(d => !d.endsWith('*'))) return false;
    if (p.type === 'SABM') {
      if (this.state === 'closing') { this.tx(0x0F | (p.pf ? PF : 0), false); return true; }
      const reset = this.state === 'up' && (this.top || this.vr || this.buf.length);
      const buf = this.state === 'up' ? [] : this.buf;
      this.clear();
      this.buf = buf;
      this.tx(UA | (p.pf ? PF : 0), false);
      if (this.state !== 'up' || reset) this.go('up', reset ? 'reset' : undefined);
    } else if (p.type === 'DISC') {
      this.tx(UA | (p.pf ? PF : 0), false);
      this.end(this.state === 'closing' ? 'user' : 'remote');
    } else if (p.type === 'DM') {
      this.end({ connecting: 'refused', closing: 'user', up: 'remote' }[this.state]);
    } else if (p.type === 'UA') {
      if (this.state === 'connecting') { this.clear(); this.go('up'); }
      else if (this.state === 'closing') this.end('user');
    } else if (this.state !== 'up') return true;
    else if (p.type === 'FRMR' || (p.nr !== undefined && !this.heard(p.nr))) {
      this.tx(DISC | PF, true);
      this.end('protocol');
    } else if (p.type === 'I') this.text(p);
    else if (p.type === 'RR' || p.type === 'RNR' || p.type === 'REJ') this.supervisory(p);
    if (this.state === 'up') {
      this.pump();
      if (this.finish && !this.buf.length) this.close();
    }
    return true;
  }

  text(p) {
    if (p.ns === this.vr) {
      this.vr = this.vr + 1 & 7;
      this.rejected = false;
      if (p.info) this.ondata(p.info);
      if (this.state !== 'up') return;                         // closed by what it said
      if (p.pf) this.ack(true);
      else this.start('t2', () => this.ack(), ACK_WAIT);
    } else if (!this.rejected && back(p.ns, this.vr) < 4) {   // one before it is missing: say so once
      this.rejected = true;
      this.stop('t2');
      this.tx(REJ | (p.pf ? PF : 0) | this.vr << 5, false);
    } else if (p.pf) this.ack(true);
    else this.start('t2', () => this.ack(), ACK_WAIT);         // had it already: the answer got lost
  }

  supervisory(p) {
    this.busy = p.type === 'RNR';
    if (p.command && p.pf) {
      this.rejected = false;       // what is missing comes again now; lost once more, it is said once more, or the other side waits for its timer
      this.ack(true);
    }
    if (!p.command && p.pf && this.polling) {
      this.polling = false;
      this.vs = this.va;
      this.tries = 0;
    } else if (p.type === 'REJ' && !this.polling) this.vs = this.va;
    if (this.busy) this.await_answer();                        // ask again later
    else if (this.va === this.vs && !this.polling) this.stop('t1');
  }
}
