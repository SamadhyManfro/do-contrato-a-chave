// Histórico em linguagem simples: compara duas versões dos dados. Sem arquivos nem rede, porque o celular usa também.
const MAX_LINHAS = 25, JUNTAR = 6;
const TIPOS = { entrada: 'Entrada', mensal: 'Mensal', balao: 'Balão', chaves: 'Chaves', financiamento: 'Financiamento', outro: 'Parcela' };
const INDICES = { IGPM: 'IGP-M', MESMO: 'mesmo da obra', NENHUM: 'sem correção' };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nf = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }), ne = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'EUR' });
const nada = (v) => v === '' || v == null;
const brl = (v) => nada(v) ? 'vazio' : nf.format(Number(v) || 0).replace(/\u00a0/g, ' ');
const eur = (v) => ne.format(Number(v) || 0).replace(/\u00a0/g, ' ');
const mes = (m) => nada(m) ? 'vazio' : `${MESES[Number(String(m).slice(5, 7)) - 1]}/${String(m).slice(0, 4)}`;
const dia = (d) => nada(d) ? 'vazio' : String(d).slice(0, 10).split('-').reverse().join('/');
const texto = (v) => nada(v) ? 'vazio' : String(v);
const simNao = (v) => v ? 'sim' : 'não';
const indice = (v) => INDICES[v] || texto(v);

const CONTRATO = [['nome', 'Nome', texto], ['unidade', 'Unidade', texto], ['construtora', 'Construtora', texto], ['cidade', 'Cidade', texto], ['uf', 'Estado', texto], ['dataContrato', 'Data do contrato', dia],
  ['valorTotal', 'Valor do contrato', brl], ['diaVencimento', 'Dia do vencimento', texto], ['indiceObra', 'Índice da obra', indice], ['cubProjeto', 'Projeto do CUB', texto], ['cubDesoneracao', 'Desoneração do CUB', texto],
  ['mesBase', 'Mês-base do índice', mes], ['defasagem', 'Defasagem do índice (meses)', texto], ['semDeflacao', 'Não aplicar deflação', simNao], ['dataChaves', 'Mês das chaves', mes], ['indicePosChaves', 'Índice após as chaves', indice], ['jurosPosChaves', 'Juros após as chaves (% ao mês)', texto], ['multaAtraso', 'Multa por atraso (%)', texto], ['jurosAtraso', 'Juros por atraso (% ao mês)', texto]];
const ALUGUEL = [['tipo', 'tipo', v => ({ mensal: 'contrato mensal', temporada: 'temporada' })[v] || 'não alugado'], ['valor', 'valor', brl], ['dia', 'dia do pagamento', texto], ['inicio', 'início', dia], ['fim', 'fim', dia], ['indice', 'reajuste', indice], ['taxaPct', 'taxa (%)', texto], ['inquilino', 'inquilino', texto]];
const VENDA = [['data', 'data', dia], ['valor', 'valor', brl], ['corretagem', 'corretagem', brl], ['outrosCustos', 'outros custos', brl], ['saldoQuitado', 'saldo quitado', brl], ['ir', 'imposto de renda', brl]];

const igual = (a, b) => (nada(a) && nada(b)) || (typeof a === 'boolean' || typeof b === 'boolean' ? !!a === !!b : String(a ?? '') === String(b ?? ''));
/** "Valor: de X para Y", para os campos que mudaram. */
const campos = (a, b, lista) => lista.filter(([k]) => !igual(a?.[k], b?.[k])).map(([k, nome, f]) => `${nome}: de ${f(a?.[k])} para ${f(b?.[k])}`);
const porId = (l) => new Map((l || []).map(x => [x.id || JSON.stringify(x), x]));
/** Separa o que entrou, saiu e mudou numa lista. */
function comparar(a, b) {
  const A = porId(a), B = porId(b);
  return { novos: [...B].filter(([k]) => !A.has(k)).map(([, x]) => x), saiu: [...A].filter(([k]) => !B.has(k)).map(([, x]) => x), ficou: [...B].filter(([k]) => A.has(k)).map(([k, x]) => [A.get(k), x]) };
}
const soma = (l, f) => l.reduce((s, x) => s + (Number(f(x)) || 0), 0);

function mudancasParcelas(a, b) {
  const out = [], nome = (x) => `${TIPOS[x.tipo] || 'Parcela'} de ${mes(x.vencimento)}`;
  const { novos, saiu, ficou } = comparar(a.parcelas, b.parcelas);
  const juntar = (lista, um, varios) => { if (lista.length > JUNTAR) out.push(varios(lista)); else out.push(...lista.map(um)); };
  const trocouFin = !a.financiamento !== !b.financiamento;
  if (trocouFin) out.push(b.financiamento ? `Financiamento incluído no plano: ${brl(b.financiamento.valor)}, ${b.financiamento.sistema}, ${b.financiamento.meses} meses` : 'Financiamento retirado do plano');
  else {
    const periodo = (l) => { const m = l.map(x => x.vencimento).sort(); return `de ${mes(m[0])} a ${mes(m.at(-1))}, soma ${brl(soma(l, x => x.valorBase))}`; };
    const pagas = (l) => { const n = l.filter(x => x.pago).length; return n ? ` (${n} já paga${n > 1 ? 's' : ''})` : ''; };
    juntar(novos, x => `Parcela criada: ${nome(x)}, ${brl(x.valorBase)}${x.pago ? `, já paga: ${brl(x.pago.valor)}` : ''}`, l => `${l.length} parcelas criadas, ${periodo(l)}${pagas(l)}`);
    juntar(saiu, x => `Parcela excluída: ${nome(x)}, ${brl(x.valorBase)}`, l => `${l.length} parcelas excluídas, ${periodo(l)}`);
    const mudou = ficou.map(([x, y]) => [y, campos(x, y, [['tipo', 'tipo', v => TIPOS[v] || texto(v)], ['vencimento', 'vencimento', mes], ['valorBase', 'valor-base', brl], ['descricao', 'descrição', texto]])
      .concat((x.corrige !== false) !== (y.corrige !== false) ? [`corrigir pelo índice: ${simNao(y.corrige !== false)}`] : [])]).filter(([, c]) => c.length);
    juntar(mudou, ([y, c]) => `Parcela alterada (${nome(y)}): ${c.join('; ')}`, l => `${l.length} parcelas alteradas`);
  }
  juntar(ficou.filter(([x, y]) => !x.pago && y.pago).map(([, y]) => y), y => `Parcela paga: ${nome(y)}, ${brl(y.pago.valor)} em ${dia(y.pago.data)}`, l => `${l.length} parcelas marcadas como pagas, soma ${brl(soma(l, x => x.pago.valor))}`);
  juntar(ficou.filter(([x, y]) => x.pago && !y.pago).map(([, y]) => y), y => `Pagamento desfeito: ${nome(y)}`, l => `${l.length} pagamentos desfeitos`);
  juntar(ficou.filter(([x, y]) => x.pago && y.pago).map(([x, y]) => [y, campos(x.pago, y.pago, [['valor', 'valor', brl], ['data', 'data', dia]])]).filter(([, c]) => c.length), ([y, c]) => `Pagamento corrigido (${nome(y)}): ${c.join('; ')}`, l => `${l.length} pagamentos corrigidos`);
  return out;
}

function mudancasImovel(a, b) {
  const out = campos(a, b, CONTRATO);
  if (!igual(a.notas, b.notas)) out.push('Notas alteradas');
  out.push(...mudancasParcelas(a, b));
  const custo = (x) => [x.categoria, x.descricao].filter(Boolean).join(' - ') || 'Custo';
  const cu = comparar(a.custos, b.custos);
  out.push(...cu.novos.map(x => `Custo novo: ${custo(x)}, ${brl(x.valor)} em ${dia(x.data)}`), ...cu.saiu.map(x => `Custo excluído: ${custo(x)}, ${brl(x.valor)}`));
  for (const [x, y] of cu.ficou) { const c = campos(x, y, [['categoria', 'categoria', texto], ['descricao', 'descrição', texto], ['valor', 'valor', brl], ['data', 'data', dia]]); if (c.length) out.push(`Custo alterado (${custo(y)}): ${c.join('; ')}`); }
  const av = comparar(a.avaliacoes, b.avaliacoes);
  out.push(...av.novos.map(x => `Avaliação do imóvel: ${brl(x.valor)} em ${dia(x.data)}`), ...av.saiu.map(x => `Avaliação excluída: ${brl(x.valor)} de ${dia(x.data)}`));
  for (const [x, y] of av.ficou) { const c = campos(x, y, [['valor', 'valor', brl], ['data', 'data', dia]]); if (c.length) out.push(`Avaliação alterada: ${c.join('; ')}`); }
  const va = a.venda?.data ? a.venda : null, vb = b.venda?.data ? b.venda : null;
  if (!va && vb) out.push(`Imóvel vendido em ${dia(vb.data)} por ${brl(vb.valor)}`);
  else if (va && !vb) out.push('Venda desfeita');
  else if (va && vb) { const c = campos(va, vb, VENDA); if (c.length) out.push(`Venda alterada: ${c.join('; ')}`); }
  const en = campos(a.entrega, b.entrega, [['prevista', 'prazo no contrato', dia], ['tolerancia', 'tolerância (dias)', texto], ['real', 'chaves recebidas', dia]]);
  if (en.length) out.push(`Entrega das chaves: ${en.join('; ')}`);
  const ob = comparar(a.andamento, b.andamento);
  out.push(...ob.novos.map(x => `Andamento da obra: ${x.pct}% em ${dia(x.data)}`), ...ob.saiu.map(x => `Andamento da obra excluído: ${x.pct}% em ${dia(x.data)}`));
  const vi = comparar(a.vistoria?.itens, b.vistoria?.itens);
  if (!a.vistoria && b.vistoria) out.push(`Vistoria criada: ${b.vistoria.itens.length} itens para conferir`);
  else if (a.vistoria && !b.vistoria) out.push('Vistoria apagada');
  else for (const [x, y] of vi.ficou) {
    if (x.estado !== y.estado && y.estado === 'defeito') out.push(`Vistoria, defeito em ${y.comodo}: ${y.item}`);
    else if (!x.resolvido && y.resolvido) out.push(`Vistoria, consertado em ${y.comodo}: ${y.item}`);
  }
  const al = campos(a.aluguel, b.aluguel, ALUGUEL).filter(() => a.aluguel?.tipo || b.aluguel?.tipo);
  if (al.length) out.push(`Aluguel: ${al.join('; ')}`);
  const rc = comparar(a.recebimentos, b.recebimentos);
  out.push(...rc.novos.map(x => `Aluguel recebido: ${brl(x.valor)} em ${dia(x.data)}`), ...rc.saiu.map(x => `Recebimento de aluguel excluído: ${brl(x.valor)} de ${dia(x.data)}`));
  const an = comparar(a.anexos, b.anexos);
  out.push(...an.novos.map(x => `Documento anexado: ${x.nome}`), ...an.saiu.map(x => `Documento removido: ${x.nome}`));
  return out.length > MAX_LINHAS ? [...out.slice(0, MAX_LINHAS - 1), `E mais ${out.length - MAX_LINHAS + 1} alterações`] : out;
}

/** Tudo que mudou entre duas versões dos dados: [[imóvel, frase]]. Índices e configurações do app ficam de fora. */
function descreverMudancas(antes, depois) {
  const { novos, saiu, ficou } = comparar(antes.imoveis, depois.imoveis), out = [], nome = (p) => p.nome || 'Sem nome';
  for (const p of novos) {
    const pagas = (p.parcelas || []).filter(x => x.pago).length;
    out.push([nome(p), `Imóvel cadastrado: contrato de ${brl(p.valorTotal || 0)}, ${p.parcelas?.length || 0} parcela(s), ${pagas} paga(s)`]);
  }
  for (const p of saiu) out.push([nome(p), 'Imóvel excluído do app']);
  for (const [a, b] of ficou) out.push(...mudancasImovel(a, b).map(t => [nome(b), t]));
  const re = comparar(antes.remessas, depois.remessas), acha = (id) => (depois.imoveis || []).find(x => x.id === id), de = (r) => { const p = acha(r.imovelId); return p ? nome(p) : 'Geral'; };
  const destino = (r) => r.imovelId ? nome(acha(r.imovelId) || {}) : (r.partes || []).map(x => `${nome(acha(x.id) || {})} ${eur(x.eur)}`).join(', ');
  const remessa = (r) => `${eur(r.eur)} enviados, ${brl(r.brl)} recebidos em ${dia(r.data)}${r.remetente ? `, por ${r.remetente}` : ''}${!r.imovelId && r.partes?.length ? ` (${destino(r)})` : ''}`;
  out.push(...re.novos.map(r => [de(r), `Remessa: ${remessa(r)}`]), ...re.saiu.map(r => [de(r), `Remessa excluída: ${remessa(r)}`]));
  for (const [x, y] of re.ficou) { const c = campos({ ...x, destino: destino(x) }, { ...y, destino: destino(y) }, [['data', 'data', dia], ['eur', 'euros', eur], ['brl', 'reais', brl], ['remetente', 'quem enviou', texto], ['destino', 'imóvel', texto]]); if (c.length) out.push([de(y), `Remessa alterada: ${c.join('; ')}`]); }
  return out;
}

/** Data e hora deste computador como número de série de planilha, para não depender do fuso do Google. */
const serial = (d = new Date()) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 86400000;

module.exports = { descreverMudancas, serial };
