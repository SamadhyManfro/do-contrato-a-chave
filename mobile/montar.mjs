// Junta o código do celular com o do computador e deixa tudo em www/.   node montar.mjs [--teste]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.join(AQUI, '..'), WWW = path.join(AQUI, 'www');
const TESTE = process.argv.includes('--teste'); // aceita o Google de mentira dos testes; nunca vai para a versão publicada
const { version } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
const calco = (n) => path.join(AQUI, 'src', 'calcos', n + '.js');

fs.rmSync(WWW, { recursive: true, force: true }); fs.mkdirSync(WWW);
await esbuild.build({
  entryPoints: [path.join(AQUI, 'src', 'entrada.js')], outfile: path.join(WWW, 'app.js'), bundle: true, format: 'iife', platform: 'browser', target: ['chrome111', 'safari16.4'], minify: !TESTE, legalComments: 'none',
  define: { VERSAO: JSON.stringify(version), TESTE: String(TESTE), __dirname: '""', 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  alias: { fs: calco('fs'), path: calco('path'), crypto: calco('crypto') }, nodePaths: [path.join(AQUI, 'node_modules')],
  plugins: [{ name: 'rede-do-aparelho', setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/]main[\\/]indices\.js$/ }, (a) => ({ loader: 'js', contents: fs.readFileSync(a.path, 'utf8').replace('await fetch(url', 'await globalThis.fetchNativo(url').replace("await import('pdfjs-dist/legacy/build/pdf.mjs')", 'null') }));
    b.onLoad({ filter: /[\\/]src[\\/]main[\\/]copias\.js$/ }, (a) => { const t = fs.readFileSync(a.path, 'utf8'), i = t.indexOf('function nomeNoDrive'); return { loader: 'js', contents: "const path = require('path');\n" + t.slice(i, t.indexOf('\n}', i) + 2) + '\nmodule.exports = { nomeNoDrive };' }; });
  } }],
});
// o leitor de códigos roda à parte, com o zxing-cpp compilado para WebAssembly
const ZXING = path.join(AQUI, 'node_modules/zxing-wasm');
await esbuild.build({ entryPoints: [path.join(AQUI, 'src', 'leitor.js')], outfile: path.join(WWW, 'leitor.js'), bundle: true, format: 'iife', platform: 'browser', target: ['chrome111', 'safari16.4'], minify: !TESTE, legalComments: 'none' });
fs.copyFileSync(path.join(ZXING, 'dist/reader/zxing_reader.wasm'), path.join(WWW, 'leitor.wasm'));
fs.writeFileSync(path.join(WWW, 'licencas.txt'), 'Leitor de códigos: zxing-wasm (MIT) e zxing-cpp (Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0).\n\n' + fs.readFileSync(path.join(ZXING, 'LICENSE'), 'utf8'));
fs.copyFileSync(path.join(AQUI, 'src/antigo.html'), path.join(WWW, 'antigo.html'));
fs.writeFileSync(path.join(WWW, 'app.css'), fs.readFileSync(path.join(RAIZ, 'src/renderer/styles.css'), 'utf8') + fs.readFileSync(path.join(AQUI, 'src/movel.css'), 'utf8'));
fs.writeFileSync(path.join(WWW, 'index.html'), fs.readFileSync(path.join(AQUI, 'src/index.html'), 'utf8').replace('__TESTE__', TESTE ? ' http://127.0.0.1:*' : ''));
// o iPhone guarda a versão no projeto do Xcode; o Android lê direto do package.json
const pbx = path.join(AQUI, 'ios/App/App.xcodeproj/project.pbxproj'), [a, b, c] = version.split('.').map(Number), xc = fs.readFileSync(pbx, 'utf8');
const novo = xc.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`).replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${a * 10000 + b * 100 + c};`);
if (novo !== xc) fs.writeFileSync(pbx, novo);
console.log(`www/ pronta: versão ${version}${TESTE ? ' (teste)' : ''}, ${Math.round(fs.statSync(path.join(WWW, 'app.js')).size / 1024)} KB`);
