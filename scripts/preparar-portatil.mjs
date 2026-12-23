// O electron-builder não aceita script próprio para o alvo "portable". Antes de empacotar, este script encaixa
// build/abertura-rapida.nsh no modelo dele. Pode rodar quantas vezes quiser.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const modelo = fileURLToPath(new URL('../node_modules/app-builder-lib/templates/nsis/portable.nsi', import.meta.url));
const depoisDe = '!include "extractAppPackage.nsh"';
const linha = '!include "${BUILD_RESOURCES_DIR}\\abertura-rapida.nsh"';

const texto = fs.readFileSync(modelo, 'utf8');
if (!texto.includes(linha)) {
  if (texto.split(depoisDe).length !== 2) throw new Error('O modelo portable.nsi do electron-builder mudou: revise scripts/preparar-portatil.mjs');
  fs.writeFileSync(modelo, texto.replace(depoisDe, () => `${depoisDe}\n${linha}`));
}
console.log('Abertura rápida incluída no arquivo único.');
