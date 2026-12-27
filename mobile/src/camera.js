// Câmera dentro da moldura do app: foto de documentos e leitura do QR code que liga ao computador.
import jsQR from 'jsqr';

/** Abre a câmera de trás dentro de `caixa`. Devolve { foto, lerQR, fechar }. */
export async function abrirCamera(caixa) {
  let fluxo;
  try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } }); }
  catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'Sem permissão para a câmera. Libere nas configurações do celular, em Apps' : e.name === 'NotFoundError' ? 'Este aparelho não tem câmera' : 'Não foi possível abrir a câmera. Outro app pode estar usando'); }
  const video = Object.assign(document.createElement('video'), { srcObject: fluxo, playsInline: true, muted: true, autoplay: true });
  caixa.append(video);
  let aberta = true;
  const fechar = () => { aberta = false; fluxo.getTracks().forEach(t => t.stop()); video.remove(); };
  try { await video.play(); } catch { /* o autoplay cuida disso */ }
  /** Só a parte que aparece na moldura, na resolução da câmera. */
  const recorte = (max) => {
    const { videoWidth: L, videoHeight: A } = video; if (!L) return null;
    const prop = caixa.clientWidth / caixa.clientHeight, l = Math.min(L, A * prop), a = l / prop, k = Math.min(1, max / Math.max(l, a));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(l * k), height: Math.round(a * k) }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, (L - l) / 2, (A - a) / 2, l, a, 0, 0, c.width, c.height);
    return { c, g };
  };
  return {
    fechar,
    foto: () => new Promise((ok, falha) => { const r = recorte(2560); if (!r) return falha(new Error('A câmera ainda está abrindo')); r.c.toBlob(b => b ? ok(b) : falha(new Error('Não foi possível tirar a foto')), 'image/jpeg', .86); }),
    lerQR: (aoAchar) => { const olhar = () => { if (!aberta) return; const r = recorte(720), d = r?.g.getImageData(0, 0, r.c.width, r.c.height), q = d && jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' }); if (q?.data && aoAchar(q.data) !== false) return; setTimeout(olhar, 180); }; olhar(); },
  };
}
