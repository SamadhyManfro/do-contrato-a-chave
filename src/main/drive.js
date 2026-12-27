// Cópia de segurança numa pasta do Google Drive da própria pessoa.
// Quem grava na pasta é um Apps Script (drive.gs) que a pessoa publica na conta dela: o app não leva nenhuma identificação do Google.
// O endereço e a chave ficam cifrados neste computador, fora da pasta de dados, dos backups e do repositório.
const fs = require('fs');
const path = require('path');
const { randomBytes, createHash } = require('crypto');
const criarRegistro = require('./registro');
const { nomeNoDrive } = require('./copias');

const URL_OK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
const CODIGO = 7; // versão do drive.gs; aumentar nos dois quando as pessoas precisarem colar o código novo
const LIMITE = 35 * 1024 * 1024; // o Apps Script recebe até 50 MB por pedido, e o documento cresce 1/3 no envio
const LOTE = 6 * 1024 * 1024, LOTE_DOCS = 10; // documentos pequenos vão juntos, num pedido só
const PESO = 300 * 1024; // tempo fixo de cada documento ou pedido, em bytes, para a barra andar por igual
const hoje = () => new Date().toLocaleDateString('sv'); // AAAA-MM-DD no horário local
const vazio = (d) => !d?.imoveis?.length && !d?.remessas?.length;
const UMA_HORA = 3600 * 1000;
/** Aparelhos ligados à mesma pasta. A lista vai junto do arquivo de dados; o que vem de lá é conferido antes de usar. */
function conferirAparelhos(l) {
  const texto = (x, n) => String(x ?? '').replace(/\p{C}/gu, '').trim().slice(0, n), data = (x) => { const t = Date.parse(x); return t > 0 && t < Date.now() + 24 * UMA_HORA ? new Date(t).toISOString() : ''; };
  return (Array.isArray(l) ? l : []).filter(x => /^[a-f0-9]{12}$/.test(x?.id) && data(x.visto)).slice(0, 60).map(x => ({ id: x.id, nome: texto(x.nome, 60) || 'Sem nome', tipo: x.tipo === 'celular' ? 'celular' : 'computador', versao: texto(x.versao, 20), visto: data(x.visto), ...(data(x.fora) ? { fora: data(x.fora) } : {}) }));
}
/** De cada aparelho vale a notícia mais nova. `fora`: quando a pessoa o tirou da lista; ele volta se sincronizar de novo. */
function juntarAparelhos(...listas) {
  const m = new Map();
  for (const x of listas.flatMap(conferirAparelhos)) { const y = m.get(x.id), fora = [x.fora, y?.fora].filter(Boolean).sort().at(-1); m.set(x.id, { ...(y && y.visto >= x.visto ? y : x), ...(fora ? { fora } : {}) }); }
  return [...m.values()].sort((a, b) => b.visto.localeCompare(a.visto)).slice(0, 30);
}
const tamanho = (arq) => { try { return fs.statSync(arq).size; } catch { return -1; } };

/** Tira do link o código da pasta. Aceita também o link com "u/0" e com "?usp=sharing". */
function idDaPasta(link) {
  const txt = String(link || '').trim();
  let u; try { u = new URL(txt); } catch { throw new Error('Cole o link da pasta do Google Drive'); }
  const id = u.pathname.match(/\/folders\/([\w-]{10,100})\/?$/)?.[1] || (u.pathname === '/open' && u.searchParams.get('id')?.match(/^[\w-]{10,100}$/)?.[0]);
  if (u.protocol !== 'https:' || u.hostname !== 'drive.google.com' || !id) throw new Error('Este não é o link de uma pasta. No Google Drive, abra a pasta e copie o endereço, que tem "/folders/" no meio');
  return id;
}

/** Junta documentos pequenos até o tamanho de um lote. O código antigo do Google só aceita um por pedido. */
function emLotes(docs, juntar) {
  const lotes = []; let bytes = 0;
  for (const d of docs) {
    if (!juntar || !lotes.length || bytes + d.bytes > LOTE || lotes.at(-1).length >= LOTE_DOCS) { lotes.push([]); bytes = 0; }
    lotes.at(-1).push(d); bytes += d.bytes;
  }
  return lotes;
}
/** Até `n` por vez. No primeiro erro não começa mais nenhum, mas espera os que já saíram, para não mandar nada em dobro. */
async function emParalelo(lista, n, fn) {
  const fila = [...lista]; let erro = null;
  await Promise.all(Array.from({ length: n }, async () => { while (fila.length && !erro) try { await fn(fila.shift()); } catch (e) { erro ||= e; } }));
  if (erro) throw erro;
}

/**
 * @param o.arquivo  onde guardar a conexão      @param o.cofre  { cifrar(texto) → base64, decifrar }
 * @param o.lista    (dados) → [{ chave, caminho, nome }] dos documentos
 * @param o.aparelho () → { nome, tipo, versao } deste aparelho, para a lista que a pessoa vê
 */
module.exports = function criarDrive({ arquivo, cofre, lista, aparelho = () => null, organizar = () => {}, aoSair = async () => {}, baixarTudo = true, aceitarLocal = false, limite = LIMITE }) {
  let fila = Promise.resolve();
  const registro = criarRegistro(path.join(path.dirname(arquivo), 'registro.json'), cofre);
  const emFila = (fn) => { const p = fila.then(fn); fila = p.catch(() => {}); return p; };

  const ler = () => { try { return JSON.parse(cofre.decifrar(fs.readFileSync(arquivo, 'utf8'))); } catch { return {}; } };
  const gravar = (c) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo + '.tmp', cofre.cifrar(JSON.stringify(c)));
    fs.renameSync(arquivo + '.tmp', arquivo);
  };
  /** Versões que este computador e o Drive tiveram em comum: é a partir delas que o app sabe o que cada aparelho mudou. */
  const ARQ_COMUNS = path.join(path.dirname(arquivo), 'sincronia.dat');
  const comuns = {
    ler: () => { try { return JSON.parse(cofre.decifrar(fs.readFileSync(ARQ_COMUNS, 'utf8'))); } catch { return {}; } },
    // a anterior fica até a tela confirmar que gravou os dados novos: se o app fechar no meio, dá para juntar de novo
    guardar(rev, dados, manter) { const v = comuns.ler(), r = { [rev]: dados }; for (const k of manter) if (v[k]) r[k] = v[k]; fs.writeFileSync(ARQ_COMUNS + '.tmp', cofre.cifrar(JSON.stringify(r))); fs.renameSync(ARQ_COMUNS + '.tmp', ARQ_COMUNS); },
    limpar: () => fs.rmSync(ARQ_COMUNS, { force: true }),
  };
  /** Grava só se a conexão ainda for a mesma (a pessoa pode ter desconectado ou trocado de pasta durante o envio). */
  const anotar = (sessao, mudancas) => { const c = ler(); if (c.sessao === sessao) gravar({ ...c, ...mudancas }); };
  function status() { // a chave e o endereço nunca vão para a tela
    const c = ler(), link = (id) => id ? `https://drive.google.com/drive/folders/${id}` : '';
    const aparelhos = !c.url ? [] : conferirAparelhos(c.aparelhos).filter(x => x.id === c.aparelho || !x.fora || x.visto > x.fora).map(({ fora, ...x }) => ({ ...x, este: x.id === c.aparelho }));
    return { conectado: !!c.url, aparelhos, pasta: c.pasta ? { nome: c.pasta.nome, link: link(c.pasta.id) } : null, preparada: link(c.preparo?.pasta), codigoAntigo: !!c.url && (c.codigo || 1) < CODIGO,
      registro: c.registro ? `https://docs.google.com/spreadsheets/d/${c.registro}` : '', registroErro: c.registroErro || null, ultimoEnvio: c.ultimoEnvio || null, ultimoErro: c.ultimoErro || null, grandes: c.grandes || [] };
  }

  async function pedir({ url, chave }, acao, campos = {}) {
    let res, r;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...campos, chave, acao }), signal: AbortSignal.timeout(6 * 60000) });
      r = await res.text();
    } catch (e) { throw Object.assign(new Error(e.name === 'TimeoutError' ? 'O Google demorou demais para responder' : 'Sem conexão com o Google'), { semRede: true }); }
    try { r = JSON.parse(r); } catch { throw new Error('O Google não aceitou o pedido. Na implantação, confira se "Quem pode acessar" está como "Qualquer pessoa" e se você autorizou o acesso'); }
    if (r.ok) return r;
    throw new Error(r.erro === 'CHAVE_INVALIDA' ? 'O código publicado é de outra conexão. Copie o código de novo, cole no Apps Script e publique uma nova versão'
      : r.erro === 'PASTA_NAO_ENCONTRADA' ? 'A pasta não foi encontrada no Google Drive. Ela pode ter sido apagada ou ser de outra conta'
      : /storage quota|armazenamento/i.test(r.erro) ? 'O Google Drive está sem espaço' : r.erro || 'Erro desconhecido no Google');
  }

  // ---------- conexão ----------
  /** Código pronto para colar no Apps Script. A conexão atual continua valendo até a nova ser testada. */
  function script(link) {
    const pasta = idDaPasta(link), c = ler();
    if (c.preparo?.pasta !== pasta) { c.preparo = { pasta, chave: randomBytes(24).toString('hex') }; gravar(c); }
    return codigo(c.preparo.chave, pasta);
  }
  const codigo = (chave, pasta) => fs.readFileSync(path.join(__dirname, 'drive.gs'), 'utf8').replace('__CHAVE__', chave).replace('__PASTA__', pasta);
  /** Código novo para a conexão que já existe: a mesma chave e a mesma pasta. */
  function scriptAtual() { const c = ler(); if (!c.url) throw new Error('Conecte uma pasta primeiro'); return codigo(c.chave, c.pasta.id); }
  const urlAceita = (url) => URL_OK.test(url) || (aceitarLocal && String(url).startsWith('http://127.0.0.1:'));
  const conectar = (url) => emFila(async () => {
    url = String(url || '').trim();
    if (!urlAceita(url)) throw new Error('O endereço deve começar com https://script.google.com/ e terminar em /exec');
    const { preparo } = ler();
    if (!preparo) throw new Error('Cole primeiro o link da pasta e copie o código');
    const r = await pedir({ url, chave: preparo.chave }, 'testar');
    if (typeof r.pasta !== 'string') throw new Error('Este endereço é de outro código. Confira se copiou o código por esta janela');
    const { pc, aparelho: id } = ler();
    registro.limpar(); comuns.limpar(); // pasta nova: o histórico começa de novo
    gravar({ pc: pc || randomBytes(6).toString('hex'), aparelho: id, sessao: randomBytes(8).toString('hex'), url, chave: preparo.chave, codigo: r.codigo || 1, pasta: { id: preparo.pasta, nome: r.pasta } });
    return status();
  });
  /** Esquece a conexão neste computador. O que já está no Drive continua lá. */
  function desconectar() { const { pc, aparelho: id } = ler(); gravar({ pc, aparelho: id }); registro.limpar(); comuns.limpar(); return status(); }

  // ---------- envio ----------
  /** Documento excluído no app: sai do Drive no próximo envio, depois que os dados sem ele estiverem gravados. */
  function excluir(chave) { const c = ler(); if (c.url) gravar({ ...c, excluidos: [...new Set([...(c.excluidos || []), chave])] }); }
  const aExcluir = (dados) => { const usados = new Set(lista(dados).map(d => d.chave)); return (ler().excluidos || []).filter(k => !usados.has(k)); };
  const ehMinha = (x, c) => x.pc ? x.pc === c.pc : x.nome.endsWith(`-${c.pc}.json`);
  /**
   * Uma chamada só para a cópia dos dados e o registro. `resumo` é a tabela com a situação de cada imóvel.
   * `progresso` recebe a parte já enviada, de 0 a 1.
   * `conferir` (só ao abrir o app, para não atrasar cada salvamento): olha se tudo ainda está na pasta e salva de novo o que a pessoa apagou lá.
   */
  const enviar = (dados, forcar = false, resumo = null, conferir = false, progresso = () => {}) => emFila(async () => {
    const c = ler();
    if (!c.url) return { ok: false, desconectado: true };
    if (vazio(dados) && !c.ultimoEnvio && !c.ligado) return { ok: true, vazio: true }; // computador novo: primeiro restaurar, não enviar dados vazios
    if (!c.aparelho) { c.aparelho = randomBytes(6).toString('hex'); gravar(c); }
    const eu = await aparelho(), notar = () => { if (eu) aparelhos = juntarAparelhos(aparelhos, [{ ...eu, id: c.aparelho, visto: new Date().toISOString() }]); };
    let aparelhos = conferirAparelhos(c.aparelhos); delete dados.aparelhos;
    const naLista = aparelhos.find(x => x.id === c.aparelho);
    // só ao abrir, e no máximo uma vez por hora, a lista de aparelhos é motivo para gravar no Drive sem outra alteração
    const avisar = !!c.tirou || (conferir && !!eu && (!naLista || naLista.nome !== eu.nome || naLista.versao !== eu.versao || Date.now() - Date.parse(naLista.visto) > UMA_HORA));
    const { mesclar, essencia, paraEnviar, canonico } = await import('../renderer/sincronia.mjs');
    const lotes = registro.preparar(dados), versao = dados.sinc || (c.ligado ? 'nenhuma' : 'antiga'); // o que mudou aqui, antes de juntar com o que veio de fora
    let atual = dados, rev = versao, juntou = false, enviados = new Set(c.enviados), codigoLa = c.codigo || 1, hashLa = c.hash;
    const medir = () => {
      const texto = paraEnviar(atual), hash = createHash('sha256').update(texto).digest('hex');
      const docs = lista(atual).map(d => ({ ...d, bytes: tamanho(d.caminho) })).filter(d => d.bytes >= 0), cabem = docs.filter(d => d.bytes <= limite);
      // a mesma organização do computador: pasta com o nome do imóvel e arquivo com o nome original
      const lugares = cabem.filter(d => d.local).map(d => ({ chave: d.chave, pasta: d.local.split('/')[0], nome: d.local.split('/')[1] }));
      const arrumado = createHash('sha256').update(JSON.stringify(lugares)).digest('hex'), pastas = codigoLa >= 3;
      const igual = !forcar && !(codigoLa >= 5 && aExcluir(atual).length) && !lotes.length && hashLa === hash && (!pastas || c.arrumado === arrumado) && cabem.every(d => enviados.has(d.chave));
      return { texto, hash, cabem, grandes: docs.filter(d => d.bytes > limite).map(d => d.nome), lugares, arrumado, pastas, igual };
    };
    /** Outro aparelho gravou no Drive: junta as alterações dele com as daqui e traz os documentos dele. */
    const receber = async (novo, noDrive) => {
      let deles; try { deles = JSON.parse(novo.texto); } catch { /* tratado abaixo */ }
      if (!Array.isArray(deles?.imoveis)) throw new Error('O arquivo de dados no Google Drive está danificado. Abra o histórico de versões dele no Drive e volte à versão anterior');
      aparelhos = juntarAparelhos(aparelhos, deles.aparelhos); delete deles.aparelhos;
      if (ler().tentativas?.includes(novo.rev)) { rev = atual.sinc = novo.rev; comuns.guardar(rev, deles, [versao]); return; } // foi este computador que gravou; só a resposta tinha se perdido
      const antes = atual;
      atual = mesclar(comuns.ler()[rev], antes, deles);
      const igualAoDaqui = ({ sinc, ...d }) => canonico(d);
      if (igualAoDaqui(atual) === igualAoDaqui(antes)) { atual = antes; rev = atual.sinc = novo.rev; comuns.guardar(rev, deles, [versao]); return; } // o outro só avisou que está sincronizando
      const ficou = new Set(lista(atual).map(d => d.chave));
      await aoSair(lista(antes).filter(d => !ficou.has(d.chave)).map(d => d.chave));
      const faltam = baixarTudo ? lista(atual).filter(d => !fs.existsSync(d.caminho)) : []; // o celular baixa cada documento só quando a pessoa abre
      if (faltam.length) {
        noDrive ||= (await pedir(c, 'documentos')).documentos;
        await trazer(c, faltam, noDrive);
        noDrive.forEach(d => enviados.add(d.chave));
      }
      organizar(atual);
      registro.assumir(atual);
      rev = atual.sinc = novo.rev; juntou = true;
      comuns.guardar(rev, deles, [versao]);
      if (essencia(atual) === essencia(deles)) hashLa = createHash('sha256').update(paraEnviar(atual)).digest('hex'); // só recebeu: não há o que devolver
    };
    const volta = () => juntou ? { dados: atual, mudou: essencia(atual) !== essencia(dados) } : rev !== versao ? { rev } : {}; // o que a tela precisa guardar
    let m = medir();
    if (m.igual && !conferir) return { ok: true, igual: true };
    const soConferia = m.igual;
    try {
      let repostos = 0;
      if (forcar || conferir || !c.enviados) { // confere no Drive o que já está lá
        const r = await pedir(c, 'documentos', { copias: m.igual, pc: c.pc, rev }), la = new Set(r.documentos.map(d => d.chave));
        codigoLa = r.codigo || codigoLa;
        repostos = m.cabem.filter(d => enviados.has(d.chave) && !la.has(d.chave)).length;
        enviados = la;
        if (r.novo) {
          const antes = new Set(lista(dados).map(d => d.chave));
          await receber(r.novo, r.documentos);
          if (juntou) repostos = lista(atual).filter(d => antes.has(d.chave) && !la.has(d.chave) && c.enviados?.includes(d.chave)).length;
          m = medir();
        }
        const semDados = m.igual && !(r.copias || (await pedir(c, 'copias')).copias).some(x => ehMinha(x, c));
        if (m.igual && !repostos && !semDados && !avisar) {
          if (!juntou) { anotar(c.sessao, { aparelhos }); return { ok: true, igual: true, ...volta() }; }
          anotar(c.sessao, { aparelhos, codigo: codigoLa, hash: m.hash, arrumado: m.arrumado, enviados: [...enviados], ultimoEnvio: new Date().toISOString(), ultimoErro: null });
          return { ok: true, ...volta() };
        }
        if (semDados) repostos++;
      }
      let r;
      for (let vez = 0; ; vez++) {
        // documentos primeiro: a cópia dos dados nunca cita um documento que ainda não subiu
        const { lugares, pastas } = m, faltam = m.cabem.filter(d => !enviados.has(d.chave)), total = faltam.reduce((s, d) => s + d.bytes + PESO, 2 * PESO);
        let feito = 0;
        progresso(0);
        const montar = async (d) => {
          const l = pastas && lugares.find(x => x.chave === d.chave);
          return { documento: d.chave, ...(l ? { pasta: l.pasta, nome: l.nome } : { nome: nomeNoDrive(d.nome, d.chave.split('/')[1]) }), b64: (await fs.promises.readFile(d.caminho)).toString('base64') };
        };
        const mandar = async (lote) => {
          const docs = await Promise.all(lote.map(montar));
          await (codigoLa >= 6 ? pedir(c, 'lote', { documentos: docs }) : pedir(c, 'documento', docs[0]));
          for (const d of lote) { enviados.add(d.chave); feito += d.bytes + PESO; }
          anotar(c.sessao, { enviados: [...enviados] });
          progresso(feito / total);
        };
        await emParalelo(emLotes(faltam, codigoLa >= 6), codigoLa >= 6 ? 3 : 2, mandar);
        const nova = randomBytes(8).toString('hex');
        if (!juntou) anotar(c.sessao, { tentativas: [...(ler().tentativas || []), nova].slice(-20) });
        notar();
        r = await pedir(c, 'dados', { dia: hoje(), pc: c.pc, imoveis: atual.imoveis?.length || 0, texto: JSON.stringify({ ...JSON.parse(m.texto), aparelhos }, null, 2), base: rev, rev: nova, registro: { lotes, resumo: juntou ? null : resumo, quando: criarRegistro.serial() } });
        if (!r.conflito) { if (r.codigo >= 7) { rev = atual.sinc = nova; comuns.guardar(nova, JSON.parse(m.texto), [versao]); anotar(c.sessao, { tentativas: [] }); } break; }
        if (vez >= 4) throw new Error('Outro aparelho está salvando ao mesmo tempo. O app tenta de novo na próxima alteração');
        codigoLa = r.codigo || codigoLa;
        await receber(r.conflito);
        m = medir();
      }
      const { lugares, arrumado } = m;
      if (r.registro) registro.confirmar(lotes);
      if (r.codigo >= 3 && lugares.length && (forcar || c.arrumado !== arrumado)) {
        for (let i = 0; i < 100 && (await pedir(c, 'arrumar', { documentos: lugares })).falta; i++);
      }
      const fora = r.codigo >= 5 ? aExcluir(atual) : []; // com o código antigo, espera a pessoa trocar
      if (fora.length) {
        await pedir(c, 'apagar', { documentos: fora });
        fora.forEach(k => enviados.delete(k));
        anotar(c.sessao, { excluidos: (ler().excluidos || []).filter(k => !fora.includes(k)) });
      }
      const registroErro = !r.registroErro ? null : /permiss/i.test(r.registroErro) ? 'falta autorizar o Google Planilhas' : r.registroErro;
      // juntou: o resumo da planilha ainda é o de antes; sem o hash, a tela manda de novo com o resumo certo
      anotar(c.sessao, { aparelhos, tirou: false, codigo: r.codigo || 1, registro: /^[\w-]{10,100}$/.test(r.registro?.id || '') ? r.registro.id : c.registro, registroErro, hash: juntou ? null : m.hash, arrumado: r.codigo >= 3 ? arrumado : null, enviados: [...enviados], grandes: m.grandes, ultimoEnvio: new Date().toISOString(), ultimoErro: null });
      return { ok: true, ...(repostos ? { repostos } : {}), ...volta() };
    } catch (e) {
      if (soConferia && e.semRede) return { ok: true, igual: true }; // era só uma conferência, e o que havia para salvar já foi salvo
      anotar(c.sessao, { ultimoErro: e.message, enviados: null }); // sem saber até onde foi, a próxima tentativa confere no Drive
      return { ok: false, erro: e.message, ...volta() };
    }
  });

  // ---------- celular ----------
  /** Tira um aparelho antigo da lista. Não corta o acesso dele: quem faz isso é refazer a conexão. */
  const tirar = (id) => emFila(async () => {
    const c = ler(), agora = new Date().toISOString();
    if (c.url && id !== c.aparelho) gravar({ ...c, tirou: true, aparelhos: conferirAparelhos(c.aparelhos).map(x => x.id === id ? { ...x, fora: agora } : x) });
    return status();
  });
  /** Código que liga um celular à mesma pasta e aos mesmos dados. É uma senha: só sai daqui quando a pessoa pede. */
  function ligacao() {
    const c = ler();
    if (!c.url) throw new Error('Conecte primeiro uma pasta do Google Drive');
    if ((c.codigo || 1) < 7) throw new Error('Atualize antes o código do Google, pelos passos do aviso em Configurações');
    if (!c.ultimoEnvio) throw new Error('Salve primeiro os dados no Drive');
    return 'DCC1.' + Buffer.from(JSON.stringify({ u: c.url, k: c.chave, p: c.pc, n: c.pasta?.nome || '' })).toString('base64url');
  }

  /** No celular: entra na pasta e nos dados do computador com o código que ele mostrou. */
  const entrar = (texto) => emFila(async () => {
    const t = String(texto || '').trim(); let x = null;
    try { x = JSON.parse(Buffer.from(t.replace(/^DCC1\./, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch { /* recusado abaixo */ }
    if (!t.startsWith('DCC1.') || !urlAceita(x?.u) || !/^[a-f0-9]{48}$/.test(x.k) || !/^[a-f0-9]{12}$/.test(x.p)) throw new Error('Este não é o código do app. No computador, abra Configurações e clique em "Ligar um celular"');
    const r = await pedir({ url: x.u, chave: x.k }, 'testar');
    if ((r.codigo || 1) < 7) throw new Error('No computador, atualize antes o código do Google');
    registro.limpar(); comuns.limpar(); registro.assumir({});
    gravar({ pc: x.p, aparelho: ler().aparelho, sessao: randomBytes(8).toString('hex'), url: x.u, chave: x.k, codigo: r.codigo, pasta: { id: '', nome: String(r.pasta || '') }, ligado: true });
    return status();
  });
  /** Um documento que está no Drive e ainda não neste aparelho. */
  const buscar = (chave) => emFila(async () => {
    const c = ler(); if (!c.url) throw new Error('Este documento não está neste celular');
    const d = (await pedir(c, 'documentos')).documentos.find(x => x.chave === chave);
    if (!d) throw new Error('Este documento ainda não chegou ao Google Drive');
    return baixar(c, d.id);
  });

  // ---------- restauração ----------
  /** Cópias que estão na pasta, de qualquer computador, da mais nova para a mais antiga. */
  const copias = () => emFila(async () => {
    const c = ler();
    return (await pedir(c, 'copias')).copias.sort((a, b) => b.quando.localeCompare(a.quando))
      .map(x => ({ id: x.id, quando: x.quando, imoveis: x.imoveis, estePC: ehMinha(x, c) }));
  });
  async function baixar(c, id) {
    const partes = [];
    for (let de = 0, total = 1; de < total;) {
      const r = await pedir(c, 'baixar', { id, de }), parte = Buffer.from(r.b64, 'base64');
      if (!parte.length && r.total > de) throw new Error('O Google devolveu o arquivo incompleto');
      partes.push(parte); de += parte.length; total = r.total;
    }
    return Buffer.concat(partes);
  }
  /** Baixa documentos que estão no Drive e não estão aqui. Devolve quantos não foram achados. */
  async function trazer(c, faltam, documentos) {
    const noDrive = new Map(documentos.map(d => [d.chave, d.id])); let naoAchados = 0;
    for (const d of faltam) {
      if (!noDrive.has(d.chave)) { naoAchados++; continue; }
      const corpo = await baixar(c, noDrive.get(d.chave));
      fs.mkdirSync(path.dirname(d.caminho), { recursive: true });
      fs.writeFileSync(d.caminho + '.tmp', corpo);
      fs.renameSync(d.caminho + '.tmp', d.caminho);
    }
    return naoAchados;
  }
  /** Baixa uma cópia e os documentos que faltam neste computador. Quem chama decide quando gravar os dados. */
  const restaurar = (id) => emFila(async () => {
    const c = ler();
    let dados; try { dados = JSON.parse((await baixar(c, String(id))).toString('utf8')); } catch (e) { throw e instanceof SyntaxError ? new Error('Este arquivo não parece uma cópia do app') : e; }
    if (!Array.isArray(dados?.imoveis)) throw new Error('Este arquivo não parece uma cópia do app');
    delete dados.aparelhos;
    const faltam = lista(dados).filter(d => !fs.existsSync(d.caminho));
    const naoAchados = faltam.length ? await trazer(c, faltam, (await pedir(c, 'documentos')).documentos) : 0;
    return { dados, documentos: faltam.length - naoAchados, naoAchados };
  });

  return { status, script, scriptAtual, avisarTroca: registro.avisar, conectar, desconectar, excluir, enviar, ligacao, tirar, entrar, buscar, copias, restaurar };
};
module.exports.idDaPasta = idDaPasta;
