// Dónde vive un documento y dónde más se muestra (2026-11-30, pedido de Enzo: "que queden claros dónde queda cada
// documento"). Un documento vive en un solo lugar (donde se edita y se versiona) y puede mostrarse en otros.
//   ubicacion({ vive: [{ texto, href? }, …], tambien: [[{ texto, href? }, …], …] })
// Ej.: Vive en Prevención SST › Documentos preventivos › PTS  ·  También en Acreditación › Documentos de empresa › PTS
import { el } from './dom.js?v=611b4517';
import { icono } from './iconos.js?v=611b4517';

const ruta = (partes) => el('span', { class: 'ubic-ruta' }, partes.filter(Boolean).flatMap((p, i) => [
  i ? el('span', { class: 'ubic-sep', 'aria-hidden': 'true' }, '›') : null,
  p.href ? el('a', { href: p.href }, p.texto) : el('span', {}, p.texto),
]));

export function ubicacion({ vive, tambien = [] }) {
  return el('div', { class: 'ubicacion' },
    el('div', { class: 'ubic-linea' }, icono('carpeta', { tam: 14 }), el('strong', {}, 'Vive en'), ruta(vive)),
    ...tambien.filter((t) => t?.length).map((t) => el('div', { class: 'ubic-linea ubic-tambien' }, icono('enlace', { tam: 14 }), el('span', {}, 'También se ve en'), ruta(t))));
}
