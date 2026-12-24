// Partes de la hoja del editor de documentos preventivos (pedido de Enzo, 2026-12-24): agregar, subir, bajar y eliminar
// secciones y bloques, puntos de una lista con Enter y filas o columnas de una tabla. Solo cambia el objeto del documento;
// volver a pintar, deshacer y guardar el borrador es de vistas/editar.js (función cambio).
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../core/ui/iconos.js?v=8ba11047';

const vacio = { items: [], columnas: [], filas: [], texto: '' };
export const TIPOS_NUEVOS = [['parrafo', 'Texto'], ['lista', 'Puntos'], ['numerada', 'Numerada'], ['tabla', 'Tabla']];
export function bloqueNuevo(tipo) {
  const b = { tipo, ...structuredClone(vacio) };
  if (tipo === 'lista' || tipo === 'numerada') b.items = [''];
  if (tipo === 'tabla') { b.columnas = ['Columna 1', 'Columna 2']; b.filas = [['', ''], ['', '']]; }
  return b;
}

// Números de los títulos ("1. Objetivo", "2. Alcance"…): si iban seguidos desde el 1 antes del cambio, quedan seguidos
// después. Si no iban seguidos (o no llevan número) no se tocan.
const NUM = /^(\s*)(\d+)(?=[.)-]?\s)/;
const conNumero = (doc) => doc.secciones.filter((s) => NUM.test(s.titulo ?? ''));
export function conservandoNumeros(doc, fn) {
  const seguidos = conNumero(doc).every((s, i) => Number(NUM.exec(s.titulo)[2]) === i + 1);
  fn();
  if (seguidos) conNumero(doc).forEach((s, i) => { s.titulo = s.titulo.replace(NUM, `$1${i + 1}`); });
}

export function moverSeccion(doc, sec, paso) {
  const i = doc.secciones.indexOf(sec); const j = i + paso;
  if (i < 0 || j < 0 || j >= doc.secciones.length) return;
  conservandoNumeros(doc, () => { doc.secciones.splice(i, 1); doc.secciones.splice(j, 0, sec); });
}
export const quitarSeccion = (doc, sec) => conservandoNumeros(doc, () => { const i = doc.secciones.indexOf(sec); if (i >= 0) doc.secciones.splice(i, 1); });
// Sección nueva después de otra (o al final), con el número que sigue si las demás van numeradas
export function agregarSeccion(doc, despues = null) {
  const nueva = { titulo: conNumero(doc).length ? '0. Nueva sección' : 'Nueva sección', bloques: [bloqueNuevo('parrafo')] };
  const i = despues ? doc.secciones.indexOf(despues) + 1 : doc.secciones.length;
  const seguidos = conNumero(doc).every((s, k) => Number(NUM.exec(s.titulo)[2]) === k + 1);
  doc.secciones.splice(i, 0, nueva);
  if (seguidos) conNumero(doc).forEach((s, k) => { s.titulo = s.titulo.replace(NUM, `$1${k + 1}`); });
  else nueva.titulo = 'Nueva sección';
  return nueva;
}

// Un bloque en el borde de su sección pasa a la sección vecina
export function moverBloque(doc, sec, b, paso) {
  const i = sec.bloques.indexOf(b); const j = i + paso;
  if (i < 0) return;
  if (j >= 0 && j < sec.bloques.length) { sec.bloques.splice(i, 1); sec.bloques.splice(j, 0, b); return; }
  const vecina = doc.secciones[doc.secciones.indexOf(sec) + paso];
  if (!vecina) return;
  sec.bloques.splice(i, 1);
  if (paso < 0) vecina.bloques.push(b); else vecina.bloques.unshift(b);
}

const bot = (ic, titulo, onclick, off = false) => el('button', { type: 'button', class: 'ed-bt', title: titulo, 'aria-label': titulo, disabled: off, onclick }, icono(ic, { tam: 16 }));
const botTexto = (texto, titulo, onclick) => el('button', { type: 'button', class: 'ed-bt ed-bt-texto', title: titulo, onclick }, texto);
// Tocar la barra no saca el cursor de la celda ni marca el bloque para el chat
const barra = (clase, ...hijos) => el('div', { class: `ed-barra ${clase}`, contenteditable: 'false', onmousedown: (ev) => ev.preventDefault(), onmouseup: (ev) => ev.stopPropagation(), onclick: (ev) => ev.stopPropagation() }, ...hijos);

export const elegirTipo = (alElegir) => TIPOS_NUEVOS.map(([t, n]) => botTexto(n, `Agregar ${n.toLowerCase()}`, () => alElegir(t)));

export function barraSeccion(doc, sec, cambio) {
  const i = doc.secciones.indexOf(sec);
  return barra('ed-barra-sec',
    bot('arriba', 'Subir la sección', () => cambio(() => moverSeccion(doc, sec, -1)), i === 0),
    bot('abajo', 'Bajar la sección', () => cambio(() => moverSeccion(doc, sec, 1)), i === doc.secciones.length - 1),
    bot('mas', 'Agregar una sección debajo', () => cambio(() => agregarSeccion(doc, sec))),
    bot('basura', 'Eliminar la sección completa', () => cambio(() => quitarSeccion(doc, sec), 'Sección eliminada. Con Deshacer vuelve.')));
}

export function barraBloque(doc, sec, b, cambio) {
  const si = doc.secciones.indexOf(sec); const bi = sec.bloques.indexOf(b);
  // Abajo en las firmas (arriba van sus propios controles) y en el primer bloque (arriba taparía los botones de la franja)
  const caja = barra(b.tipo === 'firmas' || bi === 0 ? 'ed-barra-blo ed-barra-abajo' : 'ed-barra-blo');
  const celda = () => { const c = document.activeElement?.closest?.('td, th'); return c && caja.parentElement?.contains(c) ? { f: c.tagName === 'TD' ? c.parentElement.sectionRowIndex : -1, c: c.cellIndex } : null; };
  const normal = () => [
    ...(b.tipo === 'tabla' ? [
      botTexto('+ Fila', 'Agregar una fila debajo de donde estás (o al final)', () => { const p = celda(); cambio(() => b.filas.splice(p ? p.f + 1 : b.filas.length, 0, b.columnas.map(() => ''))); }),
      botTexto('− Fila', 'Quitar la fila donde estás (o la última)', () => { const p = celda(); if (!b.filas.length) return; cambio(() => b.filas.splice(p && p.f >= 0 ? p.f : b.filas.length - 1, 1)); }),
      botTexto('+ Columna', 'Agregar una columna a la derecha de donde estás (o al final)', () => { const p = celda(); const k = p ? p.c + 1 : b.columnas.length; cambio(() => { b.columnas.splice(k, 0, 'Columna'); b.filas.forEach((f) => f.splice(k, 0, '')); }); }),
      botTexto('− Columna', 'Quitar la columna donde estás (o la última)', () => { const p = celda(); if (b.columnas.length < 2) return; const k = p ? p.c : b.columnas.length - 1; cambio(() => { b.columnas.splice(k, 1); b.filas.forEach((f) => f.splice(k, 1)); }); }),
    ] : []),
    bot('arriba', 'Subir', () => cambio(() => moverBloque(doc, sec, b, -1)), si === 0 && bi === 0),
    bot('abajo', 'Bajar', () => cambio(() => moverBloque(doc, sec, b, 1)), si === doc.secciones.length - 1 && bi === sec.bloques.length - 1),
    bot('mas', 'Agregar algo debajo', () => caja.replaceChildren(...elegirTipo((t) => { const n = bloqueNuevo(t); cambio(() => sec.bloques.splice(sec.bloques.indexOf(b) + 1, 0, n), null, n); }),
      bot('cerrar', 'Cerrar', () => caja.replaceChildren(...normal())))),
    bot('basura', 'Eliminar', () => cambio(() => sec.bloques.splice(sec.bloques.indexOf(b), 1), 'Eliminado. Con Deshacer vuelve.')),
  ];
  caja.append(...normal());
  return caja;
}

// Listas: Enter agrega un punto debajo; Borrar en un punto vacío lo quita
export function teclasLista(li, b, i, cambio) {
  li.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); cambio(() => b.items.splice(i + 1, 0, ''), null, b, i + 1); }
    else if (ev.key === 'Backspace' && !li.innerText.trim() && b.items.length > 1) { ev.preventDefault(); cambio(() => b.items.splice(i, 1), null, b, Math.max(0, i - 1)); }
  });
}
