// Aviso breve en la esquina (toast).
import { el } from './dom.js?v=fdcb2250';
import { icono } from './iconos.js?v=fdcb2250';
import { checkSvg } from './ok.js?v=fdcb2250';

// `accion` (propuesta D, 2026-12-21): { texto: 'Deshacer', alClic } agrega un botón al aviso, que dura más (6 s)
export function avisar(texto, tipo = 'ok', { accion } = {}) {
  const nodo = el('div', { class: `aviso aviso-${tipo}${accion ? ' aviso-con-accion' : ''}`, role: 'status' },
    tipo === 'ok' ? checkSvg() : icono('alerta', { tam: 16 }), el('span', {}, texto));   // el check se dibuja (core/ui/ok.js)
  const quitar = () => { if (!nodo.isConnected) return; nodo.classList.add('saliendo'); setTimeout(() => nodo.remove(), 220); };
  if (accion) nodo.append(el('button', { type: 'button', class: 'aviso-accion', onclick: async (ev) => {
    ev.currentTarget.disabled = true;
    try { await accion.alClic(); quitar(); } catch (e) { quitar(); avisar(e.message, 'error'); }
  } }, accion.texto));
  document.body.append(nodo);
  setTimeout(quitar, accion ? 6000 : 3500);
}
