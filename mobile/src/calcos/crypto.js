// Faz o papel do "crypto" do Node: SHA-256 imediato (o do navegador só responde depois) e números aleatórios do aparelho.
const K = [], H0 = [];
{ let n = 2; const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  while (K.length < 64) { let primo = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { primo = false; break; } if (primo) { if (H0.length < 8) H0.push(frac(Math.pow(n, 1 / 2))); K.push(frac(Math.pow(n, 1 / 3))); } n++; } }
export function sha256(bytes) {
  const h = Int32Array.from(H0), w = new Int32Array(64), tam = bytes.length, total = ((tam + 9 + 63) >> 6) << 6, fim = new Uint8Array(total - (tam & ~63));
  fim.set(bytes.subarray(tam & ~63)); fim[tam & 63] = 0x80;
  const v = new DataView(fim.buffer); v.setUint32(fim.length - 8, Math.floor(tam / 536870912)); v.setUint32(fim.length - 4, (tam << 3) >>> 0);
  const bloco = (b, o) => {
    for (let i = 0; i < 16; i++) w[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3];
    for (let i = 16; i < 64; i++) { const x = w[i - 15], y = w[i - 2]; w[i] = (w[i - 16] + w[i - 7] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3)) + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10))) | 0; }
    let [a, c, d, e, f, g, j, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + ((f >>> 6 | f << 26) ^ (f >>> 11 | f << 21) ^ (f >>> 25 | f << 7)) + ((f & g) ^ (~f & j)) + K[i] + w[i]) | 0, t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
      k = j; j = g; g = f; f = (e + t1) | 0; e = d; d = c; c = a; a = (t1 + t2) | 0;
    }
    [a, c, d, e, f, g, j, k].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  };
  for (let o = 0; o + 64 <= tam; o += 64) bloco(bytes, o);
  for (let o = 0; o < fim.length; o += 64) bloco(fim, o);
  return [...h].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export const createHash = () => { let t = ''; const o = { update(x) { t += x; return o; }, digest: () => sha256(new TextEncoder().encode(t)) }; return o; };
export const randomBytes = (n) => { const b = crypto.getRandomValues(new Uint8Array(n)); return { toString: () => [...b].map(x => x.toString(16).padStart(2, '0')).join('') }; };
export default { createHash, randomBytes };
