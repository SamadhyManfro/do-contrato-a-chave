// Telas do celular. As contas, as janelas e as telas mais longas são as mesmas do computador (src/renderer/app.js).
import { App } from '@capacitor/app';
import { abrirCamera, prepararLeitor, soltarLeitor } from './camera.js';
import * as avisos from './avisos.js';
import * as bloqueio from './bloqueio.js';
import { lerCodigo } from '../../src/renderer/pagamento.js';

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  casa: svg('<path d="M4 10.500 12 4l8 6.500V20h-5.500v-6h-5v6H4z"/>'), predio: svg('<path d="M6 21V3.500h12V21M4 21h16M10.500 21v-3.500h3V21"/><path d="M9.500 7h.01M12 7h.01M14.500 7h.01M9.500 10.500h.01M12 10.500h.01M14.500 10.500h.01M9.500 14h.01M12 14h.01M14.500 14h.01" stroke-width="2"/>'),
  // cheios, para a aba aberta
  casaCheia: svg('<path fill="currentColor" stroke="none" d="M10.700 2.900a2 2 0 0 1 2.600 0l7.500 6.400c.450.400.700.950.700 1.550V19a2.500 2.500 0 0 1-2.500 2.500h-3.600v-5.200a1.800 1.800 0 0 0-1.800-1.800h-3.200a1.800 1.800 0 0 0-1.800 1.800v5.200H5A2.500 2.500 0 0 1 2.500 19v-8.150c0-.600.250-1.150.700-1.550z"/>'),
  predioCheio: svg('<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M7 2.500h10a2 2 0 0 1 2 2v17h-5v-3.200h-4v3.200H5v-17a2 2 0 0 1 2-2zM8 6v2h2V6zm3 0v2h2V6zm3 0v2h2V6zM8 9.700v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2zM8 13.400v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2z"/><path d="M3.500 21.400h17"/>'),
  agendaCheia: svg('<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M8 1.800a1 1 0 0 1 1 1V4h6V2.800a1 1 0 1 1 2 0V4h1a3 3 0 0 1 3 3v11.500a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h1V2.800a1 1 0 0 1 1-1zM5.200 9v1.700h13.600V9zM12 13a1.700 1.700 0 0 0-.800 3.200V18h1.600v-1.800A1.700 1.700 0 0 0 12 13z"/>'),
  agenda: svg('<rect x="4" y="5" width="16" height="15.500" rx="2"/><path d="M4 9.500h16M8.500 3v4M15.500 3v4M12 13v2.500"/><path d="M12 13h.01" stroke-width="2.600"/>'), menu: svg('<path d="M4 6.500h16M4 12h16M4 17.500h16"/>'),
  sino: svg('<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 20.500a2.200 2.200 0 0 0 4 0"/>'), voltar: svg('<path d="m14.500 6-6 6 6 6"/>'), seta: svg('<path d="m9.500 6 6 6-6 6"/>'),
  barras: svg('<path d="M4 6v12M7 6v12M10.500 6v12M13 6v12M16.500 6v12M20 6v12" stroke-width="1.900"/>'), camera: svg('<path d="M3.500 8.500a2 2 0 0 1 2-2h2.200L9.300 4h5.400l1.600 2.500h2.200a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.600"/>'), papel: svg('<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>'), lixo: svg('<path d="M5 7h14M9.500 7V4.500h5V7M7 7l.8 13h8.400L17 7"/>'),
};

export function criarTelas(T) {
  const { E, state, gd, h, $main, $modal, brl, brl0, pct, fmtData, hojeISO, ctx, analisePadrao, imovel, go, commit, toast, msgErro, confirmar, field, inNum, vistas, X } = T;
  const $abas = document.getElementById('abas'), icone = (n, classe = 'icone') => h('span', { class: classe, html: I[n] });
  const ABAS = [['painel', 'Painel', 'casa', 'casaCheia'], ['imoveis', 'Imóveis', 'predio', 'predioCheio'], ['calendario', 'Agenda', 'agenda', 'agendaCheia'], ['mais', 'Mais', 'menu', 'menu']];
  const DONA = { imovel: 'imoveis', documentos: 'imoveis', vendidos: 'imoveis', indices: 'mais', remessas: 'mais', imposto: 'mais', config: 'mais', ligar: 'mais' }; // aba acesa em cada tela; as outras não mostram a barra
  const api = window.api;

  // ---------- navegação ----------
  let pilha = [], camera = null, aposSair = null;
  const chaveDe = (v) => [v.tipo, v.id, v.aba].join('|');
  const raiz = (v) => ABAS.some(([k]) => k === v.tipo);
  function voltar() {
    if ($modal.open) return $modal.close();
    if (document.querySelector('.visor')) return document.querySelector('.visor').remove();
    if (pilha.length > 1) { pilha.pop(); const v = pilha.at(-1); state.view = { ...v }; T.render(); $main.scrollTop = v.rolagem || 0; return; }
    if (state.view.tipo !== 'painel') return go('painel');
    App.minimizeApp?.().catch(() => {});
  }
  function acompanhar() {
    const v = state.view, k = chaveDe(v), i = pilha.findIndex(x => chaveDe(x) === k);
    if (i >= 0) pilha.length = i + 1;
    else if (raiz(v)) pilha = [{ ...v }];
    else { if (!pilha.length) pilha = [{ tipo: 'painel', id: null, aba: 'resumo' }]; pilha.push({ ...v }); }
  }
  $main.addEventListener('scroll', () => { const v = pilha.at(-1); if (v) v.rolagem = $main.scrollTop; }, { passive: true });

  // ---------- peças ----------
  const topo = (titulo, sub, direita) => h('header', { class: 'topo' }, h('div', { class: 'topo-texto' }, h('h1', null, titulo), sub ? h('p', null, sub) : null), direita === undefined ? h('button', { class: 'redondo', 'aria-label': 'Voltar', onclick: voltar }, icone('voltar')) : direita);
  const corpo = (...k) => h('div', { class: 'corpo' }, k);
  const valor = (rotulo, v, extra) => h('div', { class: 'cartao valor' }, h('span', { class: 'rotulo' }, rotulo), h('strong', null, v), extra ? h('span', { class: 'rotulo' }, extra) : null);
  const barra = (f) => h('div', { class: 'barra', role: 'progressbar', 'aria-valuenow': Math.round(f * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${Math.max(0, Math.min(100, f * 100))}%` } }));
  const linha = (texto, onclick, { etiqueta, sub, ic } = {}) => h('button', { class: 'cartao linha', onclick }, ic ? icone(ic) : null, h('span', { class: 'cresce' }, texto, sub ? h('small', null, sub) : null), etiqueta || null, icone('seta', 'icone seta'));
  const etiqueta = (texto, cor = 'verde') => h('span', { class: 'etiqueta ' + cor }, texto);
  const grande = (texto, onclick, attrs = {}) => h('button', { class: 'btn primary grande', onclick, ...attrs }, texto);
  const onde = (p) => [p.unidade, p.cidade && `${p.cidade}/${p.uf}`].filter(Boolean).join(' · ');
  const abertas = (p, c) => E.calcularParcelas(p, c).filter(x => !x.pago && x.status !== 'transferida').map(par => ({ p, par, vence: E.dataVencimento(p, par.vencimento) }));
  const ativos = () => state.data.imoveis.filter(p => !p.venda?.data);
  const diaMes = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const COR = { mensal: 'petroleo', financiamento: 'petroleo', balao: 'azul', chaves: 'roxo', entrada: 'azul', outro: 'cinza' };
  const mesLongo = (m) => { const [a, b] = m.split('-').map(Number), t = new Date(a, b - 1, 1).toLocaleDateString('pt-BR', { month: 'long' }); return `${t[0].toUpperCase()}${t.slice(1)} de ${a}`; };
  function linhaParcela({ p, par, vence }, { nome = false, mostrarAno = false } = {}) {
    const hoje = hojeISO(), atraso = !par.pago && vence < hoje;
    return h('button', { class: 'cartao linha parcela' + (atraso ? ' atraso' : ''), onclick: () => par.pago ? T.modalParcela(p, par) : go('pagar', p.id, par.id) },
      h('span', { class: 'cresce' }, h('span', { class: 'etiqueta ' + (par.pago ? 'verde' : atraso ? 'vermelha' : COR[par.tipo] || 'cinza') }, `${diaMes(vence)}${mostrarAno ? '/' + vence.slice(2, 4) : ''} · ${E.TIPOS_PARCELA[par.tipo]}`), nome ? h('small', null, p.nome) : par.descricao && par.descricao !== E.TIPOS_PARCELA[par.tipo] ? h('small', null, par.descricao) : null),
      h('b', null, brl(par.pago ? par.pago.valor : par.valorCorrigido), par.estimado && !par.pago ? h('span', { class: 'fraco', title: 'Valor estimado' }, ' *') : null));
  }

  // ---------- versão nova ----------
  let andamento = null, ultimaBusca = 0;
  const novaVersao = () => { const r = state.atualizacao; return r?.ultima && E.versaoMaisNova(r.ultima, r.atual) ? r : null; };
  const pintarAndamento = () => { for (const el of document.querySelectorAll('.andamento')) el.textContent = andamento || ''; for (const b of document.querySelectorAll('.atualizar')) { b.disabled = !!andamento; b.textContent = andamento ? 'Atualizando…' : 'Atualizar'; } };
  api.aoAtualizar((p) => { if (!andamento) return; andamento = p.permissao ? 'Permita a instalação por este app e volte' : p.porcento < 100 ? `Baixando… ${p.porcento}%` : 'Abrindo a instalação…'; pintarAndamento(); });
  const MIN = 60000; // o GitHub aceita 60 consultas por hora
  /** `espera`: não repete a consulta antes desse tempo. */
  async function buscarVersao(manual, espera = 2 * MIN) {
    if (!manual && (state.data.settings.atualizacoes?.avisar === false || Date.now() - ultimaBusca < espera)) return;
    ultimaBusca = Date.now(); const antes = novaVersao()?.ultima;
    try { state.atualizacao = await api.verificarAtualizacao(); if (manual) toast(novaVersao() ? `Versão ${state.atualizacao.ultima} disponível` : 'Você já está na versão mais recente'); }
    catch (e) { ultimaBusca = 0; if (manual) toast('Não foi possível verificar. Confira a internet'); }
    if ((manual || novaVersao()?.ultima !== antes) && ['painel', 'mais', 'config'].includes(state.view.tipo) && !document.activeElement?.matches('input, select, textarea') && !$modal.open) T.render();
  }
  async function atualizarApp() {
    if (andamento) return;
    andamento = 'Começando…'; pintarAndamento();
    T.salvarJa();
    try { await api.atualizar(); } catch (e) { toast(msgErro(e)); }
    andamento = null; pintarAndamento();
  }
  function cartaoVersao(noPainel) {
    const r = novaVersao(), cfg = state.data.settings.atualizacoes ||= { avisar: true, ignorada: null, notificada: null };
    if (!r || (noPainel && (cfg.ignorada === r.ultima || cfg.avisar === false))) return null;
    return h('div', { class: 'cartao texto versao', role: 'status' }, h('span', { class: 'entre' }, h('b', null, `Versão ${r.ultima} disponível`), noPainel ? h('button', { class: 'redondo menor', 'aria-label': 'Ignorar esta versão', onclick: () => { cfg.ignorada = r.ultima; commit(); } }, '✕') : null), h('p', null, `Você usa a ${r.atual}. Seus dados continuam no app. `, h('span', { class: 'andamento' }, andamento || '')),
      h('div', { class: 'dois' }, h('button', { class: 'btn', onclick: () => api.abrirGitHub(r.url).catch(e => toast(msgErro(e))) }, 'Ver novidades'), r.podeAtualizar ? h('button', { class: 'btn primary atualizar', disabled: !!andamento, onclick: atualizarApp }, andamento ? 'Atualizando…' : 'Atualizar') : null));
  }

  // ---------- Painel ----------
  function painel() {
    const c = ctx(), hoje = c.hoje, lista = ativos(), al = E.alertas(state.data, c);
    if (!state.data.imoveis.length) return boasVindas();
    const atrasadas = al.filter(x => x.dias < 0 && x.tipo === 'parcela'), perto = al.find(x => x.dias >= 0 && x.tipo === 'parcela');
    const prox = E.fluxoMensal(state.data.imoveis, c, E.addMonths(hoje, 1), E.addMonths(hoje, 12)), analises = lista.map(p => [p, analisePadrao(p, c)]);
    const soma = (f) => analises.reduce((s, [, a]) => s + f(a), 0), esteMes = E.fluxoMensal(state.data.imoveis, c, hoje, hoje)[0] || { pago: 0, previsto: 0 };
    const abrir = (l) => l.length > 1 ? go('calendario') : l[0].tipo === 'parcela' ? go('pagar', l[0].imovelId, l[0].parcela.id) : go('imovel', l[0].imovelId, { ir: 'analise', entrega: 'obra', aluguel: 'aluguel' }[l[0].tipo]);
    const outros = al.filter(x => x.tipo !== 'parcela' && x !== perto).slice(0, 3);
    return [topo('Painel', `${E.fmtMes(hoje)} · ${lista.length} ${lista.length === 1 ? 'imóvel' : 'imóveis'}`, h('button', { class: 'redondo', 'aria-label': al.length ? `${al.length} aviso(s)` : 'Sem avisos', onclick: () => go('calendario') }, icone('sino'), al.length ? h('i', { class: 'ponto' }) : null)),
      corpo(cartaoVersao(true),
        atrasadas.length ? h('button', { class: 'cartao alerta', onclick: () => abrir(atrasadas) }, h('span', { class: 'entre' }, h('b', null, atrasadas.length === 1 ? '1 parcela em atraso' : `${atrasadas.length} parcelas em atraso`), etiqueta(atrasadas[0].dias === -1 ? 'há 1 dia' : `há ${-atrasadas[0].dias} dias`, 'vermelha')),
          h('span', null, atrasadas.length === 1 ? `${brl(atrasadas[0].valor)} · venceu ${atrasadas[0].data.slice(0, 7) === hoje ? `dia ${Number(atrasadas[0].data.slice(8))}` : `em ${fmtData(atrasadas[0].data)}`}` : `${brl(atrasadas.reduce((s, x) => s + x.valor, 0))} no total`)) : null,
        !atrasadas.length && perto ? h('button', { class: 'cartao aviso-perto', onclick: () => abrir([perto]) }, h('span', { class: 'entre' }, h('b', null, perto.titulo), etiqueta(E.textoDias(perto.dias), 'petroleo')), h('span', null, `${brl(perto.valor)} · ${perto.imovel}`)) : null,
        outros.map(x => h('button', { class: 'cartao aviso-perto', onclick: () => abrir([x]) }, h('span', { class: 'entre' }, h('b', null, x.titulo), etiqueta(x.tipo === 'entrega' ? (x.dias < 0 ? 'Atrasada' : 'Prazo passou') : E.textoDias(x.dias), x.dias < 0 ? 'vermelha' : 'amarela')), h('span', null, [x.valor == null ? x.texto : brl(x.valor), x.imovel].join(' · ')))),
        valor('Próximo mês', brl(prox[0].previsto + prox[0].pago)),
        valor('Saldo devedor hoje', brl0(soma(a => a.saldoHoje))),
        analises.map(([p, a]) => cartaoImovel(p, a)),
        h('details', { class: 'cartao mais-numeros' }, h('summary', null, 'Mais números'), h('div', { class: 'kv' },
          h('span', null, 'Este mês'), h('span', null, brl(esteMes.pago + esteMes.previsto)), h('span', null, 'A pagar neste mês'), h('span', null, brl(esteMes.previsto)),
          h('span', null, 'Próximos 12 meses'), h('span', null, brl0(prox.reduce((s, l) => s + l.previsto, 0))),
          h('span', null, 'Total investido'), h('span', null, brl0(state.data.imoveis.reduce((s, p) => s + analisePadrao(p, c).investido, 0))), h('span', null, 'Patrimônio líquido estimado'), h('span', null, brl0(soma(a => a.valorMercado - a.saldoHoje))))),
      )];
  }
  const cartaoImovel = (p, a) => h('button', { class: 'cartao imovel', onclick: () => go('imovel', p.id) }, h('span', { class: 'entre' }, h('b', null, p.nome || 'Sem nome'), h('span', { class: 'fraco' }, a.vendido ? 'Vendido' : pct(a.pctPago, 0))), a.vendido ? h('span', { class: 'fraco' }, `Lucro ${brl0(a.lucro)}`) : barra(a.pctPago));
  function boasVindas() {
    return [topo('Do Contrato à Chave', 'Seus imóveis na planta, no bolso', null), corpo(
      h('div', { class: 'cartao texto' }, h('h2', null, 'Já usa o app no computador?'), h('p', null, 'Ligue os dois: seus imóveis e documentos aparecem aqui, e o que você fizer num aparelho chega ao outro.'), grande('Ligar ao computador', () => go('ligar'))),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Começar pelo celular'), h('p', null, 'O app também funciona sozinho, sem computador. Os dados ficam só neste celular.'), h('button', { class: 'btn largo', onclick: T.novoImovel }, 'Cadastrar um imóvel'), h('button', { class: 'btn largo', onclick: T.carregarExemplo }, 'Ver com um imóvel de exemplo')))];
  }

  // ---------- Imóveis ----------
  function imoveis() {
    const c = ctx(), l = ativos().map(p => [p, analisePadrao(p, c)]), vendidos = state.data.imoveis.length - l.length;
    return [topo('Imóveis', `${l.length} em andamento`, null), corpo(l.map(([p, a]) => cartaoImovel(p, a)), !l.length ? h('p', { class: 'vazio' }, 'Nenhum imóvel em andamento.') : null,
      vendidos ? linha('Imóveis vendidos', () => go('vendidos'), { etiqueta: etiqueta(vendidos, 'cinza') }) : null, h('button', { class: 'btn largo', onclick: T.novoImovel }, '+ Adicionar imóvel'))];
  }
  const SECOES = [['parcelas', 'Parcelas'], ['previsao', 'Previsão'], ['financiamento', 'Financiamento'], ['analise', 'Análise e venda'], ['obra', 'Obra e chaves'], ['aluguel', 'Aluguel'], ['documentos', 'Documentos'], ['custos', 'Custos extras'], ['contrato', 'Contrato']];
  function umImovel() {
    const p = imovel(state.view.id); if (!p) { state.view = { tipo: 'imoveis', id: null, aba: 'resumo' }; acompanhar(); return imoveis(); }
    const aba = state.view.aba || 'resumo', nome = p.nome || 'Sem nome';
    if (aba === 'parcelas') return parcelas(p);
    if (aba === 'documentos') return documentos(p);
    if (aba !== 'resumo') return [topo(SECOES.find(s => s[0] === aba)?.[1] || 'Imóvel', nome), h('div', { class: 'corpo page-body' }, vistas[aba](p))];
    const c = ctx(), a = analisePadrao(p, c), atraso = abertas(p, c).filter(x => x.vence < hojeISO()).length, k = E.indexKey(p, 'obra'), ent = E.situacaoEntrega(p, c), indiceOk = !k || (state.data.indices[k] && !state.idx.erros[k]);
    const etq = { parcelas: !p.parcelas.length ? etiqueta('Cadastrar', 'petroleo') : atraso ? etiqueta(atraso === 1 ? '1 em atraso' : `${atraso} em atraso`, 'vermelha') : etiqueta(a.vendido ? 'Vendido' : 'Em dia', a.vendido ? 'cinza' : 'verde'), previsao: a.vendido ? null : indiceOk ? etiqueta('Em dia') : etiqueta('Sem índice', 'amarela'), documentos: p.anexos?.length ? etiqueta(p.anexos.length, 'cinza') : null, obra: ent?.real ? etiqueta('Entregue') : ent?.emAtraso ? etiqueta('Atrasada', 'vermelha') : p.andamento?.length ? etiqueta(`${[...p.andamento].sort((x, y) => x.data.localeCompare(y.data)).at(-1).pct}%`, 'cinza') : null, aluguel: E.aluguelEmAberto(p, c) ? etiqueta('A receber', 'amarela') : null };
    return [topo(nome, onde(p) || 'Complete os dados em Contrato'), corpo(
      h('div', { class: 'cartao' }, h('span', { class: 'entre' }, h('span', { class: 'fraco' }, 'Já pago'), h('b', null, brl0(a.totalPagoParcelas))), barra(a.pctPago)),
      SECOES.map(([s, t]) => linha(t, () => go('imovel', p.id, s), { etiqueta: etq[s] })), p.parcelas.length ? h('button', { class: 'btn largo', onclick: () => X.pdfImovel(p) }, 'Relatório em PDF') : null)];
  }
  function parcelas(p) {
    const f = state.filtroCelular || 'abertas', c = ctx(), todas = E.calcularParcelas(p, c).map(par => ({ p, par, vence: E.dataVencimento(p, par.vencimento) }));
    const l = todas.filter(({ par }) => f === 'todas' || (f === 'pagas' ? par.pago : !par.pago && par.status !== 'transferida')); if (f === 'pagas') l.reverse();
    const soma = l.reduce((s, { par }) => s + Number(par.pago ? par.pago.valor : par.valorCorrigido || 0), 0); let ano = '';
    return [topo('Parcelas', p.nome), corpo(T.segmented([['abertas', 'A pagar'], ['pagas', 'Pagas'], ['todas', 'Todas']], f, (v) => { state.filtroCelular = v; T.render(); $main.scrollTop = 0; }),
      l.length ? h('p', { class: 'fraco' }, `${l.length} parcela(s) · ${brl(soma)}`) : h('p', { class: 'vazio' }, 'Nenhuma parcela aqui.'),
      l.map(x => { const a = x.vence.slice(0, 4), t = a !== ano ? h('h2', { class: 'mes' }, ano = a) : null; return [t, linhaParcela(x)]; }),
      l.some(x => x.par.estimado && !x.par.pago) ? h('p', { class: 'fraco pequeno' }, '* Valor estimado: o índice do mês ainda não foi publicado.') : null,
      h('div', { class: 'dois' }, h('button', { class: 'btn largo', onclick: () => T.modalParcela(p, null) }, '+ Parcela'), h('button', { class: 'btn largo', onclick: () => T.modalSerie(p) }, 'Gerar série')), f !== 'pagas' ? h('button', { class: 'btn largo', onclick: () => X.modalAntecipar(p) }, 'Antecipar parcelas') : null)];
  }

  // ---------- Pagar ----------
  let rascunho = null; // o que foi digitado continua ao voltar da câmera
  function pagar() {
    const p = imovel(state.view.id), par = p && E.calcularParcelas(p, ctx()).find(x => x.id === state.view.aba);
    if (!par || par.pago) { pilha.pop(); state.view = { ...(pilha.at(-1) || { tipo: 'painel' }) }; return telaAtual(); }
    if (rascunho?.id !== par.id) rascunho = { id: par.id, data: hojeISO(), valor: Math.round(par.valorCorrigido * 100) / 100 };
    const dt = h('input', { type: 'date', value: rascunho.data, onchange: (e) => { rascunho.data = e.target.value; } }), v = T.campoDinheiro(rascunho.valor), docs = (p.anexos || []).filter(a => a.parcelaId === par.id);
    v.addEventListener('input', () => { rascunho.valor = E.lerDinheiro(v.value); });
    const conf = X.conferencia(p, par, v, dt, (n) => { rascunho.valor = n; }), codigo = h('div', { class: 'cartao' }, X.campoCodigo(p, par.id, (r) => { if (r.valor && !r.outroMes) { rascunho.valor = r.valor; T.render(); } }));
    const caixa = (rotulo, campo) => h('label', { class: 'cartao campo' }, h('span', { class: 'rotulo' }, rotulo), campo);
    return [topo('Pagar parcela', p.nome), h('div', { class: 'corpo com-rodape' },
      valor('Valor corrigido', brl(par.valorCorrigido), `${E.TIPOS_PARCELA[par.tipo]} · vence em ${fmtData(E.dataVencimento(p, par.vencimento))}${par.estimado ? ' · estimado' : ''}`),
      caixa('Pago em', dt), caixa('Valor do boleto', h('span', { class: 'reais' }, 'R$ ', v)), conf, codigo,
      docs.map(a => linhaDocumento(p, a)),
      h('button', { class: 'tracejado', onclick: () => go('documento', p.id, par.id) }, icone('camera'), h('b', null, 'Fotografar comprovante'), h('span', { class: 'fraco' }, 'ou escolher um arquivo')),
      h('button', { class: 'link', onclick: () => T.modalParcela(p, par) }, 'Editar parcela')),
    h('footer', { class: 'rodape' }, grande('Marcar como paga', () => {
      if (!E.lerDinheiro(v.value)) return toast('Informe o valor pago');
      if (!dt.value || !dt.validity.valid) return toast('Informe a data do pagamento');
      p.parcelas.find(x => x.id === par.id).pago = { data: dt.value, valor: E.lerDinheiro(v.value) };
      rascunho = null; commit({ rerender: false }); toast('Pagamento registrado'); voltar();
    }))];
  }

  // ---------- Documentos ----------
  const linhaDocumento = (p, a) => h('div', { class: 'cartao linha documento' }, h('button', { class: 'cresce', onclick: () => verDocumento(p.id, a.arquivo) }, icone('papel'), h('span', null, a.nome, h('small', null, `${a.categoria || 'Documento'} · ${fmtData(a.data)}${api.temAqui(p.id, a.arquivo) ? '' : ' · no Drive'}`))),
    h('button', { class: 'redondo menor', 'aria-label': `Excluir ${a.nome}`, onclick: () => confirmar(`Excluir "${a.nome}"? O documento sai deste celular${gd.status?.conectado ? ', do Google Drive e do computador' : ''}.`, async () => { try { await api.removerAnexo(p.id, a.arquivo); p.anexos = p.anexos.filter(x => x.id !== a.id); commit(); } catch (e) { toast(msgErro(e)); } }) }, icone('lixo')));
  const novoAnexo = (p, a, categoria, parcelaId, ref) => (p.anexos ||= []).push({ id: E.novoId(), ...a, categoria, parcelaId: parcelaId || null, ...(ref ? { ref } : {}), data: hojeISO() });
  /** Foto presa a um item da obra ou da vistoria. */
  const fotografar = (p, ref, categoria) => go('documento', p.id, `ref:${categoria}:${ref}`);
  function documentos(p) {
    const l = [...(p.anexos || [])].sort((a, b) => b.data.localeCompare(a.data));
    return [topo('Documentos', p.nome), corpo(h('button', { class: 'tracejado', onclick: () => go('documento', p.id, '') }, icone('camera'), h('b', null, 'Fotografar documento'), h('span', { class: 'fraco' }, 'ou escolher um arquivo')), l.map(a => linhaDocumento(p, a)), !l.length ? h('p', { class: 'vazio' }, 'Boletos, comprovantes, contrato e notas ficam aqui.') : null)];
  }
  async function verDocumento(imovelId, arquivo) {
    const a = imovel(imovelId)?.anexos?.find(x => x.arquivo === arquivo);
    try {
      if (!api.temAqui(imovelId, arquivo)) toast('Buscando no Google Drive…');
      const d = await api.documento(imovelId, arquivo);
      const enviar = () => api.compartilharDocumento(imovelId, arquivo, a?.nome).catch(e => toast(msgErro(e)));
      if (!d.imagem) return await api.abrirNoSistema(d.uri).catch(enviar);
      const v = h('div', { class: 'visor', role: 'dialog', 'aria-label': a?.nome || 'Documento' }, h('div', { class: 'visor-topo' }, h('span', { class: 'cresce' }, a?.nome || ''), h('button', { class: 'btn', onclick: enviar }, 'Compartilhar'), h('button', { class: 'btn', onclick: () => v.remove() }, 'Fechar')), h('div', { class: 'visor-foto' }, h('img', { src: d.imagem, alt: a?.nome || '' })));
      document.body.append(v);
    } catch (e) { toast(msgErro(e)); }
  }
  api.verDocumento = verDocumento;

  let novoDoc = null; // { foto, url, arquivo }
  const soltarDoc = () => { if (novoDoc?.url) URL.revokeObjectURL(novoDoc.url); novoDoc = null; };
  function documento() {
    const p = imovel(state.view.id), [, categoriaFoto, ref] = /^ref:([^:]+):(.+)$/.exec(state.view.aba || '') || [], parcelaId = ref ? null : state.view.aba || null; if (!p) return painel();
    const par = p.parcelas.find(x => x.id === parcelaId), tipo = h('select', { 'aria-label': 'Tipo' }, T.CATEGORIAS_ANEXO.map(x => h('option', { value: x, selected: x === (categoriaFoto || (par ? 'Comprovante' : 'Boleto')) }, x)));
    const moldura = h('div', { class: 'moldura' }), quadro = h('div', { class: 'quadro' }, moldura, ['a', 'b', 'c', 'd'].map(x => h('i', { class: 'canto ' + x }))), acoes = h('div', { class: 'dois' }), salvar = grande('Salvar documento', () => guardar(), { disabled: true }), estado = h('div', { class: 'salvando', hidden: true, role: 'status' }, 'Salvando…', h('span', { class: 'barra-envio solta' }, h('i')));
    const fecharCamera = () => { camera?.fechar(); camera = null; };
    aposSair = () => { fecharCamera(); soltarDoc(); };
    const pintar = (fase) => {
      moldura.className = 'moldura ' + fase; salvar.disabled = !novoDoc;
      if (fase === 'vazia') { moldura.replaceChildren(h('button', { class: 'folha', onclick: ligar }, h('span', { class: 'desenho', html: '<svg viewBox="0 0 140 190" fill="none" stroke="currentColor" stroke-width="2.500" stroke-linecap="round" aria-hidden="true"><path d="M10 2h88l40 40v138a8 8 0 0 1-8 8H10a8 8 0 0 1-8-8V10a8 8 0 0 1 8-8z" fill="rgba(120,145,175,.14)"/><path d="M98 2v32a8 8 0 0 0 8 8h32M20 30h40M20 54h52M20 66h38M20 82h100v66H20zM20 104h100M52 82v66M88 82v66M82 168h36" opacity=".55"/></svg>' }), h('span', { class: 'chamada' }, icone('camera'), 'Toque para fotografar')));
        acoes.replaceChildren(h('button', { class: 'btn largo', onclick: escolher }, 'Escolher arquivo')); }
      else if (fase === 'camera') acoes.replaceChildren(h('button', { class: 'disparo', 'aria-label': 'Tirar foto', onclick: tirar }));
      else { moldura.replaceChildren(novoDoc.url ? h('img', { src: novoDoc.url, alt: 'Foto do documento' }) : h('div', { class: 'folha' }, icone('papel', 'icone enorme'), h('span', null, novoDoc.nome))); acoes.replaceChildren(h('button', { class: 'btn largo', onclick: () => { soltarDoc(); novoDoc = null; ligar(); } }, novoDoc.url && novoDoc.foto ? 'Tirar outra' : 'Usar a câmera'), h('button', { class: 'btn largo', onclick: escolher }, 'Escolher arquivo')); }
    };
    async function ligar() { moldura.replaceChildren(h('span', { class: 'fraco' }, 'Abrindo a câmera…')); try { const tela = state.view, c = await abrirCamera(moldura); if (state.view !== tela || !moldura.isConnected) return c.fechar(); fecharCamera(); camera = c; moldura.querySelector('.fraco')?.remove(); pintar('camera'); } catch (e) { toast(msgErro(e)); pintar('vazia'); } }
    async function tirar() { try { const b = await camera.foto(); fecharCamera(); novoDoc = { blob: b, url: URL.createObjectURL(b), foto: true }; pintar('pronta'); } catch (e) { toast(msgErro(e)); } }
    async function escolher() { const [f] = await api.escolher(); if (!f) return; fecharCamera(); soltarDoc(); novoDoc = { blob: f, nome: f.name, url: /^image\/(jpeg|png|webp)/.test(f.type) ? URL.createObjectURL(f) : null }; pintar('pronta'); }
    async function guardar() {
      if (!novoDoc) return;
      salvar.disabled = true; estado.hidden = false;
      const nome = novoDoc.nome || `${tipo.value.replace(/\s*\/\s*/g, ' e ')} ${new Date().toLocaleString('sv').slice(0, 16).replace(':', 'h')}.jpg`;
      try { novoAnexo(p, await api.guardarDocumento(p.id, novoDoc.blob, nome), tipo.value, parcelaId, ref); commit({ rerender: false }); toast('Documento salvo'); voltar(); }
      catch (e) { salvar.disabled = false; estado.hidden = true; toast(msgErro(e)); }
    }
    pintar(novoDoc ? 'pronta' : 'vazia');
    return [topo(ref ? 'Nova foto' : 'Novo documento', ref ? categoriaFoto : par ? `${E.TIPOS_PARCELA[par.tipo]} de ${E.fmtMes(par.vencimento)}` : 'Foto pela câmera'), corpo(quadro, acoes, h('label', { class: 'cartao campo' }, h('span', { class: 'rotulo' }, 'Tipo'), tipo), salvar, estado)];
  }

  // ---------- Leitura pela câmera ----------
  let semAbrir = false; // ao sair do app a tela é refeita, mas a câmera não abre sozinha
  /** Procura o código na imagem inteira. Devolve o que `aceitar` devolveu, ou null se a pessoa saiu da tela. */
  async function lerComCamera(caixa, uso, aceitar, dica, aviso) {
    const botao = caixa.firstChild; let c = null, luz = null, demora = null; botao.hidden = true;
    const faixa = aviso && h('div', { class: 'aviso-leitor' }, aviso); if (faixa) caixa.append(faixa);
    try {
      const tela = state.view; c = await abrirCamera(caixa, uso);
      if (state.view !== tela || !caixa.isConnected) return null;
      camera?.fechar(); camera = c;
      if (c.luz) { let acesa = false; luz = h('button', { class: 'luz', 'aria-pressed': 'false', onclick: () => { acesa = !acesa; luz.setAttribute('aria-pressed', acesa); c.luz(acesa).catch(() => {}); } }, 'Lanterna'); caixa.append(luz); }
      demora = setTimeout(() => { dica.textContent = `Ainda não consegui ler. Aproxime ou afaste devagar, até a imagem ficar nítida${luz ? ', ou acenda a lanterna' : ' e bem iluminada'}.`; }, 8000);
      return await c.ler(aceitar);
    } catch (e) { toast(msgErro(e)); return null; }
    finally { clearTimeout(demora); luz?.remove(); faixa?.remove(); c?.fechar(); if (camera === c) camera = null; botao.hidden = false; }
  }
  const sairDaLeitura = () => { camera?.fechar(); camera = null; soltarLeitor(); };

  // ---------- Código do boleto ou Pix ----------
  function codigo() {
    const p = imovel(state.view.id), parId = state.view.aba, par = p?.parcelas.find(x => x.id === parId); if (!par) return painel();
    const vence = E.dataVencimento(p, par.vencimento), dica = h('p', { class: 'fraco centro' }, 'Aponte para o código de barras do boleto ou para o QR code do Pix. Não precisa enquadrar: o app acha sozinho.');
    const quadro = h('div', { class: 'quadro qr-leitor codigo-leitor' }, h('div', { class: 'moldura vazia' }, h('button', { class: 'folha', onclick: () => ler() }, h('span', { class: 'chamada' }, icone('barras'), 'Toque para ler o código'))), ['a', 'b', 'c', 'd'].map(x => h('i', { class: 'canto ' + x }))), caixa = quadro.firstChild;
    aposSair = sairDaLeitura; prepararLeitor();
    async function ler() {
      const r = await lerComCamera(caixa, 'pagamento', (t) => lerCodigo(t, vence), dica), g = r && X.guardarCodigo(p, parId, r.codigo); if (!g) return;
      if (g.valor && !g.outroMes && rascunho?.id === parId) rascunho.valor = g.valor;
      voltar(); toast(g.outroMes ? `Atenção: este boleto vence em ${fmtData(g.outroMes)}` : 'Código lido e guardado');
    }
    if (!semAbrir) setTimeout(() => { if (caixa.isConnected && !camera) ler(); }); // a pessoa já tocou em "Ler com a câmera"
    return [topo('Ler código', `${E.TIPOS_PARCELA[par.tipo]} de ${E.fmtMes(par.vencimento)}`), corpo(quadro, dica)];
  }

  // ---------- Agenda ----------
  function agenda() {
    const c = ctx(), hoje = hojeISO(), todas = ativos().flatMap(p => abertas(p, c)).sort((a, b) => a.vence.localeCompare(b.vence)), atrasadas = todas.filter(x => x.vence < hoje), proximas = todas.filter(x => x.vence >= hoje), n = state.agendaAte || 24, nome = ativos().length > 1; let mes = '';
    return [topo('Agenda', 'Próximos vencimentos', null), corpo(
      atrasadas.length ? [h('h2', { class: 'mes' }, 'Em atraso'), atrasadas.map(x => linhaParcela(x, { nome, mostrarAno: true }))] : null,
      proximas.slice(0, n).map(x => { const m = x.vence.slice(0, 7), t = m !== mes ? h('h2', { class: 'mes' }, mesLongo(mes = m)) : null; return [t, linhaParcela(x, { nome })]; }),
      !todas.length ? h('p', { class: 'vazio' }, 'Nenhuma parcela em aberto.') : null,
      proximas.length > n ? h('button', { class: 'btn largo', onclick: () => { state.agendaAte = n + 36; T.render(); } }, 'Ver mais') : null,
      proximas.slice(0, n).some(x => x.par.estimado) ? h('p', { class: 'fraco pequeno' }, '* Valor estimado: o índice do mês ainda não foi publicado.') : null)];
  }

  // ---------- Mais ----------
  function mais() {
    const s = gd.status, erros = Object.keys(state.idx.erros).length;
    return [topo('Mais', null, null), corpo(
      cartaoVersao(false),
      s?.conectado ? linha('Sincronização', () => go('config'), { sub: 'Google Drive e computador', etiqueta: s.ultimoErro ? etiqueta('Com erro', 'vermelha') : T.envioPendente() ? etiqueta('Salvando', 'petroleo') : etiqueta('Em dia') }) : linha('Ligar ao computador', () => go('ligar'), { sub: 'Os mesmos imóveis nos dois' }),
      linha('Imposto de Renda', () => go('imposto'), { sub: 'Resumo do ano em PDF' }), linha('Remessas', () => go('remessas'), { sub: 'Euros, quem enviou e cotação' }), linha('Índices', () => go('indices'), { etiqueta: state.idx.carregando ? etiqueta('Atualizando', 'petroleo') : erros ? etiqueta(`${erros} com erro`, 'amarela') : etiqueta('Em dia') }),
      linha('Imóveis vendidos', () => go('vendidos')), linha('Configurações', () => go('config'), { sub: 'Avisos, bloqueio e seus dados' }),
      linha('Levar vencimentos para a agenda', () => api.exportarAgenda(E.gerarICS(state.data, ctx())).catch(e => toast(msgErro(e))), { sub: 'Google Agenda ou Calendário' }), linha('Enviar comentário', T.modalComentario),
      h('p', { class: 'fraco pequeno centro' }, `Do Contrato à Chave ${state.versao || ''}`))];
  }

  // ---------- Ligar ao computador ----------
  function ligar() {
    const quadro = h('div', { class: 'quadro qr-leitor' }, h('div', { class: 'moldura vazia' }, h('button', { class: 'folha', onclick: () => ler() }, h('span', { class: 'chamada' }, icone('camera'), 'Toque para ler o código'))), ['a', 'b', 'c', 'd'].map(x => h('i', { class: 'canto ' + x }))), caixa = quadro.firstChild, txt = h('input', { type: 'password', placeholder: 'DCC1.…', autocomplete: 'off', 'aria-label': 'Código de ligação' }), bt = h('button', { class: 'btn largo', onclick: () => entrar(txt.value) }, 'Usar o código colado');
    const dica = h('p', { class: 'fraco centro' }, 'Aponte para o código na tela do computador. Não precisa enquadrar.');
    aposSair = sairDaLeitura; prepararLeitor();
    let ocupado = false;
    async function ler() { const t = await lerComCamera(caixa, 'qr', (x) => x.startsWith('DCC1.') ? x : null, dica, 'Aponte para o código do computador'); if (t) entrar(t); }
    if (!semAbrir) setTimeout(() => { if (caixa.isConnected && !camera) ler(); }); // a pessoa já tocou em "Ligar ao computador"
    // um código de outra pessoa levaria os dados daqui para a pasta dela
    const entrar = (t) => state.data.imoveis.length ? confirmar('Ligar este celular ao computador deste código? Os imóveis que estão aqui vão para a pasta do Google Drive ligada a ele. Só continue se o código apareceu no seu computador.', () => juntar(t), 'Ligar') : juntar(t);
    async function juntar(t) {
      if (ocupado) return; ocupado = true; bt.disabled = true; toast('Ligando…');
      try {
        gd.status = await api.drive.entrar(t); txt.value = ''; delete state.data.sinc; T.salvar();
        const r = await T.enviarDrive({ conferir: true });
        if (r && !r.ok) throw new Error(r.erro);
        go('painel'); toast('Pronto: celular e computador ligados');
      } catch (e) { toast(msgErro(e)); } finally { ocupado = false; bt.disabled = false; }
    }
    return [topo('Ligar ao computador', 'Os mesmos imóveis nos dois'), corpo(
      h('div', { class: 'cartao texto' }, h('p', null, 'No app do computador, abra ', h('b', null, 'Configurações'), ' e, no quadro ', h('b', null, 'Celular'), ', clique em ', h('b', null, 'Ligar um celular'), '. Depois, aponte a câmera para o código que aparecer.')),
      quadro, dica, state.data.imoveis.length ? h('p', { class: 'fraco pequeno' }, 'Os imóveis que já estão neste celular vão se juntar aos do computador.') : null,
      h('details', { class: 'cartao texto' }, h('summary', null, 'Sem câmera? Colar o código'), field('Código de ligação', txt), bt))];
  }

  // ---------- Configurações ----------
  function config() {
    const st = state.data.settings, al = st.alertas, mv = st.movel ||= {}, s = gd.status, pj = st.projecao; pj.taxasFixas ||= {};
    const chave = (texto, ligada, onchange, sub) => h('label', { class: 'chave' }, h('span', { class: 'cresce' }, texto, sub ? h('small', null, sub) : null), h('input', { type: 'checkbox', role: 'switch', checked: ligada, onchange }));
    const perm = h('p', { class: 'fraco pequeno' });
    avisos.permitido().then(x => { if (x !== 'granted' && mv.avisar !== false) perm.replaceChildren('Os avisos estão bloqueados neste celular. ', h('button', { class: 'link', onclick: async () => { if (await avisos.pedirPermissao()) { reagendar(); T.render(); } else toast('Libere os avisos nas configurações do celular, em Apps'); } }, 'Permitir avisos')); }).catch(() => {});
    return [topo('Configurações', `Versão ${state.versao || ''}`), h('div', { class: 'corpo page-body' },
      h('div', { class: 'cartao texto' }, h('h2', null, 'Sincronização'), s?.conectado ? [h('p', null, 'Pasta: ', h('b', null, s.pasta?.nome || '')), h('p', { class: 'drive-status fraco' }, T.textoDrive()), T.indicadorSalvo(),
        h('button', { class: 'btn primary largo', onclick: () => T.enviarDrive({ conferir: true, forcar: true }).then(r => r?.ok && !r.dados && toast('Tudo sincronizado')) }, 'Sincronizar agora'),
        h('button', { class: 'btn largo', onclick: T.modalAparelhos }, 'Aparelhos sincronizando'),
        h('button', { class: 'btn largo', onclick: () => confirmar('Desligar este celular do computador? Os imóveis continuam nos dois, mas o que você mudar em um não chega mais ao outro.', async () => { gd.status = await api.drive.desconectar(); T.render(); }, 'Desligar') }, 'Desligar do computador')]
        : [h('p', null, 'Os dados estão só neste celular. Ligue ao computador para ter uma cópia no seu Google Drive.'), h('button', { class: 'btn primary largo', onclick: () => go('ligar') }, 'Ligar ao computador')]),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Avisos de vencimento'), chave('Avisar neste celular', mv.avisar !== false, async (e) => { mv.avisar = e.target.checked; if (e.target.checked) await avisos.pedirPermissao().catch(() => {}); commit(); }, 'Às 9h, mesmo com o app fechado'), chave('Mostrar o valor no aviso', !mv.semValor, (e) => { mv.semValor = !e.target.checked; commit(); }), perm,
        h('div', { class: 'form' }, field('Mensais: avisar antes (dias)', inNum(al, 'diasMensal', { step: 1, min: 0 })), field('Balões e chaves: avisar antes (dias)', inNum(al, 'diasGrande', { step: 1, min: 0 })))),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Bloqueio'), chave('Pedir digital, rosto ou senha', bloqueio.estaLigado(), async (e) => { const c = e.target, quer = c.checked; if (quer && !await bloqueio.disponivel()) { c.checked = false; return toast('Cadastre antes uma digital ou senha no celular'); } try { await bloqueio.ligar(quer); toast(quer ? 'Bloqueio ligado' : 'Bloqueio desligado'); } catch { c.checked = !quer; toast('Não foi possível confirmar'); } }, 'Ao abrir o app e depois de um minuto fora dele')),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Atualizações'), h('p', null, `Versão instalada: ${state.versao || ''}`), chave('Avisar quando houver versão nova', st.atualizacoes?.avisar !== false, (e) => { (st.atualizacoes ||= {}).avisar = e.target.checked; st.atualizacoes.ignorada = null; commit(); }), h('button', { class: 'btn largo', onclick: () => buscarVersao(true) }, 'Verificar agora'), cartaoVersao(false)),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Projeção e padrões'), h('div', { class: 'form' }, field('Método', T.inSelect(pj, 'modo', [['media12', 'Média dos últimos 12 meses'], ['fixa', 'Taxa anual fixa']])), field('Cenário', T.inSelect(pj, 'cenario', [['base', 'Base'], ['otimista', 'Otimista (metade)'], ['pessimista', 'Pessimista (1,5×)']])), pj.modo === 'fixa' ? ['CUB', 'INCC-DI', 'INCC-M', 'IPCA', 'IGPM', 'CDI'].map(k => field(`${k} (% ao ano)`, inNum(pj.taxasFixas, k, { step: 0.1 }))) : null, field('Corretagem na venda (%)', inNum(st, 'corretagemPct', { step: 0.5, min: 0 })))),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Imposto de Renda'), X.campoResidencia()),
      h('div', { class: 'cartao texto' }, h('h2', null, 'Seus dados'), h('p', null, 'Ficam na área privada do app neste celular. Se você desinstalar o app sem sincronizar, eles se perdem.'),
        h('button', { class: 'btn largo', onclick: () => api.exportar(state.data).catch(e => toast(msgErro(e))) }, 'Exportar cópia dos dados'), h('button', { class: 'btn largo', onclick: () => confirmar('Importar uma cópia troca todos os dados atuais. Continuar?', async () => { try { const d = await api.importar(state.data); if (d) { T.trocarNoLugar(state.data, d); commit({ checarIndices: true }); toast('Cópia importada'); } } catch (e) { toast(msgErro(e)); } }, 'Importar') }, 'Importar cópia'), h('p', { class: 'fraco pequeno' }, 'A cópia exportada leva os dados. Os documentos vão pela sincronização.')))];
  }

  /** Tela do computador dentro da moldura do celular. */
  function emprestada(nos, titulo, sub) {
    const l = [nos].flat(Infinity).filter(Boolean), cab = l.find(n => n.classList?.contains('page-head')), acoes = cab?.querySelector('.actions');
    return [topo(titulo, sub), h('div', { class: 'corpo page-body' }, acoes?.children.length ? acoes : null, l.filter(n => n !== cab).flatMap(n => n.classList?.contains('page-body') ? [...n.children] : [n]))];
  }

  // ---------- desenhar ----------
  const TELAS = { painel, imoveis, imovel: umImovel, pagar, documento, codigo, calendario: agenda, mais, config, ligar, indices: () => emprestada(vistas.indices(), 'Índices', 'Banco Central, CBIC e Mercado Bitcoin'), remessas: () => emprestada(vistas.remessas(), 'Remessas', 'Euros enviados e reais recebidos'), vendidos: () => emprestada(vistas.vendidos(), 'Imóveis vendidos'), imposto: () => emprestada(vistas.imposto(), 'Imposto de Renda', state.data.settings.residencia === 'exterior' ? 'Para quem mora fora do Brasil' : 'Para quem mora no Brasil') };
  const telaAtual = () => (TELAS[state.view.tipo] || painel)();
  let ultima = '';
  function render() {
    const k = chaveDe(state.view);
    if (k === ultima && ['documento', 'ligar', 'codigo'].includes(state.view.tipo) && $main.firstChild) return; // com a câmera aberta, a tela não é refeita por trás
    aposSair?.(); aposSair = null; T.destruirGraficos();
    acompanhar();
    const mesma = k === ultima, y = $main.scrollTop, nos = telaAtual();
    ultima = chaveDe(state.view); document.body.dataset.tela = state.view.tipo;
    $main.replaceChildren(...[nos].flat(Infinity).filter(Boolean)); $main.scrollTop = mesma ? y : 0;
    const dona = DONA[state.view.tipo] || (raiz(state.view) ? state.view.tipo : null);
    $abas.hidden = !dona;
    $abas.replaceChildren(...ABAS.map(([t, nome, ic, cheio]) => h('button', { class: t === dona ? 'ativa' : '', 'aria-current': t === dona ? 'page' : null, onclick: () => go(t) }, icone(t === dona ? cheio : ic), h('span', null, nome))));
    reagendar();
  }
  // antes da 140, o Capacitor encurta a tela em vez de informar a altura dos botões do sistema (SystemBars)
  document.body.classList.toggle('encurtada', +(navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] || 999) < 140);
  // com o teclado aberto o menu sai, para não cobrir o campo
  let alto = innerHeight, largo = innerWidth; addEventListener('resize', () => { if (innerWidth !== largo) { largo = innerWidth; alto = innerHeight; } alto = Math.max(alto, innerHeight); document.body.classList.toggle('teclado', innerHeight < alto - 150); });
  let relogio = null;
  const reagendar = () => { clearTimeout(relogio); relogio = setTimeout(() => avisos.agendar(E, state.data, ctx()).catch(() => {}), 1200); };

  // ---------- sistema ----------
  App.addListener('backButton', () => { if (!document.querySelector('.bloqueio')) voltar(); });
  let ultimaVez = Date.now();
  App.addListener('appStateChange', ({ isActive }) => {
    bloqueio.mudou(isActive);
    if (!isActive) { T.salvarJa(); ultimaVez = Date.now(); camera?.fechar(); if (camera) { camera = null; ultima = ''; semAbrir = true; T.render(); semAbrir = false; } return; }
    if (state.data && Date.now() - ultimaVez > 30000) { if (!document.activeElement?.matches('input, select, textarea') && !$modal.open) T.render(); T.enviarDrive({ conferir: true }); T.atualizarIndices(); }
    if (state.data) buscarVersao();
  });
  avisos.aoTocar(({ imovel: i, parcela }) => { const ir = () => { if (!state.data?.imoveis.length) return setTimeout(ir, 300); if (imovel(i)?.parcelas.some(x => x.id === parcela && !x.pago)) go('pagar', i, parcela); }; ir(); });
  api.info().then(i => { state.versao = i.versao; if (['mais', 'config'].includes(state.view.tipo)) T.render(); });
  async function pronto() {
    if (state.data.imoveis.length && state.data.settings.movel?.avisar !== false && await avisos.permitido().catch(() => '') === 'prompt') await avisos.pedirPermissao().catch(() => {});
    reagendar();
    await buscarVersao();
    setInterval(() => { if (document.visibilityState === 'visible') buscarVersao(false, 15 * MIN); }, 5 * MIN); // app aberto o dia todo
  }
  return { render, pronto, fotografar, pintarIndices: () => { if (state.view.tipo === 'mais') T.render(); }, recebeu: () => reagendar() };
}
