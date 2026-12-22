// Buscador de la isla: encuentra pantallas del menú (por nombre o grupo) y, si se le pasa buscarDatos, también clientes
// y patentes de la empresa (core/app.js). Lee el menú en el momento de buscar. Atajo: "/" fuera de un campo.
//   buscadorPantallas(() => menu, { buscarDatos: async (texto) => [{ href, nombre, grupo, icono }] })
import { el } from './dom.js?v=a871fc9a';
import { icono } from './iconos.js?v=a871fc9a';

const normal = (t) => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function buscadorPantallas(obtenerMenu, { buscarDatos = null } = {}) {
  const entrada = el('input', { type: 'search', class: 'isla-buscar-entrada', placeholder: buscarDatos ? 'Buscar pantalla, cliente o patente…' : 'Buscar pantalla…', 'aria-label': 'Buscar', autocomplete: 'off', 'data-nativo': '' });
  const lista = el('div', { class: 'isla-buscar-lista', role: 'listbox', hidden: true });
  const caja = el('div', { class: 'isla-buscar solo-escritorio' }, icono('buscar', { tam: 16 }), entrada, el('kbd', { class: 'isla-buscar-atajo', title: 'Atajo: tecla /' }, '/'), lista);
  let resultados = []; let marcado = 0; let datos = []; let cargando = false; let turno = 0; let espera = null;

  const pantallas = () => {
    const menu = obtenerMenu(); if (!menu) return [];
    return [...menu.querySelectorAll('a[href^="#/"]')].map((a) => ({
      href: a.getAttribute('href'),
      nombre: (a.querySelector('.menu-texto')?.textContent || a.textContent).trim(),
      grupo: a.closest('.menu-grupo')?.querySelector('h3')?.textContent.trim() || 'Pantalla',
      svg: a.querySelector('svg')?.cloneNode(true),
    })).filter((p) => p.nombre);
  };
  const pintar = () => {
    const filas = resultados.map((p, i) => {
      const op = el('a', { class: `isla-buscar-op${i === marcado ? ' marcado' : ''}`, href: p.href, role: 'option' },
        p.svg || (p.icono ? icono(p.icono, { tam: 16 }) : ''), el('span', {}, p.nombre, p.detalle ? el('em', {}, p.detalle) : ''), el('small', {}, p.grupo));
      op.addEventListener('mousedown', (ev) => ev.preventDefault());
      op.addEventListener('click', cerrar);
      return op;
    });
    if (cargando) filas.push(el('div', { class: 'isla-buscar-vacio' }, 'Buscando clientes y patentes…'));
    else if (!filas.length) filas.push(el('div', { class: 'isla-buscar-vacio' }, 'Sin resultados'));
    lista.replaceChildren(...filas);
    lista.hidden = false;
  };
  const juntar = (q) => {
    const propias = pantallas().filter((p) => normal(`${p.nombre} ${p.grupo}`).includes(q))
      .sort((a, b) => (normal(a.nombre).startsWith(q) ? -1 : normal(b.nombre).startsWith(q) ? 1 : 0)).slice(0, 5);
    resultados = [...propias, ...datos].slice(0, 12);
    if (marcado >= resultados.length) marcado = 0;
    pintar();
  };
  const buscar = () => {
    const q = normal(entrada.value);
    clearTimeout(espera); datos = [];
    if (!q) { lista.hidden = true; resultados = []; cargando = false; return; }
    marcado = 0;
    cargando = !!buscarDatos && q.length >= 2;
    juntar(q);
    if (!cargando) return;
    const mio = ++turno;
    espera = setTimeout(async () => {
      let r = [];
      try { r = await buscarDatos(entrada.value.trim()); } catch { r = []; }
      if (mio !== turno) return;
      datos = r; cargando = false; juntar(normal(entrada.value));
    }, 250);
  };
  function cerrar() { turno++; clearTimeout(espera); entrada.value = ''; resultados = []; datos = []; cargando = false; lista.hidden = true; entrada.blur(); }

  entrada.addEventListener('input', buscar);
  entrada.addEventListener('focus', () => { if (entrada.value) buscar(); });
  entrada.addEventListener('blur', () => setTimeout(() => { lista.hidden = true; }, 120));
  entrada.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' && resultados.length) { ev.preventDefault(); marcado = (marcado + 1) % resultados.length; pintar(); }
    else if (ev.key === 'ArrowUp' && resultados.length) { ev.preventDefault(); marcado = (marcado - 1 + resultados.length) % resultados.length; pintar(); }
    else if (ev.key === 'Enter' && resultados[marcado]) { ev.preventDefault(); location.hash = resultados[marcado].href.slice(1); cerrar(); }
    else if (ev.key === 'Escape') { ev.stopPropagation(); cerrar(); }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const t = ev.target; if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (!caja.isConnected || !caja.offsetParent) return;
    ev.preventDefault(); entrada.focus();
  });
  return caja;
}
