import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/renderer/engine.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('meses', () => {
  assert.equal(E.addMonths('2026-11', 3), '2027-02');
  assert.equal(E.addMonths('2026-01', -1), '2025-12');
  assert.equal(E.monthDiff('2025-12', '2026-02'), 2);
  assert.deepEqual(E.monthRange('2026-11', '2027-01'), ['2026-11', '2026-12', '2027-01']);
});

const data = {
  settings: { projecao: { modo: 'media12', cenario: 'base' } },
  indices: {
    'CUB:SC:R8-N:sem': { tipo: 'nivel', valores: { '2026-01': 100, '2026-02': 101, '2026-03': 102.01 } },
    'IPCA': { tipo: 'percentual', valores: { '2026-01': 1, '2026-02': 1, '2026-03': 1 } },
    'CDI': { tipo: 'percentual', valores: { '2026-01': 1, '2026-02': 1, '2026-03': 1 } },
  },
};

test('correção pelo CUB com defasagem e projeção', () => {
  const ctx = E.criarContexto(data, { hoje: '2026-03' });
  const p = { indiceObra: 'CUB', uf: 'SC', cubProjeto: 'R8-N', cubDesoneracao: 'sem', mesBase: '2026-01', defasagem: 1, dataChaves: '2030-01' };
  // vence 2026-03, usa CUB de 2026-02 => 101/100
  near(E.fatorCorrecao(p, '2026-03', ctx).fator, 1.01);
  assert.equal(E.fatorCorrecao(p, '2026-03', ctx).estimado, false);
  // vence 2026-05 => CUB 2026-04 (projetado a 1% a.m.) => 1.030301
  const r = E.fatorCorrecao(p, '2026-05', ctx);
  near(r.fator, 1.030301, 1e-9);
  assert.equal(r.estimado, true);
});

test('troca de índice após as chaves + juros', () => {
  const ctx = E.criarContexto(data, { hoje: '2026-03' });
  const p = { indiceObra: 'CUB', uf: 'SC', cubProjeto: 'R8-N', cubDesoneracao: 'sem', mesBase: '2026-01', defasagem: 0, dataChaves: '2026-02', indicePosChaves: 'IPCA', jurosPosChaves: 1 };
  // até chaves: CUB 2026-02/2026-01 = 1.01; depois IPCA 2026-03/2026-02 = 1.01; juros 1 mês 1%
  near(E.fatorCorrecao(p, '2026-03', ctx).fator, 1.01 * 1.01 * 1.01, 1e-9);
});

test('xirr simples', () => {
  const r = E.xirr([{ data: '2025-01-01', valor: -1000 }, { data: '2026-01-01', valor: 1100 }]);
  near(r, 0.1, 1e-4);
});

test('análise: pagamentos, saldo e lucro', () => {
  const ctx = E.criarContexto(data, { hoje: '2026-03' });
  const p = {
    ...E.novoImovel(), indiceObra: 'NENHUM', mesBase: '2026-01', dataChaves: '2027-01', valorTotal: 300,
    parcelas: [
      { id: 'a', tipo: 'mensal', vencimento: '2026-01', valorBase: 100, pago: { data: '2026-01-10', valor: 100 } },
      { id: 'b', tipo: 'mensal', vencimento: '2026-02', valorBase: 100, pago: { data: '2026-02-10', valor: 100 } },
      { id: 'c', tipo: 'balao', vencimento: '2026-06', valorBase: 100, pago: null },
    ],
    custos: [{ id: 'x', data: '2026-01-15', descricao: 'ITBI', valor: 10 }],
    venda: { data: '2026-03-10', valor: 400, corretagem: 20, outrosCustos: 0, ir: 0 },
  };
  const a = E.analisar(p, ctx);
  assert.equal(a.investido, 210);
  near(a.saldoQuitado, 100);
  near(a.recebidoLiquido, 280);
  near(a.lucro, 70);
  assert.ok(a.tir > 1); // retorno alto em 2 meses
  // parcela após a venda vira "transferida"
  assert.equal(E.calcularParcelas(p, ctx).find(x => x.id === 'c').status, 'transferida');
});

test('imóvel vendido não cobra parcelas em aberto, nem as vencidas', () => {
  const p = { ...E.novoImovel(), id: 'v', nome: 'V', indiceObra: 'NENHUM', indicePosChaves: 'NENHUM', diaVencimento: 16, valorTotal: 400, parcelas: [
    { id: 'a', tipo: 'mensal', vencimento: '2026-01', valorBase: 100, pago: { data: '2026-01-16', valor: 100 } },
    { id: 'b', tipo: 'mensal', vencimento: '2026-02', valorBase: 100, pago: null },
    { id: 'c', tipo: 'mensal', vencimento: '2026-03', valorBase: 100, pago: null },
    { id: 'd', tipo: 'mensal', vencimento: '2026-04', valorBase: 100, pago: null }] };
  const ctx = E.criarContexto(data, { hojeData: '2026-03-22' });
  const status = (venda) => E.calcularParcelas({ ...p, venda }, ctx).map(x => x.status).join();
  assert.equal(status(null), 'pago,atrasada,atrasada,prevista');
  const venda = { data: '2026-03-22', valor: 500, saldoQuitado: 0, ir: 0 };
  assert.equal(status(venda), 'pago,transferida,transferida,transferida');
  const vendido = { ...p, venda };
  assert.equal(E.alertas({ ...data, imoveis: [vendido] }, ctx).filter(x => x.tipo !== 'ir').length, 0);
  assert.equal(E.analisar(vendido, ctx).totalPrevistoRestante, 0);
  near(E.analisar(vendido, ctx).lucro, 400);
  near(E.analisar({ ...vendido, venda: { ...venda, saldoQuitado: '' } }, ctx).saldoQuitado, 300); // o saldo automático continua contando as vencidas
  // venda marcada para o futuro: as que vencem até lá ainda são suas
  assert.equal(status({ ...venda, data: '2026-04-20' }), 'pago,atrasada,atrasada,prevista');
});

test('remessas em euro: cotação, média ponderada e diferença para o mês', () => {
  const s = E.resumoRemessas({ indices: { EUR: { valores: { '2026-01': 6, '2026-02': 6.4 } } }, remessas: [
    { id: 'a', data: '2026-01-15', eur: 1000, brl: 5940 }, { id: 'b', data: '2026-02-10', eur: 3000, brl: 19200 }, { id: 'c', data: '2019-02-10', eur: 0, brl: 10 }] });
  assert.deepEqual(s.lista.map(r => r.id), ['b', 'a', 'c']);
  near(s.lista[1].cotacao, 5.94); near(s.lista[1].diferenca, -0.01); near(s.lista[0].diferenca, 0);
  assert.equal(s.lista[2].cotacao, null); assert.equal(s.lista[2].doMes, null);
  near(E.resumoRemessas({ remessas: [{ data: '2026-01-01', eur: 1000, brl: 5940 }, { data: '2026-01-02', eur: 3000, brl: 19200 }] }).cotacao, 6.285);
  assert.equal(E.resumoRemessas({}).cotacao, null); assert.equal(s.ultima, 6.4);
  assert.equal(E.lerDinheiro('€ 1.000,50'), 1000.5);
});

test('gerar série de balões', () => {
  const s = E.gerarSerie({ tipo: 'balao', inicio: '2026-06', quantidade: 3, intervalo: 6, valor: 5000 });
  assert.deepEqual(s.map(x => x.vencimento), ['2026-06', '2026-12', '2027-06']);
});

test('IR: faixas progressivas', () => {
  near(E.impostoProgressivo(100000), 15000);
  near(E.impostoProgressivo(6e6), 5e6 * 0.15 + 1e6 * 0.175);
  near(E.impostoProgressivo(40e6), 750000 + 875000 + 4e6 + 2.25e6);
  assert.equal(E.impostoProgressivo(0), 0);
});

test('IR: redução, custos dedutíveis e prazos', () => {
  near(E.fatorReducao('2025-01', '2027-01'), Math.pow(1.0035, -24));
  near(E.fatorReducao('1990-01', '2005-12'), Math.pow(1.006, -118));
  const p = { dataContrato: '2026-03-01', dataChaves: '2026-01', custos: [
    { data: '2026-03-02', categoria: 'ITBI', valor: 10 }, { data: '2026-03-02', categoria: 'IPTU', valor: 99 },
    { data: '2026-03-02', categoria: 'Outro', valor: 5, noIR: true }] };
  const base = { valorVenda: 1000, corretagem: 60, saldoQuitado: 300, parcelasPagas: 200, dataVenda: '2026-03-10' };
  const r = E.calcularIR(p, base);
  assert.equal(r.custoAquisicao, 515); near(r.ganhoBruto, 425); near(r.imposto, 63.75);
  assert.equal(r.vencimento, '2026-04-30');
  assert.equal(r.prazoReinvestir, '2026-09-06');
  assert.equal(E.prazoDARF('2026-12-15'), '2027-01-29'); // 31/01/2027 é domingo
  assert.equal(E.calcularIR(p, { ...base, isencao: 'unico' }).imposto, 0);
  near(E.calcularIR(p, { ...base, isencao: 'reinvestimento', valorReinvestido: 470 }).imposto, 63.75 / 2);
  assert.equal(E.calcularIR(p, { ...base, isencao: 'reinvestimento', valorReinvestido: '' }).imposto, 0);
  assert.ok(E.calcularIR(p, { ...base, valorVenda: 500000, isencao: 'unico' }).imposto > 0);
  assert.equal(E.calcularIR(p, { ...base, valorVenda: 100 }).imposto, 0); // prejuízo
});

const comParcelas = () => ({ ...E.novoImovel(), id: 'p', nome: 'Casa, A', indiceObra: 'NENHUM', dataContrato: '2026-01-01', dataChaves: '2027-01', valorTotal: 300, diaVencimento: 31, parcelas: [
  { id: 'a', tipo: 'mensal', vencimento: '2026-02', valorBase: 100, pago: null },
  { id: 'b', tipo: 'mensal', vencimento: '2026-04', valorBase: 100, pago: null },
  { id: 'c', tipo: 'balao', vencimento: '2026-04', valorBase: 100, pago: null }] });

test('venda simulada no futuro paga as parcelas até lá', () => {
  const ctx = E.criarContexto(data, { hojeData: '2026-02-10' });
  const a = E.analisar(comParcelas(), ctx, { dataSimulacao: '2026-03-15', valorMercado: 500 });
  assert.equal(a.totalPagoParcelas, 100); near(a.saldoQuitado, 200);
  near(a.lucro, 200 - a.ir); assert.ok(a.ir > 0);
});

test('alertas respeitam dia, fim do mês e antecedência', () => {
  assert.equal(E.dataVencimento({ diaVencimento: 31 }, '2026-02'), '2026-02-28');
  const d = { ...data, imoveis: [comParcelas()] };
  const al = E.alertas(d, E.criarContexto(data, { hojeData: '2026-04-05' }));
  assert.deepEqual(al.map(x => x.parcela.id), ['a', 'c']); // mensal de abril (25 dias) ainda não alerta
  assert.equal(al[0].dias, -36);
  assert.equal(al[0].parcela.status, 'atrasada');
});

test('agenda .ics', () => {
  const ics = E.gerarICS({ ...data, imoveis: [comParcelas()] }, E.criarContexto(data, { hojeData: '2026-02-10' }));
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, 3);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260228') && ics.includes('DTEND;VALUE=DATE:20260301'));
  assert.ok(ics.includes('Casa\\, A') && ics.includes('TRIGGER:-P30D'));
  assert.ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
});

const finBase = { valor: 100000, taxaAnual: (Math.pow(1.01, 12) - 1) * 100, meses: 100 }; // 1% a.m.
test('SAC e Price conferem com as fórmulas', () => {
  const sac = E.simularFinanciamento({ ...finBase, sistema: 'SAC' });
  near(sac.primeira, 2000, 1e-4); near(sac.ultima, 1010, 1e-4); near(sac.totalJuros, 50500, 1e-3);
  const price = E.simularFinanciamento({ ...finBase, sistema: 'Price' });
  const pmt = 1000 / (1 - Math.pow(1.01, -100));
  near(price.primeira, pmt, 1e-4); near(price.ultima, pmt, 1e-4); near(price.linhas.at(-1).saldo, 0);
  near(sac.cet, finBase.taxaAnual / 100, 1e-6); near(price.cet, finBase.taxaAnual / 100, 1e-6); // sem encargos, CET = taxa
  near(E.simularFinanciamento({ ...finBase, taxaAnual: 0, sistema: 'Price' }).totalPago, 100000, 1e-4);
  assert.equal(E.simularFinanciamento({ ...finBase, valor: 0.001 }), null); // travava a tela
  assert.equal(E.simularFinanciamento({ ...finBase, valor: 0 }), null);
  assert.equal(E.simularFinanciamento({ ...finBase, taxaAnual: NaN }), null);
});

test('TR, encargos e amortização extra', () => {
  for (const sistema of ['SAC', 'Price']) {
    const a = E.simularFinanciamento({ ...finBase, sistema, tr: 0.001, mip: 0.02, dfi: 0.01, valorImovel: 200000, tarifa: 25 });
    assert.equal(a.meses, 100); near(a.linhas.at(-1).saldo, 0);
    // tudo que se deve (principal + TR) é amortizado
    near(a.linhas.reduce((s, l) => s + l.amortizacao, 0), 100000 + a.totalCorrecao, 1e-4);
    // a última parcela segue a regra do sistema, sem salto
    near(a.ultima / a.linhas.at(-2).parcela, 1, 0.02);
    near(a.linhas[0].encargos, 100100 * 0.0002 + 20 + 25, 1e-6);
    assert.ok(a.cet > finBase.taxaAnual / 100);
    const x = E.simularFinanciamento({ ...finBase, sistema, extra: 500 });
    assert.ok(x.meses < 100 && x.totalJuros < E.simularFinanciamento({ ...finBase, sistema }).totalJuros);
    near(x.linhas.reduce((s, l) => s + l.amortizacao + l.extra, 0), 100000, 1e-4);
  }
});

test('aplicar e desfazer financiamento no plano', () => {
  const p = comParcelas();
  p.parcelas.push({ id: 'k', tipo: 'chaves', vencimento: '2026-06', valorBase: 1000, pago: null });
  p.valorTotal = 1300;
  const original = JSON.stringify([...p.parcelas].sort((a, b) => a.id.localeCompare(b.id)));
  const ctx = E.criarContexto(data, { hojeData: '2026-02-10' });
  const antes = E.saldoDevedor(p, ctx);
  const sim = E.simularFinanciamento({ valor: 800, taxaAnual: 12, meses: 12, sistema: 'SAC', tarifa: 2 });
  assert.equal(E.aplicarFinanciamento(p, ctx, { ...sim, valor: 5000 }), false);
  assert.equal(E.aplicarFinanciamento(p, ctx, sim), true);
  assert.equal(E.aplicarFinanciamento(p, ctx, sim), false); // não duplica
  near(E.saldoDevedor(p, ctx), antes); // a dívida de hoje não muda (juros futuros não contam)
  near(E.somaContrato(p), 1300);
  near(p.parcelas.find(x => x.id === 'k').valorBase, 200);
  const banco = p.parcelas.filter(x => x.origem === 'financiamento');
  assert.equal(banco.length, 12); assert.equal(banco[0].vencimento, '2026-07');
  // venda futura quita só o saldo do banco; encargos não entram no custo do IR
  const a = E.analisar(p, ctx, { dataSimulacao: '2026-08-31', valorMercado: 3000 });
  near(a.saldoQuitado, banco[1].saldoDepois, 0.01);
  near(a.irEstimado.custoAquisicao, a.totalPagoParcelas - 4 + a.saldoQuitado, 0.01);
  banco[0].pago = { data: '2026-07-10', valor: 80 };
  assert.equal(E.desfazerFinanciamento(p), false);
  banco[0].pago = null;
  assert.equal(E.desfazerFinanciamento(p), true);
  assert.equal(JSON.stringify([...p.parcelas].sort((a, b) => a.id.localeCompare(b.id))), original);
});

test('financiar 100% das chaves remove a parcela e alerta como mensal', () => {
  const p = comParcelas();
  p.parcelas = [{ id: 'k', tipo: 'chaves', vencimento: '2026-02', valorBase: 1000, pago: null }];
  const ctx = E.criarContexto(data, { hojeData: '2026-03-05' });
  E.aplicarFinanciamento(p, ctx, E.simularFinanciamento({ valor: 1000, taxaAnual: 12, meses: 12 }));
  assert.ok(!p.parcelas.some(x => x.id === 'k'));
  near(E.saldoDevedor(p, ctx), 1000);
  assert.equal(E.alertas({ ...data, imoveis: [p] }, ctx).length, 0); // vence dia 31, aviso é de 7 dias
});

test('comparação de versões', () => {
  assert.equal(E.versaoMaisNova('v0.7.0', '0.6.0'), true);
  assert.equal(E.versaoMaisNova('v0.6.0', '0.6.0'), false);
  assert.equal(E.versaoMaisNova('0.10.0', '0.9.9'), true); // número, não texto
  assert.equal(E.versaoMaisNova('v1.0.0', '0.12.3'), true);
  assert.equal(E.versaoMaisNova('v0.5.9', '0.6.0'), false);
  assert.equal(E.versaoMaisNova('', '0.6.0'), false);
});

test('comparação com euro e bitcoin: compra no mês do pagamento e avalia no fim', () => {
  const p = { ...E.novoImovel(), indiceObra: 'NENHUM', indicePosChaves: 'NENHUM', valorTotal: 3000, parcelas: [
    { id: 'a', tipo: 'mensal', vencimento: '2026-01', valorBase: 1000, pago: { data: '2026-01-10', valor: 1000 } },
    { id: 'b', tipo: 'mensal', vencimento: '2026-03', valorBase: 1000, pago: { data: '2026-03-10', valor: 1000 } }] };
  const indices = { EUR: { tipo: 'preco', valores: { '2026-01': 5, '2026-02': 5, '2026-03': 4, '2026-04': 6 } }, BTC: { tipo: 'preco', valores: { '2026-02': 100, '2026-04': 200 } } };
  const data = { settings: {}, indices, imoveis: [p] };
  const a = E.analisar(p, E.criarContexto(data, { hojeData: '2026-04-15' }));
  assert.ok(Math.abs(a.euro - (200 + 250) * 6) < 1e-6);
  assert.equal(a.bitcoin, null); // não há cotação no primeiro pagamento
  // meses futuros: sem projeção, vale a última cotação
  assert.ok(Math.abs(E.analisar(p, E.criarContexto(data, { hojeData: '2027-04-15' })).euro - 2700) < 1e-6);
});

test('resultado em euros: remessas do imóvel primeiro, cotação do mês no restante', () => {
  const pagar = (id, mes, valor) => ({ id, tipo: 'mensal', vencimento: mes, valorBase: valor, pago: { data: `${mes}-10`, valor } });
  const p = { ...E.novoImovel(), id: 'x', indiceObra: 'NENHUM', indicePosChaves: 'NENHUM', valorTotal: 3000,
    parcelas: [pagar('a', '2026-01', 1000), pagar('b', '2026-03', 1000)], venda: { data: '2026-04-10', valor: 3000, saldoQuitado: 0, ir: 0 } };
  const data = { settings: {}, imoveis: [p], indices: { EUR: { tipo: 'preco', valores: { '2026-01': 5, '2026-02': 5, '2026-03': 4, '2026-04': 6 } } } };
  const ver = (remessas) => E.analisar(p, E.criarContexto(data, { hojeData: '2026-04-15' }), { remessas });
  const sem = ver([]).emEuro;
  near(sem.investido, 200 + 250); near(sem.recebido, 500); near(sem.lucro, 50); near(sem.pctCoberto, 0);
  near(sem.doImovel + sem.doCambio, sem.lucro); near(sem.doImovel, 1000 / (2000 / 450));
  const rem = [{ imovelId: 'x', data: '2026-01-20', eur: 300, brl: 1200 }, // cobre a 1ª (250 €) e sobra R$ 200 (50 €) para a 2ª
    { imovelId: 'outro', data: '2026-01-02', eur: 1, brl: 1000 }, { imovelId: 'x', data: '2026-04-02', eur: 1, brl: 1000 }]; // outro imóvel e remessa posterior: fora
  const com = ver(rem);
  near(com.emEuro.investido, 250 + 50 + 800 / 4); near(com.emEuro.coberto, 1200); near(com.emEuro.lucro, 0);
  near(com.lucro, ver([]).lucro); // em reais nada muda
  assert.equal(rem[0].brl, 1200); // não altera os dados
  data.indices.EUR.valores = { '2026-02': 5, '2026-04': 6 };
  assert.equal(ver([]).emEuro, null); // sem cotação no primeiro mês
});

test('valores em reais digitados de vários jeitos', () => {
  for (const [txt, v] of [['27.248,78', 27248.78], ['27248,78', 27248.78], ['27248.78', 27248.78], ['27,248.78', 27248.78], ['27.248', 27248],
    ['1.089.950,68', 1089950.68], ['1,089,950.68', 1089950.68], ['1.089.950', 1089950], ['R$ 3.159,27', 3159.27], ['3159', 3159], ['12,5', 12.5], ['12.5', 12.5], ['', 0], ['abc', 0], [5, 5]])
    assert.equal(E.lerDinheiro(txt), v, txt);
  assert.equal(E.lerDinheiro('1.234.50'), 1234.5); assert.equal(E.lerDinheiro('650.'), 650); assert.equal(E.lerDinheiro('1.234,'), 1234);
});

test('valor formatado enquanto se digita', () => {
  // simula as teclas, uma a uma, com o cursor (| marca a posição; < apaga)
  const digitar = (teclas, ini = '|') => {
    let cur = ini.indexOf('|'), txt = ini.replace('|', ''), ponto = false;
    for (const k of teclas) {
      if (k === '<') { if (!cur) continue; txt = txt.slice(0, cur - 1) + txt.slice(cur); cur--; } else { txt = txt.slice(0, cur) + k + txt.slice(cur); cur++; }
      ({ texto: txt, cursor: cur, ponto } = E.formatarDigitando(txt, cur, ponto || k === '.'));
    }
    return txt.slice(0, cur) + '|' + txt.slice(cur);
  };
  for (const [teclas, sai, ini] of [['650000', '650.000|'], ['1234567,89', '1.234.567,89|'], ['1234,567', '1.234,56|'], ['650.000', '650.000|'], ['650.000,5', '650.000,5|'], ['6150.5', '6.150.5|'], ['1.234.567', '1.234.567|'],
    ['<', '123|', '1.234|'], ['<<<<<<', '|', '650.000|'], ['0', '0|'], ['05', '5|'], [',5', '0,5|'], ['abc', '|'], ['9', '1.9|23.456,00', '1|23.456,00'], ['<', '|23.456,00', '1|23.456,00'], [',', '650,|00', '650|.000'], ['7', '650.000,7|0', '650.000,|00']])
    assert.equal(digitar(teclas, ini), sai, `${ini || ''} ${teclas}`);
  assert.equal(E.lerDinheiro('6.150.5'), 6150.5);
});

test('remessas: divisão entre imóveis e total por pessoa', () => {
  const imoveis = [{ id: 'x' }, { id: 'y' }], r = { data: '2026-01-02', eur: 1000, brl: 6000, partes: [{ id: 'x', eur: 600 }, { id: 'y', eur: 300 }] };
  assert.deepEqual(E.partesRemessa(r).map(x => [x.imovelId, x.eur, Math.round(x.brl)]), [['x', 600, 3600], ['y', 300, 1800], [null, 100, 600]]);
  assert.deepEqual(E.partesRemessa({ ...r, imovelId: 'y' }), [{ imovelId: 'y', eur: 1000, brl: 6000 }]); // escolher um imóvel vale mais que a divisão
  near(E.partesRemessa({ ...r, partes: [{ id: 'x', eur: 900 }, { id: 'y', eur: 900 }] }).reduce((s, x) => s + x.brl, 0), 6000); // nunca passa do total
  const l = E.remessasPorPessoa({ imoveis, remessas: [{ ...r, remetente: 'José' }, { data: '2026-02-01', eur: 500, brl: 3000, imovelId: 'y', remetente: ' jose ' }, { data: '2026-02-01', eur: 9000, brl: 1, imovelId: 'apagado' }] });
  assert.deepEqual(l.map(p => [p.nome, p.quantidade, p.eur, p.brl]), [['jose', 2, 1500, 9000], ['', 1, 9000, 1]]); // sem nome, sempre por último
  assert.deepEqual(l[0].destinos.map(d => [d.imovelId, d.eur]), [['y', 800], ['x', 600], [null, 100]]); assert.equal(l[1].destinos[0].imovelId, null);
  assert.deepEqual(E.remessasPorPessoa({}), []);
});
