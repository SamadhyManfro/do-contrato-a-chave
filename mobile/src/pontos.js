// Contas com os pontos da imagem para o leitor de códigos. Puro, para testar.

/** Imagem em cinza a partir da memória da câmera. `passo`: bytes por ponto (1 = só o brilho; 4 = cores, e basta o verde). */
export function cinza(bytes, width, height, inicio, linha, passo) {
  const data = new Uint8ClampedArray(width * height * 4), px = new Uint32Array(data.buffer), cor = passo === 4 ? 1 : 0;
  for (let y = 0, o = 0; y < height; y++) for (let x = 0, i = inicio + y * linha + cor; x < width; x++, i += passo) px[o++] = 0xFF000000 | bytes[i] * 0x010101;
  return { data, width, height };
}

/** Gira a imagem em cinza em torno do meio, em graus. A média dos pontos vizinhos mantém inteiras as barras finas. */
export function girar({ data, width: L, height: A }, graus) {
  const nova = new Uint8ClampedArray(L * A * 4), para = new Uint32Array(nova.buffer).fill(0xFF808080), linha = L * 4;
  const c = Math.cos(graus * Math.PI / 180), s = Math.sin(graus * Math.PI / 180);
  for (let y = 0, o = 0; y < A; y++) {
    let u = -L / 2 * c + (y - A / 2) * s + L / 2, v = L / 2 * s + (y - A / 2) * c + A / 2;
    for (let x = 0; x < L; x++, o++, u += c, v -= s) {
      if (u < 0 || u >= L - 1 || v < 0 || v >= A - 1) continue;
      const a = u | 0, b = v | 0, fu = u - a, fv = v - b, i = (b * L + a) * 4, j = i + linha;
      para[o] = 0xFF000000 | ((data[i] * (1 - fu) + data[i + 4] * fu) * (1 - fv) + (data[j] * (1 - fu) + data[j + 4] * fu) * fv + .5 | 0) * 0x010101;
    }
  }
  return { data: nova, width: L, height: A };
}
