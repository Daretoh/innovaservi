// Abonos recibidos de una venta (2026-12-31, pedido de Enzo y Cristopher): los de la cotización sin orden (cot_pagos), los
// de sus órdenes del taller (tal_abonos) y los de cuenta corriente (cie_abonos). Son plata recibida, así que se restan del
// total CON IVA, nunca del neto. En la factura solo se muestran: el total que va al SII no cambia, porque estos abonos no
// tienen factura propia. Los que sí la tienen (factura_id) se marcan con conFactura y no van en la factura de la venta.
export async function abonosRecibidos(ctx, { cotizacionId = null, ordenes = [] } = {}) {
  const { api } = ctx;
  const ids = [...new Set(ordenes.filter(Boolean))];
  const leer = (q) => (q ? q.then((r) => { if (r.error) throw new Error(r.error.message); return r.data ?? []; }) : []);
  const [propios, taller, cuenta] = await Promise.all([
    leer(cotizacionId && api.from('cot_pagos').select('id, fecha, monto, medio, factura_id').eq('cotizacion_id', cotizacionId).eq('tipo', 'abono').is('deleted_at', null)),
    leer(ids.length && ctx.puede('taller', 'ver') && api.from('tal_abonos').select('id, fecha, monto, medio, factura_id').in('orden_id', ids).is('deleted_at', null)),
    leer(cotizacionId && ctx.puede('cierres', 'ver') && api.from('cie_abonos').select('id, fecha, monto, medio').eq('cotizacion_id', cotizacionId).is('deleted_at', null)),
  ]);
  return [...propios, ...taller, ...cuenta].map((a) => ({ id: a.id, fecha: a.fecha, monto: Number(a.monto) || 0, medio: a.medio ?? null, conFactura: !!a.factura_id }))
    .filter((a) => a.monto > 0).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || b.monto - a.monto);
}
export const abonosDeCotizacion = (ctx, c) => abonosRecibidos(ctx, { cotizacionId: c.id, ordenes: (c.cot_grupos ?? []).map((g) => g.orden_id) });
export const sumaAbonos = (l) => (l ?? []).reduce((s, a) => s + a.monto, 0);

// Los de una factura: solo los que no tienen factura propia y se recibieron hasta el día en que se emitió
export const abonosParaFactura = (l, hasta = null) => (l ?? []).filter((a) => !a.conFactura && (!hasta || a.fecha <= hasta));

// De la factura registrada (por su cotización o su orden del taller)
export async function abonosDeFactura(ctx, f) {
  let ordenes = [f.orden_id];
  if (f.cotizacion_id) {
    const { data, error } = await ctx.api.from('cot_grupos').select('orden_id').eq('cotizacion_id', f.cotizacion_id);
    if (error) throw new Error(error.message);
    ordenes = [...ordenes, ...(data ?? []).map((g) => g.orden_id)];
  }
  return (await abonosRecibidos(ctx, { cotizacionId: f.cotizacion_id, ordenes })).filter((a) => !a.conFactura);
}
