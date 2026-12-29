// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// The map of the stations heard, from Mapy.com. ui.js takes this file and Leaflet only when somebody opens the map: until then nothing
// is asked of Mapy.com. Its terms: the logo and the copyright stay in sight, tiles are not stored (sw.js leaves other sites alone).
import * as L from './leaflet.js';
import { sign } from './aprs.js';
import { KEY } from './mapkey.js';

const MAPY = 'https://api.mapy.com/';

const Logo = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() {
    const a = L.DomUtil.create('a', 'mapy-logo'), i = L.DomUtil.create('img', '', a);
    Object.assign(a, { href: 'https://mapy.com/', target: '_blank', rel: 'noopener' });
    Object.assign(i, { src: MAPY + 'img/api/logo.svg', alt: 'Mapy.com', width: 100, height: 28 });
    L.DomEvent.disableClickPropagation(a);
    return a;
  },
});

// about(e): what the bubble of a station holds, an element. ontiles(ok): the map comes, or does not
export function createMap(box, { about, ontiles }) {
  const map = L.map(box, { center: [49.8, 15.5], zoom: 7, minZoom: 3, maxZoom: 17, worldCopyJump: true, attributionControl: false });
  L.control.attribution({ prefix: '<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>' })
    .addAttribution('<a href="https://api.mapy.com/copyright" target="_blank" rel="noopener">© Seznam.cz a.s. a další</a>').addTo(map);
  new Logo().addTo(map);
  L.tileLayer(`${MAPY}v1/maptiles/outdoor/256/{z}/{x}/{y}?apikey=${encodeURIComponent(KEY)}`, { minZoom: 3, maxZoom: 17, referrerPolicy: 'strict-origin-when-cross-origin' })
    .on('tileload', () => ontiles(true)).on('tileerror', () => ontiles(false)).addTo(map);
  new ResizeObserver(() => map.invalidateSize()).observe(box);

  const marks = new Map();
  let me = null, fitted = false;
  return {
    show(list, here) {
      const l = list.filter(e => e.at), names = new Set(l.map(e => e.name));
      for (const [n, m] of marks) if (!names.has(n)) { m.remove(); marks.delete(n); }
      for (const e of l) {
        let m = marks.get(e.name);
        if (!m) {
          m = L.marker([e.at.lat, e.at.lon], { title: e.name, alt: e.name });
          m.bindPopup(() => about(m.heard));
          marks.set(e.name, m);
        }
        m.heard = e;
        if (m.sym !== e.at.sym) {
          const d = document.createElement('div'), i = document.createElement('i'), b = document.createElement('b');
          i.textContent = sign(m.sym = e.at.sym);
          b.textContent = e.name;
          d.append(i, b);
          m.setIcon(L.divIcon({ className: 'mark', html: d, iconSize: null }));
        }
        m.setLatLng([e.at.lat, e.at.lon]).addTo(map);
      }
      me?.remove();
      me = here && L.circleMarker([here.lat, here.lon], { radius: 7, className: 'me', interactive: false }).addTo(map);
      const all = [...l.map(e => [e.at.lat, e.at.lon]), ...(here ? [[here.lat, here.lon]] : [])];
      if (!fitted && all.length) { map.fitBounds(all, { padding: [50, 50], maxZoom: 12, animate: false }); fitted = true; }   // once: then it is the user's
    },
    close() { map.closePopup(); },
  };
}
