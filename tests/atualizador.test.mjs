import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const A = createRequire(import.meta.url)('../src/main/atualizador.js');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-atualizar-'));

test('atualização: escolhe só arquivo do projeto, com a versão certa e SHA-256', () => {
  const O = 'https://github.com/dono/app/releases/download/';
  const asset = (extra) => ({ name: 'DoContratoAChave-1.2.3-portatil.exe', size: 5, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: O + 'v1.2.3/x.exe', ...extra });
  const rel = (a, tag = 'v1.2.3') => ({ tag_name: tag, assets: [a] });
  assert.equal(A.escolherArquivo(rel(asset()), false, O).versao, '1.2.3');
  assert.equal(A.escolherArquivo(rel(asset()), true, O), null); // pasta portátil precisa do zip
  assert.equal(A.escolherArquivo(rel(asset({ digest: null })), false, O), null);
  assert.equal(A.escolherArquivo(rel(asset({ browser_download_url: 'https://outro.com/x.exe' })), false, O), null);
  assert.equal(A.escolherArquivo(rel(asset(), 'v1.2.4'), false, O), null);
  assert.equal(A.escolherArquivo(rel(asset(), '../x'), false, O), null);
  assert.equal(A.escolherArquivo({}, false, O), null);
});

test('atualização: arquivo diferente do publicado é descartado', async () => {
  const d = tmp(), corpo = Buffer.from('programa novo'.repeat(1000)); let pedidos = 0;
  const srv = http.createServer((q, r) => { pedidos++; if (q.url === '/404') { r.statusCode = 404; r.end(); } else r.end(corpo); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}`, destino = path.join(d, 'novo.exe');
  const arq = { nome: 'DoContratoAChave-1.2.3-portatil.exe', url, sha256: sha(corpo), tamanho: corpo.length };
  try {
    await assert.rejects(A.baixar({ ...arq, sha256: 'b'.repeat(64) }, destino), /diferente do publicado/);
    await assert.rejects(A.baixar({ ...arq, url: url + '/404' }, destino), /404/);
    assert.deepEqual(fs.readdirSync(d), []);
    let pct = 0;
    await A.baixar(arq, destino, p => { pct = p; });
    assert.equal(pct, 100); assert.deepEqual(fs.readdirSync(d), ['novo.exe']);
    const antes = pedidos; await A.baixar(arq, destino); assert.equal(pedidos, antes); // já estava baixado
  } finally { srv.close(); srv.closeAllConnections(); fs.rmSync(d, { recursive: true, force: true }); }
});

test('atualização da pasta: troca o programa, não toca nos dados e desfaz se falhar', async () => {
  const d = tmp(), origem = path.join(d, 'origem'), destino = path.join(d, 'app');
  const por = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
  const ler = (p) => fs.readFileSync(path.join(destino, p), 'utf8');
  try {
    por(path.join(origem, 'app.exe'), 'novo'); por(path.join(origem, 'resources', 'b.txt'), 'novo'); por(path.join(origem, 'z-extra.dll'), 'novo');
    por(path.join(destino, 'app.exe'), 'velho'); por(path.join(destino, 'resources', 'a.txt'), 'velho'); por(path.join(destino, 'Do Contrato a Chave - dados', 'dados.json'), 'meus dados');
    // falha no meio: uma pasta com o nome de um arquivo novo que não dá para copiar
    const cp = fs.cpSync; fs.cpSync = (a, b, o) => { if (b.endsWith('z-extra.dll')) throw new Error('disco cheio'); return cp(a, b, o); };
    await assert.rejects(A.trocarPasta(origem, destino, 1), /disco cheio/);
    fs.cpSync = cp;
    assert.equal(ler('app.exe'), 'velho'); assert.equal(ler('resources/a.txt'), 'velho');
    assert.deepEqual(fs.readdirSync(destino).sort(), ['Do Contrato a Chave - dados', 'app.exe', 'resources']);
    await A.trocarPasta(origem, destino, 1);
    assert.equal(ler('app.exe'), 'novo'); assert.equal(ler('resources/b.txt'), 'novo'); assert.ok(!fs.existsSync(path.join(destino, 'resources', 'a.txt')));
    assert.equal(ler('Do Contrato a Chave - dados/dados.json'), 'meus dados');
    assert.ok(!fs.existsSync(path.join(destino, '.versao-anterior')));
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('atualização do arquivo único: guarda só o .exe antigo do app, na mesma pasta', async () => {
  const d = tmp(), em = (n) => path.join(d, n), novo = em('DoContratoAChave-1.1.0-portatil.exe'), velho = em('DoContratoAChave-1.0.0-portatil.exe');
  try {
    for (const f of [novo, velho, em('importante.exe'), em('DoContratoAChave-1.2.0-portatil.exe.parcial')]) fs.writeFileSync(f, 'x');
    assert.equal(await A.guardarAntigo(em('importante.exe'), novo), false);
    assert.equal(await A.guardarAntigo(novo, novo), false);
    assert.equal(await A.guardarAntigo(velho, novo), true);
    A.limparSobras(d, null);
    assert.deepEqual(fs.readdirSync(d).sort(), ['DoContratoAChave-1.1.0-portatil.exe', 'Versoes antigas', 'importante.exe']);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('atualização concluída: apaga só a versão que a troca acabou de guardar', async () => {
  const d = tmp(), em = (...n) => path.join(d, ...n), dorme = (ms) => new Promise(ok => setTimeout(ok, ms)), B = em('Do Contrato A Chave - Portatil.exe');
  try {
    fs.mkdirSync(em('Versoes antigas')); fs.writeFileSync(em('Versoes antigas', 'DoContratoAChave-0.9.0-portatil.exe'), 'v0'); fs.writeFileSync(em('Versoes antigas', 'minhas anotacoes.txt'), 'x'); fs.writeFileSync(B, 'v1');
    await dorme(40); const inicio = Date.now(); await dorme(40);
    fs.writeFileSync(em('DoContratoAChave-1.1.0-portatil.exe'), 'v2'); await A.nomear(em('DoContratoAChave-1.1.0-portatil.exe'), B, '1.0.0', 1);
    assert.equal(await A.apagarAnterior(B, 0, 1), 0); assert.equal(await A.apagarAnterior(B, inicio, 1), 1);
    assert.deepEqual(fs.readdirSync(em('Versoes antigas')).sort(), ['DoContratoAChave-0.9.0-portatil.exe', 'minhas anotacoes.txt']); assert.equal(fs.readFileSync(B, 'utf8'), 'v2');
    fs.rmSync(em('Versoes antigas'), { recursive: true }); fs.writeFileSync(em('DoContratoAChave-1.2.0-portatil.exe'), 'v3'); await A.nomear(em('DoContratoAChave-1.2.0-portatil.exe'), B, '1.1.0', 1);
    assert.equal(await A.apagarAnterior(B, inicio, 1), 1); assert.deepEqual(fs.readdirSync(d), ['Do Contrato A Chave - Portatil.exe']); // a pasta vazia sai junto
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('arquivo único: ganha o nome definitivo depois de fechar, guarda o anterior e não mexe em arquivo dos outros', async () => {
  const d = tmp(), em = (...n) => path.join(d, ...n), B = 'Do Contrato A Chave - Portatil.exe', ler = (...n) => fs.readFileSync(em(...n), 'utf8');
  try {
    const v1 = em('DoContratoAChave-1.0.0-portatil (1).exe'), v2 = em('DoContratoAChave-1.1.0-portatil.exe');
    fs.writeFileSync(v1, 'v1'); assert.equal(A.precisaNomear(v1), true);
    assert.equal(await A.nomear(v1, null, null, 1), em(B)); assert.equal(ler(B), 'v1'); assert.equal(A.precisaNomear(em(B)), false);
    fs.writeFileSync(v2, 'v2'); assert.equal(A.precisaNomear(v2), false); // já existe um com o nome definitivo
    assert.equal(await A.nomear(v2, null, null, 1), v2); assert.equal(ler(B), 'v1');
    assert.equal(await A.nomear(v2, em(B), '1.0.0', 1), em(B)); assert.equal(ler(B), 'v2'); assert.equal(ler('Versoes antigas', 'DoContratoAChave-1.0.0-portatil.exe'), 'v1');
    assert.equal(A.precisaNomear(em('Versoes antigas', 'DoContratoAChave-1.0.0-portatil.exe')), false);
    fs.writeFileSync(em('importante.exe'), 'x'); assert.equal(await A.nomear(em('importante.exe'), null, null, 1), em('importante.exe')); assert.ok(fs.existsSync(em('importante.exe')));
    fs.writeFileSync(v2, 'v3'); await A.nomear(v2, em('importante.exe'), '1.1.0', 1); assert.ok(fs.existsSync(em('importante.exe'))); assert.equal(ler(B), 'v2');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
