import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const criarCopias = createRequire(import.meta.url)('../src/main/copias.js');

const DOC = '59a16fed-e5f2-459f-bc59-11358d90d830.pdf';
const dados = (nome) => JSON.stringify({ imoveis: [{ id: 'abc', nome, anexos: [{ arquivo: DOC, nome: 'Contrato: 1/2.pdf' }] }], remessas: [] });

test('restaurar de uma pasta: backup, pasta de dados, exportado e Google Drive baixado', (t) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-copias-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const por = (arq, txt) => { const p = path.join(raiz, arq); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); };
  const noDrive = criarCopias.nomeNoDrive('Contrato: 1/2.pdf', DOC);
  assert.equal(noDrive, 'Contrato- 1-2 [59a16fed-e5f2].pdf');
  por('backup/do-contrato-a-chave-2026-12-20.json', dados('antigo')); por('backup/do-contrato-a-chave-2026-12-21.json', dados('backup')); por(`backup/anexos/abc/${DOC}`, 'pdf'); por('backup/outro.json', '{"a":1}'); por('backup/quebrado.json', '{');
  por('dados/dados.json', dados('dados')); por(`dados/anexos/abc/${DOC}`, 'pdf'); por('dados/backups/dados-2020-01-01.json', dados('velho'));
  por('exportado/minha copia.json', dados('exportado')); por(`exportado/minha copia-anexos/abc/${DOC}`, 'pdf');
  por('baixado/Apartamento/do-contrato-a-chave-2026-12-22-a1b2c3d4e5f6.json', dados('drive')); por(`baixado/Apartamento/Documentos - Do Contrato à Chave/${noDrive}`, 'pdf');
  por('sem/dados.json', '{"imoveis":[]}');
  const abrir = (pasta, n) => {
    const novo = path.join(raiz, 'novo' + n), c = criarCopias({ lista: (d) => d.imoveis.flatMap(i => i.anexos.map(a => ({ caminho: path.join(novo, i.id, a.arquivo) }))) });
    return { c, l: c.procurar(path.join(raiz, pasta)), doc: path.join(novo, 'abc', DOC) };
  };
  for (const [i, [pasta, nome, total]] of [['backup', 'backup', 2], ['dados', 'dados', 2], ['exportado', 'exportado', 1], ['baixado', 'drive', 1], ['dados/backups', 'velho', 1]].entries()) {
    const { c, l, doc } = abrir(pasta, i);
    assert.equal(l.length, total, pasta); assert.ok(!('caminho' in l[0]));
    const r = c.restaurar(0);
    assert.equal(r.dados.imoveis[0].nome, nome); assert.equal(r.documentos, 1, pasta); assert.equal(r.naoAchados, 0); assert.equal(fs.readFileSync(doc, 'utf8'), 'pdf');
  }
  assert.equal(abrir('sem', 9).l.length, 0);
  assert.throws(() => abrir('backup', 8).c.restaurar(99), /Escolha a pasta/);
  assert.equal(abrir('baixado', 7).l[0].soDia, new Date().toLocaleDateString('sv') !== '2026-12-22');
});
