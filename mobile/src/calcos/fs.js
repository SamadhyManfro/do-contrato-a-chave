// Faz o papel do "fs" do Node para o drive.js e o registro.js, que gravam poucos textos pequenos:
// ficam na memória e vão para o aparelho em seguida, um de cada vez. A conexão com o Google vai para o cofre do sistema.
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { Buffer } from 'buffer';

const PASTA = { directory: Directory.Data };
const textos = new Map();
export const tamanhos = new Map(); // documentos que estão neste aparelho: "anexos/imovel/arquivo" → bytes
const falta = (p) => Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' });
let fila = Promise.resolve(), erro = null;
const depois = (fn) => { fila = fila.then(fn).catch(e => { erro = e; }); return fila; };
/** Espera chegar ao aparelho tudo que foi gravado até aqui. */
export async function descarregar() { await fila; if (erro) { const e = erro; erro = null; throw e; } }

const COFRE = 'drive.dat';
/** Grava num arquivo ao lado e só depois troca: se o celular desligar no meio, a versão anterior continua inteira. */
export async function gravarTexto(nome, texto) {
  await Filesystem.writeFile({ ...PASTA, path: nome + '.novo', data: texto, encoding: Encoding.UTF8, recursive: true });
  await Filesystem.deleteFile({ ...PASTA, path: nome }).catch(() => {});
  await Filesystem.rename({ from: nome + '.novo', to: nome, directory: Directory.Data, toDirectory: Directory.Data });
}
const existe = (path) => Filesystem.stat({ ...PASTA, path }).then(() => true, () => false);
/** O texto inteiro, ou null se nunca foi gravado. Se o arquivo existe mas não abre, é erro. `serve` recusa o que veio cortado. */
export async function lerTexto(nome, serve = () => true) {
  let achou = false;
  for (const p of [nome, nome + '.novo']) {
    if (!await existe(p)) continue;
    achou = true;
    const t = (await Filesystem.readFile({ ...PASTA, path: p, encoding: Encoding.UTF8 })).data;
    if (serve(t)) return t;
  }
  if (achou) throw new Error('arquivo danificado');
  return null;
}
export async function abrir() {
  const json = (t) => { try { JSON.parse(t); return true; } catch { return false; } };
  const conexao = await SecureStorage.get(COFRE).catch(() => null);
  if (typeof conexao === 'string') textos.set(COFRE, conexao);
  for (const n of ['registro.json', 'sincronia.dat']) { const t = await lerTexto(n, json).catch(() => null); if (t) textos.set(n, t); }
  const pastas = await Filesystem.readdir({ ...PASTA, path: 'anexos' }).then(r => r.files, () => []);
  for (const p of pastas) for (const a of await Filesystem.readdir({ ...PASTA, path: `anexos/${p.name}` }).then(r => r.files, () => [])) if (!a.name.endsWith('.novo')) tamanhos.set(`anexos/${p.name}/${a.name}`, a.size);
}

const guardar = (nome) => depois(async () => {
  const t = textos.get(nome);
  if (nome === COFRE) return t == null ? SecureStorage.remove(COFRE) : SecureStorage.set(COFRE, t);
  if (t == null) { for (const p of [nome, nome + '.novo']) await Filesystem.deleteFile({ ...PASTA, path: p }).catch(() => {}); } else await gravarTexto(nome, t);
});
export function readFileSync(p) { if (!textos.has(p)) throw falta(p); return textos.get(p); }
export function writeFileSync(p, t) { textos.set(p, String(t)); if (!p.endsWith('.tmp')) guardar(p); }
export function renameSync(a, b) { textos.set(b, readFileSync(a)); textos.delete(a); guardar(b); }
export function rmSync(p) { if (textos.delete(p)) guardar(p); }
export const mkdirSync = () => {};
export const existsSync = (p) => textos.has(p) || tamanhos.has(p);
export function statSync(p) { if (!tamanhos.has(p)) throw falta(p); return { size: tamanhos.get(p) }; }
export const promises = { readFile: async (path) => Buffer.from((await Filesystem.readFile({ ...PASTA, path })).data, 'base64') };

export async function gravarDocumento(caminho, b64, bytes) {
  await Filesystem.writeFile({ ...PASTA, path: caminho, data: b64, recursive: true });
  tamanhos.set(caminho, bytes);
}
export async function apagarDocumento(caminho) { await Filesystem.deleteFile({ ...PASTA, path: caminho }).catch(() => {}); tamanhos.delete(caminho); }
export const endereco = async (path) => (await Filesystem.getUri({ ...PASTA, path })).uri;
export default { readFileSync, writeFileSync, renameSync, rmSync, mkdirSync, existsSync, statSync, promises };
