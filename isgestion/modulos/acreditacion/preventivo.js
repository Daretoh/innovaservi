// Documentos de empresa que viven en Prevención (Acreditación 005, 2026-11-30, pedido de Enzo): lo que la empresa
// redacta (PTS, matrices, programa, procedimientos, capacitaciones) se edita y se versiona en Prevención SST →
// Documentos preventivos; aquí se muestra ligado (acr_tipos.sst_documento_id): su versión vigente, su estado, el mismo
// editor y quién lo firmó en las entregas de Prevención. Todo esto pide ver Prevención SST (sus archivos y firmas están
// en la carpeta de SST); sin ese permiso el documento se muestra solo como "en Prevención".
import { hoyISO } from '../../core/ui/formato.js?v=38615376';

const dias = (iso) => Math.round((new Date(`${iso}T12:00`) - new Date(`${hoyISO()}T12:00`)) / 86400000);
export const puedeVerPrevencion = (ctx) => ctx.puede('sst', 'ver');
export const nombrePreventivo = (p) => [p.codigo, p.titulo].filter(Boolean).join(' · ');

// Preventivos de la empresa con su carpeta y versiones: Map id → preventivo
export async function cargarPreventivos(ctx) {
  if (!puedeVerPrevencion(ctx)) return new Map();
  const [docs, cats] = await Promise.all([
    ctx.api.from('sst_documentos').select('id, codigo, titulo, tipo, categoria_id, revisar_meses, activo, borrador, sst_documento_versiones(id, version, fecha, archivo, aprobado_por, cambios, created_at)')
      .eq('empresa_id', ctx.empresa.id).is('deleted_at', null),
    ctx.api.from('sst_doc_categorias').select('id, nombre').eq('empresa_id', ctx.empresa.id),
  ]);
  if (docs.error) throw docs.error;
  const carpeta = new Map((cats.data ?? []).map((c) => [c.id, c.nombre]));
  return new Map(docs.data.map((d) => [d.id, {
    ...d, carpeta: carpeta.get(d.categoria_id) ?? 'Sin carpeta',
    versiones: [...d.sst_documento_versiones].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.created_at.localeCompare(a.created_at)),
  }]));
}

// Estado del documento de empresa según su preventivo (mismas claves que Acreditación: sin, ok, cargado, prox, venc).
// Un preventivo no vence: si tiene revisión periódica, avisa cuando se acerca o pasó la fecha de revisión.
export function estadoPreventivo(p) {
  const v = p.versiones[0];
  if (!v) return { k: 'sin', vigentes: [] };
  const vig = [{ ...v, preventivo: true }];
  if (!p.revisar_meses) return { k: 'ok', porRevision: true, vigentes: vig };
  const r = new Date(`${v.fecha}T12:00`); r.setMonth(r.getMonth() + p.revisar_meses);
  const revisar = `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`;
  const n = dias(revisar);
  return { k: n < 0 ? 'venc' : n <= 30 ? 'prox' : 'ok', n, revisar, vigentes: vig, porRevision: true };
}

// Dónde vive un preventivo y dónde más se ve (para Prevención y el editor): las líneas de core/ui/ubicacion.js
export async function ubicacionPreventivo(ctx, d) {
  const carpeta = d.categoria_id ? (await ctx.api.from('sst_doc_categorias').select('nombre').eq('id', d.categoria_id).maybeSingle()).data?.nombre : null;
  const vive = [{ texto: 'Prevención SST' }, { texto: 'Documentos preventivos', href: ctx.ruta('sst.documentos') }, { texto: carpeta ?? 'Sin carpeta' },
    { texto: nombrePreventivo(d), href: ctx.ruta('sst.documentos', { id: d.id }) }];
  const tambien = [];
  if (ctx.puede('acreditacion', 'ver')) {
    const { data } = await ctx.api.from('acr_tipos').select('id, nombre, acr_carpetas(nombre)').eq('empresa_id', ctx.empresa.id).eq('sst_documento_id', d.id);
    for (const t of data ?? []) tambien.push([{ texto: 'Acreditación' }, { texto: 'Documentos de empresa', href: ctx.ruta('acreditacion.documentos') },
      { texto: t.acr_carpetas?.nombre ?? 'Sin carpeta' }, { texto: t.nombre, href: ctx.ruta('acreditacion.tipo', { id: t.id }) }]);
  }
  return { vive, tambien };
}

// Preventivo que más se parece a un documento de empresa por su nombre (para sugerir ligarlo). Solo los no ligados.
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'en', 'a', 'para', 'con', 'por', 'pts', 'procedimiento', 'trabajo', 'seguro', 'uso', 'capacitacion', 'documento']);
const palabras = (s) => new Set(String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 2 && !VACIAS.has(w)));
// Clase de documento por su nombre (un PTS solo se sugiere con un PTS, una matriz IPER con una IPER, etc.)
const CLASES = [['pts', /\bpts\b|procedimiento de trabajo seguro/i], ['irl', /\birl\b|informaci[oó]n de riesgos/i], ['iper', /\biper\b|matriz de (identificaci|riesgo)/i],
  ['capacitacion', /capacitaci[oó]n/i], ['programa', /programa/i], ['ley_karin', /karin/i], ['matriz_epp', /protecci[oó]n personal|\bepp\b/i]];
const claseDe = (s) => CLASES.find(([, re]) => re.test(s))?.[0] ?? null;
export function sugerirPreventivo(tipo, preventivos, ligados) {
  const a = palabras(tipo.nombre);
  if (!a.size) return null;
  const clase = claseDe(tipo.nombre);
  let mejor = null;
  for (const p of preventivos.values()) {
    if (!p.activo || ligados.has(p.id)) continue;
    if (clase && clase !== p.tipo && clase !== claseDe(`${p.codigo ?? ''} ${p.titulo}`)) continue;
    const b = palabras(p.titulo);
    const comun = [...a].filter((w) => b.has(w)).length;
    // Las palabras en común contra el más largo de los dos nombres: "Procedimiento IPER" no es "Matriz IPER · Limpieza…"
    const puntaje = comun / Math.max(a.size, b.size, 1);
    if (comun && puntaje >= 0.66 && (!mejor || puntaje > mejor.puntaje)) mejor = { p, puntaje };
  }
  return mejor?.p ?? null;
}

// Firmas de un preventivo en las entregas de Prevención (registros con un PDF por documento: documentos[].codigo o
// título; los antiguos sin documentos, por el tema). Devuelve las entregas agrupadas, con firmados / total.
export async function firmasDePreventivo(ctx, p) {
  if (!puedeVerPrevencion(ctx)) return [];
  const { agrupar, claveDoc } = await import('../sst/acreditacion.js?v=38615376');
  const { data, error } = await ctx.api.from('sst_entregas')
    .select('id, tipo, tema, fecha, relator, estado, lote_id, acr_tercero_id, acr_sitio_id, documentos, created_at, sst_entrega_personas(persona_id)')
    .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('fecha', { ascending: false }).limit(1000);
  if (error) throw error;
  const clave = claveDoc({ codigo: p.codigo, titulo: p.titulo });
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const esDe = (r) => (r.documentos?.length
    ? r.documentos.some((d) => claveDoc(d) === clave || (!p.codigo && norm(d.titulo).includes(norm(p.titulo))))
    : norm(r.tema).includes(norm(p.titulo)) || (p.codigo && norm(r.tema).includes(norm(p.codigo))));
  return agrupar(data.filter(esDe)).map((g) => {
    const d = g.documentos.find((x) => x.clave === clave);
    // Firmados del documento (en una entrega individual cada trabajador tiene su registro); sin documentos, el registro
    return { ...g, clave, docFirmados: d ? d.firmados : g.firmados, docTotal: d ? d.total : g.total };
  });
}
