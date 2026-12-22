// Costos → Por faena (2026-12-14, pedido de Enzo): cuánto costó cada faena en el mes, trimestre o año, sumando la mano
// de obra (como Remuneraciones → Mano de obra) y las compras y gastos ligados a la faena. Tocar una faena abre su
// detalle (costos.faena). Datos en ../faenas.js.
import { el } from '../../../core/ui/dom.js?v=5557880f';
import { icono } from '../../../core/ui/iconos.js?v=5557880f';
import { boton } from '../../../core/ui/tabla.js?v=5557880f';
import { avisar } from '../../../core/ui/aviso.js?v=5557880f';
import { dinero, horas, hoyISO, moverMes } from '../../../core/ui/formato.js?v=5557880f';
import { cargarCostoFaenas, periodo } from '../faenas.js?v=5557880f';
import { cargarCssEst } from './estadisticas.js?v=5557880f';

export const estadoFaenas = { per: 'mes', ref: hoyISO().slice(0, 7), q: '' };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

// Barra de período (Mes / Trimestre / Año, anterior y siguiente)
export function barraPeriodo(ctx, P) {
  const E = estadoFaenas;
  const paso = E.per === 'anio' ? 12 : E.per === 'tri' ? 3 : 1;
  const cambiar = (c) => { Object.assign(E, c); ctx.refrescar(); };
  return el('div', { class: 'fae-barra-per' },
    el('div', { class: 'segmento', role: 'group', 'aria-label': 'Período' },
      [['mes', 'Mes'], ['tri', 'Trimestre'], ['anio', 'Año']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(E.per === v), onclick: () => cambiar({ per: v }) }, t))),
    el('div', { class: 'nav-periodo' },
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Anterior', onclick: () => cambiar({ ref: moverMes(E.ref, -paso) }) }, icono('volver')),
      el('strong', {}, P.etiqueta),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Siguiente', onclick: () => cambiar({ ref: moverMes(E.ref, paso) }) }, icono('derecha'))));
}
export const kpi = (t, v, s, principal = false) => el('div', { class: `fae-kpi${principal ? ' principal' : ''}` }, el('span', { class: 'fae-kpi-t' }, t), el('strong', {}, v), s ? el('span', { class: 'fae-kpi-s' }, s) : null);

export default async function vista(ctx) {
  cargarCssEst();
  const E = estadoFaenas;
  const P = periodo(E.per, E.ref);
  const D = await cargarCostoFaenas(ctx, P);
  const T = { mo: D.faenas.reduce((s, f) => s + f.MO.m, 0), co: D.faenas.reduce((s, f) => s + f.compras, 0) };
  T.total = T.mo + T.co;
  const max = Math.max(1, ...D.faenas.map((f) => f.total));

  const cont = el('div');
  const pintar = () => {
    const q = E.q.trim().toLowerCase();
    const filas = D.faenas.filter((f) => !q || f.texto.toLowerCase().includes(q));
    cont.replaceChildren(filas.length ? el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla fae-tabla' },
      el('thead', {}, el('tr', {}, ['Faena', 'Días', 'Horas', 'Mano de obra', 'Compras y gastos', 'Costo total', '% del total'].map((t, i) => el('th', { class: i ? 'num' : '' }, t)))),
      el('tbody', {}, filas.map((f) => el('tr', { tabindex: '0', onclick: () => abrir(f), onkeydown: (ev) => { if (ev.key === 'Enter') abrir(f); } },
        el('td', {}, el('strong', {}, f.titulo), el('small', { class: 'texto-suave' }, [f.cliente, f.sitio].filter(Boolean).join(' · '))),
        el('td', { class: 'num' }, String(f.nDias)),
        el('td', { class: 'num' }, f.MO.min ? horas(Math.round(f.MO.min)) : '—'),
        el('td', { class: 'num' }, f.MO.m ? dinero(f.MO.m) : '—'),
        el('td', { class: 'num' }, f.compras ? dinero(f.compras) : '—'),
        el('td', { class: 'num' }, el('strong', {}, dinero(f.total))),
        el('td', { class: 'num' }, el('span', { class: 'fae-cuota' }, el('i', { style: `width:${Math.max(2, (f.total / max) * 60)}px` }), pct(f.total, T.total)))))),
      el('tfoot', {}, el('tr', {}, el('td', {}, `Total · ${filas.length} faenas`), el('td', {}), el('td', { class: 'num' }, horas(Math.round(filas.reduce((s, f) => s + f.MO.min, 0)))),
        el('td', { class: 'num' }, dinero(filas.reduce((s, f) => s + f.MO.m, 0))), el('td', { class: 'num' }, dinero(filas.reduce((s, f) => s + f.compras, 0))),
        el('td', { class: 'num' }, dinero(filas.reduce((s, f) => s + f.total, 0))), el('td', { class: 'num' }, pct(filas.reduce((s, f) => s + f.total, 0), T.total))))))
      : el('p', { class: 'texto-suave' }, D.faenas.length ? 'Nada con esa búsqueda.' : `No hay costos de faenas en ${P.etiqueta}.`));
  };
  const abrir = (f) => { location.hash = ctx.ruta('costos.faena', { k: f.texto }); };
  const buscar = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar faena o cliente…', 'aria-label': 'Buscar faena', value: E.q });
  buscar.addEventListener('input', () => { E.q = buscar.value; pintar(); });
  pintar();

  const excel = async (b) => {
    b.disabled = true;
    try {
      const { nuevoExcel } = await import('../../../core/excel.js?v=5557880f');
      const x = await nuevoExcel(ctx, { titulo: 'Costo por faena', subtitulo: P.etiqueta });
      x.tabla({ hoja: 'Faenas', columnas: ['Cliente', 'Lugar', 'Faena', { t: 'Días', tipo: 'numero' }, { t: 'Horas', tipo: 'horas' }, { t: 'Mano de obra', tipo: 'dinero' }, { t: 'Compras y gastos', tipo: 'dinero' }, { t: 'Costo total', tipo: 'dinero' }],
        filas: D.faenas.map((f) => [f.cliente, f.sitio, f.titulo, f.nDias, Math.round(f.MO.min), Math.round(f.MO.m), f.compras, Math.round(f.total)]),
        total: ['Total', '', '', '', Math.round(D.faenas.reduce((s, f) => s + f.MO.min, 0)), Math.round(T.mo), T.co, Math.round(T.total)] });
      x.tabla({ hoja: 'Compras y gastos', columnas: [{ t: 'Fecha', tipo: 'fecha' }, 'Faena', 'Proveedor', 'Concepto', { t: 'Total', tipo: 'dinero' }],
        filas: D.faenas.flatMap((f) => f.gastos.map((g) => [g.fecha, f.texto, D.tercero.get(g.tercero_id)?.nombre_fantasia || D.tercero.get(g.tercero_id)?.razon_social || '', g.concepto, Number(g.total)])) });
      await x.guardar(`costo-por-faena-${P.meses[0]}`);
      avisar('Excel descargado.');
    } catch (err) { avisar(err.message, 'error'); } finally { b.disabled = false; }
  };

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, 'Costo por faena'),
        el('p', { class: 'texto-suave' }, 'Lo que costó cada faena: la mano de obra (horas, sueldos, vueltas y extras, como en Mano de obra) más las compras y gastos cargados a la faena. Toca una faena para ver su detalle.')),
      el('div', { class: 'listado-acciones' }, barraPeriodo(ctx, P), ctx.puede('costos', 'exportar') ? boton('Excel', { icono: 'descargar', onclick: (ev) => excel(ev.currentTarget) }) : null)),
    !D.conMO ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), ' Solo se muestran las compras: la mano de obra la ve quien tiene Remuneraciones.') : null,
    el('div', { class: 'fae-kpis' },
      kpi('Costo de las faenas', dinero(T.total), `${D.faenas.length} faena${D.faenas.length === 1 ? '' : 's'}`, true),
      D.conMO ? kpi('Mano de obra', dinero(T.mo), `${pct(T.mo, T.total)} del costo${D.sinFaena.m ? ` · sin faena: ${dinero(D.sinFaena.m)}` : ''}`) : null,
      kpi('Compras y gastos', dinero(T.co), `${pct(T.co, T.total)} del costo · ${D.faenas.reduce((s, f) => s + f.gastos.length, 0)} registros`)),
    el('div', { class: 'ficha fae-ficha' }, el('div', { class: 'fae-cab' }, el('h2', {}, 'Faenas'), el('label', { class: 'buscador' }, icono('buscar', { tam: 16 }), buscar)), cont));
}
