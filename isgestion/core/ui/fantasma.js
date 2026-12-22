// Tarjetas fantasma (skeleton) mientras carga una pantalla o un bloque (2026-12-21, pedido de Enzo): en vez del círculo
// que gira, la forma de lo que viene (título, pestañas, filas, tarjetas o ficha) en gris suave con un brillo que la recorre.
// Solo variables del tema (claro, oscuro y cada empresa); sin brillo con "reducir movimiento". Aparece tras 180 ms, así las
// cargas rápidas no parpadean (estilos en core/ui/estilos.css, .fantasma*).
//
//   fantasmaVista(tipo, { pestanas })   pantalla completa: 'tabla' | 'tarjetas' | 'ficha' | 'calendario'
//   fantasmaBloque(tipo, n)             dentro de un bloque que se llena después: 'filas' | 'tarjetas' | 'cifras'
import { el } from './dom.js?v=38615376';

const barra = (ancho, clase = '') => el('span', { class: `fantasma-barra ${clase}`, style: `width:${ancho}` });
// Anchos que varían un poco, para que no se vea como un patrón repetido
const ANCHOS = ['72%', '58%', '84%', '64%', '78%', '52%', '68%', '80%'];

function filas(n) {
  return el('div', { class: 'fantasma-filas' }, Array.from({ length: n }, (_, i) => el('div', { class: 'fantasma-fila' },
    el('span', { class: 'fantasma-circulo' }),
    el('div', { class: 'fantasma-textos' }, barra(ANCHOS[i % ANCHOS.length]), barra(ANCHOS[(i + 3) % ANCHOS.length], 'chica')),
    barra('64px', 'chica fantasma-fin'))));
}

function tarjetas(n) {
  return el('div', { class: 'fantasma-tarjetas' }, Array.from({ length: n }, (_, i) => el('div', { class: 'fantasma-tarjeta' },
    el('div', { class: 'fantasma-cab' }, el('span', { class: 'fantasma-circulo' }), el('div', { class: 'fantasma-textos' }, barra(ANCHOS[i % ANCHOS.length]), barra('40%', 'chica'))),
    barra('92%', 'chica'), barra(ANCHOS[(i + 2) % ANCHOS.length], 'chica'),
    el('div', { class: 'fantasma-pie' }, barra('70px', 'pastilla'), barra('54px', 'pastilla')))));
}

function cifras(n) {
  return el('div', { class: 'fantasma-cifras' }, Array.from({ length: n }, () => el('div', { class: 'fantasma-cifra' }, barra('45%', 'grande'), barra('70%', 'chica'))));
}

function ficha() {
  return el('div', { class: 'fantasma-ficha' },
    el('div', { class: 'fantasma-tarjeta fantasma-ficha-cab' }, el('span', { class: 'fantasma-circulo grande' }),
      el('div', { class: 'fantasma-textos' }, barra('55%', 'grande'), barra('35%', 'chica'))),
    ...[0, 1].map((k) => el('div', { class: 'fantasma-tarjeta' }, barra('30%'),
      el('div', { class: 'fantasma-datos' }, Array.from({ length: 6 }, (_, i) => el('div', {}, barra('40%', 'chica'), barra(ANCHOS[(i + k) % ANCHOS.length])))))));
}

function calendario() {
  return el('div', { class: 'fantasma-tarjeta fantasma-calendario' },
    el('div', { class: 'fantasma-cal' }, Array.from({ length: 35 }, (_, i) => el('div', { class: 'fantasma-dia' }, barra('22px', 'chica'), i % 3 ? null : barra('70%', 'chica')))));
}

export function fantasmaVista(tipo = 'tabla', { pestanas = 0 } = {}) {
  const cuerpo = tipo === 'tarjetas' ? tarjetas(4) : tipo === 'ficha' ? ficha() : tipo === 'calendario' ? calendario()
    : el('div', { class: 'fantasma-tarjeta fantasma-tabla' }, filas(7));
  return el('div', { class: 'fantasma fantasma-vista', 'aria-busy': 'true', 'aria-label': 'Cargando' },
    el('div', { class: 'fantasma-titulo' }, barra('38%', 'titulo'), barra('110px', 'boton')),
    pestanas > 1 ? el('div', { class: 'fantasma-pestanas' }, Array.from({ length: Math.min(pestanas, 4) }, () => barra('86px', 'pastilla'))) : null,
    tipo === 'ficha' || tipo === 'calendario' ? null : barra('100%', 'buscar'),
    cuerpo);
}

export function fantasmaBloque(tipo = 'filas', n = 3) {
  return el('div', { class: 'fantasma fantasma-bloque', 'aria-busy': 'true', 'aria-label': 'Cargando' },
    tipo === 'tarjetas' ? tarjetas(n) : tipo === 'cifras' ? cifras(n) : filas(n));
}
