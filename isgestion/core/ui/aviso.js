// Aviso breve en la esquina (toast).
import { el } from './dom.js?v=f744b9b';
import { icono } from './iconos.js?v=f744b9b';
import { checkSvg } from './ok.js?v=f744b9b';

export function avisar(texto, tipo = 'ok') {
  const nodo = el('div', { class: `aviso aviso-${tipo}`, role: 'status' },
    tipo === 'ok' ? checkSvg() : icono('alerta', { tam: 16 }), texto);   // el check se dibuja (core/ui/ok.js)
  document.body.append(nodo);
  setTimeout(() => { nodo.classList.add('saliendo'); setTimeout(() => nodo.remove(), 220); }, 3500);
}
