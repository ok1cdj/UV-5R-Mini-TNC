// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// The APRS symbols, drawn by OH7LZB: http://github.com/hessu/aprs-symbols/ (aprs-symbols-license.txt). Three pictures of 16 x 6 symbols
// from ! on: 0 the primary table, 1 the secondary one, 2 the letters and digits that lie over it.

// sym: table and code as they come in a packet. Pictures from the top one down: [picture, column, row]
export function symbol(sym) {
  if (!/^[\x21-\x7E]{2}$/.test(sym ?? '')) sym = '\\.';      // no position, no symbol: the set's own question mark
  const at = (n, c) => [n, (c.charCodeAt(0) - 33) % 16, Math.floor((c.charCodeAt(0) - 33) / 16)];
  return sym[0] === '/' ? [at(0, sym[1])] : [...(/[0-9A-Z]/.test(sym[0]) ? [at(2, sym[0])] : []), at(1, sym[1])];
}

export function icon(sym) {
  const i = document.createElement('i'), l = symbol(sym);
  i.className = 'symbol';
  i.setAttribute('aria-hidden', 'true');
  i.style.backgroundImage = l.map(([n]) => `url("aprs-symbols-64-${n}.png")`).join();
  i.style.backgroundPosition = l.map(([, x, y]) => `${x / 15 * 100}% ${y / 5 * 100}%`).join();
  return i;
}
