// Histórico de alterações, para a planilha de registro que fica na pasta do Google Drive.
// Compara os dados com os da última vez e guarda as linhas numa fila até o Google confirmar que gravou.
const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');

const { descreverMudancas, serial } = require('./mudancas');

const MAX_LOTES = 200;

/** O arquivo repete os dados dos imóveis fora da pasta do app, por isso fica cifrado como a conexão. */
module.exports = function criarRegistro(arquivo, cofre) {
  function ler() {
    let t; try { t = fs.readFileSync(arquivo, 'utf8'); } catch { return {}; }
    try { return JSON.parse(cofre.decifrar(t)); } catch { /* versões antigas gravavam sem cifrar */ }
    try { const r = JSON.parse(t); gravar(r); return r; } catch { return {}; }
  }
  const gravar = (r) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true }); fs.writeFileSync(arquivo + '.tmp', cofre.cifrar(JSON.stringify(r))); fs.renameSync(arquivo + '.tmp', arquivo); };

  const recorte = (dados) => ({ imoveis: dados.imoveis || [], remessas: dados.remessas || [] });
  const juntar = (r, base, linhas) => { const fila = [...(r.fila || []), { id: randomBytes(6).toString('hex'), quando: serial(), linhas }].slice(-MAX_LOTES); gravar({ base, fila }); return fila; };
  /** Anota o que mudou desde a última vez e devolve tudo que ainda falta enviar. */
  function preparar(dados) {
    const r = ler(), base = recorte(dados), n = base.imoveis.length;
    const linhas = !r.base ? [['Geral', `Registro ligado neste computador, com ${n} imóvel(is): ${base.imoveis.map(p => p.nome || 'Sem nome').join(', ') || 'nenhum'}`]] : descreverMudancas(r.base, base);
    return linhas.length ? juntar(r, base, linhas) : r.fila || [];
  }
  /** O Google confirmou: tira da fila os lotes gravados. */
  function confirmar(lotes) { const r = ler(), ids = new Set(lotes.map(l => l.id)); gravar({ ...r, fila: (r.fila || []).filter(l => !ids.has(l.id)) }); }
  /** Os dados foram trocados de uma vez: uma linha só, em vez de uma por diferença. */
  function avisar(aviso, dados) { const r = ler(); if (r.base) juntar(r, recorte(dados), [['Geral', `${aviso}: ${dados.imoveis?.length || 0} imóvel(is)`]]); }
  /** Chegaram alterações de outro aparelho, que já as anotou: elas não entram de novo no histórico. */
  function assumir(dados) { const r = ler(); gravar({ ...r, base: recorte(dados) }); }
  const limpar = () => fs.rmSync(arquivo, { force: true });
  return { preparar, confirmar, avisar, assumir, limpar };
};
Object.assign(module.exports, { descreverMudancas, serial });
