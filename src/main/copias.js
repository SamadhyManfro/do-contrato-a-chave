// Restaurar a partir de uma pasta: backup do app, pasta de dados de outro computador, backup exportado ou a pasta do Google Drive baixada.
// Só lê a pasta escolhida; nada nela é alterado.
const fs = require('fs');
const path = require('path');
const { hashDe } = require('./anexos');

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

  /** Copia para este computador os documentos que faltam, procurando-os entre os arquivos dados. */
  function trazer(dados, arquivos, lerOutras = () => []) {
    const faltam = lista(dados).filter(d => !fs.existsSync(d.caminho));
    if (!faltam.length) return { documentos: 0, naoAchados: 0 };
    const porNome = new Map(), porCodigo = new Map(), porTamanho = new Map(), hashes = new Map(), conhecidos = new Map();
    for (const a of arquivos) {
      const nome = path.basename(a).toLowerCase(), cod = nome.match(/\[([a-f0-9-]{6,13})\][^[\]]*(\.[a-z0-9]+)$/);
      porNome.set(nome, a); if (cod) porCodigo.set(cod[1] + cod[2], a);
      let t; try { t = fs.statSync(a).size; } catch { continue; }
      porTamanho.set(t, [...(porTamanho.get(t) || []), a]);
    }
    // uma cópia mais nova pode saber o conteúdo e o lugar de um documento que a cópia antiga só conhece pelo código
    for (const o of [dados, ...lerOutras()]) for (const p of o.imoveis || []) for (const a of p.anexos || []) if (a.hash && !conhecidos.has(a.arquivo)) conhecidos.set(a.arquivo, a);
    const hash = (a) => { if (!hashes.has(a)) { let v = ''; try { v = hashDe(a); } catch { /* sem acesso */ } hashes.set(a, v); } return hashes.get(a); };
    const simples = (n) => path.basename(n, path.extname(n)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/ \d+ $/, '').trim() + path.extname(n).toLowerCase();
    let naoAchados = 0;
    for (const d of faltam) {
      const nome = path.basename(d.caminho).toLowerCase(), ext = path.extname(nome), c = { ...conhecidos.get(path.basename(d.caminho)) }, fim = (d.local || c.local || '').toLowerCase();
      const mesmoTamanho = porTamanho.get(c.tamanho ?? d.tamanho) || [];
      const origem = porNome.get(nome) || porCodigo.get(path.basename(nome, ext).slice(0, 13) + ext)
        || (c.hash && mesmoTamanho.find(a => hash(a) === c.hash))
        || (fim && arquivos.find(a => a.replace(/\\/g, '/').toLowerCase().endsWith('/' + fim)))
        || (d.nome && mesmoTamanho.find(a => simples(a) === simples(d.nome)));
      if (!origem || !fs.existsSync(origem)) { naoAchados++; continue; }
      fs.mkdirSync(path.dirname(d.caminho), { recursive: true });
      fs.copyFileSync(origem, d.caminho + '.tmp');
      fs.renameSync(d.caminho + '.tmp', d.caminho);
    }
    return { documentos: faltam.length - naoAchados, naoAchados };
  }

  /** Traz os documentos que faltam e devolve os dados. Quem chama decide quando gravar. */
  function restaurar(id) {
    const c = achadas[id], dados = c && lerCopia(c.caminho);
    if (!dados) throw new Error('Não foi possível ler esta cópia. Escolha a pasta de novo');
    return { dados, ...trazer(dados, arquivos, () => achadas.map(x => lerCopia(x.caminho)).filter(Boolean)) };
  }
  return { procurar, restaurar, trazer, listarArquivos };
};
module.exports.nomeNoDrive = nomeNoDrive;
