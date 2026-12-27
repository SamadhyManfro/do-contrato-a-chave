// Faz o papel do "path" do Node para o código compartilhado com o computador. Só caminhos com "/".
export const join = (...p) => p.filter(x => x && x !== '.').join('/').replace(/\/+/g, '/');
export const dirname = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.';
export const extname = (p) => { const n = p.slice(p.lastIndexOf('/') + 1), i = n.lastIndexOf('.'); return i > 0 ? n.slice(i) : ''; };
export const basename = (p, e = '') => { const n = p.slice(p.lastIndexOf('/') + 1); return e && n.endsWith(e) && n !== e ? n.slice(0, -e.length) : n; };
export const normalize = (p) => join(p);
export default { join, dirname, extname, basename, normalize };
