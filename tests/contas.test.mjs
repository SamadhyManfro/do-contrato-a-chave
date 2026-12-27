import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/renderer/engine.js';
import * as C from '../src/renderer/contas.js';
import { lerCodigo, formatarCodigo } from '../src/renderer/pagamento.js';
import { criarPdf } from '../src/renderer/pdf.js';
import { lerLinha, lerImagem } from '../mobile/src/barras.js';

const perto = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
// índice que sobe 1% ao mês, publicado até jun/2026; CDI de 1% ao mês
const serie = (de, ate, r) => { const v = {}; E.monthRange(de, ate).forEach((m, i) => { v[m] = 100 * Math.pow(1 + r, i); }); return { tipo: 'nivel', valores: v }; };
const indices = { IPCA: serie('2024-01', '2026-06', 0.01), CDI: { tipo: 'percentual', valores: Object.fromEntries(E.monthRange('2024-01', '2026-06').map(m => [m, 1])) }, EUR: serie('2024-01', '2026-06', 0) };
const imovel = (q = {}) => ({ ...E.novoImovel(), nome: 'Teste', indiceObra: 'IPCA', mesBase: '2025-01', defasagem: 1, dataContrato: '2025-01-15', dataChaves: '2027-06', valorTotal: 100000, diaVencimento: 10,
  parcelas: E.gerarSerie({ tipo: 'mensal', inicio: '2025-02', quantidade: 24, valor: 1000 }), ...q });
const ctxDe = (settings = {}, hojeData = '2026-06-15') => E.criarContexto({ indices, settings }, { hojeData, hoje: hojeData.slice(0, 7) });

test('conferir cobrança: bate, cobra a mais e explica a defasagem diferente', () => {
  const p = imovel(), c = ctxDe(), par = E.calcularParcelas(p, c).find(x => x.vencimento === '2026-06');
  assert.equal(C.conferirCobranca(p, par, c, par.valorCorrigido + 0.5).bate, true);
  const mais = C.conferirCobranca(p, par, c, par.valorCorrigido + 37.77); assert.equal(mais.bate, false); perto(mais.diferenca, 37.77); assert.equal(mais.explicacao, null);
  assert.match(C.conferirCobranca(p, par, c, par.valorBase * E.fatorCorrecao({ ...p, defasagem: 2 }, '2026-06', c).fator).explicacao, /2 meses antes/);
  assert.match(C.conferirCobranca(p, par, c, 1000).explicacao, /valor-base/);
  assert.equal(C.conferirCobranca(p, par, c, 0), null);
});

test('atraso: multa uma vez, juros por dia, e fim de semana não conta', () => {
  const p = imovel(), c = ctxDe(), par = { ...E.calcularParcelas(p, c).find(x => x.vencimento === '2026-05'), valorCorrigido: 1000 }; // 10/05/2026 é domingo
  assert.equal(C.encargosAtraso(p, par, '2026-05-11').total, 1000);
  const e = C.encargosAtraso(p, par, '2026-06-09'); assert.equal(e.dias, 30); assert.equal(e.multa, 20); assert.equal(e.juros, 10); assert.equal(e.total, 1030);
  assert.equal(C.encargosAtraso({ ...p, multaAtraso: 0, jurosAtraso: 0 }, par, '2026-06-09').total, 1000);
});

test('antecipar: das últimas para trás, com desconto, e parcela dividida', () => {
  const p = imovel(), c = ctxDe(), f = E.fatorCorrecao(p, '2027-01', c, '2026-06').fator;
  const s = C.simularAntecipacao(p, c, { valor: 1000 * f * 0.9 * 2.5, ordem: 'ultimas', desconto: 10 });
  assert.deepEqual(s.itens.map(x => x.par.vencimento), ['2027-01', '2026-12', '2026-11']); assert.equal(s.inteiras, 2); perto(s.itens[2].parte, 0.5); assert.ok(s.economia > 0);
  const antes = p.parcelas.length, base = p.parcelas.reduce((t, x) => t + x.valorBase, 0), saldo = E.saldoDevedor(p, c);
  C.aplicarAntecipacao(p, s, '2026-06-15');
  assert.equal(p.parcelas.length, antes + 1); perto(p.parcelas.reduce((t, x) => t + x.valorBase, 0), base, 0.02); assert.equal(p.parcelas.filter(x => x.antecipada).length, 3);
  perto(saldo - E.saldoDevedor(p, c), 1000 * f * 2.5, 0.1);
  assert.equal(C.simularAntecipacao(p, c, { valor: 1e9 }).sobra > 0, true); assert.equal(C.simularAntecipacao(p, c, { valor: 0 }).itens.length, 0);
});

test('distrato: 25% ou 50%, uso do imóvel entregue e culpa da construtora', () => {
  const p = imovel({ indiceObra: 'NENHUM' }); for (const x of p.parcelas.slice(0, 10)) x.pago = { data: `${x.vencimento}-10`, valor: 1000 };
  const c = ctxDe();
  assert.equal(C.simularDistrato(p, c, { corretagem: 500 }).recebe, 7000); assert.equal(C.simularDistrato(p, c, { afetacao: true }).recebe, 5000);
  assert.equal(C.simularDistrato(p, c, { multaPct: 40 }).multa, 2500); assert.equal(C.simularDistrato(p, c, { multaPct: 10 }).recebe, 9000);
  assert.equal(C.simularDistrato(p, c, { culpa: 'construtora' }).recebe, 10000);
  p.entrega = { real: '2026-04-16' }; perto(C.simularDistrato(p, c).fruicao, 1000); // 60 dias de 0,5% de 100 mil
  const q = imovel(); q.parcelas[0].pago = { data: '2025-06-10', valor: 1000 }; perto(C.simularDistrato(q, c).corrigido, 1000 * Math.pow(1.01, 12));
});

test('entrega: tolerância de 180 dias, depois 1% do valor pago por mês', () => {
  const p = imovel({ dataChaves: '2025-10' }); for (const x of p.parcelas.slice(0, 10)) x.pago = { data: `${x.vencimento}-10`, valor: 1000 };
  const e = E.situacaoEntrega(p, ctxDe()); assert.equal(e.prevista, '2025-10-31'); assert.equal(e.limite, '2026-04-29'); assert.equal(e.diasAtraso, 47); perto(e.indenizacao, 10000 * 0.01 * 47 / 30);
  assert.ok(E.alertas({ imoveis: [p], settings: {} }, ctxDe()).some(x => x.tipo === 'entrega' && x.dias === -47));
  p.entrega = { real: '2026-01-20' }; assert.equal(E.situacaoEntrega(p, ctxDe()).passou, false); assert.equal(E.situacaoEntrega(p, ctxDe()).emAtraso, false);
  assert.equal(E.situacaoEntrega(imovel(), ctxDe()).passou, false);
});

test('imposto na venda: quem mora fora não tem redução nem isenção e paga no dia', () => {
  const venda = { data: '2026-06-01', valor: 200000, saldoQuitado: 0, isencao: 'unico' }, p = imovel({ venda });
  for (const x of p.parcelas.slice(0, 10)) x.pago = { data: `${x.vencimento}-10`, valor: 1000 };
  const br = E.analisar(p, ctxDe()).irEstimado, fora = E.analisar(p, ctxDe({ residencia: 'exterior' })).irEstimado;
  assert.equal(br.imposto, 0); assert.ok(br.fator < 1);
  assert.equal(fora.fator, 1); perto(fora.imposto, 190000 * 0.15); assert.equal(fora.vencimento, '2026-06-01'); assert.match(fora.aviso, /só para quem mora no Brasil/);
  p.venda.residencia = 'brasil'; assert.equal(E.analisar(p, ctxDe({ residencia: 'exterior' })).irEstimado.imposto, 0); // vale onde morava no dia da venda
});

test('aluguel: reajuste anual, mês sem recebimento, noites e entrada na rentabilidade', () => {
  const p = imovel({ aluguel: { tipo: 'mensal', valor: 2000, dia: 5, inicio: '2025-05-01', indice: 'IPCA' } }), c = ctxDe();
  assert.equal(E.valorAluguel(p, c, '2026-04').valor, 2000); perto(E.valorAluguel(p, c, '2026-05').valor, 2000 * Math.pow(1.01, 12)); assert.equal(E.valorAluguel(p, c, '2025-04'), null);
  assert.equal(E.aluguelEmAberto(p, c).mes, '2026-03');
  p.recebimentos = ['2026-03', '2026-04', '2026-05', '2026-06'].map(m => ({ id: m, mes: m, data: `${m}-05`, valor: 2000, taxas: 200, imposto: 0 })); assert.equal(E.aluguelEmAberto(p, c), null);
  p.parcelas[0].pago = { data: '2025-02-10', valor: 1000 };
  const com = E.analisar(p, c), sem = E.analisar({ ...p, recebimentos: [] }, c); perto(com.lucro - sem.lucro, 7200); perto(com.vsCdi - sem.vsCdi, 7200); assert.equal(com.investido, sem.investido); perto(com.cdiLiquido, sem.cdiLiquido);
  perto(com.emEuro.aluguel, 72); perto(com.emEuro.doImovel + com.emEuro.doCambio, com.emEuro.lucro);
  p.custos = [{ data: '2026-04-01', categoria: 'Condomínio', valor: 300 }, { data: '2026-04-01', categoria: 'Mobília', valor: 999 }];
  assert.equal(C.resumoAluguel(p, c, '2026').liquido, 8000 - 800 - 300);
  assert.equal(C.noites({ inicio: '2025-12-28', saida: '2026-01-04' }, '2026'), 3); assert.equal(C.noites({ inicio: '2025-12-28', saida: '2026-01-04' }, '2025'), 4);
});

test('resumo anual: situação em 31/12, ganho na venda e aluguel conforme onde mora', () => {
  const p = imovel({ custos: [{ id: 'c', data: '2025-03-01', categoria: 'ITBI', valor: 500 }], recebimentos: [{ id: 'r', data: '2026-02-05', valor: 1000, taxas: 100 }] });
  for (const x of p.parcelas.slice(0, 13)) x.pago = { data: `${x.vencimento}-10`, valor: 1000 };
  const d = { imoveis: [p], settings: {}, indices }, r = C.resumoAnual(d, ctxDe(), '2025'), i = r.imoveis[0];
  assert.equal(i.antes, 0); assert.equal(i.em, 11500); assert.equal(i.semComprovante, 11); assert.match(i.texto, /total pago até 31\/12\/2025: R\$ 11\.500,00/);
  assert.equal(C.resumoAnual(d, ctxDe(), '2026').imoveis[0].aluguel.estimado, null); assert.equal(C.resumoAnual(d, ctxDe({ residencia: 'exterior' }), '2026').imoveis[0].aluguel.estimado, 150);
  p.venda = { data: '2026-05-05', valor: 30000, saldoQuitado: 0 }; const v = C.resumoAnual(d, ctxDe(), '2026').imoveis[0]; assert.equal(v.em, 0); assert.equal(v.antes, 11500); assert.ok(v.ganho.imposto > 0);
  assert.equal(C.resumoAnual(d, ctxDe(), '2024').imoveis.length, 0); assert.deepEqual(C.anosComMovimento(d, '2026-06-15'), ['2026', '2025']);
});

test('vistoria: lista de conferência por cômodo', () => {
  const v = C.novaVistoria({ quartos: 2, banheiros: 1, varanda: false }), comodos = [...new Set(v.itens.map(x => x.comodo))];
  assert.ok(comodos.includes('Quarto 2') && comodos.includes('Banheiro') && !comodos.includes('Varanda')); assert.equal(new Set(v.itens.map(x => x.id)).size, v.itens.length);
});

// exemplos públicos: manual do Banco do Brasil, conta de arrecadação e manual do BR Code (Banco Central)
const BOLETO = '00190500954014481606906809350314337370000000100', BARRAS = '00193373700000001000500940144816060680935031';
const PIX = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D';
test('códigos de pagamento: boleto, conta e Pix, e recusa quando há erro de digitação', () => {
  const b = lerCodigo('00190.50095 40144.816069 06809.350314 3 37370000000100', '2008-01-05');
  assert.deepEqual([b.tipo, b.valor, b.vencimento, b.codigo], ['boleto', 1, '2007-12-31', BOLETO]); assert.deepEqual(lerCodigo(BARRAS, '2008-01-05'), b); assert.equal(formatarCodigo(b), '00190.50095 40144.816069 06809.350314 3 37370000000100');
  assert.equal(lerCodigo(BARRAS, '2032-08-01').vencimento, '2032-08-21'); // o mesmo fator, depois do recomeço de 2025
  for (let i = 0; i < 47; i++) assert.equal(lerCodigo(BOLETO.slice(0, i) + (Number(BOLETO[i]) + 1) % 10 + BOLETO.slice(i + 1), '2008-01-05'), null, `algarismo ${i}`);
  assert.equal(lerCodigo('846700000017435900240209024050002435842210108119', '2026-01-01').tipo, 'conta');
  assert.deepEqual([lerCodigo(PIX).tipo, lerCodigo(PIX).nome], ['pix', 'Fulano de Tal']); assert.equal(lerCodigo(PIX.replace('Fulano', 'Fulana')), null);
  for (const x of ['', 'abc', '123', 'https://exemplo.com', null]) assert.equal(lerCodigo(x, '2026-01-01'), null);
});

const LARGO = ['00110', '10001', '01001', '11000', '00101', '10100', '01100', '00011', '10010', '01010'];
/** Desenha o código como a câmera vê: modulo em pontos, borrado, com sombra e ruído. */
function desenhar(d, { modulo = 4.3, ruido = 6, sombra = 60, borrao = 1 } = {}) {
  let f = [1, 1, 1, 1]; for (let i = 0; i < d.length; i += 2) for (let k = 0; k < 5; k++) f.push(LARGO[d[i]][k] === '1' ? 3 : 1, LARGO[d[i + 1]][k] === '1' ? 3 : 1); f = [...f, 3, 1, 1];
  const ini = 90, n = Math.ceil(ini * 2 + f.reduce((a, b) => a + b, 0) * modulo), v = new Float64Array(n).fill(200); let x = ini;
  f.forEach((l, i) => { for (let q = Math.round(x); q < Math.round(x + l * modulo); q++) if (i % 2 === 0) v[q] = 40; x += l * modulo; });
  let s = 7; const acaso = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  return v.map((_, i) => { let t = 0, k = 0; for (let j = -borrao; j <= borrao; j++) if (v[i + j] != null) { t += v[i + j]; k++; } return Math.max(0, t / k - sombra * i / n + acaso() * ruido * 2); });
}
test('código de barras: lê a imagem com sombra, borrão, ruído e de cabeça para baixo', () => {
  for (const op of [{}, { modulo: 3, borrao: 1 }, { modulo: 6, borrao: 2, ruido: 12 }]) { const l = desenhar(BARRAS, op); assert.equal(lerLinha(l), BARRAS); assert.equal(lerLinha([...l].reverse()), BARRAS); }
  assert.equal(lerLinha(new Float64Array(800).map((_, i) => 100 + (i * 7919) % 90)), null);
  const l = desenhar(BARRAS), h = 40, img = (emPe) => { const w = emPe ? h : l.length, a = emPe ? l.length : h, data = new Uint8ClampedArray(w * a * 4).fill(220); for (let y = 0; y < a; y++) for (let x = 0; x < w; x++) data.fill(l[emPe ? y : x], (y * w + x) * 4, (y * w + x) * 4 + 3); return { data, width: w, height: a }; };
  for (const emPe of [false, true]) assert.equal(lerImagem(img(emPe), s => lerCodigo(s, '2026-01-01'))?.codigo, BOLETO);
});

test('PDF: estrutura correta, acentos e várias páginas', () => {
  const d = criarPdf({ titulo: 'Relatório (teste)', rodape: 'Rodapé' }); d.secao('Situação'); d.numeros([['Pago', 'R$ 1,00'], ['Falta', '—']]); d.barra(0.4, '40%');
  d.tabela([{ t: 'Nome', l: 2 }, { t: 'Valor', l: 1, num: true }], [...Array.from({ length: 120 }, (_, i) => [`Linha ${i} ção`, 'R$ 10,00']), { total: true, celulas: ['Total', 'R$ 1.200,00'] }]);
  d.fotos([{ jpeg: new Uint8Array([255, 216, 255, 217]), l: 10, a: 10, legenda: 'x' }]);
  const b = Buffer.from(d.pronto()), t = b.toString('latin1'); assert.ok(t.startsWith('%PDF-1.4') && t.endsWith('%%EOF')); assert.ok(Number(t.match(/\/Count (\d+)/)[1]) >= 3);
  const x = Number(t.match(/startxref\n(\d+)/)[1]); assert.ok(t.slice(x).startsWith('xref')); // cada objeto está onde a tabela diz
  [...t.slice(x).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(t.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
});
