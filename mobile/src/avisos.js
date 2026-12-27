// Avisos de vencimento: ficam agendados no próprio aparelho e chegam mesmo com o app fechado e sem internet.
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';

const MAXIMO = 60; // o iPhone aceita 64 por app
const HORA = 9;
const brl = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0).replace(/\u00a0/g, ' ');

/** Quais avisos existem e quando. Função pura, para testar. */
export function planejar(E, dados, ctx, agora = new Date()) {
  const cfg = dados.settings?.alertas || {}, aqui = dados.settings?.movel || {}, lista = []; // ligar e esconder o valor são de cada celular
  if (aqui.avisar === false) return [];
  for (const p of dados.imoveis || []) for (const par of E.calcularParcelas(p, ctx)) {
    if (par.pago || par.status === 'transferida') continue;
    const vence = E.dataVencimento(p, par.vencimento), mensal = ['mensal', 'financiamento'].includes(par.tipo), antes = Number((mensal ? cfg.diasMensal : cfg.diasGrande) ?? (mensal ? 7 : 30));
    for (const d of new Set([antes, 0])) {
      const quando = new Date(`${E.addDias(vence, -d)}T${String(HORA).padStart(2, '0')}:00:00`);
      if (quando <= agora) continue;
      const nome = mensal ? 'Parcela' : par.tipo === 'balao' ? 'Balão' : E.TIPOS_PARCELA[par.tipo] || 'Parcela';
      lista.push({ quando, titulo: p.nome || 'Do Contrato à Chave', corpo: `${nome}${aqui.semValor ? '' : ` de ${brl(par.valorCorrigido)}`} ${E.textoDias(d)}`, extra: { imovel: p.id, parcela: par.id } });
    }
  }
  return lista.sort((a, b) => a.quando - b.quando).slice(0, MAXIMO).map((x, i) => ({ id: i + 1, ...x }));
}

export const permitido = async () => (await LocalNotifications.checkPermissions()).display;
export const pedirPermissao = async () => (await LocalNotifications.requestPermissions()).display === 'granted';
let ultima = '';
/** Troca os avisos agendados pelos atuais. */
export async function agendar(E, dados, ctx) {
  if (!Capacitor.isNativePlatform()) return 0;
  const lista = planejar(E, dados, ctx), chave = JSON.stringify(lista);
  if (chave === ultima || await permitido() !== 'granted') return lista.length;
  if (Capacitor.getPlatform() === 'android') await LocalNotifications.createChannel({ id: 'vencimentos', name: 'Vencimentos', description: 'Parcelas perto de vencer', importance: 4, visibility: 0 });
  const { notifications } = await LocalNotifications.getPending();
  if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
  if (lista.length) await LocalNotifications.schedule({ notifications: lista.map(x => ({ id: x.id, title: x.titulo, body: x.corpo, channelId: 'vencimentos', isExactNotification: false /* sem isto o Android abre uma tela de permissão */, schedule: { at: x.quando, allowWhileIdle: true }, extra: x.extra })) });
  ultima = chave;
  return lista.length;
}
export const aoTocar = (fn) => LocalNotifications.addListener('localNotificationActionPerformed', (a) => fn(a.notification.extra || {}));
