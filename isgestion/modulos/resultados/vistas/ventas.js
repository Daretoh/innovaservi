// Finanzas → Estadísticas → Ventas y Comparación (2026-11-24, pedido de Enzo: estadísticas como opción propia de
// Finanzas, con lo que sale de Compras y gastos, lo de Ventas y cobros y una comparación). Las ve quien ve Resultados.
// Desde el 2026-12-22 (VB de Enzo) las ventas salen del Registro de ventas (cotizaciones/registro-ventas.js), en neto:
// facturas en su fecha de emisión y lo demás en la del cobro, sin contar dos veces. Antes salían del Estado de
// resultados, que no suma las facturas sin orden. Costos, gastos y sueldos siguen saliendo del Estado de resultados.
// Quien no ve Cotizaciones no puede leer las facturas: para esa persona se usa el Estado de resultados, como antes.
// - Ventas: por mes y por origen, del año.
// - Comparación: por mes lo que entra (ventas) contra lo que sale (costo de lo vendido, gastos y personal) y lo que queda.
import { el } from '../../../core/ui/dom.js?v=7092fa90';
import { icono } from '../../../core/ui/iconos.js?v=7092fa90';
import { dinero, hoyISO, nombreMes, rangoMes } from '../../../core/ui/formato.js?v=7092fa90';
import { mesesEntre, cargarEstado, sumarTotales, pct } from '../datos.js?v=7092fa90';
import { cargarVentas } from '../../cotizaciones/registro-ventas.js?v=7092fa90';

const estado = { anio: Number(hoyISO().slice(0, 4)) };
const MES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

// Nombre de cada origen del registro en "De dónde vienen"
const ORIGEN = { factura: 'Facturas', taller: 'Órdenes del taller', abono: 'Abonos de órdenes', cotizacion: 'Cotizaciones cobradas', cuenta: 'Cuentas corrientes (abonos)', cierre: 'Cierres mensuales', meson: 'Ventas en mesón', otro: 'Otros ingresos' };

// Ventas del año por mes y por origen, en neto: { porMes, lineas, porCobrar, delRegistro }
async function ventasDelAnio(ctx, meses, est) {
  if (!ctx.puede('cotizaciones', 'ver')) {
    return { delRegistro: false, porCobrar: 0, porMes: new Map(meses.map((m) => [m, est.totales.get(m)?.ingresos ?? 0])),
      lineas: [...est.lineas.get('ingreso')].map(([concepto, porMes]) => ({ concepto, total: meses.reduce((s, m) => s + (porMes.get(m) ?? 0), 0) })) };
  }
  const filas = await cargarVentas(ctx, `${meses[0]}-01`, rangoMes(meses.at(-1)).hasta);
  const porMes = new Map(meses.map((m) => [m, 0])); const porOrigen = new Map();
  for (const f of filas) {
    const m = f.fecha.slice(0, 7); porMes.set(m, (porMes.get(m) ?? 0) + f.neto);
    porOrigen.set(f.origen, (porOrigen.get(f.origen) ?? 0) + f.neto);
  }
  return { delRegistro: true, porMes, porCobrar: filas.filter((f) => f.estado !== 'cobrada').reduce((s, f) => s + f.neto, 0),
    lineas: [...porOrigen].map(([o, total]) => ({ concepto: ORIGEN[o] ?? o, total })) };
}

async function datosDelAnio(ctx, { conEstado = true } = {}) {
  const hoy = hoyISO().slice(0, 7);
  const hasta = `${estado.anio}-12` > hoy ? hoy : `${estado.anio}-12`;
  const meses = `${estado.anio}-01` > hoy ? [] : mesesEntre(`${estado.anio}-01`, hasta);
  if (!meses.length) return { meses };
  if (conEstado && ctx.puede('cotizaciones', 'ver')) {
    const [est, ventas] = await Promise.all([cargarEstado(ctx, meses), ventasDelAnio(ctx, meses, null)]);
    return { meses, est, ventas };
  }
  const est = ctx.puede('cotizaciones', 'ver') ? null : await cargarEstado(ctx, meses);
  return { meses, est, ventas: await ventasDelAnio(ctx, meses, est) };
}

function cabecera(ctx, titulo, texto) {
  const mover = (n) => { estado.anio += n; ctx.refrescar(); };
  return el('header', { class: 'listado-cabecera' },
    el('div', {}, el('h1', {}, titulo), el('p', { class: 'texto-suave' }, texto)),
    el('div', { class: 'nav-periodo' },
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Año anterior', onclick: () => mover(-1) }, icono('volver')),
      el('strong', {}, String(estado.anio)),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Año siguiente', onclick: () => mover(1) }, icono('derecha'))));
}

const tarjeta = (titulo, valor, nota, clase = '') => el('div', { class: `ficha doc-grupo fin-tarjeta ${clase}` },
  el('span', { class: 'texto-suave texto-chico' }, titulo), el('strong', {}, valor), nota ? el('span', { class: 'texto-suave texto-chico' }, nota) : null);

// Barras por mes: una o dos series (entra / sale) con el mismo máximo
function barrasMes(meses, series, etiquetaMes = (m) => MES_CORTO[Number(m.slice(5)) - 1]) {
  const max = Math.max(1, ...meses.flatMap((m) => series.map((s) => s.valor(m))));
  return el('div', { class: 'est-barras', role: 'img', 'aria-label': 'Gráfico por mes' }, meses.map((m) => el('div', { class: 'est-col', title: `${nombreMes(m)}: ${series.map((s) => `${s.nombre} ${dinero(s.valor(m))}`).join(' · ')}` },
    el('div', { class: 'est-pila' }, series.map((s) => el('i', { class: `est-barra ${s.clase}`, style: `height:${Math.max(0, (s.valor(m) / max) * 100)}%` }))),
    el('span', { class: 'texto-chico texto-suave' }, etiquetaMes(m)))));
}

export async function vistaVentas(ctx) {
  const { meses, ventas } = await datosDelAnio(ctx, { conEstado: false });
  const cab = cabecera(ctx, 'Estadísticas de ventas', `Lo que se vendió cada mes, en neto (sin IVA), según el ${ventas?.delRegistro === false ? 'Estado de resultados' : 'Registro de ventas'}.`);
  if (!ventas) return el('section', { class: 'listado' }, cab, el('p', { class: 'texto-suave' }, 'Año sin meses todavía.'));
  const lineas = ventas.lineas.filter((l) => l.total).sort((a, b) => b.total - a.total);
  const total = lineas.reduce((s, l) => s + l.total, 0);
  const conVentas = meses.filter((m) => ventas.porMes.get(m) > 0);
  const mejor = conVentas.reduce((a, m) => (ventas.porMes.get(m) > ventas.porMes.get(a) ? m : a), conVentas[0]);
  return el('section', { class: 'listado' }, cab,
    el('div', { class: 'fin-tarjetas' },
      tarjeta(`Ventas de ${estado.anio}`, dinero(total), ventas.porCobrar ? `neto; ${dinero(ventas.porCobrar)} por cobrar` : 'neto, todos los orígenes'),
      tarjeta('Promedio por mes', dinero(conVentas.length ? Math.round(total / conVentas.length) : 0), `${conVentas.length} ${conVentas.length === 1 ? 'mes' : 'meses'} con ventas`),
      mejor ? tarjeta('Mejor mes', nombreMes(mejor), dinero(ventas.porMes.get(mejor))) : null),
    el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Por mes'),
      barrasMes(meses, [{ nombre: 'Ventas', clase: 'est-entra', valor: (m) => ventas.porMes.get(m) }])),
    el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'De dónde vienen'),
      lineas.length ? lineas.map((l) => el('div', { class: 'ven-fila' },
        el('span', {}, l.concepto), el('div', { class: 'est-medidor' }, el('i', { style: `width:${(l.total / total) * 100}%` })),
        el('strong', {}, dinero(l.total)), el('span', { class: 'texto-suave texto-chico' }, pct(l.total, total))))
        : el('p', { class: 'texto-suave' }, 'Sin ventas en el año.')),
    el('p', { class: 'texto-suave texto-chico' }, 'Las facturas cuentan en su fecha de emisión y lo demás en la fecha del cobro. ',
      ventas.delRegistro && ctx.hayVista?.('cotizaciones.ventas') ? el('a', { href: ctx.ruta('cotizaciones.ventas') }, 'Ver el detalle, venta por venta') : null));
}

export async function vistaComparacion(ctx) {
  const { meses, est, ventas } = await datosDelAnio(ctx);
  const cab = cabecera(ctx, 'Lo que entra y lo que sale', 'Por mes: ventas contra costos, gastos y sueldos, y lo que queda. En neto.');
  if (!est) return el('section', { class: 'listado' }, cab, el('p', { class: 'texto-suave' }, 'Año sin meses todavía.'));
  const t = sumarTotales(est);
  const sale = (x) => (x?.costo ?? 0) + (x?.gastos ?? 0) + (x?.personal ?? 0);
  const entra = (m) => ventas.porMes.get(m); const entro = meses.reduce((s, m) => s + entra(m), 0); const queda = entro - sale(t);
  return el('section', { class: 'listado' }, cab,
    est.avisoPersonal ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), ` ${est.avisoPersonal}`) : null,
    el('div', { class: 'fin-tarjetas' },
      tarjeta('Entró', dinero(entro), 'ventas del año'),
      tarjeta('Salió', dinero(sale(t)), 'costos, gastos y sueldos'),
      tarjeta(queda >= 0 ? 'Quedó' : 'Faltó', dinero(Math.abs(queda)), `${pct(queda, entro)} de las ventas`, queda >= 0 ? 'fin-bien' : 'fin-alerta')),
    el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Por mes'),
      el('div', { class: 'est-leyenda texto-chico' }, el('span', {}, el('i', { class: 'est-barra est-entra' }), 'Entra'), el('span', {}, el('i', { class: 'est-barra est-sale' }), 'Sale')),
      barrasMes(meses, [
        { nombre: 'Entra', clase: 'est-entra', valor: entra },
        { nombre: 'Sale', clase: 'est-sale', valor: (m) => sale(est.totales.get(m)) }])),
    el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
      el('thead', {}, el('tr', {}, ['Mes', 'Entra', 'Costo de lo vendido', 'Gastos', 'Sueldos', 'Queda'].map((h, i) => el('th', { class: i ? 'num' : null }, h)))),
      el('tbody', {}, meses.map((m) => { const x = est.totales.get(m) ?? {}; const q = entra(m) - sale(x); return el('tr', {},
        el('td', {}, nombreMes(m)), el('td', { class: 'num' }, dinero(entra(m))), el('td', { class: 'num' }, dinero(x.costo ?? 0)),
        el('td', { class: 'num' }, dinero(x.gastos ?? 0)), el('td', { class: 'num' }, dinero(x.personal ?? 0)),
        el('td', { class: `num ${q < 0 ? 'texto-error' : ''}` }, el('strong', {}, dinero(q)))); })))),
    el('p', { class: 'texto-suave texto-chico' }, 'Ventas = el Registro de ventas: una factura cuenta cuando se emite, aunque falte pagarla; el Estado de resultados cuenta lo cobrado, por eso puede dar otro número. Sueldos = el cálculo de Remuneraciones del mes (no los pagos). Las compras de inventario no van: el costo cuenta cuando se usa o se vende.'));
}

export default vistaVentas;
