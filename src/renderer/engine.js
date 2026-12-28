// Motor de cálculo — puro (sem DOM), testável com node --test.
// Meses são strings 'YYYY-MM'. Datas completas são 'YYYY-MM-DD'.

export const INDICES_BCB = {
  'INCC-DI': { nome: 'INCC-DI (FGV)', sgs: 192 },
  'INCC-M': { nome: 'INCC-M (FGV)', sgs: 7456 },
  'IPCA': { nome: 'IPCA (IBGE)', sgs: 433 },
  'IGPM': { nome: 'IGP-M (FGV)', sgs: 189 },
  'CDI': { nome: 'CDI mensal', sgs: 4391 },
  'TR': { nome: 'TR mensal', sgs: 7811 },
  'TXIMOB': { nome: 'Juros do crédito imobiliário (média, % a.a.)', sgs: 20774 },
};

// Moedas usadas só na comparação (não corrigem parcelas). Preço em R$, um valor por mês.
export const ATIVOS = { EUR: { nome: 'Euro (R$)' }, BTC: { nome: 'Bitcoin (R$)' } };

export const CUB_PROJETOS = {
  'R1-B': 1, 'PP-4-B': 2, 'R8-B': 3, 'PIS': 4, 'R1-N': 5, 'PP-4-N': 6, 'R8-N': 7, 'R16-N': 8,
  'R1-A': 9, 'R8-A': 10, 'R16-A': 11, 'CAL-8-N': 12, 'CSL-8-N': 13, 'CSL-16-N': 14,
  'CAL-8-A': 15, 'CSL-8-A': 16, 'CSL-16-A': 17, 'RP1Q': 18, 'GI': 19,
};

// Estados com CUB publicado no portal da CBIC (cub.org.br)
export const UFS_CUB_CBIC = ['AC', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MG', 'PR', 'PB', 'PA', 'PE', 'PI', 'RN', 'RJ', 'RO', 'RR', 'SC', 'SE'];
export const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

export const TIPOS_PARCELA = {
  entrada: 'Entrada / sinal',
  mensal: 'Mensal',
  balao: 'Balão',
  chaves: 'Chaves',
  financiamento: 'Financiamento',
  outro: 'Outro',
};

// ---------- meses ----------
export function ym(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
export function dataISO(d = new Date()) {
  return `${ym(d)}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Data completa do vencimento, usando o dia de vencimento do imóvel (limitado ao fim do mês). */
export function dataVencimento(p, mes) {
  const [y, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dia = Math.min(Math.max(1, Number(p.diaVencimento) || 10), ultimo);
  return `${mes}-${String(dia).padStart(2, '0')}`;
}
export function diasEntre(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
export function addDias(d, n) { return new Date(toDate(d) + n * 86400000).toISOString().slice(0, 10); }

export function addMonths(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export function monthDiff(a, b) { // b - a em meses
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb * 12 + mb) - (ya * 12 + ma);
}
export function monthRange(a, b) {
  const out = [];
  for (let m = a; monthDiff(m, b) >= 0; m = addMonths(m, 1)) out.push(m);
  return out;
}
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function fmtMes(m) {
  if (!m) return '';
  const [y, mo] = m.split('-').map(Number);
  return `${MESES[mo - 1]}/${String(y).slice(2)}`;
}

// ---------- séries de índices ----------
// serie = { tipo: 'nivel' | 'percentual', valores: { 'YYYY-MM': number } }

export function indexKey(p, fase) {
  const id = fase === 'pos' ? p.indicePosChaves : p.indiceObra;
  if (!id || id === 'NENHUM') return null;
  if (id === 'MESMO') return indexKey(p, 'obra');
  if (id === 'CUB') return cubKey(p.uf, p.cubProjeto || 'R8-N', p.cubDesoneracao || 'sem');
  return id;
}
export function cubKey(uf, projeto, deson) { return `CUB:${uf}:${projeto}:${deson}`; }
export function baseIndice(key) { return key && key.startsWith('CUB:') ? 'CUB' : key; }

export function nomeIndice(key) {
  if (!key) return 'Sem correção';
  if (key.startsWith('CUB:')) {
    const [, uf, proj, des] = key.split(':');
    return `CUB/${uf} ${proj}${des === 'com' ? ' (desonerado)' : ''}`;
  }
  return INDICES_BCB[key]?.nome || ATIVOS[key]?.nome || key;
}

/** Taxa mensal histórica (variações mês a mês) de uma série. */
function variacoesMensais(serie) {
  const meses = Object.keys(serie.valores || {}).sort();
  if (serie.tipo === 'percentual') return meses.map(m => serie.valores[m] / 100);
  const out = [];
  for (let i = 1; i < meses.length; i++) {
    if (monthDiff(meses[i - 1], meses[i]) !== 1) continue;
    out.push(serie.valores[meses[i]] / serie.valores[meses[i - 1]] - 1);
  }
  return out;
}

/** Taxa mensal projetada para meses sem índice publicado. */
export function taxaProjetada(key, serie, config = {}) {
  if (ATIVOS[key]) return 0; // moeda não tem projeção: no futuro vale a última cotação
  const base = baseIndice(key);
  const mult = { otimista: 0.5, base: 1, pessimista: 1.5 }[config.cenario || 'base'] ?? 1;
  let r;
  if (config.modo === 'fixa' && config.taxasFixas && config.taxasFixas[base] != null && config.taxasFixas[base] !== '') {
    r = Math.pow(1 + Number(config.taxasFixas[base]) / 100, 1 / 12) - 1;
  } else {
    const v = serie ? variacoesMensais(serie).slice(-12) : [];
    if (!v.length) r = Math.pow(1.05, 1 / 12) - 1; // fallback 5% a.a.
    else r = Math.pow(v.reduce((a, x) => a * (1 + x), 1), 1 / v.length) - 1;
  }
  if (key === 'CDI') return r; // CDI não entra em cenário
  return r * mult;
}

/** Cria um "nível" consultável para qualquer mês, projetando após o último dado. */
export function criarNivel(key, serie, config) {
  const valores = serie?.valores || {};
  const meses = Object.keys(valores).sort();
  const cache = new Map();
  const r = taxaProjetada(key, serie, config);
  if (!meses.length) {
    // sem dados: tudo projetado a partir de 1 no mês corrente
    const ref = config?.hoje || ym();
    return {
      ultimo: null, primeiro: null, taxa: r,
      nivel: (m) => Math.pow(1 + r, monthDiff(ref, m)),
      estimado: () => true,
    };
  }
  const primeiro = meses[0];
  const ultimo = meses[meses.length - 1];
  // níveis conhecidos
  const niveis = {};
  if (serie.tipo === 'percentual') {
    let acc = 1;
    for (const m of monthRange(primeiro, ultimo)) {
      const v = valores[m];
      acc *= 1 + (v != null ? v / 100 : r);
      niveis[m] = acc;
    }
  } else {
    let last = valores[primeiro];
    for (const m of monthRange(primeiro, ultimo)) {
      if (valores[m] != null) last = valores[m];
      niveis[m] = last;
    }
  }
  const nivel = (m) => {
    if (cache.has(m)) return cache.get(m);
    let v;
    if (niveis[m] != null) v = niveis[m];
    else if (monthDiff(m, primeiro) > 0) v = niveis[primeiro]; // antes do início
    else v = niveis[ultimo] * Math.pow(1 + r, monthDiff(ultimo, m));
    cache.set(m, v);
    return v;
  };
  return { ultimo, primeiro, taxa: r, nivel, estimado: (m) => monthDiff(ultimo, m) > 0 };
}

export function criarContexto(data, config = {}) {
  const niveis = {};
  const cfg = { ...data.settings?.projecao, ...config };
  const get = (key) => {
    if (!key) return null;
    if (!niveis[key]) niveis[key] = criarNivel(key, data.indices?.[key], cfg);
    return niveis[key];
  };
  const hojeData = cfg.hojeData || (cfg.hoje ? `${cfg.hoje}-01` : dataISO());
  return { get, hoje: cfg.hoje || hojeData.slice(0, 7), hojeData, cfg, residencia: data.settings?.residencia || 'brasil' };
}

// ---------- correção de parcelas ----------

/** Fator de correção da parcela que vence no mês `venc`, para um imóvel. */
export function fatorCorrecao(p, venc, ctx, ateMes = null) {
  // ateMes: limita a correção (ex.: saldo devedor "hoje" corrige só até o mês atual)
  const d = Number(p.defasagem || 0);
  let alvo = venc;
  if (ateMes && monthDiff(ateMes, alvo) > 0) alvo = ateMes;
  const keyObra = indexKey(p, 'obra');
  const chaves = p.dataChaves;
  const base = p.mesBase;
  let fator = 1;
  let estimado = false;

  const fase = (from, to, key) => { // razão de níveis entre meses (já com defasagem)
    if (!key) return 1;
    const n = ctx.get(key);
    if (n.estimado(to)) estimado = true;
    return n.nivel(to) / n.nivel(from);
  };

  if (!base) return { fator: 1, estimado: false };
  if (!chaves || monthDiff(alvo, chaves) >= 0) {
    fator = fase(base, addMonths(alvo, -d), keyObra);
  } else {
    fator = fase(base, addMonths(chaves, -d), keyObra);
    const keyPos = indexKey(p, 'pos');
    fator *= fase(addMonths(chaves, -d), addMonths(alvo, -d), keyPos);
    const j = Number(p.jurosPosChaves || 0) / 100;
    if (j) fator *= Math.pow(1 + j, monthDiff(chaves, alvo));
  }
  if (p.semDeflacao && fator < 1) fator = 1;
  return { fator, estimado };
}

/** Lista de parcelas calculadas (valor corrigido/previsto, status). */
export function calcularParcelas(p, ctx) {
  return (p.parcelas || []).map(par => {
    const corrige = par.corrige !== false;
    const { fator, estimado } = corrige ? fatorCorrecao(p, par.vencimento, ctx) : { fator: 1, estimado: false };
    const valorCorrigido = Number(par.valorBase || 0) * fator;
    let status;
    if (par.pago) status = 'pago';
    else if (ficouComComprador(p, par.vencimento, ctx)) status = 'transferida';
    else if (dataVencimento(p, par.vencimento) < ctx.hojeData) status = 'atrasada';
    else status = estimado || par.projetada ? 'estimada' : 'prevista';
    return {
      ...par,
      fator,
      estimado: !par.pago && (estimado || !!par.projetada),
      valorCorrigido,
      valorEfetivo: par.pago ? Number(par.pago.valor || 0) : valorCorrigido,
      status,
    };
  }).sort((a, b) => a.vencimento.localeCompare(b.vencimento) || (a.tipo > b.tipo ? 1 : -1));
}

/**
 * Parcela não paga de imóvel vendido: fica com o comprador ou entra no saldo quitado, mesmo a já vencida.
 * Se a venda está marcada para o futuro, as que vencem até lá ainda são suas.
 */
function ficouComComprador(p, venc, ctx) {
  if (!p.venda?.data) return false;
  return p.venda.data <= ctx.hojeData || monthDiff(p.venda.data.slice(0, 7), venc) > 0;
}

/** Saldo devedor das parcelas não pagas, corrigido até `mes` (sem projeção futura). */
export function saldoDevedor(p, ctx, mes = ctx.hoje, ignorarVenda = false) {
  let total = 0;
  if (!ignorarVenda && p.venda?.data && p.venda.data.slice(0, 7) <= mes) return 0; // já vendido
  const fin = p.financiamento;
  if (fin && mes >= fin.mes) total += saldoBanco(p);
  else if (fin) for (const o of fin.originais) { // antes das chaves, a parte a financiar ainda é dívida com a construtora
    total += (o.valorBase - o.baseProprio) * (o.corrige !== false ? fatorCorrecao(p, o.vencimento, ctx, mes).fator : 1);
  }
  for (const par of p.parcelas || []) {
    if (par.pago || par.origem === 'financiamento') continue;
    const f = par.corrige !== false ? fatorCorrecao(p, par.vencimento, ctx, mes).fator : 1;
    total += Number(par.valorBase || 0) * f;
  }
  return total;
}

/** Previsão mensal agregada: { mes: { pago, previsto, porTipo } } entre dois meses. */
export function fluxoMensal(imoveis, ctx, de, ate) {
  const meses = monthRange(de, ate);
  const out = meses.map(m => ({ mes: m, pago: 0, previsto: 0, estimado: false, porTipo: {}, itens: [] }));
  const idx = Object.fromEntries(meses.map((m, i) => [m, i]));
  for (const p of imoveis) {
    for (const par of calcularParcelas(p, ctx)) {
      if (par.status === 'transferida') continue;
      const m = par.pago ? (par.pago.data || par.vencimento).slice(0, 7) : par.vencimento;
      const i = idx[m];
      if (i == null) continue;
      const row = out[i];
      if (par.pago) row.pago += par.valorEfetivo;
      else row.previsto += par.valorEfetivo;
      if (par.estimado) row.estimado = true;
      row.porTipo[par.tipo] = (row.porTipo[par.tipo] || 0) + par.valorEfetivo;
      row.itens.push({ imovel: p.nome, imovelId: p.id, ...par });
    }
  }
  return out;
}

// ---------- análise de investimento ----------

function dataDeMes(m) { return `${m}-10`; }
function toDate(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d || 1); }

/** TIR para fluxos irregulares (XIRR). Retorna taxa anual ou null. */
export function xirr(fluxos) {
  const fl = fluxos.filter(f => f.valor && f.data).sort((a, b) => a.data.localeCompare(b.data));
  if (fl.length < 2) return null;
  if (!fl.some(f => f.valor > 0) || !fl.some(f => f.valor < 0)) return null;
  const t0 = toDate(fl[0].data);
  const ts = fl.map(f => (toDate(f.data) - t0) / (365 * 86400000));
  const npv = (r) => fl.reduce((s, f, i) => s + f.valor / Math.pow(1 + r, ts[i]), 0);
  let lo = -0.9999, hi = 10;
  let flo = npv(lo), fhi = npv(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

export function totalCustos(p, ate = null) {
  return (p.custos || []).filter(c => !ate || c.data.slice(0, 7) <= ate).reduce((s, c) => s + Number(c.valor || 0), 0);
}

export function ultimaAvaliacao(p) {
  const av = [...(p.avaliacoes || [])].sort((a, b) => a.data.localeCompare(b.data));
  return av.length ? av[av.length - 1] : null;
}

/**
 * Análise completa de um imóvel.
 * Se vendido: usa a venda real. Senão: simula "se vendesse hoje" pelo valor de mercado
 * (última avaliação, ou valor do contrato corrigido pelo índice da obra até hoje).
 */
export function analisar(p, ctx, opts = {}) {
  // Venda simulada no futuro: considera pagas as parcelas que vencem até lá, pelo valor previsto
  if (!p.venda?.data && opts.dataSimulacao && opts.dataSimulacao > ctx.hojeData) {
    const calc = Object.fromEntries(calcularParcelas(p, ctx).map(x => [x.id, x]));
    p = { ...p, parcelas: (p.parcelas || []).map(x => {
      const venc = dataVencimento(p, x.vencimento);
      if (x.pago || venc > opts.dataSimulacao) return x;
      return { ...x, pago: { data: venc < ctx.hojeData ? ctx.hojeData : venc, valor: calc[x.id].valorCorrigido } };
    }) };
  } else if (opts.dataSimulacao) opts = { ...opts, dataSimulacao: null };
  const parcelas = calcularParcelas(p, ctx);
  const pagas = parcelas.filter(x => x.pago);
  const totalPagoParcelas = pagas.reduce((s, x) => s + x.valorEfetivo, 0);
  const totalBasePago = pagas.reduce((s, x) => s + Number(x.valorBase || 0), 0);
  const custos = totalCustos(p);
  const futuras = parcelas.filter(x => !x.pago && x.status !== 'transferida');
  const totalPrevistoRestante = futuras.reduce((s, x) => s + x.valorEfetivo, 0);
  const totalBaseContrato = somaContrato(p);
  // seguros e tarifa do banco não entram no custo do imóvel para o IR (critério conservador); juros entram
  const encargosPagos = pagas.reduce((s, x) => s + Number(x.encargos || 0), 0);

  const vendido = !!(p.venda && p.venda.data && p.venda.valor);
  const fim = vendido ? p.venda.data : (opts.dataSimulacao || ctx.hojeData);
  const fimMes = fim.slice(0, 7);
  const saldoHoje = saldoDevedor(p, ctx, fimMes, true);

  let valorMercado, origemValor;
  if (vendido) { valorMercado = Number(p.venda.valor); origemValor = 'venda'; }
  else if (opts.valorMercado) { valorMercado = Number(opts.valorMercado); origemValor = 'simulação'; }
  else {
    const av = ultimaAvaliacao(p);
    if (av) { valorMercado = Number(av.valor); origemValor = `avaliação de ${av.data.split('-').reverse().join('/')}`; }
    else {
      const f = fatorCorrecao({ ...p, jurosPosChaves: 0 }, fimMes, ctx, fimMes).fator;
      valorMercado = Number(p.valorTotal || totalBaseContrato) * f;
      origemValor = 'valor do contrato corrigido pelo índice';
    }
  }

  const v = p.venda || {};
  const corretagem = vendido ? Number(v.corretagem || 0) : valorMercado * Number(opts.corretagemPct ?? 0) / 100;
  const custosVenda = vendido ? Number(v.outrosCustos || 0) : 0;
  const saldoQuitado = vendido ? (v.saldoQuitado != null && v.saldoQuitado !== '' ? Number(v.saldoQuitado) : saldoHoje) : saldoHoje;
  const irEstimado = calcularIR(p, {
    valorVenda: valorMercado, corretagem, saldoQuitado, parcelasPagas: totalPagoParcelas - encargosPagos, dataVenda: fim,
    isencao: vendido ? v.isencao : opts.isencao,
    valorReinvestido: vendido ? v.valorReinvestido : opts.valorReinvestido,
    residencia: (vendido && v.residencia) || ctx.residencia,
  });
  const irInformado = vendido && v.ir != null && v.ir !== '';
  const ir = irInformado ? Number(v.ir) : irEstimado.imposto;
  const recebidoLiquido = valorMercado - corretagem - custosVenda - ir - saldoQuitado;

  const investido = totalPagoParcelas + custos;
  // aluguéis que entraram até a data final, já sem taxas e imposto
  const entradas = (p.recebimentos || []).filter(r => r.data <= fim).map(r => ({ data: r.data, valor: liquidoAluguel(r) }));
  const aluguel = entradas.reduce((s, r) => s + r.valor, 0), retorno = recebidoLiquido + aluguel;
  const lucro = retorno - investido;

  const fluxos = [
    ...pagas.map(x => ({ data: x.pago.data || dataDeMes(x.vencimento), valor: -x.valorEfetivo })),
    ...(p.custos || []).map(c => ({ data: c.data, valor: -Number(c.valor || 0) })),
    ...entradas,
    { data: fim, valor: recebidoLiquido },
  ];
  const tir = xirr(fluxos);

  // comparação CDI: cada desembolso aplicado no CDI até a data final
  const cdi = ctx.get('CDI');
  const saidas = fluxos.filter(f => f.valor < 0 && !entradas.includes(f));
  let cdiBruto = 0, cdiLiquido = 0;
  for (const f of saidas) {
    const m = f.data.slice(0, 7);
    const fator = cdi.nivel(fimMes) / cdi.nivel(m);
    const amt = -f.valor;
    const bruto = amt * fator;
    const dias = (toDate(fim) - toDate(f.data)) / 86400000;
    const aliq = dias <= 180 ? 0.225 : dias <= 360 ? 0.2 : dias <= 720 ? 0.175 : 0.15;
    cdiBruto += bruto;
    cdiLiquido += amt + (bruto - amt) * (1 - aliq);
  }

  // mesma ideia com euro e bitcoin: compra no mês de cada desembolso, avalia na data final (sem IR nem taxas)
  const moedas = {};
  for (const k of Object.keys(ATIVOS)) {
    const n = ctx.get(k);
    const ok = saidas.length && n.primeiro && saidas.every(f => f.data.slice(0, 7) >= n.primeiro);
    moedas[k] = ok ? { nivel: n.nivel, valor: saidas.reduce((s, f) => s - f.valor * n.nivel(fimMes) / n.nivel(f.data.slice(0, 7)), 0) } : null;
  }

  // série temporal para gráfico (acumulado investido vs. CDI, euro e bitcoin)
  const serie = [];
  if (saidas.length) {
    const ini = saidas.map(f => f.data.slice(0, 7)).sort()[0];
    for (const m of monthRange(ini, fimMes)) {
      let inv = 0, noCdi = 0, eur = 0, btc = 0;
      for (const f of saidas) {
        const fm = f.data.slice(0, 7);
        if (fm > m) continue;
        inv += -f.valor;
        noCdi += -f.valor * cdi.nivel(m) / cdi.nivel(fm);
        if (moedas.EUR) eur += -f.valor * moedas.EUR.nivel(m) / moedas.EUR.nivel(fm);
        if (moedas.BTC) btc += -f.valor * moedas.BTC.nivel(m) / moedas.BTC.nivel(fm);
      }
      serie.push({ mes: m, investido: inv, cdi: noCdi, eur: moedas.EUR ? eur : null, btc: moedas.BTC ? btc : null });
    }
  }

  return {
    vendido, fim, origemValor,
    totalBaseContrato, totalPagoParcelas, totalBasePago,
    correcaoPaga: totalPagoParcelas - totalBasePago,
    custos, investido,
    totalPrevistoRestante, saldoHoje,
    valorMercado, corretagem, custosVenda, ir, irEstimado, irInformado, saldoQuitado, recebidoLiquido, aluguel, retorno,
    lucro, roi: investido ? lucro / investido : null,
    tir, cdiBruto, cdiLiquido,
    euro: moedas.EUR?.valor ?? null, bitcoin: moedas.BTC?.valor ?? null,
    vsCdi: retorno - cdiLiquido,
    emEuro: resultadoEuro(saidas, recebidoLiquido, fim, ctx.get('EUR'), (opts.remessas || []).flatMap(r => partesRemessa(r).filter(x => x.imovelId === p.id).map(x => ({ data: r.data, eur: x.eur, brl: x.brl }))), entradas),
    pctPago: (totalPagoParcelas + totalPrevistoRestante) ? totalPagoParcelas / (totalPagoParcelas + totalPrevistoRestante) : 0,
    parcelasPagas: pagas.length, parcelasTotal: parcelas.length,
    serie,
  };
}

// ---------- imposto de renda sobre ganho de capital ----------
// Pessoa física. Lei 13.259/2016 (alíquotas), Lei 11.196/2005 arts. 39 e 40 (reinvestimento em 180 dias e fatores de
// redução), isenção do único imóvel até R$ 440 mil. Quem mora fora do Brasil não tem isenções nem reduções e paga no
// dia da venda: IN SRF 208/2002, arts. 26 (§ 5º) e 27.
export const LIMITE_IMOVEL_UNICO = 440000;
const FAIXAS_IR = [[5e6, 0.15], [10e6, 0.175], [30e6, 0.2], [Infinity, 0.225]];
const CUSTOS_NO_IR = ['ITBI', 'Escritura', 'Registro em cartório', 'Corretagem na compra', 'Reforma / acabamento'];

/** O custo extra soma ao custo de aquisição? O usuário pode mudar item a item (noIR). */
export function custoEntraNoIR(c) { return c.noIR ?? CUSTOS_NO_IR.includes(c.categoria); }

export function impostoProgressivo(ganho) {
  let imposto = 0, piso = 0;
  for (const [teto, aliq] of FAIXAS_IR) {
    if (ganho <= piso) break;
    imposto += (Math.min(ganho, teto) - piso) * aliq;
    piso = teto;
  }
  return imposto;
}

/** Fator FR1 x FR2. Conta meses pela diferença (critério conservador, não soma o mês parcial). */
export function fatorReducao(aquisicao, venda) {
  const maior = (a, b) => (a > b ? a : b);
  const m1 = aquisicao <= '2005-11' ? monthDiff(maior(aquisicao, '1996-01'), '2005-11') : 0;
  const m2 = Math.max(0, monthDiff(maior(aquisicao, '2005-12'), venda));
  return Math.pow(1.006, -m1) * Math.pow(1.0035, -m2);
}

/** Último dia útil do mês seguinte à venda (considera fins de semana, não feriados). */
export function prazoDARF(dataVenda) {
  let d = addDias(`${addMonths(dataVenda.slice(0, 7), 2)}-01`, -1);
  while ([0, 6].includes(new Date(toDate(d)).getUTCDay())) d = addDias(d, -1);
  return d;
}

export function calcularIR(p, { valorVenda, corretagem = 0, saldoQuitado = 0, parcelasPagas = 0, dataVenda, isencao, valorReinvestido, residencia }) {
  const fora = residencia === 'exterior';
  const custosDedutiveis = (p.custos || []).filter(c => custoEntraNoIR(c) && c.data <= dataVenda).reduce((s, c) => s + Number(c.valor || 0), 0);
  const custoAquisicao = parcelasPagas + saldoQuitado + custosDedutiveis;
  const valorLiquido = valorVenda - corretagem;
  const ganhoBruto = Math.max(0, valorLiquido - custoAquisicao);
  const fator = fora ? 1 : fatorReducao((p.dataContrato || dataVenda).slice(0, 7), dataVenda.slice(0, 7));
  const ganhoReduzido = ganhoBruto * fator;
  let fracaoIsenta = 0, aviso = '';
  if (fora) {
    if (isencao) aviso = 'A isenção escolhida não entrou na conta: ela é só para quem mora no Brasil.';
  } else if (isencao === 'unico') {
    if (valorVenda <= LIMITE_IMOVEL_UNICO) fracaoIsenta = 1;
    else aviso = 'A isenção de único imóvel não se aplica: a venda passa de R$ 440 mil.';
  } else if (isencao === 'reinvestimento') {
    const v = valorReinvestido === '' || valorReinvestido == null ? valorLiquido : Number(valorReinvestido);
    fracaoIsenta = valorLiquido > 0 ? Math.min(1, Math.max(0, v / valorLiquido)) : 0;
    if (!p.dataChaves || dataVenda.slice(0, 7) < p.dataChaves) aviso = 'Venda antes das chaves (repasse): confirme com um contador se a isenção dos 180 dias se aplica.';
  }
  const baseCalculo = ganhoReduzido * (1 - fracaoIsenta);
  const semIsencao = impostoProgressivo(ganhoReduzido);
  return {
    custosDedutiveis, custoAquisicao, valorLiquido, ganhoBruto, fator, ganhoReduzido, fracaoIsenta, baseCalculo,
    imposto: impostoProgressivo(baseCalculo), semIsencao, aviso,
    fora, vencimento: fora ? dataVenda : prazoDARF(dataVenda), prazoReinvestir: addDias(dataVenda, 180),
  };
}

// ---------- financiamento bancário (SAC / Price) ----------
/**
 * Simula mês a mês. taxaAnual é a taxa efetiva (% a.a.); tr é a TR mensal em fração;
 * mip e dfi são % ao mês (sobre o saldo e sobre o valor do imóvel); extra é amortização
 * mensal adicional, que reduz o prazo.
 */
export function simularFinanciamento({ valor, taxaAnual, meses, sistema = 'SAC', tr = 0, mip = 0, dfi = 0, valorImovel = 0, tarifa = 0, extra = 0 }) {
  valor = Number(valor); meses = Math.floor(Number(meses)); taxaAnual = Number(taxaAnual);
  if (!(valor >= 0.01) || !(meses > 0) || !(taxaAnual >= 0)) return null;
  const i = Math.pow(1 + taxaAnual / 100, 1 / 12) - 1;
  let saldo = valor;
  let amortBase = valor / meses;
  let pmt = i ? valor * i / (1 - Math.pow(1 + i, -meses)) : valor / meses;
  const linhas = [];
  for (let n = 1; n <= meses && saldo > 0.005; n++) {
    // a TR corrige o saldo e, por consequência, a amortização (SAC) ou a prestação (Price)
    const correcao = saldo * tr;
    saldo += correcao; amortBase *= 1 + tr; pmt *= 1 + tr;
    const saldoInicial = saldo;
    const juros = saldo * i;
    const amortizacao = n === meses ? saldo : Math.min(saldo, sistema === 'SAC' ? amortBase : pmt - juros);
    const seguros = saldoInicial * mip / 100 + valorImovel * dfi / 100;
    const ext = Math.min(saldo - amortizacao, Number(extra) || 0);
    saldo = Math.max(0, saldo - amortizacao - ext);
    const encargos = seguros + Number(tarifa || 0);
    const parcela = juros + amortizacao + encargos;
    linhas.push({ n, saldoInicial, correcao, juros, amortizacao, encargos, extra: ext, parcela, desembolso: parcela + ext, saldo });
  }
  const soma = (k) => linhas.reduce((t, l) => t + l[k], 0);
  // CET: taxa que iguala o valor recebido a tudo que será pago
  const vp = (x) => linhas.reduce((t, l) => t + l.desembolso / Math.pow(1 + x, l.n), 0);
  let lo = 0, hi = 1;
  for (let k = 0; k < 100; k++) { const m = (lo + hi) / 2; if (vp(m) > valor) lo = m; else hi = m; }
  return {
    linhas, sistema, valor, meses: linhas.length, taxaMensal: i,
    primeira: linhas[0].parcela, ultima: linhas.at(-1).parcela, maior: Math.max(...linhas.map(l => l.parcela)),
    totalJuros: soma('juros'), totalCorrecao: soma('correcao'), totalEncargos: soma('encargos'), totalPago: soma('desembolso'),
    cet: Math.pow(1 + (lo + hi) / 2, 12) - 1,
  };
}

const ehMensal = (par) => par.tipo === 'mensal' || par.tipo === 'financiamento';

/** Parcelas de chaves ainda em aberto (as originais, se já houver financiamento aplicado). */
export function chavesEmAberto(p, ctx) {
  const lista = p.financiamento ? p.financiamento.originais : (p.parcelas || []).filter(x => x.tipo === 'chaves' && !x.pago);
  const total = lista.reduce((s, x) => s + Number(x.valorBase || 0) * (x.corrige !== false ? fatorCorrecao(p, x.vencimento, ctx).fator : 1), 0);
  const mes = lista.map(x => x.vencimento).sort().at(-1) || p.dataChaves || ctx.hoje;
  return { lista, total, mes };
}

/** Troca a parte financiada das chaves pelas parcelas do banco. Retorna false se não for possível. */
export function aplicarFinanciamento(p, ctx, sim) {
  if (p.financiamento || !sim) return false;
  const { lista, total, mes } = chavesEmAberto(p, ctx);
  if (!lista.length || !(total > 0) || sim.valor > total + 0.01) return false;
  const propria = Math.max(0, 1 - sim.valor / total);
  const originais = lista.map(x => ({ ...x, valorBase: Number(x.valorBase), baseProprio: Number(x.valorBase) * propria }));
  p.financiamento = { mes, valor: sim.valor, sistema: sim.sistema, meses: sim.meses, originais };
  const base = Object.fromEntries(originais.map(o => [o.id, o.baseProprio]));
  p.parcelas = p.parcelas.filter(x => !(x.id in base) || base[x.id] > 0.005)
    .map(x => x.id in base ? { ...x, valorBase: base[x.id] } : x);
  const cent = (v) => Math.round(v * 100) / 100;
  for (const l of sim.linhas) p.parcelas.push({
    id: novoId(), origem: 'financiamento', tipo: 'financiamento', vencimento: addMonths(mes, l.n), valorBase: cent(l.desembolso),
    descricao: `${sim.sistema} ${l.n}/${sim.meses}`, corrige: false, projetada: true, pago: null, saldoDepois: cent(l.saldo), encargos: cent(l.encargos),
  });
  return true;
}

/** Volta ao plano original. Não desfaz se já houver pagamento do financiamento ou da parte própria. */
export function desfazerFinanciamento(p) {
  const fin = p.financiamento;
  if (!fin) return false;
  const ids = new Set(fin.originais.map(o => o.id));
  if (p.parcelas.some(x => x.pago && (x.origem === 'financiamento' || ids.has(x.id)))) return false;
  p.parcelas = p.parcelas.filter(x => x.origem !== 'financiamento' && !ids.has(x.id));
  p.parcelas.push(...fin.originais.map(({ baseProprio, ...o }) => o));
  p.financiamento = null;
  return true;
}

/** Dívida com o banco: saldo depois da última parcela paga. */
export function saldoBanco(p) {
  const pagas = p.parcelas.filter(x => x.origem === 'financiamento' && x.pago).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  return pagas.length ? pagas.at(-1).saldoDepois : p.financiamento.valor;
}

/** Soma dos valores-base do contrato, sem contar as parcelas do banco. */
export function somaContrato(p) {
  const orig = Object.fromEntries((p.financiamento?.originais || []).map(o => [o.id, o]));
  const outras = (p.parcelas || []).filter(x => x.origem !== 'financiamento' && !orig[x.id]);
  return [...outras, ...Object.values(orig)].reduce((s, x) => s + Number(x.valorBase || 0), 0);
}

// ---------- alertas e calendário ----------
/** Parcelas vencidas ou perto de vencer, e o DARF de vendas recentes. */
export function alertas(data, ctx) {
  const cfg = data.settings?.alertas || {};
  const diasMensal = Number(cfg.diasMensal ?? 7), diasGrande = Number(cfg.diasGrande ?? 30);
  const out = [];
  for (const p of data.imoveis || []) {
    for (const par of calcularParcelas(p, ctx)) {
      if (par.pago || par.status === 'transferida') continue;
      const data = dataVencimento(p, par.vencimento);
      const dias = diasEntre(ctx.hojeData, data);
      if (dias <= (ehMensal(par) ? diasMensal : diasGrande)) {
        out.push({ tipo: 'parcela', imovelId: p.id, imovel: p.nome, titulo: TIPOS_PARCELA[par.tipo], data, dias, valor: par.valorCorrigido, estimado: par.estimado, parcela: par });
      }
    }
    if (p.venda?.data && p.venda.valor) {
      const a = analisar(p, ctx);
      const dias = diasEntre(ctx.hojeData, a.irEstimado.vencimento);
      if (!a.irInformado && a.ir > 0 && dias <= 60) out.push({ tipo: 'ir', imovelId: p.id, imovel: p.nome, titulo: 'IR sobre a venda (DARF)', data: a.irEstimado.vencimento, dias, valor: a.ir, estimado: true });
    }
  }
  for (const p of data.imoveis || []) {
    const e = situacaoEntrega(p, ctx);
    if (e?.passou) out.push({ tipo: 'entrega', imovelId: p.id, imovel: p.nome, titulo: 'Entrega das chaves', data: e.limite, dias: e.emAtraso ? -e.diasAtraso : diasEntre(ctx.hojeData, e.limite), valor: null, estimado: false,
      texto: e.emAtraso ? `passou do limite há ${e.diasAtraso} dias` : 'prazo do contrato já passou' });
    const mes = aluguelEmAberto(p, ctx);
    if (mes) out.push({ tipo: 'aluguel', imovelId: p.id, imovel: p.nome, titulo: `Aluguel de ${fmtMes(mes.mes)} a receber`, data: mes.data, dias: diasEntre(ctx.hojeData, mes.data), valor: mes.valor, estimado: false });
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}

// ---------- entrega das chaves ----------
/** Lei 13.786/2018 (art. 43-A da Lei 4.591): até 180 dias de tolerância, se o contrato previr; depois, 1% do valor pago por mês. */
export function situacaoEntrega(p, ctx) {
  const e = p.entrega || {};
  if (!p.dataChaves && !e.prevista) return null;
  const prevista = e.prevista || addDias(`${addMonths(p.dataChaves, 1)}-01`, -1);
  const tolerancia = e.tolerancia === '' || e.tolerancia == null ? 180 : Math.max(0, Number(e.tolerancia) || 0), limite = addDias(prevista, tolerancia);
  const vendido = !!p.venda?.data && p.venda.data <= ctx.hojeData, ate = e.real || ctx.hojeData, diasAtraso = Math.max(0, diasEntre(limite, ate)), emAtraso = !vendido && diasAtraso > 0;
  const pago = (p.parcelas || []).filter(x => x.pago && x.origem !== 'financiamento' && (x.pago.data || '') <= ate).reduce((s, x) => s + Number(x.pago.valor || 0), 0);
  return { prevista, tolerancia, limite, real: e.real || null, passou: !vendido && !e.real && ctx.hojeData > prevista, emAtraso, diasAtraso: emAtraso ? diasAtraso : 0, pago, indenizacao: emAtraso ? pago * 0.01 * diasAtraso / 30 : 0 };
}

// ---------- aluguel ----------
export const liquidoAluguel = (r) => Number(r.valor || 0) - Number(r.taxas || 0) - Number(r.imposto || 0);
const contratoVale = (a, mes) => a?.tipo === 'mensal' && Number(a.valor) > 0 && !!a.inicio && a.inicio.slice(0, 7) <= mes && (!a.fim || a.fim.slice(0, 7) >= mes);
/** Aluguel mensal no mês pedido: reajusta a cada 12 meses pela variação do índice nos 12 meses anteriores (índice do mês anterior). */
export function valorAluguel(p, ctx, mes) {
  const a = p.aluguel;
  if (!contratoVale(a, mes)) return null;
  const ini = a.inicio.slice(0, 7), anos = Math.floor(monthDiff(ini, mes) / 12);
  if (!a.indice || a.indice === 'NENHUM' || !anos) return { valor: Number(a.valor), estimado: false, reajustes: anos };
  const n = ctx.get(a.indice), ate = addMonths(ini, anos * 12 - 1);
  return { valor: Number(a.valor) * Math.max(1, n.nivel(ate) / n.nivel(addMonths(ini, -1))), estimado: n.estimado(ate), reajustes: anos };
}
/** O mês mais antigo (até três atrás) do contrato mensal que já venceu e ainda não tem recebimento anotado. */
export function aluguelEmAberto(p, ctx) {
  const a = p.aluguel;
  if (a?.tipo !== 'mensal') return null;
  for (let i = -3; i <= 0; i++) {
    const mes = addMonths(ctx.hoje, i), v = valorAluguel(p, ctx, mes);
    if (!v || (p.venda?.data && p.venda.data.slice(0, 7) <= mes)) continue;
    const data = dataVencimento({ diaVencimento: a.dia }, mes);
    if (data < ctx.hojeData && data >= a.inicio && !(p.recebimentos || []).some(r => (r.mes || r.data.slice(0, 7)) === mes)) return { mes, data, valor: v.valor };
  }
  return null;
}

export function textoDias(d) {
  if (d === 0) return 'vence hoje';
  if (d === 1) return 'vence amanhã';
  if (d === -1) return 'venceu ontem';
  return d > 0 ? `vence em ${d} dias` : `venceu há ${-d} dias`;
}

/** Agenda .ics com as parcelas em aberto (importável no Google Agenda, Outlook, celular). */
export function gerarICS(data, ctx, agora = new Date()) {
  const cfg = data.settings?.alertas || {};
  const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/([;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const enc = new TextEncoder();
  const dobrar = (l) => { // RFC 5545: linhas de até 75 bytes
    const partes = []; let atual = '', bytes = 0;
    for (const ch of l) {
      const n = enc.encode(ch).length;
      if (bytes + n > 74) { partes.push(atual); atual = ''; bytes = 0; }
      atual += ch; bytes += n;
    }
    return [...partes, atual].join('\r\n ');
  };
  const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const stamp = agora.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Do Contrato a Chave//PT-BR', 'CALSCALE:GREGORIAN'];
  for (const p of data.imoveis || []) for (const par of calcularParcelas(p, ctx)) {
    if (par.pago || par.status === 'transferida') continue;
    const d = dataVencimento(p, par.vencimento);
    const antes = ehMensal(par) ? Number(cfg.diasMensal ?? 7) : Number(cfg.diasGrande ?? 30);
    const titulo = `${TIPOS_PARCELA[par.tipo]} - ${p.nome}: ${fmt.format(par.valorCorrigido)}${par.estimado ? ' (estimado)' : ''}`;
    l.push('BEGIN:VEVENT', `UID:${par.id}@meus-imoveis` /* não mudar: a agenda usa o UID para atualizar o evento */, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDias(d, 1).replace(/-/g, '')}`,
      `SUMMARY:${esc(titulo)}`, `DESCRIPTION:${esc(par.descricao || '')}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(titulo)}`, `TRIGGER:-P${antes}D`, 'END:VALARM', 'END:VEVENT');
  }
  l.push('END:VCALENDAR');
  return l.map(dobrar).join('\r\n') + '\r\n';
}

// ---------- geração de parcelas ----------
let _seq = 0;
export function novoId() { return Date.now().toString(36) + (_seq++).toString(36) + Math.random().toString(36).slice(2, 6); }

export function gerarSerie({ tipo, inicio, quantidade, intervalo = 1, valor, descricao = '' }) {
  const out = [];
  for (let i = 0; i < Number(quantidade); i++) {
    out.push({
      id: novoId(), tipo, vencimento: addMonths(inicio, i * Number(intervalo)),
      valorBase: Number(valor), descricao: descricao ? `${descricao} ${i + 1}/${quantidade}` : `${i + 1}/${quantidade}`,
      pago: null,
    });
  }
  return out;
}

export function novoImovel() {
  const hoje = ym();
  return {
    id: novoId(), nome: 'Novo imóvel', unidade: '', construtora: '', cidade: '', uf: 'SC',
    valorTotal: 0, dataContrato: `${hoje}-01`,
    indiceObra: 'CUB', cubProjeto: 'R8-N', cubDesoneracao: 'sem', sindusconId: null,
    mesBase: addMonths(hoje, -1), defasagem: 1,
    dataChaves: addMonths(hoje, 36), indicePosChaves: 'IPCA', jurosPosChaves: 0, semDeflacao: false,
    diaVencimento: 10, parcelas: [], custos: [], avaliacoes: [], anexos: [], venda: null, notas: '',
  };
}

/** Índices necessários por todos os imóveis (para atualização automática). */
export function indicesNecessarios(data) {
  const set = new Set(['CDI', 'TR', 'TXIMOB', 'EUR', 'BTC']);
  for (const p of data.imoveis || []) {
    for (const f of ['obra', 'pos']) { const k = indexKey(p, f); if (k) set.add(k); }
    if (INDICES_BCB[p.aluguel?.indice]) set.add(p.aluguel.indice);
  }
  return [...set];
}

// ---------- valores em reais digitados ----------
/** Lê "27.248,78", "27248,78", "27.248", "27248.78" e "27,248.78" (extratos em formato inglês). */
export function lerDinheiro(txt) {
  if (typeof txt === 'number') return txt;
  let s = String(txt ?? '').replace(/[R$€\s]/g, '').replace(/[.,]$/, '');
  const v = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (v >= 0 && p >= 0) s = v > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); // o último separador é o dos centavos
  else if (v >= 0) s = /^-?\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 27.248 = vinte e sete mil
  else if (/^-?\d{1,3}(\.\d{3})+\.\d{1,2}$/.test(s)) s = s.replace(/\.(?=.*\.)/g, ''); // 1.234.50: o último ponto é o dos centavos
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Põe os pontos de milhar enquanto a pessoa digita: 650000 → 650.000; 1234,5 → 1.234,5.
 * `ponto`: a pessoa digitou um ponto e ainda não dá para saber se é de milhar (650.000) ou de centavos (650.50).
 */
export function formatarDigitando(txt, cursor = txt.length, ponto = false) {
  const milhar = (d) => (d.replace(/^0+(?=\d)/, '')).replace(/\B(?=(\d{3})+$)/g, '.');
  const digitos = (s) => s.replace(/\D/g, ''), sinal = /^\s*-/.test(txt) ? '-' : '', v = txt.indexOf(','), p = txt.lastIndexOf('.');
  const pendente = ponto && v < 0 && p >= 0 && digitos(txt.slice(p)).length < 3 && digitos(txt.slice(0, p)) !== '';
  const corte = pendente ? p : v;
  const texto = sinal + (corte < 0 ? milhar(digitos(txt)) : `${milhar(digitos(txt.slice(0, corte))) || '0'}${txt[corte]}${digitos(txt.slice(corte)).slice(0, 2)}`);
  // o cursor continua com a mesma quantidade de algarismos à direita
  let direita = digitos(txt.slice(cursor)).length;
  const sobra = corte < 0 ? 0 : Math.max(0, digitos(txt.slice(corte)).length - 2);
  direita = Math.max(0, direita - sobra);
  let pos = texto.length;
  while (direita > 0 && pos > 0) if (/\d/.test(texto[--pos])) direita--;
  if (corte >= 0 && cursor <= corte && pos > texto.lastIndexOf(txt[corte])) pos = texto.lastIndexOf(txt[corte]);
  return { texto, cursor: pos, ponto: pendente };
}

// ---------- remessas em euro ----------
/**
 * Para onde foi cada pedaço da remessa. Com um imóvel só, "imovelId"; dividida, "partes: [{ id do imóvel, eur }]",
 * e os reais acompanham a proporção dos euros. O que não foi distribuído fica com imovelId null.
 */
export function partesRemessa(r) {
  const eur = Number(r.eur || 0), brl = Number(r.brl || 0);
  if (r.imovelId || !r.partes?.length || !(eur > 0)) return [{ imovelId: r.imovelId || null, eur, brl }];
  const partes = r.partes.map(x => ({ imovelId: x.id, eur: Number(x.eur || 0) })).filter(x => x.eur > 0), soma = partes.reduce((s, x) => s + x.eur, 0);
  const ajuste = soma > eur ? eur / soma : 1, sobra = eur - soma; // dois aparelhos podem ter dividido a mesma remessa ao mesmo tempo
  return [...partes.map(x => ({ ...x, eur: x.eur * ajuste })), ...(sobra > 0.005 ? [{ imovelId: null, eur: sobra }] : [])].map(x => ({ ...x, brl: brl * x.eur / eur }));
}
/** Total de cada pessoa que enviou, e quanto foi para cada imóvel. "Ana" e "ana " são a mesma pessoa. */
export function remessasPorPessoa(data) {
  const existe = new Set((data.imoveis || []).map(p => p.id)), pessoas = new Map();
  for (const r of [...(data.remessas || [])].sort((a, b) => String(b.data).localeCompare(String(a.data)))) {
    const nome = String(r.remetente || '').trim().replace(/\s+/g, ' '), chave = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!pessoas.has(chave)) pessoas.set(chave, { nome, quantidade: 0, eur: 0, brl: 0, destinos: new Map() });
    const p = pessoas.get(chave);
    p.quantidade++; p.eur += Number(r.eur || 0); p.brl += Number(r.brl || 0);
    for (const x of partesRemessa(r)) {
      const id = existe.has(x.imovelId) ? x.imovelId : null, d = p.destinos.get(id) || { imovelId: id, eur: 0, brl: 0 };
      d.eur += x.eur; d.brl += x.brl; p.destinos.set(id, d);
    }
  }
  const maior = (a, b) => b.eur - a.eur;
  return [...pessoas.values()].map(p => ({ ...p, destinos: [...p.destinos.values()].sort((a, b) => !a.imovelId - !b.imovelId || maior(a, b)) })).sort((a, b) => !a.nome - !b.nome || maior(a, b));
}
/**
 * Dinheiro enviado do exterior: cotação de cada remessa (reais recebidos ÷ euros enviados, já com as taxas)
 * e a diferença para a cotação média do mês (Banco Central). `ultima` é a cotação mais recente.
 */
export function resumoRemessas(data) {
  const ref = data.indices?.EUR?.valores || {};
  const lista = (data.remessas || []).map(r => {
    const eur = Number(r.eur || 0), brl = Number(r.brl || 0);
    const cotacao = eur > 0 && brl > 0 ? brl / eur : null, doMes = ref[String(r.data || '').slice(0, 7)] ?? null;
    return { ...r, eur, brl, cotacao, doMes, diferenca: cotacao && doMes ? cotacao / doMes - 1 : null };
  }).sort((a, b) => b.data.localeCompare(a.data));
  const eur = lista.reduce((s, r) => s + r.eur, 0), brl = lista.reduce((s, r) => s + r.brl, 0);
  const mesUltima = Object.keys(ref).sort().at(-1) || null;
  return { lista, eur, brl, cotacao: eur > 0 ? brl / eur : null, ultima: mesUltima ? ref[mesUltima] : null, mesUltima };
}

/**
 * O mesmo resultado, visto em euros. Cada pagamento usa a cotação das remessas do imóvel (da mais antiga para a
 * mais nova, recebidas até o mês do pagamento); o que elas não cobrem usa a cotação do mês do Banco Central.
 * O lucro é separado em duas partes: o que veio do imóvel (à sua cotação média) e o que veio do câmbio.
 */
export function resultadoEuro(saidas, recebido, fim, nivelEur, remessas, entradas = []) {
  if (!saidas.length || !nivelEur.primeiro) return null;
  const mes = (d) => d.slice(0, 7);
  const saldo = remessas.map(r => ({ mes: mes(r.data), data: r.data, brl: Number(r.brl || 0), cotacao: Number(r.brl || 0) / Number(r.eur || 0) }))
    .filter(r => r.brl > 0 && Number.isFinite(r.cotacao)).sort((a, b) => a.data.localeCompare(b.data));
  let investidoBrl = 0, investido = 0, coberto = 0;
  const fluxos = [];
  for (const f of [...saidas].sort((a, b) => a.data.localeCompare(b.data))) {
    let falta = -f.valor, eur = 0;
    investidoBrl += falta;
    for (const r of saldo) {
      if (falta <= 0.005) break;
      if (r.brl <= 0 || r.mes > mes(f.data)) continue;
      const usa = Math.min(falta, r.brl);
      r.brl -= usa; falta -= usa; coberto += usa; eur += usa / r.cotacao;
    }
    if (falta > 0.005) {
      if (mes(f.data) < nivelEur.primeiro) return null; // sem cotação para esse mês
      eur += falta / nivelEur.nivel(mes(f.data));
    }
    investido += eur;
    fluxos.push({ data: f.data, valor: -eur });
  }
  const cotacaoFim = nivelEur.nivel(mes(fim)), cotacaoMedia = investidoBrl / investido;
  if (entradas.some(r => mes(r.data) < nivelEur.primeiro)) return null;
  const alugueis = entradas.map(r => ({ data: r.data, valor: r.valor / nivelEur.nivel(mes(r.data)) })), aluguel = alugueis.reduce((s, r) => s + r.valor, 0);
  const recebidoEur = recebido / cotacaoFim, lucro = recebidoEur + aluguel - investido;
  const doImovel = (recebido + entradas.reduce((s, r) => s + r.valor, 0) - investidoBrl) / cotacaoMedia;
  return {
    investido, recebido: recebidoEur, lucro, roi: lucro / investido, tir: xirr([...fluxos, ...alugueis, { data: fim, valor: recebidoEur }]), aluguel,
    doImovel, doCambio: lucro - doImovel, cotacaoMedia, cotacaoFim, coberto, pctCoberto: coberto / investidoBrl,
  };
}

// ---------- atualizações ----------
/** true se a versão "nova" (ex.: "v0.7.0") é maior que a "atual" (ex.: "0.6.0"). */
export function versaoMaisNova(nova, atual) {
  const partes = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
  const [a, b] = [partes(nova), partes(atual)];
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
  return false;
}
