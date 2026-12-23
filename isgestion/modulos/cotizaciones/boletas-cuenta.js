// Burbuja de la Bandeja (2026-12-22, pedido de Enzo): cuántas boletas de la TUU de los últimos 60 días están por ligar.
// Preguntar al SII tarda y tiene límite de consultas, así que el número se recuerda 20 minutos en el navegador; abrir
// la Bandeja o Por cobrar lo pone al día, y ligar una boleta lo borra para contar de nuevo.
import { hoyISO, sumarDias } from '../../core/ui/formato.js?v=9615797d';

const VIGENCIA = 20 * 60 * 1000;
const clave = (e) => `isg.boletas.porligar.${e}`;
const pidiendo = new Map();

export const porLigar = (todas) => (todas ?? []).filter((b) => !b.uso && !b.anulada).length;
export function recordarCuenta(empresaId, n) { try { localStorage.setItem(clave(empresaId), JSON.stringify({ t: Date.now(), n })); } catch { /* sin espacio */ } }
export function olvidarCuenta(empresaId) {
  try { localStorage.removeItem(clave(empresaId)); } catch { /* nada */ }
  window.dispatchEvent(new Event('isg:contadores'));
}
export async function contarPorLigar(ctx) {
  const e = ctx.empresa.id;
  let previo = null;
  try { previo = JSON.parse(localStorage.getItem(clave(e)) ?? 'null'); } catch { /* sin memoria */ }
  if (previo && Date.now() - previo.t < VIGENCIA) return previo.n;
  if (!pidiendo.has(e)) {
    const hoy = hoyISO();
    pidiendo.set(e, import('./vistas/boletas.js?v=9615797d').then((m) => m.pedirBoletas(ctx, sumarDias(hoy, -60), hoy)).then((r) => porLigar(r.todas))
      // Sin conexión con OpenFactura: queda el número anterior y no se insiste hasta que venza
      .catch(() => previo?.n ?? 0).then((n) => { recordarCuenta(e, n); return n; }).finally(() => pidiendo.delete(e)));
  }
  return pidiendo.get(e);
}
