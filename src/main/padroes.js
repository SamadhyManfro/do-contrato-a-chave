// Dados de quem abre o app pela primeira vez e valores padrão. O celular usa os mesmos.
function dadosVazios() {
  return {
    versao: 1,
    settings: {
      projecao: { modo: 'media12', cenario: 'base', taxasFixas: {} },
      corretagemPct: 6,
      mesesPrevisao: 24,
      sindusconPorUf: {},
      alertas: { notificar: true, diasMensal: 7, diasGrande: 30 },
    },
    indices: {},
    imoveis: [],
    remessas: [],
  };
}
function comPadroes(d) {
  const v = dadosVazios();
  return { ...v, ...d, settings: { ...v.settings, ...d.settings,
    projecao: { ...v.settings.projecao, ...d.settings?.projecao }, alertas: { ...v.settings.alertas, ...d.settings?.alertas } } };
}
module.exports = { dadosVazios, comPadroes };
