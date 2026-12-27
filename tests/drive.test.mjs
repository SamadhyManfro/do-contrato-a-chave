import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { criarGoogleFalso } from './google-falso.mjs';
const criarDrive = createRequire(import.meta.url)('../src/main/drive.js');

const LINK = 'https://drive.google.com/drive/folders/pasta-da-pessoa?usp=sharing';
const cofre = { cifrar: (t) => Buffer.from(t).toString('hex'), decifrar: (t) => Buffer.from(t, 'hex').toString() };
const dados = (nome = 'Apto', anexos = [{ arquivo: 'a1.pdf', nome: 'Contrato.pdf' }]) => ({ imoveis: [{ id: 'abc', nome, anexos }], remessas: [] });

async function montar(t) {
  let codigo = '';
  const g = await criarGoogleFalso(() => codigo), raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-drive-'));
  t.after(() => { g.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  const pc = (nome, extra = {}) => {
    const p = path.join(raiz, nome), doc = (c) => path.join(p, 'anexos', c);
    const d = criarDrive({ arquivo: path.join(p, 'drive.dat'), cofre, aceitarLocal: true,
      lista: (x) => (x.imoveis || []).flatMap(i => (i.anexos || []).map(a => ({ chave: `${i.id}/${a.arquivo}`, caminho: doc(`${i.id}/${a.arquivo}`), nome: a.nome }))), ...extra });
    // como a tela faz: guarda junto dos dados a versão que o Drive tem
    let sinc; const original = d.enviar;
    d.enviar = async (x, ...resto) => { const { rev, dados: novos, ...r } = await original({ ...x, ...(sinc ? { sinc } : {}) }, ...resto); sinc = novos?.sinc || rev || sinc; return novos ? { ...r, dados: novos } : r; };
    const publicar = () => { codigo = d.script(LINK); };
    return { d, p, doc, publicar, ligar: () => { publicar(); return d.conectar(g.base); }, por: (c, txt) => { fs.mkdirSync(path.dirname(doc(c)), { recursive: true }); fs.writeFileSync(doc(c), txt); } };
  };
  return { g, pc, usar: (c) => { codigo = c; } };
}

test('drive: lê o código da pasta no link e recusa o resto', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUv_-9';
  for (const l of [`https://drive.google.com/drive/folders/${id}`, ` https://drive.google.com/drive/u/0/folders/${id}?usp=sharing `, `https://drive.google.com/open?id=${id}`]) assert.equal(criarDrive.idDaPasta(l), id);
  for (const l of ['', 'pasta', 'https://drive.google.com/drive/my-drive', `https://drive.google.com/file/d/${id}/view`, `https://outro.com/drive/folders/${id}`, `https://drive.google.com/drive/folders/${id}';x`]) assert.throws(() => criarDrive.idDaPasta(l), /link/);
});

test('drive: conecta na pasta do link e envia dados e documentos', async (t) => {
  const { g, pc } = await montar(t), A = pc('a'); A.por('abc/a1.pdf', 'conteúdo do contrato');
  const s = await A.ligar();
  assert.equal(s.pasta.nome, 'Apartamento'); assert.equal(s.pasta.link, 'https://drive.google.com/drive/folders/pasta-da-pessoa');
  const chave = A.d.script(LINK).match(/CHAVE = '([a-f0-9]{48})'/)[1]; assert.ok(!JSON.stringify(A.d.status()).includes(chave));
  assert.deepEqual(await A.d.enviar(dados()), { ok: true });
  assert.equal(g.vivos('documento')[0].conteudo.toString(), 'conteúdo do contrato'); assert.equal(g.vivos('documento')[0].nome, 'Contrato [a1].pdf');
  assert.equal(g.vivos('dados')[0].pai, 'pasta-da-pessoa'); assert.equal(g.vivos('dados')[0].nome, 'Dados - Do Contrato à Chave.json');
  // nada mudou: não envia; mudou no mesmo dia: atualiza o mesmo arquivo e não repete o documento
  const antes = g.pedidos.length;
  assert.equal((await A.d.enviar(dados())).igual, true); assert.equal(g.pedidos.length, antes);
  assert.equal((await A.d.enviar(dados('Novo nome'))).ok, true);
  assert.equal(g.vivos('dados').length, 1); assert.equal(g.vivos('documento').length, 1);
  assert.equal(JSON.parse(g.vivos('dados')[0].conteudo).imoveis[0].nome, 'Novo nome');
});

test('drive: outro computador restaura sem apagar a cópia do primeiro, e não envia dados vazios', async (t) => {
  const { g, pc } = await montar(t), A = pc('a'), B = pc('b');
  const grande = Buffer.alloc(7 * 1024 * 1024, 200); // volta em mais de uma parte
  A.por('abc/a1.pdf', grande); await A.ligar(); await A.d.enviar(dados());
  await B.ligar();
  assert.equal((await B.d.enviar({ imoveis: [], remessas: [] })).vazio, true);
  const [c] = await B.d.copias();
  assert.equal(c.imoveis, 1); assert.equal(c.estePC, false);
  const r = await B.d.restaurar(c.id);
  assert.equal(r.dados.imoveis[0].nome, 'Apto'); assert.equal(r.documentos, 1); assert.ok(fs.readFileSync(B.doc('abc/a1.pdf')).equals(grande));
  await B.d.enviar(dados('Do B'));
  assert.deepEqual(g.vivos('dados').map(a => a.nome), ['Dados - Do Contrato à Chave.json', 'Dados - Do Contrato à Chave (2).json']); assert.equal(g.vivos('documento').length, 1);
  assert.deepEqual((await B.d.copias()).map(c => c.estePC), [true, false]);
});

test('drive: o código só alcança o que o app gravou e exige a chave', async (t) => {
  const { g, pc, usar } = await montar(t), A = pc('a'), B = pc('b');
  await A.ligar(); await A.d.enviar(dados('x', []));
  await assert.rejects(A.d.restaurar('arquivo-particular'), /não está mais na pasta/);
  B.publicar(); // agora o endereço responde pelo código de B
  assert.match((await A.d.enviar(dados('y', []))).erro, /outra conexão/);
  assert.equal(JSON.parse(g.vivos('dados')[0].conteudo).imoveis[0].nome, 'x');
  usar(`function doPost() { return ContentService.createTextOutput('{"ok":true}'); }`);
  await assert.rejects(B.d.conectar(g.base), /outro código/);
});

test('drive: um arquivo só, sempre o mesmo, e os antigos (um por dia) vão para a lixeira', async (t) => {
  const { g, pc } = await montar(t), A = pc('a');
  await A.ligar(); const meuPc = JSON.parse(cofre.decifrar(fs.readFileSync(path.join(A.p, 'drive.dat'), 'utf8'))).pc;
  // como o código da 0.9.7 deixou
  const por = (d, dono) => g.novo({ pai: 'pasta-da-pessoa', pasta: false, nome: `do-contrato-a-chave-${d}-${dono}.json`, descricao: 'app-dados:1', conteudo: Buffer.from(JSON.stringify(dados('dia ' + d, []))) });
  const [v23, v24, v26] = ['2026-12-23', '2026-12-24', '2026-12-26'].map(d => por(d, meuPc)), outro = por('2026-12-20', 'ffffffffffff');
  g.semEspaco = true; assert.equal((await A.d.enviar(dados('novo', []))).ok, false); g.semEspaco = false;
  assert.ok(![v23, v24, v26].some(x => x.lixo)); // se não deu para gravar, nada é apagado
  assert.equal((await A.d.enviar(dados('novo', []))).ok, true);
  assert.deepEqual(g.vivos('dados').map(a => a.nome), ['Dados - Do Contrato à Chave.json', outro.nome]); // não mexe na cópia de outro computador
  assert.ok(v23.lixo && v24.lixo && !v26.lixo); assert.equal(g.itens.get('arquivo-particular').lixo, false);
  // atualiza sempre o mesmo, inclusive quando a resposta se perde
  g.falharDepois = 'dados'; await A.d.enviar(dados('novo 2', [])); await A.d.enviar(dados('novo 3', []));
  assert.equal(g.vivos('dados').length, 2); assert.equal(g.vivos('dados')[0].id, v26.id);
  const copias = await A.d.copias(), minha = copias.find(c => c.estePC); assert.equal(copias.length, 2); assert.equal((await A.d.restaurar(minha.id)).dados.imoveis[0].nome, 'novo 3');
});

test('drive: o que for apagado no Drive é salvo de novo ao abrir o app', async (t) => {
  const { g, pc } = await montar(t), A = pc('a'), dois = dados('Apto', [{ arquivo: 'a1.pdf', nome: 'Contrato.pdf' }, { arquivo: 'a2.pdf', nome: 'Boleto.pdf' }]);
  A.por('abc/a1.pdf', 'um'); A.por('abc/a2.pdf', 'dois'); await A.ligar(); await A.d.enviar(dois);
  const doc = (n) => g.vivos('documento').find(a => a.nome.startsWith(n) && !g.itens.get(a.pai).lixo), conferir = () => A.d.enviar(dois, false, null, true);
  // está tudo lá: só olha, não grava nada; sem pedir a conferência, nem olha
  g.pedidos.length = 0; assert.deepEqual(await conferir(), { ok: true, igual: true }); assert.deepEqual(g.pedidos, ['documentos']);
  await A.d.enviar(dois); assert.equal(g.pedidos.length, 1);
  // ao salvar, vai só a alteração, sem consultar a lista de arquivos
  dois.imoveis[0].nome = 'Outro'; g.pedidos.length = 0; await A.d.enviar(dois); assert.ok(!g.pedidos.includes('documentos') && !g.pedidos.includes('copias'));
  // documento na lixeira, documento apagado de vez, arquivo de dados e a pasta inteira
  doc('Contrato').lixo = true; assert.equal((await conferir()).repostos, 1); assert.equal(doc('Contrato').conteudo.toString(), 'um'); assert.equal(g.vivos('documento').length, 2);
  g.itens.delete(doc('Boleto').id); assert.equal((await conferir()).repostos, 1); assert.equal(doc('Boleto').conteudo.toString(), 'dois');
  g.vivos('dados')[0].lixo = true; assert.equal((await conferir()).repostos, 1); assert.equal(g.vivos('dados').length, 1);
  const raiz = g.itens.get(doc('Boleto').pai); raiz.lixo = true; assert.equal((await conferir()).repostos, 2); assert.notEqual(doc('Boleto').pai, raiz.id);
  // apagado no Drive e, junto, uma alteração no app
  doc('Contrato').lixo = true; dois.imoveis[0].nome = 'Novo'; assert.equal((await conferir()).repostos, 1);
  // sem internet, uma simples conferência não vira erro; pasta apagada, sim
  g.falharDepois = 'documentos'; assert.equal((await conferir()).ok, true); assert.equal(A.d.status().ultimoErro, null);
  g.itens.get('pasta-da-pessoa').lixo = true; assert.match((await conferir()).erro, /não foi encontrada/);
});

test('drive: documento excluído no app sai do Drive, e só ele', async (t) => {
  const { g, pc, usar } = await montar(t), A = pc('a'), doc = (n) => ({ arquivo: `a${n}.pdf`, nome: `Doc ${n}.pdf` });
  A.por('abc/a1.pdf', 'um'); A.por('abc/a2.pdf', 'dois'); A.d.excluir('abc/a1.pdf'); // sem conexão, não faz nada
  g.trocarCodigo = (c) => c.replace(/var CODIGO = \d+/, 'var CODIGO = 4').replace(', apagar: apagar', '').replace(', lote: gravarLote', '').replace('if (d.copias)', 'if (false)');
  await A.ligar(); await A.d.enviar(dados('Apto', [doc(1), doc(2)]));
  // com o código antigo no Google, nada falha e a exclusão espera
  fs.rmSync(A.doc('abc/a1.pdf')); A.d.excluir('abc/a1.pdf'); assert.equal((await A.d.enviar(dados('Apto', [doc(2)]))).ok, true); assert.equal(g.vivos('documento').length, 2);
  g.trocarCodigo = (c) => c; usar(A.d.scriptAtual()); assert.equal((await A.d.enviar(dados('Apto', [doc(2)]), true)).ok, true);
  assert.deepEqual(g.vivos('documento').map(a => a.conteudo.toString()), ['dois']);
  assert.equal((await A.d.enviar(dados('Apto', [doc(2)]), false, null, true)).igual, true); assert.equal(g.vivos('documento').length, 1); // não volta
  // a resposta se perde: tenta de novo; documento que ainda está nos dados nunca é apagado
  A.por('abc/a3.pdf', 'três'); await A.d.enviar(dados('Apto', [doc(2), doc(3)])); A.d.excluir('abc/a2.pdf'); A.d.excluir('abc/a3.pdf');
  g.falharDepois = 'apagar'; assert.equal((await A.d.enviar(dados('Apto', [doc(2)]))).ok, false); assert.equal((await A.d.enviar(dados('Apto', [doc(2)]))).ok, true);
  assert.deepEqual(g.vivos('documento').map(a => a.conteudo.toString()), ['dois']); assert.equal(g.itens.get('arquivo-particular').lixo, false);
});

test('drive: muitos documentos vão juntos e ao mesmo tempo, sem repetir nem perder nenhum', async (t) => {
  const { g, pc } = await montar(t), A = pc('a'), docs = Array.from({ length: 25 }, (_, i) => ({ arquivo: `a${i}.pdf`, nome: `Doc ${i}.pdf` }));
  docs.forEach((d, i) => A.por('abc/' + d.arquivo, 'conteúdo ' + i)); await A.ligar();
  let agora = 0, maximo = 0; g.demora = () => { maximo = Math.max(maximo, ++agora); setTimeout(() => agora--, 40); return 40; };
  const partes = []; g.pedidos.length = 0; g.falharDepois = 'lote';
  const enviar = (forcar) => A.d.enviar(dados('Apto', docs), forcar, null, false, (p) => partes.push(p));
  assert.equal((await enviar()).ok, false); assert.equal(g.pedidos.includes('dados'), false); // os dados nunca vão antes dos documentos
  assert.equal((await enviar()).ok, true); assert.equal(g.vivos('documento').length, 25);
  assert.deepEqual(new Set(g.vivos('documento').map(a => a.conteudo.toString())).size, 25);
  assert.ok(maximo > 1 && maximo <= 3, 'ao mesmo tempo: ' + maximo); assert.ok(g.pedidos.filter(p => p === 'lote').length <= 4);
  partes.length = 0; g.vivos('documento').forEach(a => { a.lixo = true; }); await enviar(true);
  assert.equal(partes[0], 0); assert.deepEqual(partes, [...partes].sort((a, b) => a - b)); assert.ok(partes.length > 2 && partes.at(-1) < 1);
  // com o código antigo no Google, continua um documento por pedido
  g.trocarCodigo = (c) => c.replace(/var CODIGO = \d+/, 'var CODIGO = 5').replace(', lote: gravarLote', '').replace('if (d.copias)', 'if (false)');
  g.vivos('documento').forEach(a => { a.lixo = true; }); g.pedidos.length = 0; assert.equal((await enviar(true)).ok, true);
  assert.equal(g.pedidos.filter(p => p === 'documento').length, 25); assert.equal(g.vivos('documento').length, 25);
});

test('drive: falhas não mudam a conexão e explicam o motivo', async (t) => {
  const { g, pc } = await montar(t), A = pc('a', { limite: 10 });
  await assert.rejects(A.d.conectar('https://docs.google.com/x'), /exec/); await assert.rejects(A.d.conectar(g.base), /primeiro o link/);
  g.semAcesso = true; await assert.rejects(A.ligar(), /Qualquer pessoa/); g.semAcesso = false;
  g.negarPasta = true; await assert.rejects(A.ligar(), /denied/); g.negarPasta = false;
  assert.equal(A.d.status().conectado, false);
  await A.ligar();
  g.semEspaco = true; assert.match((await A.d.enviar(dados('x', []))).erro, /sem espaço/); g.semEspaco = false;
  // a resposta se perdeu depois de gravar: a tentativa seguinte não repete o documento
  A.por('abc/a1.pdf', 'pequeno'); g.falharDepois = 'lote';
  assert.match((await A.d.enviar(dados())).erro, /Sem conexão/); assert.equal((await A.d.enviar(dados())).ok, true);
  assert.equal(g.vivos('documento').length, 1); assert.equal(A.d.status().ultimoErro, null);
  // documento grande demais fica de fora, com aviso, e não trava o resto
  A.por('abc/a2.pdf', 'maior que o limite'); const com = dados('g', [{ arquivo: 'a2.pdf', nome: 'Grande.pdf' }]);
  assert.equal((await A.d.enviar(com)).ok, true); assert.deepEqual(A.d.status().grandes, ['Grande.pdf']); assert.equal((await A.d.enviar(com)).igual, true);
  g.itens.get('pasta-da-pessoa').lixo = true; assert.match((await A.d.enviar(dados('z', []))).erro, /não foi encontrada/);
  A.d.desconectar(); assert.equal(A.d.status().conectado, false); assert.equal((await A.d.enviar(dados())).desconectado, true);
});

test('drive: registro com resumo e histórico, sem repetir nem perder linhas', async (t) => {
  const { g, pc } = await montar(t), A = pc('a');
  const resumo = { colunas: [['Imóvel', 'texto'], ['Pago', 'reais']], linhas: [['=Apto', 10.5]] };
  await A.ligar(); await A.d.enviar(dados('Apto', []), false, resumo);
  assert.equal(g.vivos('registro').length, 1); assert.equal(g.vivos('registro')[0].pai, 'pasta-da-pessoa');
  assert.match(A.d.status().registro, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/item-/); assert.equal(A.d.status().codigoAntigo, false);
  assert.deepEqual([...g.aba('Resumo')[3]], [' =Apto', 10.5]); // texto não vira fórmula
  assert.match(g.aba('Histórico')[1][2], /Registro ligado/);
  // a resposta se perde depois de gravar, e a pessoa ainda muda outra coisa: nada se repete, a mais nova fica em cima
  g.falharDepois = 'dados'; assert.equal((await A.d.enviar(dados('Apto 2', []), false, resumo)).ok, false);
  assert.equal((await A.d.enviar(dados('Apto 3', []), false, resumo)).ok, true);
  assert.deepEqual(g.aba('Histórico').slice(0, 4).map(l => l[2]), ['O que mudou', 'Nome: de Apto 2 para Apto 3', 'Nome: de Apto para Apto 2', g.aba('Histórico')[3][2]]);
  assert.equal(g.aba('Histórico').length, 4);
  assert.equal((await A.d.enviar(dados('Apto 3', []), false, resumo)).igual, true);
  // restaurar troca tudo: uma linha só
  A.d.avisarTroca('Dados restaurados de uma cópia', dados('Outro', [])); await A.d.enviar(dados('Outro 2', []), false, resumo); // editado logo depois
  assert.equal(g.aba('Histórico')[1][2], 'Nome: de Outro para Outro 2'); assert.match(g.aba('Histórico')[2][2], /^Dados restaurados/); assert.equal(g.aba('Histórico').length, 6);
  assert.throws(() => pc('b').d.scriptAtual(), /Conecte/);
});

test('drive: código antigo e falta de permissão não impedem a cópia, e o histórico espera', async (t) => {
  const { g, pc, usar } = await montar(t), A = pc('a');
  g.trocarCodigo = (c) => c.replace('r.codigo = CODIGO;', '').replace('if (!d.registro) return {};', 'return {};'); // como na primeira versão do código
  await A.ligar(); assert.equal((await A.d.enviar(dados('Apto', []))).ok, true);
  assert.equal(A.d.status().codigoAntigo, true); assert.equal(g.vivos('registro').length, 0);
  g.trocarCodigo = (c) => c; g.semPlanilhas = true; usar(A.d.scriptAtual()); // código novo com a mesma chave, sem autorizar
  assert.equal((await A.d.enviar(dados('Apto 2', []))).ok, true);
  assert.equal(A.d.status().codigoAntigo, false); assert.match(A.d.status().registroErro, /falta autorizar/);
  g.semPlanilhas = false; g.executar('autorizar'); assert.equal(g.vivos('registro').length, 1);
  assert.equal((await A.d.enviar(dados('Apto 2', []))).ok, true); assert.equal(g.vivos('registro').length, 1);
  assert.equal(A.d.status().registroErro, null); assert.equal(g.aba('Histórico').length, 3);
});

test('drive: documentos com nome original na pasta do imóvel, inclusive os que já estavam lá', async (t) => {
  const { g, pc, usar } = await montar(t);
  const lista = (x) => x.imoveis.flatMap(i => i.anexos.map(a => ({ chave: i.id + '/' + a.arquivo, caminho: path.join(raiz, a.arquivo), nome: a.nome, local: i.nome + '/' + a.nome })));
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-docs-')); t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  fs.writeFileSync(path.join(raiz, 'a1.pdf'), 'um'); fs.writeFileSync(path.join(raiz, 'a2.pdf'), 'dois');
  const A = pc('a', { lista }), a1 = { arquivo: 'a1.pdf', nome: 'Contrato.doc.pdf' }, a2 = { arquivo: 'a2.pdf', nome: 'boleto.pdf' };
  const onde = () => g.vivos('documento').map(d => g.itens.get(d.pai).nome + '/' + d.nome).sort();
  // código da versão 0.9.6
  g.trocarCodigo = (c) => c.replace(/var CODIGO = \d+/, 'var CODIGO = 2').replace(', arrumar: arrumar', '');
  await A.ligar(); assert.equal((await A.d.enviar(dados('Vila Exemplo', [a1]))).ok, true);
  assert.deepEqual(onde(), ['Documentos - Do Contrato à Chave/Contrato.doc [a1].pdf']); assert.equal(A.d.status().codigoAntigo, true);
  // código novo: arruma o que já estava e envia o próximo direto no lugar
  g.trocarCodigo = (c) => c; usar(A.d.scriptAtual());
  assert.equal((await A.d.enviar(dados('Vila Exemplo', [a1]), true)).ok, true); assert.deepEqual(onde(), ['Vila Exemplo/Contrato.doc.pdf']);
  assert.equal((await A.d.enviar(dados('Vila Exemplo', [a1, a2]))).ok, true); assert.deepEqual(onde(), ['Vila Exemplo/Contrato.doc.pdf', 'Vila Exemplo/boleto.pdf']);
  const n = g.pedidos.length; assert.equal((await A.d.enviar(dados('Vila Exemplo', [a1, a2]))).igual, true); assert.equal(g.pedidos.length, n);
  // imóvel renomeado: a pasta acompanha e a antiga, vazia, sai
  assert.equal((await A.d.enviar(dados('Outro', [a1, a2]))).ok, true); assert.deepEqual(onde(), ['Outro/Contrato.doc.pdf', 'Outro/boleto.pdf']);
  assert.ok([...g.itens.values()].filter(x => x.pasta && x.nome === 'Vila Exemplo').every(x => x.lixo));
  // restaura de dentro das pastas
  fs.rmSync(path.join(raiz, 'a1.pdf')); const [c] = await A.d.copias(); assert.equal((await A.d.restaurar(c.id)).documentos, 1);
  assert.equal(fs.readFileSync(path.join(raiz, 'a1.pdf'), 'utf8'), 'um');
});
