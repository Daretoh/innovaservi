// Registro de ventas (2026-12-22, pedido de Enzo): junta en una sola lista todo lo vendido, venga de donde venga, sin
// contar dos veces. Cada fila es un documento o un pago:
//   - Factura: las del registro (cot_facturas), en su fecha de emisión, pagadas o no. Sin las anuladas con nota de crédito.
//   - Orden del taller cobrada, en la fecha del cobro, con su boleta. Si la orden (o su cotización) tiene factura, la
//     factura la representa y la orden no se repite.
//   - Abonos con documento propio, de otro mes o de una orden sin cobrar: fila aparte; la orden queda solo con el saldo.
//   - Ventas sin orden cobradas con boleta (cot_pagos), abonos de cuenta corriente, cierres cobrados sin cotización,
//     ventas en mesón (POS) y otros ingresos.
// Lo de otro módulo se lee solo si el usuario puede verlo. Montos con IVA; el neto de una boleta es el total / 1,19.
import { diaLocal, hoyISO } from '../../core/ui/formato.js?v=7092fa90';
import { nombreTercero, numeroTexto, verPatente } from './datos.js?v=7092fa90';
import { totales as totalesOrden, nombreVehiculo } from '../taller/datos.js?v=7092fa90';
import { ordenesExternas } from '../taller/vistas/cobros.js?v=7092fa90';
import { enTrozos } from './costos-orden.js?v=7092fa90';

export const DOCS = [['boleta', 'Boleta'], ['factura', 'Factura'], ['sin', 'Sin documento']];
export const ESTADOS_VENTA = [['cobrada', 'Cobrada', 'chip-ok'], ['pendiente', 'Por cobrar', 'chip-prox'], ['vencida', 'Vencida', 'chip-venc']];
export const MEDIOS = { efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', transferencia: 'Transferencia', cheque: 'Cheque', otro: 'Otro' };

const SELECT_OT = 'id, numero, estado, cobrado, cobrado_at, doc_tipo, modo_pago, tipo_venta, descuento, abono, tercero_id, factura_tercero_id, boleta_ruta, boleta_nombre, tal_vehiculos(patente, marca, modelo), terceros!tal_ordenes_tercero_id_fkey(razon_social, nombre_fantasia, rut), tal_orden_servicios(nombre, precio)';
const netoDe = (total) => Math.round(total / 1.19);
// N° del documento desde el nombre con que quedó el archivo ("Boleta N° 27060", "Factura N° 92", "FAC-N°000089-…")
export function documentoDe(nombre) {
  const m = /^\s*(bol|fac)[a-z]*\W*n\W*0*(\d+)/i.exec(nombre ?? '');
  return m ? { tipo: m[1].toLowerCase() === 'fac' ? 'factura' : 'boleta', numero: m[2] } : null;
}
// Todas las filas de una consulta (el servidor entrega hasta 1.000 por vez)
async function completa(armar) {
  const filas = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await armar().order('id').range(i, i + 999);
    if (error) throw error;
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

export async function cargarVentas(ctx, desde, hasta) {
  const e = ctx.empresa.id; const api = ctx.api; const hoy = hoyISO();
  const verTaller = ctx.puede('taller', 'ver'); const verCierres = ctx.puede('cierres', 'ver');
  const si = (cond, armar) => (cond ? completa(armar) : Promise.resolve([]));
  const enRango = (f) => f && f >= desde && f <= hasta;
  const [facturas, anuladas, ordenes, abonos, pagos, mesones, ingresos, cuenta, cierres] = await Promise.all([
    completa(() => api.from('cot_facturas').select('id, numero, fecha_emision, fecha_pago, fecha_pago_estimada, pago_medio, neto, total, cliente_nombre, tercero_id, detalle, orden_id, cotizacion_id').eq('empresa_id', e).is('deleted_at', null)),
    completa(() => api.from('dte_documentos').select('id, cot_factura_id').eq('empresa_id', e).eq('sentido', 'emitido').eq('prueba', false).eq('estado', 'anulado').not('cot_factura_id', 'is', null)),
    // Un día de más a cada lado: la fecha se compara en hora local después
    si(verTaller, () => api.from('tal_ordenes').select(SELECT_OT).eq('empresa_id', e).eq('cobrado', true).neq('estado', 'anulada').gte('cobrado_at', `${desde}T00:00:00Z`).lte('cobrado_at', `${hasta}T23:59:59-04:00`)),
    si(verTaller, () => api.from('tal_abonos').select(`id, orden_id, fecha, monto, medio, boleta_ruta, boleta_nombre, factura_id, tal_ordenes!inner(${SELECT_OT})`).eq('empresa_id', e).is('deleted_at', null)),
    completa(() => api.from('cot_pagos').select('id, fecha, monto, medio, tipo, boleta_ruta, boleta_nombre, factura_id, cotizacion_id').eq('empresa_id', e).is('deleted_at', null)),
    si(ctx.puede('pos', 'ver'), () => api.from('pos_ventas').select('id, numero, fecha, cliente, patente, medio_pago, doc_tipo, doc_numero, total, terceros(razon_social, nombre_fantasia), pos_lineas(descripcion)').eq('empresa_id', e).eq('estado', 'vigente').gte('fecha', desde).lte('fecha', hasta)),
    si(ctx.puede('costos', 'ver'), () => api.from('fin_registros').select('id, fecha, concepto, neto, total, patente, doc_tipo, doc_numero, estado_pago, terceros!fin_registros_tercero_id_fkey(razon_social, nombre_fantasia)').eq('empresa_id', e).eq('tipo', 'ingreso').is('deleted_at', null).gte('fecha', desde).lte('fecha', hasta)),
    si(verCierres, () => api.from('cie_abonos').select('id, fecha, monto, medio, nota, cotizacion_id, cie_cuentas(terceros(razon_social, nombre_fantasia))').eq('empresa_id', e).is('deleted_at', null).gte('fecha', desde).lte('fecha', hasta)),
    si(verCierres, () => api.from('cie_cierres').select('id, mes, neto, total, cobro_fecha, cobro_medio, factura_numero, terceros(razon_social, nombre_fantasia)').eq('empresa_id', e).eq('estado', 'cobrado').is('cotizacion_id', null).gte('cobro_fecha', desde).lte('cobro_fecha', hasta)),
  ]);

  const fuera = new Set(anuladas.map((d) => d.cot_factura_id));
  const vigentes = facturas.filter((f) => !fuera.has(f.id));
  const folios = new Set(vigentes.map((f) => String(f.numero).replace(/^0+/, '')));
  // Un abono ya está en Facturas si está ligado a una o si su respaldo es una factura registrada
  const enFactura = (a) => { const d = documentoDe(a.boleta_nombre); return !!a.factura_id || (d?.tipo === 'factura' && folios.has(d.numero)); };
  const deAbono = new Set([...abonos, ...pagos].map((a) => a.factura_id).filter(Boolean));

  // Órdenes que aparecen (cobradas del rango y las de sus abonos) y las cotizaciones de cada una
  const ordenDe = new Map(ordenes.map((o) => [o.id, o]));
  for (const a of abonos) if (!ordenDe.has(a.orden_id)) ordenDe.set(a.orden_id, a.tal_ordenes);
  const facturasRango = vigentes.filter((f) => enRango(f.fecha_emision));
  const idsCot = [...new Set([...facturasRango, ...pagos, ...cuenta].map((x) => x.cotizacion_id).filter(Boolean))];
  const faltan = [...new Set(facturasRango.map((f) => f.orden_id).filter((id) => id && !ordenDe.has(id)))];
  const boletasOtros = ingresos.filter((r) => r.doc_tipo === 'boleta' && r.doc_numero).map((r) => Number(r.doc_numero)).filter(Number.isInteger);
  const [gruposOrden, cots, otras, ligadas] = await Promise.all([
    ordenDe.size ? enTrozos((ids) => api.from('cot_grupos').select('orden_id, cot_cotizaciones!inner(id, numero, factura_numero, madre_id, deleted_at)').in('orden_id', ids), [...ordenDe.keys()]) : [],
    idsCot.length ? enTrozos((ids) => api.from('cot_cotizaciones').select('id, numero, cliente_nombre, terceros(razon_social, nombre_fantasia), cot_grupos(titulo, patente, orden_id)').in('id', ids), idsCot) : [],
    verTaller && faltan.length ? enTrozos((ids) => api.from('tal_ordenes').select(SELECT_OT).in('id', ids), faltan) : [],
    boletasOtros.length ? enTrozos((ids) => api.from('dte_documentos').select('folio, total').eq('empresa_id', e).eq('sentido', 'emitido').eq('tipo', 39).eq('prueba', false).not('orden_id', 'is', null).in('folio', ids), boletasOtros) : [],
  ]);
  for (const o of otras) ordenDe.set(o.id, o);
  const cot = new Map(cots.map((c) => [c.id, c]));
  const conFactura = new Set(vigentes.filter((f) => f.orden_id && !deAbono.has(f.id)).map((f) => f.orden_id));
  for (const g of gruposOrden) if (g.cot_cotizaciones?.factura_numero && !g.cot_cotizaciones.deleted_at) conFactura.add(g.orden_id);
  const externas = verTaller && verCierres ? await ordenesExternas(ctx, ordenes) : new Map();

  const filas = [];
  const vehiculoOrden = (o) => ({ patentes: o?.tal_vehiculos?.patente ? [o.tal_vehiculos.patente] : [], vehiculo: o?.tal_vehiculos ? nombreVehiculo(o.tal_vehiculos) : '' });
  const vehiculoCot = (c) => ({ patentes: [...new Set((c?.cot_grupos ?? []).map((g) => g.patente).filter(Boolean))], vehiculo: (c?.cot_grupos ?? []).length === 1 ? c.cot_grupos[0].titulo ?? '' : '' });
  const servicios = (o) => (o?.tal_orden_servicios ?? []).map((s) => s.nombre).filter(Boolean).join(', ');
  const enlaceOrden = (o) => ({ ref: `OT ${o.numero}`, href: ctx.ruta('taller.orden', { id: o.id, ir: 'cobro' }) });
  const enlaceCot = (c) => ({ ref: `Cot. ${numeroTexto(c.numero)}`, href: ctx.ruta('cotizaciones.editor', { id: c.id }) });
  const documento = (a, porOmision = 'boleta') => { const d = documentoDe(a.boleta_nombre); return d ? { doc: d.tipo, numero: d.numero } : a.boleta_ruta ? { doc: porOmision, numero: null } : { doc: 'sin', numero: null }; };
  const sumar = (f) => { if (enRango(f.fecha) && f.total > 0) filas.push({ estado: 'cobrada', medio: null, detalle: '', patentes: [], vehiculo: '', ref: '', href: null, numero: null, ...f, neto: f.neto ?? netoDe(f.total) }); };

  for (const f of facturasRango) {
    const o = ordenDe.get(f.orden_id); const c = cot.get(f.cotizacion_id);
    sumar({ id: `f${f.id}`, origen: 'factura', fecha: f.fecha_emision, doc: 'factura', numero: String(f.numero), cliente: f.cliente_nombre || nombreTercero(c?.terceros) || nombreTercero(o?.terceros),
      ...(o ? vehiculoOrden(o) : vehiculoCot(c)), detalle: f.detalle || servicios(o), ...(c ? enlaceCot(c) : o ? enlaceOrden(o) : { href: ctx.ruta('cotizaciones.oc') }),
      neto: Number(f.neto), total: Number(f.total), medio: f.fecha_pago ? f.pago_medio : null, pagada: f.fecha_pago,
      estado: f.fecha_pago ? 'cobrada' : f.fecha_pago_estimada && f.fecha_pago_estimada < hoy ? 'vencida' : 'pendiente' });
  }

  // Abonos: aparte si tienen su documento, si la orden no está cobrada o si son de otro mes que el cobro
  const restar = new Map();
  for (const a of abonos) {
    const o = a.tal_ordenes;
    if (o.estado === 'anulada') continue;
    const mesCobro = o.cobrado ? diaLocal(o.cobrado_at).slice(0, 7) : null;
    const ya = enFactura(a);
    if (!ya && o.cobrado && !a.boleta_ruta && a.fecha.slice(0, 7) === mesCobro) continue;   // va dentro del cobro
    restar.set(o.id, (restar.get(o.id) ?? 0) + Number(a.monto));
    if (ya || conFactura.has(o.id)) continue;   // lo representa la factura
    sumar({ id: `a${a.id}`, origen: 'abono', fecha: a.fecha, ...documento(a), cliente: nombreTercero(o.terceros) || 'Particular', ...vehiculoOrden(o), detalle: `Abono · ${servicios(o)}`, ...enlaceOrden(o), total: Number(a.monto), medio: a.medio });
  }
  for (const o of ordenes) {
    // La representan su factura, su cierre ya cobrado o los abonos de la cuenta corriente. Si el cliente tiene cierre pero
    // esta orden se cobró sola y sin factura, es una venta propia.
    if (conFactura.has(o.id) || ['cobrada', 'Cuenta corriente'].includes(externas.get(o.id))) continue;
    const t = totalesOrden(o, o.tal_orden_servicios ?? []);
    const aparte = restar.get(o.id) ?? 0;
    sumar({ id: `o${o.id}`, origen: 'taller', fecha: diaLocal(o.cobrado_at), ...documento(o, o.doc_tipo === 'factura' ? 'factura' : 'boleta'), cliente: nombreTercero(o.terceros) || 'Particular', ...vehiculoOrden(o),
      detalle: `${aparte ? 'Saldo · ' : ''}${servicios(o)}`, ...enlaceOrden(o), total: Math.max(0, t.ingreso - aparte), medio: o.modo_pago });
  }
  for (const p of pagos) {
    if (enFactura(p)) continue;
    const c = cot.get(p.cotizacion_id);
    sumar({ id: `p${p.id}`, origen: 'cotizacion', fecha: p.fecha, ...documento(p), cliente: c?.cliente_nombre || nombreTercero(c?.terceros), ...vehiculoCot(c), detalle: p.tipo === 'abono' ? 'Abono de la cotización' : 'Cobro de la cotización', ...(c ? enlaceCot(c) : {}), total: Number(p.monto), medio: p.medio });
  }
  for (const a of cuenta) {
    const c = cot.get(a.cotizacion_id);
    sumar({ id: `c${a.id}`, origen: 'cuenta', fecha: a.fecha, doc: 'sin', cliente: nombreTercero(a.cie_cuentas?.terceros), ...vehiculoCot(c), detalle: `Abono de cuenta corriente${a.nota ? ` · ${a.nota}` : ''}`, ...(c ? enlaceCot(c) : {}), total: Number(a.monto), medio: a.medio });
  }
  for (const c of cierres) sumar({ id: `k${c.id}`, origen: 'cierre', fecha: c.cobro_fecha, doc: c.factura_numero ? 'factura' : 'sin', numero: c.factura_numero, cliente: nombreTercero(c.terceros), detalle: `Cierre de ${c.mes}`, neto: Number(c.neto), total: Number(c.total), medio: c.cobro_medio });
  for (const v of mesones) sumar({ id: `v${v.id}`, origen: 'meson', fecha: v.fecha, doc: v.doc_tipo, numero: v.doc_numero, cliente: nombreTercero(v.terceros) || v.cliente || 'Venta en mesón', patentes: v.patente ? [v.patente] : [], detalle: v.pos_lineas.map((l) => l.descripcion).join(', '), ref: `Mesón ${v.numero}`, href: ctx.ruta('pos.ventas'), total: Number(v.total), medio: v.medio_pago });
  // Un otro ingreso con la misma factura o boleta (N° y monto) que ya está en Facturas o en una orden es la misma venta
  const yaEsta = new Set([...vigentes.map((f) => `factura${String(f.numero).replace(/^0+/, '')}=${Number(f.total)}`), ...ligadas.map((d) => `boleta${d.folio}=${Number(d.total)}`)]);
  for (const r of ingresos) if (!yaEsta.has(`${r.doc_tipo}${String(r.doc_numero ?? '').replace(/^0+/, '')}=${Number(r.total)}`)) sumar({ id: `r${r.id}`, origen: 'otro', fecha: r.fecha, doc: ['boleta', 'factura'].includes(r.doc_tipo) ? r.doc_tipo : 'sin', numero: r.doc_numero, cliente: nombreTercero(r.terceros), patentes: r.patente ? [r.patente] : [], detalle: r.concepto, ref: 'Otro ingreso', href: ctx.ruta('costos.ingresos'), neto: Number(r.neto), total: Number(r.total), estado: r.estado_pago === 'pendiente' ? 'pendiente' : 'cobrada' });

  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.numero ?? '').localeCompare(String(a.numero ?? ''), 'es', { numeric: true }));
}

export const textoDocumento = (f) => (f.doc === 'sin' ? 'Sin documento' : `${f.doc === 'factura' ? 'Factura' : 'Boleta'}${f.numero ? ` ${f.numero}` : ''}`);
export const textoPatentes = (f) => f.patentes.map(verPatente).join(', ');
