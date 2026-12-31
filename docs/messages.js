// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// APRS messages: who wrote what, which were acknowledged, and when to send one again. Nothing here touches the browser or the radio:
// tests/messages_test.mjs.
export const AGAIN = [30e3, 60e3, 120e3];         // ms without an answer after each transmission; then one more wait and it gives up
export const TRIES = AGAIN.length + 1;
const KEEP = 7 * 24 * 3600e3, MOST = 300, SAME = 3600e3, COPY = 60e3;

export class Messages {
  constructor(saved, now = Date.now()) {
    let l = [];
    try { l = JSON.parse(saved) ?? []; } catch { /* nothing kept yet, or not ours */ }
    this.all = (Array.isArray(l) ? l : []).filter(m => typeof m?.who === 'string' && typeof m.text === 'string' && now - m.at < KEEP);
    this.halt();                                 // nothing goes out by itself after the page is opened again
  }
  // r: from aprs.js read(). -> { what: 'new' | 'again' | 'answer', m }, or null when it is not for me
  hear(r, me, now = Date.now()) {
    const x = r?.message;
    me = me.trim().toUpperCase();
    if (!x || !me || x.to !== me || r.from === me) return null;
    const a = /^(ack|rej)([A-Za-z0-9]{1,5})(?:\}[A-Za-z0-9]{0,2})?\s*$/.exec(x.text);     // the whole of it: "rejoin us" is a message
    if (a && !x.no) return this.answer(r.from, me, a[2], a[1] === 'ack' ? 'acked' : 'rejected');
    if (x.ack) this.answer(r.from, me, x.ack, 'acked');       // an answer that came with a message
    const old = this.all.find(m => !m.mine && m.who === r.from && m.me === me && m.no === x.no && m.text === x.text && now - m.at < (x.no ? SAME : COPY));
    if (old) return { what: 'again', m: old };
    return { what: 'new', m: this.add({ who: r.from, me, mine: false, text: x.text, no: x.no, at: now, read: false, acked: false }) };
  }
  answer(who, me, no, state) {
    const m = this.all.findLast(m => m.mine && m.who === who && m.me === me && m.no === no);
    if (!m || m.state === 'acked') return null;
    Object.assign(m, { state, next: null });
    return { what: 'answer', m };
  }
  add(m) {
    this.all.push(m);
    if (this.all.length > MOST) this.all.shift();
    return m;
  }
  write(who, me, text, no, now = Date.now()) {
    return this.add({ who: who.trim().toUpperCase(), me: me.trim().toUpperCase(), mine: true, text, no: String(no), at: now, state: 'waits', tries: 1, next: null });
  }
  // The radio transmitted it, or did not (why: a key of texts.js). An answer may have been quicker; a digipeater may prove a lost one sent
  out(m, ok, now = Date.now(), why = '') {
    if (m.state !== 'waits' && !(ok && m.state === 'notSent')) return;
    m.state = ok ? 'sent' : 'notSent';
    m.why = why;
    m.next = ok ? now + (AGAIN[m.tries - 1] ?? AGAIN[0]) : null;
  }
  // The ones to transmit once more now
  due(now = Date.now()) {
    const l = this.all.filter(m => m.mine && m.state === 'sent' && m.next !== null && m.next <= now);
    for (const m of l) {
      m.next = null;
      if (m.tries < TRIES) { m.tries++; m.state = 'waits'; } else m.state = 'silent';
    }
    return l.filter(m => m.state === 'waits');
  }
  stop(m) { if (m.mine && ['waits', 'sent'].includes(m.state)) Object.assign(m, { state: 'silent', next: null }); }
  halt() { for (const m of this.all) this.stop(m); }
  resend(m) { Object.assign(m, { state: 'waits', tries: 1, next: null }); }
  talk(who) { return this.all.filter(m => m.who === who.trim().toUpperCase()); }
  seen(who) { let n = 0; for (const m of this.talk(who)) if (!m.mine && !m.read) { m.read = true; n++; } return n > 0; }
  threads() {                                    // [{ who, unread }], the last one first
    const t = new Map();
    for (const m of this.all) {
      const n = (t.get(m.who) ?? 0) + (!m.mine && !m.read ? 1 : 0);
      t.delete(m.who);
      t.set(m.who, n);
    }
    return [...t].map(([who, unread]) => ({ who, unread })).reverse();
  }
  forget(who) { this.all = this.all.filter(m => m.who !== who.trim().toUpperCase()); }
  save() { return JSON.stringify(this.all); }
}
