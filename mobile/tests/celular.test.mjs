import test from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { sha256, createHash } from '../src/calcos/crypto.js';
import caminhos from '../src/calcos/path.js';
import * as E from '../../src/renderer/engine.js';
import { planejar } from '../src/avisos.js';
import { escolherVersao } from '../src/versao.js';

test('sha-256 do celular é igual ao do computador, em qualquer tamanho', () => {
  for (const n of [0, 1, 3, 55, 56, 63, 64, 65, 119, 120, 128, 1000, 100003]) { const b = nodeCrypto.randomBytes(n); assert.equal(sha256(b), nodeCrypto.createHash('sha256').update(b).digest('hex'), `${n} bytes`); }
  assert.equal(createHash('sha256').update('Balão — chaves').digest('hex'), nodeCrypto.createHash('sha256').update('Balão — chaves').digest('hex'));
});

test('caminhos do celular', () => {
  assert.equal(caminhos.join('.', 'sincronia.dat'), 'sincronia.dat'); assert.equal(caminhos.dirname('drive.dat'), '.'); assert.equal(caminhos.extname('a/b.c/Contrato.PDF'), '.PDF'); assert.equal(caminhos.basename('a/x.pdf', '.pdf'), 'x');
});

const par = (id, vencimento, extra = {}) => ({ id, tipo: 'mensal', vencimento, valorBase: 1000, pago: null, ...extra });
const dados = (parcelas, settings = {}) => ({ imoveis: [{ ...E.novoImovel(), id: 'a', nome: 'Exemplo', diaVencimento: 10, correcaoObra: { indice: 'NENHUM', defasagem: 2 }, parcelas }], settings: { alertas: { diasMensal: 3, diasGrande: 30 }, projecao: { modo: 'media12', cenario: 'base', taxasFixas: {} }, ...settings }, indices: {} });
const plano = (d, agora) => planejar(E, d, E.criarContexto(d), agora);

test('avisos: dias antes e no dia, sem as pagas nem o que já passou', () => {
  const l = plano(dados([par('p1', '2027-01'), par('p2', '2027-02', { pago: { data: '2026-12-01', valor: 1 } }), par('p3', '2026-11'), par('p4', '2027-03', { tipo: 'balao' })]), new Date('2027-01-08T12:00:00'));
  assert.deepEqual(l.map(x => [x.extra.parcela, x.quando.toLocaleString('sv')]), [['p1', '2027-01-10 09:00:00'], ['p4', '2027-02-08 09:00:00'], ['p4', '2027-03-10 09:00:00']]);
  assert.match(l[0].corpo, /^Parcela de R\$ 1\.\d{3},\d{2} vence hoje$/); assert.match(l[1].corpo, /^Balão .* vence em 30 dias$/);
});

test('avisos: desligar e esconder o valor valem só neste celular; no máximo 60', () => {
  const muitas = Array.from({ length: 90 }, (_, i) => par('p' + i, E.addMonths('2027-01', i))), agora = new Date('2026-12-26T12:00:00');
  assert.equal(plano(dados(muitas), agora).length, 60); assert.equal(plano(dados(muitas, { movel: { avisar: false } }), agora).length, 0);
  assert.equal(plano(dados([muitas[0]], { movel: { semValor: true } }), agora)[0].corpo, 'Parcela vence em 3 dias');
});

test('versão nova: só o .apk certo, com código de conferência e do próprio projeto', () => {
  const O = 'https://github.com/a/b/releases/download/', v = (tag, a = {}, extra = {}) => ({ tag_name: tag, html_url: 'https://github.com/a/b/releases/' + tag, assets: [{ name: `DoContratoAChave-${tag.slice(1)}.apk`, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: `${O}${tag}/x.apk`, ...a }], ...extra });
  assert.deepEqual(escolherVersao([v('v1.2.0', {}, { draft: true }), v('v1.1.0', { name: 'x.exe' }), v('v1.0.0')], O), { ultima: '1.0.0', url: 'https://github.com/a/b/releases/v1.0.0', arquivo: { url: O + 'v1.0.0/x.apk', sha256: 'a'.repeat(64) } });
  assert.equal(escolherVersao([v('v1.0.0', { digest: null })], O).arquivo, null); assert.equal(escolherVersao([v('v1.0.0', { browser_download_url: 'https://outro.com/x.apk' })], O).arquivo, null); assert.equal(escolherVersao([v('v1.0.0', { name: 'DoContratoAChave-9.apk' })], O).arquivo, null); assert.equal(escolherVersao([], O).ultima, null);
});
