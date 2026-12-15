// Cotizador interno de equipamiento (Catálogo 005): cálculo del precio sugerido, sin pantalla ni base.
// Todo en neto: el IVA de la compra es crédito fiscal y el de la venta se paga al SII; ninguno es costo ni ganancia.
//   costo total     = compra neta + envío por unidad + instalación
//   precio sugerido = costo total ÷ (1 − margen)        (margen sobre la venta, no recargo sobre el costo)
//   con IVA         = precio neto × 1,19
// Ej.: compra $476.000 con IVA → $400.000 neto + envío $25.000 + instalación $30.000 = $455.000;
//      margen 30 % → $650.000 neto → $773.500 con IVA.

export const IVA = 0.19;

// Precio del proveedor a neto (así lo calcula también la base en cat_precios_compra.costo_neto)
export const aNeto = (monto, conIva) => (monto == null || monto === '' ? null : Math.round(conIva ? Number(monto) / (1 + IVA) : Number(monto)));
export const conIva = (neto) => (neto == null ? null : Math.round(Number(neto) * (1 + IVA)));

const n = (x) => (x == null || x === '' ? 0 : Number(x));

// Campos de una regla (cat_costeo); vacío = hereda del nivel de arriba
export const CAMPOS_REGLA = ['envio', 'inst_modo', 'inst_horas', 'valor_hora', 'insumos', 'inst_fijo', 'margen'];
export const NIVELES = { producto: 'del producto', categoria: 'de la categoría', general: 'general' };
export const MODOS = [['horas', 'Horas × valor hora + insumos'], ['fijo', 'Monto fijo'], ['sin', 'Sin instalación']];

// Une las reglas producto → categoría → general: el valor de cada campo y de qué nivel viene
export function resolverReglas({ general = null, categoria = null, producto = null } = {}) {
  const valores = {}; const origen = {};
  for (const c of CAMPOS_REGLA) {
    valores[c] = null; origen[c] = null;
    for (const [nivel, fila] of [['producto', producto], ['categoria', categoria], ['general', general]]) {
      if (fila && fila[c] != null && fila[c] !== '') { valores[c] = fila[c]; origen[c] = nivel; break; }
    }
  }
  return { ...valores, origen };
}

// Instalación de una regla ya resuelta: { modo, monto, detalle }
export function instalacion(r) {
  const modo = r.inst_modo ?? (r.inst_fijo != null ? 'fijo' : r.inst_horas != null ? 'horas' : 'sin');
  if (modo === 'fijo') return { modo, monto: Math.round(n(r.inst_fijo)), detalle: 'monto fijo' };
  if (modo === 'horas') {
    const monto = Math.round(n(r.inst_horas) * n(r.valor_hora) + n(r.insumos));
    const partes = [`${fmtNum(n(r.inst_horas))} h × ${fmtPeso(n(r.valor_hora))}`];
    if (n(r.insumos)) partes.push(`${fmtPeso(n(r.insumos))} insumos`);
    return { modo, monto, detalle: partes.join(' + ') };
  }
  return { modo: 'sin', monto: 0, detalle: 'sin instalación' };
}

// Precio sugerido: margen en % (0–95). precioPublicado = el neto que ya tiene el producto o la versión.
export function costear({ compraNeto, envio = 0, instalacion: inst = 0, margen = null, precioPublicado = null }) {
  if (compraNeto == null) return null;
  const costo = Math.round(n(compraNeto) + n(envio) + n(inst));
  const m = margen == null || margen === '' ? null : Number(margen);
  // costo × 100 ÷ (100 − margen): sin decimales de punto flotante (455.000 × 100 ÷ 70 = 650.000 exacto)
  const sugeridoNeto = m == null || m >= 100 ? null : Math.ceil((costo * 100) / (100 - m) - 1e-9);
  const precio = precioPublicado == null || precioPublicado === '' ? null : Number(precioPublicado);
  const margenReal = precio ? ((precio - costo) / precio) * 100 : null;
  return {
    costo, margen: m, sugeridoNeto, sugeridoIva: conIva(sugeridoNeto),
    recargo: m == null || m >= 100 ? null : (m / (100 - m)) * 100,   // el recargo sobre el costo que da ese margen
    precio, precioIva: conIva(precio),
    margenReal, ganancia: precio == null ? null : precio - costo,
    bajo: m != null && margenReal != null && margenReal < m - 0.05,
  };
}

// Calcula todo para un dato de proveedor (cat_precios_compra) y las reglas resueltas
export function costearOferta(oferta, reglas, precioPublicado) {
  if (!oferta) return null;
  const inst = instalacion(reglas);
  const envio = oferta.envio ?? reglas.envio ?? 0;
  const r = costear({ compraNeto: oferta.costo_neto ?? aNeto(oferta.precio_compra, oferta.con_iva), envio, instalacion: inst.monto, margen: reglas.margen, precioPublicado });
  return { ...r, compraNeto: oferta.costo_neto ?? aNeto(oferta.precio_compra, oferta.con_iva), pagado: Number(oferta.precio_compra), pagadoConIva: !!oferta.con_iva,
    proveedor: oferta.proveedor, envio: Number(envio), envioDe: oferta.envio != null ? 'proveedor' : reglas.origen?.envio, inst };
}

// Formato sin depender del DOM (también corre en node para probar)
const pesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
export const fmtPeso = (v) => pesos.format(Math.round(v || 0));
export const fmtNum = (v) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(v);
export const fmtPct = (v) => (v == null ? '' : `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }).format(v)} %`);
