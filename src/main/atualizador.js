const path = require('path');
// o fs do Electron trata app.asar como pasta e não consegue apagá-lo; o original vê um arquivo comum
const fs = process.versions.electron ? require('original-fs') : require('fs');
const { createHash } = require('crypto');
const { spawn, execFile } = require('child_process');

// Atualização automática das versões portáteis. Só baixa dos Releases do próprio projeto e só usa um arquivo
// cujo SHA-256 é igual ao publicado pelo GitHub. Nunca mexe na pasta de dados.

const NOME_UNICO = /^DoContratoAChave-[\w.-]+-portatil\.exe$/i;
// No GitHub o arquivo mantém o nome técnico: ele troca espaços por pontos, e as versões anteriores procuram esse nome para atualizar.
// No computador da pessoa o app passa a usar este, sempre igual, então os atalhos continuam valendo depois de atualizar.
const NOME_BONITO = 'Do Contrato A Chave - Portatil.exe', PASTA_ANTIGAS = 'Versoes antigas';
const NOME_BAIXADO = /^DoContratoAChave-[\w.-]+-portatil(?: ?\(\d+\))?\.exe$/i; // o navegador acrescenta (1) quando repete o download
const NOME_PARCIAL = /^DoContratoAChave-[\w.-]+\.parcial$/i;
const dormir = (ms) => new Promise(ok => setTimeout(ok, ms));

/** Escolhe, na resposta do GitHub, o arquivo certo para esta versão do app. Retorna null se não houver ou não for confiável. */
function escolherArquivo(rel, modoPasta, origemPermitida) {
  const versao = String(rel?.tag_name || '').replace(/^v/i, '');
  if (!/^\d+(\.\d+){1,3}$/.test(versao)) return null;
  const nome = `DoContratoAChave-${versao}-${modoPasta ? 'pasta-portatil.zip' : 'portatil.exe'}`;
  const a = (rel.assets || []).find(x => x.name === nome);
  const sha256 = String(a?.digest || '').match(/^sha256:([a-f0-9]{64})$/i)?.[1].toLowerCase();
  if (!a || !sha256 || !String(a.browser_download_url).startsWith(origemPermitida)) return null;
  return { versao, nome, url: a.browser_download_url, sha256, tamanho: Number(a.size) || 0 };
}

async function hashDe(arquivo) {
  const h = createHash('sha256');
  for await (const parte of fs.createReadStream(arquivo)) h.update(parte);
  return h.digest('hex');
}

/** Baixa para "<destino>.parcial", confere e só então dá o nome final. */
async function baixar(arq, destino, progresso = () => {}) {
  if (fs.existsSync(destino) && await hashDe(destino) === arq.sha256) return destino; // já baixado antes
  const parcial = path.join(path.dirname(destino), `${arq.nome}.parcial`);
  const ctl = new AbortController();
  let parado = setTimeout(() => ctl.abort(), 60000);
  let fd = null;
  try {
    fd = fs.openSync(parcial, 'w');
    const res = await fetch(arq.url, { signal: ctl.signal, headers: { 'User-Agent': 'do-contrato-a-chave' } });
    if (!res.ok || !res.body) throw new Error(`O GitHub respondeu ${res.status}`);
    const h = createHash('sha256');
    let lidos = 0;
    for await (const parte of res.body) {
      clearTimeout(parado); parado = setTimeout(() => ctl.abort(), 60000); // 60 s sem receber nada = desiste
      h.update(parte); fs.writeSync(fd, parte); lidos += parte.length;
      if (arq.tamanho) progresso(Math.min(100, Math.floor(lidos / arq.tamanho * 100)));
    }
    fs.closeSync(fd); fd = null;
    if (h.digest('hex') !== arq.sha256) throw new Error('O arquivo baixado veio diferente do publicado e foi descartado');
    fs.renameSync(parcial, destino);
    return destino;
  } catch (e) {
    if (fd !== null) fs.closeSync(fd);
    fs.rmSync(parcial, { force: true });
    if (e.name === 'AbortError') throw new Error('A internet parou durante o download');
    if (e.code === 'ENOSPC') throw new Error('Não há espaço no disco');
    if (e.code === 'EPERM' || e.code === 'EACCES') throw new Error('Sem permissão para gravar na pasta do app');
    if (e.message === 'fetch failed' || e.message === 'terminated') throw new Error('Sem conexão com o GitHub');
    throw e;
  } finally { clearTimeout(parado); }
}

/** Descompacta o zip em "<pasta>/novo" com o tar do próprio Windows. */
async function descompactar(zip, exeEsperado) {
  const base = path.dirname(zip), novo = path.join(base, 'novo');
  fs.rmSync(novo, { recursive: true, force: true });
  fs.mkdirSync(novo);
  await new Promise((ok, erro) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'),
    ['-xf', path.basename(zip), '-C', 'novo'], { cwd: base, windowsHide: true }, (e) => e ? erro(new Error('Não foi possível descompactar a versão nova')) : ok()));
  const exe = path.join(novo, exeEsperado);
  if (!fs.existsSync(exe) || !fs.existsSync(path.join(novo, 'portatil.txt'))) throw new Error('A versão nova veio incompleta');
  return exe;
}

/** Abre outro programa solto deste, sem herdar as marcas do arquivo único. */
function abrir(exe, args) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('PORTABLE_EXECUTABLE_')) delete env[k];
  spawn(exe, args, { cwd: path.dirname(exe), env, detached: true, stdio: 'ignore' }).unref();
}

function vivo(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
/** Espera a cópia antiga fechar (no máximo 20 s), antes de abrir os dados. */
function esperarFechar(pid) {
  const pausa = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; pid > 0 && i < 100 && vivo(pid); i++) Atomics.wait(pausa, 0, 0, 200);
}

async function insistir(fn, vezes = 60) { // o Windows demora a soltar os arquivos de um programa que acabou de fechar
  for (let i = 1; ; i++) {
    try { return fn(); } catch (e) { if (i >= vezes) throw e; await dormir(500); }
  }
}

/**
 * Troca os arquivos do programa em `destino` pelos de `origem`. Só toca nos nomes que existem na versão nova,
 * então a pasta de dados fica como está. Se algo falhar, devolve os arquivos antigos.
 */
async function trocarPasta(origem, destino, vezes) {
  const guardados = path.join(destino, '.versao-anterior'), feitos = [];
  fs.rmSync(guardados, { recursive: true, force: true });
  fs.mkdirSync(guardados);
  try {
    for (const nome of fs.readdirSync(origem)) {
      const alvo = path.join(destino, nome), tinha = fs.existsSync(alvo);
      if (tinha) await insistir(() => fs.renameSync(alvo, path.join(guardados, nome)), vezes);
      feitos.push({ nome, tinha });
      fs.cpSync(path.join(origem, nome), alvo, { recursive: true });
    }
  } catch (e) {
    for (const { nome, tinha } of feitos.reverse()) {
      fs.rmSync(path.join(destino, nome), { recursive: true, force: true });
      if (tinha) fs.renameSync(path.join(guardados, nome), path.join(destino, nome));
    }
    fs.rmSync(guardados, { recursive: true, force: true });
    throw e;
  }
  try { await insistir(() => fs.rmSync(guardados, { recursive: true, force: true }), 10); } catch { /* sobra apagada na próxima atualização */ }
}

/**
 * Arquivo único, com a versão nova já aberta: apaga o .exe da versão anterior, que a troca acabou de pôr em "Versoes antigas".
 * `desde` é a hora em que a atualização começou: o que já estava guardado antes disso fica. A pasta sai junto se ficar vazia.
 */
async function apagarAnterior(atual, desde, vezes) {
  if (!atual || !(desde > 0)) return 0;
  const pasta = path.join(path.dirname(atual), PASTA_ANTIGAS);
  let n = 0;
  try {
    for (const nome of fs.readdirSync(pasta)) {
      const arq = path.join(pasta, nome);
      if (arq === atual || !NOME_UNICO.test(nome) || fs.statSync(arq).ctimeMs < desde) continue; // mudar de pasta atualiza o ctime
      try { await insistir(() => fs.rmSync(arq), vezes); n++; } catch { /* em uso: fica guardado, não atrapalha */ }
    }
    if (n) fs.rmdirSync(pasta);
  } catch { /* não há versão guardada, ou a pasta tem outros arquivos */ }
  return n;
}

/** Vindo de uma versão até a 0.9.10, que não trocava o nome: guarda o .exe antigo em "Versoes antigas". */
async function guardarAntigo(antigo, atual) {
  if (!antigo || !atual || path.dirname(antigo) !== path.dirname(atual) || antigo === atual) return false;
  if (!NOME_UNICO.test(path.basename(antigo)) || !fs.existsSync(antigo)) return false;
  const pasta = path.join(path.dirname(atual), PASTA_ANTIGAS);
  try {
    fs.mkdirSync(pasta, { recursive: true });
    await insistir(() => fs.renameSync(antigo, path.join(pasta, path.basename(antigo))));
    return true;
  } catch { return false; } // fica onde está; não atrapalha
}

/** O arquivo ainda está com o nome do download? Os guardados em "Versoes antigas" ficam como estão. */
function precisaNomear(exe) { return !!exe && NOME_BAIXADO.test(path.basename(exe)) && path.basename(path.dirname(exe)) !== PASTA_ANTIGAS && !fs.existsSync(path.join(path.dirname(exe), NOME_BONITO)); }

/**
 * Arquivo único, com o app já fechado: guarda o .exe anterior (se houver) e dá ao novo o nome definitivo.
 * Devolve o caminho do novo. Se algo falhar, tudo volta a ser como era.
 */
async function nomear(novo, anterior, versaoAnterior, vezes) {
  const pasta = path.dirname(novo), final = path.join(pasta, NOME_BONITO);
  if (!NOME_BAIXADO.test(path.basename(novo)) || !fs.existsSync(novo)) return novo;
  let guardado = null;
  if (anterior && anterior !== novo && path.dirname(anterior) === pasta && fs.existsSync(anterior) && (path.basename(anterior) === NOME_BONITO || NOME_BAIXADO.test(path.basename(anterior)))) {
    guardado = path.join(pasta, PASTA_ANTIGAS, `DoContratoAChave-${/^[\w.-]+$/.test(versaoAnterior || '') ? versaoAnterior : 'anterior'}-portatil.exe`);
    try { fs.mkdirSync(path.dirname(guardado), { recursive: true }); await insistir(() => fs.renameSync(anterior, guardado), vezes); } catch { return novo; }
  }
  if (fs.existsSync(final)) return novo; // outro arquivo da pessoa com esse nome: não mexe
  try { await insistir(() => fs.renameSync(novo, final), vezes); return final; }
  catch { if (guardado) try { fs.renameSync(guardado, anterior); } catch { /* continua em "Versoes antigas" */ } return novo; }
}

/** Apaga downloads interrompidos. */
function limparSobras(pastaExe, pastaZip) {
  try {
    if (pastaExe) for (const n of fs.readdirSync(pastaExe)) if (NOME_PARCIAL.test(n)) fs.rmSync(path.join(pastaExe, n), { force: true });
    if (pastaZip) fs.rmSync(pastaZip, { recursive: true, force: true });
  } catch { /* tenta de novo na próxima abertura */ }
}

module.exports = { escolherArquivo, baixar, descompactar, abrir, esperarFechar, trocarPasta, guardarAntigo, apagarAnterior, limparSobras, precisaNomear, nomear };
