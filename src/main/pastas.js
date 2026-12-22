const path = require('path');
const fs = require('fs');

// O nome antigo do app vem primeiro: quem já usava continua com a mesma pasta
const NOMES = ['Meus Imoveis - dados', 'Do Contrato a Chave - dados'];

/** A pasta tem imóveis ou remessas? Arquivo ilegível conta como "tem": nunca trocar de pasta em silêncio por causa de um erro. */
function temDados(pasta) {
  const f = path.join(pasta, 'dados.json');
  if (!fs.existsSync(f)) return false;
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    return !!(d.imoveis?.length || d.remessas?.length);
  } catch { return true; }
}

/** Pasta de dados ao lado do programa (a de nome antigo continua valendo se existir). */
function pastaAoLado(base) {
  const existentes = NOMES.map(n => path.join(base, n)).filter(p => fs.existsSync(p));
  return existentes.find(temDados) || existentes[0] || path.join(base, NOMES[1]);
}

/**
 * Onde a versão portátil guarda os dados. O arquivo único e a pasta portátil usam a mesma pasta:
 * 1) ao lado do programa, se já tiver dados; 2) até duas pastas acima (zip descompactado ao lado do .exe);
 * 3) a última pasta usada neste computador; 4) uma nova, ao lado do programa.
 */
function escolherPasta(base, ultima) {
  const propria = pastaAoLado(base);
  if (temDados(propria)) return propria;
  let acima = base;
  for (let i = 0; i < 2; i++) {
    acima = path.dirname(acima);
    const p = pastaAoLado(acima);
    if (temDados(p)) return p;
  }
  return ultima && temDados(ultima) ? ultima : propria;
}

module.exports = { escolherPasta, temDados };
