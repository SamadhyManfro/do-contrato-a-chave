import './grafico.js';
import './api.js';
import { iniciar } from './bloqueio.js';
import '../../src/renderer/app.js';
iniciar().finally(() => document.body.classList.remove('trancado')); // nada aparece antes de saber se o app está bloqueado
