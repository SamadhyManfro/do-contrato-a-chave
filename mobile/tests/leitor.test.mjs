// O leitor de códigos do celular, com imagens desenhadas aqui: fora do centro, pequenas, tortas e borradas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { cinza, girar } from '../src/pontos.js';

const qrcode = createRequire(import.meta.url)('../../node_modules/qrcode-generator');
await prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync(new URL('../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', import.meta.url)).buffer }, fireImmediately: true });
const ler = async (im) => (await readBarcodes(im, { formats: ['QRCode', 'ITF'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 4 })).filter(x => x.isValid).map(x => x.text);

const LARGO = ['00110', '10001', '01001', '11000', '00101', '10100', '01100', '00011', '10010', '01010'], BARRAS = '00193373700000001000500940144816060680935031';
const boleto = (() => { const f = [1, 1, 1, 1]; for (let i = 0; i < 44; i += 2) for (let k = 0; k < 5; k++) f.push(LARGO[BARRAS[i]][k] === '1' ? 3 : 1, LARGO[BARRAS[i + 1]][k] === '1' ? 3 : 1); return [...f, 3, 1, 1].flatMap((l, i) => Array(l).fill(i % 2 === 0)); })();
const TEXTO = 'DCC1.' + 'a1B2'.repeat(70), qr = (() => { const q = qrcode(0, 'L'); q.addData(TEXTO); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => q.isDark(y, x))); })();
/** tam: largura em pontos; x, y: centro (0 a 1); g: graus; borrao em pontos. */
function cena(tipo, { tam, x = .5, y = .5, g = 0, borrao = 0, luz = 1 }) {
  const L = 720, A = 1280, b = new Float32Array(L * A), c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180), alt = tipo === 'qr' ? tam : tam * .126, n = tipo === 'qr' ? qr.length : boleto.length;
  for (let j = 0; j < A; j++) for (let i = 0; i < L; i++) {
    const px = i + .5 - x * L, py = j + .5 - y * A, u = (px * c + py * s) / tam + .5, v = (py * c - px * s) / alt + .5, folga = tipo === 'qr' ? .08 : .3;
    b[j * L + i] = u < -.08 || u > 1.08 || v < -folga || v > 1 + folga ? 100 + 40 * Math.sin(i / 60) * Math.cos(j / 50) : u < 0 || u >= 1 || v < 0 || v >= 1 || !(tipo === 'qr' ? qr[Math.floor(v * n)][Math.floor(u * n)] : boleto[Math.floor(u * n)]) ? 225 : 30;
  }
  const data = new Uint8ClampedArray(L * A * 4).fill(255);
  for (let j = 0; j < A; j++) for (let i = 0; i < L; i++) { let t = 0, k = 0; for (let d = -borrao; d <= borrao; d++) if (i + d >= 0 && i + d < L) { t += b[j * L + i + d]; k++; } data.fill(t / k * luz, (j * L + i) * 4, (j * L + i) * 4 + 3); }
  return { data, width: L, height: A };
}
test('leitor: QR code em qualquer lugar da imagem, pequeno, torto, borrado e com pouca luz', async () => {
  for (const op of [{ tam: 600 }, { tam: 260, x: .25, y: .13 }, { tam: 300, y: .79, g: 33 }, { tam: 450, g: 180 }, { tam: 500, borrao: 2 }, { tam: 400, luz: .3 }]) assert.deepEqual(await ler(cena('qr', op)), [TEXTO], JSON.stringify(op));
});
test('leitor: código de barras deitado, em pé, de cabeça para baixo e fora do centro', async () => {
  for (const op of [{ tam: 660 }, { tam: 600, y: .1 }, { tam: 1100, g: 90 }, { tam: 1000, g: 270, x: .75 }, { tam: 660, g: 180 }, { tam: 1000, g: 90, borrao: 1, luz: .4 }]) assert.deepEqual(await ler(cena('boleto', op)), [BARRAS], JSON.stringify(op));
});
test('leitor: imagem sem código não inventa nada', async () => { assert.deepEqual(await ler(cena('qr', { tam: 1 })), []); });
test('leitor: boleto torto é lido depois de girar a imagem', async () => {
  for (const g of [8, -13, 18]) { const im = cena('boleto', { tam: 620, g }); let achou = null; for (const giro of [0, 5, -5, 10, -10, 15, -15, 20, -20]) achou ||= (await ler(giro ? girar(im, giro) : im)).find(x => x.length === 44); assert.equal(achou, BARRAS, `${g} graus`); }
});
test('leitor: pontos direto da memória da câmera, com sobra no fim de cada linha', () => {
  const b = new Uint8Array(2 + 5 * 2).map((_, i) => i * 10), im = cinza(b, 3, 2, 2, 5, 1); assert.deepEqual([...im.data].filter((_, i) => i % 4 === 0), [20, 30, 40, 70, 80, 90]); assert.equal(im.data[3], 255);
  assert.deepEqual([...cinza(new Uint8Array([1, 200, 3, 255, 4, 90, 6, 255]), 2, 1, 0, 8, 4).data], [200, 200, 200, 255, 90, 90, 90, 255]);
});