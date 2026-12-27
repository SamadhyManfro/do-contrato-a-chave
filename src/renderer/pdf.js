// Gerador de PDF pequeno e sem dependências: textos, tabelas, barras e fotos JPEG em folha A4.
// O mesmo código serve ao computador e ao celular. Usa a fonte Helvetica, que todo leitor de PDF tem.
const L = 595, A = 842, M = 42, UTIL = L - 2 * M; // A4 em pontos
const COM = '278278355556556889667191333333389584278333278278556556556556556556556556556556278278584584584556';
const larguras = (maiusc, minusc) => {
  const t = {}; for (let i = 0; i < 32; i++) t[String.fromCharCode(32 + i)] = Number(COM.slice(i * 3, i * 3 + 3));
  [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].forEach((c, i) => { t[c] = maiusc[i]; }); [...'abcdefghijklmnopqrstuvwxyz'].forEach((c, i) => { t[c] = minusc[i]; });
  return t;
};
const NORMAL = larguras([667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611], [556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500]);
const NEGRITO = larguras([722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611], [556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500]);
// caracteres fora do Latin-1 que a codificação WinAnsi tem
const ANSI = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '−': 45, '\u00a0': 32 };
const limpar = (s) => [...String(s ?? '').normalize('NFC')].map(c => ANSI[c] ?? (c.charCodeAt(0) < 32 ? 32 : c.length === 1 && c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63));
const largura = (s, tam, negrito) => [...String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')].reduce((t, c) => t + ((negrito ? NEGRITO : NORMAL)[c === '\u00a0' ? ' ' : c === '−' ? '-' : c] || 556), 0) * tam / 1000;
const n = (v) => String(Math.round(v * 100) / 100);

function quebrar(texto, tam, negrito, max) {
  const out = [];
  for (const par of String(texto ?? '').split('\n')) {
    let atual = '';
    for (let p of par.split(/\s+/).filter(Boolean)) {
      if (largura(atual ? `${atual} ${p}` : p, tam, negrito) <= max) { atual = atual ? `${atual} ${p}` : p; continue; }
      if (atual) out.push(atual);
      while (largura(p, tam, negrito) > max && p.length > 1) { let k = p.length - 1; while (k > 1 && largura(p.slice(0, k), tam, negrito) > max) k--; out.push(p.slice(0, k)); p = p.slice(k); }
      atual = p;
    }
    out.push(atual);
  }
  return out;
}

export function criarPdf({ titulo, subtitulo = '', rodape = '' }) {
  const paginas = [], fotos = [];
  let y = 0, cont = null;
  const cor = (c) => `${parseInt(c.slice(1, 3), 16) / 255} ${parseInt(c.slice(3, 5), 16) / 255} ${parseInt(c.slice(5, 7), 16) / 255}`.replace(/(\.\d{3})\d+/g, '$1');
  const caixa = (x, topo, l, a, c) => cont.push(`${cor(c)} rg ${n(x)} ${n(A - topo - a)} ${n(l)} ${n(a)} re f`);
  const escrever = (t, x, base, { tam = 9.5, negrito = false, c = '#22272e', direita = false } = {}) => cont.push(`BT ${cor(c)} rg /F${negrito ? 2 : 1} ${tam} Tf ${n(direita ? x - largura(t, tam, negrito) : x)} ${n(A - base)} Td <${limpar(t).map(b => b.toString(16).padStart(2, '0')).join('')}> Tj ET`);
  const pagina = () => { cont = []; paginas.push(cont); y = M; };
  const caber = (a) => { if (y + a > A - M - 18) pagina(); };
  pagina();
  caixa(0, 0, L, 78, '#0f2135'); escrever(titulo, M, 38, { tam: 17, negrito: true, c: '#ffffff' });
  if (subtitulo) escrever(quebrar(subtitulo, 9.5, false, UTIL)[0], M, 57, { c: '#c9d6e6' });
  y = 98;
  const doc = {
    secao(t) { caber(60); y += 8; escrever(t, M, y + 11, { tam: 12.5, negrito: true, c: '#185fa5' }); y += 21; },
    texto(t, { tam = 9.5, c = '#4a5563', negrito = false } = {}) { for (const l of quebrar(t, tam, negrito, UTIL)) { caber(tam * 1.4); escrever(l, M, y + tam, { tam, c, negrito }); y += tam * 1.4; } y += 5; },
    /** Pares "rótulo: valor" em duas colunas. */
    numeros(pares) {
      const col = (UTIL - 14) / 2;
      for (let i = 0; i < pares.length; i += 2) {
        caber(40);
        pares.slice(i, i + 2).forEach(([r, v], k) => { const x = M + k * (col + 14); caixa(x, y, col, 34, '#f1f5fa'); escrever(quebrar(r, 8.5, false, col - 20)[0], x + 10, y + 13, { tam: 8.5, c: '#5f6670' }); escrever(v, x + 10, y + 27, { tam: 11.5, negrito: true }); });
        y += 40;
      }
      y += 4;
    },
    barra(fracao, texto) { caber(28); const f = Math.max(0, Math.min(1, fracao || 0)); caixa(M, y, UTIL, 8, '#e3e9f0'); if (f) caixa(M, y, UTIL * f, 8, '#185fa5'); escrever(texto, M, y + 21, { tam: 8.5, c: '#5f6670' }); y += 30; },
    /** colunas: [{ t: título, l: peso da largura, num: alinha à direita }] ; a linha com `total: true` sai em negrito */
    tabela(colunas, linhas) {
      const peso = colunas.reduce((s, c) => s + c.l, 0), xs = []; let x = M; for (const c of colunas) { const l = UTIL * c.l / peso; xs.push([x, l]); x += l; }
      const tam = 8.5, cab = () => { caixa(M, y, UTIL, 18, '#e8eef6'); colunas.forEach((c, i) => escrever(c.t, c.num ? xs[i][0] + xs[i][1] - 6 : xs[i][0] + 6, y + 12, { tam: 8, negrito: true, c: '#3b4653', direita: c.num })); y += 18; };
      caber(54); cab();
      for (const li of linhas) {
        const cel = li.celulas || li, total = !!li.total, partes = cel.map((v, i) => quebrar(v, tam, total, xs[i][1] - 10)), a = Math.max(...partes.map(p => p.length)) * 11 + 6;
        if (y + a > A - M - 18) { pagina(); cab(); }
        if (total) caixa(M, y, UTIL, a, '#f1f5fa');
        partes.forEach((p, i) => p.forEach((t, k) => escrever(t, colunas[i].num ? xs[i][0] + xs[i][1] - 6 : xs[i][0] + 6, y + 11 + k * 11, { tam, negrito: total, direita: colunas[i].num })));
        y += a; caixa(M, y - 0.4, UTIL, 0.4, '#d3dae3');
      }
      y += 10;
    },
    /** fotos: [{ jpeg: Uint8Array, l, a, legenda }], três por linha */
    fotos(lista) {
      const col = (UTIL - 20) / 3, alt = 118;
      for (let i = 0; i < lista.length; i += 3) {
        caber(alt + 22);
        lista.slice(i, i + 3).forEach((f, k) => {
          const e = Math.min(col / f.l, alt / f.a), l = f.l * e, a = f.a * e, x = M + k * (col + 10), id = fotos.push(f);
          cont.push(`q ${n(l)} 0 0 ${n(a)} ${n(x)} ${n(A - y - a)} cm /I${id} Do Q`); escrever(quebrar(f.legenda || '', 7.5, false, col)[0], x, y + alt + 10, { tam: 7.5, c: '#5f6670' });
        });
        y += alt + 20;
      }
    },
    /** Devolve o arquivo pronto (Uint8Array). */
    pronto() {
      paginas.forEach((p, i) => { cont = p; escrever(rodape, M, A - 24, { tam: 7.5, c: '#858c96' }); escrever(`${i + 1} de ${paginas.length}`, L - M, A - 24, { tam: 7.5, c: '#858c96', direita: true }); });
      const partes = [], onde = []; let tam = 0;
      const por = (x) => { const b = typeof x === 'string' ? Uint8Array.from(x, c => c.charCodeAt(0)) : x; partes.push(b); tam += b.length; };
      const obj = (num, dic, fluxo) => { onde[num] = tam; por(`${num} 0 obj\n${fluxo ? `<<${dic} /Length ${fluxo.length}>>\nstream\n` : dic}`); if (fluxo) { por(fluxo); por('\nendstream'); } por('\nendobj\n'); };
      por('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
      const f0 = 5, p0 = f0 + fotos.length, total = p0 + paginas.length * 2, hex = [0xFE, 0xFF, ...[...titulo].flatMap(c => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255])].map(b => b.toString(16).padStart(2, '0')).join('');
      obj(1, '<</Type /Catalog /Pages 2 0 R /Lang (pt-BR)>>'); obj(2, `<</Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, i) => `${p0 + i * 2} 0 R`).join(' ')}]>>`);
      obj(3, '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding>>'); obj(4, '<</Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding>>');
      fotos.forEach((f, i) => obj(f0 + i, `/Type /XObject /Subtype /Image /Width ${f.l} /Height ${f.a} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, f.jpeg));
      const rec = `/Font <</F1 3 0 R /F2 4 0 R>>${fotos.length ? ` /XObject <<${fotos.map((_, i) => `/I${i + 1} ${f0 + i} 0 R`).join(' ')}>>` : ''}`;
      paginas.forEach((p, i) => { obj(p0 + i * 2, `<</Type /Page /Parent 2 0 R /MediaBox [0 0 ${L} ${A}] /Resources <<${rec}>> /Contents ${p0 + i * 2 + 1} 0 R>>`); obj(p0 + i * 2 + 1, '', Uint8Array.from(p.join('\n'), c => c.charCodeAt(0))); });
      obj(total, `<</Title <${hex}> /Producer (Do Contrato a Chave)>>`);
      const xref = tam;
      por(`xref\n0 ${total + 1}\n0000000000 65535 f \n${Array.from({ length: total }, (_, i) => `${String(onde[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${total + 1} /Root 1 0 R /Info ${total} 0 R>>\nstartxref\n${xref}\n%%EOF`);
      const r = new Uint8Array(tam); let o = 0; for (const b of partes) { r.set(b, o); o += b.length; } return r;
    },
  };
  return doc;
}
