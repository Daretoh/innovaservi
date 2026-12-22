// Panel fijo con el avance de una subida larga (videos, fotos del parte): nombre, tamaño, barra y porcentaje.
// const p = panelSubida(); p.estado('Subiendo video.mp4 (84 MB)', 0.4); … p.cerrar();
// Al terminar se puede dejar un momento el resultado a la vista (2026-12-09: "la barra de cargando pasa
// desapercibida, no sé si cargaron o no"): p.fin('5 fotos subidas', 'ok' | 'aviso' | 'error', ms).
import { el } from './dom.js?v=a871fc9a';
import { icono } from './iconos.js?v=a871fc9a';

export function panelSubida({ icono: ico = 'video' } = {}) {
  const texto = el('span', { class: 'subida-texto' });
  const pct = el('span', { class: 'subida-pct' });
  const barra = el('i');
  const simbolo = el('span', { class: 'subida-icono' }, icono(ico, { tam: 18 }));
  const nodo = el('div', { class: 'subida-panel', role: 'status', 'aria-live': 'polite' },
    el('div', { class: 'subida-fila' }, simbolo, texto, pct),
    el('div', { class: 'subida-barra' }, barra));
  document.body.append(nodo);
  let cerrado = false;
  const cerrar = () => { if (cerrado) return; cerrado = true; nodo.classList.add('saliendo'); setTimeout(() => nodo.remove(), 220); };
  return {
    estado(t, frac = null) {
      texto.textContent = t;
      if (frac == null) { pct.textContent = ''; nodo.classList.add('indeterminado'); barra.style.width = '100%'; return; }
      nodo.classList.remove('indeterminado');
      const v = Math.max(0, Math.min(1, frac));
      pct.textContent = `${Math.round(v * 100)}%`;
      barra.style.width = `${v * 100}%`;
    },
    fin(t, tipo = 'ok', ms = 4000) {
      texto.textContent = t; pct.textContent = '';
      nodo.classList.remove('indeterminado');
      nodo.classList.add(`subida-${tipo}`);
      barra.style.width = '100%';
      simbolo.replaceChildren(icono(tipo === 'ok' ? 'check' : 'alerta', { tam: 18 }));
      nodo.addEventListener('click', cerrar, { once: true });
      setTimeout(cerrar, ms);
    },
    cerrar,
  };
}
