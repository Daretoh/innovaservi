// Todo lo que ISgestión tiene para responder lo que pide un cliente (Acreditación 006, 2026-12-23, pedido de Enzo):
// documentos preventivos de Prevención SST, documentos de empresa, documentos de la ficha del trabajador (y de Buk) y lo
// que se entrega cada mes. Lo usan "Qué pide", los documentos de un punto y el lector de bases.
// Ítem: { id, origen, grupo, nombre, modos } · id = E:<acr_tipos> · S:<sst_documentos> · T:<slug de rrhh_tipos_doc> · M:<nombre>
// modos: 'doc' (se entrega el documento), 'trab' (lo tiene cada trabajador), 'mes' (se entrega cada mes)
import { porTipo } from '../rrhh/orden.js?v=8ba11047';
import { nombrePreventivo } from './preventivo.js?v=8ba11047';
import { REQUISITOS } from './sugeridos.js?v=8ba11047';

export const ORIGENES = ['Prevención SST', 'Empresa', 'Trabajador', 'Buk', 'Cada mes'];
export const MODOS = { doc: 'El documento', trab: 'Firmado por cada uno', mes: 'Cada mes' };
export const textoModo = (it, m) => (m === 'trab' && it.origen !== 'Prevención SST' ? 'A cada uno' : m === 'doc' && it.modos.length === 1 ? 'Lo pide' : MODOS[m]);

// docs = cargarDocumentos(ctx) · tiposRrhh = tipos de documento de RRHH (o []) · terceroId: los propios de un cliente solo salen en él
export function armarCatalogo({ docs, tiposRrhh = [], terceroId = null, mensuales = [] }) {
  const items = [];
  const pre = [...docs.preventivos.values()].filter((p) => p.activo)
    .sort((a, b) => a.carpeta.localeCompare(b.carpeta) || (a.codigo || a.titulo).localeCompare(b.codigo || b.titulo));
  for (const p of pre) items.push({ id: `S:${p.id}`, origen: 'Prevención SST', grupo: p.carpeta, nombre: nombrePreventivo(p), modos: ['doc', 'trab'] });
  // Un documento de empresa que vive en Prevención ya está arriba: no se repite
  for (const c of docs.carpetas) for (const t of docs.tipos) {
    if (t.carpeta_id !== c.id || !t.activo || (t.sst_documento_id && docs.preventivos.has(t.sst_documento_id))) continue;
    items.push({ id: `E:${t.id}`, origen: 'Empresa', grupo: c.nombre, nombre: t.nombre, modos: ['doc'] });
  }
  const propios = tiposRrhh.filter((t) => t.activo && (!t.tercero_id || t.tercero_id === terceroId));
  for (const [g, l] of porTipo(propios)) for (const t of l) items.push({ id: `T:${t.slug}`, origen: t.fuente === 'buk' ? 'Buk' : 'Trabajador', grupo: g.titulo, nombre: t.nombre, modos: ['trab'] });
  const vistos = new Set();
  for (const n of [...mensuales, ...REQUISITOS.filter((r) => r[1] === 'mensual').map((r) => r[0])]) {
    if (vistos.has(n)) continue; vistos.add(n);
    items.push({ id: `M:${n}`, origen: 'Cada mes', grupo: 'Se entrega cada mes', nombre: n, modos: ['mes'] });
  }
  return items;
}

// Un documento ligado (acr_requisito_docs o acr_req_trabajador) ↔ id del catálogo
export const idDe = (d) => (d.sst_documento_id ? `S:${d.sst_documento_id}` : d.tipo_id ? `E:${d.tipo_id}` : d.tipo_slug ? `T:${d.tipo_slug}` : null);
export const paraBase = (id) => { const v = id.slice(2); return id[0] === 'S' ? { sst: v } : id[0] === 'E' ? { tipo_id: v } : { slug: v }; };

// Documentos de un punto: los ligados y, si es antiguo, su documento de empresa (tipo_id)
export function docsDePunto(r, links, tipos = []) {
  const l = links.filter((d) => d.requisito_id === r.id);
  if (l.length || !r.tipo_id) return l;
  const t = tipos.find((x) => x.id === r.tipo_id);
  return [t?.sst_documento_id && t.preventivo && !t.preventivo.sinPermiso ? { requisito_id: r.id, sst_documento_id: t.sst_documento_id } : { requisito_id: r.id, tipo_id: r.tipo_id }];
}

const VACIAS = new Set(['registro', 'capacitacion', 'trabajo', 'trabajos', 'seguro', 'segura', 'acorde', 'sobre', 'para', 'procedimiento', 'uso']);
export const normal = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const palabras = (t) => normal(t).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !VACIAS.has(w)).map((w) => w.replace(/s$/, ''));

// ¿Lo firmado corresponde a este documento preventivo? Mismo código, o mismo nombre: los PTS se renumeraron en noviembre y
// un registro de capacitación (RC) nombra los documentos que se explicaron, separados por coma o punto medio.
export function firmadoPreventivo(p, firmados = []) {
  const clave = palabras(p.titulo);
  return firmados.find((f) => p.codigo && (f.codigo === p.codigo || new RegExp(`(^|[^A-Z0-9-])${p.codigo.replace(/[^A-Z0-9-]/gi, '')}($|[^0-9])`).test(f.titulo ?? '')))
    ?? (clave.length ? firmados.find((f) => String(f.titulo ?? '').split(/\s·\s|,\s/).some((s) => { const w = new Set(palabras(s)); return clave.every((k) => w.has(k)); })) : null) ?? null;
}
