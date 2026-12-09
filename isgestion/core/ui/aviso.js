// Aviso breve en la esquina (toast).
import { el } from './dom.js?v=3b44226';
import { icono } from './iconos.js?v=3b44226';
import { checkSvg } from './ok.js?v=3b44226';

export function avisar(texto, tipo = 'ok') {
  const nodo = el('div', { class: `aviso aviso-${tipo}`, role: 'status' },
    tipo === 'ok' ? checkSvg() : icono('alerta', { tam: 16 }), texto);   // el check se dibuja (core/ui/ok.js)
  document.body.append(nodo);
  setTimeout(() => { nodo.classList.add('saliendo'); setTimeout(() => nodo.remove(), 220); }, 3500);
}
