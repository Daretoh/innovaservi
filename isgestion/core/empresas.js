// Empresas del usuario y la empresa activa (se recuerda la última usada).
import { db } from './api.js?v=7092fa90';

const CLAVE = 'isg.empresa';

export async function cargarEmpresas() {
  const { data, error } = await db()
    .from('empresas')
    .select('id, rut, razon_social, nombre_fantasia, giro, direccion, telefono, email, web, color, logo_url, config')
    .order('razon_social');
  if (error) throw error;
  return data;
}

export async function cargarModulosEmpresa(empresaId) {
  const { data, error } = await db()
    .from('empresa_modulos')
    .select('*')
    .eq('empresa_id', empresaId)
    .eq('activo', true);
  if (error) throw error;
  // Config de cada módulo activo; en .ocultas, las pantallas que el equipo ocultó para esta empresa (Consola)
  const mapa = new Map(data.map((m) => [m.modulo_id, m.config]));
  mapa.ocultas = new Set(data.flatMap((m) => m.pantallas_ocultas ?? []));
  // Pantallas que en esta empresa ve solo el equipo de ISgestión (RRHH 008): para los demás, ocultas
  const deEquipo = data.flatMap((m) => m.pantallas_equipo ?? []);
  if (deEquipo.length) {
    const { data: equipo } = await db().rpc('es_equipo');
    if (!equipo) deEquipo.forEach((x) => mapa.ocultas.add(x));
  }
  return mapa;
}

// La empresa se recuerda en la pestaña (sessionStorage: sobrevive a recargar y a "Actualizar") y en el navegador
// (localStorage: la que abre una pestaña o ventana nueva). Antes solo en el navegador: con la app abierta en dos
// pestañas o ventanas, una en cada empresa, al recargar una tomaba la empresa elegida en la otra (2026-12-09, Jorge).
export function empresaGuardada() {
  try { return sessionStorage.getItem(CLAVE) ?? localStorage.getItem(CLAVE); } catch { return null; }
}

export function elegirEmpresa(empresas) {
  const guardada = empresaGuardada();
  return empresas.find((e) => e.id === guardada) ?? empresas[0];
}

export function recordarEmpresa(id) {
  try { sessionStorage.setItem(CLAVE, id); } catch { /* sin almacenamiento */ }
  try { localStorage.setItem(CLAVE, id); } catch { /* sin almacenamiento */ }
}

export function nombreEmpresa(e) {
  return e.nombre_fantasia || e.razon_social;
}
