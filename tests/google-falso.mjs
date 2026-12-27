// Faz o papel do Google nos testes: roda o drive.gs de verdade sobre um Drive na memória, com o mesmo redirecionamento do Apps Script.
import http from 'node:http';
import vm from 'node:vm';

/** @param lerCodigo devolve o código que a pessoa "publicou" no Apps Script */
export async function criarGoogleFalso(lerCodigo) {
  const g = { itens: new Map(), pedidos: [], semEspaco: false, negarPasta: false, semAcesso: false, falharDepois: null, semPlanilhas: false, propriedades: {}, trocarCodigo: (c) => c, demora: () => 0 };
  let n = 0;
  const it = (l) => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const filhos = (pai, pasta) => [...g.itens.values()].filter(x => x.pai === pai && x.pasta === pasta).map(api);
  const novo = (x) => { const o = { id: `item-${++n}-codigo`, descricao: '', lixo: false, quando: new Date(Date.now() + n), conteudo: Buffer.alloc(0), ...x }; g.itens.set(o.id, o); return o; };
  const gravavel = () => { if (g.semEspaco) throw new Error("The user's Drive storage quota has been exceeded."); };
  function api(o) {
    const a = {
      getId: () => o.id, getName: () => o.nome, getDescription: () => o.descricao || null, isTrashed: () => o.lixo, getLastUpdated: () => o.quando,
      setDescription: (t) => { o.descricao = t; return a; }, setTrashed: (v) => { o.lixo = v; return a; }, moveTo: (p) => { o.pai = p.getId(); return a; },
      setContent: (t) => { gravavel(); o.conteudo = Buffer.from(t); o.quando = new Date(Date.now() + ++n); return a; },
      getBlob: () => ({ getDataAsString: () => o.conteudo.toString('utf8'), getBytes: () => [...new Int8Array(o.conteudo)] }), // o Apps Script usa bytes com sinal
      setName: (n) => { o.nome = n; return a; }, getFolders: () => it(filhos(o.id, true)), getFiles: () => it(filhos(o.id, false)), getFoldersByName: (nome) => it(filhos(o.id, true).filter(x => x.getName() === nome)),
      createFolder: (nome) => { if (g.negarPasta) throw new Error('Access denied: DriveApp.'); return api(novo({ pai: o.id, pasta: true, nome })); },
      createFile: (x, texto) => { gravavel(); return api(novo(typeof x === 'string' ? { pai: o.id, pasta: false, nome: x, conteudo: Buffer.from(texto) } : { pai: o.id, pasta: false, nome: x.nome, conteudo: Buffer.from(x.bytes) })); },
    };
    return a;
  }
  /** Planilha de mentira: guarda valores e formatos e recusa tabela do tamanho errado, como o Google. */
  function aba(nome) {
    const s = { nome, linhas: [], formatos: [] };
    const faixa = (l, c, nl = 1, nc = 1) => {
      const poe = (onde, m) => { if (m.length !== nl || m.some(x => x.length !== nc)) throw new Error('The number of rows/columns in the data does not match the range'); m.forEach((x, i) => { const y = (s[onde][l - 1 + i] ||= []); x.forEach((v, j) => { y[c - 1 + j] = v; }); }); };
      const f = new Proxy({}, { get: (_, k) => k === 'setValues' ? (m) => { poe('linhas', m); return f; } : k === 'setNumberFormats' ? (m) => { poe('formatos', m); return f; } : /^set(FontWeight|FontColor|Background|VerticalAlignment|Wrap)$/.test(k) ? () => f : undefined });
      return f;
    };
    return Object.assign(s, { getRange: faixa, setName: (n) => { s.nome = n; }, setFrozenRows() {}, setColumnWidth() {}, setColumnWidths() {}, clear() { s.linhas = []; s.formatos = []; },
      insertRowsBefore: (l, k) => { for (const x of [s.linhas, s.formatos]) { while (x.length < l - 1) x.push([]); x.splice(l - 1, 0, ...Array.from({ length: k }, () => [])); } } });
  }
  const planilha = (o) => ({ getId: () => o.id, setSpreadsheetLocale() {}, getSheets: () => o.abas, getSheetByName: (x) => o.abas.find(s => s.nome === x) || null, insertSheet: (x, i) => { const s = aba(x); o.abas.splice(i, 0, s); return s; } });
  g.aba = (nome) => g.vivos('registro')[0]?.abas.find(s => s.nome === nome)?.linhas;
  novo({ id: 'pasta-da-pessoa', pasta: true, nome: 'Apartamento' });
  novo({ id: 'arquivo-particular', pasta: false, nome: 'particular.txt', pai: 'pasta-da-pessoa', conteudo: Buffer.from('não é do app') });
  const permitido = () => { if (g.semPlanilhas) throw new Error('You do not have permission to call SpreadsheetApp.create.'); };
  const servicos = {
    SpreadsheetApp: { create: (nome) => { permitido(); return planilha(novo({ pai: 'raiz', pasta: false, nome, abas: [aba('Página1')] })); }, openById: (id) => { permitido(); return planilha(g.itens.get(id)); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => g.propriedades[k] ?? null, setProperty: (k, v) => { g.propriedades[k] = v; } }) },
    DriveApp: { getFileById: (id) => api(g.itens.get(id)), getFolderById: (id) => { const o = g.itens.get(id); if (!o?.pasta) throw new Error('No item with the given ID could be found.'); return api(o); } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ texto: t, setMimeType() { return this; } }) },
    Utilities: { base64Decode: (t) => [...new Int8Array(Buffer.from(t, 'base64'))], base64Encode: (b) => Buffer.from(Int8Array.from(b).buffer).toString('base64'), newBlob: (bytes, tipo, nome) => ({ bytes: Int8Array.from(bytes), nome }) },
  };
  g.executar = (funcao) => vm.runInNewContext(`${g.trocarCodigo(lerCodigo())}\n;${funcao}()`, servicos); // botão Executar do editor
  const respostas = new Map();
  const srv = http.createServer((q, r) => {
    const partes = []; q.on('data', x => partes.push(x)); q.on('end', () => {
      r.setHeader('Access-Control-Allow-Origin', '*'); // o Apps Script responde assim, e o celular precisa
      if (q.method === 'GET') return r.end(respostas.get(q.url) ?? 'nada');
      const corpo = Buffer.concat(partes).toString(), acao = JSON.parse(corpo)?.acao, espera = g.demora(corpo);
      g.pedidos.push(acao);
      const saida = g.semAcesso ? '<html>Fazer login</html>' : vm.runInNewContext(`${g.trocarCodigo(lerCodigo())}\n;doPost(pedido).texto`, { ...servicos, pedido: { postData: { contents: corpo } } });
      if (g.falharDepois === acao) { g.falharDepois = null; return q.socket.destroy(); } // gravou, mas a resposta se perdeu
      const volta = `/resposta/${++n}`; respostas.set(volta, saida);
      setTimeout(() => { r.writeHead(302, { Location: volta }); r.end(); }, espera);
    });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  g.base = `http://127.0.0.1:${srv.address().port}`;
  g.novo = novo;
  g.vivos = (tipo) => [...g.itens.values()].filter(a => a.descricao.startsWith(`app-${tipo}:`) && !a.lixo);
  g.fechar = () => { srv.close(); srv.closeAllConnections(); };
  return g;
}
