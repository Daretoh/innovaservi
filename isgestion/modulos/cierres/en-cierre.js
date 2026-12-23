// Para Taller: en qué cierre mensual está cada orden (2026-12-01, pedido de Enzo: ver en el historial del cliente y del
// vehículo si una orden ya va en un cierre emitido o en uno pendiente). Sin permiso de ver Cierres devuelve null.
import { el } from '../../core/ui/dom.js?v=9615797d';
import { nombreMesLargo } from './datos.js?v=9615797d';

// Map orden_id → { id, mes, estado } (sin los cierres anulados ni las líneas excluidas)
export async function cierresDeOrdenes(ctx, ids = null) {
  if (!ctx.puede('cierres', 'ver')) return null;
  let q = ctx.api.from('cie_lineas').select('orden_id, cie_cierres!inner(id, mes, estado)')
    .eq('empresa_id', ctx.empresa.id).eq('excluida', false).not('orden_id', 'is', null).neq('cie_cierres.estado', 'anulado');
  if (ids) { if (!ids.length) return new Map(); q = q.in('orden_id', ids); }
  const { data, error } = await q;
  if (error) { console.warn('cierres de órdenes', error.message); return null; }
  return new Map(data.map((l) => [l.orden_id, l.cie_cierres]));
}

// Chip con enlace al cierre: "Octubre 2026 · emitido" o "Noviembre 2026 · pendiente"; sin cierre, un guion
export function chipCierre(ctx, c) {
  if (!c) return el('span', { class: 'texto-suave' }, '—');
  const pendiente = c.estado === 'borrador';
  return el('a', { href: ctx.ruta('cierres.cierre', { id: c.id }), class: `chip ${pendiente ? 'chip-pend' : 'chip-ok'}`, title: pendiente ? 'El cierre aún no se emite' : 'Ya se emitió el cierre' },
    `${nombreMesLargo(c.mes)} · ${pendiente ? 'pendiente' : 'emitido'}`);
}
