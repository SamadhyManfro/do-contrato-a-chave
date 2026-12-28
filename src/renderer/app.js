import * as E from './engine.js';
import { montarResumo } from './resumo.js';
import { mesclar, trocarNoLugar } from './sincronia.mjs';
import { conferirCobranca } from './contas.js';
import { criarExtras } from './extras.js';

// ================= estado =================
const state = {
  data: null,
  view: { tipo: 'painel', id: null, aba: 'resumo' },
  idx: { carregando: false, erros: {}, msg: '' },
  filtroParcelas: 'todas',
  sinduscons: {},
};
// no celular, as telas principais são outras (pasta mobile/) e usam as mesmas contas e janelas daqui
const AQUI = window.api.telas ? 'neste celular' : 'neste computador';
let movel = null;
const charts = [];
const $main = document.getElementById('main');
const $side = document.getElementById('sidebar');
const $modal = document.getElementById('modal');

// Paleta dos gráficos (validada para daltonismo): passos próprios para fundo claro e escuro
const PALETA = {
  claro: { s: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'], texto: '#5f6670', grade: '#e5e9ef', superficie: '#ffffff' },
  escuro: { s: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'], texto: '#a2acb8', grade: '#2a333d', superficie: '#161c23' },
};
if (window.api.telas) PALETA.claro = PALETA.escuro = { s: ['#2f8cf5', '#f2803a', '#22c3a6', '#e0a020', '#ec5f9a', '#3cc24a'], texto: '#93a0b4', grade: '#263045', superficie: '#1a2233' };
const temaEscuro = matchMedia('(prefers-color-scheme: dark)');
let CORES_TIPO, COR_GRAFICO;
function aplicarPaleta() {
  COR_GRAFICO = PALETA[temaEscuro.matches ? 'escuro' : 'claro'];
  const [mensal, balao, chaves, entrada, financiamento, outro] = COR_GRAFICO.s;
  CORES_TIPO = { mensal, balao, chaves, entrada, financiamento, outro };
  if (window.Chart) Chart.defaults.color = COR_GRAFICO.texto;
}
aplicarPaleta();
// quando o tema muda (Windows ou Configurações), redesenha com as cores certas
temaEscuro.addEventListener('change', () => { aplicarPaleta(); if (state.data) render(); });
const ORDEM_TIPOS = ['mensal', 'balao', 'chaves', 'entrada', 'financiamento', 'outro'];
const CATEGORIAS_CUSTO = ['ITBI', 'Escritura', 'Registro em cartório', 'Taxa de assessoria / SATI', 'Corretagem na compra', 'Condomínio', 'IPTU', 'Taxa de evolução de obra', 'Seguro', 'Reforma / acabamento', 'Mobília', 'Taxa de cessão', 'Outro'];
const INDICES_OBRA = [['CUB', 'CUB/m² do estado'], ['INCC-DI', 'INCC-DI'], ['INCC-M', 'INCC-M'], ['IPCA', 'IPCA'], ['IGPM', 'IGP-M'], ['NENHUM', 'Sem correção']];
const INDICES_POS = [['IPCA', 'IPCA'], ['IGPM', 'IGP-M'], ['INCC-DI', 'INCC-DI'], ['INCC-M', 'INCC-M'], ['MESMO', 'Mesmo índice da obra'], ['NENHUM', 'Sem correção']];

// ================= utilidades =================
const brlF = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (n) => (n == null || isNaN(n)) ? '—' : brlF.format(n || 0); // "|| 0" evita "-R$ 0,00"
const brl0 = (n) => (n == null || isNaN(n)) ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(n);
const pct = (n, d = 2) => (n == null || isNaN(n)) ? '—' : `${(n * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`;
const num = (n, d = 2) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const eurF = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'EUR' });
const eur = (n) => (n == null || isNaN(n)) ? '—' : eurF.format(n || 0);
const cotacao = (n) => (n == null || isNaN(n)) ? '—' : `R$ ${num(n, 4)}`;
const fmtData = (s) => s ? s.slice(0, 10).split('-').reverse().join('/') : '';
const hojeISO = () => E.dataISO();
const compacto = (n) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `R$ ${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e3) return `R$ ${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: a < 1e4 ? 1 : 0 })} mil`;
  return `R$ ${Math.round(n)}`;
};
function parseNum(s) {
  if (typeof s === 'number') return s;
  s = String(s || '').trim().replace(/[R$\s%]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return isNaN(n) ? 0 : n;
}

const LIMITES = { date: ['1900-01-01', '2199-12-31'], month: ['1900-01', '2199-12'] }; // ano com 4 algarismos
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'type' && LIMITES[v]) [el.min, el.max] = LIMITES[v];
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v; // apenas com strings fixas do próprio app
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

let saveTimer = null, saveDesde = 0;
const sv = { fase: '', quando: null, falhas: 0 }; // salvamento neste computador: 'salvando', 'erro' ou ''
function salvar() {
  clearTimeout(saveTimer);
  sv.fase = 'salvando'; pintarSalvo();
  // junta alterações seguidas, mas sem adiar mais de 1 s: a busca dos índices também salva e empurrava a gravação
  saveDesde ||= Date.now();
  saveTimer = setTimeout(gravar, Math.max(0, Math.min(250, saveDesde + 1000 - Date.now())));
}
/** Sem esperar: usado quando o app do celular sai da tela. */
const salvarJa = () => { if (saveTimer) { clearTimeout(saveTimer); gravar(); } };
function gravar() {
  saveTimer = null; saveDesde = 0;
  window.api.salvar(state.data).then(r => {
    if (r?.recarregar) { fecharJa = true; return location.reload(); }
    if (r?.backupErro && r.backupErro !== state.ultimoErroBackup) toast('Backup em outra pasta falhou: ' + r.backupErro);
    state.ultimoErroBackup = r?.backupErro || null;
    if (!saveTimer) sv.fase = '';
    sv.quando = new Date();
    agendarDrive(); pintarSalvo();
    sv.falhas = 0;
  }).catch(e => {
    sv.fase = 'erro'; pintarSalvo();
    if (!sv.falhas++) toast('Não foi possível salvar. O app vai tentar de novo sozinho. ' + msgErro(e));
    if (!saveTimer) saveTimer = setTimeout(salvar, 5000);
  });
}
// fechar a janela logo depois de editar não pode perder a alteração; se falta enviar ao Drive, pergunta antes
let fecharJa = false;
addEventListener('beforeunload', (e) => {
  const falta = envioPendente();
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveDesde = 0;
    if (!window.api.salvarAgora(state.data) && !fecharJa) { e.preventDefault(); salvar(); setTimeout(modalNaoSalvou, 0); return; } // não fecha perdendo a alteração
    sv.fase = ''; agendarDrive();
  }
  if (falta && !fecharJa) { e.preventDefault(); setTimeout(modalFechar, 0); }
});
function commit({ rerender = true, checarIndices = false } = {}) {
  salvar();
  if (checarIndices) atualizarIndices({ apenasFaltando: true });
  if (rerender) agendarRender();
}

// Redesenhar no meio de um clique ou de um Tab faria o clique ou o foco se perder:
// espera o botão do mouse soltar e devolve o foco ao campo equivalente.
let mouseApertado = false, renderPendente = false;
const FOCAVEIS = 'input, select, textarea, button';
// a lista de um <select> pode não devolver o "soltar" do mouse, por isso fica de fora
addEventListener('pointerdown', (e) => { mouseApertado = !e.target.closest?.('select'); }, true);
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, (e) => {
  if (ev === 'blur' && e.target !== window) return;
  mouseApertado = false;
  if (renderPendente) setTimeout(executarRender, 0);
}, true);
function agendarRender() { renderPendente = true; setTimeout(executarRender, 0); }
function executarRender() {
  if (!renderPendente || mouseApertado) return;
  const i = [...$main.querySelectorAll(FOCAVEIS)].indexOf(document.activeElement);
  render();
  const el = i >= 0 ? $main.querySelectorAll(FOCAVEIS)[i] : null;
  if (el) { el.focus({ preventScroll: true }); if (el.type === 'text') el.select(); }
}

const ctx = () => E.criarContexto(state.data);
// Análise padrão: mesma conta no painel e na aba do imóvel (corretagem padrão e IR estimado)
const analisePadrao = (p, c) => E.analisar(p, c, { corretagemPct: state.data.settings.corretagemPct });
const imovel = (id) => state.data.imoveis.find(p => p.id === id);
const go = (tipo, id = null, aba = 'resumo') => { state.view = { tipo, id, aba }; render(); $main.scrollTop = 0; };

// ---------- campos de formulário ----------
function field(label, input, help, wide) {
  return h('div', { class: 'field' + (wide ? ' wide' : '') }, h('label', null, label), input, help ? h('div', { class: 'help' }, help) : null);
}
function inText(obj, key, opts = {}) {
  return h('input', { type: 'text', value: obj[key] ?? '', placeholder: opts.placeholder || '', onchange: (e) => { obj[key] = e.target.value; commit(opts); } });
}
/** Ao sair do campo, mostra o valor com pontos e centavos (vazio continua vazio). */
function formatarDinheiro(el) { if (el.value.trim()) el.value = num(E.lerDinheiro(el.value)); }
/** Pontos e vírgula aparecem durante a digitação. `vale` permite ligar só em alguns casos. */
function mascaraDinheiro(el, vale = () => true) {
  let ponto = false, avisado = el.value;
  el.addEventListener('input', (e) => {
    if (!vale()) return;
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') { ponto = false; formatarDinheiro(el); return; }
    const r = E.formatarDigitando(el.value, el.selectionStart ?? el.value.length, ponto || e.data === '.');
    ponto = r.ponto;
    if (r.texto !== el.value) { el.value = r.texto; el.setSelectionRange(r.cursor, r.cursor); }
  });
  // o navegador pode não avisar a mudança quando o texto foi formatado durante a digitação
  const avisar = () => { if (el.value !== avisado) el.dispatchEvent(new Event('change')); };
  el.addEventListener('change', () => { ponto = false; avisado = el.value; });
  el.addEventListener('blur', avisar);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') avisar(); });
  return el;
}
/** Campo de valor solto (janelas): valor inicial opcional. */
function campoDinheiro(valor = null) {
  return mascaraDinheiro(h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', value: valor == null ? '' : num(valor), onchange: (e) => formatarDinheiro(e.target) }));
}
function inMoney(obj, key, opts = {}) {
  const v = obj[key], vazio = v === '' || v == null || (!opts.allowEmpty && !Number(v)); // sem valor: campo em branco, com o exemplo em cinza
  return mascaraDinheiro(h('input', {
    type: 'text', inputmode: 'decimal', value: vazio ? '' : num(v), placeholder: opts.placeholder || '0,00',
    onchange: (e) => { obj[key] = e.target.value.trim() === '' && opts.allowEmpty ? '' : E.lerDinheiro(e.target.value); formatarDinheiro(e.target); commit(opts); },
  }));
}
function inNum(obj, key, opts = {}) {
  return h('input', { type: 'number', step: opts.step || 'any', min: opts.min, placeholder: opts.placeholder, value: obj[key] ?? '', onchange: (e) => { obj[key] = e.target.value === '' ? '' : Number(e.target.value); commit(opts); } });
}
/**
 * Enquanto a pessoa digita, a data fica incompleta (ano 0002, 0020…): só vale quando está inteira.
 * E a tela só é redesenhada ao sair do campo, senão o próximo número cairia de novo no dia.
 */
function inData(type, obj, key, opts) {
  let digitando = false, redesenhar = false;
  return h('input', { type, value: obj[key] || '',
    onkeydown: (e) => { digitando = e.key !== 'Enter'; if (!digitando && redesenhar) { redesenhar = false; commit(opts); } },
    onpointerdown: () => { digitando = false; },
    onchange: (e) => {
      if (!e.target.validity.valid || (obj[key] || '') === e.target.value) return;
      obj[key] = e.target.value;
      if (digitando) { redesenhar = true; commit({ rerender: false }); } else commit(opts);
    },
    onblur: (e) => {
      if (redesenhar) { redesenhar = false; commit(opts); }
      if (e.target.validity.valid || !e.target.isConnected) return;
      e.target.value = ''; e.target.value = obj[key] || ''; toast('Data incompleta: mantive a anterior');
    } });
}
const inMonth = (obj, key, opts = {}) => inData('month', obj, key, opts);
const inDate = (obj, key, opts = {}) => inData('date', obj, key, opts);
function inSelect(obj, key, options, opts = {}) {
  return h('select', { onchange: (e) => { obj[key] = e.target.value; commit(opts); } },
    options.map(([v, l]) => h('option', { value: v, selected: String(obj[key]) === String(v) }, l)));
}
function segmented(options, atual, onpick) {
  return h('div', { class: 'segmented' }, options.map(([v, l]) => h('button', { class: v === atual ? 'on' : '', onclick: () => onpick(v) }, l)));
}
function tile(label, value, foot, cls = '') {
  return h('div', { class: 'tile ' + cls }, h('div', { class: 'label' }, label), h('div', { class: 'value' + (String(value).length > 13 ? ' longo' : '') }, value), foot ? h('div', { class: 'foot' }, foot) : null);
}
function badge(status) {
  const nomes = { pago: 'Pago', prevista: 'Prevista', estimada: 'Estimada', atrasada: 'Em aberto', transferida: 'Transferida' };
  const tips = {
    prevista: 'Valor calculado com índice já publicado',
    estimada: 'Valor usa índice projetado (ainda não publicado)',
    atrasada: 'Vencimento já passou e não foi marcada como paga',
    transferida: 'Não foi paga até a venda — ficou com o comprador ou foi quitada',
  };
  return h('span', { class: `badge b-${status}`, title: tips[status] || '' }, nomes[status] || status);
}
function legend(items) {
  return h('div', { class: 'legend' }, items.map(([cor, nome]) => h('span', null, h('i', { class: 'dot', style: { background: cor } }), nome)));
}

// ================= modal =================
function abrirModal(titulo, corpo, botoes, cancelar = 'Cancelar') {
  $modal.replaceChildren(
    h('div', { class: 'modal-head' }, titulo),
    h('div', { class: 'modal-body' }, corpo),
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn', onclick: () => $modal.close() }, cancelar), botoes),
  );
  $modal.showModal();
  const first = $modal.querySelector('input, select');
  if (first) first.focus();
}
function confirmar(msg, acao, rotulo = 'Excluir') {
  abrirModal('Confirmar', h('p', null, msg), h('button', { class: 'btn primary', onclick: () => { $modal.close(); acao(); } }, rotulo));
}

// Quem não tem prática clica duas vezes em tudo: o segundo clique não repete a ação.
addEventListener('click', (e) => { if (e.detail > 1 && e.target.closest?.('.btn.primary, .nav-add')) { e.stopPropagation(); e.preventDefault(); } }, true);
// Data incompleta ou com ano impossível não é aceita ao confirmar um formulário.
addEventListener('click', (e) => {
  const bt = e.target.closest?.('.btn.primary'), errada = bt && [...(bt.closest('dialog, .card') || $main).querySelectorAll('input[type=date], input[type=month]')].find(x => !x.validity.valid);
  if (errada) { e.stopPropagation(); e.preventDefault(); errada.focus(); toast('Confira a data: ela está incompleta ou com o ano errado'); }
}, true);

// ================= gráficos =================
function destruirGraficos() { while (charts.length) charts.pop().destroy(); }
Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", sans-serif';
Chart.defaults.color = COR_GRAFICO.texto;

function graficoBarras(meses, linhas, { hoje } = {}) {
  const canvas = h('canvas');
  const box = h('div', { class: 'chart-box' }, canvas);
  const tipos = ORDEM_TIPOS.filter(t => linhas.some(l => l.porTipo[t]));
  // Parcela das chaves costuma ser muito maior que as mensais: corta a escala para as mensais aparecerem
  const totais = linhas.map(l => l.pago + l.previsto);
  const semGrandes = linhas.map(l => l.pago + l.previsto - (l.porTipo.chaves || 0) - (l.porTipo.entrada || 0));
  const maxTot = Math.max(0, ...totais), maxSem = Math.max(0, ...semGrandes);
  const cortar = !state.escalaCompleta && maxSem > 0 && maxTot > 2.5 * maxSem;
  const yMax = cortar ? maxSem * 1.3 : undefined;
  requestAnimationFrame(() => {
    charts.push(new Chart(canvas, {
      type: 'bar',
      data: {
        labels: meses.map(m => E.fmtMes(m)),
        datasets: tipos.map(t => ({
          label: E.TIPOS_PARCELA[t], data: linhas.map(l => l.porTipo[t] || 0),
          backgroundColor: meses.map(m => hoje && m < hoje ? CORES_TIPO[t] + '99' : CORES_TIPO[t]),
          borderColor: COR_GRAFICO.superficie, borderWidth: { top: 2 }, borderRadius: 3, borderSkipped: 'bottom', maxBarThickness: 34,
        })),
      },
      options: {
        maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            filter: (i) => i.raw > 0,
            callbacks: {
              title: (it) => { const m = meses[it[0].dataIndex]; return `${E.fmtMes(m)}${hoje && m < hoje ? ' (realizado)' : ''}`; },
              label: (i) => ` ${i.dataset.label}: ${brl(i.raw)}`,
              footer: (it) => {
                const l = linhas[it[0].dataIndex];
                return [`Total: ${brl(l.pago + l.previsto)}`, l.estimado ? 'Inclui índice projetado' : ''].filter(Boolean);
              },
            },
          },
        },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } },
          y: { stacked: true, max: yMax, grid: { color: COR_GRAFICO.grade }, border: { display: false }, ticks: { callback: (v) => compacto(v) } },
        },
      },
    }));
  });
  const aviso = cortar || state.escalaCompleta ? h('div', { class: 'small muted', style: { marginTop: '6px' } },
    cortar ? 'Barras muito altas (chaves/entrada) foram cortadas para as parcelas aparecerem; passe o mouse para ver o valor. ' : '',
    h('button', { class: 'link', onclick: () => { state.escalaCompleta = !state.escalaCompleta; render(); } }, cortar ? 'Ver escala completa' : 'Ajustar escala')) : null;
  return h('div', null, legend(tipos.map(t => [CORES_TIPO[t], E.TIPOS_PARCELA[t]])), box, aviso);
}

function graficoLinhas(labels, series, { pontoFinal } = {}) {
  const canvas = h('canvas');
  const box = h('div', { class: 'chart-box' }, canvas);
  requestAnimationFrame(() => {
    charts.push(new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          ...series.map(s => ({ label: s.nome, data: s.dados, borderColor: s.cor, backgroundColor: s.cor, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0.15, borderDash: s.tracejado ? [5, 4] : [] })),
          ...(pontoFinal ? [{ label: pontoFinal.nome, data: labels.map((_, i) => i === labels.length - 1 ? pontoFinal.valor : null), borderColor: COR_GRAFICO.superficie, backgroundColor: pontoFinal.cor, pointRadius: 7, pointHoverRadius: 8, borderWidth: 2, showLine: false }] : []),
        ],
      },
      options: {
        maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { filter: (i) => i.raw != null, callbacks: { label: (i) => ` ${i.dataset.label}: ${brl(i.raw)}` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
          y: { grid: { color: COR_GRAFICO.grade }, border: { display: false }, ticks: { callback: (v) => compacto(v) } },
        },
      },
    }));
  });
  return h('div', null, legend([...series.map(s => [s.cor, s.nome]), ...(pontoFinal ? [[pontoFinal.cor, pontoFinal.nome]] : [])]), box);
}

// ================= telas extras =================
const X = criarExtras({ state, h, brl, brl0, pct, num, fmtData, hojeISO, ctx, analisePadrao: (p, c) => analisePadrao(p, c), go: (...a) => go(...a), commit, render: () => render(), toast, msgErro: (e) => msgErro(e), abrirModal, confirmar, field, inText, inNum, inDate, inMoney, inSelect, campoDinheiro, segmented, tile, pageHead, $modal, anexar: (...a) => anexar(...a), movel: () => movel });

// ================= sidebar =================
function renderSidebar() {
  if (movel) return movel.pintarIndices();
  const c = ctx();
  const v = state.view;
  const item = (label, onclick, active, sub, extra) => h('button', { class: 'nav-item' + (active ? ' active' : ''), onclick },
    h('span', { class: 'grow' }, h('span', null, label), sub ? h('span', { class: 'sub' }, sub) : null, extra));

  const vendidos = state.data.imoveis.filter(p => p.venda?.data);
  const imoveis = state.data.imoveis.filter(p => !p.venda?.data).map(p => {
    const ps = E.calcularParcelas(p, c);
    const pago = ps.filter(x => x.pago).reduce((s, x) => s + x.valorEfetivo, 0);
    const total = ps.reduce((s, x) => s + x.valorEfetivo, 0);
    const frac = total ? pago / total : 0;
    const sub = ps.length ? `${pct(frac, 0)} pago` : 'Sem parcelas';
    return item(p.nome || 'Sem nome', () => go('imovel', p.id), v.tipo === 'imovel' && v.id === p.id, sub,
      h('div', { class: 'mini-bar' }, h('i', { style: { width: `${Math.round(frac * 100)}%` } })));
  });

  const nAlertas = E.alertas(state.data, c).length;
  const idx = state.idx;
  let status;
  if (idx.carregando) status = h('div', { class: 'idx-status' }, h('span', { class: 'spin' }), ' Atualizando índices…');
  else if (Object.keys(idx.erros).length) status = h('div', { class: 'idx-status err' }, `⚠ ${Object.keys(idx.erros).length} índice(s) com erro`);
  else if (idx.msg) status = h('div', { class: 'idx-status' }, idx.msg);

  $side.replaceChildren(
    h('div', { class: 'brand' }, h('img', { class: 'brand-mark', src: 'icon.png', alt: '' }), 'Do Contrato à Chave'),
    item('Painel', () => go('painel'), v.tipo === 'painel', nAlertas ? (nAlertas === 1 ? '1 alerta' : `${nAlertas} alertas`) : null),
    item('Calendário', () => go('calendario'), v.tipo === 'calendario'),
    item('Remessas', () => go('remessas'), v.tipo === 'remessas'),
    item('Imposto de Renda', () => go('imposto'), v.tipo === 'imposto'),
    item(`Imóveis vendidos${vendidos.length ? ` (${vendidos.length})` : ''}`, () => go('vendidos'), v.tipo === 'vendidos' || (v.tipo === 'imovel' && vendidos.some(p => p.id === v.id))),
    h('div', { class: 'nav-section' }, 'Imóveis'),
    ...imoveis,
    h('button', { class: 'nav-item nav-add', onclick: novoImovel }, '+ Adicionar imóvel'),
    h('div', { class: 'sidebar-bottom' },
      item('Índices', () => go('indices'), v.tipo === 'indices'),
      item('Configurações', () => go('config'), v.tipo === 'config'),
      item('Enviar comentário', modalComentario, false),
      indicadorSalvo(),
      status),
  );
}

function novoImovel() {
  const p = E.novoImovel();
  p.nome = `Imóvel ${state.data.imoveis.length + 1}`;
  state.data.imoveis.push(p);
  commit({ rerender: false, checarIndices: true });
  go('imovel', p.id, 'contrato');
}

// ================= cabeçalho =================
function pageHead(titulo, subtitulo, acoes) {
  return h('div', { class: 'page-head' },
    h('div', null, h('h1', null, titulo), subtitulo ? h('div', { class: 'subtitle' }, subtitulo) : null),
    h('div', { class: 'actions' }, acoes));
}

// ================= PRIMEIRA ABERTURA =================
/** Escolhe a pasta de backup e já liga a cópia automática. */
async function escolherPastaBackup() {
  let p; try { p = await window.api.escolherPastaBackup(); } catch (e) { return toast(msgErro(e)); }
  if (!p) return;
  const st = state.data.settings;
  st.backupNuvem = { manter: 30, ...st.backupNuvem, pasta: p, ativo: true };
  commit();
}
function viewInicio() {
  const st = state.data.settings, pasta = st.backupNuvem?.pasta, drive = gd.status?.conectado, pronto = pasta || drive;
  const existentes = h('div');
  if (pasta) window.api.statusBackup(pasta).then(s => {
    if (s?.arquivo && !state.data.imoveis.length) existentes.replaceChildren(h('div', { class: 'note' }, 'Esta pasta já tem cópias do app. Para trazer seus imóveis de volta, use "Restaurar uma cópia" abaixo.'));
  }).catch(() => {});
  const feito = (t) => h('p', { class: 'escolhido' }, '✓ ', t);
  return h('div', { class: 'inicio-tela' },
    h('h1', null, 'Boas-vindas ao Do Contrato à Chave'),
    h('p', { class: 'subtitle' }, 'Seus dados ficam neste computador. Escolha onde guardar também uma cópia de segurança. Você pode usar uma das opções ou as duas, e mudar depois em Configurações.'),
    h('div', { class: 'inicio-opcoes' },
      h('div', { class: 'card' }, h('h2', null, 'Pasta do computador'),
        h('p', { class: 'hint' }, 'O app copia os dados e os documentos a cada alteração. Prefira um pen drive ou outro disco: se este computador falhar, a cópia continua a salvo.'),
        pasta ? feito(h('code', null, pasta)) : null, existentes,
        h('button', { class: pasta ? 'btn' : 'btn primary', onclick: escolherPastaBackup }, pasta ? 'Trocar pasta…' : 'Escolher pasta…')),
      h('div', { class: 'card' }, h('h2', null, 'Google Drive'),
        h('p', { class: 'hint' }, 'O app salva na pasta do Drive que você escolher. É opcional: a ligação tem 7 passos e leva alguns minutos. Dá para fazer agora ou depois.'),
        drive ? feito(`Pasta "${gd.status.pasta?.nome || ''}" conectada`) : null,
        h('button', { class: 'btn', onclick: modalDrive }, drive ? 'Trocar pasta…' : 'Conectar pasta do Drive…'))),
    h('div', { class: 'inicio-fim' },
      h('button', { class: 'btn comecar' + (pronto ? ' primary' : ''), onclick: () => { delete st.pedirBackup; commit(); } }, pronto ? 'Começar a usar' : 'Pular por agora'),
      h('button', { class: 'link', onclick: modalOrigemCopia }, 'Já usava o app? Restaurar uma cópia…')));
}

// ================= PAINEL =================
function viewPainel() {
  const c = ctx();
  const hoje = c.hoje;
  const ativos = state.data.imoveis.filter(p => !p.venda?.data);
  if (!state.data.imoveis.length) {
    return [pageHead('Painel'), h('div', { class: 'page-body' }, h('div', { class: 'card empty' },
      h('h2', null, 'Comece cadastrando seu primeiro imóvel'),
      h('p', null, 'Informe o contrato, o índice de correção (CUB, INCC…) e o plano de pagamento.'),
      h('p', null, 'O app busca os índices sozinho e prevê quanto você vai pagar nos próximos meses.'),
      h('button', { class: 'btn primary', onclick: novoImovel }, '+ Adicionar imóvel')),
      h('div', { class: 'card empty volta' }, h('h2', null, 'Já usava o app?'),
        h('p', null, 'Traga seus imóveis e documentos de uma pasta, de outro computador ou do Google Drive.'),
        h('button', { class: 'btn', onclick: modalOrigemCopia }, 'Restaurar uma cópia…')))];
  }
  const N = Number(state.data.settings.mesesPrevisao || 24);
  const ultima = ativos.flatMap(p => p.parcelas.map(x => x.vencimento)).sort().at(-1) || hoje;
  const min12 = E.addMonths(hoje, 11);
  const ini = E.addMonths(hoje, -6), fim = N === 999 ? (ultima > min12 ? ultima : min12) : E.addMonths(hoje, N - 1);
  const fluxo = E.fluxoMensal(state.data.imoveis, c, ini, fim);
  const linha = (m) => fluxo.find(l => l.mes === m) || { pago: 0, previsto: 0 };
  const esteMes = linha(hoje), prox = linha(E.addMonths(hoje, 1));
  const prox12 = fluxo.filter(l => l.mes >= hoje && l.mes <= E.addMonths(hoje, 11)).reduce((s, l) => s + l.previsto, 0);
  let totalPago = 0, saldo = 0, patrimonio = 0;
  const analises = state.data.imoveis.map(p => {
    const a = analisePadrao(p, c);
    totalPago += a.investido;
    if (!a.vendido) { saldo += a.saldoHoje; patrimonio += a.valorMercado - a.saldoHoje; }
    return [p, a];
  });

  const abertos = [];
  for (const p of ativos) for (const par of E.calcularParcelas(p, c)) {
    if (!par.pago && par.status !== 'transferida' && par.vencimento <= E.addMonths(hoje, 2)) abertos.push({ p, par });
  }
  abertos.sort((a, b) => a.par.vencimento.localeCompare(b.par.vencimento));

  return [
    pageHead('Painel', `Hoje: ${E.fmtMes(hoje)} · ${ativos.length} imóvel(is) em andamento`),
    h('div', { class: 'page-body' },
      faixaAlertas(c),
      h('div', { class: 'tiles' },
        tile(`Este mês (${E.fmtMes(hoje)})`, brl(esteMes.pago + esteMes.previsto), esteMes.previsto ? `${brl(esteMes.previsto)} a pagar` : 'Tudo pago'),
        tile(`Próximo mês (${E.fmtMes(E.addMonths(hoje, 1))})`, brl(prox.previsto + prox.pago), prox.estimado ? 'Com índice projetado' : 'Com índice publicado'),
        tile('Próximos 12 meses', brl0(prox12), 'Previsão corrigida'),
        tile('Saldo devedor hoje', brl0(saldo), 'Parcelas futuras corrigidas até hoje'),
        tile('Total investido', brl0(totalPago), 'Parcelas pagas + custos extras'),
        tile('Patrimônio líquido estimado', brl0(patrimonio), 'Valor de mercado − saldo devedor, antes de IR e corretagem'),
      ),
      h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Pagamentos mês a mês'), h('p', { class: 'hint' }, `Últimos 6 meses (realizado, tom mais claro) e previsão ${N === 999 ? 'até a última parcela' : `dos próximos ${N} meses`}, todos os imóveis`))),
        graficoBarras(fluxo.map(l => l.mes), fluxo, { hoje })),
      h('div', { class: 'grid grid-2' },
        h('div', { class: 'card' },
          h('h2', null, 'Próximos vencimentos'), h('p', { class: 'hint' }, 'Em aberto até ' + E.fmtMes(E.addMonths(hoje, 2))),
          abertos.length ? h('div', { class: 'table-wrap' }, h('table', null,
            h('thead', null, h('tr', null, h('th', null, 'Venc.'), h('th', null, 'Imóvel'), h('th', null, 'Tipo'), h('th', { class: 'num' }, 'Valor'), h('th', null, ''))),
            h('tbody', null, abertos.slice(0, 12).map(({ p, par }) => h('tr', null,
              h('td', null, E.fmtMes(par.vencimento), ' ', par.status === 'atrasada' ? badge('atrasada') : null),
              h('td', null, p.nome), h('td', null, E.TIPOS_PARCELA[par.tipo]),
              h('td', { class: 'num' }, brl(par.valorCorrigido), par.estimado ? h('span', { class: 'muted', title: 'Índice projetado' }, ' *') : null),
              h('td', { class: 'num' }, h('button', { class: 'btn sm', onclick: () => modalPagar(p, par) }, 'Pagar'))))))) : h('p', { class: 'muted' }, 'Nenhum vencimento em aberto.')),
        h('div', { class: 'card' },
          h('h2', null, 'Imóveis'), h('p', { class: 'hint' }, ativos.length ? 'Clique para abrir' : 'Nenhum imóvel em andamento.'),
          h('div', { class: 'prop-cards' }, analises.filter(([, a]) => !a.vendido).map(([p, a]) => cartaoImovel(p, a))),
          ativos.length < analises.length ? h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => go('vendidos') }, `Ver imóveis vendidos (${analises.length - ativos.length})`)) : null)),
    ),
  ];
}
function cartaoImovel(p, a) {
  return h('div', { class: 'prop-card', onclick: () => go('imovel', p.id) },
    h('h3', null, p.nome), h('div', { class: 'muted small' }, [p.construtora, p.cidade && `${p.cidade}/${p.uf}`].filter(Boolean).join(' · ') || E.nomeIndice(E.indexKey(p, 'obra'))),
    a.vendido ? h('div', { style: { height: '8px' } }) : h('div', { class: 'progress', style: { margin: '10px 0 6px' } }, h('i', { style: { width: `${Math.round(a.pctPago * 100)}%` } })),
    h('div', { class: 'kv small' },
      h('span', null, a.vendido ? 'Vendido em' : 'Pago'), h('span', null, a.vendido ? fmtData(p.venda.data) : `${pct(a.pctPago, 0)} · ${brl0(a.totalPagoParcelas)}`),
      a.vendido ? [h('span', null, 'Investido'), h('span', null, brl0(a.investido)), h('span', null, 'Recebido líquido'), h('span', null, brl0(a.recebidoLiquido))] : null,
      h('span', null, a.vendido ? 'Lucro' : 'Lucro estimado'), h('span', { class: a.lucro >= 0 ? 'pos' : 'neg' }, brl0(a.lucro)),
      h('span', null, 'TIR'), h('span', null, a.tir != null ? `${pct(a.tir, 1)} a.a.` : '—')));
}

// ================= IMÓVEIS VENDIDOS =================
function viewVendidos() {
  const c = ctx(), lista = state.data.imoveis.filter(p => p.venda?.data).sort((a, b) => b.venda.data.localeCompare(a.venda.data)).map(p => [p, analisePadrao(p, c)]);
  if (!lista.length) return [pageHead('Imóveis vendidos'), h('div', { class: 'page-body' }, h('div', { class: 'card empty' },
    h('p', null, 'Nenhum imóvel vendido ainda.'), h('p', null, 'Quando você registrar uma venda, na aba Análise e venda do imóvel, ele sai do menu e aparece aqui.')))];
  const soma = (k) => lista.reduce((s, [, a]) => s + (a[k] || 0), 0), investido = soma('investido'), lucro = soma('lucro');
  return [pageHead('Imóveis vendidos', 'Clique em um imóvel para ver os detalhes ou desfazer a venda'),
    h('div', { class: 'page-body' }, h('div', { class: 'tiles' },
      tile('Vendidos', String(lista.length), lista.length === 1 ? 'imóvel' : 'imóveis'),
      tile('Total investido', brl0(investido), 'Parcelas pagas + custos extras'),
      tile('Recebido líquido', brl0(soma('recebidoLiquido')), 'Após corretagem, saldo devedor e IR'),
      tile('Lucro', brl0(lucro), investido ? `${pct(lucro / investido, 1)} sobre o investido` : '', lucro >= 0 ? 'good' : 'bad')),
    h('div', { class: 'prop-cards' }, lista.map(([p, a]) => cartaoImovel(p, a))))];
}

// ================= ALERTAS E CALENDÁRIO =================
function faixaAlertas(c) {
  const al = E.alertas(state.data, c);
  if (!al.length) return null;
  const vencidas = al.filter(x => x.dias < 0).length, destino = { ir: ['Ver venda', 'analise'], entrega: ['Ver prazo', 'obra'], aluguel: ['Anotar', 'aluguel'] };
  return h('div', { class: 'card alertas' + (vencidas ? ' tem-vencida' : '') },
    h('div', { class: 'card-head' },
      h('h2', null, vencidas ? `⚠ ${vencidas} em atraso ou sem baixa` : 'Vencendo em breve'),
      state.view.tipo !== 'calendario' ? h('button', { class: 'btn sm', onclick: () => go('calendario') }, 'Ver calendário') : null),
    al.slice(0, 6).map(x => h('div', { class: 'alerta' },
      h('span', { class: x.dias < 0 ? 'neg' : '' }, `${fmtData(x.data)} · ${x.texto || E.textoDias(x.dias)}`),
      h('span', null, `${x.titulo} — ${x.imovel}`),
      h('b', null, x.valor == null ? '' : brl(x.valor), x.estimado ? h('span', { class: 'muted', title: 'Valor estimado' }, ' *') : null),
      x.tipo === 'parcela' ? h('button', { class: 'btn sm', onclick: () => modalPagar(imovel(x.imovelId), x.parcela) }, 'Pagar')
        : h('button', { class: 'btn sm', onclick: () => go('imovel', x.imovelId, destino[x.tipo][1]) }, destino[x.tipo][0]))),
    al.length > 6 ? h('p', { class: 'small muted' }, `e mais ${al.length - 6}…`) : null);
}

function viewCalendario() {
  const c = ctx();
  const mes = state.calMes || c.hoje;
  const porDia = {};
  let total = 0, pago = 0;
  for (const p of state.data.imoveis) for (const par of E.calcularParcelas(p, c)) {
    if (par.vencimento !== mes || par.status === 'transferida') continue;
    (porDia[E.dataVencimento(p, mes)] ||= []).push({ p, par });
    total += par.valorEfetivo;
    if (par.pago) pago += par.valorEfetivo;
  }
  const [y, m] = mes.split('-').map(Number);
  const antes = new Date(y, m - 1, 1).getDay(), nDias = new Date(y, m, 0).getDate();
  const mover = (n) => { state.calMes = E.addMonths(mes, n); render(); };
  const dias = [];
  for (let i = 0; i < antes; i++) dias.push(h('div', { class: 'cal-dia fora' }));
  for (let d = 1; d <= nDias; d++) {
    const iso = `${mes}-${String(d).padStart(2, '0')}`;
    dias.push(h('div', { class: 'cal-dia' + (iso === c.hojeData ? ' hoje' : '') }, h('div', { class: 'cal-num' }, d),
      (porDia[iso] || []).map(({ p, par }) => h('button', {
        class: 'cal-item ' + par.status, style: { borderLeftColor: CORES_TIPO[par.tipo] },
        title: `${E.TIPOS_PARCELA[par.tipo]} — ${p.nome}\n${brl(par.valorEfetivo)}${par.pago ? ' (pago)' : ''}`,
        onclick: () => par.pago ? modalParcela(p, par) : modalPagar(p, par),
      }, h('span', null, `${par.pago ? '✓ ' : par.status === 'atrasada' ? '⚠ ' : ''}${E.TIPOS_PARCELA[par.tipo]} · ${p.nome}`), h('b', null, brl(par.valorEfetivo))))));
  }
  while (dias.length % 7) dias.push(h('div', { class: 'cal-dia fora' }));
  const nome = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return [
    pageHead('Calendário', 'Clique numa parcela para registrar o pagamento', [
      h('button', { class: 'btn', onclick: () => window.api.exportarAgenda(E.gerarICS(state.data, ctx())).then(ok => ok && toast('Agenda exportada: importe o arquivo no Google Agenda ou Outlook')) }, 'Exportar para agenda (.ics)')]),
    h('div', { class: 'page-body' },
      faixaAlertas(c),
      h('div', { class: 'card' },
        h('div', { class: 'card-head' },
          h('div', null, h('h2', { class: 'cal-titulo' }, nome), h('p', { class: 'hint' }, `Total ${brl(total)} · pago ${brl(pago)} · a pagar ${brl(total - pago)}`)),
          h('div', { class: 'actions' },
            h('button', { class: 'btn', title: 'Mês anterior', onclick: () => mover(-1) }, '‹'),
            h('button', { class: 'btn', onclick: () => { state.calMes = null; render(); } }, 'Hoje'),
            h('button', { class: 'btn', title: 'Próximo mês', onclick: () => mover(1) }, '›'))),
        h('div', { class: 'cal' }, ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map(d => h('div', { class: 'cal-sem' }, d)), dias)),
      h('p', { class: 'small muted' }, 'O dia do vencimento é definido na aba Contrato de cada imóvel. O arquivo .ics é uma fotografia: exporte de novo quando os valores mudarem.')),
  ];
}

function verificarNotificacao() {
  const cfg = state.data.settings.alertas;
  const hoje = hojeISO();
  if (!cfg.notificar || cfg.ultimaNotificacao === hoje) return;
  const al = E.alertas(state.data, ctx());
  if (!al.length) return;
  const corpo = al.slice(0, 3).map(x => `${x.titulo} — ${x.imovel}: ${x.valor == null ? '' : `${brl(x.valor)}, `}${x.texto || E.textoDias(x.dias)}`).join('\n') + (al.length > 3 ? `\ne mais ${al.length - 3}` : '');
  cfg.ultimaNotificacao = hoje;
  salvar();
  window.api.notificar('Vencimentos dos seus imóveis', corpo).catch(() => {});
}

// ================= ATUALIZAÇÕES =================
async function verificarAtualizacao({ manual = false } = {}) {
  const cfg = state.data.settings.atualizacoes ||= { avisar: true, ignorada: null, notificada: null };
  if (!cfg.avisar && !manual) return;
  const r = await window.api.verificarAtualizacao().catch(e => ({ erro: e.message }));
  state.atualizacao = r;
  const nova = r.ultima && E.versaoMaisNova(r.ultima, r.atual);
  if (nova && cfg.notificada !== r.ultima) {
    cfg.notificada = r.ultima; salvar();
    window.api.notificar('Nova versão do Do Contrato à Chave', `A versão ${r.ultima} está disponível no GitHub (você usa a ${r.atual}).`).catch(() => {});
  }
  if (manual) toast(r.erro ? 'Não foi possível verificar: ' + r.erro : nova ? `Versão ${r.ultima} disponível` : 'Você já está na versão mais recente');
  render();
}

// baixa a versão nova e reabre o app; o texto do andamento é trocado sem redesenhar a tela
let andamento = null;
window.api.aoAtualizar((p) => { andamento = p; if (p.fechando) fecharJa = true; // o app reabre em seguida e envia o que faltar
  pintarAndamento(); });
function pintarAndamento() {
  for (const el of document.querySelectorAll('.andamento')) el.textContent = andamento?.texto || '';
  for (const b of document.querySelectorAll('.atualizar')) { b.disabled = !!andamento; b.textContent = andamento ? 'Atualizando…' : 'Atualizar'; }
}
async function atualizarApp() {
  if (andamento) return;
  andamento = { texto: 'Começando…' }; pintarAndamento();
  try { await window.api.atualizar(); }
  catch (e) {
    andamento = null; pintarAndamento();
    abrirModal('Não foi possível atualizar', [h('p', null, msgErro(e) + '.'), h('p', { class: 'muted' }, 'O app continua na versão atual e seus dados não foram alterados. Você pode tentar de novo ou baixar pela página da versão.')],
      h('button', { class: 'btn primary', onclick: () => { $modal.close(); window.api.abrirGitHub(state.atualizacao.url).catch(er => toast(msgErro(er))); } }, 'Abrir página da versão'));
  }
}
const botaoAtualizar = (r) => r.podeAtualizar ? h('button', { class: 'btn sm primary atualizar', disabled: !!andamento, onclick: atualizarApp }, andamento ? 'Atualizando…' : 'Atualizar') : null;

function avisoVersao() {
  const r = state.atualizacao, cfg = state.data.settings.atualizacoes || {};
  if (!r?.ultima || !E.versaoMaisNova(r.ultima, r.atual) || cfg.ignorada === r.ultima || cfg.avisar === false) return null;
  return h('div', { class: 'aviso-versao', role: 'status' },
    h('span', null, h('b', null, `Nova versão ${r.ultima} disponível`), ` · você usa a ${r.atual} `, h('span', { class: 'andamento' }, andamento?.texto || '')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn sm', onclick: () => window.api.abrirGitHub(r.url).catch(e => toast(e.message)) }, 'Ver novidades'),
      botaoAtualizar(r),
      h('button', { class: 'btn sm ghost ignorar', title: 'Ignorar esta versão', 'aria-label': 'Ignorar esta versão', onclick: () => { cfg.ignorada = r.ultima; commit(); } }, '✕')));
}

// ================= COMENTÁRIOS =================
const TIPOS_COMENTARIO = ['Sugestão', 'Problema', 'Dúvida', 'Elogio'];
async function modalComentario() {
  const info = await window.api.info();
  if (!info.repositorio) {
    return abrirModal('Enviar comentário', h('p', null, 'O endereço do repositório no GitHub ainda não foi configurado nesta versão do app.'), null);
  }
  const tipo = h('select', null, TIPOS_COMENTARIO.map(t => h('option', { value: t }, t)));
  const titulo = h('input', { type: 'text', maxlength: 120, placeholder: 'Resumo em uma frase' });
  const msg = h('textarea', { rows: 6, maxlength: 4000, placeholder: 'Conte o que aconteceu ou o que você gostaria que o app fizesse' });
  const comInfo = h('input', { type: 'checkbox', checked: true });
  const erro = h('div', { class: 'small neg' });
  const limpar = () => { erro.textContent = ''; };
  titulo.addEventListener('input', limpar); msg.addEventListener('input', limpar);
  abrirModal('Enviar comentário', h('div', null,
    h('p', { class: 'hint' }, 'O comentário abre na página de Issues do projeto no GitHub, já preenchido. Para enviar, clique em "Submit new issue" com a sua conta do GitHub.'),
    h('div', { class: 'note warn' }, 'O comentário fica público. Não escreva valores, nomes, endereços ou outros dados pessoais.'),
    h('div', { class: 'form' },
      field('Tipo', tipo), field('Título', titulo, null, true), field('Mensagem', msg, null, true),
      h('label', { class: 'check field wide' }, comInfo, `Incluir a versão do app (${info.versao}) e do ${movel ? 'celular' : 'Windows'}`)),
    erro),
    h('button', { class: 'btn primary', onclick: async () => {
      if (!titulo.value.trim() || !msg.value.trim()) { erro.textContent = 'Preencha o título e a mensagem.'; return; }
      const corpo = msg.value.trim() + (comInfo.checked ? `\n\n---\nApp: ${info.versao} · ${info.sistema}` : '');
      const url = `https://github.com/${info.repositorio}/issues/new?title=${encodeURIComponent(`[${tipo.value}] ${titulo.value.trim()}`)}&body=${encodeURIComponent(corpo)}`;
      try { await window.api.abrirComentario(url); $modal.close(); toast('Página do GitHub aberta no navegador'); }
      catch (e) { erro.textContent = 'Não foi possível abrir o GitHub: ' + e.message.replace(/^.*Error: /, ''); }
    } }, 'Abrir no GitHub'));
}

// ================= DOCUMENTOS =================
const CATEGORIAS_ANEXO = ['Contrato', 'Boleto', 'Comprovante', 'Nota fiscal', 'Escritura / registro', 'Avaliação', 'Foto da obra', 'Vistoria', 'Outro'];
const msgErro = (e) => e.message.replace(/^.*Error: /, '');
async function anexar(p, { categoria = 'Contrato', parcelaId = null, ref } = {}) {
  try {
    const novos = await window.api.anexar(p.id);
    if (!novos.length) return 0;
    (p.anexos ||= []).push(...novos.map(a => ({ id: E.novoId(), ...a, categoria, parcelaId, ...(ref ? { ref } : {}), data: hojeISO() })));
    commit();
    toast(`${novos.length} documento(s) anexado(s)`);
    return novos.length;
  } catch (e) { toast('Erro ao anexar: ' + msgErro(e)); return 0; }
}
const abrirAnexo = (p, a) => window.api.abrirAnexo(p.id, a.arquivo).catch(e => toast('Não foi possível abrir: ' + msgErro(e)));
const anexosDe = (p, parId) => (p.anexos || []).filter(a => a.parcelaId === parId);

function listaAnexosParcela(p, parId) {
  const box = h('div', { class: 'field wide' });
  const pintar = () => box.replaceChildren(h('label', null, 'Boleto e comprovante'),
    ...anexosDe(p, parId).map(a => h('div', null, h('button', { class: 'link', onclick: () => abrirAnexo(p, a) }, `📎 ${a.nome}`))),
    h('div', null, h('button', { class: 'btn sm', onclick: async () => { if (await anexar(p, { categoria: 'Comprovante', parcelaId: parId })) pintar(); } }, '+ Anexar arquivo')));
  pintar();
  return box;
}

function abaDocumentos(p) {
  const lista = [...(p.anexos || [])].sort((a, b) => b.data.localeCompare(a.data));
  const par = Object.fromEntries(p.parcelas.map(x => [x.id, x]));
  const cat = h('select', { style: { width: 'auto' } }, CATEGORIAS_ANEXO.map(x => h('option', { value: x }, x)));
  const remover = async (a) => {
    try {
      await window.api.removerAnexo(p.id, a.arquivo);
      p.anexos = p.anexos.filter(x => x.id !== a.id);
      commit();
    } catch (e) { toast('Erro: ' + msgErro(e)); }
  };
  return [
    h('div', { class: 'card' }, h('h2', null, 'Documentos'),
      h('p', { class: 'hint' }, 'Contrato, boletos, comprovantes e notas fiscais. O app guarda uma cópia com o mesmo nome, na pasta do imóvel; o arquivo original não é alterado. Guarde aqui as notas de reforma: elas comprovam o custo para o Imposto de Renda.'),
      h('div', { class: 'inline' }, cat, h('button', { class: 'btn primary', onclick: () => anexar(p, { categoria: cat.value }) }, '+ Anexar documento'))),
    lista.length ? h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['Documento', 'Categoria', 'Parcela', 'Anexado em'].map(t => h('th', null, t)), h('th', { class: 'num' }, 'Tamanho'), h('th'))),
      h('tbody', null, lista.map(a => h('tr', null,
        h('td', null, h('button', { class: 'link', onclick: () => abrirAnexo(p, a) }, a.nome)),
        h('td', null, inSelect(a, 'categoria', CATEGORIAS_ANEXO.map(x => [x, x]))),
        h('td', { class: 'muted' }, par[a.parcelaId] ? `${E.TIPOS_PARCELA[par[a.parcelaId].tipo]} ${E.fmtMes(par[a.parcelaId].vencimento)}` : ''),
        h('td', null, fmtData(a.data)),
        h('td', { class: 'num muted' }, `${num(Math.max(1, a.tamanho / 1024), 0)} KB`),
        h('td', { class: 'num' }, h('button', { class: 'btn sm ghost danger', title: 'Remover', onclick: () => confirmar(`Remover "${a.nome}"? A cópia do app vai para a Lixeira, e o documento também sai da pasta de backup e do Google Drive.`, () => remover(a), 'Remover') }, '✕')))))))
      : h('div', { class: 'card empty' }, h('p', null, 'Nenhum documento anexado.')),
  ];
}

// ================= IMÓVEL =================
function viewImovel() {
  const p = imovel(state.view.id);
  if (!p) { state.view = { tipo: 'painel' }; return viewPainel(); }
  const abas = [['resumo', 'Resumo'], ['parcelas', 'Parcelas'], ['previsao', 'Previsão'], ['financiamento', 'Financiamento'], ['custos', 'Custos extras'], ['analise', 'Análise e venda'], ['obra', 'Obra e chaves'], ['aluguel', 'Aluguel'], ['documentos', 'Documentos'], ['contrato', 'Contrato']];
  const aba = state.view.aba || 'resumo';
  const corpo = { resumo: abaResumo, parcelas: abaParcelas, previsao: abaPrevisao, financiamento: abaFinanciamento, custos: abaCustos, analise: abaAnalise, obra: X.abaObra, aluguel: X.abaAluguel, documentos: abaDocumentos, contrato: abaContrato }[aba](p);
  const sub = [p.unidade, p.construtora, p.cidade && `${p.cidade}/${p.uf}`, p.venda?.data ? `Vendido em ${fmtData(p.venda.data)}` : null].filter(Boolean).join(' · ');
  return [
    pageHead(p.nome || 'Sem nome', sub || 'Complete os dados na aba Contrato', p.parcelas.length ? h('button', { class: 'btn', onclick: () => X.pdfImovel(p) }, 'Relatório em PDF') : null),
    h('div', { class: 'tabs' }, abas.map(([k, l]) => h('button', { class: 'tab' + (k === aba ? ' active' : ''), onclick: () => go('imovel', p.id, k) }, l))),
    h('div', { class: 'page-body' }, corpo),
  ];
}

function avisosIndice(p) {
  const out = [];
  const keyObra = E.indexKey(p, 'obra');
  if (p.indiceObra === 'CUB' && !E.UFS_CUB_CBIC.includes(p.uf)) {
    out.push(h('div', { class: 'note warn' }, `O CUB de ${p.uf} não é publicado no portal da CBIC, então não dá para buscar automaticamente. Informe os valores mensais na tela Índices (entrada manual).`));
  }
  for (const k of [keyObra, E.indexKey(p, 'pos')].filter(Boolean)) {
    if (state.idx.erros[k]) out.push(h('div', { class: 'note bad' }, `Falha ao atualizar ${E.nomeIndice(k)}: ${state.idx.erros[k]}`));
    else if (!state.data.indices[k] && !state.idx.carregando) out.push(h('div', { class: 'note warn' }, `Ainda não há dados de ${E.nomeIndice(k)}. Os valores usam uma projeção de 5% a.a. até a atualização.`));
  }
  const soma = E.somaContrato(p);
  if (p.parcelas.length && p.valorTotal && Math.abs(soma - p.valorTotal) > p.valorTotal * 0.01) {
    out.push(h('div', { class: 'note warn' }, `As parcelas somam ${brl(soma)}, mas o contrato é de ${brl(p.valorTotal)} (diferença de ${brl(Math.abs(p.valorTotal - soma))}). Enquanto não baterem, o saldo devedor e o lucro estimado ficam errados.`));
  }
  if (!p.mesBase && keyObra) out.push(h('div', { class: 'note warn' }, 'Informe o "Mês-base do índice" na aba Contrato para calcular a correção.'));
  return out;
}

function abaResumo(p) {
  const c = ctx();
  const a = analisePadrao(p, c);
  const ps = E.calcularParcelas(p, c);
  const prox = ps.filter(x => !x.pago && x.status !== 'transferida').slice(0, 6);
  const ini = E.addMonths(c.hoje, -12), fim = E.addMonths(c.hoje, 23);
  const fluxo = E.fluxoMensal([p], c, ini, fim);
  const keyObra = E.indexKey(p, 'obra');
  const nObra = keyObra ? c.get(keyObra) : null;
  if (!p.parcelas.length) {
    return [avisosIndice(p), h('div', { class: 'card empty' }, h('h2', null, 'Nenhuma parcela cadastrada'),
      h('p', null, 'Cadastre as parcelas mensais, os balões e a parcela das chaves.'),
      h('button', { class: 'btn primary', onclick: () => modalSerie(p) }, 'Gerar parcelas'), ' ',
      h('button', { class: 'btn', onclick: () => go('imovel', p.id, 'contrato') }, 'Revisar contrato'))];
  }
  return [
    avisosIndice(p),
    h('div', { class: 'tiles' },
      tile('Valor do contrato', brl0(p.valorTotal || a.totalBaseContrato), `Parcelas somam ${brl0(a.totalBaseContrato)} (valores-base)`),
      tile('Pago até agora', brl0(a.totalPagoParcelas), `${a.parcelasPagas} de ${a.parcelasTotal} parcelas · ${pct(a.pctPago, 0)}`),
      tile('Correção já paga', brl0(a.correcaoPaga), `Acima do valor-base das parcelas pagas`),
      tile('Saldo devedor hoje', brl0(a.saldoHoje), 'Parcelas futuras corrigidas até hoje'),
      tile('Ainda a pagar (previsto)', brl0(a.totalPrevistoRestante), p.financiamento ? 'Inclui juros e seguros do banco' : 'Com projeção do índice'),
    ),
    h('div', { class: 'card' }, h('div', { class: 'progress' }, h('i', { style: { width: `${Math.round(a.pctPago * 100)}%` } })),
      h('div', { class: 'inline small muted', style: { justifyContent: 'space-between', marginTop: '6px' } }, h('span', null, `${pct(a.pctPago, 1)} pago`), h('span', null, p.dataChaves ? `Chaves previstas: ${E.fmtMes(p.dataChaves)}` : ''))),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' }, h('h2', null, 'Pagamentos (12 meses atrás → 24 à frente)'), h('p', { class: 'hint' }, 'Tom mais claro = já realizado'), graficoBarras(fluxo.map(l => l.mes), fluxo, { hoje: c.hoje })),
      h('div', { class: 'card' },
        h('h2', null, 'Próximas parcelas'), h('p', { class: 'hint' }, nObra ? `${E.nomeIndice(keyObra)} · último dado: ${E.fmtMes(nObra.ultimo) || '—'} · projeção ${pct(nObra.taxa, 2)} ao mês` : 'Sem correção monetária'),
        h('div', { class: 'table-wrap' }, h('table', null,
          h('thead', null, h('tr', null, h('th', null, 'Venc.'), h('th', null, 'Tipo'), h('th', { class: 'num' }, 'Valor-base'), h('th', { class: 'num' }, 'Corrigido'), h('th', null, 'Status'), h('th', null, ''))),
          h('tbody', null, prox.map(par => h('tr', null,
            h('td', null, E.fmtMes(par.vencimento)), h('td', null, E.TIPOS_PARCELA[par.tipo]),
            h('td', { class: 'num muted' }, brl(par.valorBase)), h('td', { class: 'num' }, brl(par.valorCorrigido)),
            h('td', null, badge(par.status)), h('td', { class: 'num' }, h('button', { class: 'btn sm', onclick: () => modalPagar(p, par) }, 'Pagar')))))))),
    ),
  ];
}

// ---------- parcelas ----------
function abaParcelas(p) {
  const c = ctx();
  const todas = E.calcularParcelas(p, c);
  const f = state.filtroParcelas;
  const lista = todas.filter(x => f === 'todas' || (f === 'pagas' ? x.pago : (!x.pago && x.status !== 'transferida')));
  const soma = (arr, k) => arr.reduce((s, x) => s + Number(x[k] || 0), 0);
  return [
    avisosIndice(p),
    h('div', { class: 'inline', style: { justifyContent: 'space-between', marginBottom: '12px' } },
      segmented([['todas', `Todas (${todas.length})`], ['abertas', 'A pagar'], ['pagas', 'Pagas']], f, (v) => { state.filtroParcelas = v; render(); }),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => exportarCsvParcelas(p, todas) }, 'Exportar CSV'),
        h('button', { class: 'btn', onclick: () => X.modalAntecipar(p) }, 'Antecipar…'),
        h('button', { class: 'btn', onclick: () => modalParcela(p, null) }, '+ Parcela avulsa'),
        h('button', { class: 'btn primary', onclick: () => modalSerie(p) }, 'Gerar série (mensais / balões)'))),
    lista.length ? h('div', { class: 'table-wrap tall' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Vencimento'), h('th', null, 'Tipo'), h('th', null, 'Descrição'), h('th', { class: 'num' }, 'Valor-base'), h('th', { class: 'num' }, 'Fator'), h('th', { class: 'num' }, 'Corrigido / previsto'), h('th', null, 'Status'), h('th', { class: 'num' }, 'Pago em'), h('th', { class: 'num' }, 'Valor pago'), h('th', null, ''))),
      h('tbody', null, lista.map(par => h('tr', null,
        h('td', null, E.fmtMes(par.vencimento)),
        h('td', { class: 'nowrap' }, h('span', { class: 'inline', style: { flexWrap: 'nowrap' } }, h('i', { class: 'dot', style: { background: CORES_TIPO[par.tipo] } }), E.TIPOS_PARCELA[par.tipo])),
        h('td', { class: 'muted' }, par.descricao || '', anexosDe(p, par.id).length ? h('span', { title: 'Tem documento anexado' }, ' 📎') : null),
        h('td', { class: 'num' }, brl(par.valorBase)),
        h('td', { class: 'num muted' }, par.corrige === false ? 'fixo' : num(par.fator, 4)),
        h('td', { class: 'num' }, brl(par.valorCorrigido)),
        h('td', null, badge(par.status)),
        h('td', { class: 'num' }, par.pago ? fmtData(par.pago.data) : ''),
        h('td', { class: 'num' }, par.pago ? brl(par.pago.valor) : '', diferencaPaga(p, par, c)),
        h('td', { class: 'num' },
          !par.pago && par.status !== 'transferida' ? h('button', { class: 'btn sm', onclick: () => modalPagar(p, par) }, 'Pagar') : null, ' ',
          h('button', { class: 'btn sm ghost', title: 'Editar', onclick: () => modalParcela(p, par) }, '✎'))))),
      h('tfoot', null, h('tr', { class: 'row-sum' }, h('td', { colspan: 3 }, `${lista.length} parcela(s)`), h('td', { class: 'num' }, brl(soma(lista, 'valorBase'))), h('td'), h('td', { class: 'num' }, brl(soma(lista, 'valorCorrigido'))), h('td'), h('td'), h('td', { class: 'num' }, brl(lista.filter(x => x.pago).reduce((s, x) => s + Number(x.pago.valor || 0), 0))), h('td'))))) :
      h('div', { class: 'card empty' }, h('p', null, 'Nenhuma parcela neste filtro.')),
    h('p', { class: 'small muted', style: { marginTop: '10px' } }, 'Valor-base = valor da parcela no contrato, na data-base do índice. Fator = correção acumulada do índice desde o mês-base (com a defasagem do contrato). "Estimada" = usa índice ainda não publicado (projetado).'),
  ];
}

/** Mostra quanto a parcela paga ficou acima ou abaixo do valor calculado pelo índice. */
function diferencaPaga(p, par, c) {
  if (!par.pago || par.estimado || par.antecipada || par.corrige === false || par.origem === 'financiamento') return null;
  const r = conferirCobranca(p, par, c, par.pago.valor);
  return r && !r.bate ? h('span', { class: 'dif', title: `Calculado pelo índice: ${brl(r.esperado)}. A diferença pode ser multa por atraso ou desconto.` }, `${r.diferenca > 0 ? '+' : '−'}${num(Math.abs(r.diferenca))}`) : null;
}

function exportarCsvParcelas(p, lista) {
  const n = (v) => v == null || v === '' ? '' : Number(v).toFixed(2).replace('.', ',');
  const linhas = [['Vencimento', 'Tipo', 'Descrição', 'Valor-base', 'Fator', 'Valor corrigido', 'Status', 'Pago em', 'Valor pago']];
  for (const x of lista) linhas.push([x.vencimento, E.TIPOS_PARCELA[x.tipo], /^[=+\-@\t\r]/.test(x.descricao || '') ? `'${x.descricao}` : x.descricao || '', // no Excel, texto nunca vira fórmula
     n(x.valorBase), String(x.fator.toFixed(6)).replace('.', ','), n(x.valorCorrigido), x.status, x.pago ? fmtData(x.pago.data) : '', x.pago ? n(x.pago.valor) : '']);
  const csv = linhas.map(l => l.map(v => /[;"\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v).join(';')).join('\r\n');
  window.api.exportarCsv(`parcelas-${(p.nome || 'imovel').replace(/[^\w-]+/g, '_')}.csv`, csv).then(r => r && toast('Arquivo CSV exportado'));
}

function modalPagar(p, par) {
  if (movel) return go('pagar', p.id, par.id);
  const orig = p.parcelas.find(x => x.id === par.id);
  const f = { data: hojeISO(), valor: Math.round(par.valorCorrigido * 100) / 100 };
  const inp = campoDinheiro(f.valor);
  const dt = h('input', { type: 'date', value: f.data });
  const conf = X.conferencia(p, par, inp, dt), codigo = X.campoCodigo(p, par.id, (r) => { if (r.valor && !r.outroMes) { inp.value = num(r.valor); inp.dispatchEvent(new Event('change')); } });
  abrirModal(`Registrar pagamento — ${E.TIPOS_PARCELA[par.tipo]} ${E.fmtMes(par.vencimento)}`,
    h('div', null,
      h('p', { class: 'hint' }, `Valor calculado: ${brl(par.valorCorrigido)}${par.estimado ? ' (com índice projetado)' : ''}. Digite o valor do boleto: o app confere se a cobrança está certa.`),
      h('div', { class: 'form' }, field('Data do pagamento', dt), field('Valor do boleto (R$)', inp), h('div', { class: 'field wide' }, conf), codigo, listaAnexosParcela(p, par.id))),
    h('button', { class: 'btn primary', onclick: () => {
      if (!E.lerDinheiro(inp.value)) return toast('Informe o valor pago');
      orig.pago = { data: dt.value || hojeISO(), valor: E.lerDinheiro(inp.value) };
      $modal.close(); commit(); toast('Pagamento registrado');
    } }, 'Confirmar pagamento'));
}

function modalParcela(p, par) {
  const novo = !par;
  const orig = novo ? null : p.parcelas.find(x => x.id === par.id);
  const t = novo ? { tipo: 'balao', vencimento: E.addMonths(ctx().hoje, 1), valorBase: 0, descricao: '', corrige: true, pago: null } : { ...orig, pago: orig.pago ? { ...orig.pago } : null };
  const tipo = h('select', null, Object.entries(E.TIPOS_PARCELA).map(([k, l]) => h('option', { value: k, selected: k === t.tipo }, l)));
  const venc = h('input', { type: 'month', value: t.vencimento });
  const val = campoDinheiro(t.valorBase || null);
  const desc = h('input', { type: 'text', value: t.descricao || '' });
  const corr = h('input', { type: 'checkbox', checked: t.corrige !== false });
  const pagoChk = h('input', { type: 'checkbox', checked: !!t.pago });
  const pData = h('input', { type: 'date', value: t.pago?.data || hojeISO() });
  const pVal = campoDinheiro(t.pago ? t.pago.valor : null);
  abrirModal(novo ? 'Nova parcela' : 'Editar parcela',
    h('div', { class: 'form' },
      field('Tipo', tipo), field('Vencimento', venc),
      field('Valor-base (R$)', val, 'Valor no contrato, antes da correção'), field('Descrição', desc),
      h('label', { class: 'check field wide' }, corr, 'Corrigir pelo índice do contrato'),
      h('label', { class: 'check field wide' }, pagoChk, 'Já paga'),
      field('Pago em', pData), field('Valor pago (R$)', pVal, 'Vazio = valor corrigido'), novo ? null : listaAnexosParcela(p, orig.id)),
    [!novo ? h('button', { class: 'btn danger', style: { marginRight: 'auto' }, onclick: () => { $modal.close(); confirmar('Excluir esta parcela?', () => { p.parcelas = p.parcelas.filter(x => x.id !== orig.id); commit(); }); } }, 'Excluir') : null,
      h('button', { class: 'btn primary', onclick: () => {
        if (!venc.value) return toast('Informe o vencimento'); // antes de mexer na parcela
        const alvo = orig || { id: E.novoId() };
        Object.assign(alvo, { tipo: tipo.value, vencimento: venc.value, valorBase: E.lerDinheiro(val.value), descricao: desc.value, corrige: corr.checked });
        if (pagoChk.checked) {
          const valor = pVal.value.trim() ? E.lerDinheiro(pVal.value) : (par ? Math.round(par.valorCorrigido * 100) / 100 : alvo.valorBase);
          alvo.pago = { data: pData.value || hojeISO(), valor };
        } else alvo.pago = null;
        if (novo) p.parcelas.push(alvo);
        $modal.close(); commit();
      } }, 'Salvar')]);
}

const MAX_SERIE = 600; // 50 anos de parcelas mensais
function modalSerie(p) {
  const hoje = ctx().hoje;
  const tipo = h('select', null, Object.entries(E.TIPOS_PARCELA).map(([k, l]) => h('option', { value: k, selected: k === 'mensal' }, l)));
  const ini = h('input', { type: 'month', value: E.addMonths(hoje, 1) });
  const qtd = h('input', { type: 'number', min: 1, max: MAX_SERIE, value: 36 });
  const intervalo = h('select', null, [[1, 'Mensal'], [2, 'Bimestral'], [3, 'Trimestral'], [6, 'Semestral'], [12, 'Anual']].map(([v, l]) => h('option', { value: v }, l)));
  const val = campoDinheiro();
  const desc = h('input', { type: 'text', placeholder: 'ex.: Parcela, Balão anual…' });
  const pagasAte = h('input', { type: 'month' });
  tipo.addEventListener('change', () => { if (tipo.value === 'balao') { intervalo.value = '12'; qtd.value = 3; } else if (tipo.value === 'mensal') { intervalo.value = '1'; qtd.value = 36; } else { intervalo.value = '1'; qtd.value = 1; } });
  abrirModal('Gerar série de parcelas',
    h('div', null,
      h('p', { class: 'hint' }, 'Cria várias parcelas iguais de uma vez (ex.: 36 mensais, ou 3 balões anuais). Os valores são os do contrato; a correção é calculada automaticamente.'),
      h('div', { class: 'form' },
        field('Tipo', tipo), field('Periodicidade', intervalo),
        field('Primeiro vencimento', ini), field('Quantidade', qtd),
        field('Valor-base de cada (R$)', val), field('Descrição', desc),
        field('Marcar como pagas até (opcional)', pagasAte, 'Para parcelas antigas: marca como pagas pelo valor corrigido. Depois você pode ajustar cada uma.', true))),
    h('button', { class: 'btn primary', onclick: () => {
      const quantidade = Math.floor(Number(qtd.value));
      if (!ini.value || !(quantidade > 0) || !E.lerDinheiro(val.value)) return toast('Preencha início, quantidade e valor');
      if (quantidade > MAX_SERIE) return toast(`Confira a quantidade: o máximo é ${MAX_SERIE} parcelas por vez`);
      const novas = E.gerarSerie({ tipo: tipo.value, inicio: ini.value, quantidade, intervalo: Number(intervalo.value), valor: E.lerDinheiro(val.value), descricao: desc.value });
      p.parcelas.push(...novas);
      if (pagasAte.value) {
        const c = ctx();
        const calc = Object.fromEntries(E.calcularParcelas(p, c).map(x => [x.id, x]));
        for (const n of novas) if (n.vencimento <= pagasAte.value) n.pago = { data: E.dataVencimento(p, n.vencimento), valor: Math.round(calc[n.id].valorCorrigido * 100) / 100 };
      }
      $modal.close(); commit(); toast(`${novas.length} parcela(s) criada(s)`);
    } }, 'Gerar'));
}

// ---------- previsão ----------
let destacada = null; // continua destacada quando a tela é redesenhada
/** Linha de tabela que fica marcada ao clicar, para acompanhar os valores. Uma por vez. */
function linhaDestacavel(chave, ...celulas) {
  const marcar = (tr, sim) => { tr.classList.toggle('destacada', sim); tr.setAttribute('aria-selected', sim); };
  const alternar = () => { const sim = destacada !== chave; destacada = sim ? chave : null; for (const x of tr.parentNode.children) marcar(x, sim && x === tr); };
  const tr = h('tr', { tabindex: 0, onclick: alternar, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternar(); } } }, celulas);
  marcar(tr, destacada === chave);
  return tr;
}
function abaPrevisao(p) {
  const c = ctx();
  const st = state.data.settings;
  const N = Number(st.mesesPrevisao || 24);
  const ultima = (p.parcelas || []).map(x => x.vencimento).sort().at(-1) || c.hoje;
  const fim = N === 999 ? (ultima > c.hoje ? ultima : c.hoje) : E.addMonths(c.hoje, N - 1);
  const fluxo = E.fluxoMensal([p], c, c.hoje, fim);
  const tipos = ORDEM_TIPOS.filter(t => fluxo.some(l => l.porTipo[t]));
  const total = fluxo.reduce((s, l) => s + l.previsto, 0);
  const keys = [E.indexKey(p, 'obra'), p.dataChaves && E.indexKey(p, 'pos')].filter(Boolean);
  const cenario = st.projecao.cenario || 'base';
  return [
    avisosIndice(p),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null, h('h2', null, 'Previsão de pagamentos'), h('p', { class: 'hint' }, keys.map(k => { const n = c.get(k); return `${E.nomeIndice(k)}: publicado até ${E.fmtMes(n.ultimo) || '—'}, depois projeta ${pct(n.taxa, 2)} a.m. (${pct(Math.pow(1 + n.taxa, 12) - 1, 1)} a.a.)`; }).join(' · ') || 'Sem correção monetária')),
        h('div', { class: 'actions' },
          segmented([['otimista', 'Otimista'], ['base', 'Base'], ['pessimista', 'Pessimista']], cenario, (v) => { st.projecao.cenario = v; commit(); }),
          h('select', { onchange: (e) => { st.mesesPrevisao = Number(e.target.value); commit(); } }, [[12, '12 meses'], [24, '24 meses'], [36, '36 meses'], [60, '60 meses'], [999, 'Até o fim']].map(([v, l]) => h('option', { value: v, selected: v === N }, l))))),
      h('p', { class: 'small muted' }, 'Cenários: otimista = metade da inflação projetada; pessimista = 1,5× a projetada. O cenário vale para todo o app.'),
      graficoBarras(fluxo.map(l => l.mes), fluxo)),
    h('p', { class: 'small muted' }, `${window.api.telas ? 'Toque' : 'Clique'} em um mês para destacar a linha. Faça de novo para tirar o destaque.`),
    h('div', { class: 'table-wrap tall' }, h('table', { class: 'tabela-previsao' },
      h('thead', null, h('tr', null, h('th', null, 'Mês'), tipos.map(t => h('th', { class: 'num' }, E.TIPOS_PARCELA[t])), h('th', { class: 'num' }, 'Total do mês'), h('th', { class: 'num' }, 'Acumulado'), h('th', null, 'Índice'))),
      h('tbody', null, (() => { let acc = 0; return fluxo.filter(l => l.previsto || l.pago).map(l => { acc += l.previsto; return linhaDestacavel(`${p.id} ${l.mes}`,
        h('td', null, E.fmtMes(l.mes)), tipos.map(t => h('td', { class: 'num' }, l.porTipo[t] ? brl(l.porTipo[t]) : '')),
        h('td', { class: 'num' }, h('b', null, brl(l.previsto + l.pago))), h('td', { class: 'num muted' }, brl(acc)),
        h('td', null, l.estimado ? badge('estimada') : badge('prevista'))); }); })()),
      h('tfoot', null, h('tr', { class: 'row-sum' }, h('td', null, 'Total'), tipos.map(t => h('td', { class: 'num' }, brl(fluxo.reduce((s, l) => s + (l.porTipo[t] || 0), 0)))), h('td', { class: 'num' }, brl(total)), h('td'), h('td'))))),
  ];
}

// ---------- financiamento ----------
function abaFinanciamento(p) {
  const c = ctx();
  const d = state.data;
  const fin = p.simFin = { meses: 360, sistema: 'SAC', mip: 0.025, dfi: 0.0066, tarifa: 25, custosPct: 5, ...p.simFin };
  const vazio = (v) => v === '' || v == null;
  const serieTx = d.indices.TXIMOB?.valores || {};
  const mesTx = Object.keys(serieTx).sort().at(-1);
  const taxaMedia = mesTx ? serieTx[mesTx] : null;
  const trMedia = d.indices.TR ? E.taxaProjetada('TR', d.indices.TR) * 100 : 0;
  const chaves = E.chavesEmAberto(p, c);
  const saldo = vazio(fin.saldo) ? chaves.total : Number(fin.saldo);
  const proprio = Number(fin.proprio || 0) + Number(fin.fgts || 0);
  const valor = Math.max(0, saldo - proprio);
  const avaliacao = E.ultimaAvaliacao(p);
  const valorImovel = avaliacao ? Number(avaliacao.valor) : Number(p.valorTotal || 0) * E.fatorCorrecao({ ...p, jurosPosChaves: 0 }, chaves.mes, c).fator;
  const taxa = vazio(fin.taxa) ? taxaMedia : Number(fin.taxa);
  const base = {
    valor, taxaAnual: taxa ?? NaN, meses: Math.min(420, Number(fin.meses) || 0), tr: (vazio(fin.tr) ? trMedia : Number(fin.tr)) / 100,
    mip: Number(fin.mip || 0), dfi: Number(fin.dfi || 0), valorImovel, tarifa: Number(fin.tarifa || 0), extra: Number(fin.extra || 0),
  };
  const sac = E.simularFinanciamento({ ...base, sistema: 'SAC' });
  const price = E.simularFinanciamento({ ...base, sistema: 'Price' });
  const sel = fin.sistema === 'Price' ? price : sac;
  const ltv = valorImovel ? valor / valorImovel : 0;
  const prazo = (n) => `${n} meses (${num(n / 12, n % 12 ? 1 : 0)} anos)`;
  const renda = Number(fin.renda || 0);
  const custosChaves = valorImovel * Number(fin.custosPct || 0) / 100;

  const form = h('div', { class: 'card' },
    h('h2', null, 'Dados do financiamento'),
    h('p', { class: 'hint' }, `Chaves em ${E.fmtMes(chaves.mes)}. Campos vazios usam o valor sugerido.`),
    h('div', { class: 'form' },
      field('Saldo a pagar nas chaves (R$)', inMoney(fin, 'saldo', { allowEmpty: true, placeholder: num(chaves.total) }), chaves.lista.length ? 'Vazio = parcela das chaves já corrigida até lá' : 'Nenhuma parcela do tipo "Chaves" em aberto'),
      field('Recursos próprios (R$)', inMoney(fin, 'proprio', { allowEmpty: true })),
      field('FGTS (R$)', inMoney(fin, 'fgts', { allowEmpty: true }), 'Confirme com o banco se você e o imóvel podem usar'),
      field('Juros (% ao ano, efetiva)', inNum(fin, 'taxa', { step: 0.01, min: 0, placeholder: taxaMedia != null ? num(taxaMedia) : 'ex.: 11' }), taxaMedia != null ? `Vazio = média do mercado em ${E.fmtMes(mesTx)} (Banco Central)` : 'Informe a taxa do banco'),
      field('TR (% ao mês)', inNum(fin, 'tr', { step: 0.01, min: 0, placeholder: num(trMedia, 3) }), 'Vazio = média dos últimos 12 meses. Use 0 se o contrato for prefixado'),
      field('Prazo (meses)', inNum(fin, 'meses', { step: 12, min: 1 }), 'Até 420 meses (35 anos)'),
      field('Amortização extra por mês (R$)', inMoney(fin, 'extra', { allowEmpty: true }), 'Opcional: reduz o prazo'),
      field('Renda familiar bruta (R$)', inMoney(fin, 'renda', { allowEmpty: true }), 'Opcional: compara com a parcela')),
    h('details', { class: 'small', style: { marginTop: '14px' } }, h('summary', null, 'Seguros, tarifa e custos de cartório'),
      h('p', { class: 'muted' }, 'Valores de referência meus, não do seu banco. Troque pelos da proposta: o seguro MIP muda bastante com a idade.'),
      h('div', { class: 'form' },
        field('Seguro MIP (% ao mês do saldo)', inNum(fin, 'mip', { step: 0.001, min: 0 }), 'Morte e invalidez'),
        field('Seguro DFI (% ao mês do imóvel)', inNum(fin, 'dfi', { step: 0.0001, min: 0 }), 'Danos ao imóvel'),
        field('Tarifa mensal (R$)', inMoney(fin, 'tarifa')),
        field('ITBI e cartório (% do imóvel)', inNum(fin, 'custosPct', { step: 0.5, min: 0 }), 'Varia por cidade e estado'))));
  // mantém a seção aberta quando a tela redesenha
  const det = form.querySelector('details');
  det.open = !!state.finDetalhes;
  det.addEventListener('toggle', () => { state.finDetalhes = det.open; });

  if (!sac) return [form, h('div', { class: 'card empty' }, h('p', null, valor > 0 ? 'Informe juros e prazo para simular.' : 'Não há saldo a financiar. Cadastre a parcela das chaves ou informe o saldo.'))];

  const linha = (rotulo, fn, melhorMenor) => {
    const [a, b] = [fn(sac), fn(price)];
    const cel = (v, outro) => h('td', { class: 'num' }, melhorMenor && v.n < outro.n - 0.005 ? h('b', { class: 'pos' }, v.t) : v.t);
    return h('tr', null, h('td', null, rotulo), cel(a, b), cel(b, a));
  };
  const din = (k) => (x) => ({ n: x[k], t: brl(x[k]) });
  const semExtra = base.extra ? E.simularFinanciamento({ ...base, extra: 0, sistema: fin.sistema }) : null;
  const n = Math.max(sac.meses, price.meses);
  const meses = Array.from({ length: n }, (_, i) => E.addMonths(chaves.mes, i + 1));
  const serie = (x, k) => meses.map((_, i) => x.linhas[i]?.[k] ?? null);
  const graf = (k) => graficoLinhas(meses.map(E.fmtMes), [{ nome: 'SAC', cor: COR_GRAFICO.s[0], dados: serie(sac, k) }, { nome: 'Price', cor: COR_GRAFICO.s[1], dados: serie(price, k) }]);
  const anos = [];
  for (const l of sel.linhas) {
    const a = anos[Math.floor((l.n - 1) / 12)] ||= { parcela: l.parcela, juros: 0, amort: 0, encargos: 0, pago: 0 };
    a.juros += l.juros; a.amort += l.amortizacao + l.extra; a.encargos += l.encargos; a.pago += l.desembolso; a.saldo = l.saldo;
  }

  const ap = p.financiamento;
  const podeAplicar = chaves.lista.length && valor <= chaves.total + 0.01;
  const aplicar = () => {
    if (!E.aplicarFinanciamento(p, ctx(), sel)) return toast('Não foi possível aplicar o financiamento');
    commit(); toast('Financiamento incluído na previsão');
  };
  const cardPlano = h('div', { class: 'card' },
    h('h2', null, ap ? 'Financiamento incluído no seu plano' : 'Incluir no meu plano de pagamento'),
    ap ? [
      h('p', { class: 'hint' }, `${ap.sistema}, ${brl(ap.valor)} em ${prazo(ap.meses)}, a partir de ${E.fmtMes(E.addMonths(ap.mes, 1))}. As parcelas são estimativas: ao pagar, registre o valor do boleto. Mudanças feitas acima só valem para o plano depois de remover e incluir de novo.`),
      h('button', { class: 'btn danger', onclick: () => confirmar('Remover as parcelas do financiamento e voltar à parcela original das chaves?', () => {
        if (E.desfazerFinanciamento(p)) { commit(); toast('Plano original restaurado'); }
        else toast('Há parcelas já pagas. Desmarque os pagamentos antes de remover.');
      }, 'Remover') }, 'Remover do plano')]
      : [h('p', { class: 'hint' }, podeAplicar
        ? `A parte financiada das chaves (${brl(valor)}) sai do plano e entram ${sel.meses} parcelas ${sel.sistema} na previsão, no calendário e nos alertas. Dá para desfazer.`
        : chaves.lista.length ? 'O valor financiado é maior que a parcela das chaves cadastrada. Ajuste o saldo para poder incluir.' : 'Cadastre uma parcela do tipo "Chaves" para poder incluir.'),
      h('button', { class: 'btn primary', disabled: !podeAplicar, onclick: aplicar }, `Incluir financiamento ${sel.sistema}`)]);

  return [
    form,
    ltv > 0.8 ? h('div', { class: 'note warn' }, `Você financiaria ${pct(ltv, 0)} do valor do imóvel. Bancos costumam limitar a cerca de 80% ou menos: confirme o limite antes de contar com esse valor.`) : null,
    h('div', { class: 'tiles' },
      tile('Valor financiado', brl0(valor), `${pct(ltv, 0)} do valor do imóvel`),
      tile('Dinheiro no dia das chaves', brl0(proprio + custosChaves), `Entrada ${brl0(proprio)} + ITBI e cartório ${brl0(custosChaves)}`),
      tile(`Primeira parcela (${sel.sistema})`, brl0(sel.primeira), renda ? `${pct(sel.primeira / renda, 0)} da renda informada` : `Renda de ${brl0(sel.primeira / 0.3)} para ficar em 30%`, renda && sel.primeira / renda > 0.3 ? 'bad' : ''),
      semExtra ? tile('Com a amortização extra', `${semExtra.meses - sel.meses} meses a menos`, `Economia de ${brl0(semExtra.totalPago - sel.totalPago)} no total`, 'good') : null),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'SAC × Price'), h('p', { class: 'hint' }, `SAC: a parcela começa maior e cai. Price: começa menor, mas paga mais juros${base.tr ? '; com a TR, a parcela sobe ao longo do tempo' : ' e a parcela fica estável'}. Em verde, o menor valor.`)),
        segmented([['SAC', 'Usar SAC'], ['Price', 'Usar Price']], fin.sistema, (v) => { fin.sistema = v; commit(); })),
      h('div', { class: 'table-wrap' }, h('table', { class: 'comparar' },
        h('thead', null, h('tr', null, h('th'), h('th', { class: 'num' }, 'SAC'), h('th', { class: 'num' }, 'Price'))),
        h('tbody', null,
          linha('Primeira parcela', din('primeira'), true), linha('Última parcela', din('ultima'), true),
          linha('Prazo', (x) => ({ n: x.meses, t: prazo(x.meses) })),
          linha('Total de juros', din('totalJuros'), true), linha('Correção pela TR', din('totalCorrecao'), true),
          linha('Seguros e tarifas', din('totalEncargos'), true), linha('Total pago', din('totalPago'), true),
          linha('Custo efetivo total (CET) estimado', (x) => ({ n: x.cet, t: `${pct(x.cet)} a.a.` })),
          linha('Renda para a 1ª parcela ser 30%', (x) => ({ n: x.primeira, t: brl(x.primeira / 0.3) }), true))))),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' }, h('h2', null, 'Valor da parcela'), h('p', { class: 'hint' }, 'Com seguros e tarifa, sem a amortização extra'), graf('parcela')),
      h('div', { class: 'card' }, h('h2', null, 'Saldo devedor'), h('p', { class: 'hint' }, 'Quanto falta pagar ao banco'), graf('saldo'))),
    cardPlano,
    h('div', { class: 'table-wrap tall' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, `Ano (${sel.sistema})`), ['1ª parcela do ano', 'Juros', 'Amortização', 'Seguros e tarifas', 'Pago no ano', 'Saldo no fim'].map(t => h('th', { class: 'num' }, t)))),
      h('tbody', null, anos.map((a, i) => h('tr', null, h('td', null, `${i + 1}º`), [a.parcela, a.juros, a.amort, a.encargos, a.pago, a.saldo].map(v => h('td', { class: 'num' }, brl(v)))))))),
    h('p', { class: 'small muted', style: { marginTop: '10px' } }, 'Simulação para comparar cenários, não é proposta de crédito. Taxa, seguros e aprovação dependem do banco e do seu perfil.'),
  ];
}

// ---------- custos ----------
function abaCustos(p) {
  p.custos = p.custos || [];
  const n = { data: hojeISO(), categoria: 'ITBI', descricao: '', valor: '' };
  const cat = h('select', null, CATEGORIAS_CUSTO.map(cn => h('option', { value: cn }, cn)));
  const dt = h('input', { type: 'date', value: n.data });
  const desc = h('input', { type: 'text', placeholder: 'Opcional' });
  const val = campoDinheiro();
  const lista = [...p.custos].sort((a, b) => b.data.localeCompare(a.data));
  const porCat = {};
  for (const cst of p.custos) porCat[cst.categoria] = (porCat[cst.categoria] || 0) + Number(cst.valor || 0);
  return [
    h('div', { class: 'card' },
      h('h2', null, 'Adicionar custo'), h('p', { class: 'hint' }, 'Tudo que você paga além das parcelas: ITBI, escritura, registro, condomínio, IPTU, reforma… Entra no cálculo do lucro e da rentabilidade.'),
      h('div', { class: 'inline', style: { alignItems: 'flex-end' } },
        field('Data', dt), field('Categoria', cat), field('Descrição', desc), field('Valor (R$)', val),
        h('button', { class: 'btn primary', onclick: () => {
          if (!E.lerDinheiro(val.value)) return toast('Informe o valor');
          p.custos.push({ id: E.novoId(), data: dt.value || hojeISO(), categoria: cat.value, descricao: desc.value, valor: E.lerDinheiro(val.value) });
          commit(); toast('Custo adicionado');
        } }, 'Adicionar'))),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Categoria'), h('th', null, 'Descrição'), h('th', { class: 'num' }, 'Valor'), h('th', { title: 'Soma ao custo do imóvel e reduz o imposto na venda' }, 'Abate no IR'), h('th'))),
        h('tbody', null, lista.length ? lista.map(cst => h('tr', null, h('td', null, fmtData(cst.data)), h('td', null, cst.categoria), h('td', { class: 'muted' }, cst.descricao), h('td', { class: 'num' }, brl(cst.valor)),
          h('td', null, h('input', { type: 'checkbox', checked: E.custoEntraNoIR(cst), 'aria-label': 'Abate no IR', onchange: (e) => { cst.noIR = e.target.checked; commit(); } })),
          h('td', { class: 'num' }, h('button', { class: 'btn sm ghost danger', onclick: () => confirmar('Excluir este custo?', () => { p.custos = p.custos.filter(x => x.id !== cst.id); commit(); }) }, '✕')))) :
          h('tr', null, h('td', { colspan: 6, class: 'muted' }, 'Nenhum custo extra cadastrado.'))),
        h('tfoot', null, h('tr', { class: 'row-sum' }, h('td', { colspan: 3 }, 'Total'), h('td', { class: 'num' }, brl(E.totalCustos(p))), h('td'), h('td'))))),
      h('div', { class: 'card' }, h('h2', null, 'Por categoria'), h('p', { class: 'hint' }, '"Abate no IR" vem marcado para ITBI, escritura, registro, corretagem da compra e reforma. Só vale com comprovante.'), h('div', { class: 'kv', style: { marginTop: '10px' } },
        Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [h('span', null, k), h('span', null, brl(v))]),
        h('span', { class: 'total' }, 'Total'), h('span', { class: 'total' }, brl(E.totalCustos(p)))))),
  ];
}

// ---------- análise ----------
/** Resultado em euros: só aparece para quem registra remessas. */
function cardEuro(p, a, futura) {
  const todas = state.data.remessas || [];
  if (!todas.length || !a.investido) return null;
  const e = a.emEuro, tem = (id) => todas.filter(r => E.partesRemessa(r).some(x => x.imovelId === id)).length, soltas = tem(null), minhas = tem(p.id);
  const cor = (n) => n >= 0 ? 'pos' : 'neg';
  const linha = (rotulo, valor, classe = '') => [h('span', { class: classe.includes('total') ? 'total' : '' }, rotulo), h('span', { class: classe }, valor)];
  return h('div', { class: 'card resultado-euro' },
    h('h2', null, 'Resultado em euros'),
    h('p', { class: 'hint' }, 'O mesmo resultado de cima, convertido para euro. Não muda o lucro em reais nem o IR.'),
    !e ? h('p', { class: 'muted' }, 'Falta a cotação do euro para algum mês. Atualize os índices.') : [
      h('div', { class: 'tiles' },
        tile('Investido', eur(e.investido), `${brl0(a.investido)} a ${cotacao(e.cotacaoMedia)} em média`),
        tile(a.vendido ? 'Recebido líquido' : 'Receberia líquido', eur(e.recebido), `${brl0(a.recebidoLiquido)} a ${cotacao(e.cotacaoFim)}`),
        tile(a.vendido ? 'Lucro em euros' : 'Lucro estimado em euros', eur(e.lucro), `${pct(e.roi, 1)} sobre o investido · em reais: ${pct(a.roi, 1)}`, e.lucro >= 0 ? 'good' : 'bad'),
        tile('Rentabilidade em euros (TIR)', e.tir != null ? `${pct(e.tir, 1)} a.a.` : '—', a.tir != null ? `Em reais: ${pct(a.tir, 1)} a.a.` : '')),
      h('div', { class: 'kv', style: { maxWidth: '560px' } },
        linha(a.aluguel ? 'Ganho com o imóvel e os aluguéis' : 'Ganho com o imóvel', eur(e.doImovel), cor(e.doImovel)),
        linha('Ganho ou perda com o câmbio', eur(e.doCambio), cor(e.doCambio)),
        linha('= Lucro em euros', eur(e.lucro), 'total ' + cor(e.lucro))),
      h('p', { class: 'small muted', style: { marginTop: '12px' } },
        `${pct(e.pctCoberto, 0)} do investido (${brl0(e.coberto)}) usa a cotação das suas remessas${minhas ? '' : ', porque nenhuma está ligada a este imóvel'}. O restante usa a cotação média do mês de cada pagamento (Banco Central). `
        + (futura ? 'Como a venda é futura, o valor recebido usa a última cotação: ela pode mudar até lá.' : 'O valor recebido usa a cotação do mês da venda; no mês atual, a última disponível.'))],
    soltas ? h('div', { class: 'note', style: { marginTop: '12px' } }, `${soltas} remessa(s) sem imóvel escolhido, no todo ou em parte: esse valor não entra nesta conta. `,
      h('button', { class: 'btn sm', onclick: () => go('remessas') }, 'Escolher o imóvel')) : null);
}

function abaAnalise(p) {
  const c = ctx();
  p.simulacao = p.simulacao || {};
  const st = state.data.settings;
  const corrSim = p.simulacao.corretagemPct === '' || p.simulacao.corretagemPct == null ? st.corretagemPct : p.simulacao.corretagemPct;
  const a = E.analisar(p, c, {
    corretagemPct: corrSim, valorMercado: p.simulacao.valor || null, dataSimulacao: p.simulacao.data || null,
    isencao: p.simulacao.isencao, valorReinvestido: p.simulacao.valorReinvestido, remessas: state.data.remessas,
  });
  const futura = !a.vendido && a.fim > c.hojeData;
  const ganhouCdi = a.vsCdi >= 0;
  const labels = a.serie.map(s => E.fmtMes(s.mes));
  const venda = p.venda || {};
  const vendaForm = { data: venda.data || hojeISO(), valor: venda.valor ?? '', corretagem: venda.corretagem ?? '', outrosCustos: venda.outrosCustos ?? '', saldoQuitado: venda.saldoQuitado ?? '', ir: venda.ir ?? '', isencao: venda.isencao || '', valorReinvestido: venda.valorReinvestido ?? '', residencia: venda.residencia || st.residencia || 'brasil' };
  const av = { data: hojeISO(), valor: '', fonte: '' };
  const avs = [...(p.avaliacoes || [])].sort((x, y) => y.data.localeCompare(x.data));

  // o mesmo dinheiro, nas mesmas datas, em outras aplicações
  const comparar = [
    [a.vendido ? 'Este imóvel' : 'Este imóvel (se vendesse)', a.retorno, `Depois de corretagem, saldo devedor e IR${a.aluguel ? ', com os aluguéis' : ''}`],
    ['CDI', a.cdiLiquido, 'Líquido de IR'],
    ['Euro', a.euro, 'Sem descontar IR nem taxas'],
    ['Bitcoin', a.bitcoin, 'Sem descontar IR nem taxas'],
  ];
  const cardComparar = h('div', { class: 'card comparar-ativos' },
    h('h2', null, 'E se o mesmo dinheiro estivesse em…'),
    h('p', { class: 'hint' }, `Cada pagamento aplicado no mês em que saiu do seu bolso. Euro e bitcoin usam a média do mês na compra e a última cotação no fim${futura ? '; como a venda é futura, a cotação de hoje é mantida' : ''}. Mostra o que já aconteceu, não o que vai acontecer.`),
    h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Onde'), h('th', { class: 'num' }, 'Teria'), h('th', { class: 'num' }, 'Resultado'), h('th', { class: 'num' }, 'Sobre o investido'), h('th', { class: 'num' }, 'Diferença para o imóvel'), h('th', null, 'Observação'))),
      h('tbody', null, comparar.map(([nome, valor, obs], i) => valor == null || !a.investido
        ? h('tr', null, h('td', null, h('b', null, nome)), h('td', { class: 'muted', colspan: 5 }, a.investido ? 'Sem cotação para todo o período' : 'Registre pagamentos para comparar'))
        : h('tr', null, h('td', null, h('b', null, nome)), h('td', { class: 'num' }, brl0(valor)),
          h('td', { class: 'num ' + (valor >= a.investido ? 'pos' : 'neg') }, brl0(valor - a.investido)),
          h('td', { class: 'num' }, pct(valor / a.investido - 1, 1)),
          h('td', { class: 'num' }, i ? brl0(valor - a.retorno) : '—'), h('td', { class: 'small muted' }, obs)))))));

  return [
    a.vendido ? h('div', { class: 'note' }, `Imóvel vendido em ${fmtData(p.venda.data)}. Os números abaixo são o resultado real do investimento.`) :
      h('div', { class: 'note' }, `Simulação: "se eu vendesse ${futura ? `em ${fmtData(a.fim)}` : 'hoje'}" (base: ${a.origemValor}).${futura ? ' Considera pagas, pelo valor previsto, as parcelas que vencem até lá.' : ''} Cadastre avaliações de mercado ou simule um valor abaixo para ficar mais realista.`),
    h('div', { class: 'tiles' },
      tile('Total investido', brl0(a.investido), `Parcelas ${brl0(a.totalPagoParcelas)} + custos ${brl0(a.custos)}`),
      tile(a.vendido ? 'Recebido líquido' : 'Receberia líquido', brl0(a.recebidoLiquido), 'Após corretagem, saldo devedor e IR'),
      tile(a.vendido ? 'Lucro' : 'Lucro estimado', brl0(a.lucro), a.roi != null ? `${pct(a.roi, 1)} sobre o investido` : '', a.lucro >= 0 ? 'good' : 'bad'),
      tile('Rentabilidade (TIR)', a.tir != null ? `${pct(a.tir, 1)} a.a.` : '—', a.tir != null ? `${pct(Math.pow(1 + a.tir, 1 / 12) - 1, 2)} ao mês` : 'Precisa de pagamentos registrados'),
      tile('Mesmo dinheiro no CDI', brl0(a.cdiLiquido), `Líquido de IR · bruto ${brl0(a.cdiBruto)}`),
      tile(ganhouCdi ? 'Ganhou do CDI por' : 'Perdeu para o CDI por', brl0(Math.abs(a.vsCdi)), 'Imóvel líquido − CDI líquido', ganhouCdi ? 'good' : 'bad'),
    ),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' },
        h('h2', null, 'Investido acumulado × mesmo valor em outras aplicações'),
        h('p', { class: 'hint' }, 'Cada pagamento aplicado no mês em que saiu do seu bolso (valores brutos, antes do IR)'),
        a.serie.length ? graficoLinhas(labels, [
          { nome: 'Investido acumulado', cor: COR_GRAFICO.s[0], dados: a.serie.map(s => s.investido) },
          { nome: 'CDI', cor: COR_GRAFICO.s[1], dados: a.serie.map(s => s.cdi) },
          ...(a.euro != null ? [{ nome: 'Euro', cor: COR_GRAFICO.s[4], dados: a.serie.map(s => s.eur) }] : []),
          ...(a.bitcoin != null ? [{ nome: 'Bitcoin', cor: COR_GRAFICO.s[3], dados: a.serie.map(s => s.btc) }] : []),
        ], { pontoFinal: { nome: a.vendido ? 'Recebido na venda (líquido)' : 'Receberia (líquido)', cor: COR_GRAFICO.s[2], valor: a.recebidoLiquido } }) :
          h('p', { class: 'muted' }, 'Registre pagamentos para ver a evolução.')),
      h('div', { class: 'card' },
        h('h2', null, 'Composição do resultado'),
        h('div', { class: 'kv', style: { marginTop: '12px' } },
          h('span', null, a.vendido ? 'Valor de venda' : `Valor de mercado (${a.origemValor})`), h('span', null, brl(a.valorMercado)),
          h('span', null, '(−) Corretagem'), h('span', null, brl(-a.corretagem)),
          a.custosVenda ? [h('span', null, '(−) Outros custos da venda'), h('span', null, brl(-a.custosVenda))] : null,
          h('span', null, `(−) IR sobre ganho de capital (${a.irInformado ? 'informado' : 'estimado'})`), h('span', null, brl(-a.ir)),
          h('span', null, '(−) Saldo devedor quitado / transferido'), h('span', null, brl(-a.saldoQuitado)),
          h('span', { class: 'total' }, '= Recebido líquido'), h('span', { class: 'total' }, brl(a.recebidoLiquido)),
          a.aluguel ? [h('span', null, '(+) Aluguéis, sem taxas e imposto'), h('span', null, brl(a.aluguel))] : null,
          h('span', null, '(−) Parcelas pagas'), h('span', null, brl(-a.totalPagoParcelas)),
          h('span', null, '(−) Custos extras'), h('span', null, brl(-a.custos)),
          h('span', { class: 'total' }, '= Lucro'), h('span', { class: 'total ' + (a.lucro >= 0 ? 'pos' : 'neg') }, brl(a.lucro)),
        ),
        !a.vendido ? h('div', { style: { marginTop: '16px' } },
          h('h2', null, 'Simular venda'),
          h('div', { class: 'inline', style: { marginTop: '8px' } },
            field('Data da venda', inDate(p.simulacao, 'data')),
            field('Vender por (R$)', inMoney(p.simulacao, 'valor', { allowEmpty: true, placeholder: 'usar avaliação' })),
            field('Corretagem (%)', inNum(p.simulacao, 'corretagemPct', { step: 0.5, min: 0, placeholder: `${st.corretagemPct} (padrão)` })),
            c.residencia === 'exterior' ? null : camposIsencao(p.simulacao, true)),
          h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => X.modalDistrato(p) }, 'E se eu desistir da compra? Simular distrato'))) : null)),
    cardEuro(p, a, futura),
    cardComparar,
    cardIR(a),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'card' },
        h('h2', null, 'Avaliações de mercado'), h('p', { class: 'hint' }, 'Quanto o imóvel vale hoje (anúncios de unidades parecidas, avaliação da construtora, corretor). A mais recente é usada na simulação.'),
        h('div', { class: 'inline', style: { alignItems: 'flex-end', marginBottom: '12px' } },
          field('Data', inDate(av, 'data', { rerender: false })), field('Valor (R$)', inMoney(av, 'valor', { rerender: false })), field('Fonte', inText(av, 'fonte', { rerender: false, placeholder: 'ex.: anúncio, corretor' })),
          h('button', { class: 'btn', onclick: () => { if (!Number(av.valor)) return toast('Informe o valor'); (p.avaliacoes = p.avaliacoes || []).push({ id: E.novoId(), ...av }); commit(); } }, 'Adicionar')),
        avs.length ? h('div', { class: 'table-wrap' }, h('table', null, h('tbody', null, avs.map(x => h('tr', null, h('td', null, fmtData(x.data)), h('td', { class: 'muted' }, x.fonte || ''), h('td', { class: 'num' }, brl(x.valor)),
          h('td', { class: 'num' }, h('button', { class: 'btn sm ghost danger', onclick: () => { p.avaliacoes = p.avaliacoes.filter(y => y.id !== x.id); commit(); } }, '✕')))))))
          : h('p', { class: 'muted small' }, 'Nenhuma avaliação ainda.')),
      h('div', { class: 'card' },
        h('h2', null, a.vendido ? 'Venda registrada' : 'Registrar venda'),
        h('p', { class: 'hint' }, 'Ao vender, as parcelas ainda não pagas ficam com o comprador (ou são quitadas). Marque antes como pagas as que você pagou.'),
        h('div', { class: 'form' },
          field('Data da venda', inDate(vendaForm, 'data', { rerender: false })),
          field('Valor de venda (R$)', inMoney(vendaForm, 'valor', { rerender: false })),
          field('Corretagem paga (R$)', inMoney(vendaForm, 'corretagem', { rerender: false })),
          field('Outros custos da venda (R$)', inMoney(vendaForm, 'outrosCustos', { rerender: false }), 'Taxa de cessão, certidões…'),
          field('Saldo devedor quitado (R$)', inMoney(vendaForm, 'saldoQuitado', { rerender: false, allowEmpty: true, placeholder: 'automático' }), 'Vazio = calcula pelas parcelas em aberto. Use 0 se o comprador assumiu e o valor de venda já é só o seu ágio.'),
          field('Onde você morava no dia da venda', inSelect(vendaForm, 'residencia', X.RESIDENCIAS, { rerender: false })),
          camposIsencao(vendaForm, false),
          field('IR pago (R$)', inMoney(vendaForm, 'ir', { rerender: false, allowEmpty: true, placeholder: 'automático' }), 'Vazio = usa a estimativa do app. Preencha com o valor do DARF depois de pagar.')),
        h('div', { class: 'actions', style: { marginTop: '14px' } },
          h('button', { class: 'btn primary', onclick: () => {
            if (!vendaForm.data || !Number(vendaForm.valor)) return toast('Informe data e valor de venda');
            p.venda = { ...vendaForm }; commit(); toast(a.vendido ? 'Venda atualizada' : 'Venda registrada. O imóvel agora fica em Imóveis vendidos');
          } }, a.vendido ? 'Atualizar venda' : 'Registrar venda'),
          a.vendido ? h('button', { class: 'btn danger', onclick: () => confirmar('Desfazer o registro de venda?', () => { p.venda = null; commit(); }, 'Desfazer') }, 'Desfazer venda') : null))),
  ];
}

const ISENCOES = [['', 'Nenhuma'], ['unico', 'Único imóvel, até R$ 440 mil'], ['reinvestimento', 'Comprar outro em 180 dias']];
function camposIsencao(obj, rerender) {
  return [field('Isenção', inSelect(obj, 'isencao', ISENCOES, { rerender })),
    !rerender || obj.isencao === 'reinvestimento' ? field('Valor reinvestido (R$)', inMoney(obj, 'valorReinvestido', { rerender, allowEmpty: true, placeholder: 'tudo' }), 'Só para a isenção dos 180 dias') : null];
}
function cardIR(a) {
  const i = a.irEstimado;
  return h('div', { class: 'card' },
    h('h2', null, 'Imposto de Renda sobre o ganho'), h('p', { class: 'hint' }, i.fora ? 'Estimativa para pessoa física que mora fora do Brasil. ' : 'Estimativa para pessoa física que mora no Brasil. ', h('button', { class: 'link', onclick: () => go('imposto') }, 'Mudar')),
    i.aviso ? h('div', { class: 'note warn' }, i.aviso) : null,
    h('div', { class: 'kv' },
      h('span', null, 'Valor de venda − corretagem'), h('span', null, brl(i.valorLiquido)),
      h('span', null, 'Custo: parcelas pagas + saldo quitado'), h('span', null, brl(-(i.custoAquisicao - i.custosDedutiveis))),
      h('span', null, 'Custo: extras que abatem no IR'), h('span', null, brl(-i.custosDedutiveis)),
      h('span', { class: 'total' }, '= Ganho de capital'), h('span', { class: 'total' }, brl(i.ganhoBruto)),
      i.fora ? null : [h('span', null, `Redução por tempo (fator ${num(i.fator, 4)})`), h('span', null, brl(i.ganhoReduzido - i.ganhoBruto))],
      i.fracaoIsenta ? [h('span', null, `Parte isenta (${pct(i.fracaoIsenta, 0)})`), h('span', null, brl(i.baseCalculo - i.ganhoReduzido))] : null,
      h('span', null, 'Base de cálculo'), h('span', null, brl(i.baseCalculo)),
      h('span', { class: 'total' }, '= IR estimado'), h('span', { class: 'total ir-total' }, brl(i.imposto))),
    i.fracaoIsenta ? h('p', { class: 'small pos' }, `Economia com a isenção: ${brl(i.semIsencao - i.imposto)}`) : null,
    h('p', { class: 'small muted' }, i.fora ? (i.imposto ? `Vence no dia da venda (${fmtData(i.vencimento)}); quem paga é você ou seu procurador no Brasil.` : '') : [i.imposto ? `DARF até ${fmtData(i.vencimento)} (último dia útil do mês seguinte à venda; confira feriados). ` : '', `Prazo para reinvestir: ${fmtData(i.prazoReinvestir)}.`]),
    h('details', { class: 'small' }, h('summary', null, 'Regras usadas'), h('ul', null, (i.fora ? [
      'Alíquota de 15% até R$ 5 milhões de ganho; 17,5%, 20% e 22,5% só nas faixas acima.',
      'Sem a redução por tempo e sem as isenções de quem mora no Brasil (IN SRF 208/2002, art. 26, § 5º). Há quem discuta isso na Justiça.',
      'Custo sem comprovante conta como zero: guarde boletos, comprovantes e contrato.',
      'O país onde você mora também pode cobrar imposto sobre o ganho.', 'Confirme com um contador.'] : [
      'Alíquota de 15% até R$ 5 milhões de ganho; 17,5%, 20% e 22,5% só nas faixas acima.',
      'Único imóvel: venda até R$ 440 mil, sendo o único que você tem e sem ter vendido outro nos últimos 5 anos.',
      '180 dias: venda de imóvel residencial com compra de outro residencial no Brasil. Vale uma vez a cada 5 anos; se usar só parte do dinheiro, a isenção é proporcional.',
      'Não considera venda recebida em parcelas.',
      'O cálculo oficial é feito no programa GCAP da Receita. Confirme com um contador.']).map(t => h('li', null, t)))));
}

// ---------- contrato ----------
function abaContrato(p) {
  const uf = p.uf;
  const multi = ['MG', 'PR'].includes(uf) && p.indiceObra === 'CUB';
  if (multi && !state.sinduscons[uf]) {
    state.sinduscons[uf] = 'carregando';
    window.api.sinduscons(uf).then(o => { state.sinduscons[uf] = o; render(); }).catch(() => { state.sinduscons[uf] = []; });
  }
  const sp = state.data.settings.sindusconPorUf;
  const sinds = Array.isArray(state.sinduscons[uf]) ? state.sinduscons[uf] : [];
  const reIdx = { checarIndices: true };
  return [
    h('div', { class: 'card' },
      h('h2', null, 'Identificação'),
      h('div', { class: 'form', style: { marginTop: '12px' } },
        field('Nome do imóvel', inText(p, 'nome')),
        field('Unidade / torre', inText(p, 'unidade', { placeholder: 'ex.: Apto 1203, Torre B' })),
        field('Construtora', inText(p, 'construtora')),
        field('Cidade', inText(p, 'cidade')),
        field('Estado (UF)', inSelect(p, 'uf', E.UFS.map(u => [u, u]), reIdx), p.indiceObra === 'CUB' && !E.UFS_CUB_CBIC.includes(p.uf) ? 'CUB deste estado não está na CBIC: informe manualmente em Índices.' : null),
        field('Data do contrato', inDate(p, 'dataContrato')),
        field('Valor total do imóvel (R$)', inMoney(p, 'valorTotal', { placeholder: 'ex.: 650.000,00' }), 'Preço de compra no contrato'),
        field('Dia do vencimento', inNum(p, 'diaVencimento', { step: 1, min: 1, placeholder: '10' }), 'Dia do mês em que as parcelas vencem (usado nos alertas)'),
      )),
    h('div', { class: 'card' },
      h('h2', null, 'Correção monetária durante a obra'),
      h('p', { class: 'hint' }, 'Confira no contrato qual índice corrige as parcelas e qual mês é a base (geralmente o índice do mês anterior à assinatura).'),
      h('div', { class: 'form' },
        field('Índice da obra', inSelect(p, 'indiceObra', INDICES_OBRA, reIdx)),
        p.indiceObra === 'CUB' ? field('Projeto-padrão do CUB', inSelect(p, 'cubProjeto', Object.keys(E.CUB_PROJETOS).map(k => [k, k]), reIdx), 'Contratos costumam usar R8-N (residencial, 8 pav., padrão normal)') : null,
        p.indiceObra === 'CUB' ? field('Tipo de CUB', inSelect(p, 'cubDesoneracao', [['sem', 'Sem desoneração (padrão)'], ['com', 'Com desoneração da mão de obra']], reIdx)) : null,
        multi ? field('Sinduscon responsável', h('select', { onchange: (e) => { sp[uf] = e.target.value; delete state.data.indices[E.indexKey(p, 'obra')]; commit({ checarIndices: true }); } },
          h('option', { value: '' }, sinds.length ? 'Automático (principal do estado)' : 'Carregando…'), sinds.map(s => h('option', { value: s.id, selected: sp[uf] === s.id }, s.nome))), `${uf} tem mais de um Sinduscon que calcula o CUB`) : null,
        field('Mês-base do índice', inMonth(p, 'mesBase'), 'Mês do índice usado na assinatura (valores-base das parcelas estão nesse índice)'),
        field('Defasagem (meses)', inSelect(p, 'defasagem', [[0, '0 — índice do próprio mês'], [1, '1 — índice do mês anterior'], [2, '2 — índice de 2 meses antes'], [3, '3 meses']]), 'Quantos meses antes do vencimento é o índice usado'),
        field('Multa por atraso (%)', inNum(p, 'multaAtraso', { step: 0.5, min: 0, placeholder: '2' }), 'Cobrada uma vez sobre a parcela atrasada. Vazio = 2%, o mais comum'),
        field('Juros por atraso (% ao mês)', inNum(p, 'jurosAtraso', { step: 0.1, min: 0, placeholder: '1' }), 'Contados por dia. Vazio = 1%, o mais comum'),
        h('label', { class: 'check field' }, h('input', { type: 'checkbox', checked: !!p.semDeflacao, onchange: (e) => { p.semDeflacao = e.target.checked; commit(); } }), 'Não aplicar deflação (fator mínimo 1)'),
      )),
    h('div', { class: 'card' },
      h('h2', null, 'Depois das chaves'),
      h('p', { class: 'hint' }, 'Muitos contratos trocam o índice no habite-se (ex.: IGP-M ou IPCA + juros). Se você vai financiar no banco, use a aba Financiamento para simular e incluir as parcelas.'),
      h('div', { class: 'form' },
        field('Mês das chaves', inMonth(p, 'dataChaves')),
        field('Índice após as chaves', inSelect(p, 'indicePosChaves', INDICES_POS, reIdx)),
        field('Juros após as chaves (% ao mês)', inNum(p, 'jurosPosChaves', { step: 0.01, min: 0 }), 'Só se os valores-base das parcelas NÃO incluírem os juros (Tabela Price já calculada vem com juros)'),
      )),
    h('div', { class: 'card' },
      h('h2', null, 'Anotações'),
      h('textarea', { rows: 4, onchange: (e) => { p.notas = e.target.value; commit({ rerender: false }); } }, p.notas || '')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn danger', onclick: () => confirmar(`Excluir "${p.nome}" e todas as parcelas? Os documentos também saem da pasta de backup e do Google Drive. Os dados ainda podem ser recuperados pelas cópias diárias da pasta "backups".`, async () => {
        await Promise.all((p.anexos || []).map(a => window.api.removerAnexo(p.id, a.arquivo).catch(() => {}))); // vão para a Lixeira
        state.data.imoveis = state.data.imoveis.filter(x => x.id !== p.id); commit({ rerender: false }); go('painel');
      }) }, 'Excluir imóvel')),
  ];
}

// ================= ÍNDICES =================
function var12(serie) {
  const ms = Object.keys(serie?.valores || {}).sort();
  if (ms.length < 2) return null;
  const last = ms.at(-1);
  if (serie.tipo === 'taxa') return null;
  if (serie.tipo === 'percentual') return ms.slice(-12).reduce((a, m) => a * (1 + serie.valores[m] / 100), 1) - 1;
  const ant = serie.valores[E.addMonths(last, -12)];
  return ant ? serie.valores[last] / ant - 1 : null;
}

function viewIndices() {
  const d = state.data;
  const chaves = [...new Set([...E.indicesNecessarios(d), ...Object.keys(d.indices)])];
  const sel = state.idxSel && chaves.includes(state.idxSel) ? state.idxSel : chaves[0];
  const serie = d.indices[sel];
  const manual = { key: E.ATIVOS[sel] ? chaves[0] : sel, mes: E.addMonths(E.ym(), -1), valor: '' };
  const c = ctx();
  return [
    pageHead('Índices', 'Atualizados automaticamente ao abrir o app (Banco Central, CBIC e Mercado Bitcoin)', [
      h('button', { class: 'btn primary', disabled: state.idx.carregando, onclick: () => atualizarIndices({ forcar: true }) }, state.idx.carregando ? [h('span', { class: 'spin' }), ' Atualizando…'] : 'Atualizar agora')]),
    h('div', { class: 'page-body' },
      h('div', { class: 'table-wrap', style: { marginBottom: '16px' } }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Índice'), h('th', null, 'Fonte'), h('th', null, 'Último mês'), h('th', { class: 'num' }, 'Último valor'), h('th', { class: 'num' }, '12 meses'), h('th', { class: 'num' }, 'Projeção (a.m.)'), h('th', null, 'Atualizado'), h('th', null, ''))),
        h('tbody', null, chaves.map(k => {
          const s = d.indices[k];
          const ms = Object.keys(s?.valores || {}).sort();
          const last = ms.at(-1);
          const erro = state.idx.erros[k];
          return h('tr', null,
            h('td', null, h('b', null, E.nomeIndice(k))),
            h('td', { class: 'muted small' }, s?.fonte || (k.startsWith('CUB:') && !E.UFS_CUB_CBIC.includes(k.split(':')[1]) ? 'Manual (não disponível na CBIC)' : '—')),
            h('td', null, last ? E.fmtMes(last) : '—'),
            h('td', { class: 'num' }, last ? (s.tipo === 'nivel' ? `R$ ${num(s.valores[last])}/m²` : s.tipo === 'preco' ? brl(s.valores[last]) : `${num(s.valores[last])}%`) : '—'),
            h('td', { class: 'num' }, pct(var12(s), 2)),
            h('td', { class: 'num muted' }, s?.tipo === 'taxa' || E.ATIVOS[k] ? '—' : pct(c.get(k).taxa, 3)),
            h('td', { class: 'small ' + (erro ? 'neg' : 'muted') }, erro ? `Erro: ${erro}` : (s?.atualizadoEm ? new Date(s.atualizadoEm).toLocaleString('pt-BR') : 'manual')),
            h('td', { class: 'num' }, h('button', { class: 'btn sm ghost', onclick: () => { state.idxSel = k; render(); } }, 'Ver')));
        })))),
      h('div', { class: 'grid grid-2' },
        h('div', { class: 'card' },
          h('h2', null, `Histórico — ${E.nomeIndice(sel)}`),
          serie ? h('div', { class: 'table-wrap tall', style: { marginTop: '10px' } }, h('table', null,
            h('thead', null, h('tr', null, h('th', null, 'Mês'), h('th', { class: 'num' }, serie.tipo === 'nivel' ? 'R$/m²' : serie.tipo === 'preco' ? 'R$ (média do mês)' : 'Variação'), h('th', { class: 'num' }, 'Var. mês'), h('th', null, ''))),
            h('tbody', null, Object.keys(serie.valores).sort().reverse().slice(0, 60).map(m => {
              const v = serie.valores[m];
              const ant = serie.valores[E.addMonths(m, -1)];
              const preco = serie.tipo === 'nivel' || serie.tipo === 'preco';
              const vm = preco ? (ant ? v / ant - 1 : null) : serie.tipo === 'taxa' ? null : v / 100;
              return h('tr', null, h('td', null, E.fmtMes(m)), h('td', { class: 'num' }, preco ? num(v) : `${num(v)}%`), h('td', { class: 'num muted' }, pct(vm)),
                h('td', { class: 'small muted' }, serie.manuais?.[m] != null ? 'manual' : ''));
            })))) : h('p', { class: 'muted' }, 'Sem dados ainda.')),
        h('div', { class: 'card' },
          h('h2', null, 'Entrada manual'),
          h('p', { class: 'hint' }, 'Use para estados sem CUB na CBIC (SP, RS, MS, AL, AP, TO) ou para corrigir um valor. Valores manuais têm prioridade sobre os baixados.'),
          h('div', { class: 'form' },
            field('Índice', inSelect(manual, 'key', chaves.filter(k => !E.ATIVOS[k]).map(k => [k, E.nomeIndice(k)]), { rerender: false })),
            field('Mês', inMonth(manual, 'mes', { rerender: false })),
            field('Valor', mascaraDinheiro(inText(manual, 'valor', { rerender: false, placeholder: 'CUB em R$/m² ou variação em %' }), () => manual.key.startsWith('CUB:')))),
          h('div', { class: 'actions', style: { marginTop: '12px' } },
            h('button', { class: 'btn primary', onclick: () => {
              const v = manual.key.startsWith('CUB:') ? E.lerDinheiro(manual.valor) : parseNum(manual.valor);
              if (!manual.key || !manual.mes || !String(manual.valor).trim() || (manual.key.startsWith('CUB:') && v <= 0)) return toast('Preencha índice, mês e valor');
              const tipo = manual.key.startsWith('CUB:') ? 'nivel' : 'percentual';
              const s = d.indices[manual.key] = d.indices[manual.key] || { tipo, valores: {}, manuais: {}, fonte: 'Manual' };
              s.manuais = s.manuais || {};
              s.manuais[manual.mes] = v; s.valores[manual.mes] = v;
              state.idxSel = manual.key; commit(); toast('Valor salvo');
            } }, 'Salvar valor'),
            serie?.manuais && Object.keys(serie.manuais).length ? h('button', { class: 'btn', onclick: () => confirmar(`Remover os ${Object.keys(serie.manuais).length} valores manuais de ${E.nomeIndice(sel)}?`, () => {
              for (const m of Object.keys(serie.manuais)) delete serie.valores[m];
              serie.manuais = {}; commit(); atualizarIndices({ chaves: [sel], forcar: true });
            }, 'Remover') }, 'Remover valores manuais') : null),
          h('p', { class: 'small muted', style: { marginTop: '14px' } }, 'Fontes: CUB/m² — portal CBIC (cub.org.br), relatório "Evolução dos custos dos projetos-padrão". INCC-DI, INCC-M, IPCA, IGP-M, CDI, TR, juros imobiliários e euro (venda) — Banco Central, API SGS. Bitcoin — Mercado Bitcoin, preço em reais. No mês atual, euro e bitcoin mostram a última cotação.'))),
    ),
  ];
}

// ================= SALVAMENTO E GOOGLE DRIVE =================
const gd = { status: null, enviando: false, conferindo: false, pendente: false, timer: null, parte: null };
/** Há alteração que ainda não chegou ao Google Drive? */
const envioPendente = () => !!gd.status?.conectado && (sv.fase === 'salvando' || !!gd.timer || gd.pendente || (gd.enviando && !gd.conferindo));
function agendarDrive() {
  if (!gd.status?.conectado) return;
  clearTimeout(gd.timer);
  gd.timer = setTimeout(() => enviarDrive(), 2500); // junta as edições seguidas num envio só
}
/** Guarda só a versão que o Drive tem, sem contar como alteração nova. */
function gravarVersao() { if (!saveTimer) window.api.salvar(state.data).then(r => { if (r?.recarregar) { fecharJa = true; location.reload(); } }).catch(() => salvar()); }
/** Manda tudo de uma vez: documentos novos, dados, resumo e histórico. */
async function enviarDrive({ forcar = false, conferir = false } = {}) {
  if (!gd.status?.conectado) return null;
  clearTimeout(gd.timer); gd.timer = null;
  if (gd.enviando) { gd.pendente = true; return null; }
  gd.enviando = true; gd.conferindo = conferir; gd.parte = null; pintarSalvo();
  const antes = gd.status, enviados = structuredClone(state.data);
  let r;
  try { r = await window.api.drive.enviar(enviados, forcar, montarResumo(enviados, ctx()), conferir); } catch (e) { r = { ok: false, erro: msgErro(e) }; }
  if (r.dados) { // o celular ou outro aparelho tinha mudado algo: junta também o que a pessoa editou durante o envio
    trocarNoLugar(state.data, mesclar(enviados, state.data, r.dados)); state.data.sinc = r.dados.sinc;
    gd.pendente = true; commit({ checarIndices: true }); movel?.recebeu?.();
    if (r.mudou && (!conferir || forcar)) toast('Alterações de outro aparelho recebidas');
  } else if (r.rev) { state.data.sinc = r.rev; gravarVersao(); }
  gd.status = await window.api.drive.status();
  gd.enviando = gd.conferindo = false; gd.parte = null;
  if (gd.pendente) { gd.pendente = false; agendarDrive(); }
  pintarSalvo();
  if (r.repostos) toast(r.repostos === 1 ? '1 arquivo que faltava no Google Drive foi salvo de novo' : `${r.repostos} arquivos que faltavam no Google Drive foram salvos de novo`);
  if (!r.ok && r.erro && (forcar || r.erro !== antes.ultimoErro)) toast('Google Drive: ' + r.erro);
  if (gd.status.codigoAntigo !== antes.codigoAntigo || gd.status.registro !== antes.registro || gd.status.registroErro !== antes.registroErro) { if (state.view.tipo === 'config') agendarRender(); }
  return r;
}
// a conferência achou algo para enviar, ou mais uma parte chegou ao Drive
window.api.drive.aoProgredir((parte) => { if (!gd.enviando) return; gd.conferindo = false; gd.parte = parte; pintarSalvo(); });
/** Barrinha discreta: anda conforme os documentos chegam; sem documentos, só mostra que está em andamento. */
function barraEnvio() { const b = h('span', { class: 'barra-envio', 'aria-hidden': 'true' }, h('i')); ajustarBarra(b); return b; }
function ajustarBarra(b) { b.classList.toggle('solta', !gd.parte); b.firstChild.style.width = gd.parte ? `${Math.round(gd.parte * 100)}%` : ''; }
function horaDe(iso) {
  const d = new Date(iso), hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `às ${hora}` : `em ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hora}`;
}
function textoDrive() {
  const s = gd.status;
  if (!s?.conectado) return 'Nenhuma pasta conectada.';
  if (gd.enviando) return gd.conferindo ? 'Conferindo os arquivos no Google Drive…' : 'Salvando no Google Drive…';
  if (s.ultimoErro) return `O último envio falhou: ${s.ultimoErro}. Seus dados estão salvos ${AQUI}. O app tenta de novo na próxima alteração e ao abrir.`;
  const fora = s.grandes.length ? ` Ficou de fora, por passar de 35 MB: ${s.grandes.join(', ')}.` : '';
  const reg = s.registroErro && !s.codigoAntigo ? ` A cópia foi salva, mas a planilha de registro não: ${s.registroErro}.` : '';
  return s.ultimoEnvio ? `Último salvamento: ${new Date(s.ultimoEnvio).toLocaleString('pt-BR')}.${fora}${reg}` : 'Conectado, ainda sem cópia.';
}
/** Um status só no menu: junta o salvamento neste computador e no Google Drive. */
function indicadorSalvo() {
  const s = gd.status, on = s?.conectado, atencao = on && (s.codigoAntigo || s.registroErro);
  const [cls, icone, texto] = sv.fase === 'erro' ? ['err', '⚠', 'Não foi possível salvar']
    : sv.fase === 'salvando' || envioPendente() ? ['', h('span', { class: 'spin' }), 'Salvando…']
    : on && s.ultimoErro ? ['err', '⚠', 'Salvo no computador, mas não no Drive']
    : on && s.ultimoEnvio ? ['ok', '✓', `Tudo salvo ${horaDe(s.ultimoEnvio)}${atencao ? ' · veja o aviso' : ''}`]
    : sv.quando ? ['ok', '✓', `Salvo ${AQUI} ${horaDe(sv.quando)}`] : ['', '', ''];
  return h('button', { class: `salvo-ind ${cls}`, hidden: !texto, title: on ? textoDrive() : 'Seus dados ficam neste computador. Para ter uma cópia no Google Drive, abra Configurações.', 'aria-live': 'polite', onclick: () => go('config') }, icone, h('span', { class: 'salvo-txt' }, h('span', null, texto), on && texto === 'Salvando…' ? barraEnvio() : null));
}
function pintarSalvo() {
  const velho = document.querySelector('.salvo-ind'), novo = velho && indicadorSalvo();
  // mesmo status: não troca o botão, para a barra andar sem recomeçar
  if (velho && velho.className === novo.className && velho.textContent === novo.textContent && !!velho.querySelector('.barra-envio') === !!novo.querySelector('.barra-envio')) velho.title = novo.title;
  else velho?.replaceWith(novo);
  document.querySelectorAll('.barra-envio').forEach(ajustarBarra);
  const el = document.querySelector('.drive-status');
  if (el) { el.className = 'small drive-status ' + (gd.status?.ultimoErro && !gd.enviando ? 'neg' : 'muted'); el.textContent = textoDrive(); }
}
function modalNaoSalvou() {
  abrirModal('Sua última alteração ainda não foi salva', h('p', null, 'O arquivo de dados não aceitou a gravação. Outro programa pode estar usando o arquivo, ou o disco pode estar cheio. O app continua tentando.'),
    h('button', { class: 'btn danger', onclick: () => { fecharJa = true; window.api.fechar(); } }, 'Fechar e perder a alteração'), 'Voltar ao app');
}
function modalFechar() {
  const fechar = () => { fecharJa = true; window.api.fechar(); };
  const aviso = h('p', { class: 'small muted', role: 'status' }, h('span', { class: 'spin' }), ' Salvando no Google Drive. O app fecha sozinho quando terminar.', barraEnvio());
  const esperar = h('button', { class: 'btn primary', onclick: () => { esperar.disabled = true; esperar.textContent = 'Aguardando…'; } }, 'Aguardar e fechar');
  abrirModal('O app ainda está salvando', h('div', null,
    h('p', null, 'Suas alterações já estão salvas neste computador, mas ainda não terminaram de ir para o Google Drive.'),
    h('p', null, 'Se fechar sem esperar, nada se perde: o que falta vai para o Drive na próxima vez que você abrir o app aqui.'), aviso),
  [h('button', { class: 'btn', onclick: fechar }, 'Fechar sem esperar'), esperar], 'Voltar ao app');
  // já começa a enviar e fecha ao terminar, mesmo que a pessoa não aperte nada
  (async () => {
    while (envioPendente()) { if (gd.enviando) await new Promise(ok => setTimeout(ok, 200)); else { sv.fase = ''; await enviarDrive(); } }
    if (!$modal.open || !aviso.isConnected) return; // a pessoa voltou ao app
    if (!gd.status.ultimoErro) return fechar();
    aviso.textContent = `Não deu para salvar no Drive: ${gd.status.ultimoErro}. Pode fechar: seus dados estão neste computador e vão para o Drive quando você abrir o app de novo.`;
    esperar.remove();
  })();
}
function modalDrive() {
  const s = gd.status, passo = (...t) => h('li', null, ...t), b = (t) => h('b', null, t);
  const link = h('input', { type: 'text', class: 'drive-link', value: s?.preparada || s?.pasta?.link || '', placeholder: 'https://drive.google.com/drive/folders/…', 'aria-label': 'Link da pasta' });
  const url = h('input', { type: 'text', class: 'drive-url', placeholder: 'https://script.google.com/macros/s/…/exec', 'aria-label': 'URL do App da Web' });
  const conectar = async (ev) => {
    const bt = ev.target; bt.disabled = true; bt.textContent = 'Testando…';
    try { gd.status = await window.api.drive.conectar(url.value); } catch (e) { bt.disabled = false; bt.textContent = 'Conectar e salvar'; return toast(msgErro(e)); }
    $modal.close(); render();
    const copias = await window.api.drive.copias().catch(() => []);
    const r = await enviarDrive({ forcar: true });
    if (r?.ok) { toast(`Google Drive conectado: pasta "${gd.status.pasta?.nome}"`); render(); }
    if (copias.length && !state.data.imoveis.length) modalRestaurar(copias); // computador novo
  };
  abrirModal('Conectar pasta do Google Drive', h('div', null,
    h('ol', { class: 'passos' },
      passo('No Google Drive, crie ou abra a pasta que vai guardar as cópias. Copie o endereço da página e cole aqui. A pasta pode continuar privada.', link),
      passo(h('button', { class: 'btn sm', onclick: () => window.api.drive.copiarCodigo(link.value).then(() => toast('Código copiado')).catch(e => toast(msgErro(e))) }, 'Copiar código'), ' O código já sai com a sua pasta e uma chave secreta.'),
      passo(h('button', { class: 'btn sm', onclick: () => window.api.drive.abrirAppsScript().catch(e => toast(msgErro(e))) }, 'Abrir o Apps Script'), ' Entre com a mesma conta da pasta, apague o que estiver lá, cole o código e salve (Ctrl+S).'),
      passo('Clique em ', b('Implantar → Nova implantação'), '. Na engrenagem, escolha ', b('App da Web'), '.'),
      passo('Em "Executar como", deixe ', b('Eu'), '. Em "Quem pode acessar", escolha ', b('Qualquer pessoa'), '. Clique em Implantar e em Autorizar acesso.'),
      passo('O Google avisa que não verificou o app, porque o código é seu. Clique em ', b('Avançado'), ', depois em ', b('Acessar (nome do projeto)'), ', e permita.'),
      passo('Copie o ', b('URL do App da Web'), ' (termina em /exec) e cole aqui:', url)),
    h('p', { class: 'small muted' }, 'O Google pede acesso ao Drive inteiro e às planilhas, mas o código só mexe na pasta escolhida. "Qualquer pessoa" vale só para o endereço de envio, que exige a chave secreta. Não compartilhe o código.')),
  h('button', { class: 'btn primary', onclick: conectar }, 'Conectar e salvar'));
}
async function modalRestaurar(copias) {
  try { copias ||= await window.api.drive.copias(); } catch (e) { return toast(msgErro(e)); }
  if (!copias.length) return toast('Ainda não há cópias nesta pasta');
  listaDeCopias('Restaurar do Google Drive', copias.map(c => ({ ...c, origem: c.estePC ? 'Este computador' : 'Outro computador' })), window.api.drive.restaurar, 'Origem');
}
function listaDeCopias(titulo, copias, baixar, coluna) {
  const restaurar = async (c, b) => {
    b.disabled = true; b.textContent = 'Restaurando…';
    try {
      const r = await baixar(c.id);
      delete r.dados.settings.pedirBackup;
      r.dados.settings.backupNuvem = state.data.settings.backupNuvem; // a pasta de backup é de cada computador
      state.data = r.dados; $modal.close(); go('painel'); commit({ checarIndices: true });
      toast(r.naoAchados ? `Dados restaurados, mas ${r.naoAchados} documento(s) não foram encontrados` : 'Dados e documentos restaurados');
    } catch (e) { b.disabled = false; b.textContent = 'Restaurar'; toast(msgErro(e)); }
  };
  const data = (c) => new Date(c.quando).toLocaleString('pt-BR', c.soDia ? { dateStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' });
  abrirModal(titulo, [
    h('p', null, 'A cópia escolhida substitui os dados deste computador.', state.data.imoveis.length ? ' O que está aqui agora fica guardado na pasta "backups".' : ''),
    h('table', { class: 'copias' }, h('thead', null, h('tr', null, h('th', null, 'Salva em'), h('th', null, 'Imóveis'), h('th', null, coluna), h('th'))),
      h('tbody', null, copias.slice(0, 60).map(c => h('tr', null, h('td', null, data(c)), h('td', null, c.imoveis),
        h('td', { class: 'origem' }, c.origem), h('td', null, h('button', { class: 'btn sm', onclick: (e) => restaurar(c, e.target) }, 'Restaurar'))))))], null);
}
/** Computador novo ou formatado: traz tudo de uma pasta ou do Google Drive. */
function modalOrigemCopia() {
  const daPasta = async () => {
    let copias; try { copias = await window.api.copias.escolherPasta(); } catch (e) { return toast(msgErro(e)); }
    if (!copias) return;
    if (!copias.length) return toast('Não encontrei nenhuma cópia do app nesta pasta');
    $modal.close(); listaDeCopias('Restaurar de uma pasta', copias.map(c => ({ ...c, origem: c.nome })), window.api.copias.restaurar, 'Arquivo');
  };
  const doDrive = () => { $modal.close(); if (gd.status?.conectado) modalRestaurar(); else modalDrive(); };
  abrirModal('Restaurar uma cópia', [
    h('p', null, 'Onde está a cópia dos seus dados?'),
    h('h3', null, 'Numa pasta'),
    h('p', { class: 'small' }, 'Serve a pasta de backup, a pasta de dados de outro computador, um pen drive ou uma pasta da rede. O app procura as cópias dentro dela.'),
    h('p', { class: 'small' }, 'É também o jeito mais rápido de voltar do Google Drive: em drive.google.com, clique com o botão direito na pasta, escolha ', h('b', null, 'Fazer download'), ', extraia o .zip e escolha a pasta extraída.'),
    h('button', { class: 'btn primary', onclick: daPasta }, 'Escolher pasta…'),
    h('h3', null, 'No Google Drive, pela conexão do app'),
    h('p', { class: 'small' }, gd.status?.conectado ? 'Mostra as cópias da pasta conectada.' : 'Conecte a mesma pasta neste computador. O app mostra as cópias e já volta a salvar nela.'),
    h('button', { class: 'btn', onclick: doDrive }, gd.status?.conectado ? 'Ver cópias do Drive' : 'Conectar pasta do Drive…')], null);
}
function cardDrive() {
  const s = gd.status;
  return h('div', { class: 'card' },
    h('h2', null, 'Google Drive'),
    h('p', { class: 'hint' }, 'O app salva sozinho a cada alteração: alguns segundos depois, os dados e os documentos novos vão para a pasta que você escolher. Os documentos ficam com o nome original, numa pasta para cada imóvel. Para apagar um documento, exclua no app: ele sai também do Drive. O que for apagado só no Drive é salvo de novo quando o app abre. Seus dados continuam também neste computador.'),
    h('ul', { class: 'small muted passos' },
      h('li', null, h('b', null, 'Um arquivo só: '), 'o app atualiza sempre o mesmo arquivo de dados. Para voltar a uma versão anterior, no Google Drive, clique com o botão direito no arquivo e abra o histórico de versões (o Google guarda por cerca de 30 dias).'),
      h('li', null, h('b', null, 'Registro: '), 'a pasta também tem uma planilha do Google com o resumo de cada imóvel e o histórico do que mudou. Ela é só para consulta: o que for escrito nela não volta para o app.')),
    s?.conectado && (s.codigoAntigo || s.registroErro) ? h('div', { class: 'note' }, h('b', null, s.codigoAntigo ? 'Atualize o código do Google: os documentos vão mais rápido para o Drive, e os que você excluir aqui saem de lá também. ' : 'A planilha de registro precisa de atenção. '), 'A cópia dos dados continua funcionando.',
      h('ol', { class: 'passos' },
        h('li', null, h('button', { class: 'btn sm', onclick: () => window.api.drive.copiarCodigo().then(() => toast('Código copiado')).catch(e => toast(msgErro(e))) }, 'Copiar código novo')),
        h('li', null, 'Em ', h('button', { class: 'link', title: 'Abrir no navegador', onclick: () => window.api.drive.abrirAppsScript(true).catch(e => toast(msgErro(e))) }, 'script.google.com'), ', abra o projeto que você criou para o app, apague tudo, cole o código e salve (Ctrl+S).'),
        h('li', null, 'No alto, escolha a função ', h('b', null, 'autorizar'), ' e clique em ', h('b', null, 'Executar'), '. Se o Google pedir, permita o acesso.'),
        h('li', null, 'Clique em ', h('b', null, 'Implantar → Gerenciar implantações'), ', no lápis, escolha ', h('b', null, 'Versão: Nova versão'), ' e clique em Implantar. O endereço continua o mesmo.'),
        h('li', null, 'Volte aqui e clique em ', h('b', null, 'Salvar no Drive agora'), '.'))) : null,
    s?.conectado ? h('p', { class: 'small' }, 'Pasta: ', h('b', null, s.pasta?.nome || '')) : null,
    h('p', { class: 'small drive-status ' + (s?.ultimoErro ? 'neg' : 'muted') }, textoDrive()),
    h('div', { class: 'actions' }, s?.conectado ? [
      h('button', { class: 'btn primary', onclick: () => enviarDrive({ forcar: true }).then(r => r?.ok && toast(r.vazio ? 'Ainda não há dados para salvar' : 'Tudo salvo no Google Drive')) }, 'Salvar no Drive agora'),
      h('button', { class: 'btn', onclick: () => modalRestaurar() }, 'Restaurar do Drive…'),
      h('button', { class: 'btn', onclick: () => window.api.drive.abrir() }, 'Abrir pasta no Drive'),
      s.registro ? h('button', { class: 'btn', onclick: () => window.api.drive.abrirRegistro() }, 'Abrir registro') : null,
      h('button', { class: 'btn', onclick: modalDrive }, 'Trocar pasta…'),
      h('button', { class: 'btn', onclick: () => confirmar('Parar de salvar no Google Drive neste computador? As cópias que já estão no Drive continuam lá.', async () => { clearTimeout(gd.timer); gd.timer = null; gd.status = await window.api.drive.desconectar(); render(); }, 'Desconectar') }, 'Desconectar'),
    ] : h('button', { class: 'btn primary', onclick: modalDrive }, 'Conectar pasta do Drive…')));
}
/** Liga o app do celular aos mesmos dados: ele lê o QR code e passa a usar a mesma pasta. */
function cardCelular() {
  const s = gd.status, pronto = s?.conectado && !s.codigoAntigo && s.ultimoEnvio;
  return h('div', { class: 'card' }, h('h2', null, 'Celular'),
    h('p', { class: 'hint' }, 'Use os mesmos imóveis no celular: dê baixa nas parcelas e fotografe os documentos lá. As alterações passam pela sua pasta do Google Drive. Este computador recebe o que mudou no celular ao abrir, a cada alteração salva aqui e pelo botão "Sincronizar agora".'),
    pronto ? h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: modalCelular }, 'Ligar um celular…'), h('button', { class: 'btn', onclick: modalAparelhos }, 'Aparelhos sincronizando…'),
      h('button', { class: 'btn', onclick: () => enviarDrive({ conferir: true, forcar: true }).then(r => r?.ok && !r.dados && toast('Tudo sincronizado')) }, 'Sincronizar agora'))
      : h('p', { class: 'small muted' }, !s?.conectado ? 'Antes, conecte uma pasta do Google Drive no quadro acima.' : s.codigoAntigo ? 'Antes, atualize o código do Google pelos passos do quadro acima.' : 'Antes, salve os dados no Drive no quadro acima.'));
}
/** Quem usa os mesmos dados, e quando cada um sincronizou pela última vez. */
function modalAparelhos() {
  const lista = h('div', { class: 'aparelhos' }), estado = h('p', { class: 'small muted', role: 'status' });
  const pintar = () => {
    const l = gd.status?.aparelhos || [];
    lista.replaceChildren(...l.map(a => h('div', { class: 'aparelho' }, h('span', { class: 'aparelho-icone', html: a.tipo === 'celular' ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.500V20"/></svg>' }),
      h('div', { class: 'aparelho-texto' }, h('b', null, a.nome), a.este ? h('span', { class: 'este' }, 'Este aparelho') : null, h('small', { class: 'muted' }, `${a.tipo === 'celular' ? 'Celular' : 'Computador'}${a.versao ? ` · versão ${a.versao}` : ''}`), h('small', { class: 'muted' }, `Sincronizou ${horaDe(a.este && gd.status.ultimoEnvio > a.visto ? gd.status.ultimoEnvio : a.visto)}`)),
      a.este ? null : h('button', { class: 'btn sm', 'aria-label': `Tirar ${a.nome} da lista`, onclick: async () => { try { gd.status = await window.api.drive.tirar(a.id); pintar(); enviarDrive({ conferir: true }); } catch (e) { toast(msgErro(e)); } } }, 'Tirar'))));
    if (!l.length) lista.replaceChildren(h('p', { class: 'muted' }, 'A lista aparece depois da próxima sincronização.'));
  };
  pintar();
  abrirModal('Aparelhos sincronizando', h('div', null, lista, estado,
    h('p', { class: 'small muted' }, 'Todos usam os mesmos imóveis e documentos, pela sua pasta do Google Drive. O horário é o da última vez que o aparelho avisou, no máximo uma vez por hora quando nada mudou. Um aparelho só aparece depois de abrir o app na versão 0.12.0 ou mais nova.'),
    h('p', { class: 'small muted' }, h('b', null, 'Perdeu ou vendeu um celular? '), '"Tirar" só limpa a lista. Para cortar o acesso, no computador abra Configurações → Google Drive → Trocar pasta, use a mesma pasta e, no mesmo projeto do Apps Script, troque o código pelo novo e publique como nova versão. O código antigo para de funcionar; depois, ligue de novo os celulares que você usa.')), null, 'Fechar');
  estado.textContent = 'Conferindo…';
  enviarDrive({ conferir: true }).then(r => { estado.textContent = r && !r.ok ? 'Não foi possível conferir agora: ' + r.erro : ''; pintar(); });
}
async function modalCelular() {
  let q; try { q = await window.api.drive.celular(); } catch (e) { return toast(msgErro(e)); }
  const n = q.length, svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', `-4 -4 ${n + 8} ${n + 8}`); svg.setAttribute('class', 'qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code para ligar o celular');
  p.setAttribute('d', q.flatMap((l, y) => [...l].map((v, x) => v === '1' ? `M${x} ${y}h1v1h-1z` : '')).join('')); svg.append(p);
  abrirModal('Ligar um celular', h('div', null,
    h('ol', { class: 'passos' }, h('li', null, 'Instale o app Do Contrato à Chave no celular e abra.'), h('li', null, 'Toque em ', h('b', null, 'Ligar ao computador'), ' e aponte a câmera para este código.')),
    h('div', { class: 'qr-caixa' }, svg),
    h('div', { class: 'note warn' }, 'Este código é uma senha: quem o lê passa a ver e alterar todos os seus dados e documentos do app. Não mostre, não fotografe e não envie a ninguém.'),
    h('p', { class: 'small' }, 'Sem câmera? ', h('button', { class: 'link', onclick: () => window.api.drive.celular(true).then(() => toast('Código copiado. Cole no celular e depois apague a mensagem')).catch(e => toast(msgErro(e))) }, 'Copiar o código'), ' e colar no celular.')), null, 'Fechar');
}

// ================= REMESSAS EM EURO =================
const DIVIDIR = '*dividir', OUTRA = '*outra'; // opções das listas que não são um imóvel nem um nome
/** Campos de uma remessa, com a cotação calculada enquanto se digita. */
function camposRemessa(r = {}) {
  const data = h('input', { type: 'date', value: r.data || hojeISO() });
  const euros = campoDinheiro(r.eur ?? null), reais = campoDinheiro(r.brl ?? null);
  const imoveis = state.data.imoveis, divide = !r.imovelId && !!r.partes?.length;
  const im = h('select', { onchange: () => { mostrar(); calc(); } }, h('option', { value: '' }, 'Nenhum'), imoveis.map(p => h('option', { value: p.id, selected: p.id === r.imovelId }, p.nome || 'Sem nome')),
    imoveis.length > 1 || divide ? h('option', { value: DIVIDIR, selected: divide }, 'Dividir entre vários…') : null);
  const partes = imoveis.map(p => { const valor = campoDinheiro(r.partes?.find(x => x.id === p.id)?.eur ?? null); valor.addEventListener('input', () => calc()); return { id: p.id, nome: p.nome || 'Sem nome', valor }; });
  const resto = h('p', { class: 'small muted', role: 'status' });
  const divisao = h('div', { class: 'field wide divisao-remessa' }, h('label', null, 'Quantos euros foram para cada imóvel'), partes.map(x => h('label', { class: 'parte' }, h('span', null, x.nome), x.valor)), resto);
  // quem enviou: escolhe um nome já usado ou digita outro
  const simples = (t) => (t || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nomes = E.remessasPorPessoa(state.data).map(p => p.nome).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const outro = h('input', { type: 'text', maxlength: 60, placeholder: 'Nome da pessoa', 'aria-label': 'Nome da pessoa' });
  const quem = nomes.length ? h('select', { 'aria-label': 'Quem enviou', onchange: () => { mostrar(); if (quem.value === OUTRA) outro.focus(); } }, h('option', { value: '' }, 'Não informado'),
    nomes.map(n => h('option', { value: n, selected: simples(n) === simples(r.remetente) }, n)), h('option', { value: OUTRA }, 'Outra pessoa…')) : null;
  const mostrar = () => { divisao.hidden = im.value !== DIVIDIR; outro.hidden = !!quem && quem.value !== OUTRA; };
  const somaPartes = () => partes.reduce((s, x) => s + (E.lerDinheiro(x.valor.value) || 0), 0);
  const obs = h('input', { type: 'text', value: r.obs || '', placeholder: 'ex.: Wise, banco' });
  const cot = h('output', { class: 'cotacao-remessa' }, '—');
  const calc = () => { const a = E.lerDinheiro(euros.value), b = E.lerDinheiro(reais.value); cot.textContent = a > 0 && b > 0 ? cotacao(b / a) : '—';
    const falta = (a || 0) - somaPartes(); resto.classList.toggle('neg', falta < -0.005);
    resto.textContent = falta < -0.005 ? `Passou ${eur(-falta)} do total enviado.` : falta > 0.005 ? `Falta distribuir ${eur(falta)}. O que sobrar fica sem empreendimento.` : a > 0 ? 'Tudo distribuído.' : 'Preencha os euros enviados.';
  };
  euros.addEventListener('input', calc); reais.addEventListener('input', calc); mostrar(); calc();
  return {
    campos: [field('Data', data), field('Quem enviou', quem ? h('div', { class: 'quem-enviou' }, quem, outro) : outro), field('Euros enviados (€)', euros), field('Reais recebidos (R$)', reais), field('Cotação (R$ por €)', cot), field('Imóvel', im), divisao, field('Observação', obs)],
    ler() {
      const v = { data: data.value, eur: E.lerDinheiro(euros.value), brl: E.lerDinheiro(reais.value), imovelId: im.value === DIVIDIR ? null : im.value || null, partes: null, remetente: (quem && quem.value !== OUTRA ? quem.value : outro.value).trim().replace(/\s+/g, ' '), obs: obs.value.trim() };
      if (!v.data || !(v.eur > 0) || !(v.brl > 0)) { toast('Informe a data, os euros enviados e os reais recebidos'); return null; }
      if (im.value === DIVIDIR) {
        const l = partes.map(x => ({ id: x.id, eur: E.lerDinheiro(x.valor.value) || 0 })).filter(x => x.eur > 0);
        if (!l.length) { toast('Informe quantos euros foram para cada imóvel'); return null; }
        if (somaPartes() > v.eur + 0.005) { toast('A divisão passou do total de euros enviados'); return null; }
        if (l.length === 1 && Math.abs(l[0].eur - v.eur) < 0.005) v.imovelId = l[0].id; else v.partes = l;
      }
      return v;
    },
  };
}
function modalRemessa(r) {
  const f = camposRemessa(r);
  abrirModal('Editar remessa', h('div', { class: 'form' }, f.campos), h('button', { class: 'btn primary', onclick: () => {
    const v = f.ler(); if (!v) return;
    Object.assign(state.data.remessas.find(x => x.id === r.id), v); $modal.close(); commit();
  } }, 'Salvar'));
}
function viewRemessas() {
  const d = state.data;
  d.remessas ||= [];
  const s = E.resumoRemessas(d), nova = camposRemessa();
  const nome = (id) => d.imoveis.find(p => p.id === id)?.nome || '';
  const destino = (r) => { const l = E.partesRemessa(r); return l.length === 1 ? nome(l[0].imovelId) : l.map(x => h('div', null, `${nome(x.imovelId) || 'Sem empreendimento'}: ${eur(x.eur)}`)); };
  const pessoas = E.remessasPorPessoa(d);
  return [
    pageHead('Remessas', 'Quanto você enviou em euros, quanto recebeu em reais e a que cotação'),
    h('div', { class: 'page-body' }, h('div', { class: 'tiles' },
      tile('Total enviado', eur(s.eur), `${s.lista.length} remessa(s)`),
      tile('Total recebido', brl(s.brl)),
      tile('Sua cotação média', cotacao(s.cotacao), 'Reais recebidos ÷ euros enviados'),
      tile('Última cotação do euro', cotacao(s.ultima), s.mesUltima ? `Banco Central, ${E.fmtMes(s.mesUltima)}` : 'Atualize os índices')),
    h('div', { class: 'card' },
      h('h2', null, 'Adicionar remessa'), h('p', { class: 'hint' }, 'Use o total de euros que saiu da sua conta (com a taxa) e os reais que caíram na conta do Brasil: assim a cotação já mostra o custo real do envio.'),
      h('div', { class: 'inline', style: { alignItems: 'flex-end' } }, nova.campos,
        h('button', { class: 'btn primary', onclick: () => { const v = nova.ler(); if (!v) return; d.remessas.push({ id: E.novoId(), ...v }); commit(); toast('Remessa adicionada'); } }, 'Adicionar'))),
    pessoas.some(p => p.nome) ? h('section', { class: 'quem' }, h('h2', null, 'Quem enviou'), h('div', { class: 'pessoas' }, pessoas.map(p => h('div', { class: 'card pessoa' },
      h('div', { class: 'pessoa-topo' }, h('div', null, h('h3', null, p.nome || 'Não informado'), h('small', { class: 'muted' }, p.quantidade === 1 ? '1 remessa' : `${p.quantidade} remessas`)), h('div', { class: 'valores' }, h('b', { class: 'total' }, eur(p.eur)), h('small', { class: 'muted' }, brl(p.brl)))),
      p.destinos.map(x => h('div', { class: 'destino' }, h('span', null, nome(x.imovelId) || 'Sem empreendimento'), h('div', { class: 'valores' }, h('b', null, eur(x.eur)), h('small', { class: 'muted' }, brl(x.brl))))))))) : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'tabela-remessas' },
      h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Quem enviou'), h('th', { class: 'num' }, 'Enviado'), h('th', { class: 'num' }, 'Recebido'), h('th', { class: 'num' }, 'Sua cotação'),
        h('th', { class: 'num', title: 'Banco Central, média do mês (no mês atual, a última cotação)' }, 'Cotação do mês'), h('th', { class: 'num', title: 'Negativo = você recebeu menos reais por euro do que a cotação do mês' }, 'Diferença'), h('th', null, 'Imóvel'), h('th', null, 'Observação'), h('th'))),
      h('tbody', null, s.lista.length ? s.lista.map(r => h('tr', null, h('td', null, fmtData(r.data)), h('td', null, r.remetente || ''), h('td', { class: 'num' }, eur(r.eur)), h('td', { class: 'num' }, brl(r.brl)), h('td', { class: 'num' }, h('b', null, cotacao(r.cotacao))),
        h('td', { class: 'num' }, cotacao(r.doMes)), h('td', { class: 'num ' + (r.diferenca == null ? '' : r.diferenca >= 0 ? 'pos' : 'neg') }, pct(r.diferenca)),
        h('td', null, destino(r)), h('td', { class: 'muted' }, r.obs || ''),
        h('td', { class: 'num' }, h('button', { class: 'btn sm ghost', title: 'Editar', onclick: () => modalRemessa(r) }, '✎'),
          h('button', { class: 'btn sm ghost danger', title: 'Excluir', onclick: () => confirmar('Excluir esta remessa?', () => { d.remessas = d.remessas.filter(x => x.id !== r.id); commit(); }) }, '✕')))) :
        h('tr', null, h('td', { colspan: 10, class: 'muted' }, 'Nenhuma remessa cadastrada.'))),
      s.lista.length ? h('tfoot', null, h('tr', { class: 'row-sum' }, h('td', { colspan: 2 }, 'Total'), h('td', { class: 'num' }, eur(s.eur)), h('td', { class: 'num' }, brl(s.brl)), h('td', { class: 'num' }, cotacao(s.cotacao)), h('td', { colspan: 5 }))) : null)),
    h('p', { class: 'small muted' }, 'Escolha o imóvel em cada remessa, ou divida entre vários, para ela entrar no "Resultado em euros", na aba Análise e venda. As parcelas pagas e o lucro em reais não mudam.')),
  ];
}

// ================= CONFIGURAÇÕES =================
function cardAtualizacoes() {
  const cfg = state.data.settings.atualizacoes ||= { avisar: true, ignorada: null, notificada: null };
  const r = state.atualizacao;
  const status = !r ? 'Ainda não verificado.' : r.erro ? `Não foi possível verificar: ${r.erro}.`
    : !r.ultima ? 'Nenhuma versão publicada no GitHub ainda.'
    : E.versaoMaisNova(r.ultima, r.atual) ? `Versão ${r.ultima} disponível.` : `Você está na versão mais recente (${r.atual}).`;
  return h('div', { class: 'card' },
    h('h2', null, 'Atualizações'),
    h('p', { class: 'hint' }, `Versão instalada: ${r?.atual || '—'}. O app consulta a página de versões do projeto no GitHub ao abrir e a cada 6 horas. "Atualizar" baixa a versão nova do GitHub, confere o arquivo, guarda uma cópia dos seus dados na pasta "backups" e reabre o app.`),
    h('div', { class: 'inline' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: cfg.avisar !== false, onchange: (e) => { cfg.avisar = e.target.checked; if (e.target.checked) cfg.ignorada = null; commit(); } }), 'Avisar quando houver versão nova'),
      h('button', { class: 'btn sm', onclick: () => verificarAtualizacao({ manual: true }) }, 'Verificar agora'),
      r?.url && E.versaoMaisNova(r.ultima, r.atual) ? [h('button', { class: 'btn sm', onclick: () => window.api.abrirGitHub(r.url).catch(e => toast(e.message)) }, 'Ver novidades'), botaoAtualizar(r)] : null),
    h('p', { class: 'small muted', style: { marginTop: '8px' } }, status, ' ', h('span', { class: 'andamento' }, andamento?.texto || '')));
}

function viewConfig() {
  const st = state.data.settings;
  const pj = st.projecao;
  pj.taxasFixas = pj.taxasFixas || {};
  const caminho = h('code', { class: 'small' }, '…');
  const chkInicio = h('input', { type: 'checkbox', onchange: (e) => window.api.inicioAuto(e.target.checked).then(v => { chkInicio.checked = v; }) });
  window.api.inicioAuto().then(v => { chkInicio.checked = v; });
  const modo = h('span');
  window.api.info().then(i => {
    caminho.textContent = i.arquivo;
    if (i.portatil) modo.textContent = i.dadosFora ? `Os dados ficam em "${i.dadosFora}", a mesma pasta usada pela outra cópia do app neste computador. Não apague essa pasta.` : i.modoPasta ? `Versão em pasta: os dados ficam na pasta "${i.pastaDados}", dentro da pasta do programa. Para atualizar o app, copie os arquivos novos por cima sem apagar essa pasta. Se ela estiver no Google Drive, não abra o app em dois computadores ao mesmo tempo.` : `Versão portátil: os dados ficam na pasta "${i.pastaDados}", ao lado do programa. Se ela estiver no Google Drive, não abra o app em dois computadores ao mesmo tempo.`;
  });
  const bn = st.backupNuvem ||= { ativo: false, pasta: '', manter: 30 };
  const statusBn = h('p', { class: 'small backup-status' }, bn.pasta ? 'Verificando…' : 'Nenhuma pasta escolhida.');
  const pintarStatus = () => bn.pasta && window.api.statusBackup(bn.pasta).then(s => {
    statusBn.className = 'small backup-status ' + (s?.erro ? 'neg' : 'muted');
    statusBn.textContent = s?.erro || (s?.arquivo ? `Último backup: ${new Date(s.quando).toLocaleString('pt-BR')} (${s.arquivo})` : 'Ainda não há backup nesta pasta.');
  });
  pintarStatus();
  const cardNuvem = h('div', { class: 'card' },
    h('h2', null, 'Backup em outra pasta do computador'),
    h('p', { class: 'hint' }, 'A cada alteração o app copia os dados e os documentos para a pasta escolhida: um arquivo de dados por dia, e os documentos com o nome original, numa pasta para cada imóvel. Pode ser um pen drive, outro disco ou uma pasta de nuvem instalada no Windows.'),
    h('div', { class: 'inline', style: { alignItems: 'center', marginBottom: '10px' } },
      h('code', { class: 'small caminho' }, bn.pasta || 'Nenhuma pasta escolhida'),
      h('button', { class: 'btn', onclick: escolherPastaBackup }, bn.pasta ? 'Trocar pasta…' : 'Escolher pasta…')),
    h('div', { class: 'form' },
      h('label', { class: 'check field' }, h('input', { type: 'checkbox', checked: bn.ativo, disabled: !bn.pasta, onchange: (e) => { bn.ativo = e.target.checked; commit(); } }), 'Backup automático'),
      field('Guardar os últimos (dias)', inNum(bn, 'manter', { step: 1, min: 1 }))),
    statusBn,
    h('div', { class: 'actions' }, h('button', { class: 'btn', disabled: !bn.pasta, onclick: async () => {
      try { const r = await window.api.backupAgora(state.data); toast(r ? 'Backup feito' : 'Ainda não há dados para copiar'); pintarStatus(); } catch (e) { toast('Erro no backup: ' + e.message.replace(/^.*Error: /, '')); }
    } }, 'Fazer backup agora')),
    h('p', { class: 'small muted' }, 'Para trazer os dados de volta, use "Restaurar uma cópia" abaixo e escolha esta pasta. Os documentos voltam juntos.'));
  return [
    pageHead('Configurações'),
    h('div', { class: 'page-body' },
      h('div', { class: 'card' },
        h('h2', null, 'Aparência'),
        h('div', { class: 'form', style: { marginTop: '12px' } },
          field('Tema', h('select', { onchange: (e) => { st.tema = e.target.value; window.api.tema(st.tema); commit(); } },
            [['sistema', 'Seguir o Windows'], ['claro', 'Claro'], ['escuro', 'Escuro']].map(([v, l]) => h('option', { value: v, selected: (st.tema || 'sistema') === v }, l))), 'O modo escuro também escurece os gráficos'))),
      cardAtualizacoes(),
      cardDrive(),
      cardCelular(),
      cardNuvem,
      h('div', { class: 'card' },
        h('h2', null, 'Projeção dos índices'),
        h('p', { class: 'hint' }, 'Como prever o índice dos meses que ainda não foram publicados.'),
        h('div', { class: 'form' },
          field('Método', inSelect(pj, 'modo', [['media12', 'Média dos últimos 12 meses'], ['fixa', 'Taxa anual fixa que eu escolher']])),
          field('Cenário', inSelect(pj, 'cenario', [['base', 'Base'], ['otimista', 'Otimista (metade)'], ['pessimista', 'Pessimista (1,5×)']]))),
        pj.modo === 'fixa' ? h('div', { class: 'form', style: { marginTop: '14px' } },
          ['CUB', 'INCC-DI', 'INCC-M', 'IPCA', 'IGPM', 'CDI'].map(k => field(`${k} (% ao ano)`, inNum(pj.taxasFixas, k, { step: 0.1 }), 'Vazio = média 12 meses'))) : null),
      h('div', { class: 'card' },
        h('h2', null, 'Padrões'),
        h('div', { class: 'form', style: { marginTop: '12px' } },
          field('Corretagem padrão na simulação de venda (%)', inNum(st, 'corretagemPct', { step: 0.5, min: 0 })),
          field('Meses de previsão no painel', inSelect(st, 'mesesPrevisao', [[12, '12'], [24, '24'], [36, '36'], [60, '60'], [999, 'Até a última parcela']])))),
      X.cardResidencia(),
      h('div', { class: 'card' },
        h('h2', null, 'Alertas de vencimento'),
        h('p', { class: 'hint' }, 'O app avisa uma vez por dia, enquanto estiver aberto. O app do celular avisa mesmo fechado.'),
        h('div', { class: 'form' },
          field('Avisar mensais com antecedência de (dias)', inNum(st.alertas, 'diasMensal', { step: 1, min: 0 })),
          field('Avisar balões, chaves e outras com (dias)', inNum(st.alertas, 'diasGrande', { step: 1, min: 0 })),
          h('label', { class: 'check field' }, h('input', { type: 'checkbox', checked: st.alertas.notificar, onchange: (e) => { st.alertas.notificar = e.target.checked; commit(); } }), 'Mostrar notificação do Windows'),
          h('label', { class: 'check field' }, chkInicio, 'Abrir o app junto com o Windows'))),
      h('div', { class: 'card' },
        h('h2', null, 'Seus dados'),
        h('p', { class: 'hint' }, 'Tudo fica salvo neste computador; para fora só vai o que você ligar (Google Drive e backup em outra pasta). Um backup automático dos dados é feito por dia (últimos 30 dias). O backup exportado inclui também os documentos, numa pasta ao lado do arquivo.'),
        h('p', null, 'Arquivo: ', caminho),
        h('p', { class: 'small muted' }, modo),
        h('div', { class: 'actions' },
          h('button', { class: 'btn', onclick: () => window.api.abrirPasta() }, 'Abrir pasta dos dados'),
          h('button', { class: 'btn', onclick: () => window.api.exportar(state.data).then(r => r && toast('Backup exportado')) }, 'Exportar backup…'),
          h('button', { class: 'btn', onclick: modalOrigemCopia }, 'Restaurar uma cópia…'),
          h('button', { class: 'btn', onclick: () => confirmar('Importar um backup substitui todos os dados atuais. Continuar?', async () => {
            try { const d = await window.api.importar(); if (d) { state.data = d; commit({ checarIndices: true }); toast('Backup importado'); } } catch (e) { toast('Erro: ' + e.message); }
          }, 'Importar') }, 'Importar backup…'),
          h('button', { class: 'btn', onclick: carregarExemplo }, 'Carregar imóvel de exemplo'))),
    ),
  ];
}

async function carregarExemplo() {
  const hoje = E.ym();
  const p = E.novoImovel();
  Object.assign(p, {
    nome: 'Exemplo — Residencial Jardins', unidade: 'Apto 802', construtora: 'Construtora Exemplo', cidade: 'Florianópolis', uf: 'SC',
    valorTotal: 650000, dataContrato: `${E.addMonths(hoje, -14)}-15`, mesBase: E.addMonths(hoje, -15), defasagem: 1,
    dataChaves: E.addMonths(hoje, 22), indiceObra: 'CUB', indicePosChaves: 'IGPM', jurosPosChaves: 0,
  });
  p.parcelas = [
    { id: E.novoId(), tipo: 'entrada', vencimento: E.addMonths(hoje, -14), valorBase: 65000, descricao: 'Sinal', corrige: false, pago: { data: `${E.addMonths(hoje, -14)}-15`, valor: 65000 } },
    ...E.gerarSerie({ tipo: 'mensal', inicio: E.addMonths(hoje, -13), quantidade: 36, intervalo: 1, valor: 3500, descricao: 'Mensal' }),
    ...E.gerarSerie({ tipo: 'balao', inicio: E.addMonths(hoje, -8), quantidade: 3, intervalo: 12, valor: 30000, descricao: 'Balão anual' }),
    { id: E.novoId(), tipo: 'chaves', vencimento: E.addMonths(hoje, 22), valorBase: 369000, descricao: 'Chaves (financiar ou quitar)', pago: null },
  ];
  p.custos = [
    { id: E.novoId(), data: `${E.addMonths(hoje, -14)}-20`, categoria: 'Taxa de assessoria / SATI', descricao: '', valor: 2500 },
  ];
  const faltam = E.indicesNecessarios({ imoveis: [p] }).filter(k => !state.data.indices[k]);
  if (faltam.length) { toast('Buscando os índices…'); await atualizarIndices({ chaves: faltam }); } // os pagamentos do exemplo usam o índice de verdade
  state.data.imoveis.push(p);
  const c = ctx();
  const calc = Object.fromEntries(E.calcularParcelas(p, c).map(x => [x.id, x]));
  p.andamento = [[-6, 18, 'Fundação pronta'], [-3, 29, 'Estrutura no 5º andar'], [-1, 37, 'Estrutura no 9º andar']].map(([m, pct, nota]) => ({ id: E.novoId(), data: `${E.addMonths(hoje, m)}-20`, pct, nota }));
  for (const par of p.parcelas) if (!par.pago && par.vencimento < hoje) par.pago = { data: `${par.vencimento}-10`, valor: Math.round(calc[par.id].valorCorrigido * 100) / 100 };
  commit({ rerender: false, checarIndices: true });
  go('imovel', p.id, 'resumo');
  toast('Exemplo criado — edite ou exclua quando quiser');
}

// ================= atualização de índices =================
async function atualizarIndices(opts = {}) {
  if (state.idx.carregando) { state.idx.pendente = opts; return; } // roda de novo ao terminar
  const { forcar = false, apenasFaltando = false, chaves = null } = opts;
  const d = state.data;
  const DOZE_H = 12 * 3600 * 1000;
  let alvo = chaves || E.indicesNecessarios(d);
  // CUB de estados fora da CBIC: só manual
  alvo = alvo.filter(k => !k.startsWith('CUB:') || E.UFS_CUB_CBIC.includes(k.split(':')[1]));
  if (!forcar) alvo = alvo.filter(k => !d.indices[k]?.atualizadoEm || (!apenasFaltando && Date.now() - new Date(d.indices[k].atualizadoEm).getTime() > DOZE_H));
  if (!alvo.length) return;
  state.idx.carregando = true; renderSidebar();
  try {
    const r = await window.api.atualizarIndices(alvo, d.indices, d.settings.sindusconPorUf || {});
    Object.assign(d.indices, r.indices);
    for (const k of alvo) delete state.idx.erros[k];
    Object.assign(state.idx.erros, r.erros);
    state.idx.msg = `Índices atualizados às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    salvar();
    if (Object.keys(r.erros).length) toast(`Não foi possível atualizar: ${Object.keys(r.erros).map(E.nomeIndice).join(', ')}`);
  } catch (e) {
    for (const k of alvo) state.idx.erros[k] = e.message;
  } finally {
    state.idx.carregando = false;
    // não redesenha enquanto há um formulário sendo preenchido
    if ($main.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) renderSidebar();
    else agendarRender();
    const pend = state.idx.pendente;
    state.idx.pendente = null;
    if (pend) atualizarIndices(pend);
  }
}

// ================= render =================
function render() {
  renderPendente = false;
  destruirGraficos();
  const inicio = !!state.data.settings.pedirBackup;
  document.body.classList.toggle('inicio', inicio);
  if (inicio) return $main.replaceChildren(viewInicio());
  if (movel) return movel.render();
  renderSidebar();
  const v = state.view.tipo;
  const conteudo = v === 'imovel' ? viewImovel() : v === 'indices' ? viewIndices() : v === 'calendario' ? viewCalendario() : v === 'config' ? viewConfig() : v === 'remessas' ? viewRemessas() : v === 'vendidos' ? viewVendidos() : v === 'imposto' ? X.viewImposto() : viewPainel();
  const scroll = $main.scrollTop;
  $main.replaceChildren(...[avisoVersao(), conteudo].flat(Infinity).filter(Boolean));
  $main.scrollTop = scroll;
}

(async function init() {
  state.data = await window.api.carregar();
  if (window.api.telas) movel = window.api.telas({ E, state, gd, sv, h, $main, $modal, brl, brl0, pct, num, eur, fmtData, hojeISO, ctx, analisePadrao, imovel, go, commit, salvar, salvarJa, render, toast, msgErro, abrirModal, confirmar, field, inSelect, inNum, campoDinheiro, segmented, barraEnvio, textoDrive, indicadorSalvo, enviarDrive, atualizarIndices, novoImovel, carregarExemplo, destruirGraficos, modalParcela, modalSerie, modalComentario, listaDeCopias, trocarNoLugar, horaDe, modalAparelhos, envioPendente, CATEGORIAS_ANEXO, X,
    vistas: { indices: viewIndices, remessas: viewRemessas, vendidos: viewVendidos, resumo: abaResumo, previsao: abaPrevisao, financiamento: abaFinanciamento, custos: abaCustos, analise: abaAnalise, contrato: abaContrato, obra: X.abaObra, aluguel: X.abaAluguel, imposto: X.viewImposto } });
  window.api.tema(state.data.settings.tema || 'sistema');
  render();
  gd.status = await window.api.drive.status(); pintarSalvo();
  if (state.data.settings.pedirBackup) render();
  enviarDrive({ conferir: true }); // manda o que ficou pendente quando o app foi fechado e, só aqui, confere se tudo ainda está no Drive
  await atualizarIndices();
  enviarDrive(); // o resumo usa os índices (se nada mudou, não envia)
  if (movel) return movel.pronto();
  verificarNotificacao();
  verificarAtualizacao();
  let horas = 0;
  setInterval(() => {
    verificarNotificacao(); atualizarIndices();
    if (++horas % 6 === 0) verificarAtualizacao();
  }, 3600 * 1000);
})();
