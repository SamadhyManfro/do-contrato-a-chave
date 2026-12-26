import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), criarAnexos = require('../src/main/anexos.js'), criarCopias = require('../src/main/copias.js');

const U = (n) => `0a1b2c3d-1111-4222-8333-44445555666${n}.pdf`;
function montar(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-anexos-')); t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const dir = path.join(raiz, 'anexos'), por = (c, txt) => { const p = path.join(raiz, c); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
  const ver = (sub = 'anexos') => fs.readdirSync(path.join(raiz, sub), { recursive: true, withFileTypes: true }).filter(x => x.isFile()).map(x => path.relative(path.join(raiz, sub), path.join(x.parentPath, x.name)).replace(/\\/g, '/')).sort();
  return { raiz, dir, por, ver };
}
const doc = (n, nome, txt) => ({ id: 'd' + n, arquivo: U(n), nome, tamanho: txt.length });

test('anexos: nome original na pasta do imóvel, acompanhando mudanças de nome', (t) => {
  const { dir, por, ver, raiz } = montar(t), A = criarAnexos(dir);
  por('anexos/abc1/' + U(1), 'um'); por('anexos/abc1/' + U(2), 'dois'); por('anexos/abc2/' + U(3), 'tres');
  const d = { imoveis: [{ id: 'abc1', nome: 'Vila Exemplo', anexos: [doc(1, '1001A.10.20 - FULANO.doc.pdf', 'um'), doc(2, '1001A.10.20 - FULANO.doc.pdf', 'dois')] }, { id: 'abc2', nome: 'vila exemplo', anexos: [doc(3, 'a/b: c?.PDF', 'tres')] }] };
  A.semear(d); assert.equal(A.organizar(d), true); assert.equal(A.organizar(d), false);
  assert.deepEqual(ver(), ['Vila Exemplo/1001A.10.20 - FULANO.doc (2).pdf', 'Vila Exemplo/1001A.10.20 - FULANO.doc.pdf', 'vila exemplo (2)/a-b- c-.PDF']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Vila Exemplo', 'vila exemplo (2)']); // as pastas com código sumiram
  assert.equal(fs.readFileSync(A.caminho('abc1', U(2)), 'utf8'), 'dois');
  // o arquivo sumiu e voltou de uma cópia: fica com o mesmo nome, sem "(2)"
  fs.rmSync(A.caminho('abc2', U(3))); por('anexos/abc2/' + U(3), 'tres'); A.organizar(d); assert.equal(d.imoveis[1].anexos[0].local, 'vila exemplo (2)/a-b- c-.PDF');
  // reabrir e mudar o nome; a tela manda os dados sem o lugar anotado
  const B = criarAnexos(dir); B.semear(d); d.imoveis[0].nome = 'CON.'; for (const a of d.imoveis[0].anexos) delete a.local;
  B.organizar(d); assert.deepEqual(ver().slice(0, 2), ['_CON/1001A.10.20 - FULANO.doc (2).pdf', '_CON/1001A.10.20 - FULANO.doc.pdf']);
  // fechou depois de mover e antes de gravar: acha pelo conteúdo
  const C = criarAnexos(dir), velho = structuredClone(d); velho.imoveis[1].anexos[0].local = 'nao existe/x.pdf'; fs.renameSync(path.join(dir, 'vila exemplo (2)'), path.join(dir, 'vila exemplo'));
  C.semear(velho); C.organizar(velho); assert.equal(velho.imoveis[1].anexos[0].local, 'vila exemplo/a-b- c-.PDF');
  // dados importados não alcançam outras pastas
  por('segredo.pdf', 'x'); const mau = { imoveis: [{ id: 'abc9', nome: '..', anexos: [{ ...doc(4, '../../segredo.pdf', 'x'), local: '../segredo.pdf' }] }, { id: '../x', nome: 'y', anexos: [doc(5, 'z.pdf', 'x')] }] };
  const D = criarAnexos(dir); D.semear(mau); D.organizar(mau); assert.equal(mau.imoveis[0].anexos[0].local, undefined); assert.equal(D.lista(mau).length, 1); assert.ok(D.lista(mau)[0].caminho.startsWith(dir));
  assert.throws(() => D.porCodigo('abc', 'a.exe'), /não permitido/); assert.ok(fs.existsSync(path.join(raiz, 'segredo.pdf')));
});

test('backup: documento excluído no app é achado no backup pelo nome e pelo conteúdo', (t) => {
  const { raiz, dir, por } = montar(t), A = criarAnexos(dir), bk = path.join(raiz, 'bk/anexos');
  por('anexos/abc1/' + U(1), 'um'); por('anexos/abc1/' + U(2), 'dois'); const d = { imoveis: [{ id: 'abc1', nome: 'Vila', anexos: [doc(1, 'contrato.pdf', 'um'), doc(2, 'boleto.pdf', 'dois')] }] };
  A.semear(d); A.organizar(d); A.copiarPara(bk, d); const m = A.marca('abc1', U(1)); assert.equal(m.local, 'Vila/contrato.pdf'); assert.equal(A.marca('abc1', U(9)), null);
  assert.deepEqual(A.noBackup(bk, [m], d), []); // ainda está em uso
  d.imoveis[0].anexos.shift(); assert.deepEqual(A.noBackup(bk, [m], d), [path.join(bk, 'Vila', 'contrato.pdf')]);
  por('bk/anexos/Vila/contrato.pdf', 'outro conteúdo'); assert.deepEqual(A.noBackup(bk, [m], d), []); // mesmo nome, mas é outro documento
});

test('backup: renomeia o que já estava lá, e uma cópia antiga ainda restaura tudo', (t) => {
  const { raiz, dir, por, ver } = montar(t), A = criarAnexos(dir);
  por('anexos/abc1/' + U(1), 'um'); por('bk/anexos/abc1/' + U(1), 'um');
  const antigo = { imoveis: [{ id: 'abc1', nome: 'Vila', anexos: [doc(1, 'contrato.pdf', 'um')] }] }, d = structuredClone(antigo);
  por('bk/do-contrato-a-chave-2026-12-20.json', JSON.stringify(antigo));
  A.semear(d); A.organizar(d); A.copiarPara(path.join(raiz, 'bk/anexos'), d); assert.deepEqual(ver('bk/anexos'), ['Vila/contrato.pdf']);
  por('bk/do-contrato-a-chave-2026-12-21.json', JSON.stringify(d));
  // renomeou o imóvel: o backup acompanha sem duplicar
  const antes = structuredClone(d); d.imoveis[0].nome = 'Vila Exemplo'; A.organizar(d); A.copiarPara(path.join(raiz, 'bk/anexos'), d, () => antes); assert.deepEqual(ver('bk/anexos'), ['Vila Exemplo/contrato.pdf']);
  // outro documento com o mesmo nome e tamanho: os dois ficam no backup
  fs.rmSync(A.caminho('abc1', U(1))); A.esquecer('abc1', U(1)); por('anexos/abc1/' + U(2), 'xx'); d.imoveis[0].anexos = [doc(2, 'contrato.pdf', 'xx')]; A.organizar(d); A.copiarPara(path.join(raiz, 'bk/anexos'), d);
  assert.deepEqual(ver('bk/anexos'), ['Vila Exemplo/contrato (2).pdf', 'Vila Exemplo/contrato.pdf']); assert.equal(fs.readFileSync(path.join(raiz, 'bk/anexos/Vila Exemplo/contrato.pdf'), 'utf8'), 'xx');
  // computador novo, com a cópia mais antiga (só tem o código): acha o documento certo pelo conteúdo
  const N = criarAnexos(path.join(raiz, 'novo')), c = criarCopias({ lista: N.lista }), l = c.procurar(path.join(raiz, 'bk')), r = c.restaurar(l.at(-1).id);
  assert.equal(r.documentos, 1); N.organizar(r.dados); assert.deepEqual(ver('novo'), ['Vila/contrato.pdf']); assert.equal(fs.readFileSync(path.join(raiz, 'novo/Vila/contrato.pdf'), 'utf8'), 'um');
});
