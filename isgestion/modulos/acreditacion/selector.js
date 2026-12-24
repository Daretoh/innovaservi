// "Qué pide": elegir entre todos los documentos de ISgestión, por origen y carpeta, con un buscador para todo.
// La selección es un Set de 'modo|id' (catalogo.js). Se usa para el mandante completo y para los documentos de un punto.
import { el } from '../../core/ui/dom.js?v=084c9a1d';
import { icono } from '../../core/ui/iconos.js?v=084c9a1d';
import { boton } from '../../core/ui/tabla.js?v=084c9a1d';
import { ORIGENES, textoModo, normal } from './catalogo.js?v=084c9a1d';

let css = null;
export const ponerCss = () => (css ??= new Promise((ok) => {
  const l = el('link', { rel: 'stylesheet', href: new URL('./acreditacion.css?v=084c9a1d', import.meta.url).href });
  l.onload = l.onerror = () => ok(); setTimeout(ok, 3000);
  document.head.append(l);
}));

export function selector({ items, sel, modos = ['doc', 'trab', 'mes'], alCambiar = null, crear = null }) {
  const usables = items.filter((i) => i.modos.some((m) => modos.includes(m)));
  const origenes = ORIGENES.filter((o) => usables.some((i) => i.origen === o));
  let actual = origenes[0]; let busca = '';
  const lados = el('div', { class: 'acr-sel-origen', role: 'group', 'aria-label': 'Origen' });
  const lista = el('div', { class: 'acr-sel-lista' });
  const elegidos = el('div', { class: 'acr-sel-elegidos' });
  const buscar = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar en todo: altura, F30, examen…', 'aria-label': 'Buscar documento', oninput: (ev) => { busca = ev.currentTarget.value; pintarOrigen(); pintarLista(); } });
  const cambiar = (m, id) => { const k = `${m}|${id}`; if (sel.has(k)) sel.delete(k); else sel.add(k); pintarOrigen(); pintarElegidos(); alCambiar?.(sel); };
  function pintarOrigen() {
    lados.replaceChildren(...origenes.map((o) => {
      const n = usables.filter((i) => i.origen === o && modos.some((m) => sel.has(`${m}|${i.id}`))).length;
      return el('button', { type: 'button', 'aria-pressed': String(o === actual && !busca), onclick: () => { actual = o; busca = ''; buscar.value = ''; pintarOrigen(); pintarLista(); } },
        el('span', {}, o), n ? el('span', { class: 'chip chip-ok' }, String(n)) : null);
    }));
  }
  function pintarLista() {
    const q = normal(busca).split(/\s+/).filter(Boolean);
    const ver = usables.filter((i) => (q.length ? q.every((w) => normal(`${i.nombre} ${i.grupo}`).includes(w)) : i.origen === actual));
    const nodos = []; let grupo = null;
    for (const i of ver) {
      const g = q.length ? `${i.origen}: ${i.grupo}` : i.grupo;
      if (g !== grupo) { grupo = g; nodos.push(el('h3', {}, g)); }
      nodos.push(el('div', { class: 'acr-sel-it' }, el('span', {}, i.nombre), el('span', { class: 'acr-sel-modos' }, i.modos.filter((m) => modos.includes(m)).map((m) => {
        const b = el('button', { type: 'button', 'aria-pressed': String(sel.has(`${m}|${i.id}`)), 'aria-label': `${textoModo(i, m)}: ${i.nombre}`,
          onclick: () => { cambiar(m, i.id); b.setAttribute('aria-pressed', String(sel.has(`${m}|${i.id}`))); } }, textoModo(i, m));
        return b;
      }))));
    }
    if (!ver.length) nodos.push(el('p', { class: 'texto-suave' }, 'No hay un documento así en ISgestión.'), crear && busca.trim() ? boton(`Agregar "${busca.trim()}" como requisito`, { icono: 'mas', onclick: () => crear(busca.trim()) }) : '');
    lista.replaceChildren(...nodos.filter(Boolean));
  }
  function pintarElegidos() {
    const de = (ms) => usables.flatMap((i) => ms.filter((m) => modos.includes(m) && sel.has(`${m}|${i.id}`)).map((m) => [m, i]));
    const bloque = (t, l) => (l.length ? [el('h3', {}, `${t} (${l.length})`), el('ul', {}, l.map(([m, i]) => el('li', {}, el('span', {}, i.nombre),
      el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${i.nombre}`, onclick: () => { cambiar(m, i.id); pintarLista(); } }, icono('cerrar', { tam: 14 })))))] : []);
    const n = [...bloque('A la empresa', de(['doc'])), ...bloque('A cada trabajador', de(['trab'])), ...bloque('Cada mes', de(['mes']))];
    elegidos.replaceChildren(...(n.length ? n : [el('p', { class: 'texto-suave' }, 'Nada elegido aún.')]));
  }
  pintarOrigen(); pintarLista(); pintarElegidos();
  return el('div', { class: 'acr-sel' }, lados, el('div', { class: 'acr-sel-centro' }, buscar, lista), elegidos);
}

// Ventana ancha común (Qué pide, documentos de un punto, lector de bases, quiénes van)
export function ventana(titulo, { textoGuardar = null, alGuardar = null, alCerrar = null } = {}) {
  const cuerpo = el('div', { class: 'acr-ven-cuerpo' }); const error = el('p', { class: 'texto-error', role: 'alert' });
  const d = el('dialog', { class: 'modal acr-ventana', 'aria-label': titulo });
  const cerrar = () => { d.close(); d.remove(); alCerrar?.(); };
  const guardar = boton(textoGuardar ?? 'Guardar', { tipo: 'primario', onclick: async () => {
    error.textContent = ''; guardar.disabled = true; guardar.classList.add('cargando');
    try { if (await alGuardar() !== false) cerrar(); } catch (e) { error.textContent = e.message; } finally { guardar.disabled = false; guardar.classList.remove('cargando'); }
  } });
  const pie = el('div', { class: 'modal-pie' }, boton('Cancelar', { onclick: cerrar }), alGuardar ? guardar : null);
  d.append(el('header', { class: 'modal-cabecera' }, el('h2', {}, titulo), el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' }, cuerpo, error, pie));
  d.addEventListener('cancel', (ev) => { ev.preventDefault(); if (!guardar.classList.contains('cargando')) cerrar(); });
  document.body.append(d); d.showModal();
  return { d, cuerpo, pie, error, guardar, cerrar };
}
