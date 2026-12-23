// Aba "Resumo" da planilha de registro: os números da aba Resumo de cada imóvel (puro, sem DOM: testável com node --test).
import * as E from './engine.js';

const COLUNAS = [['Imóvel', 'texto'], ['Situação', 'texto'], ['Valor do contrato', 'reais'], ['Pago até agora', 'reais'], ['% pago', 'pct'], ['Parcelas pagas', 'texto'],
  ['Saldo devedor hoje', 'reais'], ['Ainda a pagar (previsto)', 'reais'], ['Próxima parcela', 'texto'], ['Valor da próxima', 'reais'], ['Chaves', 'texto']];
const cent = (n) => Math.round((Number(n) || 0) * 100) / 100;
const data = (d) => d.split('-').reverse().join('/');

export function montarResumo(dados, ctx) {
  const linhas = (dados.imoveis || []).map(p => {
    const a = E.analisar(p, ctx), vendido = !!p.venda?.data;
    const prox = E.calcularParcelas(p, ctx).find(x => !x.pago && x.status !== 'transferida');
    return [p.nome || 'Sem nome', vendido ? `Vendido em ${data(p.venda.data)}` : 'Em andamento', cent(p.valorTotal || a.totalBaseContrato), cent(a.totalPagoParcelas), vendido ? '' : a.pctPago,
      `${a.parcelasPagas} de ${a.parcelasTotal}`, vendido ? 0 : cent(a.saldoHoje), cent(a.totalPrevistoRestante),
      prox ? `${data(E.dataVencimento(p, prox.vencimento))} (${E.TIPOS_PARCELA[prox.tipo]})` : 'Nenhuma', prox ? cent(prox.valorCorrigido) : '', p.dataChaves ? E.fmtMes(p.dataChaves) : ''];
  });
  return { colunas: COLUNAS, linhas };
}
