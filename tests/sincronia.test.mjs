import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mesclar, essencia, trocarNoLugar } from '../src/renderer/sincronia.mjs';
import { criarGoogleFalso } from './google-falso.mjs';
const require = createRequire(import.meta.url), criarDrive = require('../src/main/drive.js'), criarAnexos = require('../src/main/anexos.js');

const par = (id, extra = {}) => ({ id, tipo: 'mensal', vencimento: '2027-01', valorBase: 100, pago: null, ...extra });
const base = () => ({ imoveis: [{ id: 'im1', nome: 'Exemplo', parcelas: [par('p1'), par('p2')], anexos: [{ id: 'x1', arquivo: 'a1.pdf', nome: 'Contrato.pdf' }], custos: [] }], remessas: [], indices: {}, settings: { corretagemPct: 5, tema: 'claro', alertas: { diasMensal: 3 } } });
const copia = (x) => structuredClone(x);

test('sincronia: alterações em lugares diferentes ficam as duas', () => {
  const b = base(), m = base(), d = base();
  m.imoveis[0].parcelas[0].pago = { data: '2026-12-10', valor: 101 }; m.imoveis[0].nome = 'Novo nome'; m.remessas.push({ id: 'r1', eur: 1, brl: 6 });
  d.imoveis[0].parcelas[1].pago = { data: '2026-12-11', valor: 102 }; d.imoveis[0].parcelas[0].descricao = 'nota'; d.imoveis.push({ id: 'im2', nome: 'Outro', parcelas: [] });
  const antes = [copia(b), copia(m), copia(d)], r = mesclar(b, m, d);
  assert.deepEqual([b, m, d], antes); // não mexe no que recebe
  assert.equal(r.imoveis.length, 2); const im = r.imoveis.find(p => p.id === 'im1'); assert.equal(im.nome, 'Novo nome');
  assert.deepEqual(im.parcelas.map(p => p.pago?.valor), [101, 102]); assert.equal(im.parcelas[0].descricao, 'nota'); assert.equal(r.remessas.length, 1);
  assert.equal(essencia(mesclar(b, d, m)), essencia({ ...r, imoveis: [...r.imoveis] })); // tanto faz quem junta
});

test('sincronia: apagar vale, mas alterar o que o outro apagou mantém', () => {
  const b = base(), m = base(), d = base();
  d.imoveis[0].parcelas.shift(); assert.deepEqual(mesclar(b, m, d).imoveis[0].parcelas.map(p => p.id), ['p2']);
  assert.deepEqual(mesclar(b, d, m).imoveis[0].parcelas.map(p => p.id), ['p2']);
  m.imoveis[0].parcelas[0].pago = { data: '2026-12-10', valor: 1 }; assert.deepEqual(mesclar(b, m, d).imoveis[0].parcelas.map(p => p.id).sort(), ['p1', 'p2']);
  // documento guardado em outro lugar no computador não conta como alteração, e o lugar daqui continua
  const c = base(); Object.assign(c.imoveis[0].anexos[0], { local: 'Exemplo/Contrato.pdf', hash: 'abc' });
  const sem = base(); sem.imoveis[0].anexos = []; assert.equal(mesclar(base(), c, sem).imoveis[0].anexos.length, 0);
  const cat = base(); cat.imoveis[0].anexos[0].categoria = 'Boleto'; assert.deepEqual(mesclar(base(), c, cat).imoveis[0].anexos[0], { ...cat.imoveis[0].anexos[0], local: 'Exemplo/Contrato.pdf', hash: 'abc' });
  assert.equal(essencia(c), essencia(base()));
});

test('sincronia: tema e pasta de backup são de cada aparelho; valores de índice digitados passam', () => {
  const b = base(), m = base(), d = base();
  m.settings.backupNuvem = { pasta: 'D:/x' }; m.sinc = 'aaa'; d.settings.tema = 'escuro'; d.settings.corretagemPct = 6; d.settings.backupNuvem = { pasta: 'celular' };
  m.indices.CUB = { atualizadoEm: '2026-12-02', valores: { '2026-11': 1 }, manuais: {} }; d.indices.CUB = { atualizadoEm: '2026-12-01', valores: { '2026-11': 9, '2026-10': 5 }, manuais: { '2026-10': 5 } };
  const r = mesclar(b, m, d); assert.equal(r.settings.tema, 'claro'); assert.equal(r.settings.backupNuvem.pasta, 'D:/x'); assert.equal(r.settings.corretagemPct, 6); assert.equal(r.sinc, 'aaa');
  assert.deepEqual(r.indices.CUB.valores, { '2026-11': 1, '2026-10': 5 });
  // primeira vez, sem versão em comum: junta tudo
  const so = base(); so.imoveis[0].id = 'im9'; assert.equal(mesclar(null, so, base()).imoveis.length, 2);
});

test('sincronia: juntar muitas alterações ao acaso nunca perde um pagamento', () => {
  let s = 7; const ale = (n) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
  for (let v = 0; v < 300; v++) {
    const b = base(); b.imoveis[0].parcelas = Array.from({ length: 12 }, (_, i) => par('q' + i));
    const lados = [copia(b), copia(b)], pagos = new Set();
    lados.forEach((l, i) => { for (let k = 0; k < 6; k++) { const ps = l.imoveis[0].parcelas, x = ps[ale(ps.length)], op = ale(3); if (op < 2) { x.pago = { data: '2026-12-01', valor: i + 1 }; pagos.add(x.id); } else if (!x.pago && ps.length > 1) ps.splice(ps.indexOf(x), 1); } });
    const r = mesclar(b, ...lados), ids = r.imoveis[0].parcelas.filter(x => x.pago).map(x => x.id);
    assert.deepEqual([...pagos].filter(x => !ids.includes(x)), []); assert.equal(new Set(r.imoveis[0].parcelas.map(x => x.id)).size, r.imoveis[0].parcelas.length);
  }
});

test('sincronia: trocar no lugar mantém os objetos que a tela já usa', () => {
  const a = base(), p = a.imoveis[0].parcelas[1], n = base(); n.imoveis[0].parcelas.shift(); n.imoveis[0].parcelas[0].pago = { valor: 9 }; delete n.settings.corretagemPct;
  trocarNoLugar(a, n); assert.deepEqual(a, n); assert.equal(a.imoveis[0].parcelas[0], p);
});

test('sincronia: dois aparelhos na mesma pasta, com documentos, exclusão e envio ao mesmo tempo', async (t) => {
  let codigo = ''; const g = await criarGoogleFalso(() => codigo), raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-sinc-')), cofre = { cifrar: (x) => x, decifrar: (x) => x };
  t.after(() => { g.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  const aparelho = (nome) => {
    const p = path.join(raiz, nome), anexos = criarAnexos(path.join(p, 'anexos')); fs.mkdirSync(p);
    const o = { p, anexos, dados: null, d: criarDrive({ arquivo: path.join(p, 'drive.dat'), cofre, aceitarLocal: true, lista: anexos.lista, organizar: anexos.organizar, aoSair: async (ks) => { for (const k of ks) { const [i, a] = k.split('/'); fs.rmSync(anexos.caminho(i, a), { force: true }); anexos.esquecer(i, a); } } }) };
    o.por = (arq, txt) => { const c = anexos.porCodigo('im1', arq); fs.mkdirSync(path.dirname(c), { recursive: true }); fs.writeFileSync(c, txt); };
    o.enviar = async (conferir) => { anexos.organizar(o.dados); const r = await o.d.enviar(o.dados, false, null, conferir); if (r.dados) o.dados = r.dados; if (r.rev) o.dados.sinc = r.rev; return r; };
    return o;
  };
  const A = aparelho('pc'), B = aparelho('cel');
  A.dados = base(); A.por('a1.pdf', 'um'); codigo = A.d.script('https://drive.google.com/drive/folders/pasta-da-pessoa'); await A.d.conectar(g.base);
  assert.throws(() => A.d.ligacao(), /Salve primeiro/); assert.equal((await A.enviar()).ok, true);
  // o segundo aparelho entra com a mesma conexão
  const lig = JSON.parse(Buffer.from(A.d.ligacao().slice(5), 'base64url')); assert.equal(lig.u, g.base);
  codigo = A.d.scriptAtual(); await assert.rejects(B.d.entrar('DCC1.xx'), /não é o código/); await assert.rejects(B.d.entrar('DCC1.' + Buffer.from(JSON.stringify({ ...lig, u: 'https://exemplo.com/x' })).toString('base64url')), /não é o código/);
  await assert.rejects(B.d.entrar('DCC1.' + Buffer.from(JSON.stringify({ ...lig, k: 'a'.repeat(48) })).toString('base64url')), /outra conexão/); assert.equal((await B.d.entrar(A.d.ligacao())).conectado, true); B.dados = { imoveis: [], remessas: [], settings: {}, indices: {} };
  assert.equal((await B.enviar(true)).ok, true); assert.equal(B.dados.imoveis[0].nome, 'Exemplo'); assert.equal(fs.readFileSync(B.anexos.caminho('im1', 'a1.pdf'), 'utf8'), 'um');
  assert.equal((await B.d.buscar('im1/a1.pdf')).toString(), 'um'); await assert.rejects(B.d.buscar('im1/nada.pdf'), /ainda não chegou/);
  // o celular dá baixa e fotografa; o computador muda outra coisa sem saber
  const doc = (n, nome) => ({ id: 'x' + n, arquivo: `a${n}.pdf`, nome });
  B.dados.imoveis[0].parcelas[0].pago = { data: '2026-12-10', valor: 100 }; B.por('a2.pdf', 'foto'); B.dados.imoveis[0].anexos.push(doc(2, 'Comprovante.pdf')); assert.equal((await B.enviar()).ok, true);
  A.dados.imoveis[0].nome = 'Nome novo'; const r = await A.enviar(); assert.equal(r.ok, true); assert.ok(r.dados);
  assert.equal(A.dados.imoveis[0].parcelas[0].pago.valor, 100); assert.equal(A.dados.imoveis[0].nome, 'Nome novo'); assert.equal(fs.readFileSync(A.anexos.caminho('im1', 'a2.pdf'), 'utf8'), 'foto');
  assert.equal(A.dados.imoveis[0].anexos.find(a => a.id === 'x2').local, 'Nome novo/Comprovante.pdf');
  await A.enviar(); await B.enviar(true); assert.equal(B.dados.imoveis[0].nome, 'Nome novo'); assert.equal(essencia(A.dados), essencia(B.dados)); assert.equal(g.vivos('dados').length, 1);
  // nada mudou: depois de uma volta para acomodar, abrir de novo não gera envios em pingue-pongue
  await A.enviar(true); await B.enviar(true);
  g.pedidos.length = 0; for (let i = 0; i < 3; i++) { await A.enviar(true); await B.enviar(true); } assert.equal(g.pedidos.filter(x => x === 'dados').length, 0);
  // documento excluído no celular sai do computador, e o computador não o devolve ao Drive
  const fora = A.anexos.caminho('im1', 'a1.pdf'); B.dados.imoveis[0].anexos = B.dados.imoveis[0].anexos.filter(a => a.id !== 'x1'); B.d.excluir('im1/a1.pdf'); await B.enviar();
  assert.equal(g.vivos('documento').length, 1); await A.enviar(true); assert.deepEqual(A.dados.imoveis[0].anexos.map(a => a.id), ['x2']); assert.equal(fs.existsSync(fora), false); assert.equal(g.vivos('documento').length, 1);
  // o app fechou antes de guardar a versão nova: junta de novo, sem repetir nada
  const velha = copia(A.dados); A.dados.imoveis[0].parcelas[1].pago = { data: '2026-12-12', valor: 7 }; await A.enviar(); A.dados = velha; await A.enviar(true); assert.equal(A.dados.imoveis[0].parcelas[1].pago.valor, 7); assert.equal(A.dados.imoveis[0].parcelas.length, 2);
  // os dois ao mesmo tempo, várias vezes
  await B.enviar(true); for (let i = 0; i < 4; i++) { A.dados.remessas.push({ id: 'ra' + i, eur: 1, brl: 6 }); B.dados.remessas.push({ id: 'rb' + i, eur: 1, brl: 6 }); await Promise.all([A.enviar(), B.enviar()]); }
  await A.enviar(true); await B.enviar(true); await A.enviar(true); assert.equal(A.dados.remessas.length, 8); assert.equal(essencia(A.dados), essencia(B.dados));
  // versão antiga do app não grava por cima
  const c = JSON.parse(fs.readFileSync(path.join(A.p, 'drive.dat'))), velho = await fetch(c.url, { method: 'POST', body: JSON.stringify({ chave: c.chave, acao: 'dados', pc: c.pc, texto: '{}' }) }).then(x => x.json()); assert.match(velho.erro, /Atualize o app/);
});

test('sincronia: celular recém-ligado e vazio nunca apaga os dados do computador, mesmo com arquivo sem versão', async (t) => {
  let codigo = ''; const g = await criarGoogleFalso(() => codigo), raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-sinc-')), cofre = { cifrar: (x) => x, decifrar: (x) => x };
  t.after(() => { g.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  const novo = (n) => criarDrive({ arquivo: path.join(raiz, n, 'drive.dat'), cofre, aceitarLocal: true, baixarTudo: false, lista: () => [] }), A = novo('a'), B = novo('b');
  codigo = A.script('https://drive.google.com/drive/folders/pasta-da-pessoa'); await A.conectar(g.base); await A.enviar(base());
  const arq = g.vivos('dados')[0]; arq.descricao = arq.descricao.split('|').slice(0, 2).join('|'); // como o código antigo deixava
  await B.entrar(A.ligacao()); const r = await B.enviar({ imoveis: [], remessas: [], settings: {}, indices: {} }, false, null, true);
  assert.equal(r.dados.imoveis.length, 1); assert.equal(JSON.parse(arq.conteudo).imoveis.length, 1);
  // celular que já tinha um imóvel: ficam os dois
  const C = novo('c'); await C.entrar(A.ligacao()); const so = base(); so.imoveis[0].id = 'im7'; const rc = await C.enviar(so, false, null, true); assert.equal(rc.dados.imoveis.length, 2); assert.equal(JSON.parse(g.vivos('dados')[0].conteudo).imoveis.length, 2);
});

test('sincronia: arquivo adulterado não mexe no JavaScript do app', () => {
  const mau = JSON.parse('{"imoveis":[],"settings":{"__proto__":{"invadido":1}},"__proto__":{"invadido":1}}');
  trocarNoLugar({ imoveis: [], settings: {} }, mau); trocarNoLugar({ imoveis: [], settings: {} }, mesclar(null, { imoveis: [], settings: {} }, mau));
  assert.equal({}.invadido, undefined);
});

test('sincronia: lista de aparelhos, sem gravar à toa nem avisar mudança que não houve', async (t) => {
  let codigo = ''; const g = await criarGoogleFalso(() => codigo), chamadas = g.pedidos, raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-ap-')), cofre = { cifrar: (x) => x, decifrar: (x) => x };
  t.after(() => { g.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  const novo = (n, tipo) => criarDrive({ arquivo: path.join(raiz, n, 'drive.dat'), cofre, aceitarLocal: true, baixarTudo: false, lista: () => [], aparelho: () => ({ nome: n, tipo, versao: '0.12.0' }) }), A = novo('Computador', 'computador'), B = novo('Celular', 'celular');
  codigo = A.script('https://drive.google.com/drive/folders/pasta-da-pessoa'); await A.conectar(g.base);
  const nomes = (d) => d.status().aparelhos.map(x => x.nome + (x.este ? '*' : '')).sort();
  let a = { imoveis: [{ id: 'x1', nome: 'Exemplo', parcelas: [] }], remessas: [], settings: {}, indices: {} }, b = { imoveis: [], remessas: [], settings: {}, indices: {} };
  const aplicar = (d, r) => { if (r.dados) return structuredClone(r.dados); if (r.rev) d.sinc = r.rev; return d; };
  a = aplicar(a, await A.enviar(structuredClone(a), true)); assert.deepEqual(nomes(A), ['Computador*']);
  await B.entrar(A.ligacao()); const rb = await B.enviar(structuredClone(b), false, null, true); assert.equal(rb.mudou, true); b = aplicar(b, rb); b = aplicar(b, await B.enviar(structuredClone(b)));
  assert.deepEqual(nomes(B), ['Celular*', 'Computador']); assert.equal(b.aparelhos, undefined); assert.equal(b.imoveis.length, 1);
  const ra = await A.enviar(structuredClone(a), false, null, true); assert.deepEqual([ra.ok, ra.dados, typeof ra.rev], [true, undefined, 'string']); a = aplicar(a, ra); assert.deepEqual(nomes(A), ['Celular', 'Computador*']);
  // logo depois, abrir de novo não grava nada
  for (const [d, x] of [[A, a], [B, b], [A, a], [B, b]]) { const n = chamadas.filter(c => c === 'dados').length; Object.assign(x, await d.enviar(structuredClone(x), false, null, true).then(r => r.rev ? { sinc: r.rev } : {})); assert.equal(chamadas.filter(c => c === 'dados').length, n); }
  await A.tirar(A.status().aparelhos.find(x => !x.este).id); assert.deepEqual(nomes(A), ['Computador*']); a = aplicar(a, await A.enviar(structuredClone(a), false, null, true)); assert.deepEqual(nomes(A), ['Computador*']);
  b.imoveis[0].nome = 'Mudou'; const r2 = await B.enviar(structuredClone(b)); assert.equal(r2.ok, true); a = aplicar(a, await A.enviar(structuredClone(a), false, null, true)); assert.equal(a.imoveis[0].nome, 'Mudou'); assert.deepEqual(nomes(A), ['Celular', 'Computador*']); // usou de novo: volta
});

test('sincronia: refazer a conexão na mesma pasta corta o celular perdido e mantém os dados', async (t) => {
  let codigo = ''; const g = await criarGoogleFalso(() => codigo), raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'dcc-corte-')), cofre = { cifrar: (x) => x, decifrar: (x) => x };
  t.after(() => { g.fechar(); fs.rmSync(raiz, { recursive: true, force: true }); });
  const novo = (n) => criarDrive({ arquivo: path.join(raiz, n, 'drive.dat'), cofre, aceitarLocal: true, baixarTudo: false, lista: () => [], aparelho: () => ({ nome: n, tipo: 'celular', versao: '1' }) }), A = novo('pc'), B = novo('perdido'), C = novo('atual'), LINK = 'https://drive.google.com/drive/folders/pasta-da-pessoa';
  codigo = A.script(LINK); await A.conectar(g.base); let a = base(); a.sinc = (await A.enviar(copia(a), true)).rev; const vazio = () => ({ imoveis: [], remessas: [], settings: {}, indices: {} });
  await B.entrar(A.ligacao()); assert.equal((await B.enviar(vazio(), false, null, true)).dados.imoveis.length, 1);
  codigo = A.script(LINK); await A.conectar(g.base); const r = await A.enviar(copia(a), true); assert.equal(r.ok, true); assert.equal((r.dados || a).imoveis.length, 1); assert.equal(g.vivos('dados').length, 1);
  assert.match((await B.enviar({ ...vazio(), imoveis: [{ id: 'z', nome: 'intruso' }] }, true)).erro, /outra conexão/);
  await C.entrar(A.ligacao()); assert.equal((await C.enviar(vazio(), false, null, true)).dados.imoveis[0].nome, 'Exemplo');
});
