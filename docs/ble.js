// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// The KISS service of github.com/hessu/aprs-specs, BLE-KISS-API.md
import { Kiss, kiss } from './packet.js';

const id = n => `0000000${n}-ba2a-46c9-ae49-01b0961f68bb`;

export class Tnc {
  constructor({ onframe, ongone }) { this.onframe = onframe; this.ongone = ongone; this.dev = this.tx = null; this.q = Promise.resolve(); }

  async connect() {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [id(1)] }, { name: 'UV5R TNC' }], optionalServices: [id(1)] });
    const gone = () => {
      dev.removeEventListener('gattserverdisconnected', gone);
      if (this.dev === dev) { this.dev = this.tx = null; this.ongone(); }
    };
    dev.addEventListener('gattserverdisconnected', gone);
    this.dev = dev;
    try {
      const s = await (await dev.gatt.connect()).getPrimaryService(id(1));
      const rx = await s.getCharacteristic(id(3)), k = new Kiss();
      rx.addEventListener('characteristicvaluechanged', e => {
        const v = e.target.value;
        for (const f of k.feed(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))) this.onframe(f);
      });
      this.tx = await s.getCharacteristic(id(2));
      await rx.startNotifications();
    } catch (e) {
      this.dev = this.tx = null;
      dev.removeEventListener('gattserverdisconnected', gone);
      dev.gatt.disconnect();
      throw e;
    }
    return dev.name || 'UV5R TNC';
  }

  disconnect() { if (this.dev) this.dev.gatt.disconnect(); }

  // Pieces of 20 bytes, frames never mixed. Without an answer: the radio may skip events, and each answer would cost up to 1.8 s
  send(cmd, data) {
    const run = async () => {
      const b = kiss(cmd, data);
      for (let i = 0; i < b.length; i += 20) {
        if (!this.tx) throw new Error('not connected');
        await this.tx.writeValueWithoutResponse(b.slice(i, i + 20));
      }
    };
    const p = this.q.then(run);
    this.q = p.catch(() => {});
    return p;
  }
}
