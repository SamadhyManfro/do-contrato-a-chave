// Bloqueio por digital, rosto ou senha do aparelho. A tela fica coberta até o sistema confirmar a pessoa.
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

const DIGITAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"><path d="M4.6 8.2A8.6 8.6 0 0 1 12 3.4c3 0 5.6 1.500 7.200 3.900M3.500 13.200c-.1-1.200 0-2.300.4-3.300M20.300 10c.4 1.800.4 4 .1 6.200M6.600 17.500c.3-1.600.2-3-.1-4.300A5.600 5.600 0 0 1 12 6.500c3.100 0 5.500 2.500 5.600 5.600.1 2.300-.1 4.600-.8 6.900M9.100 19.700c.7-2.200.9-4.600.4-7.100a2.600 2.600 0 0 1 2.500-3 2.600 2.600 0 0 1 2.600 2.500c.2 2.900-.1 5.700-1 8.400M12 12.200c.2 3-.1 5.800-1.100 8.400M4.700 16.300c0-.4.1-.8 0-1.200"/></svg>';
const PRAZO = 60000; // voltar em menos de um minuto não pede de novo
let rotulo = 'Entrar com a digital';
let ligado = false, tela = null, vigia = null, saiu = 0, pedindo = false, cancelou = false;

export const estaLigado = () => ligado;
export async function disponivel() { try { const r = await BiometricAuth.checkBiometry(); return r.isAvailable || r.deviceIsSecure; } catch { return false; } }
const conferirPessoa = () => BiometricAuth.authenticate({ reason: 'Entrar no app', androidTitle: 'Do Contrato à Chave', androidSubtitle: 'Confirme que é você', cancelTitle: 'Cancelar', iosFallbackTitle: 'Usar senha', allowDeviceCredential: true });

function cobrir() {
  if (tela) return;
  tela = document.createElement('dialog'); tela.className = 'bloqueio'; tela.setAttribute('aria-label', 'App bloqueado');
  tela.innerHTML = `<div class="relogio"><b></b><span></span></div><button type="button">${DIGITAL}<span>${rotulo}</span></button><p role="status"></p>`;
  const agora = () => { if (!tela) return; const d = new Date(); tela.querySelector('b').textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); tela.querySelector('.relogio span').textContent = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); setTimeout(agora, 5000); };
  agora(); tela.querySelector('button').onclick = pedir;
  // uma janela aberta fica acima da página inteira: o bloqueio também é uma janela, sempre a de cima
  const esta = tela, modal = document.getElementById('modal'), erguer = () => { if (tela !== esta) return; if (esta.open) esta.close(); esta.showModal(); };
  tela.addEventListener('cancel', (e) => e.preventDefault()); tela.addEventListener('close', () => { if (tela === esta && !esta.open) esta.showModal(); });
  document.body.append(tela); document.body.classList.add('bloqueada'); modal.inert = document.getElementById('main').inert = true;
  vigia = new MutationObserver(() => { if (modal.open) erguer(); }); vigia.observe(modal, { attributes: true, attributeFilter: ['open'] });
  erguer();
}
function descobrir() { const t = tela; tela = null; vigia?.disconnect(); t?.close(); t?.remove(); document.body.classList.remove('bloqueada'); document.getElementById('modal').inert = document.getElementById('main').inert = false; }
async function pedir() {
  if (pedindo || !tela) return;
  pedindo = true;
  try { await conferirPessoa(); saiu = 0; descobrir(); }
  catch (e) { cancelou = true; const s = tela?.querySelector('p'); if (s) s.textContent = /cancel/i.test(e.code || '') ? 'Toque acima para entrar' : e.code === 'biometryLockout' ? 'Muitas tentativas. Espere um pouco e tente de novo' : 'Não reconheci. Tente de novo'; }
  finally { pedindo = false; }
}
/** Antes de mostrar qualquer dado. Se o cofre do sistema não responder, na dúvida o app fica bloqueado. */
export async function iniciar() {
  try { ligado = await SecureStorage.get('bloqueio') === 'sim'; } catch { ligado = await disponivel(); }
  if (!ligado) return;
  try { const r = await BiometricAuth.checkBiometry(); rotulo = !r.isAvailable ? 'Entrar com a senha do celular' : [2, 4].includes(r.biometryType) ? 'Entrar com o rosto' : 'Entrar com a digital'; } catch { /* fica o texto comum */ }
  cobrir(); pedir();
}
export async function ligar(sim) { await conferirPessoa(); await SecureStorage.set('bloqueio', sim ? 'sim' : 'nao'); ligado = sim; }
/** Ao sair do app a tela já fica coberta; ao voltar, pede de novo só se passou do prazo. */
export function mudou(ativo) {
  if (!ligado || pedindo) return;
  if (!ativo) { cancelou = false; if (!tela) { saiu = Date.now(); cobrir(); } }
  else if (tela) { if (saiu && Date.now() - saiu < PRAZO) { saiu = 0; descobrir(); } else if (!cancelou) pedir(); } // a janela da digital também tira e devolve o foco: não pedir de novo a quem acabou de cancelar
}
