// Imitação mínima do Google Planilhas, para rodar src/main/planilha.gs fora do Google.
// Guarda só o que foi escrito; não calcula fórmulas.
import vm from 'node:vm';

function criarAba(nome, linhas, colunas, ini = {}) {
  let vals = new Map(), forms = new Map(Object.entries(ini.formulas || {}));
  for (const [k, v] of Object.entries(ini.valores || {})) vals.set(k, v);
  const k = (l, c) => `${l},${c}`;
  const aba = {
    linhas, colunas,
    v: (l, c) => vals.get(k(l, c)) ?? '', f: (l, c) => forms.get(k(l, c)) ?? '', set: (l, c, x) => vals.set(k(l, c), x),
    celulas: () => ({ valores: Object.fromEntries(vals), formulas: Object.fromEntries(forms) }),
    getName: () => nome, getMaxRows: () => aba.linhas, getMaxColumns: () => aba.colunas, getLastColumn: () => Math.max(...[...vals.keys()].map(x => +x.split(',')[1])),
    insertColumnsAfter: (_c, n) => { aba.colunas += n; }, hideColumns() { },
    insertRowsAfter(l0, n) {
      const mover = (m) => new Map([...m].map(([x, v]) => { const [l, c] = x.split(',').map(Number); return [k(l > l0 ? l + n : l, c), v]; }));
      vals = mover(vals); forms = mover(forms); aba.linhas += n;
    },
    getRange(l, c, nl = 1, nc = 1) {
      if (typeof l === 'string') { // "B7" ou "B12:B18"
        const [a, b = a] = l.split(':'); const L = (x) => +x.slice(1), C = (x) => x.charCodeAt(0) - 64;
        return aba.getRange(L(a), C(a), L(b) - L(a) + 1, C(b) - C(a) + 1);
      }
      if (l + nl - 1 > aba.linhas || c + nc - 1 > aba.colunas) throw new Error(`Intervalo fora da aba ${nome}`);
      const grade = (ler) => Array.from({ length: nl }, (_, i) => Array.from({ length: nc }, (_, j) => ler(l + i, c + j)));
      const escrever = (m, dados, outro) => {
        if (dados.length !== nl || dados.some(r => r.length !== nc)) throw new Error(`Tamanho errado em ${nome}: ${dados.length}x${dados[0]?.length}, esperado ${nl}x${nc}`);
        dados.forEach((r, i) => r.forEach((x, j) => {
          if (x === undefined || (typeof x === 'number' && isNaN(x))) throw new Error(`Valor inválido em ${nome} ${l + i},${c + j}`);
          m.set(k(l + i, c + j), x); outro.delete(k(l + i, c + j));
        }));
      };
      const r = {
        getValues: () => grade(aba.v), getValue: () => aba.v(l, c), getFormulas: () => grade(aba.f), getFormula: () => aba.f(l, c),
        setValues: (d) => { escrever(vals, d, forms); return r; }, setValue: (x) => { escrever(vals, [[x]], forms); return r; },
        setFormulas: (d) => { escrever(forms, d, vals); return r; }, setFontStyle: () => r, setFontColor: () => r, setFontWeight: () => r, setNumberFormat: () => r,
        copyTo(alvo) { alvo.preencher(l, c); },
        preencher(ol, oc) { for (let i = 0; i < nl; i++) for (let j = 0; j < nc; j++) for (const m of [vals, forms]) { const o = k(ol, oc + j); if (m.has(o)) m.set(k(l + i, c + j), m.get(o)); } },
      };
      return r;
    },
  };
  return aba;
}

/** Planilha com o mesmo desenho da aba de verdade (linhas com fórmula, cabeçalhos e meses). */
export function criarPlanilhaFalsa(codigo) {
  const coluna = (c, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${i + 2},${c}`, '=X']));
  const manuais = { '1,1': 'Mês' };
  ['SP', 'RS', 'MS', 'AL', 'TO', 'RO', 'SE', 'AP'].forEach((u, i) => { manuais[`1,${i + 2}`] = `CUB_${u}`; });
  for (let n = 0; n < 468; n++) manuais[`${n + 2},1`] = (2012 + Math.floor(n / 12)) * 100 + (n % 12) + 1;
  const abas = {
    'Imóveis': criarAba('Imóveis', 1000, 34, { formulas: coluna(34, 20) }),
    'Parcelas': criarAba('Parcelas', 1000, 43, { formulas: { ...coluna(11, 600), ...coluna(32, 600) } }),
    'Custos': criarAba('Custos', 1000, 26, { formulas: coluna(7, 300) }),
    'Configurações': criarAba('Configurações', 1000, 26),
    'Índices manuais': criarAba('Índices manuais', 1000, 26, { valores: manuais }),
    'Análise': criarAba('Análise', 1000, 26, { valores: { '3,2': 'Exemplo — apague esta linha' } }),
    'Previsão': criarAba('Previsão', 1000, 26, { valores: { '3,2': 'Todos' } }),
    'Painel': criarAba('Painel', 1000, 26),
  };
  const saida = (t) => ({ setMimeType: () => t, toString: () => t });
  const mundo = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => abas[n] || null, insertSheet: (n) => (abas[n] = criarAba(n, 200, 26)), getUrl: () => 'https://docs.google.com/spreadsheets/d/teste/edit' }), flush() { } },
    LockService: { getScriptLock: () => ({ waitLock() { }, releaseLock() { } }) },
    ContentService: { createTextOutput: saida, MimeType: { JSON: 'json' } },
    Utilities: { formatDate: () => '22/12/2026 10:00' },
  });
  vm.runInContext(codigo, mundo);
  return { abas, post: (corpo) => mundo.doPost({ postData: { contents: corpo } }) };
}
