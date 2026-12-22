// Avance por trabajo de una orden del taller (2026-12-09, pedido de Enzo): qué está listo y qué falta, según las tareas
// marcadas en la orden (tal_ordenes.tareas = [{ t, ok }]). Lo usan la cotización (líneas en verde y "x de y listos") y la
// cuenta corriente (Resumen con abonos, saldo y avance de cada vehículo).
import { normalizar } from '../../core/ui/combo.js?v=1c7183aa';

// "Focos delanteros × 2" y "Focos delanteros" son el mismo trabajo
const clave = (t) => normalizar(t).replace(/\s*[×x]\s*\d+\s*$/, '').replace(/\s+/g, ' ').trim();
const mismo = (a, b) => a === b || (a.length >= 8 && b.length >= 8 && (a.startsWith(b) || b.startsWith(a)));

// Tareas sin repetir: una tarea cuyo texto amplía otra (p. ej. con una nota entre paréntesis) cuenta una sola vez, con el
// texto más largo, y queda lista si cualquiera de las dos está marcada.
export function tareasOrden(o) {
  const out = [];
  for (const x of o?.tareas ?? []) {
    const k = clave(x.t);
    if (!k) continue;
    const ya = out.find((y) => mismo(y.k, k));
    if (ya) { ya.ok = ya.ok || !!x.ok; if (x.t.length > ya.t.length) { ya.t = x.t; ya.k = k; } } else out.push({ t: x.t, k, ok: !!x.ok });
  }
  return out.map(({ t, ok }) => ({ t, ok }));
}

// La tarea de la orden que corresponde a una línea de la cotización o un servicio (null si no hay)
export function tareaDe(o, texto) {
  const k = clave(texto);
  if (!k) return null;
  const ts = tareasOrden(o);
  return ts.find((x) => clave(x.t) === k) ?? ts.find((x) => mismo(clave(x.t), k)) ?? null;
}

export function resumenTareas(o) {
  const ts = tareasOrden(o);
  return { listas: ts.filter((x) => x.ok), pendientes: ts.filter((x) => !x.ok), total: ts.length, secciones: seccionesDe(o, ts) };
}

// Trabajos agrupados por las secciones de la cotización (2026-12-09): o._lineas = líneas de la cotización ligada a la
// orden ({ tipo, descripcion }) en su orden. Cada trabajo va en la sección de su línea; lo que no está en la cotización
// queda en "Otros trabajos". Sin líneas, una sola sección sin título.
export function seccionesDe(o, ts = tareasOrden(o)) {
  const lineas = o?._lineas ?? [];
  if (!lineas.length) return ts.length ? [{ titulo: null, items: ts }] : [];
  const out = [{ titulo: null, items: [] }];
  const usadas = new Set();
  for (const l of lineas) {
    if (l.tipo === 'seccion') { out.push({ titulo: (l.descripcion ?? '').trim() || 'Sección', items: [] }); continue; }
    const k = clave(l.descripcion);
    if (!k) continue;
    const t = ts.find((x) => !usadas.has(x) && clave(x.t) === k) ?? ts.find((x) => !usadas.has(x) && mismo(clave(x.t), k));
    if (t) { usadas.add(t); out[out.length - 1].items.push(t); }
  }
  const resto = ts.filter((x) => !usadas.has(x));
  if (resto.length) out.push({ titulo: 'Otros trabajos', items: resto });
  return out.filter((sec) => sec.items.length);
}

// Marca o desmarca un trabajo (como lo muestra tareasOrden) en todas las tareas repetidas de la orden que lo forman.
// Devuelve el arreglo nuevo para guardar en tal_ordenes.tareas.
export function marcarTarea(o, texto, ok) {
  const k = clave(texto);
  return (o.tareas ?? []).map((x) => (mismo(clave(x.t), k) ? { ...x, ok } : x));
}
