// Service worker del link de la cuadrilla (/checklist/): deja la página disponible sin señal (centros de cultivo).
// Red primero: con señal todo se baja fresco (como el resto de ISgestión) y se guarda una copia; sin señal se usa
// esa copia. Solo guarda la página y sus archivos (mismo sitio y fuentes); los datos de la faena y la cola de lo
// marcado y fotografiado los guarda la página (checklist/cola.js). Su alcance es solo /checklist/.
const CACHE = 'isg-checklist-v1';
const BASE = [
  './', 'checklist.js', 'checklist.css', 'cola.js',
  '../ficha/ficha.css', '../core/ui/estilos.css', '../core/ui/dom.js', '../core/ui/iconos.js', '../core/ui/camara.js',
  '../core/imagenes.js', '../core/config/tenants.json', '../core/ui/marca/favicon.svg',
];
const FUENTES = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // Uno por uno: si falta un archivo, el resto igual queda guardado
    await Promise.all(BASE.map((u) => c.add(new Request(u, { cache: 'no-cache' })).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('isg-checklist-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const propio = url.origin === self.location.origin;
  if (!propio && !FUENTES.test(req.url)) return;   // la función de Supabase y las fotos firmadas van directo
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    // La página con ?t=… se guarda sin el token (es la misma para todos los links)
    const clave = req.mode === 'navigate' ? new URL('./', self.registration.scope).href : req;
    try {
      const r = await fetch(req, propio ? { cache: 'no-cache' } : undefined);
      if (r.ok || r.type === 'opaque') c.put(clave, r.clone()).catch(() => null);
      return r;
    } catch (err) {
      const guardada = await c.match(clave, { ignoreSearch: true });
      if (guardada) return guardada;
      throw err;
    }
  })());
});
