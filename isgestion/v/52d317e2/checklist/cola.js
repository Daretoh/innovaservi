// Cola sin conexión del link de la cuadrilla (2026-12-01, pedido de Enzo: terreno sin señal).
// Lo que se marca o fotografía sin señal queda en el teléfono (IndexedDB) y se envía solo, en orden, cuando vuelve.
// Cada envío lleva un id propio (cid): si se corta a mitad y se reintenta, la función no lo repite.
// También guarda la última vista de la faena para abrir el link sin señal.

const DB = 'isg-checklist';
let abierta = null;

function base() {
  abierta ??= new Promise((ok, mal) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('cola')) db.createObjectStore('cola', { keyPath: 'cid' });
      if (!db.objectStoreNames.contains('vista')) db.createObjectStore('vista');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { abierta = null; mal(r.error); };
  });
  return abierta;
}

async function op(almacen, modo, fn) {
  const db = await base();
  return new Promise((ok, mal) => {
    const tx = db.transaction(almacen, modo);
    const r = fn(tx.objectStore(almacen));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = () => mal(tx.error);
    tx.onabort = () => mal(tx.error);
  });
}

export const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

// Pendientes del link, en el orden en que se hicieron
export async function pendientes(token) {
  const todos = await op('cola', 'readonly', (s) => s.getAll());
  return (todos ?? []).filter((x) => x.token === token).sort((a, b) => a.creado - b.creado);
}
export const encolar = (x) => op('cola', 'readwrite', (s) => s.put({ cid: nuevoId(), creado: Date.now(), ...x }));
export const quitar = (cid) => op('cola', 'readwrite', (s) => s.delete(cid));

// Última vista de la faena (sin las direcciones firmadas de las fotos, que vencen a los 10 minutos)
export const guardarVista = (token, d) => op('vista', 'readwrite', (s) => s.put({ d, cuando: Date.now() }, token)).catch(() => null);
export const leerVista = (token) => op('vista', 'readonly', (s) => s.get(token)).catch(() => null);

// Lo pendiente aplicado sobre la vista: marcas al día y fotos por subir aparte
export function conPendientes(d, cola) {
  const marca = new Map();
  for (const x of cola) if (x.tipo === 'marcar') for (const id of x.ids) marca.set(id, x.cargado);
  return {
    ...d,
    items: d.items.map((i) => (marca.has(i.id) ? { ...i, cargado: marca.get(i.id), pendiente: true, persona: i.persona } : i)),
    fotosPendientes: cola.filter((x) => x.tipo === 'foto'),
    reportePendiente: cola.filter((x) => x.tipo === 'reporte'),
  };
}

// Error de red (sin señal o se cortó) frente a un rechazo de la función (link vencido, máximo de fotos…)
export class SinSenal extends Error {}
