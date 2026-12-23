// Horas que se pisan con otra empresa del grupo (Remuneraciones 016): para avisar a quien revisa el pago.
// Ej.: Ignacio es fijo en Performance (09:00–18:15) y en Innova tiene horas por trato dentro de ese horario: se
// registran igual, pero quien revisa decide si se pagan (corrige el monto del día con su motivo).
import { el } from '../../core/ui/dom.js?v=7092fa90';
import { icono } from '../../core/ui/iconos.js?v=7092fa90';
import { horas } from '../../core/ui/formato.js?v=7092fa90';

const ORIGEN = { horario: 'horario automático', turno: 'su turno', marcaje: 'marcó en la tablet', manual: 'cargado a mano', migracion: 'cargado a mano' };
const hm = (t) => String(t ?? '').slice(0, 5);

// Map 'persona|fecha' → [{ otra_empresa, entrada, salida, origen, minutos }]
export async function cargarCruces(ctx, desde, hasta) {
  const { data, error } = await ctx.api.rpc('remu_cruces', { p_empresa: ctx.empresa.id, p_desde: desde, p_hasta: hasta });
  const m = new Map();
  if (error) return m;   // sin la migración o sin permiso: sin avisos
  for (const c of data ?? []) { const k = `${c.persona_id}|${c.fecha}`; m.set(k, [...(m.get(k) ?? []), c]); }
  return m;
}

// Lo de una persona: días y minutos que se pisan
export function crucesDe(cruces, personaId) {
  const dias = [...cruces].filter(([k]) => k.startsWith(`${personaId}|`)).map(([k, v]) => ({ fecha: k.split('|')[1], lista: v }));
  return { dias, min: dias.reduce((s, d) => s + d.lista.reduce((a, c) => a + c.minutos, 0), 0) };
}

export const textoCruce = (c) => `${c.otra_empresa}: ${hm(c.entrada)}–${hm(c.salida)} (${ORIGEN[c.origen] ?? c.origen}) · se pisan ${horas(c.minutos)}`;

// Línea de aviso para un día del detalle
// estadoMonto: si el monto del día ya se corrigió (y quién) o se paga completo
export const avisoDia = (lista, estadoMonto = '') => (lista?.length ? el('div', { class: 'rd-nota rd-cruce' }, icono('alerta', { tam: 14 }),
  ` Ese día también tiene horario en ${lista.map(textoCruce).join(' · ')}. ${estadoMonto}`) : null);
