// Leitura do código de barras do boleto (Intercalado 2 de 5, sempre 44 algarismos). Puro: recebe uma linha de brilho da imagem.
// O dígito verificador é conferido depois, em src/renderer/pagamento.js: uma leitura errada não passa.
const PADRAO = Object.fromEntries(['00110', '10001', '01001', '11000', '00101', '10100', '01100', '00011', '10010', '01010'].map((p, i) => [p, i])); // 1 = traço largo
const PARES = 22, FAIXAS = 4 + PARES * 10 + 3;

/** Larguras das faixas escuras e claras, alternadas, começando por uma escura. O corte acompanha a luz do lugar. */
function faixas(v) {
  const n = v.length, janela = Math.max(12, Math.round(n / 24)), soma = new Float64Array(n + 1), out = [];
  for (let i = 0; i < n; i++) soma[i + 1] = soma[i] + v[i];
  let antes = 1, ultima = -1, menor = Infinity, maior = 0;
  for (const x of v) { if (x < menor) menor = x; if (x > maior) maior = x; }
  const folga = Math.max(6, (maior - menor) * 0.1); // o papel em branco tem ruído, que não é traço
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - janela), b = Math.min(n, i + janela + 1), d = v[i] - ((soma[b] - soma[a]) / (b - a) - folga);
    if (i && (d < 0) !== (antes < 0)) {
      const x = i - 1 + antes / (antes - d); // a borda fica entre dois pontos
      if (ultima >= 0) out.push(x - ultima);
      else if (d >= 0) { antes = d; continue; } // só começa numa faixa escura
      ultima = x;
    }
    antes = d;
  }
  return out;
}
function algarismo(f) { // dois traços largos entre cinco
  const ordem = [...f].sort((a, b) => b - a);
  if (ordem[1] < ordem[2] * 1.2) return undefined;
  return PADRAO[f.map(x => x >= ordem[1] ? 1 : 0).join('')];
}
function decifrar(f) {
  for (let i = 0; i + FAIXAS <= f.length; i += 2) {
    const ini = f.slice(i, i + 4);
    if (Math.max(...ini) > Math.min(...ini) * 2.6) continue;
    let s = '';
    for (let k = 0; k < PARES; k++) {
      const g = f.slice(i + 4 + k * 10, i + 14 + k * 10), a = algarismo(g.filter((_, j) => j % 2 === 0)), b = algarismo(g.filter((_, j) => j % 2));
      if (a === undefined || b === undefined) break;
      s += `${a}${b}`;
    }
    if (s.length === PARES * 2) return s;
  }
  return null;
}
/** Lê nos dois sentidos (o boleto pode estar de cabeça para baixo). */
export function lerLinha(v) {
  const f = faixas(v);
  if (f.length < FAIXAS) return null;
  return decifrar(f) || decifrar((f.length % 2 ? f : f.slice(0, -1)).reverse());
}
/** Procura em várias linhas e colunas da imagem. `aceitar` confere o código lido. */
export function lerImagem({ data, width, height }, aceitar) {
  const brilho = (i) => (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
  for (const emPe of [false, true]) {
    const comp = emPe ? height : width, outro = emPe ? width : height, linhas = 28;
    for (let k = 0; k < linhas; k++) {
      const meio = outro / 2, y = Math.round(meio + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (outro / (linhas + 2))), v = new Float64Array(comp); // do meio para fora
      if (y < 0 || y >= outro) continue;
      const passo = (emPe ? 1 : width) * 4, vizinhas = [-2, -1, 0, 1, 2].filter(d => y + d >= 0 && y + d < outro); // a média de linhas vizinhas tira o ruído
      for (let x = 0; x < comp; x++) { const i = (emPe ? x * width + y : y * width + x) * 4; let t = 0; for (const d of vizinhas) t += brilho(i + d * passo); v[x] = t / vizinhas.length; }
      const s = lerLinha(v), r = s && aceitar(s);
      if (r) return r;
    }
  }
  return null;
}
