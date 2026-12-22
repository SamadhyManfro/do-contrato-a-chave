// Busca automática de índices:
//  - Banco Central (API SGS): INCC-DI, INCC-M, IPCA, IGP-M, CDI
//  - Banco Central (SGS 21619): euro, cotação de venda. Mercado Bitcoin (API pública): bitcoin em reais
//  - CBIC (cub.org.br): CUB/m² estadual, lido do PDF "Evolução dos custos dos projetos-padrão"

const SGS = { 'INCC-DI': 192, 'INCC-M': 7456, 'IPCA': 433, 'IGPM': 189, 'CDI': 4391, 'TR': 7811, 'TXIMOB': 20774 };
const CUB_PROJETOS = {
  'R1-B': 1, 'PP-4-B': 2, 'R8-B': 3, 'PIS': 4, 'R1-N': 5, 'PP-4-N': 6, 'R8-N': 7, 'R16-N': 8,
  'R1-A': 9, 'R8-A': 10, 'R16-A': 11, 'CAL-8-N': 12, 'CSL-8-N': 13, 'CSL-16-N': 14,
  'CAL-8-A': 15, 'CSL-8-A': 16, 'CSL-16-A': 17, 'RP1Q': 18, 'GI': 19,
};
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const CUB_BASE = 'http://www.cub.org.br/cub-m2-estadual/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MeusImoveis/0.1';

async function fetchTimeout(url, opts = {}, ms = 45000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal, headers: { 'User-Agent': UA, ...(opts.headers || {}) } }); }
  finally { clearTimeout(t); }
}

async function buscarBCB(key, desde = '01/01/2012') {
  const code = SGS[key];
  const hoje = new Date();
  const ate = `${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${desde}&dataFinal=${ate}`;
  const res = await fetchTimeout(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Banco Central respondeu ${res.status}`);
  const arr = await res.json();
  const valores = {};
  for (const r of arr) {
    const [, mm, yyyy] = r.data.split('/');
    valores[`${yyyy}-${mm}`] = Number(String(r.valor).replace(',', '.'));
  }
  // TXIMOB já é uma taxa anual, não uma variação mensal
  return { tipo: key === 'TXIMOB' ? 'taxa' : 'percentual', valores, fonte: `Banco Central — SGS ${code}` };
}

/** Uma cotação por mês: a média dos dias; no mês atual, a última cotação. `dias` = [['AAAA-MM-DD', valor], …] */
function cotacaoMensal(dias, mesAtual = new Date().toISOString().slice(0, 7)) {
  const soma = {}, valores = {};
  let ultimo = '';
  for (const [dia, v] of dias) {
    if (!(v > 0)) continue;
    const m = dia.slice(0, 7);
    if (m === mesAtual) { if (dia >= ultimo) { ultimo = dia; valores[m] = v; } continue; }
    (soma[m] ||= [0, 0])[0] += v; soma[m][1]++;
  }
  for (const [m, [t, n]] of Object.entries(soma)) valores[m] = Math.round(t / n * 1e4) / 1e4;
  return valores;
}

async function buscarEuro() {
  const ano = new Date().getFullYear(), blocos = [];
  for (let a = 2012; a <= ano; a += 9) blocos.push([a, Math.min(a + 8, ano)]); // séries diárias: até 10 anos por consulta
  const partes = await Promise.all(blocos.map(async ([a, b]) => {
    const res = await fetchTimeout(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.21619/dados?formato=json&dataInicial=01/01/${a}&dataFinal=31/12/${b}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Banco Central respondeu ${res.status}`);
    return res.json();
  }));
  const dias = partes.flat().map(r => [r.data.split('/').reverse().join('-'), Number(String(r.valor).replace(',', '.'))]);
  return { tipo: 'preco', valores: cotacaoMensal(dias), fonte: 'Banco Central — SGS 21619' };
}

async function buscarBitcoin() {
  const de = Date.UTC(2013, 0, 1) / 1000, ate = Math.floor(Date.now() / 1000);
  const res = await fetchTimeout(`https://api.mercadobitcoin.net/api/v4/candles?symbol=BTC-BRL&resolution=1d&from=${de}&to=${ate}`);
  if (!res.ok) throw new Error(`Mercado Bitcoin respondeu ${res.status}`);
  const { t, c } = await res.json();
  if (!t?.length) throw new Error('Mercado Bitcoin não enviou cotações');
  return { tipo: 'preco', valores: cotacaoMensal(t.map((s, i) => [new Date(s * 1000).toISOString().slice(0, 10), Number(c[i])])), fonte: 'Mercado Bitcoin' };
}
const COTACOES = { EUR: buscarEuro, BTC: buscarBitcoin };

function parseCookies(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
  return list.map(c => c.split(';')[0]).filter(Boolean).join('; ');
}

/** Lista os Sinduscons de um estado (MG e PR têm mais de um). */
async function listarSinduscons(uf) {
  const res = await fetchTimeout(`${CUB_BASE}${uf}/`);
  if (!res.ok) throw new Error(`cub.org.br respondeu ${res.status}`);
  const html = await res.text();
  const cookie = parseCookies(res);
  const tok = (html.match(/csrfmiddlewaretoken' value='([^']+)'/) || [])[1];
  const i = html.indexOf('id="sinduscon"');
  const bloco = i >= 0 ? html.slice(i, html.indexOf('</select>', i)) : '';
  const opcoes = [...bloco.matchAll(/<option value="(\d+)"[^>]*>([^<]+)<\/option>/g)].map(m => ({ id: m[1], nome: m[2].trim() }));
  return { opcoes, cookie, tok, html };
}

async function pdfParaLinhas(buf) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false }).promise;
  const linhas = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const rows = {};
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      (rows[y] = rows[y] || []).push([it.transform[4], it.str.trim()]);
    }
    Object.keys(rows).map(Number).sort((a, b) => b - a)
      .forEach(y => linhas.push(rows[y].sort((a, b) => a[0] - b[0]).map(x => x[1])));
  }
  return linhas;
}

function parseEvolucao(linhas) {
  const valores = {};
  let ano = null;
  for (const cols of linhas) {
    if (cols.length === 1 && /^(19|20)\d\d$/.test(cols[0])) { ano = cols[0]; continue; }
    if (!ano) continue;
    const mi = MESES.indexOf(cols[0].toLowerCase());
    if (mi < 0 || cols.length < 2) continue;
    const v = cols.slice(1).find(c => /^\d{1,3}(\.\d{3})*,\d{2}$/.test(c));
    if (!v) continue;
    valores[`${ano}-${String(mi + 1).padStart(2, '0')}`] = Number(v.replace(/\./g, '').replace(',', '.'));
  }
  return valores;
}

/** Baixa o histórico do CUB/m² de um estado/projeto-padrão. */
function sindusconPadrao(uf, opcoes) {
  const principal = opcoes.find(o => new RegExp(`sinduscon[\\s-]*${uf}$`, 'i').test(o.nome.trim()));
  return (principal || opcoes[0] || { id: '-1' }).id;
}

async function buscarCUB(uf, projeto = 'R8-N', deson = 'sem', sindusconId = null, desdeAno = 2015) {
  const anoAtual = new Date().getFullYear();
  const valores = {};
  const falhas = [];
  let nomeSind = 'CBIC';
  // em blocos de até 5 anos; cada bloco com sessão nova (o site não aceita 2 POSTs na mesma sessão)
  for (let a = Math.max(2015, desdeAno); a <= anoAtual; a += 5) {
   try {
    const { opcoes, cookie, tok } = await listarSinduscons(uf);
    if (!tok) throw new Error('Não foi possível abrir o formulário do CUB (cub.org.br mudou?)');
    const sid = sindusconId || sindusconPadrao(uf, opcoes);
    nomeSind = (opcoes.find(o => o.id === String(sid)) || {}).nome || nomeSind;
    const params = new URLSearchParams({
      csrfmiddlewaretoken: tok, uf, sinduscon: sid, relatorio: 'evolucao-custos',
      ano: String(anoAtual), ano_i: String(a), ano_f: String(Math.min(a + 4, anoAtual)), mes: '1',
      desoneracao: deson === 'com' ? 'com-desoneracao' : 'sem-desoneracao', variacao: 'sem-variacao', cimento: '1',
      projeto: String(CUB_PROJETOS[projeto] || 7),
    });
    const res = await fetchTimeout(`${CUB_BASE}${uf}/`, {
      method: 'POST', body: params.toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Referer: `${CUB_BASE}${uf}/` },
    }, 90000);
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('pdf')) throw new Error(`cub.org.br não retornou o PDF (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    Object.assign(valores, parseEvolucao(await pdfParaLinhas(buf)));
   } catch (e) { falhas.push(`${a}: ${e.message}`); }
  }
  if (!Object.keys(valores).length) throw new Error(falhas[0] || 'PDF do CUB veio sem valores');
  return { tipo: 'nivel', valores, fonte: `CBIC — ${nomeSind}`, avisos: falhas };
}

/**
 * Atualiza uma lista de chaves de índice. Retorna { indices: {key: serie}, erros: {key: msg} }.
 * `existentes` permite mesclar (preserva valores digitados à mão).
 */
async function atualizarIndices(chaves, existentes = {}, sindusconPorUf = {}) {
  const indices = {}, erros = {};
  // BCB em paralelo; CUB um de cada vez (site da CBIC é lento e sensível a sessões)
  const bcb = chaves.filter(k => !k.startsWith('CUB:'));
  const cub = chaves.filter(k => k.startsWith('CUB:'));
  const um = async (key) => {
    try {
      let serie;
      if (key.startsWith('CUB:')) {
        const [, uf, proj, des] = key.split(':');
        serie = await buscarCUB(uf, proj, des, sindusconPorUf[uf]);
      } else if (COTACOES[key]) {
        serie = await COTACOES[key]();
      } else if (SGS[key]) {
        serie = await buscarBCB(key);
      } else return;
      const manuais = existentes[key]?.manuais || {};
      indices[key] = {
        ...serie,
        valores: { ...serie.valores, ...manuais },
        manuais,
        atualizadoEm: new Date().toISOString(),
      };
    } catch (e) {
      erros[key] = e.name === 'AbortError' ? 'Tempo esgotado' : (e.message || String(e));
    }
  };
  await Promise.all([Promise.all(bcb.map(um)), (async () => { for (const k of cub) await um(k); })()]);
  return { indices, erros };
}

module.exports = { atualizarIndices, listarSinduscons, buscarCUB, buscarBCB, buscarEuro, buscarBitcoin, cotacaoMensal, parseEvolucao };
