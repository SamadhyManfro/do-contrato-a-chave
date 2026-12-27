/**
 * Sincronização entre o computador e o celular, sem telas nem rede: só a conta de juntar as alterações.
 * Compara o que cada um mudou desde a última versão em comum. Regras:
 *  - alterações em lugares diferentes ficam as duas;
 *  - no mesmo campo, vale a de quem está juntando (a mais recente a chegar);
 *  - apagar perde para alterar: na dúvida, nada some.
 */

// escolhas de cada aparelho: não passam para o outro
const SO_DAQUI = ['tema', 'backupNuvem', 'pedirBackup', 'atualizacoes', 'movel'];
const PERIGOSA = '__proto__'; // num arquivo adulterado, este nome mexeria no próprio JavaScript do app
const objeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
/** Texto igual para conteúdos iguais, sem depender da ordem dos campos. Campo vazio e campo ausente contam como iguais. */
export const canonico = (v) => JSON.stringify(v, (_k, x) => objeto(x) ? Object.fromEntries(Object.keys(x).sort().filter(k => x[k] !== undefined).map(k => [k, x[k]])) : x) ?? '';
// onde o documento fica guardado é assunto de cada aparelho: não conta como alteração
const semLugar = (d) => ({ ...d, ...(d?.imoveis ? { imoveis: d.imoveis.map(p => p.anexos ? { ...p, anexos: p.anexos.map(({ local, hash, ...a }) => a) } : p) } : {}) });
const igual = (a, b) => a === b || canonico(a) === canonico(b);
const codigo = (x) => objeto(x) && x.id != null ? `id:${x.id}` : canonico(x);

function juntarLista(base, meu, deles) {
  const mapa = (l) => new Map((Array.isArray(l) ? l : []).map(x => [codigo(x), x])), B = mapa(base), M = mapa(meu), D = mapa(deles);
  return [...new Set([...D.keys(), ...M.keys()])].map(k => juntar(B.get(k), M.get(k), D.get(k))).filter(x => x !== undefined);
}
function juntar(base, meu, deles) {
  if (igual(meu, deles)) return meu;
  if (igual(base, meu)) return deles;
  if (igual(base, deles)) return meu;
  if (meu === undefined || deles === undefined) return meu === undefined ? deles : meu;
  if (Array.isArray(meu) && Array.isArray(deles)) return juntarLista(base, meu, deles);
  if (objeto(meu) && objeto(deles)) {
    const b = objeto(base) ? base : {}, r = {};
    for (const k of new Set([...Object.keys(deles), ...Object.keys(meu)])) { if (k === PERIGOSA) continue; const v = juntar(b[k], meu[k], deles[k]); if (v !== undefined) r[k] = v; }
    return r;
  }
  return meu;
}

/** Cada aparelho busca os índices sozinho: vale a busca mais nova, com os valores digitados à mão pelos dois. */
function juntarIndices(base = {}, meu = {}, deles = {}) {
  const r = {};
  for (const k of new Set([...Object.keys(deles), ...Object.keys(meu)])) {
    const m = meu[k], d = deles[k];
    if (!m || !d) { r[k] = m || d; continue; }
    const novo = (d.atualizadoEm || '') > (m.atualizadoEm || '') ? d : m, manuais = juntar(base[k]?.manuais || {}, m.manuais || {}, d.manuais || {});
    const valores = { ...novo.valores };
    for (const x of [m, d]) for (const mes of Object.keys(x.manuais || {})) if (!(mes in manuais) && valores[mes] === x.manuais[mes]) delete valores[mes];
    r[k] = { ...novo, valores: { ...valores, ...manuais }, manuais };
  }
  return r;
}

/** @param base última versão em comum (null na primeira vez)  @param meu dados deste aparelho  @param deles o que está no Drive */
export function mesclar(base, meu, deles) {
  const partes = (d) => { const { indices, settings = {}, sinc, aparelhos, ...resto } = d || {}, comuns = { ...settings }; for (const k of SO_DAQUI) delete comuns[k]; if (comuns.alertas) { comuns.alertas = { ...comuns.alertas }; delete comuns.alertas.ultimaNotificacao; } return { indices, comuns, resto: semLugar(resto) }; };
  const b = partes(base), m = partes(meu), d = partes(deles);
  const r = juntar(base ? b.resto : undefined, m.resto, d.resto), settings = juntar(base ? b.comuns : undefined, m.comuns, d.comuns);
  for (const k of SO_DAQUI) if (meu.settings?.[k] !== undefined) settings[k] = meu.settings[k];
  if (meu.settings?.alertas?.ultimaNotificacao !== undefined) settings.alertas = { ...settings.alertas, ultimaNotificacao: meu.settings.alertas.ultimaNotificacao };
  const lugares = new Map((meu.imoveis || []).flatMap(p => (p.anexos || []).map(a => [`${p.id}/${a.arquivo}`, a])));
  const imoveis = (r.imoveis || []).map(p => p.anexos ? { ...p, anexos: p.anexos.map(a => { const { local, hash } = lugares.get(`${p.id}/${a.arquivo}`) || {}; return { ...a, ...(local ? { local } : {}), ...(hash ? { hash } : {}) }; }) } : p);
  return structuredClone({ ...r, imoveis, remessas: r.remessas || [], settings, indices: juntarIndices(b.indices, m.indices, d.indices), ...(meu.sinc ? { sinc: meu.sinc } : {}) });
}

/** O que importa para os outros aparelhos. Se for igual ao que está no Drive, não há nada para enviar. */
export function essencia(dados) {
  const { indices = {}, settings = {}, sinc, aparelhos, ...resto } = dados, comuns = { ...settings, alertas: { ...settings.alertas } };
  for (const k of SO_DAQUI) delete comuns[k];
  delete comuns.alertas.ultimaNotificacao;
  return canonico({ ...semLugar(resto), settings: comuns, manuais: Object.fromEntries(Object.entries(indices).filter(([, s]) => Object.keys(s?.manuais || {}).length).map(([k, s]) => [k, s.manuais])) });
}
/** O texto que vai para o Drive: sem a marca de versão, que é de cada aparelho, e sem a lista de aparelhos, que o drive.js põe depois. */
export const paraEnviar = ({ sinc, aparelhos, ...d }) => JSON.stringify(d, null, 2);

/** Troca o conteúdo de `alvo` pelo de `novo` sem trocar os objetos: um formulário aberto continua ligado à mesma parcela. */
export function trocarNoLugar(alvo, novo) {
  if (Array.isArray(alvo)) {
    const velhos = new Map(alvo.map(x => [codigo(x), x]));
    alvo.splice(0, alvo.length, ...novo.map(x => { const v = velhos.get(codigo(x)); return objeto(v) && objeto(x) ? trocarNoLugar(v, x) : x; }));
    return alvo;
  }
  for (const k of Object.keys(alvo)) if (!(k in novo)) delete alvo[k];
  for (const [k, v] of Object.entries(novo)) if (k !== PERIGOSA) alvo[k] = (objeto(v) && objeto(alvo[k])) || (Array.isArray(v) && Array.isArray(alvo[k])) ? trocarNoLugar(alvo[k], v) : v;
  return alvo;
}
