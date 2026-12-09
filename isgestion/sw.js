// Service worker de ISgestión: notificaciones push y caché del código de cada versión publicada (abajo).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => self.registration.showNotification(d.title || 'ISgestión', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, icon: (await logoEmpresa(d.empresa)) || 'core/ui/marca/icono-192.png', badge: 'core/ui/marca/insignia-96.png',
    data: { url: d.url || './', empresa: d.empresa || null },
  }))());
});

// Logo de la empresa del aviso (lo deja core/push.js en este dispositivo) como imagen incrustada: el ícono del aviso
// lo baja el navegador sin pasar por este service worker. iPhone ignora el ícono y muestra siempre el de la app.
async function logoEmpresa(empresaId) {
  try {
    if (!empresaId) return null;
    const r = await (await caches.open('isg-logos-aviso')).match(new URL(`logo-aviso/${empresaId}`, self.registration.scope).href);
    if (!r) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${r.headers.get('content-type') || 'image/png'};base64,${btoa(bin)}`;
  } catch { return null; }
}

// Tocar el aviso abre (o enfoca) la app en la pantalla del aviso
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const propia = abiertas.find((c) => c.url.startsWith(self.registration.scope));
    if (propia) { await propia.focus(); return propia.navigate(destino).catch(() => null); }
    return self.clients.openWindow(destino);
  })());
});

// ---------------------------------------------------------------- Caché del código (2026-12-09, pedido de Enzo)
// Cada versión publicada vive en su carpeta v/<commit>/ y nunca cambia (publicar/publicar.mjs): sus archivos se
// guardan en el dispositivo la primera vez y después se abren desde ahí, sin descargar (más rápido, sobre todo con
// mala señal). Una versión nueva usa otra carpeta, así que nunca queda código viejo; se guardan las 2 últimas
// (una pestaña abierta con la anterior sigue funcionando) y las demás se borran. Lo demás no pasa por aquí:
// index.html, version.json, datos de la base y archivos siempre van a la red. Bibliotecas de CDN con la versión en
// la dirección (cdnjs, jsDelivr) también se guardan. En local no hay v/<commit>/: no se guarda nada.
const VERSION_EN = /\/v\/([0-9a-f]{7,40})\//;
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\/.*\d+\.\d+/;
const GUARDAR_VERSIONES = 2;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const propia = url.origin === self.location.origin && url.pathname.startsWith(new URL(self.registration.scope).pathname);
  const v = propia ? url.pathname.match(VERSION_EN)?.[1] : null;
  if (!v && !CDN.test(req.url)) return;   // a la red, como siempre
  e.respondWith(desdeCache(req, v ? `isg-v-${v}` : 'isg-cdn'));
});

async function desdeCache(req, nombre) {
  try {
    const cache = await caches.open(nombre);
    const guardada = await cache.match(req, { ignoreVary: true });
    if (guardada) return guardada;
    const r = await fetch(req);
    // Solo respuestas completas y legibles (no opacas ni parciales); si falla, el navegador la pide normal la próxima vez
    if (r.ok && r.status === 200 && (r.type === 'basic' || r.type === 'cors')) {
      await cache.put(req, r.clone()).catch(() => null);
      if (nombre !== 'isg-cdn') limpiarVersiones(nombre);
    }
    return r;
  } catch {
    return fetch(req);
  }
}

// Deja las últimas GUARDAR_VERSIONES carpetas (por orden de creación; la recién usada va al final)
let limpiando = null;
function limpiarVersiones(actual) {
  limpiando ??= (async () => {
    const versiones = (await caches.keys()).filter((k) => k.startsWith('isg-v-'));
    const quedan = new Set([...versiones.filter((k) => k !== actual).slice(-(GUARDAR_VERSIONES - 1)), actual]);
    await Promise.all(versiones.filter((k) => !quedan.has(k)).map((k) => caches.delete(k)));
  })().finally(() => { limpiando = null; });
}
