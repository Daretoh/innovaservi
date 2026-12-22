// El OK de ISgestión (manual de marca §7): el check naranja se dibuja donde se confirmó algo y, si la persona lo activó,
// suena el "clic" (el mismo del video del logo, sintetizado con Web Audio: no descarga nada).
// Solo en acciones explícitas que cierran algo (guardar una ventana, firmar, dar un VB, confirmar un pago, emitir);
// nunca en guardados automáticos ni en cada fila de una carga: si todo suena, nada significa.
//   ok(boton)          → el botón muestra el check ~650 ms y vuelve a su texto (devuelve una promesa)
//   okGrande(texto)    → check grande al centro (firmar/ y marcaje)
//   sonidoEncendido(), alternarSonido(), botonSonido()
import { el } from './dom.js?v=a871fc9a';
import { icono } from './iconos.js?v=a871fc9a';

const CLAVE = 'isg.sonido';   // 'encendido' | 'apagado' (por omisión apagado)
export const sonidoEncendido = () => { try { return localStorage.getItem(CLAVE) === 'encendido'; } catch { return false; } };
export function alternarSonido() {
  const sig = sonidoEncendido() ? 'apagado' : 'encendido';
  try { localStorage.setItem(CLAVE, sig); } catch { /* sin almacenamiento */ }
  if (sig === 'encendido') clic(true);
  return sig === 'encendido';
}

// Check como SVG que se dibuja (trazo animado en core/ui/estilos.css, .ok-check)
export function checkSvg() {
  const t = document.createElement('template');
  t.innerHTML = '<svg class="ok-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  return t.content.firstElementChild;
}

let audio = null;
// Clic del OK: toque cuadrado de 2200 Hz (30 ms) + tono que sube de 1100 a 1760 Hz y se apaga en 0,2 s
export function clic(forzar = false) {
  if (!forzar && !sonidoEncendido()) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime + 0.01;
    const salida = audio.createGain(); salida.gain.value = 0.6; salida.connect(audio.destination);
    const toque = audio.createOscillator(); toque.type = 'square'; toque.frequency.value = 2200;
    const gt = audio.createGain(); gt.gain.setValueAtTime(0, t); gt.gain.linearRampToValueAtTime(0.05, t + 0.008); gt.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    toque.connect(gt).connect(salida); toque.start(t); toque.stop(t + 0.04);
    const tono = audio.createOscillator(); tono.type = 'sine';
    tono.frequency.setValueAtTime(1100, t + 0.02); tono.frequency.exponentialRampToValueAtTime(1760, t + 0.09);
    const g = audio.createGain(); g.gain.setValueAtTime(0, t + 0.02); g.gain.linearRampToValueAtTime(0.2, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    tono.connect(g).connect(salida); tono.start(t + 0.02); tono.stop(t + 0.22);
  } catch { /* sin audio: solo el check */ }
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// El botón que se apretó se vuelve el check un momento. Si el botón desaparece (ventana que se cierra), basta con el clic.
export async function ok(boton, { ms = 650 } = {}) {
  clic();
  if (!boton?.isConnected) return;
  boton.classList.remove('cargando');
  const c = checkSvg();
  // Propuesta D (2026-12-21): el botón principal se encoge a un círculo verde con el check
  const ancho = boton.offsetWidth; const alto = boton.offsetHeight;
  const encoger = boton.classList.contains('boton-primario') && ancho > alto * 1.4 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (encoger) { boton.style.width = `${ancho}px`; boton.offsetWidth; boton.classList.add('ok-circulo-boton'); boton.style.width = `${alto}px`; }
  boton.append(c); boton.classList.add('ok-listo');
  await espera(encoger ? Math.max(ms, 800) : ms);
  c.remove(); boton.classList.remove('ok-listo', 'ok-circulo-boton'); boton.style.width = '';
}

// Check grande al centro de la pantalla: solo para momentos únicos (firmar un documento, marcar en la tablet)
export async function okGrande(texto = 'Listo', { ms = 1400 } = {}) {
  clic();
  const capa = el('div', { class: 'ok-grande', role: 'status' }, el('div', {}, el('span', { class: 'ok-circulo' }, checkSvg()), texto));
  document.body.append(capa);
  await espera(ms);
  capa.classList.add('saliendo');
  await espera(200);
  capa.remove();
}

// Interruptor del sonido para la barra (junto al modo claro/oscuro)
export function botonSonido(clase = 'boton-icono solo-escritorio') {
  const b = el('button', { type: 'button', class: clase });
  const pintar = () => {
    const on = sonidoEncendido();
    b.title = on ? 'Sonido del OK: encendido (toca para apagar)' : 'Sonido del OK: apagado (toca para encender)';
    b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(on));
    b.replaceChildren(icono(on ? 'volumen' : 'silencio'));
  };
  b.addEventListener('click', () => { alternarSonido(); pintar(); });
  pintar();
  return b;
}
