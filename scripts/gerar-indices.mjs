// Gera indices/indices.csv para o app e para quem ainda usa a planilha das versões até a 0.9.5 (fórmula IMPORTDATA).
// Roda todo dia na tarefa do GitHub (.github/workflows/indices.yml) e também à mão: node scripts/gerar-indices.mjs
//
// Formato (só números inteiros, para não depender do idioma da planilha):
//   linha 1: mes, INCC_DI, INCC_M, IPCA, IGPM, CDI, TR, CUB_AC, ... (CUB R8-N sem desoneração por estado)
//   linha 2: primeiro, <primeiro mês com dado de cada coluna, AAAAMM>
//   linha 3: ultimo,   <último mês com dado de cada coluna, AAAAMM>
//   linhas 4+: um mês por linha, de 201201 até o mês mais recente, sem pular nenhum.
// Valores são "níveis": a planilha só usa a razão entre dois meses, então a escala não importa.
//   índices em % (INCC, IPCA, IGP-M, CDI, TR): produto acumulado desde jan/2012, × 1.000.000
//   CUB: valor em centavos de R$/m²
//   EUR e BTC: preço em R$ × 10.000 (média do mês; no mês atual, a última cotação)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { buscarBCB, buscarCUB, buscarEuro, buscarBitcoin } = require('../src/main/indices.js');

const UFS_CUB = ['AC', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MG', 'PR', 'PB', 'PA', 'PE', 'PI', 'RN', 'RJ', 'RO', 'RR', 'SC', 'SE'];
const BCB = { INCC_DI: 'INCC-DI', INCC_M: 'INCC-M', IPCA: 'IPCA', IGPM: 'IGPM', CDI: 'CDI', TR: 'TR' };
const COLUNAS = [...Object.keys(BCB), ...UFS_CUB.map(uf => `CUB_${uf}`), 'EUR', 'BTC'];
const INICIO = '2012-01';
const ARQ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'indices', 'indices.csv');

const proximoMes = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
const aaaamm = (m) => m.replace('-', '');

// lê o CSV anterior: se uma fonte falhar hoje, a coluna antiga é mantida
function lerAnterior() {
  if (!fs.existsSync(ARQ)) return {};
  const linhas = fs.readFileSync(ARQ, 'utf8').trim().split(/\r?\n/).map(l => l.split(','));
  const cab = linhas[0];
  const cols = {};
  cab.slice(1).forEach((c, i) => {
    cols[c] = {};
    for (const l of linhas.slice(3)) if (l[i + 1] !== '' && l[i + 1] != null) cols[c][`${l[0].slice(0, 4)}-${l[0].slice(4)}`] = Number(l[i + 1]);
  });
  return cols;
}

function niveisDePercentual(valores) {
  const meses = Object.keys(valores).filter(m => m >= INICIO).sort();
  const out = {};
  let nivel = 1;
  for (let m = meses[0]; m && m <= meses.at(-1); m = proximoMes(m)) {
    if (valores[m] != null) nivel *= 1 + valores[m] / 100; // mês sem dado: mantém o nível
    out[m] = Math.round(nivel * 1e6);
  }
  return out;
}

const anterior = lerAnterior();
const colunas = {};
const falhas = [];

for (const [col, chave] of Object.entries(BCB)) {
  try { colunas[col] = niveisDePercentual((await buscarBCB(chave, '01/01/2012')).valores); }
  catch (e) { falhas.push(`${col}: ${e.message}`); if (anterior[col]) colunas[col] = anterior[col]; }
}
for (const [col, buscar] of [['EUR', buscarEuro], ['BTC', buscarBitcoin]]) {
  try { colunas[col] = Object.fromEntries(Object.entries((await buscar()).valores).filter(([m]) => m >= INICIO).map(([m, v]) => [m, Math.round(v * 1e4)])); }
  catch (e) { falhas.push(`${col}: ${e.message}`); if (anterior[col]) colunas[col] = anterior[col]; }
}
for (const uf of UFS_CUB) { // um estado de cada vez: o site da CBIC é lento
  const col = `CUB_${uf}`;
  try {
    const { valores } = await buscarCUB(uf, 'R8-N', 'sem');
    colunas[col] = Object.fromEntries(Object.entries(valores).filter(([m]) => m >= INICIO).map(([m, v]) => [m, Math.round(v * 100)]));
  } catch (e) { falhas.push(`${col}: ${e.message}`); if (anterior[col]) colunas[col] = anterior[col]; }
}

const ultimoGeral = Object.values(colunas).flatMap(c => Object.keys(c)).sort().at(-1);
if (!ultimoGeral) { console.error('Nenhum índice obtido.', falhas); process.exit(1); }
const meses = [];
for (let m = INICIO; m <= ultimoGeral; m = proximoMes(m)) meses.push(m);

const extremos = (c, f) => { const ks = Object.keys(colunas[c] || {}).sort(); return ks.length ? aaaamm(f === 'primeiro' ? ks[0] : ks.at(-1)) : ''; };
const linhas = [
  ['mes', ...COLUNAS],
  ['primeiro', ...COLUNAS.map(c => extremos(c, 'primeiro'))],
  ['ultimo', ...COLUNAS.map(c => extremos(c, 'ultimo'))],
  ...meses.map(m => [aaaamm(m), ...COLUNAS.map(c => colunas[c]?.[m] ?? '')]),
];
fs.mkdirSync(path.dirname(ARQ), { recursive: true });
fs.writeFileSync(ARQ, linhas.map(l => l.join(',')).join('\n') + '\n');
console.log(`indices.csv: ${meses.length} meses (${meses[0]} a ${meses.at(-1)}), ${COLUNAS.length} índices.`);
if (falhas.length) console.log('Falhas (mantidos os valores anteriores):\n  ' + falhas.join('\n  '));
