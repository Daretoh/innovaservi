// Datos y reglas compartidas de Acreditación.
import { hoyISO, moverMes } from '../../core/ui/formato.js?v=8ba11047';
import { cargarPreventivos, estadoPreventivo, nombrePreventivo } from './preventivo.js?v=8ba11047';
import { docsDePunto } from './catalogo.js?v=8ba11047';

export const nombreTercero = (t) => t?.nombre_fantasia || t?.razon_social || '';
export const mesActual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const dias = (iso) => Math.round((new Date(`${iso}T12:00`) - new Date(`${hoyISO()}T12:00`)) / 86400000);

export const CHIP = {
  sin: ['chip-pend', 'Sin archivo'], ok: ['chip-ok', 'Vigente'], cargado: ['chip-ok', 'Cargado'],
  prox: ['chip-prox', 'Por vencer'], venc: ['chip-venc', 'Vencido'],
};
const PESO = { venc: 4, sin: 3, prox: 2, ok: 1, cargado: 1 };

// Estado de una versión según su tipo
export function estadoVersion(doc, tipo) {
  if (!doc) return { k: 'sin' };
  if (!tipo.vence || !doc.vence) return { k: tipo.vence ? 'ok' : 'cargado' };
  const n = dias(doc.vence);
  if (n < 0) return { k: 'venc', n };
  if (n <= tipo.dias_aviso) return { k: 'prox', n };
  return { k: 'ok', n };
}
export const textoEstado = (e) => (e.porRevision && e.k === 'prox' ? `Revisar en ${e.n} ${e.n === 1 ? 'día' : 'días'}`
  : e.porRevision && e.k === 'venc' ? `Revisión vencida hace ${-e.n} ${e.n === -1 ? 'día' : 'días'}`
    : e.porRevision && e.k === 'ok' ? 'Vigente'
      : e.k === 'prox' ? `Vence en ${e.n} ${e.n === 1 ? 'día' : 'días'}` : e.k === 'venc' ? `Venció hace ${-e.n} ${e.n === -1 ? 'día' : 'días'}` : CHIP[e.k][1]);

// Versiones vigentes de un tipo: la más reciente, o una por titular si el tipo admite varios
export function vigentes(tipo, docs) {
  const orden = [...docs].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.created_at.localeCompare(a.created_at));
  if (!tipo.multi) return orden.slice(0, 1);
  const vistos = new Set();
  return orden.filter((d) => { const k = (d.titular ?? '').trim().toLowerCase(); if (vistos.has(k)) return false; vistos.add(k); return true; });
}
// Estado del tipo: el peor de sus vigentes
export function estadoTipo(tipo, docs) {
  const v = vigentes(tipo, docs);
  if (!v.length) return { k: 'sin', vigentes: v };
  const e = v.map((d) => estadoVersion(d, tipo)).sort((a, b) => PESO[b.k] - PESO[a.k])[0];
  return { ...e, vigentes: v };
}

export async function cargarDocumentos(ctx) {
  const e = ctx.empresa.id;
  // Los preventivos se piden a la vez (si se puede ver Prevención) y se usan solo si hay tipos ligados
  // (Acreditación 006: también los usa Qué pide y los puntos de la carpeta)
  const pPrev = ctx.puede('sst', 'ver') ? cargarPreventivos(ctx).catch(() => new Map()) : null;
  const [carpetas, tipos, docs] = await Promise.all([
    ctx.api.from('acr_carpetas').select('*').eq('empresa_id', e).order('orden').order('nombre'),
    ctx.api.from('acr_tipos').select('*').eq('empresa_id', e).order('orden').order('nombre'),
    ctx.api.from('acr_documentos').select('*').eq('empresa_id', e).is('deleted_at', null),
  ]);
  for (const r of [carpetas, tipos, docs]) if (r.error) throw r.error;
  const docsDe = (id) => docs.data.filter((d) => d.tipo_id === id);
  // Acreditación 005: los ligados a un documento preventivo toman su versión y estado de Prevención (las versiones
  // subidas aquí antes de ligarlos quedan en `propios`, como historial). Sin permiso para ver Prevención se muestran
  // con lo subido aquí y la marca de que viven allá.
  const prev = pPrev ? await pPrev : new Map();
  return {
    carpetas: carpetas.data,
    preventivos: prev,
    tipos: tipos.data.map((t) => {
      const propios = docsDe(t.id);
      const p = t.sst_documento_id ? prev.get(t.sst_documento_id) : null;
      if (p) return { ...t, preventivo: p, propios, docs: p.versiones.map((v) => ({ ...v, preventivo: true })), estado: estadoPreventivo(p) };
      return { ...t, preventivo: t.sst_documento_id ? { sinPermiso: true } : null, propios, docs: propios, estado: estadoTipo(t, propios) };
    }),
  };
}

// Meses que se exigen de un requisito mensual: desde su inicio hasta el mes anterior (máx. 24)
export function mesesExigidos(req) {
  const fin = moverMes(mesActual(), -1);
  const out = [];
  for (let p = req.desde; p <= fin && out.length < 24; p = moverMes(p, 1)) out.push(p);
  return out;
}

// Documentos ligados a los puntos (acr_requisito_docs)
export async function cargarLigados(ctx) {
  const { data, error } = await ctx.api.from('acr_requisito_docs').select('*').eq('empresa_id', ctx.empresa.id).order('orden');
  if (error) throw error;
  return data;
}

// Estado de un punto único de la empresa: { k, docs: [{ nombre, est, tipo, preventivo }], de }
// Se cumple con todos sus documentos al día, o marcado a mano (la marca no tapa un documento vencido). k: ok · prox · venc · parte (algunos) · sin
export function estadoPunto(r, cumplimientos, docs, links = []) {
  const marca = cumplimientos.find((c) => c.requisito_id === r.id && c.periodo === 'unica') ?? null;
  const l = docsDePunto(r, links, docs.tipos).map((d) => {
    if (d.sst_documento_id) { const p = docs.preventivos?.get(d.sst_documento_id); return p ? { nombre: nombrePreventivo(p), est: estadoPreventivo(p), preventivo: p } : { nombre: 'Documento de Prevención SST', est: { k: 'cargado', vigentes: [] } }; }
    if (d.tipo_id) { const t = docs.tipos.find((x) => x.id === d.tipo_id); return t ? { nombre: t.nombre, est: t.estado, tipo: t } : null; }
    return d.etiqueta ? { nombre: d.etiqueta, est: { k: 'sin', vigentes: [] }, falta: true } : null;
  }).filter(Boolean);
  if (marca && (marca.estado === 'no_aplica' || !l.some((d) => d.est.k === 'venc'))) return { k: 'ok', docs: l, marca };
  if (!l.length) return { k: 'sin', docs: l, marca };
  const bien = l.filter((d) => ['ok', 'cargado', 'prox'].includes(d.est.k)).length;
  const k = bien === l.length ? (l.some((d) => d.est.k === 'prox') ? 'prox' : 'ok') : bien ? 'parte' : l.some((d) => d.est.k === 'venc') ? 'venc' : 'sin';
  return { k, docs: l, marca, bien };
}

// Cumplimiento de los requisitos de la empresa ante un mandante: { filas, pct, pendientes }. Los puntos de cada trabajador
// y los de terreno no entran aquí. extra = { docs, links } (cargarDocumentos y cargarLigados)
export function cumplimientoMandante(requisitos, cumplimientos, tipos, extra = {}) {
  let esperados = 0; let ok = 0; let pendientes = 0;
  const filas = requisitos.filter((r) => r.activo && (r.clase ?? 'empresa') === 'empresa').map((r) => {
    const de = cumplimientos.filter((c) => c.requisito_id === r.id);
    if (r.periodicidad === 'mensual') {
      const meses = mesesExigidos(r);
      const hechos = meses.filter((p) => de.some((c) => c.periodo === p)).length;
      esperados += meses.length; ok += hechos; pendientes += meses.length - hechos;
      return { r, meses, de };
    }
    // Única: con documento de empresa vigente, o marcada como subida
    const est = estadoPunto(r, de, { tipos, preventivos: extra.docs?.preventivos }, extra.links);
    const cumple = ['ok', 'prox'].includes(est.k);
    esperados += 1; ok += cumple ? 1 : 0; pendientes += cumple ? 0 : 1;
    return { r, est, de };
  });
  return { filas, pct: esperados ? Math.round((ok / esperados) * 100) : 100, pendientes };
}
