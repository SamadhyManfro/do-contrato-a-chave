// Gera build/icon.png (512x512) desenhando um SVG numa janela invisível do Electron.
// Uso: npx electron build/gerar-icone.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

// Desenho: Tabler Icons "home-stats" (licença MIT), lido do pacote @tabler/icons.
const tabler = fs.readFileSync(require.resolve('@tabler/icons/outline/home-stats.svg'), 'utf8');
const caminhos = [...tabler.matchAll(/<path d="([^"]+)"/g)].map(m => `<path d="${m[1]}"/>`).join('');
// fundo azul #185fa5; o desenho ocupa 60% do quadrado, como na prévia escolhida
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="120" fill="#185fa5"/>
  <g transform="translate(102 102) scale(12.8)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${caminhos}</g>
</svg>`;

app.whenReady().then(async () => {
  // renderização fora da tela: funciona sem mostrar janela
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  win.webContents.setFrameRate(5);
  let feito = false;
  win.webContents.on('paint', (_e, _dirty, img) => {
    if (feito || img.getSize().width < 512) return;
    feito = true;
    const png = img.resize({ width: 512, height: 512 }).toPNG();
    fs.writeFileSync(path.join(__dirname, 'icon.png'), png); // ícone do .exe
    fs.writeFileSync(path.join(__dirname, '..', 'src', 'renderer', 'icon.png'), png); // janela e barra lateral
    app.quit();
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
    `<html><body style="margin:0;background:transparent">${svg}</body></html>`));
  setTimeout(() => { if (!feito) { console.error('ícone não gerado'); app.exit(1); } }, 10000);
});
