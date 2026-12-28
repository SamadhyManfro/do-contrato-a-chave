const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification, nativeTheme, clipboard, safeStorage, screen, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { randomUUID } = require('crypto');
const { atualizarIndices, listarSinduscons } = require('./indices');
const { dadosVazios, comPadroes } = require('./padroes');
const criarDrive = require('./drive');
const criarCopias = require('./copias');
const criarAnexos = require('./anexos');
const { escolherPasta, temDados } = require('./pastas');
const atualizador = require('./atualizador');

// Modo de teste automático: SMOKE_DIR=<pasta> usa dados temporários e salva capturas de tela
app.commandLine.appendSwitch('lang', 'pt-BR'); // campos de data/mês em português
const SMOKE_DIR = process.env.SMOKE_DIR;
// só em teste: endereço local que faz o papel dos Releases do GitHub
const TESTE_RELEASES = SMOKE_DIR && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(process.env.TESTE_RELEASES || '') ? process.env.TESTE_RELEASES : null;
const APP_NOME = 'Do Contrato à Chave';
const pkg = require('../../package.json');
const argumento = (nome) => process.argv.find(a => a.startsWith(`--${nome}=`))?.slice(nome.length + 3) || null;

// Outro programa não pode controlar a janela do app por uma porta de depuração para ler os dados
if (app.isPackaged && ['remote-debugging-port', 'remote-debugging-pipe'].some(x => app.commandLine.hasSwitch(x))) app.exit(1);

// Modo "trocar arquivos" da pasta portátil: a versão nova, ainda numa pasta provisória, espera a antiga fechar,
// troca os arquivos do programa e abre o app já atualizado. Não abre janela nem lê os dados.
const PASTA_A_ATUALIZAR = app.isPackaged ? argumento('atualizar-pasta') : null;
if (PASTA_A_ATUALIZAR) {
  app.setPath('userData', path.join(os.tmpdir(), 'dcc-atualizador'));
  const exe = path.join(PASTA_A_ATUALIZAR, path.basename(process.execPath));
  (async () => {
    if (!fs.existsSync(path.join(PASTA_A_ATUALIZAR, 'portatil.txt')) || !fs.existsSync(exe)) return app.exit(1);
    atualizador.esperarFechar(Number(argumento('esperar')));
    process.noAsar = true; // app.asar é copiado como um arquivo comum
    try { await atualizador.trocarPasta(path.dirname(process.execPath), PASTA_A_ATUALIZAR); }
    catch (e) { dialog.showErrorBox(APP_NOME, `Não foi possível atualizar: ${e.message}\n\nO app continua na versão anterior e seus dados não foram alterados.`); }
    atualizador.abrir(exe, [`--esperar=${process.pid}`]);
    app.exit(0);
  })();
  return;
}
// Modo "dar o nome" do arquivo único: o Windows só deixa trocar o nome depois que o app fecha. Não abre janela nem lê os dados.
const EXE_A_NOMEAR = app.isPackaged ? argumento('nomear') : null;
if (EXE_A_NOMEAR) {
  app.setPath('userData', path.join(os.tmpdir(), 'dcc-atualizador'));
  (async () => {
    const anterior = argumento('exe-anterior'), usado = anterior || EXE_A_NOMEAR;
    atualizador.esperarFechar(Number(argumento('esperar')));
    const exe = await atualizador.nomear(EXE_A_NOMEAR, anterior, argumento('versao-anterior'), anterior ? 40 : 10);
    // quem usa "abrir com o Windows" continua abrindo o arquivo certo
    if (!SMOKE_DIR && exe !== usado && app.getLoginItemSettings({ path: usado, args: [] }).openAtLogin) app.setLoginItemSettings({ path: exe, args: [], openAtLogin: true });
    if (anterior) atualizador.abrir(exe, [`--esperar=${process.pid}`]);
    app.exit(0);
  })();
  return;
}
atualizador.esperarFechar(Number(argumento('esperar'))); // aberto por uma atualização: a cópia antiga precisa fechar antes

// O app se chamava "Meus Imóveis": a pasta interna continua com esse nome para não perder os dados já salvos
app.setPath('userData', SMOKE_DIR ? path.join(SMOKE_DIR, 'userdata') : path.join(app.getPath('appData'), 'Meus Imóveis'));
// Versão portátil: o .exe informa a própria pasta, e os dados ficam ao lado dele.
// O perfil interno do navegador (cache) continua no computador, fora da nuvem.
const PORTATIL_DIR = process.env.PORTABLE_EXECUTABLE_DIR;
// Versão "pasta portátil" (.zip): o arquivo portatil.txt ao lado do programa indica que os dados ficam na própria pasta
const PASTA_APP = app.isPackaged ? path.dirname(process.execPath) : null;
const MODO_PASTA = !PORTATIL_DIR && !!PASTA_APP && fs.existsSync(path.join(PASTA_APP, 'portatil.txt'));
const PORTATIL = !!PORTATIL_DIR || MODO_PASTA;
const PASTA_LOCAL = app.getPath('userData');
// As duas versões portáteis abrem os mesmos dados; a última pasta usada fica anotada neste computador
const ULTIMA_PASTA = path.join(PASTA_LOCAL, 'ultima-pasta.json');
const lerUltimaPasta = () => { try { return JSON.parse(fs.readFileSync(ULTIMA_PASTA, 'utf8')).pasta; } catch { return null; } };
const PASTA_PROGRAMA = PORTATIL_DIR || PASTA_APP;
const DATA_DIR = PORTATIL ? escolherPasta(PASTA_PROGRAMA, lerUltimaPasta()) : PASTA_LOCAL;
function anotarPasta() {
  if (!PORTATIL || lerUltimaPasta() === DATA_DIR || !temDados(DATA_DIR)) return;
  try { fs.mkdirSync(PASTA_LOCAL, { recursive: true }); fs.writeFileSync(ULTIMA_PASTA, JSON.stringify({ pasta: DATA_DIR })); } catch { /* só um atalho: sem ele o app funciona igual */ }
}
const LOCK_FILE = path.join(DATA_DIR, 'em-uso.json');
const DATA_FILE = path.join(DATA_DIR, 'dados.json');
const ANEXOS_DIR = path.join(DATA_DIR, 'anexos');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const anexos = criarAnexos(ANEXOS_DIR);


/** Completa dados antigos ou importados com as opções novas. */

let mtimeConhecido = 0; // para perceber se outro computador alterou o arquivo (sincronização da nuvem)
const lerMtime = () => { try { return fs.statSync(DATA_FILE).mtimeMs; } catch { return 0; } };

function carregar() {
  try {
    if (!fs.existsSync(DATA_FILE)) { const d = dadosVazios(); d.settings.pedirBackup = true; return d; } // primeira vez: a tela pergunta onde guardar as cópias
    const texto = lerInsistindo(DATA_FILE);
    let d = lerDados(texto);
    if (!d) { d = recuperarDados(texto); if (!semDados(d)) gravarDados(d); }
    anexos.semear(d);
    try { if (anexos.organizar(d)) gravarDados(d); } catch { /* só arrumação: os dados estão bons e o próximo salvamento tenta de novo */ } // documentos de versões anteriores passam a ter nome e pasta legíveis
    mtimeConhecido = lerMtime();
    return comPadroes(d);
  } catch (e) {
    // sem conseguir ler, nunca abre vazio: o próximo salvamento apagaria o que está no arquivo
    dialog.showErrorBox('Não foi possível abrir seus dados', `Outro programa pode estar usando o arquivo, ou ele ainda não foi baixado pela nuvem. Nada foi alterado. Espere um pouco e abra o app de novo.\n\nArquivo: ${DATA_FILE}\n${e.message}`);
    app.exit(1);
    return dadosVazios();
  }
}
const esperar = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Antivírus e programas de nuvem prendem o arquivo por instantes: tenta por até 2 segundos. */
let tentativas = 10;
function insistir(fn) { for (let i = 0; ; i++) try { return fn(); } catch (e) { if (i >= tentativas || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; esperar(200); } }
const lerInsistindo = (arq) => insistir(() => fs.readFileSync(arq, 'utf8'));
/** Dados lidos do texto, ou null se o arquivo estiver danificado. */
function lerDados(texto) { try { const d = JSON.parse(texto.replace(/^\ufeff/, '')); return Array.isArray(d?.imoveis) ? d : null; } catch { return null; } }
/** Arquivo danificado (falta de luz, disco): guarda como está e abre a cópia diária mais nova. */
function recuperarDados(texto) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const guardado = path.join(BACKUP_DIR, `danificado-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`);
  fs.writeFileSync(guardado, texto);
  const boa = fs.readdirSync(BACKUP_DIR).filter(n => /^(dados|antes-de-restaurar)-.*\.json$/.test(n)).map(n => path.join(BACKUP_DIR, n))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).map(arq => ({ arq, d: lerDados(fs.readFileSync(arq, 'utf8')) })).find(x => x.d);
  dialog.showErrorBox('O arquivo de dados estava danificado', boa
    ? `O app abriu a cópia automática de ${fs.statSync(boa.arq).mtime.toLocaleString('pt-BR')}. Confira se falta alguma alteração feita depois disso.\n\nO arquivo danificado ficou guardado em:\n${guardado}`
    : `Não há cópia automática neste computador. Na próxima tela, use "Restaurar uma cópia" se você tiver uma no Google Drive ou em outra pasta.\n\nO arquivo danificado ficou guardado em:\n${guardado}`);
  return boa ? boa.d : { ...dadosVazios(), settings: { ...dadosVazios().settings, pedirBackup: true } };
}

function gravarDados(dados) {
  // só troca o arquivo depois que o novo está mesmo no disco: uma queda de luz não deixa os dados pela metade
  insistir(() => { fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(dados, null, 2), { encoding: 'utf8', flush: true }); });
  insistir(() => fs.renameSync(DATA_FILE + '.tmp', DATA_FILE));
}
let ultimoBackupDia = null;
function salvar(dados, win = null) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const atual = lerMtime();
  if (win && mtimeConhecido && atual > mtimeConhecido + 2000) {
    const escolha = dialog.showMessageBoxSync(win, {
      type: 'warning', title: 'Dados alterados em outro lugar', noLink: true, cancelId: 0, defaultId: 0,
      buttons: ['Recarregar os dados do arquivo', 'Manter o que está nesta tela'],
      message: 'O arquivo de dados mudou enquanto o app estava aberto.',
      detail: 'Isso acontece quando o app é usado em outro computador e a nuvem sincroniza. Recarregar mostra a versão do arquivo e descarta a última alteração feita aqui. Manter grava esta tela por cima da outra.',
    });
    if (escolha === 0) return { recarregar: true };
  }
  anexos.organizar(dados);
  gravarDados(dados);
  mtimeConhecido = lerMtime();
  // um backup por dia, guarda os últimos 30
  const dia = new Date().toISOString().slice(0, 10);
  if (ultimoBackupDia !== dia) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const alvo = path.join(BACKUP_DIR, `dados-${dia}.json`);
    if (!fs.existsSync(alvo)) fs.copyFileSync(DATA_FILE, alvo);
    ultimoBackupDia = dia;
    const arquivos = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('dados-')).sort();
    for (const f of arquivos.slice(0, Math.max(0, arquivos.length - 30))) fs.unlinkSync(path.join(BACKUP_DIR, f));
  }
  // cópia na pasta de backup escolhida (se falhar, o salvamento local continua valendo)
  const nuvem = dados.settings?.backupNuvem;
  let backupErro = null;
  if (nuvem?.ativo && nuvem.pasta) {
    try { backupNuvem(dados, nuvem); } catch (e) { backupErro = e.message; }
  }
  return { ok: true, backupErro };
}

// ---------- backup na nuvem ----------
const PREFIXO_BACKUP = 'do-contrato-a-chave-';
const PREFIXOS_LIDOS = [PREFIXO_BACKUP, 'meus-imoveis-']; // backups feitos antes da troca de nome
const ehBackup = (n) => n.endsWith('.json') && PREFIXOS_LIDOS.some(p => n.startsWith(p));
const semDados = (d) => !d?.imoveis?.length && !d?.remessas?.length;
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };
const backupsDeHoje = new Map(); // arquivo → último texto gravado nesta sessão
// documentos excluídos no app que ainda precisam sair da pasta de backup (ela pode ser um pen drive desligado)
const EXCLUIDOS_FILE = path.join(PASTA_LOCAL, 'excluidos-do-backup.json');
function anotarExcluidos(l) { if (l.length || fs.existsSync(EXCLUIDOS_FILE)) { fs.mkdirSync(PASTA_LOCAL, { recursive: true }); fs.writeFileSync(EXCLUIDOS_FILE, JSON.stringify(l)); } }
function tirarExcluidos(pasta, dados) {
  const lista = lerJson(EXCLUIDOS_FILE) || [], minhas = lista.filter(x => x.pasta === pasta);
  if (!minhas.length) return;
  for (const alvo of anexos.noBackup(path.join(pasta, 'anexos'), minhas, dados)) {
    // Lixeira do Windows; em pen drive ou pasta de rede, que podem não ter lixeira, apaga
    shell.trashItem(alvo).catch(() => fs.promises.rm(alvo)).then(() => fs.promises.rmdir(path.dirname(alvo))).catch(() => { /* a pasta do imóvel ainda tem arquivos */ });
  }
  anotarExcluidos(lista.filter(x => x.pasta !== pasta));
}
/** Atualiza a cópia de hoje. A de cada dia anterior fica guardada como estava. */
function backupNuvem(dados, { pasta, manter = 30 }) {
  if (!fs.existsSync(pasta)) throw new Error(`Pasta não encontrada: ${pasta}. O Google Drive está aberto?`);
  const alvo = path.join(pasta, `${PREFIXO_BACKUP}${new Date().toISOString().slice(0, 10)}.json`);
  if (semDados(dados)) return null; // app novo: não troca uma cópia boa por uma vazia
  const texto = JSON.stringify(dados, null, 2);
  if (backupsDeHoje.get(alvo) !== texto && fs.existsSync(alvo)) {
    // se a cópia de hoje tem um imóvel que não está mais aqui (excluído, ou de outro computador), ela fica guardada à parte
    const ids = new Set(dados.imoveis.map(p => p.id));
    if (lerJson(alvo)?.imoveis?.some(p => !ids.has(p.id))) fs.copyFileSync(alvo, alvo.replace(/\.json$/, `-anterior-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.json`));
  }
  tirarExcluidos(pasta, dados);
  anexos.copiarPara(path.join(pasta, 'anexos'), dados, () => { const n = fs.readdirSync(pasta).filter(ehBackup).sort().at(-1); return n && lerJson(path.join(pasta, n)); });
  if (backupsDeHoje.get(alvo) === texto && fs.existsSync(alvo)) return alvo;
  const tmp = alvo + '.tmp';
  fs.writeFileSync(tmp, texto, 'utf8');
  fs.renameSync(tmp, alvo);
  backupsDeHoje.set(alvo, texto);
  const antigos = fs.readdirSync(pasta).filter(n => n.startsWith(PREFIXO_BACKUP) && n.endsWith('.json')).sort();
  for (const n of antigos.slice(0, Math.max(0, antigos.length - Math.max(1, Number(manter) || 30)))) fs.unlinkSync(path.join(pasta, n));
  return alvo;
}
function statusBackupNuvem(pasta) {
  if (!pasta) return null;
  if (!fs.existsSync(pasta)) return { erro: 'Pasta não encontrada. O Google Drive está aberto neste computador?' };
  const lista = fs.readdirSync(pasta).filter(ehBackup).map(n => ({ n, t: fs.statSync(path.join(pasta, n)).mtimeMs })).sort((a, b) => a.t - b.t);
  const ult = lista.at(-1);
  return ult ? { arquivo: ult.n, quando: new Date(ult.t).toISOString() } : { arquivo: null };
}

// ---------- uso em mais de um computador ----------
function lerLock() { try { return JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')); } catch { return null; } }
function gravarLock() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ computador: os.hostname(), pid: process.pid, batida: Date.now() }));
  } catch { /* pasta somente leitura: segue sem a trava */ }
}
function apagarLock() {
  const l = lerLock();
  if (l && l.computador === os.hostname() && l.pid === process.pid) { try { fs.unlinkSync(LOCK_FILE); } catch { } }
}
/** Retorna false se o usuário preferir não abrir porque o app está aberto em outro computador. */
function verificarUsoEmOutroPC() {
  const l = lerLock();
  const recente = l && Date.now() - l.batida < 5 * 60 * 1000;
  if (!SMOKE_DIR && recente && l.computador !== os.hostname()) {
    const quando = new Date(l.batida).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const escolha = dialog.showMessageBoxSync({
      type: 'warning', title: APP_NOME, noLink: true, defaultId: 0, cancelId: 0, buttons: ['Sair', 'Abrir mesmo assim'],
      message: `O app parece estar aberto no computador "${l.computador}".`,
      detail: `Última atividade às ${quando}. Usar nos dois ao mesmo tempo faz um sobrescrever os dados do outro. Feche lá e espere a nuvem sincronizar, ou abra mesmo assim se tiver certeza de que ele está fechado.`,
    });
    if (escolha === 0) return false;
  }
  gravarLock();
  setInterval(gravarLock, 60 * 1000).unref();
  return true;
}

/** Primeira vez na versão portátil: oferece trazer os dados que já existem neste computador. */
function migrarDadosLocais() {
  const antigo = path.join(PASTA_LOCAL, 'dados.json');
  if (!PORTATIL || SMOKE_DIR || fs.existsSync(DATA_FILE) || !fs.existsSync(antigo)) return;
  const escolha = dialog.showMessageBoxSync({
    type: 'question', title: APP_NOME, noLink: true, defaultId: 0, cancelId: 1, buttons: ['Copiar meus dados', 'Começar vazio'],
    message: 'Encontrei dados da versão anterior do app neste computador.',
    detail: `Copiar os imóveis, backups e documentos para a pasta da versão portátil?\n\nDe: ${PASTA_LOCAL}\nPara: ${DATA_DIR}\n\nOs dados originais não são apagados.`,
  });
  if (escolha !== 0) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.copyFileSync(antigo, DATA_FILE);
  for (const pasta of ['anexos', 'backups']) {
    const de = path.join(PASTA_LOCAL, pasta);
    if (fs.existsSync(de)) fs.cpSync(de, path.join(DATA_DIR, pasta), { recursive: true });
  }
}

/**
 * Tamanho em que o app sempre abre, conforme a área livre da tela (sem a barra de tarefas):
 * tela pequena → maximizado; média → 1504×925, onde tudo cabe arrumado; muito grande → cresce junto com a tela.
 */
function tamanhoJanela(area) {
  const lado = (padrao, parte, livre) => Math.min(Math.max(padrao, Math.round(livre * parte)), livre);
  const width = lado(1504, 0.5875, area.width), height = lado(925, 0.676, area.height);
  return {
    maximizar: width >= area.width * 0.95 && height >= area.height * 0.95,
    janela: {
      width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2),
      minWidth: Math.min(1000, area.width), minHeight: Math.min(640, area.height),
    },
  };
}

function criarJanela() {
  nativeTheme.themeSource = TEMAS[temaSalvo()] || 'system'; // antes da janela, para não piscar branco no modo escuro
  // na tela em que a pessoa está usando o mouse, para quem tem mais de um monitor
  const tamanho = tamanhoJanela(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
  const win = new BrowserWindow({
    ...tamanho.janela,
    title: APP_NOME,
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e1318' : '#f5f7fa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  if (tamanho.maximizar) win.maximize();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  if (SMOKE_DIR && !process.env.MEDIR_INICIO) rodarSmoke(win);
  // medição do tempo de abertura: MEDIR_INICIO=<arquivo> anota quando a tela terminou de carregar e fecha o app
  if (process.env.MEDIR_INICIO) win.webContents.once('did-finish-load', () => {
    fs.appendFileSync(process.env.MEDIR_INICIO, `${Date.now()} ${DATA_DIR}\n`);
    // teste da atualização: a versão antiga clica em "Atualizar agora"; a nova só anota que abriu
    if (TESTE_RELEASES && pkg.version !== '9.9.9') {
      const clicar = setInterval(() => win.webContents.executeJavaScript(`(() => { const b = document.querySelector('.aviso-versao .atualizar:not([disabled])'); if (b) b.click(); return !!b; })()`).then(ok => ok && clearInterval(clicar)).catch(() => clearInterval(clicar)), 1000);
    } else setTimeout(() => app.quit(), TESTE_RELEASES ? 25000 : 500);
  });
  // a janela só mostra a tela do próprio app: nenhuma outra página chega perto dos dados
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  for (const ev of ['will-navigate', 'will-redirect', 'will-frame-navigate']) win.webContents.on(ev, (e) => { if (e.url !== win.webContents.getURL()) e.preventDefault(); });
}

function rodarSmoke(win) {
  const log = [];
  win.webContents.on('console-message', (e) => log.push(`[${e.level}] ${e.message}`));
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const shot = async (nome) => {
    await wait(700);
    // a captura às vezes falha quando a janela está coberta; tenta de novo antes de desistir
    for (let i = 0; i < 4; i++) {
      try { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(SMOKE_DIR, `${nome}.png`), img.toPNG()); return; }
      catch (e) { if (i === 3) log.push(`captura ${nome} falhou: ${e.message}`); win.show(); await wait(500); }
    }
  };
  const js = (code) => win.webContents.executeJavaScript(code);
  win.webContents.once('did-finish-load', async () => {
    try {
      await shot('01-vazio');
      if (await js(`document.body.classList.contains('inicio')`)) {
        const achar = (t) => js(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith(${JSON.stringify(t)})).click()`);
        const antes = await js(`document.querySelector('.comecar').textContent`);
        await achar('Conectar pasta do Drive'); await shot('00b-inicio-drive'); await js(`document.querySelector('dialog').close()`);
        await achar('Escolher pasta'); await wait(500); await shot('00c-inicio-pasta');
        log.push('INICIO: botão antes=' + antes + ' | depois=' + await js(`document.querySelector('.comecar').textContent`) + ' | menu escondido=' + await js(`getComputedStyle(document.getElementById('sidebar')).display === 'none'`));
        await js(`document.querySelector('.comecar').click()`); await wait(500);
        log.push('INICIO: saiu=' + !(await js(`document.body.classList.contains('inicio')`)));
      }
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Configurações').click()`);
      await wait(300);
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('imóvel de exemplo')).click()`);
      // aguarda índices
      for (let i = 0; i < 120; i++) { await wait(1000); if (!(await js(`!!document.querySelector('.idx-status .spin')`))) break; }
      await shot('02-resumo');
      const antes = await js(`document.querySelectorAll('.tiles .tile .value')[1].textContent`);
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Pagar').click()`);
      await shot('02b-modal-pagar');
      await js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent === 'Confirmar pagamento').click()`);
      await wait(400);
      const depois = await js(`document.querySelectorAll('.tiles .tile .value')[1].textContent`);
      log.push(`PAGAR: pago antes=${antes} depois=${depois}`);
      await js(`[...document.querySelectorAll('.tab')].find(b => b.textContent === 'Parcelas').click()`);
      await wait(200);
      const n0 = await js(`document.querySelectorAll('tbody tr').length`);
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Gerar série')).click()`);
      await wait(200);
      await js(`(() => { const d = document.querySelector('dialog'); const s = d.querySelectorAll('select'); s[0].value = 'balao'; s[0].dispatchEvent(new Event('change')); const i = d.querySelectorAll('input'); i[2].value = '10.000'; i[2].dispatchEvent(new Event('change')); })()`);
      log.push('VALOR digitado 10.000 vira: ' + await js(`document.querySelectorAll('dialog input')[2].value`));
      await shot('02c-modal-serie');
      await js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent === 'Gerar').click()`);
      await wait(300);
      log.push(`SERIE: linhas antes=${n0} depois=${await js(`document.querySelectorAll('tbody tr').length`)}`);
      for (const [aba, n] of [['Parcelas', '03'], ['Previsão', '04'], ['Custos extras', '05'], ['Análise e venda', '06'], ['Contrato', '07']]) {
        await js(`[...document.querySelectorAll('.tab')].find(b => b.textContent === ${JSON.stringify(aba)}).click()`);
        await shot(`${n}-${aba.split(' ')[0].toLowerCase()}`);
      }
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Painel')).click()`);
      await shot('08-painel');
      await js(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Índices').click()`);
      await shot('09-indices');
      const clicar = (t, sel = 'button') => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(t)})).click()`);
      const ir = () => js(`document.querySelector('.ir-total').textContent`);
      const set = (rotulo, v) => js(`(() => { const c = [...document.querySelectorAll('.field')].find(x => x.querySelector('label')?.textContent === ${JSON.stringify(rotulo)}).querySelector('input,select'); c.value = ${JSON.stringify(v)}; c.dispatchEvent(new Event('change')); })()`);
      await clicar('Calendário'); await shot('10-calendario');
      await clicar('Remessas'); await wait(200);
      await js(`(() => { const c = (r, q) => [...document.querySelectorAll('.card .inline .field')].find(x => x.querySelector('label').textContent.startsWith(r)).querySelector(q), i = ['Data', 'Euros', 'Reais'].map(r => c(r, 'input')); i[0].value = '2026-01-15'; i[1].value = '1.000'; i[2].value = '6150,5'; c('Quem', 'input').value = 'Ana (exemplo)'; const s = c('Imóvel', 'select'); s.value = s.options[1].value; for (const x of [i[1], i[2]]) { x.dispatchEvent(new Event('input')); x.dispatchEvent(new Event('change')); } })()`);
      const cot = await js(`document.querySelector('.cotacao-remessa').textContent`);
      await clicar('Adicionar', '.card button'); await wait(400); await shot('10b-remessas');
      log.push('REMESSA: ao digitar=' + cot + ' | ' + await js(`[...document.querySelectorAll('.tabela-remessas tbody tr td')].slice(0, 6).map(x => x.textContent).join(' ')`));
      await clicar('Exemplo'); await clicar('Documentos', '.tab'); await wait(200);
      await clicar('+ Anexar'); await wait(600); await shot('11-documentos');
      log.push('ANEXO: ' + fs.readdirSync(ANEXOS_DIR, { recursive: true }).join(', '));
      await clicar('Financiamento', '.tab'); await shot('16-financiamento');
      await set('Recursos próprios (R$)', '100.000,00'); await wait(200);
      const numParcelas = () => js(`document.querySelector('.segmented button').textContent`);
      const saldoTile = () => js(`[...document.querySelectorAll('.tile')].find(t => t.textContent.startsWith('Saldo devedor hoje')).querySelector('.value').textContent`);
      await clicar('Resumo', '.tab'); await wait(200); const saldoAntes = await saldoTile();
      await clicar('Financiamento', '.tab'); await wait(200);
      await js(`document.querySelector('.comparar').scrollIntoView()`); await shot('17-sac-price');
      await clicar('Incluir financiamento'); await wait(300);
      await clicar('Resumo', '.tab'); await wait(200); const saldoDepois = await saldoTile();
      await shot('18-resumo-financiado');
      await clicar('Parcelas', '.tab'); await wait(200); const comFin = await numParcelas();
      await clicar('Financiamento', '.tab'); await wait(200);
      await clicar('Remover do plano'); await wait(200); await clicar('Remover', 'dialog .btn.primary'); await wait(300);
      await clicar('Parcelas', '.tab'); await wait(200);
      log.push(`FINANCIAMENTO: saldo hoje antes=${saldoAntes} depois=${saldoDepois}; parcelas com=${comFin} desfeito=${await numParcelas()}`);
      await clicar('Análise', '.tab'); await wait(200);
      await set('Vender por (R$)', '900.000,00'); await wait(200);
      const ir1 = await ir();
      await set('Isenção', 'reinvestimento'); await wait(200);
      log.push(`IR: sem isenção=${ir1} com reinvestimento=${await ir()}`);
      await shot('12-ir');
      log.push('COMPARAR: ' + await js(`[...document.querySelectorAll('.comparar-ativos tbody tr')].map(t => [...t.children].slice(0, 5).map(x => x.textContent).join(' ')).join(' | ')`));
      log.push('EM EUROS: ' + await js(`[...document.querySelectorAll('.resultado-euro .tile .value, .resultado-euro .kv span, .resultado-euro p.small')].map(x => x.textContent).join(' | ')`));
      await js(`document.querySelector('.resultado-euro').scrollIntoView({ block: 'center' })`); await shot('12a-euros');
      await js(`document.querySelector('.comparar-ativos').scrollIntoView({ block: 'center' })`); await shot('12b-comparar');
      await js(`document.querySelector('.ir-total').scrollIntoView({ block: 'center' })`); await shot('13-ir-detalhe');
      await clicar('Previsão', '.tab'); await wait(200);
      await js(`(() => { const s = document.querySelector('.card select'); s.value = '999'; s.dispatchEvent(new Event('change')); })()`); await wait(200);
      await clicar('Painel'); await shot('14-painel-ate-o-fim');
      // aviso de versão nova (no teste, o "GitHub" responde v9.9.9)
      await wait(500);
      const faixa = await js(`document.querySelector('.aviso-versao')?.textContent || 'sem aviso'`);
      await shot('19a-aviso-versao');
      await clicar('Ver novidades'); await wait(300);
      const abriu = fs.existsSync(path.join(SMOKE_DIR, 'atualizacao.txt')) ? fs.readFileSync(path.join(SMOKE_DIR, 'atualizacao.txt'), 'utf8') : 'não abriu';
      log.push('BOTOES: ' + await js(`[...document.querySelectorAll('.aviso-versao button')].map(b => b.textContent).join(' | ')`)); await js(`document.querySelector('.aviso-versao .ignorar').click()`); await wait(300);
      log.push(`ATUALIZACAO: faixa="${faixa}" | abriu=${abriu} | depois de ignorar: ${await js(`document.querySelector('.aviso-versao') ? 'ainda aparece' : 'sumiu'`)}`);
      // comentário: abre a Issue preenchida (no teste, grava o endereço em vez de abrir o navegador)
      await clicar('Enviar comentário'); await wait(200);
      await js(`(() => { const d = document.querySelector('dialog'); const [tit, msg] = [d.querySelector('input[type=text]'), d.querySelector('textarea')]; tit.value = 'Gráfico por imóvel'; msg.value = 'Seria bom ver o gráfico & a tabela juntos.'; })()`);
      await shot('19-comentario');
      await clicar('Abrir no GitHub', 'dialog button'); await wait(300);
      log.push('COMENTARIO: ' + (fs.existsSync(path.join(SMOKE_DIR, 'comentario.txt')) ? decodeURIComponent(fs.readFileSync(path.join(SMOKE_DIR, 'comentario.txt'), 'utf8')).replace(/\n/g, ' / ') : 'não abriu'));
      await clicar('Configurações'); await wait(200);
      await js(`[...document.querySelectorAll('button')].find(b => /^(Escolher|Trocar) pasta…$/.test(b.textContent) && b.closest('.card').textContent.includes('Backup')).click()`); await wait(300);
      await js(`(() => { const c = [...document.querySelectorAll('label.check')].find(l => l.textContent.includes('Backup automático')).querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(300);
      await clicar('Fazer backup agora'); await wait(800);
      const nuvem = path.join(SMOKE_DIR, 'nuvem');
      log.push('NUVEM: ' + fs.readdirSync(nuvem, { recursive: true }).filter(n => !n.endsWith('.tmp')).sort().join(', ') + ' | status: ' + await js(`document.querySelector('.backup-status').textContent`));
      await shot('15-config');
      // exportar com documentos, apagar tudo (como num computador novo) e importar de volta
      await clicar('Exportar backup'); await wait(800);
      const exp = path.join(SMOKE_DIR, 'export');
      log.push('EXPORT: ' + fs.readdirSync(exp, { recursive: true }).join(', '));
      fs.rmSync(ANEXOS_DIR, { recursive: true, force: true });
      await clicar('Exemplo'); await clicar('Contrato', '.tab'); await wait(200);
      await clicar('Excluir imóvel'); await wait(200); await clicar('Excluir', 'dialog .btn.primary'); await wait(800);
      const semDados = await js(`document.querySelectorAll('#sidebar .nav-item .sub').length`);
      await clicar('Configurações'); await wait(200);
      await clicar('Importar backup'); await wait(200); await clicar('Importar', 'dialog .btn.primary'); await wait(1200);
      await clicar('Exemplo'); await clicar('Documentos', '.tab'); await wait(300);
      const docs = await js(`[...document.querySelectorAll('tbody tr td:first-child')].map(t => t.textContent).join(',')`);
      await clicar('boleto.pdf', 'tbody .link'); await wait(500);
      log.push(`IMPORT: imóveis apagados (itens na lateral=${semDados}), depois do import documentos=${docs}, anexos no disco=${fs.readdirSync(ANEXOS_DIR, { recursive: true }).length}, erro ao abrir=${await js(`document.getElementById('toast').classList.contains('show') ? document.getElementById('toast').textContent : 'nenhum'`)}`);
      await clicar('Configurações'); await wait(200);
      // editar um campo e clicar em outro lugar não pode perder o clique nem o foco
      await clicar('Exemplo'); await clicar('Contrato', '.tab'); await wait(300);
      const centro = (expr) => js(`(() => { const r = (${expr}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
      const mouse = async ([x, y]) => { for (const type of ['mouseDown', 'mouseUp']) { win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); await wait(60); } };
      await mouse(await centro(`document.querySelector('.card input')`));
      await win.webContents.insertText('X');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); await wait(300);
      log.push('FOCO após Tab: ' + await js(`document.activeElement.closest('.field')?.querySelector('label').textContent`));
      await win.webContents.insertText('Y');
      await mouse(await centro(`[...document.querySelectorAll('.tab')].find(t => t.textContent === 'Parcelas')`)); await wait(300);
      log.push('CLIQUE após editar: aba=' + await js(`document.querySelector('.tab.active').textContent`));
      // Google Drive: SMOKE_GOOGLE=<endereço local> faz o papel do Apps Script e lê o código em codigo-drive.gs
      if (process.env.SMOKE_GOOGLE) {
        const texto = () => js(`document.querySelector('.drive-status').textContent`);
        await clicar('Configurações'); await wait(200);
        await clicar('Conectar pasta do Drive'); await wait(300);
        await js(`document.querySelector('dialog .drive-link').value = 'https://drive.google.com/drive/folders/pasta-da-pessoa'`);
        await clicar('Copiar código', 'dialog button'); await wait(300);
        await js(`document.querySelector('dialog .drive-url').value = ${JSON.stringify(process.env.SMOKE_GOOGLE)}`); await shot('34-drive-conectar');
        await clicar('Conectar e salvar', 'dialog button'); await wait(2500);
        log.push('DRIVE conectado: ' + await texto() + ' | menu: ' + await js(`document.querySelector('.salvo-ind').textContent`));
        await js(`document.querySelector('.drive-status').closest('.card').scrollIntoView({ block: 'center' })`); await shot('35-drive-config');
        await clicar('Restaurar do Drive'); await wait(1000); await shot('36-drive-restaurar');
        fs.rmSync(ANEXOS_DIR, { recursive: true, force: true });
        const antes = await js(`document.querySelectorAll('#sidebar .nav-item .sub').length`);
        await clicar('Restaurar', 'dialog .copias button'); await wait(2000);
        log.push(`DRIVE restaurado: ${await js(`document.getElementById('toast').textContent`)} | itens na lateral ${antes} > ${await js(`document.querySelectorAll('#sidebar .nav-item .sub').length`)} | anexos no disco=${fs.readdirSync(ANEXOS_DIR, { recursive: true }).length} | guardou antes=${fs.readdirSync(BACKUP_DIR).some(n => n.startsWith('antes-de-restaurar'))}`);
        // editar: um status só; o registro recebe a alteração
        await clicar('Exemplo'); await clicar('Contrato', '.tab'); await wait(200);
        const ind = () => js(`document.querySelector('.salvo-ind').textContent`);
        await set('Construtora', 'Construtora Editada'); await wait(120); const i1 = await ind(); await wait(7500); log.push(`DRIVE status: ${i1} > ${await ind()}`); await shot('33-status');
        // computador formatado: app vazio, botão na tela inicial, cópia numa pasta
        await clicar('Exemplo'); await clicar('Contrato', '.tab'); await wait(200);
        const copia = path.join(SMOKE_DIR, 'nuvem', 'anexos'), intacta = path.join(SMOKE_DIR, 'nuvem-intacta'); fs.cpSync(copia, intacta, { recursive: true });
        await clicar('Excluir imóvel'); await wait(200); await clicar('Excluir', 'dialog .btn.primary'); await wait(2500);
        log.push('EXCLUIR IMÓVEL: arquivos no backup=' + fs.readdirSync(copia, { recursive: true }).length);
        fs.cpSync(intacta, copia, { recursive: true }); // num computador formatado, o backup está inteiro
        fs.rmSync(ANEXOS_DIR, { recursive: true, force: true });
        await clicar('Painel'); await wait(200); await shot('37-inicio-vazio');
        await clicar('Restaurar uma cópia'); await wait(300); await shot('38-restaurar-origem');
        await clicar('Escolher pasta', 'dialog button'); await wait(800); await shot('39-restaurar-pasta');
        log.push('COPIA lista: ' + await js(`[...document.querySelectorAll('dialog .copias tbody tr')].map(t => t.children[1].textContent + ' ' + t.children[2].textContent).join(' | ')`));
        await js(`[...document.querySelectorAll('dialog .copias tbody tr')].find(t => t.children[1].textContent !== '0').querySelector('button').click()`); await wait(1500);
        log.push(`COPIA DRIVE/PASTA restaurada: ${await js(`document.getElementById('toast').textContent`)} | itens na lateral ${await js(`document.querySelectorAll('#sidebar .nav-item .sub').length`)} | anexos no disco=${fs.readdirSync(ANEXOS_DIR, { recursive: true }).length}`);
        const cru = fs.readFileSync(path.join(PASTA_LOCAL, 'drive.dat'), 'utf8');
        log.push('DRIVE conexão cifrada: ' + !Buffer.from(cru, 'base64').toString('latin1').includes('chave'));
      }
      // modo escuro: troca o tema em Configurações e fotografa as telas principais
      await clicar('Configurações'); await wait(200);
      await set('Tema', 'escuro'); await wait(600);
      log.push('TEMA escuro ativo: ' + await js(`matchMedia('(prefers-color-scheme: dark)').matches`));
      await shot('20-escuro-config');
      await clicar('Painel'); await shot('21-escuro-painel');
      await clicar('Exemplo'); await clicar('Resumo', '.tab'); await shot('22-escuro-resumo');
      await clicar('Parcelas', '.tab'); await shot('23-escuro-parcelas');
      await clicar('Análise', '.tab'); await shot('24-escuro-analise');
      await clicar('Calendário'); await shot('25-escuro-calendario');
      await clicar('Exemplo'); await clicar('Pagar'); await shot('26-escuro-modal');
      await js(`document.querySelector('dialog').close()`);
      // modo claro forçado (mesmo com o Windows no escuro)
      await clicar('Configurações'); await wait(200);
      await set('Tema', 'claro'); await wait(600);
      log.push('TEMA claro ativo: ' + !(await js(`matchMedia('(prefers-color-scheme: dark)').matches`)));
      await shot('27-claro-config');
      await clicar('Painel'); await shot('28-claro-painel');
      await clicar('Exemplo'); await clicar('Resumo', '.tab'); await shot('29-claro-resumo');
      await clicar('Pagar'); await shot('30-claro-modal');
      // fechar com um envio pendente: o app pergunta antes
      if (process.env.SMOKE_GOOGLE) {
        await js(`document.querySelector('dialog').close()`);
        await clicar('Contrato', '.tab'); await wait(200); await set('Construtora', 'Editada antes de fechar'); await wait(100);
        win.close(); await wait(600); await shot('40-fechar');
        log.push('FECHAR DRIVE: janela aberta=' + !win.isDestroyed() + ' | pergunta=' + await js(`document.querySelector('dialog').textContent`));
        fs.writeFileSync(path.join(SMOKE_DIR, 'console.log'), log.join('\n'));
        const t0 = Date.now();
        win.once('closed', () => fs.appendFileSync(path.join(SMOKE_DIR, 'console.log'), `\nFECHAR DRIVE: fechou depois de ${Date.now() - t0} ms`));
        setTimeout(() => app.exit(1), 20000).unref();
        // ninguém aperta nada: fecha sozinho quando termina; se o envio falhar, o aviso fica na tela
        setTimeout(async () => {
          if (win.isDestroyed()) return;
          fs.appendFileSync(path.join(SMOKE_DIR, 'console.log'), '\nFECHAR DRIVE com falha: continua aberto | ' + await js(`document.querySelector('dialog').textContent`));
          js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent === 'Fechar sem esperar').click()`).catch(() => {});
        }, 7000).unref();
        return;
      }
    } catch (e) { log.push('SMOKE ERROR ' + e.stack); }
    fs.writeFileSync(path.join(SMOKE_DIR, 'console.log'), log.join('\n'));
    app.quit();
  });
}

ipcMain.handle('dados:carregar', () => carregar());
ipcMain.handle('dados:salvar', (e, dados) => salvar(dados, BrowserWindow.fromWebContents(e.sender)));
// usado ao fechar a janela, para não perder a última alteração
ipcMain.on('dados:salvarSync', (_e, dados) => { 
  tentativas = 2; // a janela que está fechando espera só 1 segundo
  try { salvar(dados); _e.returnValue = true; } catch { _e.returnValue = false; } finally { tentativas = 10; }
});
ipcMain.handle('dados:info', () => ({ arquivo: DATA_FILE, portatil: PORTATIL, modoPasta: MODO_PASTA, pastaDados: path.basename(DATA_DIR), dadosFora: PORTATIL && path.dirname(DATA_DIR) !== PASTA_PROGRAMA ? DATA_DIR : null, versao: pkg.version, repositorio: repositorioGitHub(), sistema: `Windows ${os.release()}` }));

// ---------- comentários: abrem uma Issue já preenchida no repositório do GitHub ----------
// O app não guarda nenhuma senha: quem comenta envia com a própria conta do GitHub.
function repositorioGitHub() {
  const url = pkg.repository?.url || (SMOKE_DIR ? 'https://github.com/usuario-teste/do-contrato-a-chave' : '');
  const m = String(url).match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/i);
  return m ? m[1] : null;
}
// tema: o app ajusta o tema do sistema para a janela, e o CSS acompanha (prefers-color-scheme)
const TEMAS = { sistema: 'system', claro: 'light', escuro: 'dark' };
ipcMain.handle('app:tema', (_e, tema) => { nativeTheme.themeSource = TEMAS[tema] || 'system'; return nativeTheme.shouldUseDarkColors; });
function temaSalvo() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).settings?.tema || 'sistema'; } catch { return 'sistema'; }
}

// ---------- atualizações: última versão publicada nos Releases do GitHub ----------
const origemDownloads = () => TESTE_RELEASES || `https://github.com/${repositorioGitHub()}/releases/download/`;
const PASTA_ATUALIZACAO = path.join(PASTA_LOCAL, 'atualizacao');
let arquivoNovo = null, atualizando = false;
ipcMain.handle('app:verificarAtualizacao', async () => {
  const repo = repositorioGitHub();
  if (!repo) return { atual: pkg.version, erro: 'Repositório não configurado' };
  let rel;
  if (TESTE_RELEASES) rel = await (await fetch(`${TESTE_RELEASES}latest`)).json();
  else if (SMOKE_DIR) rel = { tag_name: 'v9.9.9', html_url: `https://github.com/${repo}/releases/tag/v9.9.9`, body: 'Teste automático', published_at: new Date().toISOString(),
    assets: ['pasta-portatil.zip', 'portatil.exe'].map(n => ({ name: `DoContratoAChave-9.9.9-${n}`, size: 1, digest: 'sha256:' + '0'.repeat(64), browser_download_url: `${origemDownloads()}v9.9.9/x` })) };
  else {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        signal: ctl.signal, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'do-contrato-a-chave' },
      });
      if (res.status === 404) return { atual: pkg.version, ultima: null }; // ainda sem versões publicadas
      if (!res.ok) return { atual: pkg.version, erro: `GitHub respondeu ${res.status}` };
      rel = await res.json();
    } catch (e) {
      return { atual: pkg.version, erro: e.name === 'AbortError' ? 'Sem resposta do GitHub' : 'Sem conexão com o GitHub' };
    } finally { clearTimeout(t); }
  }
  if (!atualizando) arquivoNovo = PORTATIL ? atualizador.escolherArquivo(rel, MODO_PASTA, origemDownloads()) : null;
  return {
    podeAtualizar: !!arquivoNovo,
    atual: pkg.version, ultima: String(rel.tag_name || '').replace(/^v/i, ''), url: rel.html_url,
    notas: String(rel.body || '').slice(0, 1500), publicadaEm: rel.published_at,
  };
});
/** Baixa a versão nova, confere, guarda uma cópia dos dados e reabre o app já atualizado. */
ipcMain.handle('app:atualizar', async (e) => {
  if (!PORTATIL || !arquivoNovo) throw new Error('Baixe esta versão pela página do GitHub');
  if (atualizando) return false;
  atualizando = true;
  const win = BrowserWindow.fromWebContents(e.sender), arq = arquivoNovo;
  const avisar = (texto, pct = null) => { if (!win.isDestroyed()) { win.webContents.send('atualizacao:progresso', { texto, pct }); win.setProgressBar(pct == null ? 2 : pct / 100); } };
  try {
    let exe, args = [`--esperar=${process.pid}`], ultimo = -1;
    const progresso = (pct) => { if (pct !== ultimo) avisar(`Baixando a versão ${arq.versao}… ${pct}%`, ultimo = pct); };
    avisar(`Baixando a versão ${arq.versao}…`, 0);
    if (MODO_PASTA) {
      fs.mkdirSync(PASTA_ATUALIZACAO, { recursive: true });
      const zip = await atualizador.baixar(arq, path.join(PASTA_ATUALIZACAO, arq.nome), progresso);
      avisar('Preparando a versão nova…');
      exe = await atualizador.descompactar(zip, path.basename(process.execPath));
      args.push(`--atualizar-pasta=${PASTA_APP}`);
    } else {
      exe = await atualizador.baixar(arq, path.join(PORTATIL_DIR, arq.nome), progresso);
      args.push(`--nomear=${exe}`, `--exe-anterior=${process.env.PORTABLE_EXECUTABLE_FILE}`, `--versao-anterior=${app.getVersion()}`);
      exe = process.execPath; // a cópia já descompactada deste app faz a troca e abre a versão nova
    }
    if (win.isDestroyed()) return false; // o app foi fechado durante o download
    avisar('Abrindo a versão nova…');
    if (fs.existsSync(DATA_FILE)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `antes-da-${arq.versao}.json`));
    }
    trocando = true;
    app.once('quit', () => atualizador.abrir(exe, args));
    win.webContents.send('atualizacao:progresso', { texto: 'Abrindo a versão nova…', pct: null, fechando: true });
    win.close(); // fecha pelo caminho normal, que salva a última alteração
    return true;
  } catch (erro) {
    if (!win.isDestroyed()) win.setProgressBar(-1);
    throw erro;
  } finally { atualizando = false; }
});
// aberto com o nome do download: ao fechar, o arquivo ganha o nome definitivo
let trocando = false;
app.on('quit', () => {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!trocando && PORTATIL_DIR && atualizador.precisaNomear(exe)) atualizador.abrir(process.execPath, [`--esperar=${process.pid}`, `--nomear=${exe}`]);
});
/** Depois de abrir: apaga o .exe da versão anterior, passa o "abrir com o Windows" para o novo e apaga sobras de download. */
async function concluirAtualizacao() {
  setTimeout(() => { if (!atualizando) atualizador.limparSobras(PORTATIL_DIR, PASTA_ATUALIZACAO); }, 15000).unref();
  const antigo = argumento('atualizado-de'), atual = process.env.PORTABLE_EXECUTABLE_FILE;
  // a versão anterior copia os dados logo antes de trocar: é a marca de que o app acabou de se atualizar
  let inicio = 0; try { inicio = fs.statSync(path.join(BACKUP_DIR, `antes-da-${app.getVersion()}.json`)).mtimeMs; } catch { /* aberto normalmente */ }
  if (inicio && Date.now() - inicio < 3600e3) await atualizador.apagarAnterior(atual, inicio);
  if (!antigo || !atual) return;
  if (!SMOKE_DIR && app.getLoginItemSettings({ path: antigo, args: [] }).openAtLogin) app.setLoginItemSettings({ ...itemLogin, openAtLogin: true });
  await atualizador.guardarAntigo(antigo, atual);
}
// abre no navegador só páginas do próprio repositório (página da versão nova)
ipcMain.handle('app:abrirGitHub', async (_e, url) => {
  const repo = repositorioGitHub();
  if (!repo || !String(url).startsWith(`https://github.com/${repo}/`)) throw new Error('Endereço inválido');
  if (SMOKE_DIR) { fs.writeFileSync(path.join(SMOKE_DIR, 'atualizacao.txt'), url); return; }
  await shell.openExternal(url);
});

ipcMain.handle('comentario:abrir', async (_e, url) => {
  const repo = repositorioGitHub();
  if (!repo || !String(url).startsWith(`https://github.com/${repo}/issues/new?`)) throw new Error('Endereço de comentário inválido');
  if (SMOKE_DIR) { fs.writeFileSync(path.join(SMOKE_DIR, 'comentario.txt'), url); return; }
  await shell.openExternal(url);
});
// ---------- restaurar uma cópia ----------
/** A pasta de backup é escolha deste computador: um arquivo recebido de outra pessoa não pode apontar para a pasta dela. */
function dadosDeFora(d) {
  const dados = comPadroes(d), aqui = lerJson(DATA_FILE), minha = aqui?.settings?.backupNuvem;
  // para a sincronização, o que muda agora conta como alteração feita neste computador
  if (aqui?.sinc) dados.sinc = aqui.sinc; else delete dados.sinc;
  if (minha) dados.settings.backupNuvem = minha; else delete dados.settings.backupNuvem;
  return dados;
}
/** O que estava aqui fica guardado em "backups" antes da troca. */
function trocarDados(r) {
  if (fs.existsSync(DATA_FILE)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `antes-de-restaurar-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`));
  }
  const dados = dadosDeFora(r.dados);
  anexos.organizar(dados);
  drive.avisarTroca('Dados restaurados de uma cópia', dados);
  return { ...r, dados };
}
const copias = criarCopias({ lista: anexos.lista });
ipcMain.handle('copias:escolherPasta', async (e) => {
  const { canceled, filePaths } = SMOKE_DIR ? { filePaths: [path.join(SMOKE_DIR, 'nuvem')] } : await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Pasta onde está a cópia', buttonLabel: 'Procurar cópias aqui', properties: ['openDirectory'],
  });
  return canceled || !filePaths[0] ? null : copias.procurar(filePaths[0]);
});
ipcMain.handle('copias:restaurar', (_e, id) => trocarDados(copias.restaurar(id)));

// ---------- cópia de segurança numa pasta do Google Drive (Apps Script do próprio usuário) ----------
const drive = criarDrive({
  arquivo: path.join(PASTA_LOCAL, 'drive.dat'), // fora da pasta de dados: a conexão não acompanha cópias da pasta portátil
  aceitarLocal: !!SMOKE_DIR,
  cofre: {
    cifrar: (t) => { if (!safeStorage.isEncryptionAvailable()) throw new Error('O Windows não liberou o cofre para guardar a conexão'); return safeStorage.encryptString(t).toString('base64'); },
    decifrar: (t) => safeStorage.decryptString(Buffer.from(t, 'base64')),
  },
  lista: anexos.lista,
  aparelho: () => ({ nome: os.hostname(), tipo: 'computador', versao: pkg.version }),
  organizar: anexos.organizar,
  aoSair: async (chaves) => { for (const k of chaves) await excluirDaqui(...k.split('/')); }, // excluídos em outro aparelho
});
ipcMain.handle('drive:status', () => drive.status());
ipcMain.handle('drive:copiarCodigo', (_e, link) => {
  const codigo = link ? drive.script(link) : drive.scriptAtual();
  if (SMOKE_DIR) fs.writeFileSync(path.join(SMOKE_DIR, 'codigo-drive.gs'), codigo); else clipboard.writeText(codigo);
});
ipcMain.handle('drive:abrirAppsScript', async (_e, projetos) => { // projetos: a lista dos que já existem; senão, um novo
  const url = projetos === true ? 'https://script.google.com/home' : 'https://script.google.com/home/projects/create';
  if (SMOKE_DIR) { fs.writeFileSync(path.join(SMOKE_DIR, 'apps-script.txt'), url); return; }
  await shell.openExternal(url);
});
ipcMain.handle('drive:conectar', (_e, url) => drive.conectar(url));
ipcMain.handle('drive:desconectar', () => drive.desconectar());
ipcMain.handle('drive:enviar', (e, dados, forcar, resumo, conferir) => { anexos.organizar(dados); return drive.enviar(dados, !!forcar, resumo, !!conferir, (p) => { if (!e.sender.isDestroyed()) e.sender.send('drive:progresso', p); }); });
// QR code para ligar o celular: só os quadradinhos vão para a tela; o texto vai para a área de transferência se a pessoa pedir
ipcMain.handle('drive:celular', (_e, copiar) => {
  const texto = drive.ligacao();
  if (copiar) { if (SMOKE_DIR) fs.writeFileSync(path.join(SMOKE_DIR, 'ligacao.txt'), texto); else { // é uma senha: não fica esquecida na área de transferência
    clipboard.writeText(texto); setTimeout(() => { if (clipboard.readText() === texto) clipboard.clear(); }, 2 * 60000);
  } return true; }
  const qr = require('qrcode-generator')(0, 'L'); // menos quadradinhos: cada um fica maior e a câmera lê de mais longe
  qr.addData(texto); qr.make();
  return Array.from({ length: qr.getModuleCount() }, (_, l) => Array.from({ length: qr.getModuleCount() }, (_, k) => qr.isDark(l, k) ? 1 : 0).join(''));
});
ipcMain.handle('drive:tirar', (_e, id) => drive.tirar(String(id)));
ipcMain.handle('drive:abrirRegistro', async () => { const { registro } = drive.status(); if (registro && !SMOKE_DIR) await shell.openExternal(registro); });
// a tela pergunta antes de fechar com um envio em andamento e chama isto depois da escolha
ipcMain.handle('app:fechar', (e) => BrowserWindow.fromWebContents(e.sender)?.close());
ipcMain.handle('drive:copias', () => drive.copias());
ipcMain.handle('drive:restaurar', async (_e, id) => trocarDados(await drive.restaurar(id)));
ipcMain.handle('drive:abrir', async () => { const { pasta } = drive.status(); if (pasta && !SMOKE_DIR) await shell.openExternal(pasta.link); });

ipcMain.handle('backup:escolherPasta', async (e) => {
  if (SMOKE_DIR) { const p = path.join(SMOKE_DIR, 'nuvem'); fs.mkdirSync(p, { recursive: true }); return p; }
  const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Pasta para guardar o backup', properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths[0]) return null;
  if (!path.relative(DATA_DIR, filePaths[0]).startsWith('..') && !path.isAbsolute(path.relative(DATA_DIR, filePaths[0]))) throw new Error('Esta pasta já é a dos dados do app. Escolha outra, de preferência em outro disco');
  return filePaths[0];
});
ipcMain.handle('backup:agora', (_e, dados) => { anexos.organizar(dados); return backupNuvem(dados, dados.settings.backupNuvem); });
ipcMain.handle('backup:status', (_e, pasta) => statusBackupNuvem(pasta));
ipcMain.handle('dados:caminho', () => DATA_FILE);
ipcMain.handle('dados:abrirPasta', () => shell.openPath(DATA_DIR));

ipcMain.handle('dados:exportar', async (e, dados) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = SMOKE_DIR ? { filePath: path.join(SMOKE_DIR, 'export', 'backup.json') } : await dialog.showSaveDialog(win, {
    title: 'Exportar backup', defaultPath: `${PREFIXO_BACKUP}${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return false;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  anexos.organizar(dados);
  fs.writeFileSync(filePath, JSON.stringify(dados, null, 2), 'utf8');
  // os documentos anexados vão numa pasta ao lado do arquivo
  anexos.copiarPara(pastaAnexosDoBackup(filePath), dados);
  return filePath;
});

ipcMain.handle('dados:exportarCsv', async (e, nome, csv) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Exportar parcelas (CSV)', defaultPath: nome, filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, '﻿' + csv, 'utf8'); // BOM para o Excel abrir com acentos
  return filePath;
});

// o PDF é montado na janela (src/renderer/pdf.js); aqui só se escolhe onde gravar
ipcMain.handle('relatorio:salvar', async (e, nome, bytes) => {
  const pdf = Buffer.from(bytes || []);
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('O relatório veio incompleto');
  const { canceled, filePath } = SMOKE_DIR ? { filePath: path.join(SMOKE_DIR, 'relatorio.pdf') } : await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    title: 'Salvar relatório', defaultPath: String(nome).replace(/[\\/:*?"<>|]+/g, ' '), filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, pdf);
  if (!SMOKE_DIR) shell.openPath(filePath);
  return filePath;
});
ipcMain.handle('app:copiar', (_e, texto) => { const t = String(texto).slice(0, 5000); if (SMOKE_DIR) fs.writeFileSync(path.join(SMOKE_DIR, 'copiado.txt'), t); else clipboard.writeText(t); });

ipcMain.handle('dados:importar', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePaths } = SMOKE_DIR ? { filePaths: [process.env.SMOKE_IMPORTAR || path.join(SMOKE_DIR, 'export', 'backup.json')] } : await dialog.showOpenDialog(win, {
    title: 'Importar backup', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  const d = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
  if (!Array.isArray(d.imoveis)) throw new Error('Arquivo não parece um backup deste app');
  // backup exportado: pasta "<arquivo>-anexos"; backup da nuvem: pasta "anexos" ao lado
  const origem = [pastaAnexosDoBackup(filePaths[0]), path.join(path.dirname(filePaths[0]), 'anexos')].find(p => fs.existsSync(p));
  if (origem) copias.trazer(d, copias.listarArquivos(origem));
  const dados = dadosDeFora(d);
  anexos.organizar(dados);
  drive.avisarTroca('Backup importado', dados);
  return dados;
});

ipcMain.handle('agenda:exportar', async (e, ics) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Exportar para agenda', defaultPath: 'vencimentos-imoveis.ics', filters: [{ name: 'Agenda (iCalendar)', extensions: ['ics'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, ics, 'utf8');
  return filePath;
});

// ---------- anexos ----------
function pastaAnexosDoBackup(arquivo) { return arquivo.replace(/\.json$/i, '') + '-anexos'; }
ipcMain.handle('anexos:adicionar', async (e, imovelId) => {
  let arquivos;
  if (SMOKE_DIR) arquivos = [path.join(SMOKE_DIR, 'boleto.pdf')];
  else {
    const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Anexar documentos', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documentos e imagens', extensions: criarAnexos.EXTENSOES }],
    });
    if (res.canceled) return [];
    arquivos = res.filePaths;
  }
  const lista = arquivos.map(origem => {
    const arquivo = randomUUID() + path.extname(origem).toLowerCase();
    return { origem, arquivo, destino: anexos.porCodigo(imovelId, arquivo) }; // valida todos antes de copiar
  });
  return lista.map(({ origem, arquivo, destino }) => {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(origem, destino);
    return { arquivo, nome: path.basename(origem), tamanho: fs.statSync(destino).size };
  });
});
ipcMain.handle('anexos:abrir', async (_e, imovelId, arquivo) => {
  const alvo = anexos.caminho(imovelId, arquivo);
  if (!fs.existsSync(alvo)) throw new Error('Arquivo não encontrado neste computador');
  if (SMOKE_DIR) return; // no teste não abre o leitor de PDF
  const erro = await shell.openPath(alvo);
  if (erro) throw new Error(erro);
});
/** Foto para mostrar na tela ou pôr no relatório. */
ipcMain.handle('anexos:imagem', (_e, imovelId, arquivo) => {
  const alvo = anexos.caminho(imovelId, arquivo), tipo = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' }[path.extname(arquivo).toLowerCase()];
  return tipo && fs.existsSync(alvo) ? `data:image/${tipo};base64,${fs.readFileSync(alvo).toString('base64')}` : null;
});
/** Tira o documento deste computador (vai para a Lixeira do Windows) e anota para sair também da pasta de backup. */
async function excluirDaqui(imovelId, arquivo) {
  const alvo = anexos.caminho(imovelId, arquivo), marca = anexos.marca(imovelId, arquivo), pasta = lerJson(DATA_FILE)?.settings?.backupNuvem?.pasta;
  if (fs.existsSync(alvo)) await shell.trashItem(alvo); // vai para a Lixeira do Windows
  if (marca && pasta) anotarExcluidos([...(lerJson(EXCLUIDOS_FILE) || []), { pasta, ...marca }]);
  anexos.esquecer(imovelId, arquivo);
}
ipcMain.handle('anexos:remover', async (_e, imovelId, arquivo) => {
  await excluirDaqui(imovelId, arquivo);
  drive.excluir(`${imovelId}/${arquivo}`);
});

// ---------- notificações e início com o Windows ----------
ipcMain.handle('alertas:notificar', (e, titulo, corpo) => {
  if (SMOKE_DIR || !Notification.isSupported()) return false;
  const win = BrowserWindow.fromWebContents(e.sender);
  const n = new Notification({ title: titulo, body: corpo });
  n.on('click', () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); });
  n.show();
  return true;
});
const itemLogin = { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: app.isPackaged ? [] : [`"${app.getAppPath()}"`] };
ipcMain.handle('app:inicioAuto', (_e, ligar) => {
  if (typeof ligar === 'boolean' && !SMOKE_DIR) app.setLoginItemSettings({ ...itemLogin, openAtLogin: ligar });
  return app.getLoginItemSettings(itemLogin).openAtLogin;
});

ipcMain.handle('indices:atualizar', (_e, chaves, existentes, sindusconPorUf) => atualizarIndices(chaves, existentes, sindusconPorUf));
ipcMain.handle('indices:sinduscons', async (_e, uf) => (await listarSinduscons(uf)).opcoes);

// Uma janela só: duas cópias abertas sobrescreveriam os dados uma da outra
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => {
  const [win] = BrowserWindow.getAllWindows();
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});
if (process.platform === 'win32') app.setAppUserModelId(process.execPath); // necessário para notificações

app.whenReady().then(() => {
  if (!verificarUsoEmOutroPC()) return app.quit();
  migrarDadosLocais();
  anotarPasta();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Arquivo', submenu: [{ role: 'quit', label: 'Sair' }] },
    { label: 'Editar', submenu: [{ role: 'undo', label: 'Desfazer' }, { role: 'redo', label: 'Refazer' }, { type: 'separator' }, { role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' }] },
    { label: 'Exibir', submenu: [{ role: 'reload', label: 'Recarregar' }, { role: 'toggleDevTools', label: 'Ferramentas do desenvolvedor' }, { type: 'separator' }, { role: 'resetZoom', label: 'Tamanho normal' }, { role: 'zoomIn', label: 'Aumentar' }, { role: 'zoomOut', label: 'Diminuir' }] },
  ]));
  session.defaultSession.setPermissionRequestHandler((_w, _p, responder) => responder(false)); // câmera, localização…: o app não usa
  criarJanela();
  if (PORTATIL) concluirAtualizacao();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { apagarLock(); anotarPasta(); });
