// Documentos em disco: anexos/<nome do imóvel>/<nome original>.
// Nos dados, cada documento continua com um código que nunca muda (`arquivo`); o lugar em disco fica em `local`
// e acompanha o nome do imóvel. `hash` reconhece o documento mesmo que o arquivo mude de nome.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

// Só documentos e imagens: o app nunca copia nem abre executáveis.
const EXTENSOES = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'heic', 'doc', 'docx', 'xls', 'xlsx', 'odt', 'ods', 'csv', 'txt', 'xml'];
const ext = (n) => path.extname(n).toLowerCase();
const existe = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const hashDe = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/** Texto digitado pela pessoa como nome de pasta ou arquivo aceito pelo Windows. */
function nomeSeguro(texto, reserva, max) {
  const n = String(texto || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, max).replace(/[. ]+$/, '');
  if (!n || /^\.+$/.test(n)) return reserva;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `_${n}` : n;
}
/** Nome original, sempre com a extensão com que o documento foi aceito. */
function partesDoNome(a) {
  const e = path.extname(a.arquivo), nome = String(a.nome || '');
  return [nomeSeguro(ext(nome) === e.toLowerCase() ? nome.slice(0, -e.length) : nome, 'documento', 120), ext(nome) === e.toLowerCase() ? nome.slice(-e.length) : e];
}
/** "x", "x (2)", "x (3)"… até achar um livre. */
function livre(base, e, ocupado) { for (let n = 1; ; n++) { const nome = `${base}${n > 1 ? ` (${n})` : ''}${e}`; if (!ocupado(nome)) return nome; } }
/** O nome atual já é o desejado, com ou sem o número de desempate? */
function serve(atual, base, e) {
  const a = atual.toLowerCase(), b = base.toLowerCase(), f = e.toLowerCase();
  return a.startsWith(b) && a.endsWith(f) && /^( \(\d+\))?$/.test(a.slice(b.length, a.length - f.length));
}

module.exports = function criarAnexos(dir) {
  const locais = new Map(); // chave → { local, hash }, só do que está neste computador
  const conferidos = new Set();
  const noDisco = (local) => path.join(dir, ...local.split('/'));
  const chave = (p, a) => `${p.id}/${a.arquivo}`;

  /** Lugar provisório, pelo código. Valida o que vem dos dados, que podem ter sido importados. */
  function porCodigo(imovelId, arquivo) {
    if (!/^[a-z0-9]+$/i.test(imovelId) || !/^[a-f0-9-]+\.[a-z0-9]+$/i.test(arquivo) || !EXTENSOES.includes(ext(arquivo).slice(1))) throw new Error('Tipo de arquivo não permitido');
    return path.join(dir, imovelId, arquivo);
  }
  const localValido = (local, arquivo) => typeof local === 'string' && ext(local) === ext(arquivo) && local.split('/').length === 2 && local.split('/').every(x => x && nomeSeguro(x, '', 200) === x);
  /** Onde o documento está; se ainda não estiver aqui, onde ele deve ser colocado antes de organizar(). */
  function caminho(imovelId, arquivo) {
    const provisorio = porCodigo(imovelId, arquivo), l = locais.get(`${imovelId}/${arquivo}`);
    return l && existe(noDisco(l.local)) ? noDisco(l.local) : provisorio;
  }
  const validos = (dados) => (dados.imoveis || []).map(p => [p, (p.anexos || []).filter(a => { try { porCodigo(String(p.id), String(a.arquivo)); return true; } catch { return false; } })]);

  /** Ao abrir: vale o que está anotado no arquivo de dados deste computador. */
  function semear(dados) {
    locais.clear();
    for (const [p, docs] of validos(dados)) for (const a of docs) if (localValido(a.local, a.arquivo)) locais.set(chave(p, a), { local: a.local, hash: a.hash });
  }

  /** Põe cada documento na pasta do imóvel, com o nome original, e anota o lugar nos dados. Devolve se algo mudou. */
  function organizar(dados) {
    const antes = JSON.stringify(validos(dados).map(([, d]) => d.map(a => [a.local, a.hash])));
    const lista = validos(dados).filter(([, docs]) => docs.length), pastas = new Map(), vazias = new Set();
    const usadas = new Set(), usados = new Set();
    // quem já está no lugar certo fica; só depois os outros escolhem
    for (const [p, docs] of lista) {
      const atual = docs.map(a => locais.get(chave(p, a))?.local.split('/')[0]).find(x => x && serve(x, nomeSeguro(p.nome, 'Imóvel sem nome', 80), '') && !usadas.has(x.toLowerCase()));
      if (atual) { usadas.add(atual.toLowerCase()); pastas.set(p, atual); }
    }
    for (const [p, docs] of lista) {
      for (const a of docs) { const l = locais.get(chave(p, a)); if (l) usados.add(l.local.toLowerCase()); }
      if (pastas.has(p)) continue;
      const nome = livre(nomeSeguro(p.nome, 'Imóvel sem nome', 80), '', (n) => usadas.has(n.toLowerCase()));
      usadas.add(nome.toLowerCase()); pastas.set(p, nome);
    }
    for (const [p, docs] of lista) for (const a of docs) {
      const k = chave(p, a), l = locais.get(k), pasta = pastas.get(p), [base, e] = partesDoNome(a), provisorio = porCodigo(p.id, a.arquivo);
      const origem = l && existe(noDisco(l.local)) ? noDisco(l.local) : existe(provisorio) ? provisorio : null;
      if (!origem) {
        // o app fechou entre mover o arquivo e gravar os dados: reconhece o documento pelo conteúdo
        const alvo = `${pasta}/${base}${e}`, hash = l?.hash || a.hash;
        if (hash && !usados.has(alvo.toLowerCase()) && existe(noDisco(alvo)) && hashDe(noDisco(alvo)) === hash) { usados.add(alvo.toLowerCase()); locais.set(k, { local: alvo, hash }); }
      } else {
        let hash = l?.hash || a.hash;
        try { hash ||= hashDe(origem); } catch { /* aberto em outro programa: fica para a próxima vez */ }
        let local = l && origem !== provisorio ? l.local : null;
        if (l && !local) usados.delete(l.local.toLowerCase()); // o arquivo sumiu e foi trazido de novo: o nome dele está livre
        const [d, n] = local ? local.split('/') : [];
        if (d !== pasta || !serve(n, base, e)) {
          const novo = `${pasta}/${livre(base, e, (x) => usados.has(`${pasta}/${x}`.toLowerCase()) || fs.existsSync(noDisco(`${pasta}/${x}`)))}`;
          try {
            fs.mkdirSync(path.dirname(noDisco(novo)), { recursive: true });
            fs.renameSync(origem, noDisco(novo));
            vazias.add(path.dirname(origem)); usados.add(novo.toLowerCase()); local = novo;
          } catch { /* aberto em outro programa: continua onde está e tenta de novo no próximo salvamento */ }
        }
        if (local) locais.set(k, { local, hash });
      }
      const f = locais.get(k);
      if (f) { a.local = f.local; if (f.hash) a.hash = f.hash; } else delete a.local; // veio de outro computador e não está aqui
    }
    for (const v of vazias) limparVazia(v);
    return antes !== JSON.stringify(validos(dados).map(([, d]) => d.map(a => [a.local, a.hash])));
  }
  const limparVazia = (pasta) => { if (path.dirname(pasta) === path.normalize(dir)) try { fs.rmdirSync(pasta); } catch { /* tem outros arquivos: fica */ } };
  function esquecer(imovelId, arquivo) { const l = locais.get(`${imovelId}/${arquivo}`); locais.delete(`${imovelId}/${arquivo}`); if (l) limparVazia(path.dirname(noDisco(l.local))); }

  /** Onde o documento está e o conteúdo dele, para achar a cópia no backup depois que o original for excluído. */
  function marca(imovelId, arquivo) {
    const l = locais.get(`${imovelId}/${arquivo}`); if (!l) return null;
    try { return { local: l.local, hash: l.hash || hashDe(caminho(imovelId, arquivo)) }; } catch { return null; }
  }
  /** Cópias, na pasta de backup, dos documentos excluídos no app. Só entra o arquivo com o mesmo nome e o mesmo conteúdo. */
  function noBackup(destino, excluidos, dados) {
    const usados = new Set(lista(dados).map(d => d.local?.toLowerCase()));
    return excluidos.filter(x => !usados.has(x.local.toLowerCase())).map(x => [path.join(destino, ...x.local.split('/')), x.hash]).filter(([p, h]) => { try { return existe(p) && hashDe(p) === h; } catch { return false; } }).map(([p]) => p);
  }

  const lista = (dados) => validos(dados).flatMap(([p, docs]) => docs.map(a => ({ chave: chave(p, a), arquivo: a.arquivo, caminho: caminho(p.id, a.arquivo), nome: String(a.nome || a.arquivo), local: localValido(a.local, a.arquivo) ? a.local : null, tamanho: a.tamanho, hash: a.hash })));

  /** Mesma organização numa pasta de backup: copia o que falta e renomeia o que já estava lá. Quem apaga é só noBackup(). */
  function copiarPara(destino, dados, lerAnterior = () => null) {
    let anterior;
    const igual = (p, d) => {
      let s, o; try { s = fs.statSync(p); o = fs.statSync(d.caminho); } catch { return false; }
      const marca = `${p}|${s.mtimeMs}|${o.mtimeMs}|${s.size}`;
      if (s.size !== o.size) return false;
      if (!conferidos.has(marca)) { if (hashDe(p) !== hashDe(d.caminho)) return false; conferidos.add(marca); }
      return true;
    };
    for (const d of lista(dados)) {
      if (!d.local || !existe(d.caminho)) continue;
      const alvo = path.join(destino, ...d.local.split('/'));
      if (igual(alvo, d)) continue;
      if (anterior === undefined) anterior = new Map(validos(lerAnterior() || {}).flatMap(([p, docs]) => docs.filter(a => localValido(a.local, a.arquivo)).map(a => [chave(p, a), a.local])));
      fs.mkdirSync(path.dirname(alvo), { recursive: true });
      // outro documento com este nome (uma versão antiga, por exemplo): sai do caminho, mas fica guardado
      if (fs.existsSync(alvo)) { const e = path.extname(alvo); fs.renameSync(alvo, path.join(path.dirname(alvo), livre(path.basename(alvo, e), e, (n) => fs.existsSync(path.join(path.dirname(alvo), n))))); }
      const velho = [d.chave, anterior.get(d.chave)].filter(Boolean).map(x => path.join(destino, ...x.split('/'))).find(p => igual(p, d));
      if (velho) {
        try { fs.renameSync(velho, alvo); try { fs.rmdirSync(path.dirname(velho)); } catch { /* ainda tem arquivos */ } continue; } catch { /* em uso: copia */ }
      }
      fs.copyFileSync(d.caminho, alvo + '.tmp');
      fs.renameSync(alvo + '.tmp', alvo);
    }
  }

  return { porCodigo, caminho, semear, organizar, esquecer, lista, copiarPara, marca, noBackup };
};
Object.assign(module.exports, { EXTENSOES, nomeSeguro, hashDe });
