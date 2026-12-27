// Telas extras: conferência da cobrança, código do boleto, antecipação, distrato, obra e chaves, aluguel, imposto e relatórios.
// Recebe de app.js as peças de tela; o celular usa as mesmas.
import * as E from './engine.js';
import * as C from './contas.js';
import { lerCodigo, formatarCodigo, NOME_CODIGO } from './pagamento.js';
import { criarPdf } from './pdf.js';

const RESIDENCIAS = [['brasil', 'No Brasil'], ['exterior', 'Fora do Brasil']];
const INDICES_ALUGUEL = [['IGPM', 'IGP-M'], ['IPCA', 'IPCA'], ['INCC-DI', 'INCC-DI'], ['NENHUM', 'Sem reajuste']];

export function criarExtras(T) {
  const { state, h, brl, brl0, pct, num, fmtData, hojeISO, ctx, analisePadrao, go, commit, render, toast, msgErro, abrirModal, confirmar, field, inText, inNum, inDate, inMoney, inSelect, campoDinheiro, segmented, tile, pageHead, $modal } = T;
  const kv = (linhas) => h('div', { class: 'kv' }, linhas.filter(Boolean).map(([r, v, c = '']) => [h('span', { class: c.includes('total') ? 'total' : '' }, r), h('span', { class: c }, v)]));
  const data = (v = '') => h('input', { type: 'date', value: v });
  const copiar = (t, aviso) => window.api.copiar(t).then(() => toast(aviso)).catch(e => toast(msgErro(e)));
  const nomeArquivo = (t) => t.replace(/[\\/:*?"<>|\s]+/g, ' ').trim();
  const calculada = (p, id) => E.calcularParcelas(p, ctx()).find(x => x.id === id);

  // ---------- fotos presas a um item (obra, vistoria) ----------
  const fotosDe = (p, ref) => (p.anexos || []).filter(a => a.ref === ref);
  function fotos(p, ref, categoria) {
    const mini = (a) => {
      const b = h('button', { class: 'mini-foto', title: a.nome, 'aria-label': `Abrir ${a.nome}`, onclick: () => window.api.abrirAnexo(p.id, a.arquivo).catch(e => toast(msgErro(e))) }, '📎');
      window.api.imagem(p.id, a.arquivo).then(src => src && b.replaceChildren(h('img', { src, alt: a.nome, loading: 'lazy' }))).catch(() => {});
      return b;
    };
    return h('div', { class: 'fotos' }, fotosDe(p, ref).map(mini), h('button', { class: 'btn sm', onclick: () => T.movel() ? T.movel().fotografar(p, ref, categoria) : T.anexar(p, { categoria, ref }) }, '+ Foto'));
  }
  /** Foto em JPEG, no tamanho do relatório. Devolve null se o arquivo não estiver aqui ou não for imagem. */
  async function fotoParaPdf(p, a) {
    try {
      const src = await window.api.imagem(p.id, a.arquivo); if (!src) return null;
      const img = new Image(); img.src = src; await img.decode();
      const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight)), c = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) }), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .82));
      return { jpeg: new Uint8Array(await b.arrayBuffer()), l: c.width, a: c.height };
    } catch { return null; }
  }

  // ---------- pagar: conferência e atraso ----------
  /** Quadro que acompanha o valor e a data digitados: diz se a cobrança bate com o índice e quanto é a multa do atraso. */
  function conferencia(p, par, campoValor, campoData, aoUsar = () => {}) {
    const el = h('div', { class: 'conferencia', role: 'status' });
    const pintar = () => {
      const e = C.encargosAtraso(p, par, campoData.value), r = C.conferirCobranca(p, par, ctx(), E.lerDinheiro(campoValor.value), e.total), nos = [];
      if (e.dias) nos.push(h('div', { class: 'note warn' }, `Pago ${e.dias} dia(s) depois do vencimento: ${brl(e.base)} + multa de ${num(e.multaPct, e.multaPct % 1 ? 2 : 0)}% (${brl(e.multa)}) + juros (${brl(e.juros)}) = `, h('b', null, brl(e.total)), '. ',
        r && Math.abs(r.diferenca) < 0.005 ? null : h('button', { class: 'link', type: 'button', onclick: () => { campoValor.value = num(e.total); aoUsar(e.total); pintar(); } }, 'Usar este valor')));
      if (r && e.dias && Math.abs(r.cobrado - e.base) < 0.01) nos.push(h('p', { class: 'small muted' }, 'Se você pagou sem multa nem juros, deixe o valor como está.'));
      else if (r?.bate) nos.push(h('div', { class: 'note bom' }, par.estimado ? '✓ Igual ao previsto. O índice deste mês ainda não foi publicado.' : '✓ Confere com o valor calculado pelo índice.'));
      else if (r) {
        const mais = r.diferenca > 0;
        nos.push(h('div', { class: 'note ' + (r.estimado ? '' : mais ? 'bad' : 'warn') }, h('b', null, `${brl(Math.abs(r.diferenca))} ${mais ? 'a mais' : 'a menos'} que o calculado`), ` (${pct(Math.abs(r.fracao), 2)}). `,
          r.explicacao || (r.estimado ? 'O índice deste mês ainda não foi publicado: o calculado é uma previsão.' : mais ? 'Peça à construtora a memória de cálculo e confira o índice e o mês-base em Contrato.' : 'Confira se é o boleto desta parcela.')));
      }
      el.replaceChildren(...nos);
    };
    for (const c of [campoValor, campoData]) for (const ev of ['input', 'change']) c.addEventListener(ev, pintar);
    pintar();
    return el;
  }

  // ---------- código do boleto ou Pix ----------
  /** Lê o código, guarda na parcela e avisa o que chamar a atenção. Devolve null se não for válido. */
  function guardarCodigo(p, parId, texto) {
    const orig = p.parcelas.find(x => x.id === parId); if (!orig) return null;
    const vence = E.dataVencimento(p, orig.vencimento), r = lerCodigo(texto, vence);
    if (!r) return null;
    orig.codigo = r.codigo; commit({ rerender: false });
    return { ...r, outroMes: r.vencimento && Math.abs(E.diasEntre(vence, r.vencimento)) > 20 ? r.vencimento : null };
  }
  function campoCodigo(p, parId, aoLer = () => {}) {
    const box = h('div', { class: 'field wide codigo' });
    const pintar = () => {
      const orig = p.parcelas.find(x => x.id === parId), r = orig?.codigo ? lerCodigo(orig.codigo, E.dataVencimento(p, orig.vencimento)) : null;
      if (r) return box.replaceChildren(h('label', null, `Código para pagar: ${NOME_CODIGO[r.tipo]}`), h('code', { class: 'caminho' }, formatarCodigo(r)),
        h('div', { class: 'help' }, [r.nome && `Para ${r.nome}`, r.valor && brl(r.valor), r.vencimento && `vence em ${fmtData(r.vencimento)}`].filter(Boolean).join(' · ') || 'O valor aparece no app do banco.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => copiar(r.codigo, 'Código copiado. Cole no app do banco') }, 'Copiar código'), h('button', { class: 'btn sm', type: 'button', onclick: () => { delete orig.codigo; commit({ rerender: false }); pintar(); } }, 'Trocar')));
      const t = h('input', { type: 'text', placeholder: 'Cole a linha digitável ou o Pix copia e cola', autocomplete: 'off', onchange: () => {
        if (!t.value.trim()) return;
        const lido = guardarCodigo(p, parId, t.value);
        if (!lido) return toast('Código não reconhecido. Confira se copiou inteiro');
        pintar(); aoLer(lido); if (lido.outroMes) toast(`Atenção: este boleto vence em ${fmtData(lido.outroMes)}`);
      } });
      box.replaceChildren(...[h('label', null, 'Código do boleto ou Pix (opcional)'), t, h('div', { class: 'help' }, 'Fica guardado na parcela para copiar na hora de pagar. O pagamento é feito no app do seu banco.'),
        T.movel() ? h('button', { class: 'btn largo', type: 'button', onclick: () => go('codigo', p.id, parId) }, 'Ler com a câmera') : null].filter(Boolean));
    };
    pintar();
    return box;
  }

  // ---------- antecipar ----------
  function modalAntecipar(p) {
    const c = ctx(), lista = C.antecipaveis(p, c);
    if (!lista.length) return toast('Não há parcelas futuras da construtora para antecipar');
    const valor = campoDinheiro(), desc = h('input', { type: 'number', min: 0, max: 99, step: 0.5, placeholder: '0' }), dt = data(hojeISO()), saida = h('div', { role: 'status' });
    const ordem = h('select', null, [['ultimas', 'As últimas (encurta o prazo)'], ['proximas', 'As próximas (alivia os próximos meses)']].map(([v, l]) => h('option', { value: v }, l)));
    const bt = h('button', { class: 'btn primary', disabled: true, onclick: () => {
      const s = simular(); if (!s.itens.length) return;
      $modal.close();
      confirmar(`Marcar ${s.itens.length} parcela(s) como paga(s) em ${fmtData(dt.value)}, somando ${brl(s.usado)}? Faça isso só depois de pagar e receber a confirmação da construtora.`, () => { C.aplicarAntecipacao(p, s, dt.value || hojeISO()); commit(); toast('Antecipação registrada'); }, 'Marcar como pagas');
    } }, 'Já paguei: registrar');
    const simular = () => C.simularAntecipacao(p, c, { valor: E.lerDinheiro(valor.value), ordem: ordem.value, desconto: desc.value });
    const pintar = () => {
      const s = simular(); bt.disabled = !s.itens.length;
      if (!s.itens.length) return saida.replaceChildren(h('p', { class: 'muted small' }, `${lista.length} parcela(s) futuras. Para quitar todas hoje: ${brl(s.custoTotal)}.`));
      const meses = s.itens.map(x => x.par.vencimento).sort(), parte = s.itens.find(x => x.parte < 1);
      saida.replaceChildren(kv([
        ['Parcelas quitadas', `${s.inteiras}${parte ? ` + ${pct(parte.parte, 0)} de outra` : ''}`], ['Período', meses[0] === meses.at(-1) ? E.fmtMes(meses[0]) : `${E.fmtMes(meses[0])} a ${E.fmtMes(meses.at(-1))}`],
        ['Você paga agora', brl(s.usado)], s.sobra > 0 ? ['Sobra do valor informado', brl(s.sobra)] : null, ['Pagaria no vencimento (previsto)', brl(s.previsto)],
        ['= Economia prevista', brl(s.economia), 'total ' + (s.economia >= 0 ? 'pos' : 'neg')], ['O mesmo dinheiro no CDI renderia, sem o IR', brl(s.ganhoCdi)], [s.vantagem >= 0 ? 'Antecipar sai melhor por' : 'O CDI sai melhor por', brl(Math.abs(s.vantagem)), 'total']]),
        h('p', { class: 'small muted' }, 'Usa a projeção do índice e do CDI de Configurações: o futuro pode ser diferente. Não conta a segurança de ter o dinheiro guardado.'));
    };
    for (const x of [valor, desc, ordem]) for (const ev of ['input', 'change']) x.addEventListener(ev, pintar);
    abrirModal('Antecipar parcelas da construtora', h('div', null, h('p', { class: 'hint' }, 'Veja o que acontece se você pagar parcelas futuras hoje, pelo valor corrigido até agora. Pergunte à construtora se há desconto.'),
      h('div', { class: 'form' }, field('Quanto pagar agora (R$)', valor), field('Quais parcelas', ordem), field('Desconto da construtora (%)', desc, 'Deixe vazio se não houver'), field('Data do pagamento', dt)), h('div', { class: 'resultado' }, saida)), bt, 'Fechar');
    pintar();
  }

  // ---------- distrato ----------
  function modalDistrato(p) {
    const c = ctx(), e = E.situacaoEntrega(p, c), corr = (p.custos || []).filter(x => x.categoria === 'Corretagem na compra').reduce((s, x) => s + Number(x.valor || 0), 0);
    const culpa = h('select', null, [['comprador', 'Eu quero desistir'], ['construtora', 'A obra atrasou além do prazo']].map(([v, l]) => h('option', { value: v, selected: v === (e?.emAtraso ? 'construtora' : 'comprador') }, l)));
    const afet = h('input', { type: 'checkbox' }), multa = h('input', { type: 'number', min: 0, max: 50, step: 0.5, placeholder: 'máximo da lei' }), corretagem = campoDinheiro(corr || null), outros = campoDinheiro(), extra = campoDinheiro(), saida = h('div', { role: 'status' });
    const doComprador = [h('label', { class: 'check field wide' }, afet, 'O contrato tem patrimônio de afetação (está escrito nele)'), field('Multa do contrato (%)', multa), field('Corretagem paga na compra (R$)', corretagem, 'Só se foi paga à parte ou está destacada no contrato'), field('Condomínio, IPTU e outros em aberto (R$)', outros)], daConstrutora = field('Multa contra a construtora (R$)', extra, 'O valor que o contrato prevê, se houver');
    const pintar = () => {
      const r = C.simularDistrato(p, c, { culpa: culpa.value, afetacao: afet.checked, multaPct: multa.value, corretagem: E.lerDinheiro(corretagem.value), outros: E.lerDinheiro(outros.value), multaConstrutora: E.lerDinheiro(extra.value) }), minha = r.culpa === 'comprador';
      for (const x of doComprador) x.hidden = !minha; daConstrutora.hidden = minha;
      saida.replaceChildren(...[kv([['Pago à construtora', brl(r.pago)], ['Corrigido pelo índice até hoje', brl(r.corrigido)], minha && r.corretagem ? ['(−) Corretagem', brl(-r.corretagem)] : null, minha ? [`(−) Multa de ${num(r.multaPct, r.multaPct % 1 ? 1 : 0)}%`, brl(-r.multa)] : null,
        r.fruicao ? [`(−) Uso do imóvel por ${r.diasUso} dias`, brl(-r.fruicao)] : null, r.outros ? ['(−) Valores em aberto', brl(-r.outros)] : null, r.extra ? ['(+) Multa da construtora', brl(r.extra)] : null, ['= Você receberia', brl(r.recebe), 'total'], minha ? ['Diferença para o que você pagou', brl(r.recebe - r.pago), r.recebe < r.pago ? 'neg' : 'pos'] : null, ['Prazo para receber', r.prazo]]),
        minha && multa.value && Number(multa.value) > r.maximo ? h('p', { class: 'small neg' }, `A lei limita a multa a ${r.maximo}% neste caso.`) : null,
        !minha && !e?.emAtraso ? h('div', { class: 'note warn' }, `Pelas datas do app, o prazo com a tolerância ainda não acabou${e ? ` (vai até ${fmtData(e.limite)})` : ''}.`) : null,
        p.dataContrato && p.dataContrato < C.LEI_DISTRATO ? h('div', { class: 'note warn' }, 'Seu contrato é anterior a 28/12/2018, quando a lei mudou. Nesses casos os juízes costumam decidir caso a caso.') : null,
        p.financiamento ? h('div', { class: 'note warn' }, 'O que já foi pago ao banco não entra. Com financiamento assinado, as regras são outras.') : null].filter(Boolean));
    };
    for (const x of [culpa, afet, multa, corretagem, outros, extra]) for (const ev of ['input', 'change']) x.addEventListener(ev, pintar);
    abrirModal('Simular distrato', h('div', null, h('p', { class: 'hint' }, 'Quanto voltaria para você se o contrato fosse desfeito, pela Lei 13.786/2018. É uma estimativa: vale o que está no seu contrato. Antes de decidir, compare com vender ou repassar o imóvel e fale com um advogado.'),
      h('div', { class: 'form' }, field('Motivo', culpa), doComprador, daConstrutora), h('div', { class: 'resultado' }, saida)), null, 'Fechar');
    pintar();
  }

  // ---------- obra e chaves ----------
  function abaObra(p) {
    return [cardEntrega(p), cardAndamento(p), cardVistoria(p)];
  }
  function cardEntrega(p) {
    p.entrega ||= {};
    const e = E.situacaoEntrega(p, ctx());
    return h('div', { class: 'card' }, h('h2', null, 'Entrega das chaves'), h('p', { class: 'hint' }, 'O app avisa quando o prazo do contrato passar.'),
      !e ? h('div', { class: 'note warn' }, 'Informe o mês das chaves na aba Contrato, ou o prazo abaixo.')
        : e.real ? h('div', { class: 'note bom' }, `Chaves recebidas em ${fmtData(e.real)}.${e.emAtraso ? ` Foram ${e.diasAtraso} dias além do limite do contrato.` : ''}`)
          : e.emAtraso ? h('div', { class: 'note bad' }, `O limite do contrato era ${fmtData(e.limite)}: já são ${e.diasAtraso} dias de atraso.`)
            : e.passou ? h('div', { class: 'note warn' }, `O prazo era ${fmtData(e.prevista)}. A construtora ainda está na tolerância, que vai até ${fmtData(e.limite)}.`)
              : h('div', { class: 'note' }, `Prazo do contrato: ${fmtData(e.prevista)}. Com a tolerância, até ${fmtData(e.limite)}.`),
      e?.emAtraso ? h('p', { class: 'small' }, `Pela lei, se você mantiver o contrato, a indenização é de 1% do valor pago por mês de atraso: cerca de `, h('b', null, brl(e.indenizacao)), ` até ${e.real ? 'a entrega' : 'hoje'}. Se preferir desfazer, a devolução é total. Confira o contrato com um advogado.`) : null,
      h('div', { class: 'form' }, field('Prazo de entrega no contrato', inDate(p.entrega, 'prevista'), 'Vazio = fim do mês das chaves'), field('Tolerância (dias)', inNum(p.entrega, 'tolerancia', { step: 1, min: 0, placeholder: '180' }), 'A lei aceita até 180, se estiver no contrato'), field('Recebi as chaves em', inDate(p.entrega, 'real'), 'Deixe vazio enquanto não receber')),
      e?.passou ? h('div', { class: 'actions', style: { marginTop: '12px' } }, h('button', { class: 'btn primary', onclick: () => { p.entrega.real = hojeISO(); commit(); } }, 'Recebi as chaves hoje')) : null);
  }
  function cardAndamento(p) {
    const l = [...(p.andamento || [])].sort((a, b) => b.data.localeCompare(a.data)), ultima = l[0], prev = C.previsaoObra(p), dt = data(hojeISO()), pc = h('input', { type: 'number', min: 0, max: 100, step: 1, placeholder: '0 a 100' }), nota = h('input', { type: 'text', placeholder: 'ex.: alvenaria do 8º andar' });
    return h('div', { class: 'card' }, h('h2', null, 'Andamento da obra'), h('p', { class: 'hint' }, 'Anote a porcentagem que a construtora divulga e guarde fotos de cada mês.'),
      ultima ? [h('div', { class: 'progress' }, h('i', { style: { width: `${ultima.pct}%` } })), h('p', { class: 'small muted' }, `${num(ultima.pct, 0)}% em ${fmtData(ultima.data)}.`, prev ? ` Neste ritmo, terminaria perto de ${E.fmtMes(prev.mes)}${prev.depois > 0 ? `, ${prev.depois} ${prev.depois === 1 ? 'mês' : 'meses'} depois do previsto` : ''}.` : '')] : null,
      h('div', { class: 'inline', style: { alignItems: 'flex-end', margin: '12px 0' } }, field('Data', dt), field('Concluído (%)', pc), field('Anotação', nota), h('button', { class: 'btn primary', onclick: () => {
        if (pc.value === '' || !pc.validity.valid) return toast('Informe a porcentagem, de 0 a 100');
        (p.andamento ||= []).push({ id: E.novoId(), data: dt.value || hojeISO(), pct: Number(pc.value), nota: nota.value }); commit(); toast('Andamento anotado');
      } }, 'Adicionar')),
      l.map(x => h('div', { class: 'item-linha' }, h('div', { class: 'item-topo' }, h('b', null, `${num(x.pct, 0)}%`), h('span', { class: 'cresce' }, fmtData(x.data), x.nota ? h('span', { class: 'muted' }, ` · ${x.nota}`) : null),
        h('button', { class: 'btn sm ghost danger', 'aria-label': 'Excluir anotação', onclick: () => confirmar(`Excluir a anotação de ${fmtData(x.data)}? As fotos continuam em Documentos.`, () => { p.andamento = p.andamento.filter(y => y.id !== x.id); commit(); }) }, '✕')), fotos(p, x.id, 'Foto da obra'))));
  }
  function cardVistoria(p) {
    const v = p.vistoria;
    if (!v) {
      const q = h('input', { type: 'number', min: 0, max: 8, value: 2 }), b = h('input', { type: 'number', min: 0, max: 8, value: 1 }), va = h('input', { type: 'checkbox', checked: true });
      return h('div', { class: 'card' }, h('h2', null, 'Vistoria'), h('p', { class: 'hint' }, 'Uma lista do que conferir em cada cômodo antes de aceitar as chaves. Marque os defeitos, tire fotos e gere um PDF para entregar à construtora.'),
        h('div', { class: 'inline', style: { alignItems: 'flex-end' } }, field('Quartos', q), field('Banheiros', b), h('label', { class: 'check' }, va, 'Tem varanda'), h('button', { class: 'btn primary', onclick: () => { p.vistoria = C.novaVistoria({ quartos: q.value, banheiros: b.value, varanda: va.checked, data: hojeISO() }); commit(); } }, 'Criar lista')));
    }
    const feitos = v.itens.filter(x => x.estado).length, defeitos = v.itens.filter(x => x.estado === 'defeito'), abertos = defeitos.filter(x => !x.resolvido).length, comodos = [...new Set(v.itens.map(x => x.comodo))];
    const novo = h('input', { type: 'text', placeholder: 'O que mais conferir' }), onde = h('select', null, comodos.map(x => h('option', { value: x }, x)));
    const linha = (x) => h('div', { class: 'item-linha' }, h('div', { class: 'item-topo' }, h('span', { class: 'cresce' }, x.item), segmented([['ok', 'Certo'], ['defeito', 'Defeito']], x.estado, (e) => { x.estado = x.estado === e ? '' : e; commit(); })),
      x.estado === 'defeito' ? h('div', { class: 'defeito' }, inText(x, 'nota', { rerender: false, placeholder: 'O que está errado e onde' }), fotos(p, x.id, 'Vistoria'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!x.resolvido, onchange: (e) => { x.resolvido = e.target.checked; commit(); } }), 'A construtora já consertou')) : null);
    return h('div', { class: 'card vistoria' }, h('div', { class: 'card-head' }, h('div', null, h('h2', null, 'Vistoria'), h('p', { class: 'hint' }, `${feitos} de ${v.itens.length} conferidos · ${defeitos.length} defeito(s)${defeitos.length ? `, ${abertos} por consertar` : ''}`)), h('div', { class: 'actions' }, h('button', { class: 'btn primary', disabled: !feitos, onclick: () => pdfVistoria(p) }, 'Gerar PDF'))),
      h('div', { class: 'form' }, field('Data da vistoria', inDate(v, 'data'))),
      comodos.map(nome => { const l = v.itens.filter(x => x.comodo === nome), d = l.filter(x => x.estado === 'defeito').length, chave = `${p.id}|${nome}`, aberta = (state.comodos ||= {})[chave];
        return h('details', { class: 'comodo', open: !!aberta, ontoggle: (e) => { state.comodos[chave] = e.target.open; } }, h('summary', null, h('b', null, nome), h('span', { class: 'muted small' }, ` ${l.filter(x => x.estado).length} de ${l.length}`), d ? h('span', { class: 'badge b-atrasada' }, `${d} defeito(s)`) : null), l.map(linha)); }),
      h('div', { class: 'inline', style: { alignItems: 'flex-end', marginTop: '12px' } }, field('Cômodo', onde), field('Outro item', novo), h('button', { class: 'btn', onclick: () => { if (!novo.value.trim()) return toast('Escreva o que conferir'); v.itens.push({ id: E.novoId(), comodo: onde.value, item: novo.value.trim(), estado: '', nota: '' }); (state.comodos ||= {})[`${p.id}|${onde.value}`] = true; commit(); } }, 'Adicionar')),
      h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => confirmar('Apagar esta vistoria e começar outra? As fotos continuam em Documentos.', () => { p.vistoria = null; commit(); }, 'Apagar') }, 'Apagar e começar de novo')));
  }

  // ---------- aluguel ----------
  function abaAluguel(p) {
    const a = p.aluguel ||= { tipo: '' }, c = ctx(), fora = c.residencia === 'exterior', temporada = a.tipo === 'temporada';
    const escolha = h('div', { class: 'card' }, h('h2', null, 'Como você aluga este imóvel'), h('div', { style: { margin: '12px 0' } }, segmented([['', 'Não alugo'], ['mensal', 'Contrato mensal'], ['temporada', 'Temporada']], a.tipo || '', (v) => { a.tipo = v; commit(); })),
      a.tipo === 'mensal' ? h('div', { class: 'form' }, field('Aluguel no início (R$)', inMoney(a, 'valor')), field('Dia do pagamento', inNum(a, 'dia', { step: 1, min: 1, placeholder: '10' })), field('Início do contrato', inDate(a, 'inicio')), field('Fim do contrato', inDate(a, 'fim'), 'Vazio = sem data para acabar'),
        field('Reajuste a cada 12 meses', inSelect(a, 'indice', [['', 'Escolha…'], ...INDICES_ALUGUEL], { checarIndices: true })), field('Taxa da imobiliária (%)', inNum(a, 'taxaPct', { step: 0.5, min: 0, placeholder: '0' })), field('Inquilino', inText(a, 'inquilino', { placeholder: 'Opcional' })))
        : temporada ? h('div', { class: 'form' }, field('Taxa do site ou da administradora (%)', inNum(a, 'taxaPct', { step: 0.5, min: 0, placeholder: '0' }), 'Usada para sugerir a taxa de cada reserva')) : h('p', { class: 'hint' }, 'Quando receber as chaves e alugar, escolha o tipo. O aluguel entra na conta da rentabilidade do imóvel.'));
    if (!a.tipo && !p.recebimentos?.length) return [escolha];

    const anos = [...new Set([c.hoje.slice(0, 4), ...(p.recebimentos || []).map(r => r.data.slice(0, 4))])].sort().reverse(), ano = anos.includes(state.anoAluguel) ? state.anoAluguel : anos[0], r = C.resumoAluguel(p, c, ano), an = analisePadrao(p, c);
    const aberto = E.aluguelEmAberto(p, c), mesSugerido = aberto?.mes || c.hoje, atual = E.valorAluguel(p, c, mesSugerido), dt = data(hojeISO()), mes = h('input', { type: 'month', value: mesSugerido }), ent = data(), sai = data(), desc = h('input', { type: 'text', placeholder: temporada ? 'ex.: site de reservas' : 'Opcional' });
    const valor = campoDinheiro(atual ? Math.round(atual.valor * 100) / 100 : null), taxas = campoDinheiro(), imposto = campoDinheiro();
    const sugerir = () => { const v = E.lerDinheiro(valor.value), t = Math.round(v * Number(a.taxaPct || 0)) / 100; taxas.placeholder = t ? num(t) : '0,00'; imposto.placeholder = fora && v ? num(v * 0.15) : '0,00'; taxas.dataset.auto = t || 0; };
    for (const ev of ['input', 'change']) valor.addEventListener(ev, sugerir); sugerir();
    mes.addEventListener('change', () => { const v = mes.value && E.valorAluguel(p, c, mes.value); if (v) { valor.value = num(v.valor); sugerir(); } });
    const guardar = () => {
      const v = E.lerDinheiro(valor.value); if (!v) return toast('Informe o valor recebido');
      if (temporada && (!ent.value || !sai.value || sai.value <= ent.value)) return toast('Informe a entrada e a saída do hóspede');
      (p.recebimentos ||= []).push({ id: E.novoId(), data: dt.value || hojeISO(), valor: v, taxas: taxas.value.trim() ? E.lerDinheiro(taxas.value) : Number(taxas.dataset.auto), imposto: E.lerDinheiro(imposto.value), descricao: desc.value, ...(temporada ? { inicio: ent.value, saida: sai.value } : { mes: mes.value || (dt.value || hojeISO()).slice(0, 7) }) });
      state.anoAluguel = (dt.value || hojeISO()).slice(0, 4); commit(); toast('Recebimento anotado');
    };
    return [escolha,
      a.tipo === 'mensal' && atual ? h('div', { class: 'note' + (aberto ? ' warn' : '') }, aberto ? `O aluguel de ${E.fmtMes(aberto.mes)} (${brl(aberto.valor)}) venceu em ${fmtData(aberto.data)} e ainda não foi anotado.` : `Aluguel atual: ${brl(atual.valor)}${atual.reajustes ? ` (${atual.reajustes} reajuste(s)${atual.estimado ? ', com índice projetado' : ''})` : ''}.`) : null,
      a.tipo ? h('div', { class: 'card' }, h('h2', null, temporada ? 'Anotar reserva' : 'Anotar recebimento'), h('p', { class: 'hint' }, 'Condomínio e IPTU pagos por você ficam em Custos extras e já são descontados aqui.'),
        h('div', { class: 'form' }, temporada ? [field('Entrada', ent), field('Saída', sai)] : field('Mês do aluguel', mes), field('Recebido em', dt), field(temporada ? 'Valor da reserva (R$)' : 'Aluguel recebido (R$)', valor), field('Taxas (R$)', taxas, 'Vazio = usa a taxa acima'), field('Imposto pago (R$)', imposto, fora ? 'Quem mora fora: em regra 15%, retidos por quem administra ou paga' : 'Se já foi pago ou retido'), field(temporada ? 'Origem' : 'Descrição', desc)),
        h('div', { class: 'actions', style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onclick: guardar }, 'Adicionar'))) : null,
      h('div', { class: 'inline', style: { marginBottom: '12px' } }, segmented(anos.slice(0, 5).map(x => [x, x]), ano, (x) => { state.anoAluguel = x; render(); })),
      h('div', { class: 'tiles' }, tile('Recebido', brl0(r.bruto), `Em ${ano}`), tile('Taxas, imposto e despesas', brl0(r.taxas + r.imposto + r.despesas), 'Inclui condomínio e IPTU'), tile('Sobrou para você', brl0(r.liquido), an.investido ? `${pct(r.liquido / an.investido, 1)} do que você investiu` : '', r.liquido >= 0 ? 'good' : 'bad'),
        r.noites ? tile('Noites ocupadas', String(r.noites), `${r.ocupacao != null ? `${pct(r.ocupacao, 0)} de ocupação · ` : ''}diária média ${brl0(r.diaria)}`) : tile('Desde o começo', brl0(an.aluguel), 'Já somado ao resultado do imóvel')),
      r.lista.length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Recebido em'), h('th', null, 'Referente a'), h('th', { class: 'num' }, 'Valor'), h('th', { class: 'num' }, 'Taxas'), h('th', { class: 'num' }, 'Imposto'), h('th', { class: 'num' }, 'Líquido'), h('th'))),
        h('tbody', null, [...r.lista].sort((x, y) => y.data.localeCompare(x.data)).map(x => h('tr', null, h('td', null, fmtData(x.data)), h('td', null, x.inicio ? `${fmtData(x.inicio)} a ${fmtData(x.saida)}` : E.fmtMes(x.mes), x.descricao ? h('span', { class: 'muted' }, ` · ${x.descricao}`) : null), h('td', { class: 'num' }, brl(x.valor)), h('td', { class: 'num' }, brl(x.taxas)), h('td', { class: 'num' }, brl(x.imposto)), h('td', { class: 'num' }, brl(E.liquidoAluguel(x))),
          h('td', { class: 'num' }, h('button', { class: 'btn sm ghost danger', 'aria-label': 'Excluir recebimento', onclick: () => confirmar('Excluir este recebimento?', () => { p.recebimentos = p.recebimentos.filter(y => y.id !== x.id); commit(); }) }, '✕'))))))) : h('p', { class: 'muted' }, `Nenhum recebimento em ${ano}.`)];
  }

  // ---------- imposto de renda ----------
  const campoResidencia = () => { const st = state.data.settings; st.residencia ||= 'brasil'; return field('Onde você mora', inSelect(st, 'residencia', RESIDENCIAS), 'Muda o imposto da venda e do aluguel'); };
  const cardResidencia = () => h('div', { class: 'card' }, h('h2', null, 'Imposto de Renda'), h('p', { class: 'hint' }, 'Quem mora fora do Brasil não tem as isenções nem as reduções de quem mora aqui, e paga o imposto da venda no mesmo dia.'), h('div', { class: 'form' }, campoResidencia()));
  function viewImposto() {
    const c = ctx(), anos = C.anosComMovimento(state.data, c.hojeData), ano = anos.includes(state.anoImposto) ? state.anoImposto : anos[1] || anos[0], r = C.resumoAnual(state.data, c, ano), n1 = Number(ano) - 1;
    const sel = h('select', { style: { width: 'auto' }, 'aria-label': 'Ano', onchange: (e) => { state.anoImposto = e.target.value; render(); } }, anos.map(a => h('option', { value: a, selected: a === ano }, `Ano ${a}`)));
    const cartao = (i) => h('div', { class: 'card' }, h('h2', null, i.p.nome || 'Sem nome'),
      kv([[`Situação em 31/12/${n1}`, brl(i.antes)], [`Situação em 31/12/${ano}`, brl(i.em), 'total'], [`Parcelas pagas em ${ano}`, brl(i.pagoNoAno)],
        i.ganho ? ['Vendido por', brl(i.ganho.valor)] : null, i.ganho ? ['Ganho na venda', brl(i.ganho.bruto)] : null, i.ganho ? [`Imposto da venda (${i.ganho.informado ? 'informado' : 'estimado'})`, brl(i.ganho.imposto), 'total'] : null,
        i.aluguel ? ['Aluguel recebido', brl(i.aluguel.bruto)] : null, i.aluguel && !r.fora ? ['Aluguel, sem taxas, condomínio e IPTU', brl(i.aluguel.base)] : null, i.aluguel?.estimado != null ? ['Imposto do aluguel (15% do recebido)', brl(i.aluguel.estimado)] : null, i.aluguel ? ['Imposto do aluguel já anotado', brl(i.aluguel.pago)] : null]),
      i.ganho && !i.ganho.informado && i.ganho.imposto ? h('div', { class: 'note warn' }, `O imposto da venda vence${i.ganho.vencimento < c.hojeData ? 'u' : ''} em ${fmtData(i.ganho.vencimento)}${r.fora || i.ganho.fora ? ', o dia da venda' : ''}. Depois de pagar, informe o valor em Análise e venda.`) : null,
      i.semComprovante ? h('div', { class: 'note' }, `${i.semComprovante} de ${i.pagas} parcela(s) paga(s) sem comprovante no app. ${r.fora ? 'Para quem mora fora, a Receita trata como zero o custo sem prova.' : 'Guarde os comprovantes: eles provam o custo do imóvel.'} `, h('button', { class: 'link', onclick: () => go('imovel', i.p.id, 'parcelas') }, 'Ver parcelas')) : null,
      !r.fora ? h('div', { class: 'texto-ir' }, h('label', { class: 'small muted' }, 'Texto para o campo Discriminação'), h('p', null, i.texto), h('button', { class: 'btn sm', onclick: () => copiar(i.texto, 'Texto copiado') }, 'Copiar texto')) : null);
    return [pageHead('Imposto de Renda', r.fora ? 'Para quem mora fora do Brasil' : 'Para quem mora no Brasil', [sel, h('button', { class: 'btn primary', disabled: !r.imoveis.length, onclick: () => pdfImposto(r) }, 'Gerar PDF')]),
      h('div', { class: 'page-body' }, h('div', { class: 'card' }, h('div', { class: 'form' }, campoResidencia()), h('p', { class: 'small muted', style: { marginBottom: 0 } }, r.fora ? 'Em geral, quem fez a saída definitiva não entrega a declaração anual: paga o imposto na hora da venda ou do aluguel. Guarde os números abaixo como prova do custo.' : `Números para a declaração de ${Number(ano) + 1}, sobre o ano de ${ano}. O imóvel vai em Bens e Direitos pelo que você pagou, não pelo valor de mercado.`)),
        r.imoveis.length ? [r.imoveis.length > 1 ? h('div', { class: 'tiles' }, tile(`Total em 31/12/${n1}`, brl0(r.antes)), tile(`Total em 31/12/${ano}`, brl0(r.em))) : null, r.imoveis.map(cartao)] : h('div', { class: 'card empty' }, h('p', null, `Nenhum imóvel em ${ano}.`)),
        h('details', { class: 'small card' }, h('summary', null, 'Regras usadas'), h('ul', null, regras(r.fora).map(t => h('li', null, t)))))];
  }
  const regras = (fora) => fora ? ['Venda: 15% sobre o ganho até R$ 5 milhões, sem isenções nem redução por tempo, pago no dia da venda (IN SRF 208/2002, arts. 26 e 27). Há quem discuta isso na Justiça.', 'Custo sem comprovante conta como zero (art. 26, § 4º).', 'Aluguel: em regra 15% sobre o valor recebido, retidos por quem paga ou administra. O app não desconta despesas nessa conta.',
    'Quem saiu do Brasil sem avisar a Receita continua como residente nos primeiros 12 meses fora.', 'O país onde você mora pode ter imposto ou declaração própria sobre bens no exterior, e acordos com o Brasil. Confirme com um contador que conheça os dois países.']
    : ['O valor em 31/12 soma o que foi pago até a data: parcelas com correção e juros, e os custos marcados como "Abate no IR". Seguros e tarifas do banco ficam de fora.', 'O imóvel não é atualizado pelo valor de mercado.', 'Aluguel recebido de pessoa física entra no Carnê-Leão, mês a mês. Taxa da imobiliária, condomínio e IPTU pagos por você podem ser descontados.', 'O ganho na venda é calculado no programa GCAP da Receita e o imposto vence no último dia útil do mês seguinte.', 'Confirme com um contador antes de enviar.'];

  // ---------- relatórios ----------
  const salvarPdf = async (nome, doc) => { try { const r = await window.api.salvarPdf(nomeArquivo(nome), doc.pronto()); if (r) toast('Relatório pronto'); } catch (e) { toast('Não foi possível gerar: ' + msgErro(e)); } };
  const novoPdf = (titulo, subtitulo) => criarPdf({ titulo, subtitulo, rodape: `Do Contrato à Chave · gerado em ${fmtData(hojeISO())}` });
  const local = (p) => [p.unidade, p.construtora, p.cidade && `${p.cidade}/${p.uf}`].filter(Boolean).join(' · ');
  function pdfImovel(p) {
    const c = ctx(), a = analisePadrao(p, c), ps = E.calcularParcelas(p, c), pagas = ps.filter(x => x.pago), abertas = ps.filter(x => !x.pago && x.status !== 'transferida'), d = novoPdf(p.nome || 'Imóvel', local(p)), k = E.indexKey(p, 'obra');
    d.secao('Situação'); d.barra(a.pctPago, `${pct(a.pctPago, 1)} pago · ${a.parcelasPagas} de ${a.parcelasTotal} parcelas`);
    d.numeros([['Valor do contrato', brl(p.valorTotal || a.totalBaseContrato)], ['Pago em parcelas', brl(a.totalPagoParcelas)], ['Saldo devedor hoje', brl(a.vendido ? 0 : a.saldoHoje)], ['Ainda a pagar (previsto)', brl(a.totalPrevistoRestante)], ['Custos extras', brl(a.custos)], ['Correção já paga', brl(a.correcaoPaga)],
      ['Índice de correção', E.nomeIndice(k)], ['Entrega das chaves', p.entrega?.real ? `Recebidas em ${fmtData(p.entrega.real)}` : E.fmtMes(p.dataChaves) || '—']]);
    d.secao(a.vendido ? 'Resultado da venda' : 'Resultado se vendesse hoje');
    d.numeros([[a.vendido ? 'Valor da venda' : 'Valor de mercado', brl(a.valorMercado)], [`Imposto na venda (${a.irInformado ? 'informado' : 'estimado'})`, brl(a.ir)], [a.vendido ? 'Recebido, já descontado tudo' : 'Receberia, já descontado tudo', brl(a.recebidoLiquido)], ...(a.aluguel ? [['Aluguéis recebidos', brl(a.aluguel)]] : []), ['Total investido', brl(a.investido)], ['Lucro', brl(a.lucro)], ['Rentabilidade', a.tir != null ? `${pct(a.tir, 1)} ao ano` : '—'], ['Mesmo dinheiro no CDI', brl(a.cdiLiquido)]]);
    if (!a.vendido) d.texto(`Base do valor de mercado: ${a.origemValor}. Inclui corretagem de ${num(state.data.settings.corretagemPct, 1)}%.`, { tam: 8.5 });
    if (abertas.length) { d.secao('Parcelas a pagar'); d.tabela([{ t: 'Vencimento', l: 2 }, { t: 'Tipo', l: 3 }, { t: 'Descrição', l: 4 }, { t: 'Valor-base', l: 2.4, num: true }, { t: 'Previsto', l: 2.4, num: true }], [...abertas.slice(0, 60).map(x => [fmtData(E.dataVencimento(p, x.vencimento)), E.TIPOS_PARCELA[x.tipo], x.descricao || '', brl(x.valorBase), brl(x.valorCorrigido) + (x.estimado ? ' *' : '')]), { total: true, celulas: ['Total', `${abertas.length} parcela(s)`, abertas.length > 60 ? `mostrando as 60 primeiras` : '', brl(abertas.reduce((s, x) => s + Number(x.valorBase || 0), 0)), brl(a.totalPrevistoRestante)] }]); d.texto('* Valor estimado: usa índice ainda não publicado.', { tam: 8 }); }
    if (pagas.length) { d.secao('Parcelas pagas'); d.tabela([{ t: 'Pago em', l: 2 }, { t: 'Tipo', l: 3 }, { t: 'Vencimento', l: 2 }, { t: 'Valor-base', l: 2.4, num: true }, { t: 'Valor pago', l: 2.4, num: true }], [...pagas.map(x => [fmtData(x.pago.data), E.TIPOS_PARCELA[x.tipo], E.fmtMes(x.vencimento), brl(x.valorBase), brl(x.pago.valor)]), { total: true, celulas: ['Total', `${pagas.length} parcela(s)`, '', brl(a.totalBasePago), brl(a.totalPagoParcelas)] }]); }
    if (p.custos?.length) { d.secao('Custos extras'); d.tabela([{ t: 'Data', l: 2 }, { t: 'Categoria', l: 4 }, { t: 'Descrição', l: 5 }, { t: 'Valor', l: 2.5, num: true }], [...[...p.custos].sort((x, y) => x.data.localeCompare(y.data)).map(x => [fmtData(x.data), x.categoria, x.descricao || '', brl(x.valor)]), { total: true, celulas: ['Total', '', '', brl(a.custos)] }]); }
    if (p.recebimentos?.length) { d.secao('Aluguéis'); d.tabela([{ t: 'Recebido em', l: 2 }, { t: 'Descrição', l: 4 }, { t: 'Valor', l: 2.4, num: true }, { t: 'Taxas e imposto', l: 2.4, num: true }, { t: 'Líquido', l: 2.4, num: true }], [...[...p.recebimentos].sort((x, y) => x.data.localeCompare(y.data)).map(x => [fmtData(x.data), x.descricao || (x.mes ? E.fmtMes(x.mes) : `${fmtData(x.inicio)} a ${fmtData(x.saida)}`), brl(x.valor), brl(Number(x.taxas || 0) + Number(x.imposto || 0)), brl(E.liquidoAluguel(x))]), { total: true, celulas: ['Total', '', '', '', brl(p.recebimentos.reduce((s, x) => s + E.liquidoAluguel(x), 0))] }]); }
    d.texto('Os valores previstos usam a projeção dos índices e mudam a cada mês. Este relatório não substitui os documentos da construtora.', { tam: 8 });
    return salvarPdf(`Relatorio - ${p.nome || 'imovel'} - ${hojeISO()}.pdf`, d);
  }
  function pdfImposto(r) {
    const d = novoPdf(`Imposto de Renda ${r.ano}`, r.fora ? 'Resumo para quem mora fora do Brasil' : `Resumo para a declaração de ${Number(r.ano) + 1}`);
    d.tabela([{ t: 'Imóvel', l: 5 }, { t: `31/12/${Number(r.ano) - 1}`, l: 2.6, num: true }, { t: `31/12/${r.ano}`, l: 2.6, num: true }, { t: `Pago em ${r.ano}`, l: 2.6, num: true }], [...r.imoveis.map(i => [i.p.nome, brl(i.antes), brl(i.em), brl(i.pagoNoAno)]), { total: true, celulas: ['Total', brl(r.antes), brl(r.em), brl(r.imoveis.reduce((s, i) => s + i.pagoNoAno, 0))] }]);
    for (const i of r.imoveis) {
      d.secao(i.p.nome || 'Sem nome'); d.texto(i.texto, { c: '#22272e' });
      if (i.ganho) d.numeros([['Vendido por', brl(i.ganho.valor)], ['Ganho na venda', brl(i.ganho.bruto)], [`Imposto (${i.ganho.informado ? 'informado' : 'estimado'})`, brl(i.ganho.imposto)], ['Vencimento do imposto', fmtData(i.ganho.vencimento)]]);
      if (i.aluguel) d.numeros([['Aluguel recebido', brl(i.aluguel.bruto)], [r.fora ? 'Imposto de 15% (estimado)' : 'Sem taxas, condomínio e IPTU', brl(r.fora ? i.aluguel.estimado : i.aluguel.base)], ['Imposto já anotado', brl(i.aluguel.pago)]]);
      if (i.semComprovante) d.texto(`Atenção: ${i.semComprovante} de ${i.pagas} parcela(s) paga(s) sem comprovante no app.`, { c: '#8a5a00' });
    }
    d.secao('Regras usadas'); for (const t of regras(r.fora)) d.texto('• ' + t, { tam: 8.5 });
    return salvarPdf(`Imposto de Renda ${r.ano}.pdf`, d);
  }
  async function pdfVistoria(p) {
    const v = p.vistoria, d = novoPdf('Vistoria do imóvel', [p.nome, local(p)].filter(Boolean).join(' · ')), defeitos = v.itens.filter(x => x.estado === 'defeito'), abertos = defeitos.filter(x => !x.resolvido);
    toast('Montando o PDF…');
    d.numeros([['Data da vistoria', fmtData(v.data) || '—'], ['Itens conferidos', `${v.itens.filter(x => x.estado).length} de ${v.itens.length}`], ['Defeitos encontrados', String(defeitos.length)], ['Ainda por consertar', String(abertos.length)]]);
    let faltou = 0;
    if (!defeitos.length) d.texto('Nenhum defeito encontrado.');
    for (const x of defeitos) {
      d.secao(`${x.comodo}: ${x.item}`); d.texto(`${x.nota || 'Sem descrição.'}${x.resolvido ? ' (já consertado)' : ''}`, { c: '#22272e' });
      const lista = []; for (const a of fotosDe(p, x.id)) { const f = await fotoParaPdf(p, a); if (f) lista.push({ ...f, legenda: '' }); else faltou++; }
      if (lista.length) d.fotos(lista);
    }
    if (faltou) d.texto(`${faltou} anexo(s) não puderam entrar neste arquivo.`, { tam: 8 });
    const certos = v.itens.filter(x => x.estado === 'ok');
    if (certos.length) { d.secao('Conferidos sem defeito'); d.tabela([{ t: 'Cômodo', l: 2 }, { t: 'Item', l: 5 }], certos.map(x => [x.comodo, x.item])); }
    d.texto('\n\nAssinatura do comprador: ______________________________     Construtora: ______________________________', { c: '#22272e' });
    return salvarPdf(`Vistoria - ${p.nome || 'imovel'} - ${v.data || hojeISO()}.pdf`, d);
  }

  return { conferencia, campoCodigo, guardarCodigo, calculada, modalAntecipar, modalDistrato, abaObra, abaAluguel, viewImposto, cardResidencia, campoResidencia, pdfImovel, RESIDENCIAS };
}
