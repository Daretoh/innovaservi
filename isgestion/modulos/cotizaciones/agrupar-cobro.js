// Por cobrar: junta lo que se cobra junto (2026-12-22, pedido de Enzo). Los clientes con cierre mensual (Guillermo
// Morales, Innovaservi) no deben auto por auto: se factura cuando llega la OC, a veces un mes o más después. Sus órdenes
// van en una tarjeta por cierre, con lo que falta de cada auto adentro; una cuenta corriente va en una tarjeta con su
// saldo, y las facturas de un mismo cierre también quedan juntas.
import { diaLocal, dinero, hoyISO } from '../../core/ui/formato.js?v=d450de3c';
import { nombreTercero, numeroTexto } from './datos.js?v=d450de3c';
import { enTrozos } from './costos-orden.js?v=d450de3c';
import { totalesCuenta, nombreMesLargo } from '../cierres/datos.js?v=d450de3c';
import { SELECT_CUENTA } from '../cierres/vistas/cuentas.js?v=d450de3c';

const VIVA = ['aceptada', 'enviada', 'borrador'];
// En qué va cada orden de un cierre: [clave, texto]
function avance(cot, enCurso) {
  if (!cot) return enCurso ? ['curso', 'Entra al cierre del mes'] : ['cotizar', 'Falta la cotización'];
  const n = `Cot. ${numeroTexto(cot.numero)}`;
  if (cot.oc_numero) return ['facturar', `${n} · OC ${cot.oc_numero}, falta facturar`];
  if (cot.estado === 'borrador') return enCurso ? ['curso', `${n} en borrador`] : ['cotizar', `${n} en borrador, falta enviarla`];
  return enCurso ? ['curso', n] : ['oc', `${n} enviada, esperando la OC`];
}
const RESUMEN = { curso: null, oc: 'esperando la OC', facturar: 'con OC, por facturar', cotizar: 'por cotizar' };

// Órdenes externas (de `ordenesExternas`) → { grupos, sueltas }. Sueltas: las que no se pudieron ubicar en un grupo
export async function agruparOrdenes(ctx, ordenes, externas) {
  const api = ctx.api; const e = ctx.empresa.id; const mesHoy = hoyISO().slice(0, 7);
  const deCierre = ordenes.filter((o) => externas.get(o.id) === 'Cierre mensual');
  const deCuenta = ordenes.filter((o) => externas.get(o.id) === 'Cuenta corriente');
  const ids = [...deCierre, ...deCuenta].map((o) => o.id);
  if (!ids.length) return { grupos: [], sueltas: [] };
  const [lineas, cots, cuentas] = await Promise.all([
    deCierre.length ? enTrozos((x) => api.from('cie_lineas').select('orden_id, cie_cierres!inner(id, mes, estado)').in('orden_id', x).eq('excluida', false).neq('cie_cierres.estado', 'anulado'), deCierre.map((o) => o.id)) : [],
    enTrozos((x) => api.from('cot_grupos').select('orden_id, cot_cotizaciones!inner(id, numero, estado, oc_numero, con_iva, deleted_at)').in('orden_id', x).is('cot_cotizaciones.deleted_at', null), ids),
    deCuenta.length ? api.from('cie_cuentas').select(SELECT_CUENTA).eq('empresa_id', e).eq('estado', 'abierta').then((r) => { if (r.error) throw r.error; return r.data; }) : [],
  ]);
  const cierreDe = new Map(lineas.map((l) => [l.orden_id, l.cie_cierres]));
  // La cotización que manda en cada orden: aceptada, enviada o borrador (en ese orden); la más nueva si hay varias
  const cotDe = new Map();
  for (const { orden_id: o, cot_cotizaciones: c } of cots) {
    const p = VIVA.indexOf(c.estado); const a = cotDe.get(o);
    if (p >= 0 && (!a || p < VIVA.indexOf(a.estado) || (c.estado === a.estado && c.numero > a.numero))) cotDe.set(o, c);
  }

  const grupos = new Map();
  for (const o of deCierre) {
    const cierre = cierreDe.get(o.id);
    const mes = cierre?.mes ?? (diaLocal(o.termino_at ?? o.entregado_at) || hoyISO()).slice(0, 7);
    // Por cliente y mes: una orden que todavía no está en el cierre abierto va con las de su mes
    const clave = `${o.tercero_id}|${mes}`; const enCurso = mes >= mesHoy; const cot = cotDe.get(o.id);
    const g = grupos.get(clave) ?? { grupo: 'cierre', clave, mes, enCurso, cliente: nombreTercero(o.terceros), titulo: `Cierre ${nombreMesLargo(mes).toLowerCase()}`, items: [], monto: 0, href: null, orden: mes };
    if (cierre) { g.href ??= ctx.ruta('cierres.cierre', { id: cierre.id }); g.cierreId ??= cierre.id; }
    // La factura del cierre va con IVA; los abonos son plata recibida y se restan de ese total (2026-12-31, Cristopher)
    const monto = Math.max(0, (cot?.con_iva === false ? o.t.neto : Math.round(o.t.neto * 1.19)) - o.t.abono);
    const [estado, texto] = avance(cot, enCurso);
    g.items.push({ orden: o, monto, estado, texto }); g.monto += monto;
    grupos.set(clave, g);
  }
  // Cuántos autos tiene el cierre completo, para decir "1 de 6 autos"
  const conCierre = [...grupos.values()].filter((g) => g.cierreId);
  if (conCierre.length) {
    const todas = await enTrozos((x) => api.from('cie_lineas').select('cierre_id, orden_id').in('cierre_id', x).eq('excluida', false), conCierre.map((g) => g.cierreId));
    for (const g of conCierre) g.deCierre = todas.filter((l) => l.cierre_id === g.cierreId).length;
  }
  for (const g of grupos.values()) {
    const n = g.items.length;
    g.sub = `${g.deCierre > n ? `${n} de ${g.deCierre}` : n} ${(g.deCierre > n ? g.deCierre : n) === 1 ? 'auto' : 'autos'}${g.deCierre > n ? ', el resto ya se facturó o cobró' : ''}`;
    g.chips = g.enCurso ? [['Mes en curso', 'chip-pend']] : Object.entries(RESUMEN).filter(([, t]) => t).map(([k, t]) => [g.items.filter((i) => i.estado === k).length, t, k]).filter(([c]) => c)
      .map(([c, t, k]) => [`${c} ${t}`, k === 'oc' ? 'chip-pend' : 'chip-prox']);
  }

  // Cuenta corriente: el saldo de la cuenta (igual que en Cuentas corrientes), con sus cotizaciones adentro
  const ubicadas = new Set();
  for (const k of cuentas) {
    const suyas = deCuenta.filter((o) => k.cie_cuenta_cotizaciones.some((c) => (c.cot_cotizaciones?.cot_grupos ?? []).some((g) => g.orden_id === o.id)));
    if (!suyas.length) continue;
    suyas.forEach((o) => ubicadas.add(o.id));
    const t = totalesCuenta(k.cie_cuenta_cotizaciones, k.cie_abonos);
    if (t.saldo <= 0) continue;
    const n = k.cie_cuenta_cotizaciones.length;
    grupos.set(`cuenta|${k.id}`, { grupo: 'cuenta', clave: `cuenta|${k.id}`, cliente: nombreTercero(k.terceros), titulo: 'Cuenta corriente', monto: t.saldo, orden: '0', href: ctx.ruta('cierres.cuenta', { id: k.id }),
      sub: `Abonado ${dinero(t.abonado)} de ${dinero(t.total)}`,
      chips: [[`${n} ${n === 1 ? 'cotización' : 'cotizaciones'}`, 'chip-pend']], items: suyas.map((o) => ({ orden: o, monto: null, texto: 'Trabajo terminado, se paga con los abonos de la cuenta' })) });
  }
  return { grupos: [...grupos.values()].sort((a, b) => a.orden.localeCompare(b.orden) || a.cliente.localeCompare(b.cliente)), sueltas: deCuenta.filter((o) => !ubicadas.has(o.id)) };
}

// Facturas sin pagar de un mismo cierre (dos o más) → una tarjeta; las demás quedan como estaban
export async function agruparFacturas(ctx, facturas, ordenDeCotizacion) {
  const ordenDe = (f) => f.orden_id ?? ordenDeCotizacion.get(f.cotizacion_id);
  const ids = [...new Set(facturas.map(ordenDe).filter(Boolean))];
  if (ids.length < 2 || !ctx.puede('cierres', 'ver')) return facturas;
  const lineas = await enTrozos((x) => ctx.api.from('cie_lineas').select('orden_id, cie_cierres!inner(id, mes, estado)').in('orden_id', x).eq('excluida', false).neq('cie_cierres.estado', 'anulado'), ids);
  const cierreDe = new Map(lineas.map((l) => [l.orden_id, l.cie_cierres]));
  const grupos = new Map(); const salida = [];
  for (const f of facturas) {
    const c = cierreDe.get(ordenDe(f));
    if (!c) { salida.push(f); continue; }
    // Las vencidas y las por vencer van en columnas distintas
    const clave = `${c.id}|${f.vencida ? 'v' : 'p'}`;
    if (!grupos.has(clave)) { const g = { grupo: 'facturas', clave, titulo: `Cierre ${nombreMesLargo(c.mes).toLowerCase()}`, facturas: [], href: ctx.ruta('cierres.cierre', { id: c.id }) }; grupos.set(clave, g); salida.push(g); }
    grupos.get(clave).facturas.push(f);
  }
  return salida.map((x) => {
    if (x.grupo !== 'facturas') return x;
    if (x.facturas.length === 1) return x.facturas[0];
    const fechas = x.facturas.map((f) => f.fecha_pago_estimada).filter(Boolean).sort();
    return { ...x, cliente: x.facturas[0].cliente_nombre, total: x.facturas.reduce((s, f) => s + Number(f.falta ?? f.total ?? 0), 0), vencida: x.facturas[0].vencida, fecha_pago_estimada: fechas[0] ?? null, s: { proximo: x.facturas.map((f) => f.s.proximo).filter(Boolean).sort()[0] ?? null } };
  });
}
