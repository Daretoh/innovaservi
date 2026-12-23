// Transiciones de la propuesta D (lienzo https://claude.ai/artifact/Th86GroeFnWPZ9QD7kRk4D, 2026-12-21, para que Enzo
// las pruebe): "la ficha nace de su tarjeta". Al tocar una tarjeta o fila que abre una ficha, una hoja con el color de la
// tarjeta crece desde ella hasta ocupar el contenido; cuando llega la ficha, la hoja se desvanece encima. Así se ve de
// dónde salió. Sin animación con "reducir movimiento". Solo variables del tema.
//
//   seguirToques(contenedor)     anota la tarjeta tocada (una vez, al armar la app)
//   crecerDesdeTarjeta(destino)  si se tocó una tarjeta hace un instante, la hace crecer; devuelve { listo() } o null

const TARJETA = '.ficha, .tarjeta, [class*="tarjeta"], [class*="-card"], .tabla tbody tr, .tal-orden, li';
const NO = '.pestana, .volver, .om-volver, .menu, .barra-movil, .pestanas';
let origen = null;   // { rect, radio, fondo, cuando }

export function seguirToques(contenedor) {
  contenedor.addEventListener('click', (ev) => {
    if (ev.target.closest?.(NO)) return;
    const caja = ev.target.closest?.(TARJETA) ?? ev.target.closest?.('a[href^="#/"]');
    if (!caja || caja === contenedor || !contenedor.contains(caja)) return;
    const r = caja.getBoundingClientRect();
    if (r.width < 60 || r.height < 24) return;
    origen = { rect: r, radio: getComputedStyle(caja).borderRadius || '14px', cuando: performance.now() };
  }, true);
}

export function crecerDesdeTarjeta(destino) {
  const o = origen; origen = null;
  if (!o || performance.now() - o.cuando > 900 || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const d = destino.getBoundingClientRect();
  const arriba = Math.max(d.top, 0);
  const fin = { left: d.left, top: arriba, width: d.width, height: Math.max(innerHeight - arriba, 200) };
  const hoja = document.createElement('div');
  hoja.className = 'transicion-hoja';
  Object.assign(hoja.style, { left: `${fin.left}px`, top: `${fin.top}px`, width: `${fin.width}px`, height: `${fin.height}px` });
  document.body.append(hoja);
  const desde = `translate(${o.rect.left - fin.left}px, ${o.rect.top - fin.top}px) scale(${o.rect.width / fin.width}, ${o.rect.height / fin.height})`;
  const crecer = hoja.animate([
    { transform: desde, borderRadius: o.radio, opacity: 1 },
    { transform: 'none', borderRadius: '18px', opacity: 1 },
  ], { duration: 340, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' });
  let hecho = false;
  const listo = async () => {
    if (hecho) return; hecho = true;
    try { await crecer.finished; } catch { /* cancelada */ }
    const salir = hoja.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    salir.finished.finally(() => hoja.remove());
  };
  setTimeout(listo, 4000);   // por si la ficha no llega nunca
  return { listo };
}
