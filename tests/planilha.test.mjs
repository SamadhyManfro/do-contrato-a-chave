import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import * as E from '../src/renderer/engine.js';
import { montarEnvio, serial } from '../src/renderer/planilha.js';
import { criarPlanilhaFalsa } from './planilha-falsa.mjs';

const criarLigacao = createRequire(import.meta.url)('../src/main/planilha.js');
const perto = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

function dados() {
  const p = { ...E.novoImovel(), nome: 'Apto *A*', uf: 'SP', valorTotal: 400000, dataContrato: '2025-01-15', mesBase: '2025-01', dataChaves: '2027-06', indicePosChaves: 'IGPM' };
  p.parcelas = [
    { id: 'a1', tipo: 'entrada', vencimento: '2025-02', valorBase: 40000, corrige: false, descricao: '=1+1', pago: { data: '2025-02-10', valor: 40000 } },
    { id: 'a2', tipo: 'chaves', vencimento: '2027-06', valorBase: 360000, pago: null },
  ];
  p.custos = [{ id: 'c1', data: '2025-03-01', categoria: 'ITBI', valor: 1000 }];
  const q = { ...E.novoImovel(), nome: 'apto a', uf: 'SC', cubProjeto: 'R16-N' };
  return {
    settings: { projecao: { modo: 'fixa', cenario: 'otimista', taxasFixas: { CUB: 6 } }, corretagemPct: 5, alertas: { diasGrande: 15 } },
    indices: { 'CUB:SP:R8-N:sem': { tipo: 'nivel', valores: { '2025-01': 2000, '2025-02': 2010.5 } } }, imoveis: [p, q],
  };
}
const ctxDe = (d) => E.criarContexto(d, { hojeData: '2026-12-22' });

test('envio: datas, nomes únicos, listas da planilha, CUB manual e avisos', () => {
  assert.equal(serial('1900-01-01'), 2); assert.equal(serial('2026-12-22'), 46378); assert.equal(serial(null), '');
  const d = dados(), e = montarEnvio(d, ctxDe(d));
  assert.deepEqual(e.imoveis.map(l => l[0]), ['Apto A', 'apto a (2)']);
  assert.ok(e.imoveis.every(l => l.length === 22) && e.parcelas.every(x => x.c.length === 8) && e.custos.every(l => l.length === 6));
  assert.equal(e.imoveis[0][9], 'IGP-M');
  assert.deepEqual(e.manuais, { CUB_SP: { 202501: 2000, 202502: 2010.5 } });
  assert.deepEqual(e.config, { cenario: 'Otimista', metodo: 'Taxa fixa', taxas: [0.06, '', '', '', '', '', ''], corretagem: 0.05, dias: 15 });
  assert.equal(e.custos[0][5], 'Sim');
  assert.equal(e.avisos.length, 1); assert.match(e.avisos[0], /R16-N/);
});

test('envio: financiamento manda o saldo devedor, não a soma das prestações', () => {
  const d = dados(), p = d.imoveis[0], c = ctxDe(d);
  const { total } = E.chavesEmAberto(p, c);
  E.aplicarFinanciamento(p, c, E.simularFinanciamento({ valor: total * 0.8, taxaAnual: 10, meses: 120 }));
  const soma = (x, o) => x.parcelas.filter(k => k.amort !== '' && (o || true)).reduce((s, k) => s + k.amort, 0);
  const propria = p.parcelas.find(x => x.id === 'a2');
  perto(soma(montarEnvio(d, c)) + propria.valorBase * E.fatorCorrecao(p, propria.vencimento, c, c.hoje).fator, E.saldoDevedor(p, c), 1);
  const depois = E.criarContexto(d, { hojeData: '2027-07-01' });
  perto(soma(montarEnvio(d, depois)), p.financiamento.valor, 1);
});

test('código da planilha: grava, preserva links, cresce, recusa chave errada e texto não vira fórmula', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-pl-'));
  const lig = criarLigacao(pasta, { aceitarLocal: true });
  assert.throws(() => lig.conectar('https://docs.google.com/spreadsheets/d/x/edit'), /link da planilha/);
  assert.throws(() => lig.conectar('https://exemplo.com/macros/s/x/exec'), /script\.google\.com/);
  const falsa = criarPlanilhaFalsa(lig.script());
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', x => b += x); q.on('end', () => r.end(falsa.post(b))); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  try {
    const st = lig.conectar(`http://127.0.0.1:${srv.address().port}/`);
    assert.equal(st.chave, undefined);
    const d = dados(), e = montarEnvio(d, ctxDe(d));
    const r = await lig.enviar(e);
    assert.equal(r.ok, true, r.erro);
    assert.deepEqual(await lig.enviar(e), { ok: true, igual: true });
    const pa = falsa.abas.Parcelas;
    assert.equal(pa.v(2, 1), 'Apto A'); assert.equal(pa.v(2, 8), "'=1+1"); assert.equal(pa.v(2, 6), serial('2025-02-10')); assert.equal(pa.v(4, 1), '');
    assert.equal(falsa.abas['Índices manuais'].v(158, 2), 2000); // jan/2025
    assert.match(pa.f(2, 32), /AR2<>""/);
    // Status corrigido também na planilha antiga; sem remessas, a aba não é criada
    assert.match(pa.f(601, 11), /N601\)\)<=Configurações!\$B\$3\)\);"Transferida"/);
    for (const f of [pa.f(2, 11)]) assert.equal(f.split('(').length, f.split(')').length);
    assert.equal(falsa.abas.Remessas, undefined);
    assert.equal(lig.status().codigoAntigo, false);
    pa.set(3, 9, 'https://drive/comprovante');
    // mais de 600 parcelas: a tabela cresce e o link continua na parcela certa
    d.imoveis[0].parcelas.push(...E.gerarSerie({ tipo: 'mensal', inicio: '2025-03', quantidade: 700, valor: 10 }));
    assert.equal((await lig.enviar(montarEnvio(d, ctxDe(d)))).ok, true);
    const linha = Array.from({ length: 760 }, (_, i) => i + 2).find(i => pa.v(i, 45) === 'a2');
    assert.equal(pa.v(linha, 9), 'https://drive/comprovante');
    assert.equal(pa.v(3, 9), '');
    assert.ok(pa.f(703, 11));
    // remessas: cria a aba, em ordem de data, com a cotação em fórmula
    d.remessas = [{ id: 'r2', data: '2026-02-10', eur: 500, brl: 3100, imovelId: null, obs: '=x' }, { id: 'r1', data: '2026-01-15', eur: 1000, brl: 6150.5, imovelId: d.imoveis[0].id, obs: 'Wise' }];
    assert.equal((await lig.enviar(montarEnvio(d, ctxDe(d)))).ok, true);
    const re = falsa.abas.Remessas;
    assert.deepEqual([1, 2, 3, 4, 5].map(c => re.v(2, c)), [serial('2026-01-15'), 1000, 6150.5, 'Apto A', 'Wise']);
    assert.equal(re.v(3, 5), "'=x"); assert.match(re.f(2, 6), /C2\/B2/); assert.match(re.f(2, 7), /EUR/); assert.ok(re.f(301, 8));
    for (const c of [6, 7, 8]) assert.equal(re.f(2, c).split('(').length, re.f(2, c).split(')').length);
    d.remessas = [];
    assert.equal((await lig.enviar(montarEnvio(d, ctxDe(d)))).ok, true);
    assert.equal(re.v(2, 2), ''); // apagar no app apaga na planilha
    // planilha com o código antigo: funciona, mas o app avisa
    const nova = falsa.post;
    falsa.post = () => JSON.stringify({ ok: true });
    assert.equal((await lig.enviar(e, true)).ok, true); assert.equal(lig.status().codigoAntigo, true);
    falsa.post = nova;
    // chave trocada
    falsa.post = criarPlanilhaFalsa(lig.script().replace(/CHAVE = '.*'/, "CHAVE = 'outra'")).post;
    const ruim = await lig.enviar(e, true);
    assert.equal(ruim.ok, false); assert.match(ruim.erro, /outra conexão/);
    assert.match(lig.status().ultimoErro, /outra conexão/);
  } finally { srv.close(); fs.rmSync(pasta, { recursive: true, force: true }); }
});
