// Contas das funções extras: conferência da cobrança, atraso, antecipação, distrato, aluguel e resumo anual do imposto.
// Puro (sem DOM), como o engine.js: testável com node --test.
import * as E from './engine.js';

const cent = (v) => Math.round((Number(v) || 0) * 100) / 100;
const pctOu = (v, padrao) => v === '' || v == null || !(Number(v) >= 0) ? padrao : Number(v);
const soma = (l, f) => l.reduce((s, x) => s + (Number(f(x)) || 0), 0);

// ---------- conferir o valor cobrado ----------
/**
 * Compara o valor do boleto com o calculado pelo índice. `esperado` já inclui multa e juros, se houver atraso.
 * Quando não bate, procura uma regra diferente do contrato que explique a cobrança.
 */
export function conferirCobranca(p, par, ctx, cobrado, esperado = par.valorCorrigido) {
  cobrado = Number(cobrado) || 0;
  if (!(cobrado > 0) || !(esperado > 0)) return null;
  const diferenca = cent(cobrado - esperado), fracao = cobrado / esperado - 1;
  // até 0,1% (ou R$ 1) é arredondamento do índice ou do valor-base
  const bate = Math.abs(diferenca) <= Math.max(1, esperado * 0.001);
  let explicacao = null;
  if (!bate && par.corrige !== false) {
    const extra = esperado - par.valorCorrigido, atual = Number(p.defasagem || 0), perto = (v) => Math.abs(v + extra - cobrado) <= Math.max(1, cobrado * 0.0005);
    const valor = (q) => Number(par.valorBase || 0) * E.fatorCorrecao({ ...p, ...q }, par.vencimento, ctx).fator;
    if (perto(Number(par.valorBase || 0))) explicacao = 'O valor cobrado é o valor-base, sem a correção.';
    for (const d of [0, 1, 2, 3]) if (!explicacao && d !== atual && perto(valor({ defasagem: d }))) explicacao = `O valor bate se o índice usado for ${d === 0 ? 'o do próprio mês do vencimento' : `o de ${d} ${d === 1 ? 'mês' : 'meses'} antes`}. No app, o contrato está com ${atual} ${atual === 1 ? 'mês' : 'meses'} de defasagem.`;
    for (const m of [-2, -1, 1, 2]) if (!explicacao && p.mesBase && perto(valor({ mesBase: E.addMonths(p.mesBase, m) }))) explicacao = `O valor bate se o mês-base for ${E.fmtMes(E.addMonths(p.mesBase, m))}. No app, está ${E.fmtMes(p.mesBase)}.`;
    if (!explicacao && p.semDeflacao === false && perto(valor({ semDeflacao: true }))) explicacao = 'O valor bate se a deflação não for aplicada.';
  }
  return { cobrado, esperado: cent(esperado), diferenca, fracao, bate, estimado: !!par.estimado, explicacao };
}

// ---------- atraso ----------
/** Vencimento em sábado ou domingo: pagar na segunda não é atraso (Lei 7.089/1983). Feriados não entram na conta. */
export function proximoDiaUtil(d) {
  while ([0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) d = E.addDias(d, 1);
  return d;
}
/** Multa (uma vez) e juros por dia, sobre o valor corrigido da parcela. Os percentuais vêm do contrato. */
export function encargosAtraso(p, par, data) {
  const vence = E.dataVencimento(p, par.vencimento), multaPct = pctOu(p.multaAtraso, 2), jurosPct = pctOu(p.jurosAtraso, 1), base = cent(par.valorCorrigido);
  const dias = data && data > proximoDiaUtil(vence) ? E.diasEntre(vence, data) : 0;
  const multa = dias ? cent(base * multaPct / 100) : 0, juros = cent(base * jurosPct / 100 * dias / 30);
  return { vence, dias, multaPct, jurosPct, base, multa, juros, total: cent(base + multa + juros) };
}

// ---------- antecipar parcelas da construtora ----------
const irAplicacao = (dias) => dias <= 180 ? 0.225 : dias <= 360 ? 0.2 : dias <= 720 ? 0.175 : 0.15;
export const antecipaveis = (p, ctx) => E.calcularParcelas(p, ctx).filter(x => !x.pago && x.status !== 'transferida' && x.origem !== 'financiamento' && x.vencimento > ctx.hoje);
/**
 * Usa `valor` para pagar hoje parcelas futuras, das últimas para trás ou das próximas para a frente.
 * Cada parcela custa o valor corrigido até hoje, menos o desconto. A última pode ser paga em parte.
 */
export function simularAntecipacao(p, ctx, { valor, ordem = 'ultimas', desconto = 0 }) {
  const lista = antecipaveis(p, ctx), d = Math.min(99, Math.max(0, Number(desconto) || 0)) / 100, cdi = ctx.get('CDI');
  if (ordem === 'ultimas') lista.reverse();
  let resta = Math.max(0, Number(valor) || 0);
  const itens = [];
  for (const par of lista) {
    if (resta < 0.01) break;
    const hoje = Number(par.valorBase || 0) * (par.corrige !== false ? E.fatorCorrecao(p, par.vencimento, ctx, ctx.hoje).fator : 1), preco = hoje * (1 - d);
    if (!(preco > 0)) continue;
    const parte = Math.min(1, resta / preco), pago = preco * parte, venc = E.dataVencimento(p, par.vencimento), dias = E.diasEntre(ctx.hojeData, venc);
    const rende = pago * (cdi.nivel(par.vencimento) / cdi.nivel(ctx.hoje) - 1) * (1 - irAplicacao(dias));
    itens.push({ par, parte: parte > 0.99999 ? 1 : parte, pago: cent(pago), base: Number(par.valorBase || 0) * parte, previsto: par.valorCorrigido * parte, noCdi: pago + rende });
    resta -= pago;
  }
  const usado = cent(soma(itens, x => x.pago)), previsto = soma(itens, x => x.previsto), noCdi = soma(itens, x => x.noCdi);
  return { itens, usado, sobra: cent(Math.max(0, resta)), previsto, economia: previsto - usado, noCdi, ganhoCdi: noCdi - usado, vantagem: previsto - noCdi,
    inteiras: itens.filter(x => x.parte === 1).length, total: lista.length, custoTotal: cent(soma(lista, x => Number(x.valorBase || 0) * (x.corrige !== false ? E.fatorCorrecao(p, x.vencimento, ctx, ctx.hoje).fator : 1) * (1 - d))) };
}
/** Marca como pagas as parcelas da simulação; a paga em parte é dividida em duas. */
export function aplicarAntecipacao(p, sim, data) {
  for (const { par, parte, pago, base } of sim.itens) {
    const orig = p.parcelas.find(x => x.id === par.id);
    if (!orig || orig.pago) continue;
    if (parte === 1) Object.assign(orig, { pago: { data, valor: pago }, antecipada: true });
    else {
      orig.valorBase = cent(orig.valorBase - base);
      p.parcelas.push({ ...orig, id: E.novoId(), valorBase: cent(base), descricao: `${orig.descricao ? orig.descricao + ' ' : ''}(parte antecipada)`, pago: { data, valor: pago }, antecipada: true, codigo: undefined });
    }
  }
}

// ---------- distrato ----------
export const LEI_DISTRATO = '2018-12-28';
/**
 * Desistência do comprador (Lei 13.786/2018, art. 67-A): valor pago corrigido pelo índice, menos corretagem e multa de
 * até 25% (50% com patrimônio de afetação) e, se o imóvel já foi entregue, 0,5% ao mês do valor do contrato pelo uso.
 * `culpa: 'construtora'` (atraso além da tolerância, art. 43-A): devolução total, sem descontos.
 */
export function simularDistrato(p, ctx, { culpa = 'comprador', afetacao = false, multaPct, corretagem = 0, outros = 0, multaConstrutora = 0 } = {}) {
  const semJuros = { ...p, jurosPosChaves: 0 }, fator = (m) => E.fatorCorrecao(semJuros, m, ctx, m).fator, hoje = fator(ctx.hoje);
  const pagas = (p.parcelas || []).filter(x => x.pago && x.origem !== 'financiamento');
  const pago = soma(pagas, x => x.pago.valor), corrigido = soma(pagas, x => Number(x.pago.valor || 0) * hoje / fator((x.pago.data || x.vencimento).slice(0, 7)));
  const maximo = afetacao ? 50 : 25, usada = Math.min(maximo, pctOu(multaPct, maximo));
  if (culpa === 'construtora') {
    const extra = Number(multaConstrutora) || 0;
    return { culpa, pago, corrigido, corretagem: 0, multa: 0, multaPct: 0, maximo, fruicao: 0, outros: 0, extra, recebe: corrigido + extra, prazo: 'até 60 dias depois do distrato' };
  }
  const contrato = Number(p.valorTotal || E.somaContrato(p)) * hoje, diasUso = p.entrega?.real && p.entrega.real < ctx.hojeData ? E.diasEntre(p.entrega.real, ctx.hojeData) : 0;
  const multa = corrigido * usada / 100, fruicao = contrato * 0.005 * diasUso / 30, corr = Number(corretagem) || 0, out = Number(outros) || 0;
  const recebe = Math.max(0, corrigido - corr - multa - fruicao - out);
  return { culpa, pago, corrigido, corretagem: corr, multa, multaPct: usada, maximo, fruicao, diasUso, outros: out, extra: 0, recebe, perde: Math.max(0, pago - recebe),
    prazo: afetacao ? 'até 30 dias depois do habite-se' : 'até 180 dias depois do distrato' };
}

// ---------- aluguel ----------
export const DESPESAS_ALUGUEL = ['Condomínio', 'IPTU'];
/** Noites ocupadas dentro do ano (a noite do dia da saída não conta). */
export function noites(r, ano) {
  if (!r.inicio || !r.saida || r.saida <= r.inicio) return 0;
  const de = r.inicio > `${ano}-01-01` ? r.inicio : `${ano}-01-01`, ate = r.saida < `${Number(ano) + 1}-01-01` ? r.saida : `${Number(ano) + 1}-01-01`;
  return Math.max(0, E.diasEntre(de, ate));
}
export function resumoAluguel(p, ctx, ano) {
  const l = (p.recebimentos || []).filter(r => r.data.startsWith(ano)), bruto = soma(l, r => r.valor), taxas = soma(l, r => r.taxas), imposto = soma(l, r => r.imposto);
  const despesas = soma((p.custos || []).filter(c => c.data.startsWith(ano) && DESPESAS_ALUGUEL.includes(c.categoria)), c => c.valor);
  const dormidas = soma(p.recebimentos || [], r => noites(r, ano)), inicioAno = `${ano}-01-01`, fimAno = `${Number(ano) + 1}-01-01`, amanha = E.addDias(ctx.hojeData, 1);
  const primeira = (p.recebimentos || []).map(r => r.inicio || r.data).sort()[0] || inicioAno, de = [inicioAno, p.entrega?.real || '', primeira].sort().at(-1), ate = amanha < fimAno ? amanha : fimAno;
  const disponiveis = Math.max(0, E.diasEntre(de, ate)), liquido = bruto - taxas - imposto - despesas;
  return { lista: l, bruto, taxas, imposto, despesas, liquido, noites: dormidas, ocupacao: disponiveis > 0 && dormidas ? Math.min(1, dormidas / disponiveis) : null, diaria: dormidas ? bruto / dormidas : null };
}

// ---------- resumo anual do imposto ----------
/** Custo do imóvel para a Receita até uma data: o que foi pago de fato, sem seguros e tarifas do banco. */
export function custoAte(p, data) {
  const parcelas = soma((p.parcelas || []).filter(x => x.pago && (x.pago.data || E.dataVencimento(p, x.vencimento)) <= data), x => Number(x.pago.valor || 0) - Number(x.encargos || 0));
  return parcelas + soma((p.custos || []).filter(c => E.custoEntraNoIR(c) && c.data <= data), c => c.valor);
}
export function anosComMovimento(data, hojeData) {
  const anos = new Set([hojeData.slice(0, 4), String(Number(hojeData.slice(0, 4)) - 1)]);
  for (const p of data.imoveis || []) {
    for (const x of p.parcelas || []) if (x.pago?.data) anos.add(x.pago.data.slice(0, 4));
    for (const x of [...(p.custos || []), ...(p.recebimentos || [])]) anos.add(x.data.slice(0, 4));
    if (p.venda?.data) anos.add(p.venda.data.slice(0, 4));
  }
  return [...anos].filter(a => a <= hojeData.slice(0, 4)).sort().reverse();
}
/** O que declarar (quem mora no Brasil) ou guardar (quem mora fora) de cada imóvel em um ano. */
export function resumoAnual(data, ctx, ano) {
  const fim = `${ano}-12-31`, antes = `${Number(ano) - 1}-12-31`, fora = ctx.residencia === 'exterior', dia = (d) => d.split('-').reverse().join('/');
  const reais = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/\u00a0/g, ' ');
  const imoveis = [];
  for (const p of data.imoveis || []) {
    const vendidoAntes = p.venda?.data && p.venda.data <= antes, comprado = !p.dataContrato || p.dataContrato <= fim;
    if (vendidoAntes || !comprado) continue;
    const vendido = p.venda?.data && p.venda.data <= fim && p.venda.data <= ctx.hojeData, em = custoAte(p, fim);
    const a = vendido ? E.analisar(p, ctx) : null, al = resumoAluguel(p, ctx, ano), pagas = (p.parcelas || []).filter(x => x.pago?.data?.startsWith(ano));
    const comDoc = new Set((p.anexos || []).filter(x => x.categoria !== 'Boleto').map(x => x.parcelaId)), todasPagas = (p.parcelas || []).filter(x => x.pago && (x.pago.data || '') <= fim);
    const local = [p.unidade, p.nome, p.cidade && `${p.cidade}/${p.uf}`].filter(Boolean).join(', ');
    const texto = [`Imóvel na planta: ${local}`, p.dataContrato && `contrato de ${dia(p.dataContrato)}${p.construtora ? ` com ${p.construtora}` : ''}`, p.valorTotal && `valor do contrato ${reais(p.valorTotal)}`,
      vendido ? `vendido em ${dia(p.venda.data)} por ${reais(p.venda.valor)}` : `total pago até ${dia(fim)}: ${reais(em)}`].filter(Boolean).join('; ') + '.';
    imoveis.push({ p, antes: cent(custoAte(p, antes)), em: vendido ? 0 : cent(em), pagoNoAno: cent(soma(pagas, x => x.pago.valor)), vendido: !!vendido,
      ganho: a ? { valor: a.valorMercado, bruto: a.irEstimado.ganhoBruto, imposto: a.ir, informado: a.irInformado, vencimento: a.irEstimado.vencimento, fora: a.irEstimado.fora } : null,
      aluguel: al.lista.length ? { bruto: al.bruto, taxas: al.taxas, despesas: al.despesas, pago: al.imposto, base: Math.max(0, al.bruto - al.taxas - al.despesas), estimado: fora ? cent(al.bruto * 0.15) : null } : null,
      semComprovante: todasPagas.filter(x => !comDoc.has(x.id)).length, pagas: todasPagas.length, texto });
  }
  return { ano, fora, imoveis, antes: cent(soma(imoveis, x => x.antes)), em: cent(soma(imoveis, x => x.em)) };
}

// ---------- obra ----------
/** Mês em que a obra chegaria a 100% se seguir no ritmo das anotações. */
export function previsaoObra(p) {
  const l = [...(p.andamento || [])].filter(x => x.data).sort((a, b) => a.data.localeCompare(b.data)), a = l[0], b = l.at(-1);
  if (!a || a === b || !(b.pct > a.pct) || b.pct >= 100) return null;
  const dias = E.diasEntre(a.data, b.data); if (dias < 20) return null; // pouco tempo para medir o ritmo
  const resta = (100 - b.pct) / ((b.pct - a.pct) / dias); if (resta > 7300) return null;
  const mes = E.addDias(b.data, Math.round(resta)).slice(0, 7);
  return { mes, depois: p.dataChaves ? E.monthDiff(p.dataChaves, mes) : 0 };
}

// ---------- vistoria ----------
const COMODOS = {
  'Entrada e sala': ['Porta, fechadura e chaves', 'Piso e rodapé', 'Paredes, teto e pintura', 'Janelas: abrem, fecham e vedam', 'Tomadas e interruptores'],
  'Cozinha': ['Piso e azulejos', 'Torneira e água quente', 'Ralo e escoamento', 'Ponto de gás', 'Tomadas e interruptores'],
  'Área de serviço': ['Piso e azulejos', 'Tanque e torneiras', 'Ralo e escoamento', 'Ponto da máquina de lavar'],
  'Banheiro': ['Piso, azulejos e rejunte', 'Vaso e descarga', 'Chuveiro e água quente', 'Ralo: a água corre para ele', 'Porta e janela'],
  'Quarto': ['Porta e fechadura', 'Piso e rodapé', 'Paredes, teto e pintura', 'Janela e persiana', 'Tomadas e ponto de ar-condicionado'],
  'Varanda': ['Guarda-corpo firme', 'Piso e caimento da água', 'Portas de vidro'],
  'Geral': ['Quadro de luz identificado', 'Registros de água', 'Medidas iguais às da planta', 'Vaga de garagem e depósito', 'Manual do proprietário entregue'],
};
export function novaVistoria({ quartos = 2, banheiros = 1, varanda = true, data = '' } = {}) {
  const itens = [], por = (nome, base) => { for (const item of COMODOS[base]) itens.push({ id: E.novoId(), comodo: nome, item, estado: '', nota: '' }); };
  const varios = (n, base) => { for (let i = 1; i <= n; i++) por(n > 1 ? `${base} ${i}` : base, base); };
  por('Entrada e sala', 'Entrada e sala'); por('Cozinha', 'Cozinha'); por('Área de serviço', 'Área de serviço');
  varios(Math.min(8, Math.max(0, Number(quartos) || 0)), 'Quarto'); varios(Math.min(8, Math.max(0, Number(banheiros) || 0)), 'Banheiro');
  if (varanda) por('Varanda', 'Varanda');
  por('Geral', 'Geral');
  return { data, itens };
}
