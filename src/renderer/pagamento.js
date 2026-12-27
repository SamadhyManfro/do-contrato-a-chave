// Lê códigos de pagamento: linha digitável e código de barras do boleto, e Pix copia e cola. Só lê e confere; não paga nada.
import { addDias, diasEntre } from './engine.js';

const mod10 = (s) => { let t = 0, m = 2; for (const c of [...s].reverse()) { const v = c * m; t += v > 9 ? v - 9 : v; m = 3 - m; } return (10 - t % 10) % 10; };
const resto11 = (s) => { let t = 0, m = 2; for (const c of [...s].reverse()) { t += c * m; m = m === 9 ? 2 : m + 1; } return t % 11; };
const dvBoleto = (s) => { const d = 11 - resto11(s); return d > 9 ? 1 : d; };
const dvConta = (s) => { const r = resto11(s); return r < 2 ? 0 : 11 - r; };

/** O fator de 4 algarismos conta dias desde 07/10/1997 e recomeçou em 1000 em 22/02/2025: vale a data mais perto da esperada. */
function vencimentoDoFator(fator, perto) {
  if (fator < 1000) return null;
  const antiga = addDias('1997-10-07', fator), nova = addDias('2025-02-22', fator - 1000);
  return Math.abs(diasEntre(perto, antiga)) < Math.abs(diasEntre(perto, nova)) ? antiga : nova;
}
function boletoDeBarras(b, perto) {
  if (dvBoleto(b.slice(0, 4) + b.slice(5)) !== Number(b[4])) return null;
  const campos = [b.slice(0, 4) + b.slice(19, 24), b.slice(24, 34), b.slice(34, 44)].map(c => c + mod10(c));
  return { tipo: 'boleto', codigo: campos.join('') + b[4] + b.slice(5, 19), valor: Number(b.slice(9, 19)) / 100 || null, vencimento: vencimentoDoFator(Number(b.slice(5, 9)), perto) };
}
/** Contas (condomínio, luz, IPTU): começam com 8. */
function contaDeBarras(b) {
  const dv = '67'.includes(b[2]) ? mod10 : '89'.includes(b[2]) ? dvConta : null;
  if (!dv || dv(b.slice(0, 3) + b.slice(4)) !== Number(b[3])) return null;
  return { tipo: 'conta', codigo: [0, 11, 22, 33].map(i => b.slice(i, i + 11)).map(c => c + dv(c)).join(''), valor: '68'.includes(b[2]) ? Number(b.slice(4, 15)) / 100 || null : null, vencimento: null };
}

function crc16(texto) {
  let r = 0xFFFF;
  for (const byte of new TextEncoder().encode(texto)) { r ^= byte << 8; for (let i = 0; i < 8; i++) r = r & 0x8000 ? (r << 1) ^ 0x1021 : r << 1; r &= 0xFFFF; }
  return r.toString(16).toUpperCase().padStart(4, '0');
}
function lerPix(t) {
  if (crc16(t.slice(0, -4)) !== t.slice(-4).toUpperCase() || t.slice(-8, -4) !== '6304') return null;
  const campos = (s) => { const r = {}; for (let i = 0; i + 4 <= s.length;) { const n = Number(s.slice(i + 2, i + 4)); if (!Number.isInteger(n)) return r; r[s.slice(i, i + 2)] = s.slice(i + 4, i + 4 + n); i += 4 + n; } return r; };
  const c = campos(t), conta = Object.keys(c).filter(k => k >= '26' && k <= '51').map(k => campos(c[k])).find(x => /^br\.gov\.bcb\.pix$/i.test(x['00'] || ''));
  return conta ? { tipo: 'pix', codigo: t, valor: Number(c['54']) || null, vencimento: null, nome: c['59'] || '' } : null;
}

/** Aceita o que a pessoa colou ou o que a câmera leu. Devolve null se não for um código válido. */
export function lerCodigo(texto, perto) {
  const t = String(texto || '').trim();
  if (/^000201/.test(t)) return lerPix(t);
  if (/[^\d\s.\-]/.test(t)) return null;
  const d = t.replace(/\D/g, '');
  if (d.length === 44) return d[0] === '8' ? contaDeBarras(d) : boletoDeBarras(d, perto);
  if (d.length === 48 && d[0] === '8') { const c = contaDeBarras([0, 12, 24, 36].map(i => d.slice(i, i + 11)).join('')); return c?.codigo === d ? c : null; }
  if (d.length === 47) { const b = boletoDeBarras(d.slice(0, 4) + d.slice(32, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31), perto); return b?.codigo === d ? b : null; }
  return null;
}
/** Como a linha digitável aparece no papel. */
export function formatarCodigo({ tipo, codigo: c }) {
  if (tipo === 'boleto') return `${c.slice(0, 5)}.${c.slice(5, 10)} ${c.slice(10, 15)}.${c.slice(15, 21)} ${c.slice(21, 26)}.${c.slice(26, 32)} ${c[32]} ${c.slice(33)}`;
  if (tipo === 'conta') return [0, 12, 24, 36].map(i => `${c.slice(i, i + 11)}-${c[i + 11]}`).join(' ');
  return c.length > 60 ? `${c.slice(0, 56)}…` : c;
}
export const NOME_CODIGO = { boleto: 'Boleto', conta: 'Conta', pix: 'Pix copia e cola' };
