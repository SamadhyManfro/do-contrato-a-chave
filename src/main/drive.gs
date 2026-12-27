/**
 * Do Contrato à Chave: guarda a cópia de segurança do app numa pasta do seu Google Drive.
 * Mantém também uma planilha com o resumo dos imóveis e o histórico das alterações.
 * O Google pede acesso ao Drive e às planilhas, mas este código só lê e grava na PASTA abaixo.
 * Não compartilhe este código: a CHAVE é a senha entre o app e a pasta.
 */
var CHAVE = '__CHAVE__';
var PASTA = '__PASTA__';
var NOME_DADOS = 'Dados - Do Contrato à Chave';
var NOME_DOCUMENTOS = 'Documentos - Do Contrato à Chave';
var NOME_REGISTRO = 'Registro - Do Contrato à Chave';
var CODIGO = 7; // versão deste código, para o app avisar quando for preciso trocar
var PARTE = 6 * 1024 * 1024; // os documentos voltam para o app em partes deste tamanho

/** Execute esta função uma vez (botão Executar) para o Google pedir a autorização. Ela cria a planilha de registro. */
function autorizar() {
  abrirRegistro(abrirPasta());
}

function doGet() {
  return ContentService.createTextOutput('Do Contrato à Chave: ligação ativa. Cole este endereço no app.');
}

function doPost(e) {
  var r, trava = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.chave !== CHAVE) throw new Error('CHAVE_INVALIDA');
    var acoes = { testar: testar, documentos: listarDocumentos, documento: gravarDocumento, lote: gravarLote, dados: gravarDados, copias: listarCopias, baixar: baixar, arrumar: arrumar, apagar: apagar };
    if (!Object.prototype.hasOwnProperty.call(acoes, d.acao)) throw new Error('Pedido desconhecido');
    trava.waitLock(60000);
    r = acoes[d.acao](abrirPasta(), d, trava);
    r.ok = true;
  } catch (erro) {
    r = { ok: false, erro: String(erro.message || erro) };
  } finally {
    trava.releaseLock();
  }
  r.codigo = CODIGO;
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function abrirPasta() {
  var p;
  try { p = DriveApp.getFolderById(PASTA); } catch (erro) { throw new Error('PASTA_NAO_ENCONTRADA'); }
  if (p.isTrashed()) throw new Error('PASTA_NAO_ENCONTRADA');
  return p;
}

function pastaDocumentos(pasta) {
  var it = pasta.getFoldersByName(NOME_DOCUMENTOS);
  while (it.hasNext()) { var p = it.next(); if (!p.isTrashed()) return p; }
  return pasta.createFolder(NOME_DOCUMENTOS);
}

/** Arquivos feitos pelo app (reconhecidos pela descrição); qualquer outro arquivo da pasta é ignorado. */
function arquivosDoApp(pasta, marca) {
  var lista = [], it = pasta.getFiles();
  while (it.hasNext()) {
    var a = it.next(), desc = a.getDescription() || '';
    if (desc.indexOf(marca) === 0 && !a.isTrashed()) lista.push({ arquivo: a, info: desc.slice(marca.length) });
  }
  return lista;
}

/** Confere a pasta e já cria a subpasta dos documentos: se não der para gravar, a conexão falha aqui. */
function testar(pasta) {
  pastaDocumentos(pasta);
  return { pasta: pasta.getName() };
}

/** Subpasta com o nome do imóvel. */
function pastaDoImovel(raiz, nome) {
  var it = raiz.getFoldersByName(String(nome));
  while (it.hasNext()) { var p = it.next(); if (!p.isTrashed()) return p; }
  p = raiz.createFolder(String(nome));
  p.setDescription('app-imovel');
  return p;
}

/** Documentos do app, soltos (versões antigas) ou na pasta de cada imóvel. */
function documentosDoApp(pasta) {
  var raiz = pastaDocumentos(pasta), lista = arquivosDoApp(raiz, 'app-documento:'), it = raiz.getFolders();
  while (it.hasNext()) {
    var p = it.next();
    if (p.isTrashed()) continue;
    arquivosDoApp(p, 'app-documento:').forEach(function (x) { x.pasta = p.getName(); lista.push(x); });
  }
  return lista;
}

/** Deixa cada documento na pasta do imóvel e com o nome original. Trabalha em partes, porque o Google limita o tempo. */
function arrumar(pasta, d) {
  var raiz = pastaDocumentos(pasta), docs = {}, pastas = {}, feitos = 0, falta = false;
  documentosDoApp(pasta).forEach(function (x) { docs[x.info] = x; });
  d.documentos.forEach(function (x) {
    var doc = docs[x.chave];
    if (!doc || (doc.pasta === x.pasta && doc.arquivo.getName() === x.nome)) return;
    if (feitos >= 60) { falta = true; return; }
    feitos++;
    if (doc.pasta !== x.pasta) doc.arquivo.moveTo(pastas[x.pasta] = pastas[x.pasta] || pastaDoImovel(raiz, x.pasta));
    if (doc.arquivo.getName() !== x.nome) doc.arquivo.setName(x.nome);
  });
  if (!falta) tirarVazias(raiz); // pasta com o nome antigo do imóvel, já sem nada dentro
  return { falta: falta };
}

/** Documentos que a pessoa excluiu no app vão para a lixeira do Drive. */
function apagar(pasta, d) {
  documentosDoApp(pasta).forEach(function (x) { if (d.documentos.indexOf(x.info) >= 0) x.arquivo.setTrashed(true); });
  tirarVazias(pastaDocumentos(pasta));
  return {};
}

function tirarVazias(raiz) {
  var it = raiz.getFolders();
  while (it.hasNext()) { var p = it.next(); if (!p.isTrashed() && p.getDescription() === 'app-imovel' && vazia(p)) p.setTrashed(true); }
}

function vazia(p) {
  var a = p.getFiles(), s = p.getFolders();
  while (a.hasNext()) if (!a.next().isTrashed()) return false;
  while (s.hasNext()) if (!s.next().isTrashed()) return false;
  return true;
}

function listarDocumentos(pasta, d) {
  var r = { documentos: documentosDoApp(pasta).map(function (x) { return { chave: x.info, id: x.arquivo.getId() }; }) };
  if (d.copias) r.copias = listarCopias(pasta).copias; // poupa um pedido ao abrir o app
  if (d.pc) { // o celular ou o computador mudou alguma coisa desde a versão que este aparelho conhece?
    var a = dadosAtuais(pasta, d.pc)[0];
    if (a && revisao(a) !== d.rev) r.novo = conteudo(a);
  }
  return r;
}

function gravarDocumento(pasta, d) {
  var raiz = pastaDocumentos(pasta);
  criarDocumento(d.pasta ? pastaDoImovel(raiz, d.pasta) : raiz, d);
  return {};
}

/** Vários documentos num pedido só. As pastas são preparadas um pedido por vez; os arquivos sobem ao mesmo tempo. */
function gravarLote(pasta, d, trava) {
  var raiz = pastaDocumentos(pasta), pastas = {};
  d.documentos.forEach(function (x) { if (x.pasta && !pastas[x.pasta]) pastas[x.pasta] = pastaDoImovel(raiz, x.pasta); });
  trava.releaseLock();
  d.documentos.forEach(function (x) { criarDocumento(x.pasta ? pastas[x.pasta] : raiz, x); });
  return {};
}

function criarDocumento(onde, d) {
  var a = onde.createFile(Utilities.newBlob(Utilities.base64Decode(d.b64), 'application/octet-stream', String(d.nome)));
  a.setDescription('app-documento:' + d.documento);
}

/** Cópias dos dados. A descrição guarda imóveis|computador; nas versões antigas do código, o computador estava no nome. */
function dadosDoApp(pasta) {
  return arquivosDoApp(pasta, 'app-dados:').map(function (x) {
    var i = x.info.split('|'), nome = x.arquivo.getName();
    return { arquivo: x.arquivo, nome: nome, rev: i[2] || '', imoveis: Number(i[0]) || 0, pc: i[1] || (nome.match(/-([a-f0-9]{12})\.json$/) || [])[1] || '', atual: !!i[1] };
  });
}

/** Os dados de um computador (e dos celulares ligados a ele), o arquivo atual primeiro. */
function dadosAtuais(pasta, pc) {
  return dadosDoApp(pasta).filter(function (x) { return x.pc === pc; }).sort(function (a, b) { return a.atual !== b.atual ? (a.atual ? -1 : 1) : a.nome < b.nome ? 1 : -1; });
}
function revisao(x) { return x.rev || 'antiga'; }
function conteudo(x) { return { rev: revisao(x), texto: x.arquivo.getBlob().getDataAsString('UTF-8') }; }

/** Um arquivo só por computador, sempre atualizado. Os que sobraram das versões antigas (um por dia) vão para a lixeira do Drive. */
function gravarDados(pasta, d) {
  if (!/^[a-f0-9]{12}$/.test(d.pc)) throw new Error('Pedido inválido');
  var todos = dadosDoApp(pasta), outros = todos.filter(function (x) { return x.atual && x.pc !== d.pc; }).length;
  var meus = dadosAtuais(pasta, d.pc);
  // outro aparelho gravou antes: devolve o que ele gravou, para o app juntar as duas alterações e tentar de novo
  if (meus.length && d.base !== undefined && d.base !== revisao(meus[0])) return { conflito: conteudo(meus[0]) };
  if (meus.length && d.base === undefined && meus[0].rev) throw new Error('Atualize o app neste computador: os dados agora são usados também por uma versão mais nova');
  var nome = NOME_DADOS + (outros ? ' (' + (outros + 1) + ')' : '') + '.json';
  var arquivo = meus.length ? meus[0].arquivo.setContent(d.texto) : pasta.createFile(nome, d.texto, 'application/json');
  if (meus.length && !meus[0].atual) arquivo.setName(nome);
  arquivo.setDescription('app-dados:' + (Number(d.imoveis) || 0) + '|' + d.pc + (/^[a-f0-9]{16}$/.test(d.rev) ? '|' + d.rev : ''));
  meus.slice(1).forEach(function (x) { x.arquivo.setTrashed(true); }); // só depois de gravar o novo
  if (!d.registro) return {};
  try { return { registro: gravarRegistro(pasta, d.registro) }; } // um problema no registro não pode impedir a cópia dos dados
  catch (erro) { return { registroErro: String(erro.message || erro) }; }
}

function abrirRegistro(pasta) {
  var achado = arquivosDoApp(pasta, 'app-registro:')[0];
  if (achado) return SpreadsheetApp.openById(achado.arquivo.getId());
  var ss = SpreadsheetApp.create(NOME_REGISTRO), arquivo = DriveApp.getFileById(ss.getId());
  arquivo.moveTo(pasta);
  arquivo.setDescription('app-registro:1');
  ss.setSpreadsheetLocale('pt_BR');
  ss.getSheets()[0].setName('Resumo');
  abaHistorico(ss);
  return ss;
}

function abaHistorico(ss) {
  var h = ss.getSheetByName('Histórico');
  if (h) return h;
  h = ss.insertSheet('Histórico', 1);
  cabecalho(h.getRange(1, 1, 1, 3).setValues([['Quando', 'Imóvel', 'O que mudou']]));
  h.setFrozenRows(1);
  h.setColumnWidth(1, 130); h.setColumnWidth(2, 220); h.setColumnWidth(3, 640);
  return h;
}

function cabecalho(faixa) { faixa.setFontWeight('bold').setFontColor('#ffffff').setBackground('#185fa5'); }

/** Texto digitado no app nunca vira fórmula. */
function semFormula(v) { return typeof v === 'string' && /^[=+\-@']/.test(v) ? ' ' + v : v; }

function gravarRegistro(pasta, reg) {
  var ss = abrirRegistro(pasta), props = PropertiesService.getScriptProperties();
  var feitos = JSON.parse(props.getProperty('lotes') || '[]'), linhas = [], novos = [];
  reg.lotes.forEach(function (l) { // se a resposta anterior se perdeu, o app manda o lote de novo: não repete
    if (feitos.indexOf(l.id) >= 0) return;
    novos.push(l.id);
    linhas = l.linhas.map(function (x) { return [l.quando, semFormula(x[0]), semFormula(x[1])]; }).concat(linhas); // mais nova em cima
  });
  if (linhas.length) {
    var h = abaHistorico(ss);
    h.insertRowsBefore(2, linhas.length);
    var faixa = h.getRange(2, 1, linhas.length, 3);
    faixa.setNumberFormats(linhas.map(function () { return ['dd/mm/yyyy hh:mm', '@', '@']; }))
      .setFontWeight('normal').setFontColor('#1b1f24').setBackground('#ffffff').setVerticalAlignment('top').setWrap(true).setValues(linhas);
    props.setProperty('lotes', JSON.stringify(feitos.concat(novos).slice(-300)));
  }
  gravarResumo(ss, reg);
  return { id: ss.getId() };
}

/** A aba Resumo é refeita a cada vez, sempre com a situação atual. */
function gravarResumo(ss, reg) {
  if (!reg.resumo) return;
  var s = ss.getSheetByName('Resumo') || ss.insertSheet('Resumo', 0), cols = reg.resumo.colunas, linhas = reg.resumo.linhas;
  var formatos = { texto: '@', reais: '"R$" #,##0.00', pct: '0%' };
  s.clear();
  s.getRange(1, 1, 1, 2).setNumberFormats([['@', 'dd/mm/yyyy hh:mm']]).setValues([['Atualizado pelo app em', reg.quando]]);
  cabecalho(s.getRange(3, 1, 1, cols.length).setValues([cols.map(function (c) { return c[0]; })]).setWrap(true));
  if (linhas.length) s.getRange(4, 1, linhas.length, cols.length)
    .setNumberFormats(linhas.map(function () { return cols.map(function (c) { return formatos[c[1]]; }); }))
    .setValues(linhas.map(function (l) { return l.map(semFormula); }));
  s.setFrozenRows(3);
  s.setColumnWidths(1, cols.length, 135); s.setColumnWidth(1, 220); s.setColumnWidth(9, 190);
}

function listarCopias(pasta) {
  return { copias: dadosDoApp(pasta).map(function (x) {
    return { id: x.arquivo.getId(), nome: x.nome, pc: x.pc, quando: x.arquivo.getLastUpdated().toISOString(), imoveis: x.imoveis };
  }) };
}

/** Entrega só arquivos que o app gravou nesta pasta, nunca outro arquivo do Drive. */
function baixar(pasta, d) {
  var achado = dadosDoApp(pasta).concat(documentosDoApp(pasta))
    .filter(function (x) { return x.arquivo.getId() === d.id; })[0];
  if (!achado) throw new Error('Esta cópia não está mais na pasta');
  var bytes = achado.arquivo.getBlob().getBytes(), de = Number(d.de) || 0;
  return { total: bytes.length, b64: Utilities.base64Encode(bytes.slice(de, de + PARTE)) };
}
