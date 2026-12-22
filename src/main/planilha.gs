/**
 * Do Contrato à Chave: recebe os dados do app e preenche esta planilha.
 * O app é quem manda: o que for digitado nas células amarelas daqui é trocado no próximo envio.
 * Não compartilhe este código: a CHAVE abaixo é a senha entre o app e a planilha.
 * @OnlyCurrentDoc
 */
var CHAVE = '__CHAVE__';

function doGet() {
  return ContentService.createTextOutput('Do Contrato à Chave: ligação ativa. Cole este endereço no app.');
}

function doPost(e) {
  var r;
  var trava = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.chave !== CHAVE) throw new Error('CHAVE_INVALIDA');
    trava.waitLock(60000);
    r = gravar(d.dados);
  } catch (erro) {
    r = { ok: false, erro: String(erro.message || erro) };
  } finally {
    trava.releaseLock();
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function gravar(d) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var aba = function (nome) {
    var s = ss.getSheetByName(nome);
    if (!s) throw new Error('A aba "' + nome + '" não existe nesta planilha');
    return s;
  };
  var im = aba('Imóveis'), pa = aba('Parcelas'), cu = aba('Custos'), cfg = aba('Configurações'), man = aba('Índices manuais');
  var MAX_IM = 20;
  if (d.imoveis.length > MAX_IM) throw new Error('A planilha comporta até ' + MAX_IM + ' imóveis');

  // garante linhas com fórmula para tudo que veio (11 = coluna Status, 7 = 1ª coluna calculada de Custos)
  var linP = garantirLinhas(pa, 11, d.parcelas.length);
  var linC = garantirLinhas(cu, 7, d.custos.length);
  prepararFinanciamento(im, pa, linP, MAX_IM);
  prepararVendidos(pa, linP, MAX_IM);

  // links de comprovante digitados aqui continuam na mesma parcela
  var ids = pa.getRange(2, 45, linP, 1).getValues(), antigos = pa.getRange(2, 9, linP, 1).getValues(), links = {};
  for (var i = 0; i < linP; i++) if (ids[i][0] !== '' && antigos[i][0] !== '') links[ids[i][0]] = antigos[i][0];

  im.getRange(2, 1, MAX_IM, 22).setValues(completar(d.imoveis, MAX_IM, 22));
  SpreadsheetApp.flush(); // as parcelas só aceitam nomes que já estão na aba Imóveis
  pa.getRange(2, 1, linP, 8).setValues(completar(d.parcelas.map(function (p) { return p.c; }), linP, 8));
  pa.getRange(2, 9, linP, 1).setValues(completar(d.parcelas.map(function (p) { return [links[p.id] || '']; }), linP, 1));
  pa.getRange(2, 44, linP, 2).setValues(completar(d.parcelas.map(function (p) { return [p.amort, p.id]; }), linP, 2));
  cu.getRange(2, 1, linC, 6).setValues(completar(d.custos, linC, 6));

  gravarRemessas(ss, d.remessas || []);

  var c = d.config;
  cfg.getRange('B7').setValue(c.cenario);
  cfg.getRange('B10').setValue(c.metodo);
  cfg.getRange('B12:B18').setValues(c.taxas.map(function (t) { return [t]; }));
  cfg.getRange('B20:B21').setValues([[c.corretagem], [c.dias]]);

  // CUB digitado no app, só nas colunas dos estados enviados
  var cab = man.getRange(1, 1, 1, man.getLastColumn()).getValues()[0];
  Object.keys(d.manuais).forEach(function (nome) {
    var col = cab.indexOf(nome) + 1;
    if (!col) throw new Error('Falta a coluna ' + nome + ' em "Índices manuais": use a versão mais nova da planilha');
    var valores = d.manuais[nome];
    if (!Object.keys(valores).length) return;
    var meses = man.getRange(2, 1, 468, 1).getValues();
    man.getRange(2, col, 468, 1).setValues(meses.map(function (m) { var v = valores[String(m[0])]; return [v === undefined ? '' : v]; }));
  });

  // se o imóvel escolhido nestas abas não existe mais, escolhe outro
  var nomes = d.imoveis.map(function (l) { return l[0]; });
  var an = aba('Análise').getRange('B3'), pv = aba('Previsão').getRange('B3');
  if (nomes.indexOf(an.getValue()) < 0) an.setValue(nomes[0] || '');
  if (pv.getValue() !== 'Todos' && nomes.indexOf(pv.getValue()) < 0) pv.setValue('Todos');

  var quando = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
  aba('Painel').getRange('C2').setValue('Recebido do app em ' + quando).setFontStyle('italic').setFontColor('#5f6670');
  SpreadsheetApp.flush();
  return { ok: true, codigo: 2, imoveis: d.imoveis.length, parcelas: d.parcelas.length, link: ss.getUrl() };
}

/** Imóvel vendido não tem parcela em aberto: troca a fórmula do Status nas planilhas feitas antes da versão 0.9.2. */
function prepararVendidos(pa, linhas, maxIm) {
  if (pa.getRange(2, 11).getFormula().indexOf('$O$2') >= 0) return;
  var f = [], im = function (col, r) { return 'INDEX(Imóveis!$' + col + '$2:$' + col + '$' + (1 + maxIm) + ';N' + r + ')'; };
  for (var r = 2; r < 2 + linhas; r++) {
    f.push(['=IF(A' + r + '="";"";IF($N' + r + '="";"Imóvel não cadastrado";IF(AI' + r + ';"Pago";IF(OR(O' + r + '>' + im('AA', r) +
      ';AND(N(' + im('O', r) + ')>0;N(' + im('O', r) + ')<=Configurações!$B$3));"Transferida";IF(AH' + r + '<Configurações!$B$3;"Em aberto";IF(AG' + r + ';"Estimada";"Prevista"))))))']);
  }
  pa.getRange(2, 11, linhas, 1).setFormulas(f);
}

/** Aba Remessas (euros enviados, reais recebidos e cotação); é criada se a planilha for antiga. */
function gravarRemessas(ss, lista) {
  var ab = ss.getSheetByName('Remessas');
  if (!ab) {
    if (!lista.length) return;
    ab = ss.insertSheet('Remessas');
    ab.getRange(1, 1, 1, 8).setValues([['Data', 'Euros enviados (€)', 'Reais recebidos (R$)', 'Imóvel', 'Observação', 'Sua cotação (R$ por €)', 'Cotação do mês (Banco Central)', 'Diferença']]).setFontWeight('bold');
    ab.getRange(1, 10, 3, 1).setValues([['Total enviado (€)'], ['Total recebido (R$)'], ['Sua cotação média']]).setFontWeight('bold');
    ab.getRange(1, 11, 3, 1).setFormulas([['=SUM(B2:B)'], ['=SUM(C2:C)'], ['=IF(K1>0;K2/K1;"")']]);
    ab.getRange(1, 11).setNumberFormat('[$€] #,##0.00'); ab.getRange(2, 11).setNumberFormat('"R$" #,##0.00'); ab.getRange(3, 11).setNumberFormat('"R$" 0.0000');
  }
  var total = Math.max(300, lista.length);
  if (ab.getMaxRows() < total + 1) ab.insertRowsAfter(ab.getMaxRows(), total + 1 - ab.getMaxRows());
  ab.getRange(2, 1, total, 5).setValues(completar(lista, total, 5));
  ab.getRange(2, 1, total, 1).setNumberFormat('dd/mm/yyyy');
  ab.getRange(2, 2, total, 1).setNumberFormat('[$€] #,##0.00');
  ab.getRange(2, 3, total, 1).setNumberFormat('"R$" #,##0.00');
  var f = [];
  for (var r = 2; r < 2 + total; r++) {
    var busca = "INDEX('Índices'!$A$4:$AZ$700;YEAR(A" + r + ')*12+MONTH(A' + r + ")-24144;MATCH(\"EUR\";'Índices'!$A$1:$AZ$1;0))";
    f.push(['=IF(OR(N(B' + r + ')=0;N(C' + r + ')=0);"";C' + r + '/B' + r + ')', '=IF(A' + r + '="";"";IFERROR(IF(N(' + busca + ')>0;' + busca + '/10000;"");""))',
      '=IF(OR(F' + r + '="";G' + r + '="");"";F' + r + '/G' + r + '-1)']);
  }
  ab.getRange(2, 6, total, 3).setFormulas(f);
  ab.getRange(2, 6, total, 2).setNumberFormat('"R$" 0.0000');
  ab.getRange(2, 8, total, 1).setNumberFormat('0.00%');
}

/** Completa a tabela com linhas vazias e impede que um texto vire fórmula. */
function completar(linhas, total, colunas) {
  var out = linhas.map(function (l) {
    return l.map(function (v) { return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; });
  });
  while (out.length < total) { var vazia = []; for (var i = 0; i < colunas; i++) vazia.push(''); out.push(vazia); }
  return out;
}

/** Conta as linhas com fórmula e, se faltar, insere no meio da tabela (assim as fórmulas das outras abas crescem junto). */
function garantirLinhas(aba, colFormula, precisa) {
  var f = aba.getRange(2, colFormula, aba.getMaxRows() - 1, 1).getFormulas(), n = 0;
  while (n < f.length && f[n][0] !== '') n++;
  if (n < 10) throw new Error('A aba "' + aba.getName() + '" está sem as fórmulas');
  if (precisa <= n) return n;
  var extra = precisa - n + 60, modelo = 5, cols = aba.getMaxColumns();
  aba.insertRowsAfter(modelo, extra);
  aba.getRange(modelo, 1, 1, cols).copyTo(aba.getRange(modelo + 1, 1, extra, cols));
  return n + extra;
}

/** Duas colunas ocultas (amortização e id) e duas fórmulas, para o financiamento não inflar o saldo devedor. */
function prepararFinanciamento(im, pa, linhas, maxIm) {
  if (pa.getMaxColumns() < 45) pa.insertColumnsAfter(pa.getMaxColumns(), 45 - pa.getMaxColumns());
  var pronto = pa.getRange(1, 44).getValue() === 'amortização' && /\$?AR/.test(pa.getRange(2, 32).getFormula()) && im.getRange(2, 34).getFormula().indexOf('COUNTIFS') >= 0;
  if (pronto) return;
  pa.getRange(1, 44, 1, 2).setValues([['amortização', 'id no app']]);
  pa.hideColumns(44, 2);
  var f = [];
  for (var r = 2; r < 2 + linhas; r++) f.push(['=IF($N' + r + '="";0;IF(AR' + r + '<>"";AR' + r + ';N(D' + r + ')*AE' + r + '))']);
  pa.getRange(2, 32, linhas, 1).setFormulas(f);
  var fim = 1 + linhas, g = [];
  for (r = 2; r < 2 + maxIm; r++) {
    g.push(['=IF(A' + r + '="";"";IF(AND(N(D' + r + ')>0;COUNTIFS(Parcelas!$A$2:$A$' + fim + ';A' + r + ';Parcelas!$B$2:$B$' + fim + ';"Financiamento")=0;ABS(N(AG' + r + ')-D' + r + ')*100>D' + r + ')' +
      ';"Parcelas somam "&TEXT(AG' + r + ';"#,##0")&": confira";IF(OR(AD' + r + '<0;AE' + r + '<0);"Índice sem dados: preencha Índices manuais";IF(G' + r + '="";"Falta o mês-base";"OK"))))']);
  }
  im.getRange(2, 34, maxIm, 1).setFormulas(g);
}
