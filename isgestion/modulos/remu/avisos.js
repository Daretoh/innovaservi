// Avisos por persona en Remuneraciones (2026-11-30, pedido de Enzo): lo que hay que revisar va en la fila de cada
// persona, no en una alerta general arriba. Salen de la misma fila calculada (calculo.js), sin consultas extra:
// - horas con entrada y sin salida (no cuentan hasta completarlas),
// - horas sin entrada (no cuentan; las que solo traen vueltas están bien),
// - días con horas que se pisan (el tiempo repetido cuenta una vez),
// - horas sin cargo ni valor hora (no suman pago).
// Cada aviso dice los días al pasar el mouse y lleva al detalle de la persona.
import { el } from '../../core/ui/dom.js?v=4ed0b47d';
import { icono } from '../../core/ui/iconos.js?v=4ed0b47d';
import { nombreDia } from '../../core/ui/formato.js?v=4ed0b47d';

const dia = (f) => `${nombreDia(f)} ${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;

// [{ clave, texto, dias: ['aaaa-mm-dd'] }]
export function avisosDe(fila) {
  const sinSalida = new Set(); const sinEntrada = new Set();
  for (const d of fila.detalle ?? []) for (const r of d.registros ?? []) {
    if (r.entrada && !r.salida) sinSalida.add(d.fecha);
    else if (!r.entrada && !r.vueltas) sinEntrada.add(d.fecha);
  }
  const out = [];
  const add = (clave, set, uno, varios) => { if (set.size) out.push({ clave, dias: [...set].sort(), texto: set.size === 1 ? uno : varios.replace('#', set.size) }); };
  add('sin-salida', sinSalida, '1 día sin salida', '# días sin salida');
  add('sin-entrada', sinEntrada, '1 día sin entrada', '# días sin entrada');
  add('se-pisan', new Set(fila.repetidos ?? []), '1 día con horas que se pisan', '# días con horas que se pisan');
  if (fila.totMin && !fila.vh) out.push({ clave: 'sin-valor', dias: [], texto: 'sin cargo ni valor hora' });
  return out;
}

// Chips para la fila (cada uno lleva al detalle de la persona)
export function chipsAvisos(fila, href, abrir = null) {
  const lista = avisosDe(fila);
  if (!lista.length) return null;
  return el('div', { class: 'remu-avisos' }, lista.map((a) => el('a', {
    class: 'remu-aviso', href, onclick: (ev) => { ev.stopPropagation(); if (abrir) { ev.preventDefault(); abrir(); } },
    title: a.dias.length ? `${a.texto}: ${a.dias.map(dia).join(', ')}. Corrígelo en Asistencia → Registro de horas.` : 'Ponle cargo o valor hora en Condiciones de pago.',
  }, icono('alerta', { tam: 12 }), ` ${a.texto}`)));
}
