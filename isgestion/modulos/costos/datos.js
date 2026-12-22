// Datos compartidos de Costos y gastos.
import { hoyISO, rangoMes } from '../../core/ui/formato.js?v=a032dd16';

export const CLASES = [['gasto', 'Gasto (va al resultado)'], ['personal', 'Personal (va a la línea Personal)'], ['inventario', 'Compra de inventario (es stock: no va al resultado)'], ['ingreso', 'Otro ingreso']];
export const nombreClase = { gasto: 'Gasto', personal: 'Personal', inventario: 'Compra de inventario', ingreso: 'Ingreso' };
export const DOCS = [['factura', 'Factura'], ['boleta', 'Boleta'], ['guia', 'Guía de despacho'], ['otro', 'Otro comprobante'], ['sin', 'Sin documento']];
export const nombreDoc = Object.fromEntries(DOCS);
export const MEDIOS = [['transferencia', 'Transferencia'], ['efectivo', 'Efectivo'], ['debito', 'Débito'], ['credito', 'Crédito'], ['cheque', 'Cheque'], ['otro', 'Otro']];
export const nombreMedio = Object.fromEntries(MEDIOS);
// "A cuenta de": compra que la empresa paga por un tercero (ej.: el pintor) y que se le descuenta de su pago
export const opcionesACuenta = (base, actual = null) => [['', 'No: es gasto de la empresa'],
  ...base.terceros.filter((t) => t.tipo?.includes('proveedor') || t.id === actual).map((t) => [t.id, `Sí, de ${nombreTercero(t)} (se le descuenta)`])];

// Estados (como Finanzas de InnovaGestión): por revisar → listo (por pagar o cobrar) → pagado
export const ESTADOS_GASTO = [['pendiente', 'Por revisar'], ['listo', 'Listo por pagar'], ['pagado', 'Pagado']];
export const ESTADOS_INGRESO = [['pendiente', 'Por revisar'], ['listo', 'Por cobrar'], ['pagado', 'Cobrado']];
export const estadosDe = (tipo) => (tipo === 'ingreso' ? ESTADOS_INGRESO : ESTADOS_GASTO);
export const nombreEstado = (r) => Object.fromEntries(estadosDe(r.tipo))[r.estado_pago] ?? r.estado_pago;
export const CHIP_ESTADO = { pendiente: 'chip-pend', listo: 'chip-prox', pagado: 'chip-ok' };
// Al comprar: boleta, ticket o comprobante quedan pagados; la factura queda por pagar. Un ingreso queda por cobrar.
export const estadoInicial = (tipo, doc) => (tipo === 'ingreso' || doc === 'factura' ? 'listo' : 'pagado');
export const IVA = 0.19;

export const nombreTercero = (t) => t?.nombre_fantasia || t?.razon_social || '';

// Neto e IVA (lo mismo que fija la base): con factura se separa el IVA; si no, todo es neto
export function netoDe(total, doc) {
  const t = Math.round(Number(total) || 0);
  if (doc !== 'factura') return { neto: t, iva: 0 };
  const neto = Math.round(t / (1 + IVA));
  return { neto, iva: t - neto };
}

export async function cargarBase(ctx) {
  const e = ctx.empresa.id;
  const [cat, cen, ter] = await Promise.all([
    ctx.api.from('fin_categorias').select('*').eq('empresa_id', e).order('orden').order('nombre'),
    ctx.api.from('fin_centros').select('*').eq('empresa_id', e).order('orden').order('nombre'),
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia, tipo, rut').eq('empresa_id', e).is('deleted_at', null).order('razon_social'),
  ]);
  for (const r of [cat, cen, ter]) if (r.error) throw r.error;
  return {
    categorias: cat.data, centros: cen.data, terceros: ter.data,
    categoriaDe: new Map(cat.data.map((c) => [c.id, c])),
    centroDe: new Map(cen.data.map((c) => [c.id, c])),
  };
}

// ---- Recurrentes
const ultimoDia = (mes) => Number(rangoMes(mes).hasta.slice(8, 10));
export const fechaEnMes = (mes, dia) => `${mes}-${String(Math.min(dia || 1, ultimoDia(mes))).padStart(2, '0')}`;

// Ciclos de un recurrente (Costos 017): cada cuántos meses se paga. mes_anual = un mes en que toca (no mensual)
export const CICLOS = [['mensual', 'Mensual', 1], ['bimestral', 'Bimestral (cada 2 meses)', 2], ['trimestral', 'Trimestral (cada 3 meses)', 3],
  ['semestral', 'Semestral (cada 6 meses)', 6], ['anual', 'Anual', 12]];
export const mesesCiclo = (ciclo) => CICLOS.find(([k]) => k === ciclo)?.[2] ?? 1;

// ¿Corresponde cobrar este recurrente en el mes? (vigencia y ciclo; igual que fin_rec_toca de la base)
export function tocaEnMes(r, mes) {
  if (!r.activo) return false;
  if (r.desde.slice(0, 7) > mes) return false;
  if (r.hasta && r.hasta.slice(0, 7) < mes) return false;
  const n = mesesCiclo(r.ciclo);
  return n === 1 || (!!r.mes_anual && (Number(mes.slice(5, 7)) - r.mes_anual + 12) % n === 0);
}

// Próximo cobro desde hoy (para el semáforo)
export function proximoCobro(r, hoy = hoyISO()) {
  if (!r.activo) return null;
  let mes = hoy.slice(0, 7);
  for (let i = 0; i < 13; i++) {
    if (tocaEnMes(r, mes)) {
      const f = fechaEnMes(mes, r.dia);
      if (f >= hoy) return f;
    }
    const [a, m] = mes.split('-').map(Number);
    mes = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  }
  return null;
}

// Monto mensual equivalente en CLP (USD con el tipo de cambio dado; dividido por los meses del ciclo)
export function mensualCLP(r, tipoCambio) {
  const clp = r.moneda === 'USD' ? (tipoCambio ? r.monto * tipoCambio : 0) : Number(r.monto);
  return Math.round(clp / mesesCiclo(r.ciclo));
}

// Crea los registros del mes que falten (uno por recurrente y mes). Devuelve cuántos creó.
export async function generarMes(ctx, recurrentes, mes, tipoCambio) {
  const e = ctx.empresa.id;
  const { data: hechos, error } = await ctx.api.from('fin_registros').select('recurrente_id').eq('empresa_id', e).eq('periodo', mes).is('deleted_at', null);
  if (error) throw error;
  const ya = new Set(hechos.map((h) => h.recurrente_id));
  const pendientes = recurrentes.filter((r) => tocaEnMes(r, mes) && !ya.has(r.id) && Number(r.monto) > 0);
  if (pendientes.some((r) => r.moneda === 'USD') && !(tipoCambio > 0)) throw new Error('Indica el valor del dólar para los gastos en USD.');
  if (!pendientes.length) return 0;
  const filas = pendientes.map((r) => {
    const usd = r.moneda === 'USD';
    const total = Math.round(usd ? Number(r.monto) * tipoCambio : Number(r.monto));
    const fecha = fechaEnMes(mes, r.dia);
    return {
      empresa_id: e, tipo: 'gasto', fecha, concepto: r.concepto, categoria_id: r.categoria_id, centro_id: r.centro_id, tercero_id: r.tercero_id,
      doc_tipo: r.doc_tipo, total, ...netoDe(total, r.doc_tipo), moneda: r.moneda, monto_origen: usd ? r.monto : null, tipo_cambio: usd ? tipoCambio : null,
      recurrente_id: r.id, periodo: mes,
      // Pago automático: queda pagado en su fecha
      estado_pago: r.autopago ? 'pagado' : 'listo', fecha_pago: r.autopago ? fecha : null, medio_pago: r.autopago ? 'credito' : null, vence: fecha,
    };
  });
  const { error: e2 } = await ctx.api.from('fin_registros').insert(filas);
  if (e2) throw new Error(e2.message);
  return filas.length;
}

// Gastos fijos del mes que se generan solos al abrir Costos (como InnovaGestión), una vez por sesión y mes.
// Los en dólares usan el dólar observado del día (mindicador.cl); si no se puede obtener, esos esperan al botón.
export async function generarAutomatico(ctx) {
  const mes = hoyISO().slice(0, 7);
  const clave = `isg.costos.auto.${ctx.empresa.id}.${mes}`;
  try { if (sessionStorage.getItem(clave)) return 0; sessionStorage.setItem(clave, '1'); } catch { /* sin almacenamiento */ }
  if (!ctx.puede('costos', 'crear')) return 0;
  const { data, error } = await ctx.api.from('fin_recurrentes').select('*').eq('empresa_id', ctx.empresa.id).eq('activo', true);
  if (error || !data.length) return 0;
  const { dolarDelDia } = await import('../../core/economia.js?v=a032dd16');
  const tc = data.some((r) => r.moneda === 'USD') ? await dolarDelDia() : null;
  const usables = tc ? data : data.filter((r) => r.moneda !== 'USD');
  try { return await generarMes(ctx, usables, mes, tc); } catch { return 0; }
}

// ---- Compras de Inventario → gastos por pagar (sin duplicar). Costo de la entrada = neto si es factura.
export async function traerComprasInventario(ctx, categoriaId) {
  const e = ctx.empresa.id;
  const [docs, hechos] = await Promise.all([
    ctx.api.from('inv_documentos').select('id, numero, fecha, tercero_id, doc_tipo, doc_numero, inv_movimientos(cantidad, costo_unitario)')
      .eq('empresa_id', e).eq('tipo', 'entrada').eq('estado', 'vigente').order('fecha'),
    ctx.api.from('fin_registros').select('documento_id').eq('empresa_id', e).not('documento_id', 'is', null).is('deleted_at', null),
  ]);
  if (docs.error) throw docs.error;
  if (hechos.error) throw hechos.error;
  const ya = new Set(hechos.data.map((h) => h.documento_id));
  const filas = docs.data.filter((d) => !ya.has(d.id)).map((d) => {
    const neto = Math.round(d.inv_movimientos.reduce((s, m) => s + Number(m.cantidad) * m.costo_unitario, 0));
    const doc = d.doc_tipo ?? 'sin';
    const total = doc === 'factura' ? Math.round(neto * (1 + IVA)) : neto;
    return {
      empresa_id: e, tipo: 'gasto', fecha: d.fecha, concepto: `Compra de inventario (entrada N° ${d.numero})`, categoria_id: categoriaId,
      tercero_id: d.tercero_id, doc_tipo: doc, doc_numero: d.doc_numero, total, neto, iva: total - neto, documento_id: d.id, estado_pago: 'listo',
    };
  }).filter((f) => f.total > 0);
  if (!filas.length) return 0;
  const { error } = await ctx.api.from('fin_registros').insert(filas);
  if (error) throw new Error(error.message);
  return filas.length;
}

// Factura repartida (Costos 025): una fila por destino. Donde se trabaja con el documento completo (por pagar, banco,
// cierre) las partes se ven como una sola línea: la principal (o la primera que venga) con la suma de las que vienen.
export const esRepartido = (r) => !!(r?.parte_de || r?.doc_total);
export function juntarPartes(filas) {
  const m = new Map();
  for (const r of filas) { const k = r.parte_de ?? r.id; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m.entries()].map(([id, l]) => (l.length === 1 ? l[0]
    : { ...(l.find((r) => r.id === id) ?? l[0]), ...Object.fromEntries(['total', 'neto', 'iva'].filter((k) => l[0][k] != null).map((k) => [k, l.reduce((s, r) => s + Number(r[k]), 0)])), partes: l }));
}

// Factura repartida a mano en varios gastos, antes de Costos 025 (lo nuestro y lo de un tercero): comparten el archivo de la factura. El Cuadre SII
// la compara completa: si las partes suman el total del SII, cuadra (2026-12-15, facturas de Barends con D&P)
export async function unirPartes(ctx, r) {
  // Partes del mes: la factura es una sola (la función dte cuenta una por fila)
  const { data: deMas } = await ctx.api.from('fin_registros').select('dte, doc_tipo').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).eq('tipo', 'gasto')
    .not('parte_de', 'is', null).gte('fecha', r.desde).lte('fecha', r.hasta).limit(1000);
  for (const g of deMas ?? []) { const t = g.dte?.td && g.dte.td !== '0' ? String(g.dte.td) : g.doc_tipo === 'factura' ? '33' : null; if (t && r.isg?.compras?.[t]) r.isg.compras[t].cant -= 1; }
  const ids = [...r.compras.distinto, ...r.compras.solo_isg].map((d) => d.registro_id);
  if (!ids.length) return r;
  const tabla = () => ctx.api.from('fin_registros').select('id, archivo, total, doc_total').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).eq('tipo', 'gasto');
  const propios = await tabla().in('id', ids);
  const archivos = [...new Set((propios.data ?? []).map((g) => g.archivo).filter(Boolean))];
  if (propios.error) return r;
  const docDe = new Map(propios.data.filter((g) => g.doc_total).map((g) => [g.id, Number(g.doc_total)]));
  for (const d of r.compras.solo_isg) if (docDe.has(d.registro_id)) d.total = docDe.get(d.registro_id);
  for (const d of r.compras.distinto) if (docDe.has(d.registro_id)) d.isg_total = docDe.get(d.registro_id);
  if (!archivos.length && !docDe.size) return r;
  const partes = archivos.length ? await tabla().in('archivo', archivos) : { data: [] };
  if (partes.error) return r;
  const archivoDe = new Map(propios.data.map((g) => [g.id, g.archivo]));
  const sumaDe = (d) => docDe.get(d.registro_id) ?? partes.data.filter((g) => g.archivo === archivoDe.get(d.registro_id)).reduce((s, g) => s + Number(g.total), 0);
  const quedan = r.compras.distinto.filter((d) => (!docDe.has(d.registro_id) && !archivoDe.get(d.registro_id)) || sumaDe(d) !== Number(d.total));
  r.compras.cuadran += r.compras.distinto.length - quedan.length;
  r.compras.distinto = quedan;
  return r;
}
