// Grupo → Cierre de mes (2026-12-14, pedido de Enzo: él carga los gastos de las dos empresas): para el mes elegido,
// cada empresa con Costos en una fila con sus pasos (Bandeja, Cuadre SII, Recurrentes, Pagos del mes, Respaldo, Banco),
// si está cerrado y el año de un vistazo. Cada empresa se calcula con los permisos del usuario en ella
// (modulos/costos/vistas/cierre.js: revisarMes, revisarSii); "Abrir" lleva al Cierre de mes de esa empresa.
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { hoyISO, nombreMes, moverMes, fechaLarga, diaLocal } from '../../../core/ui/formato.js?v=53b87a42';
import { revisarMes, revisarSii, resumenPasos, mesPorDefecto, cargarCss } from '../../costos/vistas/cierre.js?v=53b87a42';
import { empresasCon, ctxDe, marcaEmpresa, enlaceEmpresa } from '../empresas.js?v=53b87a42';

const estado = { mes: mesPorDefecto() };
const MES_CORTO = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const chip = (ok, texto, espera = false) => el('span', { class: `chip ${espera ? 'chip-prox' : ok ? 'chip-ok' : 'chip-venc'}` }, texto);

export default async function vista(ctx) {
  cargarCss();
  const mes = estado.mes;
  const empresas = empresasCon(ctx, 'costos');
  const datos = await Promise.all(empresas.map((g) => revisarMes(ctxDe(ctx, g), mes).then((d) => ({ g, d })).catch((err) => ({ g, error: err.message }))));
  const hoyMes = hoyISO().slice(0, 7);
  const anio = mes.slice(0, 4);

  const filas = datos.map(({ g, d, error }) => {
    if (error) return el('tr', {}, el('td', {}, marcaEmpresa(g.empresa)), el('td', { colspan: 9, class: 'texto-suave' }, error));
    const pasos = resumenPasos(d);
    const celdaSii = el('td', {}, chip(false, 'Revisando…', true));
    revisarSii(ctxDe(ctx, g), mes).then((s) => celdaSii.replaceChildren(chip(s.estado === 'ok', s.estado === 'ok' ? 'Cuadra' : s.estado === 'espera' ? 'Sin conexión' : `${(s.compras ?? 0) + (s.ventas ?? 0)} por revisar`, s.estado === 'espera')));
    const cierre = d.cierreDe.get(mes);
    const faltan = pasos.filter((p) => !p.ok).length;
    const hash = `#/costos.cierre?mes=${mes}`;
    return el('tr', {},
      el('td', {}, marcaEmpresa(g.empresa)),
      el('td', {}, chip(pasos[0].ok, pasos[0].texto)), celdaSii,
      ...pasos.slice(1, 4).map((p) => el('td', {}, chip(p.ok, p.texto))),
      el('td', {}, pasos[4] ? chip(pasos[4].ok, pasos[4].texto) : el('span', { class: 'texto-suave texto-chico', title: 'Lo ve quien aprueba en Costos' }, '—')),
      el('td', {}, cierre ? el('span', { class: 'chip chip-ok', title: `Cerrado el ${fechaLarga(diaLocal(cierre.cerrado_at))}` }, icono('candado', { tam: 12 }), ' Cerrado')
        : mes >= hoyMes ? el('span', { class: 'texto-suave texto-chico' }, 'En curso') : chip(!faltan, faltan ? 'Abierto' : 'Listo para cerrar')),
      el('td', {}, el('div', { class: 'cie-anio-mini', 'aria-label': `Año ${anio}` }, MES_CORTO.map((n, i) => {
        const m = `${anio}-${String(i + 1).padStart(2, '0')}`; const c = d.cierreDe.get(m);
        return el('span', { class: c ? 'cie-mes-cerrado' : m < hoyMes ? 'cie-mes-abierto' : '', title: `${nombreMes(m)}: ${c ? 'cerrado' : m < hoyMes ? 'abierto' : 'en curso'}` }, n);
      }))),
      el('td', {}, enlaceEmpresa(ctx, g.empresa, hash, 'Abrir')));
  });

  const mover = (n) => { estado.mes = moverMes(estado.mes, n); ctx.refrescar(); };
  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, 'Cierre de mes del grupo'),
        el('p', { class: 'texto-suave' }, 'Cómo va el cierre de cada empresa. "Abrir" lleva a su Cierre de mes, donde se resuelve cada paso.')),
      el('div', { class: 'listado-acciones' }, el('div', { class: 'nav-periodo' },
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => mover(-1) }, icono('volver')),
        el('strong', {}, nombreMes(mes)),
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => mover(1) }, icono('derecha'))))),
    empresas.length ? el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla cie-grupo' },
      el('thead', {}, el('tr', {}, ['Empresa', 'Bandeja', 'SII', 'Recurrentes', 'Pagos del mes', 'Respaldo', 'Banco', 'Cierre', `Año ${anio}`, ''].map((t) => el('th', {}, t)))),
      el('tbody', {}, filas)))
      : el('p', { class: 'texto-suave' }, 'No tienes Costos en ninguna empresa.'));
}
