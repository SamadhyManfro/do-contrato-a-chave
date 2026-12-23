// Restaurar a partir de uma pasta: backup do app, pasta de dados de outro computador, backup exportado ou a pasta do Google Drive baixada.
// Só lê a pasta escolhida; nada nela é alterado.
const fs = require('fs');
const path = require('path');

const MAX_PASTAS = 1000, MAX_JSON = 400, MAX_NIVEL = 4;

/** Nome do documento no Google Drive: legível e com um código que permite achar o documento mesmo depois de baixado. */
function nomeNoDrive(nome, arquivo) {
  const ext = path.extname(arquivo), limpo = nome.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-'), base = path.basename(limpo, path.extname(limpo)).slice(0, 120) || 'documento';
  return `${base} [${path.basename(arquivo, ext).slice(0, 13)}]${ext}`;
}

function lerCopia(arquivo) {
  try {
    if (fs.statSync(arquivo).size > 50e6) return null;
    const d = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    return Array.isArray(d?.imoveis) ? d : null;
  } catch { return null; }
}

/** Todos os arquivos da pasta e das subpastas, com limite para o caso de alguém escolher o disco inteiro. */
function listarArquivos(raiz) {
  const arquivos = [], fila = [[raiz, 0]];
  for (let i = 0; i < fila.length && i < MAX_PASTAS; i++) {
    const [pasta, nivel] = fila[i];
    let itens; try { itens = fs.readdirSync(pasta, { withFileTypes: true }); } catch { continue; } // pasta sem permissão
    for (const it of itens) {
      const p = path.join(pasta, it.name);
      if (it.isDirectory()) { if (nivel < MAX_NIVEL && it.name !== 'node_modules') fila.push([p, nivel + 1]); }
      else if (it.isFile()) arquivos.push(p);
    }
  }
  return arquivos;
}

module.exports = function criarCopias({ lista }) {
  let achadas = [], arquivos = [];

  /** Cópias com pelo menos um imóvel ou remessa, da mais nova para a mais antiga. */
  function procurar(pasta) {
    arquivos = listarArquivos(pasta);
    achadas = arquivos.filter(a => /\.json$/i.test(a)).slice(0, MAX_JSON).flatMap(caminho => {
      const d = lerCopia(caminho);
      if (!d || (!d.imoveis.length && !d.remessas?.length)) return [];
      const mod = fs.statSync(caminho).mtime, dia = path.basename(caminho).match(/\d{4}-\d\d-\d\d/)?.[0];
      // um arquivo baixado fica com a data do download: nesse caso vale o dia que está no nome
      const quando = dia && dia !== mod.toLocaleDateString('sv') ? new Date(`${dia}T12:00:00`) : mod;
      return [{ caminho, quando: quando.toISOString(), soDia: quando !== mod, imoveis: d.imoveis.length, nome: path.relative(pasta, caminho) }];
    }).sort((a, b) => b.quando.localeCompare(a.quando));
    // quem escolhe a pasta "backups" tem os documentos na pasta "anexos" ao lado
    arquivos.push(...listarArquivos(path.join(pasta, '..', 'anexos')));
    return achadas.map(({ caminho, ...c }, id) => ({ id, ...c }));
  }

  /** Traz os documentos que faltam e devolve os dados. Quem chama decide quando gravar. */
  function restaurar(id) {
    const c = achadas[id], dados = c && lerCopia(c.caminho);
    if (!dados) throw new Error('Não foi possível ler esta cópia. Escolha a pasta de novo');
    const faltam = lista(dados).filter(d => !fs.existsSync(d.caminho));
    const porNome = new Map(), porCodigo = new Map();
    for (const a of arquivos) {
      const nome = path.basename(a).toLowerCase(), cod = nome.match(/\[([a-f0-9-]{6,13})\][^[\]]*(\.[a-z0-9]+)$/);
      porNome.set(nome, a); if (cod) porCodigo.set(cod[1] + cod[2], a);
    }
    let naoAchados = 0;
    for (const d of faltam) {
      const nome = path.basename(d.caminho).toLowerCase(), ext = path.extname(nome);
      const origem = porNome.get(nome) || porCodigo.get(path.basename(nome, ext).slice(0, 13) + ext);
      if (!origem || !fs.existsSync(origem)) { naoAchados++; continue; }
      fs.mkdirSync(path.dirname(d.caminho), { recursive: true });
      fs.copyFileSync(origem, d.caminho + '.tmp');
      fs.renameSync(d.caminho + '.tmp', d.caminho);
    }
    return { dados, documentos: faltam.length - naoAchados, naoAchados };
  }
  return { procurar, restaurar };
};
module.exports.nomeNoDrive = nomeNoDrive;
