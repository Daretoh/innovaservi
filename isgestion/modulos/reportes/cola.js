// Fotos del parte guardadas en el teléfono (2026-12-01; desde el 2026-12-09, pedido de Enzo tras probarlo en terreno:
// "si no hay internet se borran todas las fotos que se sacaron"). Cada foto se guarda primero en el teléfono (IndexedDB)
// y recién después se sube desde aquí: si se corta la señal, se cierra la app o se apaga el teléfono, la foto sigue
// guardada y se sube sola al volver la señal (evento online, al abrir Reportes y cada 30 s).
// Solo fotos: un video pesa demasiado para guardarlo en el teléfono. Mismo camino que la subida normal: subirArchivo +
// rep_media, con la sesión y los permisos de quien la sacó (la RLS decide como siempre).
import { subirArchivo, eliminarArchivo } from '../../core/adjuntos.js?v=8ba11047';

const DB = 'isg-reportes';
let abierta = null;
let api = null;
let enviando = null;
const oyentes = new Set();
// Avance de la subida en curso (lo muestra el parte): hechas de total
export const avance = { activo: false, hechas: 0, total: 0 };

function base() {
  abierta ??= new Promise((ok, mal) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fotos', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { abierta = null; mal(r.error); };
  });
  return abierta;
}
async function op(modo, fn) {
  const db = await base();
  return new Promise((ok, mal) => {
    const tx = db.transaction('fotos', modo);
    const r = fn(tx.objectStore('fotos'));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = () => mal(tx.error);
  });
}

// Sin conexión: el navegador lo sabe o la subida falló por red (no por un rechazo de la base)
export const esSinSenal = (e) => !navigator.onLine || e instanceof TypeError || /failed to fetch|network|load failed|sin conexi/i.test(String(e?.message ?? ''));

export async function guardarFoto({ empresaId, parteId, archivo, fila }) {
  await op('readwrite', (s) => s.put({ id: crypto.randomUUID(), empresaId, parteId, blob: archivo, nombre: archivo.name, fila, creado: Date.now() }));
  avisarCambio();
}

export async function fotosPendientes(parteId) {
  const todas = (await op('readonly', (s) => s.getAll()).catch(() => [])) ?? [];
  return todas.filter((x) => !parteId || x.parteId === parteId).sort((a, b) => a.creado - b.creado);
}

// Quitar del teléfono una foto que la base rechazó (por ejemplo, el parte ya está confirmado)
export async function descartarFoto(id) { await op('readwrite', (s) => s.delete(id)); avisarCambio(); }

export const alCambiar = (fn) => { oyentes.add(fn); return () => oyentes.delete(fn); };
function avisarCambio() { for (const fn of oyentes) { try { fn(); } catch { /* vista ya cerrada */ } } }

// Sube lo pendiente de la empresa abierta, en orden, incluidas las fotos que se guarden mientras sube. Se detiene al
// perder la señal; lo que la base rechaza se deja guardado y se informa (no se pierde una foto de terreno sin que
// alguien la vea). Las rechazadas quedan marcadas y no se reintentan solas (antes se subían y borraban cada 30 s sin
// fin, agente 2026-12-01): solo con "Subir ahora" (reintentar). Devuelve { subidas, errores, sinSenal }.
export function sincronizar(apiActual, empresaId, { reintentar = false } = {}) {
  if (apiActual) api = apiActual;
  if (!api || enviando) return enviando;
  enviando = (async () => {
    let subidas = 0; let sinSenal = false; const errores = []; const saltar = new Set();
    const siguientes = async () => (await fotosPendientes()).filter((x) => (!empresaId || x.empresaId === empresaId) && !saltar.has(x.id) && (reintentar || !x.rechazada));
    let lista = await siguientes();
    Object.assign(avance, { activo: lista.length > 0, hechas: 0, total: lista.length });
    avisarCambio();
    while (lista.length) {
      const x = lista[0];
      let ruta = null;
      try {
        ({ ruta } = await subirArchivo(api, { empresaId: x.empresaId, modulo: 'reportes', archivo: new File([x.blob], x.nombre, { type: x.blob.type || 'image/jpeg' }), tabla: 'rep_partes', registroId: x.parteId }));
        const { error } = await api.from('rep_media').insert({ ...x.fila, parte_id: x.parteId, empresa_id: x.empresaId, ruta, tamano: x.blob.size });
        if (error) throw Object.assign(new Error(error.message), { rechazo: true });
        await op('readwrite', (s) => s.delete(x.id));
        subidas += 1;
      } catch (e) {
        if (ruta) await eliminarArchivo(api, ruta).catch(() => {});
        if (!e.rechazo && esSinSenal(e)) { sinSenal = true; break; }
        if (e.rechazo) await op('readwrite', (s) => s.put({ ...x, rechazada: true, error: e.message })).catch(() => {});
        errores.push(e.message); saltar.add(x.id);
      }
      lista = await siguientes();
      Object.assign(avance, { hechas: subidas + errores.length, total: subidas + errores.length + lista.length });
      avisarCambio();
    }
    return { subidas, errores, sinSenal };
  })().finally(() => { enviando = null; avance.activo = false; avisarCambio(); });
  return enviando;
}

// Reintentos aunque se cambie de pantalla
addEventListener('online', () => sincronizar());
setInterval(() => { if (navigator.onLine) fotosPendientes().then((l) => { if (l.some((x) => !x.rechazada)) sincronizar(); }); }, 30_000);
