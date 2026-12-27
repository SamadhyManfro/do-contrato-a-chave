// Câmera dentro da moldura do app: foto de documentos e leitura de QR code e de código de barras (leitor.js).

let leitor = null, pedido = 0;
/** Deixa o leitor carregado antes de a câmera abrir. */
export function prepararLeitor() { return leitor ||= new Worker('leitor.js'); }
export function soltarLeitor() { leitor?.terminate(); leitor = null; }
function procurar(quadro, formatos, giro) {
  const w = prepararLeitor(), id = ++pedido;
  return new Promise((ok, falha) => {
    const fim = (fn) => (e) => { if (e.data && e.data.id !== id) return; w.removeEventListener('message', chegou); w.removeEventListener('error', quebrou); fn(e); };
    const chegou = fim(({ data }) => data.erro ? falha(new Error(data.erro)) : ok(data.textos)), quebrou = fim(() => falha(new Error('leitor')));
    w.addEventListener('message', chegou); w.addEventListener('error', quebrou);
    w.postMessage({ id, quadro, formatos, giro }, [quadro]);
  });
}
const umQuadro = async (video) => { try { return new VideoFrame(video); } catch { return createImageBitmap(video); } };
const GIROS = [0, 5, -5, 0, 10, -10, 0, 15, -15, 0, 20, -20]; // o código de barras torto não cruza uma linha reta da imagem; o QR code não precisa disto

/** Abre a câmera de trás dentro de `caixa`. `uso`: 'foto', 'qr' ou 'pagamento'. */
export async function abrirCamera(caixa, uso = 'foto') {
  // para ler, uma imagem menor chega mais rápido; as barras do boleto são finas e pedem um pouco mais
  const [width, height] = { foto: [2560, 1920], qr: [1920, 1080], pagamento: [2560, 1440] }[uso];
  let fluxo;
  try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: width }, height: { ideal: height } } }); }
  catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'Sem permissão para a câmera. Libere nas configurações do celular, em Apps' : e.name === 'NotFoundError' ? 'Este aparelho não tem câmera' : 'Não foi possível abrir a câmera. Outro app pode estar usando'); }
  const video = Object.assign(document.createElement('video'), { srcObject: fluxo, playsInline: true, muted: true, autoplay: true }), faixa = fluxo.getVideoTracks()[0];
  caixa.append(video);
  let aberta = true;
  const fechar = () => { aberta = false; fluxo.getTracks().forEach(t => t.stop()); video.remove(); };
  try { await video.play(); } catch { /* o autoplay cuida disso */ }
  const pode = faixa.getCapabilities?.() || {}, ajustar = (x) => faixa.applyConstraints({ advanced: [x] });
  if (pode.focusMode?.includes('continuous')) ajustar({ focusMode: 'continuous' }).catch(() => {});
  /** Só a parte que aparece na moldura, na resolução da câmera. */
  const recorte = (max) => {
    const { videoWidth: L, videoHeight: A } = video; if (!L) return null;
    const prop = caixa.clientWidth / caixa.clientHeight, l = Math.min(L, A * prop), a = l / prop, k = Math.min(1, max / Math.max(l, a));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(l * k), height: Math.round(a * k) });
    c.getContext('2d').drawImage(video, (L - l) / 2, (A - a) / 2, l, a, 0, 0, c.width, c.height);
    return c;
  };
  const novoQuadro = () => new Promise(ok => { video.requestVideoFrameCallback?.(ok); setTimeout(ok, 250); }); // com a câmera parada, a leitura continua
  return {
    fechar,
    /** Lanterna, só nos aparelhos que deixam. */
    luz: pode.torch ? (acesa) => ajustar({ torch: acesa }) : null,
    foto: () => new Promise((ok, falha) => { const c = recorte(2560); if (!c) return falha(new Error('A câmera ainda está abrindo')); c.toBlob(b => b ? ok(b) : falha(new Error('Não foi possível tirar a foto')), 'image/jpeg', .86); }),
    /** Olha o quadro inteiro, sem parar, até `aceitar` devolver algo para um dos textos lidos. Devolve null se a câmera fechar antes. */
    async ler(aceitar) {
      const barras = uso === 'pagamento', formatos = barras ? ['QRCode', 'ITF'] : ['QRCode'];
      for (let vez = 0, falhas = 0; aberta; vez++) {
        if (video.videoWidth) {
          let textos = [];
          try { textos = await procurar(await umQuadro(video), formatos, barras ? GIROS[vez % GIROS.length] : 0); falhas = 0; }
          catch { if (aberta && ++falhas > 4) throw new Error('Não foi possível ler pela câmera neste celular'); }
          if (!aberta) break;
          for (const t of textos) { const r = aceitar(t); if (r) return r; }
        }
        await novoQuadro();
      }
      return null;
    },
  };
}
