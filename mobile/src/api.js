// window.api do celular: o mesmo contrato do preload.js do computador, com o que o aparelho oferece.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FileViewer } from '@capacitor/file-viewer';
import { Buffer } from 'buffer';
import * as disco from './calcos/fs.js';
import criarDrive from '../../src/main/drive.js';
import padroes from '../../src/main/padroes.js';
import indices from '../../src/main/indices.js';
import { UFS_CUB_CBIC } from '../../src/renderer/engine.js';
import { criarTelas } from './telas.js';
import { escolherVersao } from './versao.js';

/* global VERSAO, TESTE */
const REPO = 'SamadhyManfro/do-contrato-a-chave', DADOS = 'dados.json', LIMITE = 20 * 1024 * 1024;
export const EXTENSOES = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'heic', 'doc', 'docx', 'xls', 'xlsx', 'odt', 'ods', 'csv', 'txt', 'xml'];
const PASTA = { directory: Directory.Data };

// os sites dos índices não aceitam pedidos de uma página: vão pela rede do próprio aparelho
globalThis.fetchNativo = async (url, { method = 'GET', headers = {}, body } = {}) => {
  if (!Capacitor.isNativePlatform()) return fetch(url, { method, body });
  const { 'User-Agent': _ua, ...outros } = headers, r = await CapacitorHttp.request({ url, method, headers: outros, data: body, responseType: 'text', connectTimeout: 20000, readTimeout: 45000 });
  const texto = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
  return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => texto, json: async () => JSON.parse(texto), headers: { get: (k) => r.headers[k] ?? null } };
};

// ---------- dados ----------
const inteiro = (t) => { try { return Array.isArray(JSON.parse(t)?.imoveis); } catch { return false; } };
const diaDeHoje = () => new Date().toLocaleDateString('sv');
let fila = Promise.resolve(), copiaDoDia = null;
const emFila = (fn) => { const p = fila.then(fn); fila = p.catch(() => {}); return p; };
const copias = async () => (await Filesystem.readdir({ ...PASTA, path: 'copias' }).then(r => r.files.map(f => f.name), () => [])).filter(n => /^dados-.*\.json$/.test(n)).sort();
async function carregar() {
  limparSaida();
  await disco.abrir();
  let texto = null;
  try { texto = await disco.lerTexto(DADOS, inteiro); }
  catch (e) { // danificado: a cópia mais nova que estiver inteira
    for (const n of (await copias()).reverse()) { texto = await disco.lerTexto('copias/' + n, inteiro).catch(() => null); if (texto) break; }
    if (!texto) throw e;
  }
  return texto ? padroes.comPadroes(JSON.parse(texto)) : padroes.dadosVazios();
}
const salvar = (dados) => { const texto = JSON.stringify(dados); return emFila(async () => {
  await disco.gravarTexto(DADOS, texto);
  const hoje = diaDeHoje();
  if (copiaDoDia !== hoje && dados.imoveis.length) { // uma cópia por dia, as últimas 15
    copiaDoDia = hoje;
    const c = await copias(), nome = `dados-${hoje}.json`;
    if (!c.includes(nome)) { await disco.gravarTexto('copias/' + nome, texto); for (const n of c.slice(0, Math.max(0, c.length - 14))) await Filesystem.deleteFile({ ...PASTA, path: 'copias/' + n }).catch(() => {}); }
  }
  return {};
}); };

// ---------- documentos ----------
function caminho(imovelId, arquivo) { // valida o que vem dos dados, que podem ter sido importados
  if (!/^[a-z0-9]+$/i.test(imovelId) || !/^[a-f0-9-]+\.[a-z0-9]+$/i.test(arquivo) || !EXTENSOES.includes(arquivo.split('.').pop().toLowerCase())) throw new Error('Tipo de arquivo não permitido');
  return `anexos/${imovelId}/${arquivo}`;
}
const lista = (dados) => (dados.imoveis || []).flatMap(p => (p.anexos || []).flatMap(a => { try { return [{ chave: `${p.id}/${a.arquivo}`, caminho: caminho(String(p.id), String(a.arquivo)), nome: String(a.nome || a.arquivo) }]; } catch { return []; } }));
const emBase64 = (blob) => new Promise((ok, falha) => { const l = new FileReader(); l.onload = () => ok(l.result.slice(l.result.indexOf(',') + 1)); l.onerror = () => falha(new Error('Não foi possível ler o arquivo')); l.readAsDataURL(blob); });
async function guardarDocumento(imovelId, blob, nome) {
  const ext = nome.split('.').pop().toLowerCase();
  if (!EXTENSOES.includes(ext)) throw new Error('Este tipo de arquivo não é aceito. Use PDF, foto ou documento do Office');
  if (blob.size > LIMITE) throw new Error('O arquivo passa de 20 MB');
  const arquivo = `${crypto.randomUUID()}.${ext}`;
  await disco.gravarDocumento(caminho(imovelId, arquivo), await emBase64(blob), blob.size);
  return { arquivo, nome, tamanho: blob.size };
}
/** Janela do próprio sistema para escolher arquivos. */
export const escolherArquivos = (aceita, varios) => new Promise(ok => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: aceita, multiple: varios });
  i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]); i.click();
});
async function anexar(imovelId) {
  const novos = [];
  for (const f of await escolherArquivos(EXTENSOES.map(e => '.' + e).join(',') + ',image/*,application/pdf', true)) novos.push(await guardarDocumento(imovelId, f, f.name));
  return novos;
}
/** Garante que o documento está aqui (se não estiver, busca no Drive) e devolve onde. */
async function documento(imovelId, arquivo) {
  const c = caminho(imovelId, arquivo);
  if (!disco.tamanhos.has(c)) { const b = await drive.buscar(`${imovelId}/${arquivo}`); await disco.gravarDocumento(c, b.toString('base64'), b.length); }
  const uri = await disco.endereco(c);
  return { uri, imagem: /\.(png|jpe?g|webp)$/i.test(arquivo) ? Capacitor.convertFileSrc(uri) : null };
}
const temAqui = (imovelId, arquivo) => disco.tamanhos.has(`anexos/${imovelId}/${arquivo}`);
// só esta pasta pode ser aberta por outro app, e só o arquivo que a pessoa escolheu enviar; o anterior é apagado
const SAIDA = { path: 'compartilhar', directory: Directory.Cache };
const limparSaida = () => Filesystem.rmdir({ ...SAIDA, recursive: true }).catch(() => {});
const nomeDeArquivo = (nome) => { const n = String(nome || 'documento').replace(/[\\/:*?"<>|#%\p{C}]/gu, '-').replace(/^\.+/, '').trim() || 'documento', i = n.lastIndexOf('.'); return i > 0 ? n.slice(0, Math.min(i, 100)) + n.slice(i).slice(0, 12) : n.slice(0, 100); };
async function enviarParaFora(nome, titulo, preparar) {
  await limparSaida(); await Filesystem.mkdir({ ...SAIDA, recursive: true });
  const { uri } = await preparar(`${SAIDA.path}/${nomeDeArquivo(nome)}`);
  try { await Share.share({ title: titulo || nome, files: [uri], dialogTitle: 'Enviar ou salvar' }); return true; } catch (e) { if (/cancel/i.test(e.message)) return false; throw new Error('Não foi possível abrir as opções de envio'); }
}
const escrever = (data, encoding) => (path) => Filesystem.writeFile({ path, directory: Directory.Cache, data, ...(encoding ? { encoding } : {}) });
/** Relatório em PDF: abre as opções do celular para salvar, imprimir ou enviar. */
const salvarPdf = (nome, bytes) => enviarParaFora(nome, nome, escrever(Buffer.from(bytes).toString('base64')));
const compartilhar = (nome, texto, titulo) => enviarParaFora(nome, titulo, escrever(texto, Encoding.UTF8));
/** Uma cópia do documento, com o nome original. */
async function compartilharDocumento(imovelId, arquivo, nome) {
  await documento(imovelId, arquivo);
  return enviarParaFora(nome || arquivo, nome, (to) => Filesystem.copy({ from: caminho(imovelId, arquivo), directory: Directory.Data, to, toDirectory: Directory.Cache }));
}

// ---------- Google Drive: o mesmo código do computador ----------
let aoProgredir = () => {};
const drive = criarDrive({ arquivo: COFRE(), cofre: { cifrar: (t) => t, decifrar: (t) => t }, lista, baixarTudo: false, limite: LIMITE, aceitarLocal: TESTE, aparelho: esteCelular,
  aoSair: async (chaves) => { for (const k of chaves) await disco.apagarDocumento('anexos/' + k); } });
function COFRE() { return 'drive.dat'; }
let nomeDoCelular = null;
async function esteCelular() { nomeDoCelular ||= (await Atualizador.aparelho().catch(() => null))?.nome || 'Celular'; return { nome: nomeDoCelular, tipo: 'celular', versao: VERSAO }; }
const comDisco = (fn) => async (...a) => { const r = await fn(...a); await disco.descarregar(); return r; };

// ---------- índices ----------
async function atualizarIndices(chaves, existentes) {
  const cub = chaves.filter(k => k.startsWith('CUB:')), r = await indices.atualizarIndices(chaves.filter(k => !k.startsWith('CUB:')), existentes);
  await Promise.all(cub.map(async (k) => {
    const [, uf, projeto, deson] = k.split(':');
    // o arquivo público do projeto tem o tipo mais comum; os outros o computador busca e a sincronização traz
    if (projeto !== 'R8-N' || deson !== 'sem' || !UFS_CUB_CBIC.includes(uf)) { if (!existentes[k]) r.erros[k] = 'Este tipo de CUB é buscado pelo app do computador'; return; }
    try {
      const manuais = existentes[k]?.manuais || {}, valores = await indices.colunaPublicada('CUB_' + uf, 100);
      r.indices[k] = { tipo: 'nivel', valores: { ...(existentes[k]?.valores || {}), ...valores, ...manuais }, manuais, fonte: existentes[k]?.fonte || 'CBIC, pelo arquivo público do app', atualizadoEm: new Date().toISOString() };
    } catch (e) { r.erros[k] = e.message; }
  }));
  return r;
}

const Atualizador = registerPlugin('Atualizador'); // android/…/Atualizador.java; no iPhone, só pela loja
let versaoNova = null;
async function verificarAtualizacao() {
  const res = await fetch((TESTE && localStorage.apiTeste) || `https://api.github.com/repos/${REPO}/releases?per_page=15`);
  if (!res.ok) throw new Error(`GitHub respondeu ${res.status}`);
  versaoNova = escolherVersao(await res.json(), TESTE ? 'http' : `https://github.com/${REPO}/releases/download/`);
  return { atual: VERSAO, ultima: versaoNova.ultima, url: versaoNova.url, podeAtualizar: !!versaoNova.arquivo && Capacitor.getPlatform() === 'android' };
}
const abrirFora = async (url) => { if (!url.startsWith(`https://github.com/${REPO}/`)) throw new Error('Endereço não permitido'); window.open(url, '_blank'); };

window.api = {
  telas: criarTelas, carregar, salvar, salvarAgora: () => true,
  info: async () => ({ versao: VERSAO, repositorio: REPO, sistema: Capacitor.getPlatform() === 'ios' ? 'iPhone' : 'Android' }),
  verificarAtualizacao, aoAtualizar: (fn) => { if (Capacitor.getPlatform() === 'android') Atualizador.addListener('andamento', fn); },
  atualizar: async () => { if (!versaoNova?.arquivo) throw new Error('Verifique de novo se há versão nova'); await fila; await disco.descarregar(); await Atualizador.atualizar(versaoNova.arquivo); }, abrirGitHub: abrirFora, abrirComentario: abrirFora,
  tema: async () => true, fechar: async () => {}, notificar: async () => false, inicioAuto: async () => false, sinduscons: async () => [],
  drive: { status: async () => drive.status(), entrar: comDisco(drive.entrar), desconectar: comDisco(async () => drive.desconectar()), tirar: comDisco(drive.tirar), copias: async () => [],
    enviar: comDisco((dados, forcar, resumo, conferir) => drive.enviar(dados, forcar, resumo, conferir, (p) => aoProgredir(p))), aoProgredir: (fn) => { aoProgredir = fn; } },
  anexar, escolher: () => escolherArquivos(EXTENSOES.map(e => '.' + e).join(',') + ',image/*,application/pdf', false), guardarDocumento, documento, temAqui, abrirNoSistema: (uri) => FileViewer.openDocumentFromLocalPath({ path: uri }), compartilharDocumento,
  abrirAnexo: (imovelId, arquivo) => window.api.verDocumento(imovelId, arquivo),
  removerAnexo: async (imovelId, arquivo) => { await disco.apagarDocumento(caminho(imovelId, arquivo)); drive.excluir(`${imovelId}/${arquivo}`); await disco.descarregar(); },
  salvarPdf, copiar: (texto) => navigator.clipboard.writeText(texto), imagem: async (imovelId, arquivo) => (await documento(imovelId, arquivo)).imagem,
  exportarCsv: (nome, csv) => compartilhar(nome, '\ufeff' + csv), exportarAgenda: (ics) => compartilhar('vencimentos.ics', ics, 'Vencimentos'),
  exportar: ({ sinc, ...dados }) => compartilhar(`do-contrato-a-chave-${diaDeHoje()}.json`, JSON.stringify(dados, null, 2), 'Cópia dos dados'),
  importar: async (atuais) => {
    const [f] = await escolherArquivos('.json,application/json', false); if (!f) return null;
    const texto = await f.text(); if (!inteiro(texto)) throw new Error('Este arquivo não é uma cópia do app');
    if (atuais.imoveis.length) await disco.gravarTexto(`copias/antes-de-importar-${Date.now()}.json`, JSON.stringify(atuais));
    const d = padroes.comPadroes(JSON.parse(texto)); if (atuais.sinc) d.sinc = atuais.sinc; else delete d.sinc;
    return d;
  },
  atualizarIndices, escolherPastaBackup: async () => null, statusBackup: async () => null,
};
globalThis.Buffer = Buffer;
