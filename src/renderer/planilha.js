// Converte os dados do app para as células da planilha do Google (puro, sem DOM: testável com node --test).
// A planilha recebe só o que se digita (células amarelas); as contas continuam nas fórmulas dela.
import * as E from './engine.js';

const IND = { CUB: 'CUB', 'INCC-DI': 'INCC-DI', 'INCC-M': 'INCC-M', IPCA: 'IPCA', IGPM: 'IGP-M', NENHUM: 'Sem correção', MESMO: 'Mesmo da obra' };
const ISENCAO = { unico: 'Único imóvel até R$ 440 mil', reinvestimento: 'Comprar outro em 180 dias' };
const CENARIO = { base: 'Base', otimista: 'Otimista', pessimista: 'Pessimista' };
const CATEGORIAS = ['ITBI', 'Escritura', 'Registro em cartório', 'Taxa de assessoria / SATI', 'Corretagem na compra', 'Condomínio', 'IPTU', 'Taxa de evolução de obra', 'Seguro', 'Reforma / acabamento', 'Mobília', 'Taxa de cessão', 'Outro'];
// estados sem CUB R8-N automático: a planilha tem uma coluna para cada um em "Índices manuais"
export const UFS_MANUAIS = ['SP', 'RS', 'MS', 'AL', 'TO', 'RO', 'SE', 'AP'];
export const MAX_IMOVEIS = 20;

/** Data como número de série da planilha (dias desde 30/12/1899): não depende de fuso horário. */
export function serial(data) {
  if (!data) return '';
  const [y, m, d] = data.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d || 1) / 86400000) + 25569;
}
const numero = (v) => (v == null || v === '' || isNaN(v) ? '' : Number(v));
const fracao = (v) => (numero(v) === '' ? '' : Number(v) / 100);

/** Nomes únicos: a planilha liga as parcelas ao imóvel pelo nome (sem diferenciar maiúsculas). */
function nomesUnicos(imoveis) {
  const usados = new Set();
  return imoveis.map((p, i) => {
    const base = String(p.nome || '').replace(/[*?~]/g, ' ').replace(/\s+/g, ' ').trim() || `Imóvel ${i + 1}`;
    let nome = base;
    for (let n = 2; usados.has(nome.toLowerCase()) || nome.toLowerCase() === 'todos'; n++) nome = `${base} (${n})`;
    usados.add(nome.toLowerCase());
    return nome;
  });
}

/** Quanto cada parcela do banco abate da dívida; a soma das não pagas é o saldo devedor de hoje. */
function amortizacoes(p, ctx) {
  const fin = p.financiamento;
  if (!fin) return {};
  const lista = p.parcelas.filter(x => x.origem === 'financiamento').sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  let ant = fin.valor;
  const out = {};
  for (const x of lista) { out[x.id] = ant - x.saldoDepois; ant = x.saldoDepois; }
  if (ctx.hoje < fin.mes) { // antes das chaves a dívida ainda é com a construtora, corrigida até hoje
    const hoje = E.saldoDevedor({ ...p, venda: null, parcelas: [] }, ctx);
    for (const id in out) out[id] *= hoje / fin.valor;
  }
  return out;
}

export function montarEnvio(data, ctx) {
  const lista = data.imoveis || [];
  if (lista.length > MAX_IMOVEIS) throw new Error(`A planilha comporta até ${MAX_IMOVEIS} imóveis`);
  const nomes = nomesUnicos(lista);
  const avisos = [];
  const imoveis = [], parcelas = [], custos = [], manuais = {};
  lista.forEach((p, i) => {
    const nome = nomes[i];
    const av = E.ultimaAvaliacao(p);
    const v = p.venda?.data && p.venda?.valor ? p.venda : {};
    imoveis.push([
      nome, p.uf || '', p.construtora || '', numero(p.valorTotal) || E.somaContrato(p), serial(p.dataContrato), IND[p.indiceObra] || 'Sem correção',
      serial(p.mesBase), Number(p.defasagem || 0), serial(p.dataChaves), IND[p.indicePosChaves] || 'Sem correção', Number(p.jurosPosChaves || 0) / 100,
      Number(p.diaVencimento) || 10, av ? numero(av.valor) : '', av ? serial(av.data) : '', serial(v.data), numero(v.valor),
      numero(v.corretagem), numero(v.outrosCustos), numero(v.saldoQuitado), numero(v.ir), ISENCAO[v.isencao] || 'Nenhuma', numero(v.valorReinvestido),
    ]);
    const amort = amortizacoes(p, ctx);
    for (const x of [...(p.parcelas || [])].sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.tipo.localeCompare(b.tipo))) {
      parcelas.push({
        id: x.id, amort: amort[x.id] ?? '',
        c: [nome, E.TIPOS_PARCELA[x.tipo] || 'Outro', serial(x.vencimento), numero(x.valorBase), x.corrige === false ? 'Não' : 'Sim',
          x.pago ? serial(x.pago.data || E.dataVencimento(p, x.vencimento)) : '', x.pago ? Number(x.pago.valor || 0) : '', x.descricao || ''],
      });
    }
    for (const c of p.custos || []) {
      custos.push([nome, serial(c.data), CATEGORIAS.includes(c.categoria) ? c.categoria : 'Outro', c.descricao || '', numero(c.valor), E.custoEntraNoIR(c) ? 'Sim' : 'Não']);
    }
    // CUB digitado no app vai para a coluna do estado
    for (const k of new Set([E.indexKey(p, 'obra'), E.indexKey(p, 'pos')])) {
      if (!k?.startsWith('CUB:')) continue;
      const [, uf, projeto, deson] = k.split(':');
      if (UFS_MANUAIS.includes(uf)) {
        const coluna = `CUB_${uf}`;
        if (manuais[coluna] && manuais[coluna].k !== k) avisos.push(`${nome}: a planilha guarda um CUB por estado, e outro imóvel de ${uf} usa um projeto-padrão diferente.`);
        else manuais[coluna] = { k, valores: Object.fromEntries(Object.entries(data.indices?.[k]?.valores || {}).filter(([m]) => m >= '2012-01').map(([m, val]) => [m.replace('-', ''), val])) };
      } else if (projeto !== 'R8-N' || deson !== 'sem') avisos.push(`${nome}: a planilha corrige pelo CUB R8-N sem desoneração, e este contrato usa ${projeto}${deson === 'com' ? ' desonerado' : ''}. Os valores vão diferir um pouco.`);
    }
    if (p.semDeflacao) avisos.push(`${nome}: a planilha não tem a opção "não reduzir com índice negativo".`);
  });
  const nomePorId = Object.fromEntries(lista.map((p, i) => [p.id, nomes[i]]));
  const remessas = [...(data.remessas || [])].sort((a, b) => a.data.localeCompare(b.data))
    .map(r => [serial(r.data), numero(r.eur), numero(r.brl), nomePorId[r.imovelId] || '', r.obs || '']);
  const s = data.settings || {}, pj = s.projecao || {}, fx = pj.taxasFixas || {};
  return {
    versao: 1, imoveis, parcelas, custos, remessas, avisos,
    manuais: Object.fromEntries(Object.entries(manuais).map(([c, x]) => [c, x.valores])),
    config: {
      cenario: CENARIO[pj.cenario] || 'Base', metodo: pj.modo === 'fixa' ? 'Taxa fixa' : 'Média dos últimos 12 meses',
      taxas: ['CUB', 'INCC-DI', 'INCC-M', 'IPCA', 'IGPM', 'CDI', 'TR'].map(k => fracao(fx[k])),
      corretagem: Number(s.corretagemPct || 0) / 100, dias: Number(s.alertas?.diasGrande ?? 30),
    },
  };
}
