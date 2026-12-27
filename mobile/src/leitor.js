// Lê QR code e código de barras de boleto fora da tela principal, para a câmera não travar.
// Procura no quadro inteiro, em qualquer lugar, tamanho e posição: a pessoa não precisa enquadrar.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { cinza, girar } from './pontos.js';

const pronto = (async () => { const r = await fetch('leitor.wasm'); if (!r.ok) throw new Error('leitor.wasm'); await prepareZXingModule({ overrides: { wasmBinary: await r.arrayBuffer() }, fireImmediately: true }); })();
pronto.catch(() => {});
let tela = null, bruto = null;

/** Os pontos do quadro. Direto da memória da câmera quando dá: passar pela tela de desenho é bem mais lento. */
async function pontos(quadro) {
  const f = quadro.format;
  if (/^(I420|NV12|RGB|BGR)/.test(f || '')) {
    const { width, height } = quadro.visibleRect, tam = quadro.allocationSize();
    if (bruto?.length !== tam) bruto = new Uint8Array(tam);
    const [plano] = await quadro.copyTo(bruto);
    return cinza(bruto, width, height, plano.offset, plano.stride, /^(I|N)/.test(f) ? 1 : 4);
  }
  const L = quadro.displayWidth || quadro.width, A = quadro.displayHeight || quadro.height;
  tela ||= new OffscreenCanvas(L, A).getContext('2d', { willReadFrequently: true });
  if (tela.canvas.width !== L || tela.canvas.height !== A) { tela.canvas.width = L; tela.canvas.height = A; }
  tela.drawImage(quadro, 0, 0, L, A);
  return tela.getImageData(0, 0, L, A);
}

self.onmessage = async ({ data: { id, quadro, formatos, giro } }) => {
  try {
    await pronto;
    let im = await pontos(quadro); if (giro) im = girar(im, giro);
    const achados = await readBarcodes(im, { formats: formatos, tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 4 });
    self.postMessage({ id, textos: achados.filter(x => x.isValid).map(x => x.text) });
  } catch (e) { self.postMessage({ id, erro: String(e?.message || e) }); }
  finally { quadro.close(); }
};
