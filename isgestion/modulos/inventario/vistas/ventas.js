// Ventas de productos (Inventario 006, pedido de Enzo): lo que se vendió de los productos en venta, en el mesón y en
// la orden del taller, con la venta, el neto, el costo y el margen, por producto y en detalle, con Excel.
// Los datos los arma la base (inv_ventas_productos): costo de Inventario al vender o, si es 0, el del Catálogo solo
// para quien tiene catalogo.aprobar.
// Ruta: #/inventario.ventas?mes=AAAA-MM | ?p=anio
import { el } from '../../../core/ui/dom.js?v=9615797d';
import { icono } from '../../../core/ui/iconos.js?v=9615797d';
import { boton } from '../../../core/ui/tabla.js?v=9615797d';
import { dinero, hoyISO, fechaLarga, nombreMes, moverMes, rangoMes } from '../../../core/ui/formato.js?v=9615797d';

const num = (n) => Number(n || 0).toLocaleString('es-CL', { maximumFractionDigits: 2 });
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const DONDE = { meson: 'Mesón', orden: 'Orden' };

export default async function vista(ctx) {
  const hoy = hoyISO();
  const anio = ctx.params.p === 'anio';
  const mes = /^\d{4}-\d{2}$/.test(ctx.params.mes ?? '') ? ctx.params.mes : hoy.slice(0, 7);
  const { desde, hasta } = anio ? { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy } : rangoMes(mes);
  const periodo = anio ? `Año ${hoy.slice(0, 4)}` : nombreMes(mes);

  const { data, error } = await ctx.api.rpc('inv_ventas_productos', { p_empresa: ctx.empresa.id, p_desde: desde, p_hasta: hasta });
  if (error) {
    if (error.code === 'PGRST202') return el('section', { class: 'listado' }, el('h1', {}, 'Ventas de productos'), el('p', { class: 'texto-suave' }, 'Falta instalar Inventario 006.'));
    throw error;
  }
  const filas = (data ?? []).map((r) => ({ ...r, cantidad: Number(r.cantidad), margen: r.costo == null ? null : r.neto - r.costo }));

  // Totales (el margen solo con lo que tiene costo)
  const suma = (lista, k) => lista.reduce((s, r) => s + Number(r[k] || 0), 0);
  const conCosto = filas.filter((r) => r.costo != null);
  const t = { conIva: suma(filas, 'con_iva'), neto: suma(filas, 'neto'), unidades: suma(filas, 'cantidad'), costo: suma(conCosto, 'costo'),
    netoConCosto: suma(conCosto, 'neto'), meson: suma(filas.filter((r) => r.canal === 'meson'), 'cantidad'), orden: suma(filas.filter((r) => r.canal === 'orden'), 'cantidad') };
  t.margen = t.netoConCosto - t.costo;
  const sinCosto = filas.length - conCosto.length;

  // Por producto
  const porProd = new Map();
  for (const r of filas) {
    const p = porProd.get(r.producto_id) ?? { nombre: r.producto, unidades: 0, meson: 0, orden: 0, conIva: 0, neto: 0, costo: 0, netoConCosto: 0, sinCosto: 0 };
    p.unidades += r.cantidad; p[r.canal] += r.cantidad; p.conIva += r.con_iva; p.neto += r.neto;
    if (r.costo == null) p.sinCosto += 1; else { p.costo += r.costo; p.netoConCosto += r.neto; }
    porProd.set(r.producto_id, p);
  }
  const productos = [...porProd.values()].map((p) => ({ ...p, margen: p.netoConCosto - p.costo })).sort((a, b) => b.neto - a.neto || a.nombre.localeCompare(b.nombre));

  // Cabecera con el periodo
  const ir = (q) => ctx.ruta('inventario.ventas', q);
  const exportar = async () => {
    const { nuevoExcel } = await import('../../../core/excel.js?v=9615797d');
    const x = await nuevoExcel(ctx, { titulo: 'Ventas de productos', subtitulo: periodo });
    x.tabla({ titulo: 'Por producto', columnas: ['Producto', { t: 'Unidades', tipo: 'decimal' }, { t: 'En mesón', tipo: 'decimal' }, { t: 'En órdenes', tipo: 'decimal' },
      { t: 'Venta con IVA', tipo: 'dinero' }, { t: 'Neto', tipo: 'dinero' }, { t: 'Costo', tipo: 'dinero' }, { t: 'Margen', tipo: 'dinero' }, { t: 'Margen %', tipo: 'pct' }],
      filas: productos.map((p) => [p.nombre, p.unidades, p.meson, p.orden, p.conIva, p.neto, p.sinCosto ? null : p.costo, p.sinCosto ? null : p.margen, p.sinCosto || !p.neto ? null : p.margen / p.neto]),
      total: ['Total', t.unidades, t.meson, t.orden, t.conIva, t.neto, t.costo, t.margen, t.netoConCosto ? t.margen / t.netoConCosto : null],
      nota: sinCosto ? `${sinCosto} ${sinCosto === 1 ? 'venta no tiene' : 'ventas no tienen'} costo: no cuentan en el costo ni en el margen.` : '' });
    x.tabla({ hoja: 'Detalle', titulo: 'Detalle', columnas: [{ t: 'Fecha', tipo: 'fecha' }, 'Dónde', { t: 'N°', tipo: 'numero' }, 'Cliente', 'Patente', 'Producto', { t: 'Cantidad', tipo: 'decimal' },
      { t: 'Venta con IVA', tipo: 'dinero' }, { t: 'Neto', tipo: 'dinero' }, { t: 'Costo', tipo: 'dinero' }, { t: 'Margen', tipo: 'dinero' }, 'Cobro'],
      filas: filas.map((r) => [r.fecha, DONDE[r.canal], r.numero, r.cliente ?? '', r.patente ?? '', r.producto, r.cantidad, r.con_iva, r.neto, r.costo, r.margen, r.cobrado ? 'Cobrado' : 'Por cobrar']) });
    await x.guardar(`ventas-productos-${anio ? hoy.slice(0, 4) : mes}`);
  };
  const cabecera = el('header', { class: 'listado-cabecera' },
    el('div', {}, el('h1', {}, 'Ventas de productos'),
      el('p', { class: 'texto-suave' }, 'Lo vendido en el mesón y en las órdenes del taller, con su costo y lo que queda.')),
    el('div', { class: 'listado-acciones' },
      el('a', { class: 'boton boton-chico boton-secundario', href: ir({ mes: moverMes(anio ? hoy.slice(0, 7) : mes, -1) }), title: 'Mes anterior', 'aria-label': 'Mes anterior' }, icono('volver', { tam: 16 })),
      el('strong', { class: 'inv-ventas-periodo' }, periodo),
      el('a', { class: 'boton boton-chico boton-secundario', href: ir({ mes: moverMes(anio ? hoy.slice(0, 7) : mes, 1) }), title: 'Mes siguiente', 'aria-label': 'Mes siguiente' }, icono('derecha', { tam: 16 })),
      el('a', { class: `boton boton-chico ${anio ? 'boton-primario' : 'boton-secundario'}`, href: ir({ p: 'anio' }), 'aria-current': anio ? 'true' : null }, 'Este año'),
      filas.length ? boton('Excel', { icono: 'descargar', onclick: exportar }) : null));

  if (!filas.length) {
    return el('section', { class: 'listado' }, cabecera,
      el('div', { class: 'estado-vacio' }, el('span', { class: 'estado-vacio-icono' }, icono('grafico', { tam: 28 })),
        el('h2', {}, `Sin ventas de productos en ${anio ? 'el año' : periodo.toLowerCase()}`),
        el('p', { class: 'texto-suave' }, 'Aparecen aquí al vender en Ventas en mesón o con "Producto en venta" en la orden del taller.')));
  }

  const tarjeta = (titulo, valor, extra) => el('div', { class: 'ficha doc-grupo fin-tarjeta' },
    el('span', { class: 'texto-suave texto-chico' }, titulo), el('strong', {}, valor), extra ? el('span', { class: 'texto-suave texto-chico' }, extra) : null);
  const celdaCosto = (v, falta) => (falta ? el('span', { class: 'texto-suave', title: 'Sin costo en Inventario' }, 'sin costo') : dinero(v));

  const tablaProductos = el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
    el('thead', {}, el('tr', {}, ['Producto', 'Unidades', 'Mesón', 'Órdenes', 'Neto', 'Costo', 'Margen', '%'].map((h, i) => el('th', { class: i ? 'num' : null }, h)))),
    el('tbody', {}, productos.map((p) => el('tr', {},
      el('td', {}, p.nombre), el('td', { class: 'num' }, num(p.unidades)), el('td', { class: 'num' }, p.meson ? num(p.meson) : '—'), el('td', { class: 'num' }, p.orden ? num(p.orden) : '—'),
      el('td', { class: 'num' }, dinero(p.neto)), el('td', { class: 'num' }, celdaCosto(p.costo, p.sinCosto)),
      el('td', { class: 'num' }, p.sinCosto ? '—' : dinero(p.margen)), el('td', { class: 'num' }, p.sinCosto ? '—' : pct(p.margen, p.neto))))),
    el('tfoot', {}, el('tr', {}, el('th', {}, 'Total'), el('th', { class: 'num' }, num(t.unidades)), el('th', { class: 'num' }, num(t.meson)), el('th', { class: 'num' }, num(t.orden)),
      el('th', { class: 'num' }, dinero(t.neto)), el('th', { class: 'num' }, dinero(t.costo)), el('th', { class: 'num' }, dinero(t.margen)), el('th', { class: 'num' }, pct(t.margen, t.netoConCosto))))));

  const enlace = (r) => {
    const ruta = r.canal === 'meson' ? (ctx.puede('pos', 'ver') ? ctx.ruta('pos.detalle', { id: r.ref_id }) : null)
      : (ctx.puede('taller', 'ver') ? ctx.ruta('taller.orden', { id: r.ref_id }) : null);
    const texto = `${DONDE[r.canal]} N° ${r.numero}`;
    return ruta ? el('a', { href: ruta }, texto) : texto;
  };
  const tablaDetalle = el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
    el('thead', {}, el('tr', {}, ['Fecha', 'Dónde', 'Cliente', 'Producto', 'Cant.', 'Con IVA', 'Neto', 'Costo', 'Margen'].map((h, i) => el('th', { class: i >= 4 ? 'num' : null }, h)))),
    el('tbody', {}, filas.map((r) => el('tr', {},
      el('td', {}, fechaLarga(r.fecha)),
      el('td', {}, enlace(r), r.canal === 'orden' && !r.cobrado ? el('span', { class: 'chip chip-pend', style: 'margin-left:6px' }, 'por cobrar') : null),
      el('td', {}, [r.cliente, r.patente].filter(Boolean).join(' · ') || el('span', { class: 'texto-suave' }, '—')),
      el('td', {}, r.producto), el('td', { class: 'num' }, num(r.cantidad)), el('td', { class: 'num' }, dinero(r.con_iva)), el('td', { class: 'num' }, dinero(r.neto)),
      el('td', { class: 'num' }, celdaCosto(r.costo, r.costo == null)), el('td', { class: 'num' }, r.margen == null ? '—' : dinero(r.margen)))))));

  return el('section', { class: 'listado' }, cabecera,
    el('div', { class: 'fin-tarjetas' },
      tarjeta('Vendido (con IVA)', dinero(t.conIva), `neto ${dinero(t.neto)}`),
      tarjeta('Costo', dinero(t.costo), sinCosto ? `${sinCosto} sin costo` : null),
      tarjeta('Margen', dinero(t.margen), `${pct(t.margen, t.netoConCosto)} del neto`),
      tarjeta('Unidades', num(t.unidades), `mesón ${num(t.meson)} · órdenes ${num(t.orden)}`)),
    el('h2', {}, 'Por producto'), tablaProductos,
    el('h2', {}, 'Detalle'), tablaDetalle,
    el('p', { class: 'texto-suave texto-chico' }, `Periodo ${fechaLarga(desde)} a ${fechaLarga(hasta)}. Neto = venta sin IVA. Costo = el que tenía el producto en Inventario al venderse`,
      ctx.puede('catalogo', 'aprobar') ? '; si era $0, el costo del Catálogo' : '', '. Margen = neto − costo, solo con lo que tiene costo. Las ventas anuladas y los productos quitados de una orden no cuentan.'));
}
