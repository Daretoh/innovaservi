// Líneas y montos de una factura electrónica: lo que se muestra en el formulario (emitir.js), en el borrador y lo que
// se envía al SII. Solo cálculo: recibe datos y devuelve datos, sin pantalla ni base.
import { totales, totalLinea, numeroTexto, verPatente, IVA } from './datos.js?v=1c7183aa';

// El SII no acepta rayas largas, comillas tipográficas ni otros signos fuera de Latin-1 (OpenFactura los cambiaba y avisaba)
export const textoSii = (t) => String(t ?? '').replace(/[\u2012-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...')
  .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '').replace(/\s+/g, ' ').trim();

// Vehículos de la cotización en una línea: "Ford Ranger · ABCD-12, Kia K5 · EFGH-34"
export const detalleCot = (c) => c.cot_grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' · ')).join(', ');
export const miles = (n) => Math.round(n).toLocaleString('es-CL');

// Líneas de una cotización: una por grupo (vehículo); el descuento adicional se reparte entre ellas
export function lineasCotizacion(c) {
  const t = totales(c, c.cot_grupos, c.cot_lineas);
  const grupos = c.cot_grupos.filter((g) => (t.porGrupo.get(g.id) ?? 0) > 0);
  if (!grupos.length) return [];
  let resto = t.neto;
  return grupos.map((g, i) => {
    const bruto = t.porGrupo.get(g.id);
    const monto = i === grupos.length - 1 ? resto : Math.round(bruto * (t.sub ? t.neto / t.sub : 1));
    resto -= monto;
    const nombre = [g.titulo || `Grupo ${i + 1}`, verPatente(g.patente)].filter(Boolean).join(' · ');
    return { nombre: `${nombre}${c.cot_grupos.length === 1 ? ` (cotización N° ${numeroTexto(c.numero)})` : ''}`.slice(0, 80), monto };
  });
}
// Ítems de la cotización tal cual (pedido de Enzo, 2026-11-12): cantidad, precio unitario y descuento de cada línea; con
// vehículo, cada ítem lleva su patente. El descuento adicional va aparte (descuento global de la factura).
export function itemsCotizacion(c) {
  const clave = (g) => verPatente(g.patente) || g.titulo || g.id;
  const ordenados = [...c.cot_grupos].sort((a, b) => a.orden - b.orden);
  const primero = new Map();
  ordenados.forEach((g, i) => { if (!primero.has(clave(g))) primero.set(clave(g), { i, g }); });
  const grupos = ordenados.map((g, i) => ({ g, i })).sort((a, b) => primero.get(clave(a.g)).i - primero.get(clave(b.g)).i || a.i - b.i).map((x) => x.g);
  const varios = primero.size > 1 || ordenados.some((g) => verPatente(g.patente));   // con un solo vehículo también va su patente (2026-12-07, pedido de Enzo)
  return grupos.flatMap((g) => c.cot_lineas.filter((l) => l.grupo_id === g.id && l.tipo !== 'seccion').sort((a, b) => a.orden - b.orden)
    .map((l) => ({ l, monto: totalLinea(l) })).filter(({ monto }) => monto > 0)
    .map(({ l, monto }) => {
      const grupo = varios ? verPatente(g.patente) || g.titulo || 'Vehículo' : null;
      const desc = (l.descripcion || 'Ítem').replace(/\s+/g, ' ').trim();
      // En el SII cada ítem lleva la patente al inicio (la factura no tiene grupos); en pantalla se agrupan
      return { nombre: `${grupo ? `${grupo} · ` : ''}${desc}`.slice(0, 80), desc, grupo,
        grupoTitulo: varios ? (() => { const p = primero.get(clave(g)).g; return [verPatente(p.patente), p.titulo].filter(Boolean).join(' · ') || 'Vehículo'; })() : null,
        cant: Number(l.cantidad) || 1, precio: Number(l.precio) || 0, monto };
    }));
}
export const textoLineas = (ls) => ls.map((l) => `${l.nombre} ${miles(l.monto)}`).join('\n');
// Vista previa de los ítems (no se edita: para escribir otro detalle se elige "Escribir el detalle")
export const textoItems = (ls) => ls.map((l) => `${l.nombre}  ·  ${l.cant} × ${miles(l.precio)} = ${miles(l.monto)}`).join('\n');
// "Mantención 10.000 km 120.000" → { nombre: 'Mantención 10.000 km', monto: 120000 }
export function leerLineas(texto) {
  return String(texto ?? '').split('\n').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(.*?)[\s:;|=$-]+\$?\s*(\d{1,3}(?:\.\d{3})+|\d+)\s*$/);
    return m ? { nombre: m[1].trim(), monto: Number(m[2].replace(/\./g, '')) } : { nombre: s, monto: NaN };
  });
}

// Líneas de una orden sin cotización (2026-12-04, pedido de Enzo): un ítem por servicio de la OT, con el vehículo y la OT;
// con descuento, un solo ítem por el neto con los servicios en el nombre (el SII no lleva descuentos por línea aquí)
export function lineasOrden(o) {
  const cola = [o.detalle, `OT N° ${o.numero}`].filter(Boolean).join(' · ');
  const servicios = (o.servicios ?? []).filter((s) => s.nombre);
  if (!servicios.length) return [{ nombre: `${o.detalle || 'Servicio de taller'} · OT N° ${o.numero}`.slice(0, 80), monto: o.neto }];
  const sinDescuento = servicios.reduce((t, s) => t + s.precio, 0) === o.neto;
  // Los servicios sin costo (precio 0) no van como línea: el SII y la validación del formulario piden monto mayor a 0
  const conPrecio = servicios.filter((s) => s.precio > 0);
  if (sinDescuento && conPrecio.length) return conPrecio.map((s) => ({ nombre: `${s.nombre} · ${cola}`.slice(0, 80), monto: s.precio }));
  if (!conPrecio.length) return [{ nombre: `${o.detalle || 'Servicio de taller'} · OT N° ${o.numero}`.slice(0, 80), monto: o.neto }];
  return [{ nombre: `${servicios.map((s) => s.nombre).join(' + ')} · ${cola}`.slice(0, 80), monto: o.neto }];
}

// Montos de la factura: suma de las líneas, descuento global, neto, IVA (0 si es exenta) y total
export function montosFactura(lineas, descuentoPct = 0, exenta = false) {
  const suma = lineas.reduce((s, l) => s + l.monto, 0);
  const desc = Math.round(suma * descuentoPct / 100);
  const neto = suma - desc;
  const iva = exenta ? 0 : Math.round(neto * IVA);
  return { suma, desc, neto, iva, total: neto + iva };
}
