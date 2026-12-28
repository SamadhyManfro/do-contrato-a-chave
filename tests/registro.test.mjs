import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as E from '../src/renderer/engine.js';
import { montarResumo } from '../src/renderer/resumo.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const req = createRequire(import.meta.url), criarRegistro = req('../src/main/registro.js'), criarDrive = req('../src/main/drive.js');
const { descreverMudancas, serial } = criarRegistro;

const base = () => ({ remessas: [], imoveis: [{ id: 'a', nome: 'Apto 802', valorTotal: 500000, mesBase: '2026-01', dataChaves: '2028-01', indiceObra: 'NENHUM', indicePosChaves: 'NENHUM', diaVencimento: 10, custos: [], avaliacoes: [], anexos: [], venda: null,
  parcelas: [{ id: 'p1', tipo: 'mensal', vencimento: '2026-12', valorBase: 3000, pago: null }, { id: 'p2', tipo: 'balao', vencimento: '2027-12', valorBase: 20000, pago: null }] }] });
const muda = (fn) => { const b = structuredClone(base()); fn(b.imoveis[0], b); return descreverMudancas(base(), b).map(l => l.join(' | ')); };

test('histórico: frases simples para cada tipo de alteração', () => {
  assert.deepEqual(muda(() => {}), []);
  assert.deepEqual(muda((p, b) => { b.indices = {}; b.settings = { tema: 'escuro' }; p.simFin = {}; p.unidade = ''; p.semDeflacao = false; }), []); // índices, tema e simulações não entram
  assert.deepEqual(muda(p => { p.parcelas[0].pago = { data: '2026-12-10', valor: 3180.5 }; }), ['Apto 802 | Parcela paga: Mensal de dez/2026, R$ 3.180,50 em 10/12/2026']);
  assert.deepEqual(muda(p => { p.valorTotal = 510000; p.indiceObra = 'IGPM'; }), ['Apto 802 | Valor do contrato: de R$ 500.000,00 para R$ 510.000,00', 'Apto 802 | Índice da obra: de sem correção para IGP-M']);
  assert.deepEqual(muda(p => { p.parcelas[1].valorBase = 21000; }), ['Apto 802 | Parcela alterada (Balão de dez/2027): valor-base: de R$ 20.000,00 para R$ 21.000,00']);
  assert.deepEqual(muda(p => { p.custos.push({ id: 'c', categoria: 'ITBI', descricao: '', valor: 7600, data: '2026-12-23' }); p.anexos.push({ id: 'x', nome: 'boleto.pdf' }); }), ['Apto 802 | Custo novo: ITBI, R$ 7.600,00 em 23/12/2026', 'Apto 802 | Documento anexado: boleto.pdf']);
  assert.deepEqual(muda(p => { p.venda = { data: '2026-12-20', valor: 770000 }; }), ['Apto 802 | Imóvel vendido em 20/12/2026 por R$ 770.000,00']);
  assert.deepEqual(muda((p, b) => { b.remessas.push({ id: 'r', data: '2026-12-01', eur: 1000, brl: 6200, imovelId: 'a' }); }), ['Apto 802 | Remessa: € 1.000,00 enviados, R$ 6.200,00 recebidos em 01/12/2026']);
  assert.deepEqual(muda((p, b) => { b.remessas.push({ id: 'r', data: '2026-12-01', eur: 1000, brl: 6200, imovelId: null, partes: [{ id: 'a', eur: 400 }], remetente: 'Ana' }); }), ['Geral | Remessa: € 1.000,00 enviados, R$ 6.200,00 recebidos em 01/12/2026, por Ana (Apto 802 € 400,00)']);
  assert.deepEqual(muda((p, b) => { b.imoveis.pop(); }), ['Apto 802 | Imóvel excluído do app']);
});

test('histórico: muitas mudanças de uma vez viram uma linha', () => {
  const serie = muda(p => { p.parcelas.push(...E.gerarSerie({ tipo: 'mensal', inicio: '2027-01', quantidade: 36, valor: 1000 })); });
  assert.deepEqual(serie, ['Apto 802 | 36 parcelas criadas, de jan/2027 a dez/2029, soma R$ 36.000,00']);
  const fin = muda(p => { p.parcelas = [p.parcelas[0], ...Array.from({ length: 360 }, (_, i) => ({ id: 'f' + i, origem: 'financiamento', tipo: 'financiamento', vencimento: '2028-02', valorBase: 1 }))]; p.financiamento = { valor: 300000, sistema: 'SAC', meses: 360 }; });
  assert.deepEqual(fin, ['Apto 802 | Financiamento incluído no plano: R$ 300.000,00, SAC, 360 meses']);
  assert.equal(muda(p => { for (let i = 0; i < 40; i++) p.anexos.push({ id: 'n' + i, nome: i + '.pdf' }); }).length, 25);
  assert.equal(serial(new Date(2026, 11, 23, 12, 0)), 46379.5);
});

test('resumo: uma linha por imóvel, com os números da aba Resumo', () => {
  const d = base(); d.imoveis[0].parcelas[0].pago = { data: '2026-12-10', valor: 3180.5 };
  d.imoveis.push({ ...structuredClone(d.imoveis[0]), id: 'b', nome: 'Casa', venda: { data: '2026-12-15', valor: 600000 } }, { ...E.novoImovel(), nome: 'Vazio' });
  const r = montarResumo(d, E.criarContexto(d, { hojeData: '2026-12-23' }));
  assert.ok(r.linhas.every(l => l.length === r.colunas.length && l.every(v => v != null && !Number.isNaN(v))));
  assert.deepEqual(r.linhas[0].slice(0, 4), ['Apto 802', 'Em andamento', 500000, 3180.5]); assert.equal(r.linhas[0][5], '1 de 2'); assert.equal(r.linhas[0][8], '10/12/2027 (Balão)'); assert.equal(r.linhas[0][9], 20000);
  assert.equal(r.linhas[1][1], 'Vendido em 15/12/2026'); assert.equal(r.linhas[1][7], 0); assert.equal(r.linhas[1][8], 'Nenhuma');
});

test('histórico: o arquivo local fica cifrado, inclusive o que versões antigas gravaram aberto', (t) => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-')); t.after(() => fs.rmSync(r, { recursive: true, force: true }));
  const cofre = { cifrar: (x) => Buffer.from(x).toString('hex'), decifrar: (x) => { if (!/^[0-9a-f]+$/.test(x)) throw new Error('não é do cofre'); return Buffer.from(x, 'hex').toString(); } };
  const arq = path.join(r, 'registro.json'); fs.writeFileSync(arq, JSON.stringify({ base: base(), pendentes: [] }));
  const d = criarDrive({ arquivo: path.join(r, 'drive.dat'), cofre, lista: () => [] }); d.avisarTroca('Backup importado', base());
  criarRegistro(arq, cofre).anotar?.(base());
  assert.equal(fs.readFileSync(arq, 'utf8').includes('Apto 802'), false);
});

test('segurança: a tela não abre outras páginas nem fala com a internet, e o programa sai travado', () => {
  const ler = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8'), main = ler('src/main/main.js'), csp = ler('src/renderer/index.html').match(/Content-Security-Policy" content="([^"]+)/)[1];
  assert.match(csp, /default-src 'self'/); assert.doesNotMatch(csp, /https?:|unsafe-eval|script-src[^;]*unsafe-inline/); assert.match(csp, /form-action 'none'/);
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/); assert.match(main, /'will-navigate'/); assert.doesNotMatch(main, /nodeIntegration: true|contextIsolation: false|sandbox: false/);
  assert.equal(JSON.parse(ler('package.json')).build.electronFuses.runAsNode, false);
});
