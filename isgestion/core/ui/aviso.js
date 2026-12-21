// Aviso breve en la esquina (toast).
import { el } from './dom.js?v=bdb1a9d';
import { icono } from './iconos.js?v=bdb1a9d';
import { checkSvg } from './ok.js?v=bdb1a9d';

export function avisar(texto, tipo = 'ok') {
  const nodo = el('div', { class: `aviso aviso-${tipo}`, role: 'status' },
    tipo === 'ok' ? checkSvg() : icono('alerta', { tam: 16 }), texto);   // el check se dibuja (core/ui/ok.js)
  document.body.append(nodo);
  setTimeout(() => { nodo.classList.add('saliendo'); setTimeout(() => nodo.remove(), 220); }, 3500);
}
