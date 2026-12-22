// Ligação com a planilha do Google: envia os dados ao Apps Script que o próprio usuário publicou na planilha dele.
// O endereço e a chave ficam em planilha.json, separados dos dados: não entram nos backups nem no repositório.
const fs = require('fs');
const path = require('path');
const { randomBytes, createHash } = require('crypto');

const URL_OK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;

const CODIGO = 2; // versão do planilha.gs; aumentar quando a planilha precisar do código novo

module.exports = function criarLigacao(pasta, { aceitarLocal = false } = {}) {
  const arquivo = path.join(pasta, 'planilha.json');
  const ler = () => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return {}; } };
  const gravar = (c) => {
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(arquivo + '.tmp', JSON.stringify(c, null, 2));
    fs.renameSync(arquivo + '.tmp', arquivo);
  };
  const status = () => { // a chave nunca vai para a tela
    const { url, link, ultimoEnvio, ultimoErro, codigo } = ler();
    return { conectada: !!url, url: url || '', link: link || '', ultimoEnvio: ultimoEnvio || null, ultimoErro: ultimoErro || null, codigoAntigo: !!url && !!ultimoEnvio && (codigo || 1) < CODIGO };
  };

  function script() {
    const c = ler();
    if (!c.chave) { c.chave = randomBytes(24).toString('hex'); gravar(c); }
    return fs.readFileSync(path.join(__dirname, 'planilha.gs'), 'utf8').replace('__CHAVE__', c.chave);
  }

  function conectar(url) {
    url = String(url || '').trim();
    if (!URL_OK.test(url) && !(aceitarLocal && url.startsWith('http://127.0.0.1:'))) {
      throw new Error(url.includes('docs.google.com') ? 'Este é o link da planilha. Cole o endereço do App da Web, que termina em /exec' : 'O endereço deve começar com https://script.google.com/ e terminar em /exec');
    }
    const c = ler();
    if (!c.chave) throw new Error('Copie primeiro o código e cole no Apps Script');
    gravar({ chave: c.chave, url });
    return status();
  }
  function desconectar() { if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo); return status(); }

  async function enviar(dados, forcar = false) {
    const c = ler();
    if (!c.url) return { ok: false, desconectada: true };
    const hash = createHash('sha256').update(JSON.stringify(dados)).digest('hex');
    if (!forcar && c.hash === hash) return { ok: true, igual: true };
    let r;
    try {
      const res = await fetch(c.url, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ chave: c.chave, dados }), signal: AbortSignal.timeout(180000),
      });
      const texto = await res.text();
      try { r = JSON.parse(texto); } catch {
        r = { ok: false, erro: 'O Google não aceitou o envio. Na implantação, confira se "Quem pode acessar" está como "Qualquer pessoa" e se o endereço termina em /exec.' };
      }
      if (r.erro === 'CHAVE_INVALIDA') r.erro = 'O código da planilha é de outra conexão. Copie o código de novo, cole no Apps Script e publique uma nova versão.';
    } catch (e) {
      r = { ok: false, erro: e.name === 'TimeoutError' ? 'O Google demorou demais para responder' : 'Sem conexão com o Google' };
    }
    const agora = ler();
    if (agora.url !== c.url) return r; // desconectou ou trocou de planilha durante o envio
    if (r.ok) {
      const link = /^https:\/\/docs\.google\.com\/spreadsheets\//.test(r.link || '') ? r.link : agora.link;
      gravar({ ...agora, hash, link, codigo: r.codigo || 1, ultimoEnvio: new Date().toISOString(), ultimoErro: null });
    } else gravar({ ...agora, ultimoErro: r.erro || 'Erro desconhecido' });
    return r;
  }
  return { status, script, conectar, desconectar, enviar };
};
