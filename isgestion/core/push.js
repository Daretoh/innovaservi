// Notificaciones push en este dispositivo (como InnovaGestión): se piden al entrar con una franja fija hasta
// activarlas; botón con campana para ver el estado, probar o desactivar. Al cerrar sesión el dispositivo deja de
// recibir. Las envía la Edge Function "push" (db/nucleo/014_push.sql).
import { db } from './api.js?v=9615797d';
import { el } from './ui/dom.js?v=9615797d';
import { icono } from './ui/iconos.js?v=9615797d';
import { avisar } from './ui/aviso.js?v=9615797d';
import { abrirFormulario } from './ui/modal.js?v=9615797d';

export const soportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iphoneSinInstalar = () => /iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone;

async function registro() {
  return (await navigator.serviceWorker.getRegistration('./')) ?? navigator.serviceWorker.register('sw.js', { scope: './' });
}
export async function suscripcion() {
  if (!soportado()) return null;
  const r = await navigator.serviceWorker.getRegistration('./');
  return r ? r.pushManager.getSubscription() : null;
}
const aBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };

async function registrada(sub) {
  const { data, error } = await db().from('push_suscripciones').select('id').eq('endpoint', sub.endpoint).maybeSingle();
  if (error) throw new Error(error.message);
  return !!data;
}

export async function activar() {
  if (!soportado()) throw new Error(iphoneSinInstalar() ? 'En iPhone, primero instala la app: Compartir → Agregar a inicio, y ábrela desde ahí.' : 'Este navegador no admite notificaciones.');
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw new Error('Las notificaciones quedaron bloqueadas. Actívalas en los ajustes del navegador para este sitio.');
  const reg = await registro();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // La base borra un dispositivo cuando el servicio de avisos lo da por muerto (404/410), pero el navegador sigue
  // entregando esa misma suscripción: si ya no está en la base, se crea otra (si no, quedaba "activado" sin recibir).
  if (sub && !(await registrada(sub))) { await sub.unsubscribe(); sub = null; }
  if (!sub) {
    const { data, error } = await db().functions.invoke('push', { method: 'GET' });
    if (error || !data?.clave) throw new Error('No se pudo obtener la clave de notificaciones. Intenta de nuevo.');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(data.clave) });
  }
  const j = sub.toJSON();
  // El dispositivo queda para esta cuenta (si estaba con otra, se reemplaza)
  await db().from('push_suscripciones').delete().eq('endpoint', j.endpoint);
  const { error } = await db().from('push_suscripciones').insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, agente: navigator.userAgent.slice(0, 200) });
  if (error && error.code !== '23505') throw new Error(error.message);
  if (error) {   // el endpoint es de otra cuenta en este navegador: se crea uno nuevo
    await sub.unsubscribe();
    return activar();
  }
  return true;
}

// Logo de la empresa para el ícono de los avisos push (Android, Windows, Mac con Chrome/Edge; iPhone lo ignora y
// siempre muestra el ícono de la app instalada). Los logos están en un bucket privado y una URL firmada vencería antes
// del aviso, así que la app, con sesión, deja en este dispositivo una copia cuadrada (192 px, fondo blanco) en
// Cache Storage; sw.js la busca por empresa_id al llegar el aviso. Solo la marca, nada privado.
const CACHE_LOGOS = 'isg-logos-aviso';
const claveLogo = (empresaId) => new URL(`logo-aviso/${empresaId}`, location.href).href;
export async function guardarLogoAviso(empresaId, logoDataUrl, ruta) {
  try {
    if (!empresaId || !('caches' in window)) return;
    const cache = await caches.open(CACHE_LOGOS);
    if (!logoDataUrl) { await cache.delete(claveLogo(empresaId)); return; }
    const previo = await cache.match(claveLogo(empresaId));
    if (previo && previo.headers.get('x-ruta') === String(ruta)) return;   // ya está el mismo logo
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = logoDataUrl; });
    const L = 192, margen = 16, w = img.naturalWidth || L, h = img.naturalHeight || L;
    const k = Math.min((L - 2 * margen) / w, (L - 2 * margen) / h);
    const lienzo = Object.assign(document.createElement('canvas'), { width: L, height: L });
    const g = lienzo.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, L, L);
    g.drawImage(img, (L - w * k) / 2, (L - h * k) / 2, w * k, h * k);
    const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/png'));
    if (blob) await cache.put(claveLogo(empresaId), new Response(blob, { headers: { 'content-type': 'image/png', 'x-ruta': String(ruta) } }));
  } catch { /* sin logo: el aviso usa el ícono de ISgestión */ }
}

export async function desactivar() {
  try {
    const sub = await suscripcion();
    if (!sub) return;
    await db().from('push_suscripciones').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  } catch { /* al salir no se frena por esto */ }
}

// Envía un aviso de prueba y espera su resultado: 'ok', el código de error, o null si no hubo respuesta en 12 s
export async function probar(usuarioId, empresaId) {
  const { data, error } = await db().from('push_salida').insert({ user_id: usuarioId, empresa_id: empresaId, titulo: 'Notificación de prueba', cuerpo: 'Si ves esto, las notificaciones funcionan en este dispositivo.', url: './', etiqueta: 'prueba' }).select('id').single();
  if (error) throw new Error(error.message);
  for (let i = 0; i < 12; i += 1) {
    await new Promise((ok) => setTimeout(ok, 1000));
    const { data: f } = await db().from('push_salida').select('resultado').eq('id', data.id).maybeSingle();
    if (f?.resultado) return f.resultado;
  }
  return null;
}

// ¿Este dispositivo recibe? (permiso dado y suscripción guardada para esta cuenta)
export async function activas() {
  if (!soportado() || Notification.permission !== 'granted') return false;
  const sub = await suscripcion();
  if (!sub) return false;
  return registrada(sub).catch(() => false);
}

// Activa y comprueba con un aviso de prueba que sale de verdad. Devuelve true si salió y false si no se alcanzó a saber.
// Si el servicio de avisos rechaza la suscripción recién creada (pasa al desactivar y activar seguido), se crea otra.
export async function activarYProbar(usuarioId, empresaId) {
  for (let intento = 0; intento < 3; intento += 1) {
    await activar();
    const r = await probar(usuarioId, empresaId);
    if (r === null) return false;
    if (await activas()) { if (r.includes('ok')) return true; break; }   // con varios dispositivos viene "ok,410"
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error('El servicio de avisos no aceptó este dispositivo. Intenta de nuevo en unos minutos.');
}

// Tarjeta para activarlas (si el navegador las admite y no están bloqueadas). Al activar se manda un aviso de prueba, para
// que la persona vea que sí llegan. "Ahora no" la esconde 3 días en este navegador; la campana queda siempre.
const CLAVE_NO = 'isg.push.ahora-no';
const DIAS_NO = 3;
const pospuesta = () => { try { return Date.now() - Number(localStorage.getItem(CLAVE_NO) ?? 0) < DIAS_NO * 864e5; } catch { return false; } };
export function franja(usuarioId, empresaId) {
  const nodo = el('div', { class: 'franja-push', role: 'region', 'aria-label': 'Activar avisos', hidden: true });
  (async () => {
    const iphone = iphoneSinInstalar();
    if (pospuesta() || (!soportado() && !iphone)) return;
    if (soportado() && (Notification.permission === 'denied' || await activas())) return;
    const detalle = el('span', {}, iphone ? 'Para recibirlos en el iPhone, instala la app: Compartir y luego Agregar a inicio.'
      : 'Te llegan aunque la app esté cerrada, cuando haya algo que revisar.');
    const cerrar = () => { nodo.hidden = true; try { localStorage.setItem(CLAVE_NO, String(Date.now())); } catch { /* sin almacenamiento */ } };
    const no = el('button', { type: 'button', class: 'boton boton-secundario', onclick: cerrar }, iphone ? 'Entendido' : 'Ahora no');
    const si = iphone ? null : el('button', { type: 'button', class: 'boton boton-primario' }, 'Activar');
    si?.addEventListener('click', async () => {
      si.disabled = true; no.disabled = true; si.textContent = 'Activando…';
      try {
        const llego = await activarYProbar(usuarioId, empresaId());
        nodo.hidden = true;
        avisar(llego ? 'Avisos activados. Te enviamos uno de prueba: el primero puede tardar hasta un minuto.' : 'Avisos activados. La prueba puede tardar un poco en llegar.');
      } catch (e) {
        // Dijo que no en la ventana del navegador: "Activar" ya no sirve, se explica cómo hacerlo
        if (Notification.permission === 'denied') { detalle.textContent = 'Quedaron bloqueados. Para activarlos, toca el ícono junto a la dirección de la página y permite las notificaciones.'; si.remove(); no.textContent = 'Entendido'; no.disabled = false; return; }
        avisar(e.message, 'error'); si.textContent = 'Activar'; si.disabled = false; no.disabled = false;
      }
    });
    nodo.replaceChildren(...[el('span', { class: 'franja-push-ic' }, icono('campana', { tam: 22 })),
      el('div', { class: 'franja-push-texto' }, el('strong', {}, 'Activa los avisos'), detalle),
      el('div', { class: 'franja-push-acc' }, no, si)].filter(Boolean));
    nodo.hidden = false;
  })().catch(() => {});
  return nodo;
}

// Botón de la barra: estado, activar, probar y desactivar
export function botonNotificaciones(usuarioId, empresaId) {
  const b = el('button', { type: 'button', class: 'boton-icono', title: 'Notificaciones', 'aria-label': 'Notificaciones' }, icono('campana'));
  b.addEventListener('click', async () => {
    const on = await activas();
    abrirFormulario({
      titulo: 'Notificaciones',
      mensaje: on ? 'Este dispositivo recibe avisos: tareas asignadas, menciones y recordatorios, y a las 08:00 lo vencido o por vencer.\nPuedes enviarte una prueba.'
        : !soportado() ? (iphoneSinInstalar() ? 'En iPhone primero instala la app: Compartir → Agregar a inicio, y ábrela desde ahí.' : 'Este navegador no admite notificaciones.')
          : Notification.permission === 'denied' ? 'Están bloqueadas para este sitio. Actívalas en los ajustes del navegador (candado junto a la dirección).'
            : 'Este dispositivo aún no recibe avisos.',
      campos: on ? [{ id: 'accion', etiqueta: '¿Qué quieres hacer?', opciones: [['probar', 'Enviarme una prueba'], ['desactivar', 'Dejar de recibir en este dispositivo']] }] : [],
      textoGuardar: on ? 'Listo' : 'Activar',
      alGuardar: async (x) => {
        if (!on) { const llego = await activarYProbar(usuarioId, empresaId()); avisar(llego ? 'Notificaciones activadas. Te enviamos una de prueba: la primera puede tardar hasta un minuto.' : 'Notificaciones activadas. La prueba puede tardar un poco en llegar.'); document.querySelector('.franja-push')?.setAttribute('hidden', ''); return; }
        if (x.accion === 'probar') {
          const r = await probar(usuarioId, empresaId());
          if (!(await activas())) throw new Error('Este dispositivo dejó de recibir avisos. Cierra esta ventana y actívalos de nuevo.');
          if (r && !r.includes('ok')) throw new Error('La prueba no salió. Intenta de nuevo en unos minutos.');
          avisar(r ? 'Prueba enviada.' : 'Prueba enviada: puede tardar un poco en llegar.');
        }
        else { await desactivar(); avisar('Este dispositivo ya no recibe notificaciones.'); }
      },
    });
  });
  return b;
}
