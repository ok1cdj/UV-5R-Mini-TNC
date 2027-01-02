// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// The page with a made-up radio and a BBS behind it that lose each sixth frame. page_e2e.py puts it in place of ui.js. #shot: stay as it is
// for a picture.
const errs = [];
addEventListener('error', e => errs.push(e.message));
addEventListener('unhandledrejection', e => errs.push(String(e.reason)));
addEventListener('securitypolicyviolation', e => errs.push('CSP ' + e.violatedDirective));
const [P, { Link }] = await Promise.all([import('./packet.js'), import('./link.js')]);
localStorage.clear();
localStorage.setItem('packet.lang', location.hash.includes('en') ? 'en' : 'cs');
if (location.hash.includes('kept')) {      // a browser that was here before
  const at = Date.now() - 60 * 864e5;
  for (const [k, v] of Object.entries({ here: JSON.stringify({ v: '50.08354, 14.42211', at, m: 12 }), path: 'WIDE1-1,WIDE2-1', from: 'OK1CDJ-7',
    stations: JSON.stringify([{ name: 'OK1OLD', from: 'OK1OLD', kind: 'station', n: 3, note: 'x', via: '', last: at, at: { lat: 49.835, lon: 14.17, sym: '/-' } }]) })) localStorage.setItem('packet.' + k, v);
}
const shot = location.hash.includes('shot');
const $ = i => document.getElementById(i), z = ms => new Promise(r => setTimeout(r, ms)), E = s => new TextEncoder().encode(s);
const rx = new EventTarget(), dev = new EventTarget(), k = new P.Kiss(), asked = [];
let on = false, sent = 5, n = 0, allow = false, line = '', longest = 0;
const lost = () => !shot && ++n % 6 === 0;
const note = b => { for (let i = 0; i < b.length; i += 20) { rx.value = new DataView(b.slice(i, i + 20).buffer); rx.dispatchEvent(new Event('characteristicvaluechanged')); } };
const hear = (from, to, path, info) => note(P.kiss(0, P.frame({ from, to, path, info: E(info) })));
rx.startNotifications = async () => {};
const HELLO = '[NODE] Ahoj, tady zkušební BBS. Žluťoučký kůň.\r\nB konec  H nápověda  L výpis zpráv\r>';
const LIST = '  12  OK1XYZ  27-12  Setkání v sobotu\r  11  OK2ABC  26-12  Nový digipeater na 144.800\r  10  OK1DEF  24-12  Veselé Vánoce\r>';
const bbs = new Link({ me: 'OK0NAG-1', peer: 'OK1CDJ', send: f => setTimeout(() => lost() || note(P.kiss(0, f)), 1500),
  onstate: s => s === 'up' && bbs.write(E(HELLO)),
  ondata: b => { line += new TextDecoder().decode(b); if (line.endsWith('\r')) { const t = line.trim(); line = ''; if (t === 'b') bbs.close(); else bbs.write(E(t === 'l' ? LIST : `<i>${t}</i> `.repeat(20) + '\r')); } } });
const air = f => { sent++; if (lost()) return; const p = P.parse(f); if (p.to !== 'OK0NAG-1') return; if (bbs.state === 'off' && p.type === 'SABM') bbs.state = 'connecting'; bbs.receive(p); };
const tx = { writeValueWithoutResponse: async b => { longest = Math.max(longest, b.length); for (const f of k.feed(b)) { if (f.cmd === 6) { if (f.data[0] === 73) asked.push(new TextDecoder().decode(f.data)); else if (v94 && f.data[0] >= 0xEA) { const to = f.data[0] === 0xEB ? 144.8e6 : new DataView(f.data.buffer).getUint32(1); if (!deaf && to !== hz) { hz = to; allow = false; } } else on = f.data[0] === 68; } else if (f.cmd) params.push([f.cmd, f.data[0]]); else if (v94) take(f.data); else if (allow) setTimeout(() => air(f.data), 1500); } } };
// the app from 0.94: it numbers the frames and tells what became of each; busy: they wait in it. broken: a write fails
const v94 = location.hash.includes('v94'), params = [], fates = [];
let hz = 144.8e6, deaf = false, busy = false, broken = false, why = 0;
const take = f => { const n = fates.push(allow ? 0 : 2) - 1; if (!allow) why = 1; else setTimeout(function go() { if (busy) return setTimeout(go, 500); fates[n] = 1; air(f); }, 1500); };
const write = tx.writeValueWithoutResponse; tx.writeValueWithoutResponse = async b => { if (broken) throw new Error('GATT'); return write(b); };
setInterval(() => on && note(P.kiss(6, E('D ' + [...Array(18).fill(1), sent, ...(v94 ? [0, 0, fates.length, fates.slice(-15).reduce((a, x) => a * 4 + x, 0), why, +allow, hz / 10, ...(location.hash.includes('wire') ? [1, 0, 1] : [])] : [])].join(' ')))), 2000);
dev.name = 'UV5R TNC';
dev.gatt = { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async u => u.startsWith('00000002') ? tx : rx }) }), disconnect: () => dev.dispatchEvent(new Event('gattserverdisconnected')) };
Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => dev } });
let place = null, asks = 0;
Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok, no) => { asks++; setTimeout(() => place ? ok({ coords: place }) : no({ code: 1 }), 300); } } });
const pick = v => { const r = document.querySelector(`[name=kind][value=${v}]`); r.checked = true; r.onchange(); };
await import('./ui.js');

const out = [], is = (what, ok, more = '') => out.push(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ': ' + more}`);
const screen = () => $('screen').textContent, lit = id => $('lamp-' + id).hasAttribute('data-on'), marks = () => [...document.querySelectorAll('#log .tx em')].map(e => e.textContent);
const end = () => { const pre = document.createElement('pre'); pre.id = 'result'; pre.textContent = out.join('\n') + '\nEND'; document.body.append(pre); };
if (location.hash.includes('kept')) {
  const s = $('stations').textContent;
  is('a station 60 days old, far from the place kept', s.includes('OK1OLD') && s.includes('před 60 dny') && s.includes('33 km JZ'), s);
  is('the place kept, asked for in one spot only', $('place').value === '50.08354, 14.42211' && $('here').hidden && $('locate').textContent === 'Zjistit znovu' && $('found').textContent.includes('±12 m') && !asks, $('found').textContent);
  is('the path kept, as a preset', $('pathpick').value === 'WIDE1-1,WIDE2-1' && $('pathrow').hidden, $('pathpick').value);
  is('build at the foot', /^build (nezveřejněná verze|[0-9a-f]{7,} · \d{4}-\d\d-\d\d \d\d:\d\d UTC)$/.test($('build').textContent), $('build').textContent);
  is('no errors', !errs.length, errs.join('; '));
  end();
} else if (location.hash.includes('wire')) {      // the app from 0.95 on its other input
  $('connect').click(); await z(3000);
  is('told that it listens to the wire', $('note').classList.contains('bad') && $('note').textContent.includes('A/B') && lit('bt'), $('note').textContent);
  is('no errors', !errs.length, errs.join('; '));
  end();
} else if (location.hash.includes('fate')) {      // what became of a packet, with the app 0.93 and with 0.94 (#fate-v94)
  const send = async (text, ms) => { $('text').value = text; $('send').click(); await z(ms); }, told = () => $('note').textContent;
  $('from').value = 'OK1CDJ-7'; $('text').value = 'x'; $('connect').click(); await z(3000);
  is('told what to do before transmitting', v94 ? told().includes('144.800') && told().includes('klávesou 0') : told().includes('VFO') && told().includes('zmáčkni 0'), told());
  is('the channel parameters of the page', params.join('|') === '1,30|2,63|3,10', params.join('|'));
  await send('prvni', 6000);
  is('refused: ' + (v94 ? 'told at once, and why' : 'not known yet'), v94 ? marks()[0] === 'nevysláno: zmáčkni na rádiu 0' : marks()[0] === 'čeká v rádiu', marks()[0]);
  if (!v94) await z(25000);
  is('the lamp off', !lit('tx') && !on);
  allow = true; await send('druhy', 7000);
  is('the next one transmitted, the first stays refused', marks()[0] === 'odvysíláno' && marks()[1].startsWith(v94 ? 'nevysláno' : 'nepotvrzeno: na rádiu musí být zdroj VFO'), marks().join('|'));
  sent = 0; await send('po hvezdicce', 7000);
  is('* on the radio: still seen', marks()[0] === 'odvysíláno', marks()[0]);
  is('the frequency only where the radio can', $('dial').hidden === !v94);
  if (v94) {
    const go = async v => { $('mhz').value = v; $('tune').requestSubmit(); await z(4000); };
    await go('999'); is('a wrong frequency', $('note').classList.contains('bad') && hz === 144.8e6, told());
    await go('145,825'); is('tuned, 0 needed there', hz === 145.825e6 && told().includes('145.825') && told().includes('klávesou 0') && !on, told());
    allow = true; await send('na iss', 7000); is('transmits there', marks()[0] === 'odvysíláno', marks()[0]);
    $('untune').click(); await z(4000); is('back', hz === 144.8e6 && told().includes('144.800') && $('mhz').value === '144.800' && !on, told() + $('mhz').value);
    const chips = () => [...$('presets').children].map(x => x.textContent), chip = n => $('presets').children[n].firstChild;
    is('presets', chips().join('|') === 'APRS EU144.800|APRS USA144.390|ISS145.825' && chip(0).getAttribute('aria-pressed') === 'true', chips().join('|'));
    chip(1).click(); await z(4000); is('a preset tunes', hz === 144.39e6 && chip(1).getAttribute('aria-pressed') === 'true' && chip(0).getAttribute('aria-pressed') === 'false' && $('mhz').value === '144.390', told());
    $('mhz').value = '433.5'; $('store').click(); $('fname').value = '<b>Moje</b>'; $('naming').requestSubmit();
    is('saved, not tuned', chips()[3] === '<b>Moje</b>433.500×' && $('naming').hidden && hz === 144.39e6 && JSON.parse(localStorage.getItem('packet.freqs'))[0].hz === 433.5e6, chips()[3]);
    chip(3).click(); await z(4000); is('the own one tunes', hz === 433.5e6, hz);
    $('store').click(); is('its name is offered', $('fname').value === '<b>Moje</b>'); $('fname').value = 'Doma'; $('naming').requestSubmit();
    is('renamed, not twice', chips().length === 4 && chips()[3] === 'Doma433.500×', chips().join('|'));
    $('presets').children[3].lastChild.click(); is('deleted', chips().length === 3 && localStorage.getItem('packet.freqs') === '[]');
    $('mhz').value = '1'; $('store').click(); is('a wrong one is not saved', $('naming').hidden && $('note').classList.contains('bad'));
    $('mhz').value = '433.5'; $('untune').click(); await z(4000); is('back from a preset', hz === 144.8e6 && told().includes('144.800') && !on, told());
    deaf = true; await go('433.5'); await z(16000); is('not confirmed: said', told().includes('nepotvrdilo') && !on, told()); deaf = false; allow = true;
    busy = true; await send('plny kanal', 60000);
    is('a busy channel: waits as long as the radio has it', marks()[0] === 'čeká v rádiu' && lit('tx'), marks()[0]);
    busy = false; await z(6000);
    is('and then transmitted', marks()[0] === 'odvysíláno' && !lit('tx'), marks()[0]);
  }
  // nobody answers and nothing was heard at all
  $('lme').value = 'ok1cdj'; $('lpeer').value = 'ok9xxx'; $('lgo').click(); await z(20000);
  is('nothing heard: not said at once', lit('bt') && !screen().includes('A/B'), screen()); await z(50000);
  is('said at the fourth call, once', screen().split('zmáčkni jednou A/B').length === 2, screen()); $('lgo').click(); await z(200); $('lgo').click(); await z(8000);
  // the connection's frames are not watched: they must not count for the next packet
  n = 0; $('lme').value = 'ok1cdj'; $('lpeer').value = 'ok0nag-1'; $('lgo').click(); await z(40000);
  is('connected', lit('con'), screen()); $('line').value = 'l'; $('lsend').click(); await z(40000); $('line').value = 'b'; $('lsend').click(); await z(60000);
  is('closed', !lit('con')); const rows = marks().length; allow = false; await send('odmitnuty', 9000);
  is('refused after a connection: not taken for transmitted', marks().length === rows + 1 && marks()[0] !== 'odvysíláno', marks()[0]); await z(30000);
  // a digipeater is better proof than the count
  allow = true; await send('zopakovany', 300);
  note(P.kiss(0, (() => { const f = P.frame({ from: 'OK1CDJ-7', to: $('to').value, path: ['OK0DBF-1'], info: E('>zopakovany') }); f[20] |= 0x80; return f; })())); await z(100);
  is('repeated by a digipeater: transmitted, before the count says so', marks()[0] === 'odvysíláno, zopakoval OK0DBF-1', marks()[0]); await z(8000);
  await send('dalsi', 7000); is('and the next one on its own', marks()[0] === 'odvysíláno', marks()[0]);
  // a half typed path does not stop a message
  $('path').value = 'WIDE1-1'; $('path').dispatchEvent(new Event('change')); pick('message'); $('msgto').value = 'OK1XYZ-9'; await send('ahoj', 8000);
  $('path').value = 'WIDE1-'; await z(33000);
  is('repeated with the path it had', $('log').querySelectorAll('.tx b')[0].textContent.endsWith(',WIDE1-1') && $('talk').textContent.includes('2× ze 4'), $('log').querySelector('.tx b').textContent + $('talk').textContent);
  $('path').value = ''; pick('status');
  broken = true; await send('chyba', 2000);
  is('a failed write: told, and the link ended', marks()[0] !== 'čeká v rádiu' && !lit('bt') && !lit('tx'), marks()[0]);
  is('no errors', !errs.length, errs.join('; '));
  end();
} else if (!location.hash.includes('idle')) {
  $('connect').click();
  await z(3000);
  if (shot) {
    allow = true;
    hear('OK1XYZ-9', 'APRS', ['WIDE1-1'], '!5005.12N/01425.33E>Na cestě do Prahy');
    await z(9000);
    hear('OK0BAF-2', 'APRS', [], '!4950.10N101410.20E#Digi Brdy');
    $('from').value = 'OK1CDJ-7'; $('text').value = 'Zkouška TNC v UV-5R Mini';
    $('send').click(); await z(9000);
    $('lme').value = 'OK1CDJ'; $('lpeer').value = 'OK0NAG-1'; $('lgo').click(); await z(20000);
    $('line').value = 'l'; $('lsend').click(); await z(17000);
    hear('OK2ABC-7', 'APRS', ['WIDE1-1'], '>QRV 145.500'); await z(400);
    const v = location.hash.match(/view-(\w+)/); if (v) $('tab-' + v[1]).click();
    if (location.hash.includes('map')) { hear('OK1MOB-9', 'APRS', ['WIDE1-1'], '!4958.10N/01404.20E>088/036/A=001234Mobil'); $('mapgo').click(); await z(1500); [...document.querySelectorAll('#map .mark')].at(-1).click(); await z(1500); }
    if (location.hash.includes('sure')) $('forget').click();
    if (location.hash.includes('talk')) { hear('OK1XYZ-9', 'APRS', [], ':OK1CDJ-7 :Ahoj, slyšíš mě?{5'); await z(300); pick('message'); $('msgto').value = 'OK1XYZ-9'; $('text').value = 'Ano, výborně'; $('send').click(); await z(5000); }
    if (location.hash.includes('ask')) { place = { latitude: 50.08354, longitude: 14.42211, accuracy: 12 }; $('locate').click(); await z(500); pick('message'); document.querySelector('[data-ask=svWeather]').click(); }
    if (location.hash.includes('pos')) { place = { latitude: 50.08354, longitude: 14.42211, accuracy: 12 }; pick('position'); $('text').value = 'Zkouška z UV-5R Mini'; $('locate').click(); await z(500); }
  } else {
    is('the radio connected', lit('bt') && $('start').hidden && !on, `diagnostics on ${on}`);
    hear('OK1XYZ', 'APRS', ['WIDE1-1'], '<b>x</b>');
    is('heard, no HTML in it', lit('rx') && $('log').textContent.includes('<b>x</b>') && !$('log').querySelector('p b'));
    hear('OK1MOB-9', 'APRS', [], '!4950.10N/01410.20E>088/036/A=001234<b>Brdy</b>'); hear('OK0BAF', 'APRS', [], ';RALLY    *092345z4950.10N/01410.20E/start'); await z(100);
    const st = () => [...document.querySelectorAll('#stations li')].map(x => x.textContent);
    is('stations heard, no HTML in them', st().length === 3 && st()[0].includes('RALLY objekt od OK0BAF') && st()[1].includes('67 km/h · 376 m · přímo') && st()[1].includes('<b>Brdy</b>') && st()[2].includes('poloha neznámá'), st().join('|'));
    $('place').value = '50.08354, 14.42211'; $('place').oninput();
    is('distance and direction', st()[1].includes('33 km JZ'), st()[1]); $('place').value = ''; $('place').oninput();
    is('no message to an object', document.querySelectorAll('#stations button').length === 2);
    is('no map before it is asked for', $('map').hidden && !performance.getEntriesByType('resource').some(r => /leaflet\.js|maptiles/.test(r.name)));
    $('tab-stations').click(); $('mapgo').click(); await z(2500);
    const mk = () => [...document.querySelectorAll('#map .mark')];
    is('the map with a station and an object', mk().map(m => m.textContent).sort().join() === 'OK1MOB-9,RALLY' && document.querySelectorAll('#map .leaflet-tile-loaded').length > 0 && !$('mapsays').textContent, mk().map(m => m.textContent).join());
    const pic = [...document.querySelectorAll('.symbol')].map(i => getComputedStyle(i)); await Promise.all([0, 1, 2].map(n => new Promise(r => { const i = new Image(); i.onload = i.onerror = () => { is('symbols ' + n, i.naturalWidth === 1024 && i.naturalHeight === 384); r(); }; i.src = `aprs-symbols-64-${n}.png`; })));
    is('APRS symbols in the list and on the map', pic.length === 5 && pic.every(c => c.backgroundImage.includes('aprs-symbols-64-') && c.width === '32px'), pic.map(c => c.backgroundImage + c.width).join());
    is('Mapy.com credited', !!document.querySelector('#map .mapy-logo img') && $('map').textContent.includes('© Seznam.cz'));
    mk().find(m => m.textContent.includes('MOB')).click(); await z(500);
    is('a bubble, no HTML in it', document.querySelector('.leaflet-popup-content')?.textContent.includes('<b>Brdy</b>') && !!document.querySelector('.leaflet-popup [data-call="OK1MOB-9"]'), document.querySelector('.leaflet-popup-content')?.textContent);
    hear('OK0BAF', 'APRS', [], ';RALLY    _092345z4950.10N/01410.20E/'); await z(200);
    is('an object taken back', mk().length === 1 && !$('stations').textContent.includes('RALLY'));
    document.querySelector('[data-call="OK1MOB-9"]').click();
    is('a message filled in, not sent', $('main').dataset.view === 'aprs' && $('msgto').value === 'OK1MOB-9' && !$('msgrow').hidden && !marks().length, $('msgto').value);
    const ask = k => { document.querySelector(`[data-ask=${k}]`).click(); return $('msgto').value + '|' + $('text').value; }, picked = () => $('text').value.slice($('text').selectionStart, $('text').selectionEnd);
    is('a service without a place: the locator is the user\'s', ask('svWeather') === 'MPAD|grid ' && $('note').classList.contains('bad') && $('text').selectionStart === 5, ask('svWeather'));
    is('and before the hours', ask('svForecast') === 'WXYO| 24' && $('text').selectionStart === 0, ask('svForecast'));
    $('place').value = '50.08354, 14.42211';
    is('the place as a locator', ask('svWeather') === 'MPAD|grid JO70fc' && !$('note').classList.contains('bad') && ask('svForecast') === 'WXYO|JO70fc 24', ask('svWeather') + ask('svForecast')); $('place').value = '';
    is('a town to type over', ask('svTown') === 'MPAD|Brno; cz' && picked() === 'Brno', picked());
    is('the other services', ['svStations', 'svAirport', 'svIss', 'svRepeaters', 'svWhere'].map(ask).join() === 'WXNOW|n 3,MPAD|metar,MPAD|vispass iss,REPEAT|n 3,MPAD|whereami');
    is('services fill in only', !marks().length && !$('services').hidden); pick('status'); is('services with messages only', $('services').hidden);
    $('text').value = '';
    const type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('change')); }, kept = k => localStorage.getItem('packet.' + k);
    type('from', 'ok1cdj-7'); type('lpeer', 'ok0nag-1'); type('msgto', 'ok1xyz-9');
    is('call signs kept when typed, mine for the terminal too', kept('from') === 'OK1CDJ-7' && $('lme').value === 'OK1CDJ-7' && kept('lme') === 'OK1CDJ-7' && kept('lpeer') === 'OK0NAG-1' && kept('msgto') === 'OK1XYZ-9', $('lme').value);
    type('from', 'x y'); is('not a call sign: not kept', kept('from') === 'OK1CDJ-7', kept('from'));
    const opts = id => [...$(id).options].map(o => o.value).join(); is('stations heard are offered', opts('mates').includes('OK1MOB-9') && !opts('mates').includes('RALLY'), opts('mates'));
    $('from').value = 'not a call'; $('send').click(); await z(50);
    is('a wrong call sign', $('note').classList.contains('bad'));
    $('from').value = 'ok1cdj-7'; $('text').value = 'test'; $('send').click(); await z(100);
    is('TX lamp', lit('tx')); await z(26000);
    is('key 0 not pressed: not confirmed', marks()[0].startsWith('nepotvrzeno'), marks()[0]);
    allow = true; $('four').click(); await z(7000);
    is('four transmitted', marks().slice(0, 4).every(m => m === 'odvysíláno'), marks().join());
    is('diagnostics off again, lamp too', !on && !lit('tx'));
    pick('position'); $('text').value = ''; $('send').click(); await z(50);
    is('no position, nothing sent', $('note').classList.contains('bad') && marks().length === 5 && !asks, $('note').textContent);
    $('locate').click(); await z(500);
    is('position not allowed', $('note').textContent.startsWith('Prohlížeč polohu nepovolil') && !$('locate').disabled, $('note').textContent);
    place = { latitude: 50.08354, longitude: 14.42211, accuracy: 12.3 }; $('locate').click(); await z(500);
    is('position shown, not sent yet', $('place').value === '50.08354, 14.42211' && $('found').textContent.includes('±12 m') && marks().length === 5, $('place').value);
    $('send').click(); await z(7000);
    is('position transmitted', marks().length === 6 && marks()[0] === 'odvysíláno' && $('log').firstChild.textContent.includes('!5005.01N/01425.33E['), $('log').firstChild.textContent);
    is('position kept for the next time', JSON.parse(kept('here')).v === '50.08354, 14.42211' && $('here').hidden, kept('here'));
    $('place').value = ''; $('place').oninput(); is('an emptied field forgets it', !kept('here') && !$('here').hidden, kept('here'));
    const way = v => { $('pathpick').value = v; $('pathpick').onchange(); };
    way('WIDE1-1'); is('a path from the presets', $('path').value === 'WIDE1-1' && kept('path') === 'WIDE1-1' && $('pathrow').hidden, $('path').value);
    way('x'); is('or typed', !$('pathrow').hidden); way('');
    const talk = () => [...document.querySelectorAll('#talk li')].map(x => x.textContent), N = () => marks().length;
    const say2 = async (from, s) => { for (let i = 0; i < 2; i++) { hear(from, 'APRS', [], s); await z(300); } };      // twice: the made-up air loses some
    let had = N(); $('tab-term').click(); await say2('OK1XYZ-9', ':OK1CDJ-7 :<b>zdar</b>{5');
    is('a message for me, unread, nothing sent by itself', $('unread').textContent === '1' && N() === had, $('unread').textContent + talk());
    $('tab-aprs').click(); pick('message'); $('threads').querySelector('button').click();
    is('the conversation, no HTML in it', $('unread').hidden && talk().length === 1 && talk()[0].includes('<b>zdar</b>'), talk().join('|'));
    document.querySelector('#talk button').click(); await z(6000);
    is('acknowledged by a button', $('log').querySelector('.tx p').textContent === ':OK1XYZ-9 :ack5' && talk()[0].includes('potvrzeno') && N() === had + 1, talk()[0]);
    $('text').value = 'jak se vede'; had = N(); $('send').click(); await z(6000);
    const sentNo = /\{(\d+)$/.exec($('log').querySelector('.tx p').textContent)[1];
    is('a message transmitted', N() === had + 1 && talk()[1].includes('odvysíláno 1× ze 4') && $('text').value === '', talk()[1]);
    for (let i = 0; i < 2; i++) note(P.kiss(0, (() => { const f = P.frame({ from: 'OK1CDJ-7', to: $('to').value, path: ['OK4MD-1', 'WIDE2-1'], info: E(':OK1XYZ-9 :jak se vede{' + sentNo) }); f[20] |= 0x80; return f; })()));
    await z(100);
    is('repeated by a digipeater', marks()[0] === 'odvysíláno, zopakoval OK4MD-1' && talk()[1].includes('zopakoval OK4MD-1'), marks()[0] + '|' + talk()[1]);
    await z(36000);
    is('no answer: transmitted again with the same number', N() === had + 2 && $('log').querySelector('.tx p').textContent.endsWith('{' + sentNo) && talk()[1].includes('2× ze 4'), talk()[1]);
    await say2('OK1XYZ-9', ':OK1CDJ-7 :ack' + sentNo); await z(200000);
    is('delivered, not repeated any more', N() === had + 2 && talk()[1].includes('doručeno'), talk()[1]);
    allow = false; $('text').value = 'ticho'; had = N(); $('send').click(); await z(100000);
    is('key 0 not pressed: not repeated', N() === had + 1 && talk()[2].includes('nepotvrzeno'), talk()[2]);
    allow = true; $('autoack').click(); had = N(); await say2('OK1XYZ-9', ':OK1CDJ-7 :samo{6'); await z(3000);
    is('not into the digipeaters', N() === had); await z(9000);
    is('acknowledged by itself when allowed, once', N() === had + 1 && $('log').querySelector('.tx p').textContent === ':OK1XYZ-9 :ack6', String(N() - had)); $('autoack').click(); pick('status');
    is('command buttons off without a connection', [...document.querySelectorAll('#keys [data-go]')].every(b => b.disabled));
    allow = false; $('lme').value = 'ok1cdj'; $('lpeer').value = 'ok0nag-1'; $('lgo').click(); await z(14000);
    is('told that the radio does not transmit', screen().includes('neodvysílalo'), screen());
    allow = true; await z(60000);
    is('connected to the BBS', lit('con') && screen().includes('Žluťoučký kůň.\nB konec'), screen());
    const key = c => [...document.querySelectorAll('#keys [data-go]')].find(b => b.dataset.go === c), said = () => [...$('screen').querySelectorAll('.mine')].map(x => x.textContent.trim());
    is('command buttons on with the connection', !key('L').disabled && !key('BYE').disabled && key('L').textContent === 'Nové zprávyL', key('L').textContent);
    key('SP ').click(); is('SP: filled in, not sent', $('line').value === 'SP ' && !said().length); $('line').value = '';
    key('INFO').click(); await z(40000); is('INFO: sent', said().join() === 'INFO' && screen().includes('<i>INFO</i>'), said().join());
    const own = (n, c, more) => { $('keyadd').click(); $('keyname').value = n; $('keytext').value = c; $('keymore').checked = more; $('keyform').requestSubmit(); };
    own('<b>Počasí</b>', 'WX', false); own('Čti', 'R', true);
    is('own commands kept, no HTML in them', kept('keys') === '[{"n":"<b>Počasí</b>","c":"WX","more":false},{"n":"Čti","c":"R ","more":true}]' && !$('keys').querySelector('b') && $('keyform').hidden && !key('WX').disabled, kept('keys'));
    key('WX').nextSibling.click(); is('one deleted', !key('WX') && JSON.parse(kept('keys')).length === 1, kept('keys'));
    $('line').value = '<b>q</b>'; $('lsend').click(); await z(90);
    is('STA lamp while it waits', lit('sta')); await z(90000);
    is('the answer whole, no HTML in it', screen().includes('<i><b>q</b></i> '.repeat(20)) && !$('screen').querySelector('b,i') && !lit('sta'), screen());
    let file = null, called = ''; const made = URL.createObjectURL, press = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = b => { file = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = function () { called = this.download; };
    for (let i = 0; i < 230; i++) { note(P.kiss(0, P.frame({ from: 'OK1LOG', to: 'APRS', info: E('>line ' + i + '\r') }))); }
    $('savelog').click(); URL.createObjectURL = made; HTMLAnchorElement.prototype.click = press;
    const saved = (await file.text()).trimEnd().split('\r\n');
    $('tab-mon').click(); await z(50);
    is('traffic in a window of its own size, 200 rows', $('log').children.length === 200 && $('log').scrollHeight > $('log').clientHeight && $('log').clientHeight < innerHeight, $('log').clientHeight + ' of ' + $('log').scrollHeight);
    $('tab-term').click();
    is('saved whole, also what the window dropped', /^tnc-\d{4}-\d\d-\d\d-\d{6}\.txt$/.test(called) && saved.length > 230 && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d RX OK1XYZ>APRS,WIDE1-1:<b>x<\/b>$/.test(saved[0]) && saved.at(-1).endsWith('OK1LOG>APRS:>line 229<0D>') && saved.some(x => x.includes(' TX ') && x.endsWith('[odvysíláno]')), called + ' ' + saved[0] + ' ' + saved.at(-1));
    $('language').click();
    is('English', $('lgo').textContent === 'End the connection' && document.documentElement.lang === 'en'); $('language').click();
    is('stations used are offered', opts('nodes') === 'OK0NAG-1' && opts('mates').startsWith('OK1XYZ-9'), opts('nodes') + '|' + opts('mates'));
    $('line').value = 'b'; $('lsend').click(); await z(90000);
    is('the BBS closed it', !lit('con') && screen().trim().endsWith('Stanice spojení ukončila.'), screen());
    is('the link left as it is', !asked.length, asked.join());
    $('lgo').click(); await z(30000); $('connect').click(); await z(200);
    is('something was heard: no word about A/B', !screen().includes('A/B'));
    is('the radio gone', !lit('bt') && !lit('con') && screen().trim().endsWith('spojení je pryč.'), screen());
    is('pieces of 20 bytes', longest === 20, String(longest));
    is('no errors', !errs.length, errs.join('; '));
    $('wipe').click(); await z(50); $('sureno').click(); await z(50); is('no: the terminal stays', screen().length > 0);
    $('wipe').click(); await z(50); $('sureyes').click(); await z(50); is('the terminal cleared, its button gone, the traffic stays', !screen() && getComputedStyle($('wipe')).display === 'none' && $('log').children.length > 0);
    $('tab-stations').click(); $('forget').click(); await z(50);
    is('asked before stations are deleted', $('sure').open && $('surewhat').textContent.includes('všechny stanice') && st().length > 0, $('surewhat').textContent);
    $('sureno').click(); await z(50); is('no: they stay', !$('sure').open && st().length > 0);
    $('forget').click(); await z(50); $('sureyes').click(); await z(50); is('yes: gone, also from the browser', !st().length && kept('stations') === '[]', st().join());
    $('clear').click(); await z(50); $('sure').close(); await z(50); is('Esc: the traffic stays', $('log').children.length > 0);
    $('clear').click(); await z(50); $('sureyes').click(); await z(50); is('the traffic deleted', !$('log').children.length && $('savelog').disabled);
    is('no errors after that', !errs.length, errs.join('; '));
    end();
  }
}
