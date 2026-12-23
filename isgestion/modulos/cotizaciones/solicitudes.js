// Solicitudes de cotización desde la web (Cotizaciones 015): datos comunes de la lista, la ficha y la burbuja del menú.
import { el } from '../../core/ui/dom.js?v=06a4b4f6';

export const ESTADOS_SOL = [['nueva', 'Nueva'], ['revision', 'En revisión'], ['cotizada', 'Cotizada'], ['descartada', 'Descartada']];
export const nombreEstadoSol = Object.fromEntries(ESTADOS_SOL);
export const CHIP_SOL = { nueva: 'chip-prox', revision: 'chip-pend', cotizada: 'chip-ok', descartada: 'chip-na' };
export const codigoSol = (n) => `SC-${n}`;
export const chipSol = (estado) => el('span', { class: `chip ${CHIP_SOL[estado] ?? 'chip-na'}` }, nombreEstadoSol[estado] ?? estado);

// Burbuja del menú: solicitudes nuevas (sin revisar) de la empresa
export async function contarNuevas(api, empresaId) {
  const { count, error } = await api.from('cot_solicitudes').select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId).eq('estado', 'nueva');
  if (error) return 0;
  return count ?? 0;
}
export const avisarMenu = () => window.dispatchEvent(new Event('isg:contadores'));

// Cambiar estado (y nota). Pasar de "nueva" a otro deja quién la revisó (la base lo anota).
export async function cambiarEstado(ctx, s, estado, extra = {}) {
  const { error } = await ctx.api.from('cot_solicitudes').update({ estado, ...extra }).eq('id', s.id);
  if (error) throw new Error(error.message);
  avisarMenu();
}

// Glosa para la cotización: lo que pidió el cliente, en una línea
export const glosaSol = (s) => [s.servicio, s.detalle].filter(Boolean).join(': ').slice(0, 400);
