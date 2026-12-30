// Documentos de terreno de una faena-día (Faenas 007): la AST y el permiso de trabajo firmados en terreno (foto o PDF;
// varias fotos se juntan en un PDF), adjuntados desde Prevención SST → Documentos de terreno, la Bitácora o desde la faena. También muestra las
// fotos que la cuadrilla subió al parte con la etapa "AST y permiso de trabajo" (Reportes 011).
import { el } from '../../core/ui/dom.js?v=288e693a';
import { icono } from '../../core/ui/iconos.js?v=288e693a';
import { boton } from '../../core/ui/tabla.js?v=288e693a';
import { avisar } from '../../core/ui/aviso.js?v=288e693a';
import { subirArchivo, urlFirmada } from '../../core/adjuntos.js?v=288e693a';
import { prepararArchivos } from '../../core/imagenes.js?v=288e693a';
import { puedeRellenar, moduloArchivo } from '../terreno/datos.js?v=288e693a';

export const TIPOS_DOC = [['ast', 'AST'], ['permiso', 'Permiso de trabajo'], ['otro', 'Otro documento']];
const nombreTipo = Object.fromEntries(TIPOS_DOC);
const ARCHIVOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

// "faena|fecha" → [{ id, tipo, nombre, archivo, origen }]
export async function cargarDocsTerreno(ctx, desde, hasta) {
  const mapa = new Map();
  const poner = (k, x) => { if (!mapa.has(k)) mapa.set(k, []); mapa.get(k).push(x); };
  const [docs, fotos, juntos] = await Promise.all([
    ctx.api.from('ope_terreno_docs').select('id, faena_id, fecha, tipo, nombre, archivo, created_at, created_by').eq('empresa_id', ctx.empresa.id)
      .is('deleted_at', null).gte('fecha', desde).lte('fecha', hasta).order('created_at'),
    ctx.puede('reportes', 'ver')
      ? ctx.api.from('rep_media').select('id, faena_id, ruta, nombre, rep_partes!inner(fecha, deleted_at)').eq('empresa_id', ctx.empresa.id).eq('etapa', 'terreno')
        .gte('rep_partes.fecha', desde).lte('rep_partes.fecha', hasta).then((r) => r, () => ({ data: [] }))
      : Promise.resolve({ data: [] }),
    // Formatos que cubren varias faenas (SST 014): la AST o el permiso firmado de una vale para las otras
    ctx.api.from('sst_formato_llenados').select('faena_id, mas_faenas, fecha, sst_formatos(tipo)').eq('empresa_id', ctx.empresa.id).is('deleted_at', null)
      .neq('mas_faenas', '{}').gte('fecha', desde).lte('fecha', hasta).then((r) => r, () => ({ data: [] })),
  ]);
  if (docs.error) throw docs.error;
  for (const d of docs.data) poner(`${d.faena_id}|${d.fecha}`, { ...d, origen: 'terreno' });
  for (const m of fotos.data ?? []) if (m.faena_id && !m.rep_partes?.deleted_at) poner(`${m.faena_id}|${m.rep_partes.fecha}`, { id: m.id, tipo: 'parte', nombre: 'Foto del parte (cuadrilla)', archivo: m.ruta, origen: 'parte' });
  for (const j of juntos.data ?? []) {
    const todas = [j.faena_id, ...j.mas_faenas]; const tipo = j.sst_formatos?.tipo;
    const firmados = docs.data.filter((d) => d.fecha === j.fecha && d.tipo === tipo && todas.includes(d.faena_id));
    for (const id of todas) for (const d of firmados) {
      if (!(mapa.get(`${id}|${j.fecha}`) ?? []).some((x) => x.id === d.id)) poner(`${id}|${j.fecha}`, { ...d, origen: 'junto' });
    }
  }
  return mapa;
}

// Estado de la carpeta: qué pide la faena y qué ya está adjunto
export function estadoCarpeta(carpeta, docs = []) {
  // Las fotos del parte no cuentan solas (no se sabe si son la AST o el permiso): se ven en la lista
  const hay = (t) => docs.some((d) => d.tipo === t);
  return [
    carpeta.ast ? { tipo: 'ast', texto: 'AST', ok: hay('ast') } : null,
    carpeta.permiso ? { tipo: 'permiso', texto: 'Permiso de trabajo', ok: hay('permiso') } : null,
  ].filter(Boolean);
}
export const chipsCarpeta = (estado) => estado.map((x) => el('span', { class: `chip ${x.ok ? 'chip-ok' : x.tipo === 'permiso' ? 'chip-venc' : 'chip-prox'}`, title: x.ok ? 'Adjunto' : 'Falta adjuntarlo' },
  icono(x.ok ? 'check' : 'documento', { tam: 12 }), x.texto));

// Lista de documentos y botones para adjuntar (AST, permiso u otro)
// tipo: solo ese (la Bitácora muestra la AST y el permiso por separado); las fotos del parte se ven siempre
export function bloqueDocsTerreno(ctx, { f, fecha, docs: todos = [], alCambiar, tipo: solo = null }) {
  const docs = solo ? todos.filter((d) => d.tipo === solo || d.tipo === 'parte') : todos;
  const puedeSubir = puedeRellenar(ctx);
  // Con el permiso de terreno se quita solo lo que adjuntó uno mismo
  const puedeQuitar = (d) => ctx.puede('sst', 'editar') || ctx.puede('ope', 'editar') || (ctx.puede('terreno', 'crear') && d.created_by === ctx.usuario?.id);
  const ver = async (ruta) => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); avisar(e.message, 'error'); }
  };
  const subir = (tipo) => {
    const inp = el('input', { type: 'file', accept: 'application/pdf,image/*', multiple: true, hidden: true });
    inp.addEventListener('change', async () => {
      try {
        const archivo = await prepararArchivos(inp.files);
        if (!archivo) return;
        avisar('Subiendo…');
        const modulo = moduloArchivo(ctx);
        const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo, archivo, tabla: 'ope_terreno_docs', tipos: ARCHIVOS });
        const { error } = await ctx.api.from('ope_terreno_docs').insert({ empresa_id: ctx.empresa.id, faena_id: f.id, fecha, tipo, nombre: `${nombreTipo[tipo]} · ${archivo.name}`.slice(0, 200), archivo: ruta });
        if (error) throw new Error(error.message);
        avisar(`${nombreTipo[tipo]} adjunto.`);
        alCambiar?.();
      } catch (e) { avisar(e.message, 'error'); } finally { inp.remove(); }
    });
    document.body.append(inp); inp.click();
  };
  const quitar = async (d) => {
    if (!confirm(`¿Quitar "${d.nombre}"?`)) return;
    const { error } = await ctx.api.from('ope_terreno_docs').update({ deleted_at: new Date().toISOString() }).eq('id', d.id);
    if (error) avisar(error.message, 'error'); else { avisar('Quitado.'); alCambiar?.(); }
  };
  return el('div', { class: 'ter-docs' },
    docs.length ? docs.map((d) => el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' }, el('strong', {}, d.origen === 'parte' ? d.nombre : nombreTipo[d.tipo] ?? d.tipo),
        el('span', { class: 'texto-suave texto-chico' }, d.origen === 'parte' ? 'Subida desde el link de la cuadrilla' : d.origen === 'junto' ? `${d.nombre} (adjunto en otra faena del mismo formato)` : d.nombre)),
      el('div', { class: 'doc-acciones' },
        boton('Ver', { icono: 'ojo', onclick: () => ver(d.archivo) }),
        d.origen === 'terreno' && puedeQuitar(d) ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${d.nombre}`, onclick: () => quitar(d) }, icono('basura', { tam: 15 })) : null)))
      : el('p', { class: 'texto-suave texto-chico' }, 'Sin documentos adjuntos.'),
    puedeSubir ? el('div', { class: 'listado-acciones' }, TIPOS_DOC.filter(([t]) => !solo || t === solo).map(([t, n]) => boton(solo ? 'Tomar o elegir foto' : `Adjuntar ${t === 'otro' ? 'otro' : n}`, { icono: solo ? 'camara' : 'mas', onclick: () => subir(t) }))) : null);
}

// Formatos nuestros para imprimir (Documentos preventivos en una categoría "Formatos de terreno…"): ver o imprimir la
// versión vigente y, en Prevención SST, abrir el editor. También los ve quien tiene AST y permisos en terreno.
let formatosCache = null;
export async function formatosParaImprimir(ctx) {
  if (!ctx.puede('sst', 'ver') && !ctx.puede('terreno', 'ver')) return [];
  if (formatosCache?.empresa === ctx.empresa.id && Date.now() - formatosCache.t < 60000) return formatosCache.lista;
  const [{ data }, { data: deClientes }] = await Promise.all([
    ctx.api.from('sst_documentos').select('id, codigo, titulo, area, sst_doc_categorias!inner(nombre), sst_documento_versiones(version, archivo, fecha, created_at, contenido)')
    .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).eq('activo', true).ilike('sst_doc_categorias.nombre', 'Formatos de terreno%').order('codigo'),
    ctx.api.from('sst_formatos').select('tipo, tercero_id').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).eq('activo', true),
  ]);
  const lista = (data ?? []).map((d) => ({ ...d, vigente: [...(d.sst_documento_versiones ?? [])].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null }));
  lista.deClientes = deClientes ?? [];   // PDF propios de cada cliente (sst_formatos): con uno, no se ofrece el nuestro general
  formatosCache = { empresa: ctx.empresa.id, t: Date.now(), lista };
  return lista;
}
// texto: cliente y lugar de la faena; se muestran los formatos cuyo nombre de categoría o área los menciona
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Formatos generales (categoría "Formatos de terreno · Todos los clientes"): solo para el cliente que no tiene uno propio
// del mismo tipo, sea un PDF suyo (Formatos del cliente) o uno nuestro para ese cliente o lugar.
const esGeneral = (d) => /todos los clientes/.test(normal(d.sst_doc_categorias?.nombre));
const claseDe = (d) => { const t = normal(`${d.codigo} ${d.titulo}`); return /\bast\b/.test(t) ? 'ast' : /permiso de trabajo/.test(t) ? 'permiso' : 'otro'; };
export function bloqueFormatosImprimir(ctx, todos, texto = '', { faenaId = null, fecha = null, terceroId = null, clase = null } = {}) {
  const palabras = normal(texto).split(/[^a-z0-9]+/).filter((x) => x.length > 3);
  const propios = palabras.length ? todos.filter((d) => !esGeneral(d) && palabras.some((w) => normal(`${d.sst_doc_categorias?.nombre} ${d.area}`).includes(w))) : [];
  const tiene = new Set([...propios.map(claseDe), ...(todos.deClientes ?? []).filter((x) => !x.tercero_id || x.tercero_id === terceroId).map((x) => x.tipo)]);
  const lista = [...propios, ...todos.filter((d) => esGeneral(d) && (claseDe(d) === 'otro' || !tiene.has(claseDe(d))))].filter((d) => !clase || claseDe(d) === clase);
  if (!lista.length) return null;
  const ver = async (ruta) => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); avisar(e.message, 'error'); }
  };
  return el('div', { class: 'ter-docs' },
    el('span', { class: 'texto-chico texto-suave' }, faenaId ? 'Formatos para imprimir y llevar: "Imprimir con la faena" pone la fecha, el trabajo y el supervisor (y los trabajadores, si quieres); se firman en terreno.' : 'Formatos para imprimir y llevar (se firman en terreno):'),
    lista.map((d) => el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' }, el('strong', {}, [d.codigo, d.titulo].filter(Boolean).join(' · ')), el('span', { class: 'texto-suave texto-chico' }, d.area ?? '')),
      el('div', { class: 'doc-acciones' },
        d.vigente?.contenido?.secciones?.length && faenaId && fecha ? boton('Imprimir con la faena', { icono: 'descargar', tipo: 'primario', onclick: async () => {
          try { const { imprimirConFaena } = await import('../sst/formatos-propios.js?v=288e693a'); await imprimirConFaena(ctx, d, { faenaId, fecha }); } catch (e) { avisar(e.message, 'error'); }
        } }) : null,
        d.vigente ? boton(faenaId ? 'En blanco' : 'Imprimir', { icono: 'descargar', onclick: () => ver(d.vigente.archivo) }) : null,
        ctx.puede('sst', 'ver') ? el('a', { class: 'boton boton-chico', href: ctx.ruta('sst.editar', { id: d.id }) }, icono('editar', { tam: 14 }), 'Editar') : null))));
}
