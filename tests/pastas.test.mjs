import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { escolherPasta } = createRequire(import.meta.url)('../src/main/pastas.js');

test('pasta de dados: arquivo único e pasta portátil usam os mesmos dados', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-pastas-'));
  const criar = (rel, conteudo) => { const p = path.join(raiz, rel); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, 'dados.json'), typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo)); return p; };
  try {
    const app = path.join(raiz, 'a', 'pasta-portatil'); fs.mkdirSync(app, { recursive: true });
    const nova = path.join(app, 'Do Contrato a Chave - dados');
    assert.equal(escolherPasta(app, null), nova); // primeira vez: cria ao lado
    const dele = criar('a/Meus Imoveis - dados', { imoveis: [{}] });
    assert.equal(escolherPasta(path.join(raiz, 'a'), null), dele); // arquivo único
    assert.equal(escolherPasta(app, null), dele);                  // zip descompactado ao lado dele
    criar('a/pasta-portatil/Do Contrato a Chave - dados', { imoveis: [] });
    assert.equal(escolherPasta(app, null), dele);                  // pasta própria vazia não atrapalha
    const longe = path.join(raiz, 'b', 'c', 'd', 'e'); fs.mkdirSync(longe, { recursive: true });
    assert.equal(escolherPasta(longe, dele), dele);                // em outro lugar: última usada
    assert.equal(escolherPasta(longe, path.join(raiz, 'sumiu')), path.join(longe, 'Do Contrato a Chave - dados'));
    criar('a/pasta-portatil/Do Contrato a Chave - dados', '{quebrado');
    assert.equal(escolherPasta(app, dele), nova);                  // arquivo com erro: não troca em silêncio
    criar('a/pasta-portatil/Do Contrato a Chave - dados', { imoveis: [{}] });
    assert.equal(escolherPasta(app, dele), nova);                  // quem já tem dados na própria pasta continua nela
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});
