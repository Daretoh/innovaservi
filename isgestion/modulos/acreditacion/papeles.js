// Papeles de cada trabajador en la acreditación por mandante (2026-12-18, Jocelyn con la carpeta de Skretting):
//   · cada documento de RRHH se abre con un toque para revisar que se vea bien (cédula, examen…);
//   · lo que la persona firmó en Prevención SST (RC, PTS, entregas) se busca para cada requisito que falta: si el título
//     calza (p. ej. "Registro de capacitación · Primeros auxilios" con "Primeros auxilios"), se ofrece y con
//     "Pasar a la ficha" queda como su documento de RRHH (copia del PDF firmado). Los PTS con código (rrhh_tipos_doc.codigos) cuentan solos;
//     el resto lo revisa alguien.
// Los exámenes, la cédula, la licencia y los antecedentes no se sacan de Prevención (no son algo que se firme ahí).
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../core/ui/iconos.js?v=8ba11047';
import { abrirFormulario } from '../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';
import { urlFirmada, subirArchivo, eliminarArchivo } from '../../core/adjuntos.js?v=8ba11047';
import { fechaLarga, fechaCorta } from '../../core/ui/formato.js?v=8ba11047';

const normal = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const VACIAS = new Set(['registro', 'capacitacion', 'trabajo', 'trabajos', 'seguro', 'segura', 'acorde', 'sobre', 'para', 'manejo', 'procedimiento']);
const palabras = (t) => normal(t).replace(/^pts\s+/, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !VACIAS.has(w)).map((w) => w.replace(/s$/, ''));
const NO_DE_SST = /^(examen|cedula|licencia|antecedentes)/;

// Estilos de los chips que se tocan (variables del tema, sin colores fijos)
if (!document.getElementById('acr-papeles-css')) document.head.append(el('style', { id: 'acr-papeles-css' }, `
.chip-ver { cursor: pointer; border: 0; font: inherit; display: inline-flex; align-items: center; gap: 4px; }
.chip-ver:hover { text-decoration: underline; }
.chip-par { display: inline-flex; gap: 2px; align-items: center; }
.chip-sst { cursor: pointer; font: inherit; display: inline-flex; align-items: center; gap: 4px; border: 1px dashed var(--empresa); background: color-mix(in srgb, var(--empresa) 10%, var(--superficie)); color: var(--empresa); }
.acr-firmados { display: grid; gap: 6px; }
.acr-firmado { display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: center; text-align: left; font: inherit; padding: 10px 12px; border: 1px solid var(--borde); border-radius: 10px; background: var(--superficie); color: var(--texto); cursor: pointer; }
.acr-firmado:hover { border-color: var(--empresa); background: var(--hover); }
.acr-firmado > svg:first-child { color: var(--empresa); }
.acr-firmado span { display: grid; gap: 2px; min-width: 0; }
.chip-sst:hover { background: color-mix(in srgb, var(--empresa) 18%, var(--superficie)); }`));

export async function verArchivo(ctx, ruta) {
  const v = window.open('', '_blank');
  try { const u = await urlFirmada(ctx.api, ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
  catch (e) { v?.close(); avisar(e.message, 'error'); }
}

// Lo firmado en Prevención SST, por persona: [{ titulo, fecha, ruta }]
export async function firmadosSst(ctx) {
  const porPersona = new Map();
  if (!ctx.puede('sst', 'ver')) return porPersona;
  const { data, error } = await ctx.api.from('sst_entregas').select('id, tema, fecha, estado, archivo, documentos, sst_entrega_personas(persona_id)')
    .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('fecha', { ascending: false }).limit(2000);
  if (error) return porPersona;
  const poner = (pid, x) => { if (!porPersona.has(pid)) porPersona.set(pid, []); porPersona.get(pid).push(x); };
  for (const r of data) {
    const pids = (r.sst_entrega_personas ?? []).map((p) => p.persona_id);
    if (r.documentos?.length) {
      // Entrega individual: un PDF por documento, firmado cuando tiene su sello
      for (const d of r.documentos) {
        const ruta = d.archivo_firmado || (r.estado === 'firmado' ? d.archivo : null);
        if (ruta) for (const pid of pids) poner(pid, { titulo: d.titulo, codigo: d.codigo ?? null, fecha: r.fecha, ruta });
      }
    } else if (r.estado === 'firmado' && r.archivo) for (const pid of pids) poner(pid, { titulo: r.tema, fecha: r.fecha, ruta: r.archivo });
  }
  return porPersona;
}

// Entregas de Prevención SST hechas para la acreditación de este mandante, por persona: Map → [{ titulo, fecha, ruta, firmado }]
export async function entregadoPara(ctx, terceroId) {
  const m = new Map();
  if (!ctx.puede('sst', 'ver')) return m;
  const { data, error } = await ctx.api.from('sst_entregas').select('tema, fecha, estado, archivo, documentos, sst_entrega_personas(persona_id)')
    .eq('empresa_id', ctx.empresa.id).eq('acr_tercero_id', terceroId).is('deleted_at', null).order('fecha', { ascending: false }).limit(1000);
  if (error) return m;
  for (const r of data) {
    const docs = r.documentos?.length ? r.documentos.map((d) => ({ titulo: d.titulo, ruta: d.archivo_firmado ?? d.archivo, firmado: !!d.archivo_firmado || r.estado === 'firmado' }))
      : [{ titulo: r.tema, ruta: r.archivo, firmado: r.estado === 'firmado' }];
    for (const p of r.sst_entrega_personas ?? []) m.set(p.persona_id, [...(m.get(p.persona_id) ?? []), ...docs.map((d) => ({ ...d, fecha: r.fecha }))]);
  }
  return m;
}

// Lo firmado que calza con un tipo de documento de RRHH (el más reciente primero)
export function firmadoPara(tipo, firmados = []) {
  if (NO_DE_SST.test(tipo.slug) || NO_DE_SST.test(normal(tipo.nombre))) return null;
  const esPts = /^pts/.test(tipo.slug) || /^pts\b/.test(normal(tipo.nombre));
  const clave = palabras(tipo.nombre);
  if (!clave.length) return null;
  return firmados.find((f) => {
    const t = normal(f.titulo);
    if (esPts !== /\bpts\b/.test(t)) return false;
    const w = new Set(palabras(f.titulo));
    return clave.every((k) => w.has(k));
  }) ?? null;
}

// Chip de un requisito: abre el documento si tiene archivo; si falta y hay algo firmado en Prevención, lo ofrece
export function chipRequisito(ctx, { tipo, doc, estado, clase, firmados, personaId, nombre, alCambiar }) {
  const cargado = doc?.estado === 'entregado' ? (doc.fecha || String(doc.created_at).slice(0, 10)) : null;
  const texto = `${tipo.corto || tipo.nombre}${cargado ? ` · ${fechaCorta(cargado)}` : ''}`;
  const titulo = `${tipo.nombre} · ${estado.texto}${cargado ? ` · del ${fechaLarga(cargado)}` : ''}`;
  const chip = doc?.archivo
    ? el('button', { type: 'button', class: `chip ${clase} chip-ver`, title: `${titulo} · tocar para verlo`, onclick: () => verArchivo(ctx, doc.archivo) }, icono('ojo', { tam: 12 }), texto)
    : el('span', { class: `chip ${clase}`, title: titulo }, texto);
  if (doc?.desde_sst) { chip.title = `${tipo.nombre} · ${doc.nota} · del ${fechaLarga(cargado)} · tocar para verlo`; chip.firstChild.replaceWith(icono('chat', { tam: 12 })); }
  if (estado.k !== 'pend' && estado.k !== 'venc') return chip;
  const f = firmadoPara(tipo, firmados);
  if (!f || (cargado && cargado >= f.fecha)) return chip;
  const ofrecer = el('button', { type: 'button', class: 'chip chip-sst', title: `Firmado en Prevención SST: ${f.titulo}. Tocar para verlo o pasarlo a la ficha.`,
    onclick: () => pasarAFicha(ctx, { tipo, firmado: f, personaId, nombre, doc, alCambiar }) }, icono('documento', { tam: 12 }), `Firmado en SST · ${fechaCorta(f.fecha)}`);
  return el('span', { class: 'chip-par' }, chip, ofrecer);
}

// Copia el PDF firmado a la ficha de RRHH como ese documento (con su vencimiento si vence)
export function pasarAFicha(ctx, { tipo, firmado, personaId, nombre, doc, alCambiar }) {
  return abrirFormulario({
    titulo: `${tipo.nombre} · ${nombre}`,
    mensaje: `Firmado en Prevención SST el ${fechaLarga(firmado.fecha)}: "${firmado.titulo}". Revísalo y, si corresponde, pásalo a la ficha del trabajador: queda como su documento "${tipo.nombre}".`,
    campos: [
      { id: 'fecha', etiqueta: 'Fecha del documento', tipo: 'date', valor: firmado.fecha, requerido: true,
        accion: { texto: 'Ver el firmado', icono: 'ojo', alClic: () => verArchivo(ctx, firmado.ruta) } },
      ...(tipo.vence ? [{ id: 'vence', etiqueta: 'Vence', tipo: 'date', requerido: true, ayuda: 'Según lo que diga el registro o lo que pida el mandante.' }] : []),
    ],
    textoGuardar: 'Pasar a la ficha',
    alGuardar: async (v) => {
      avisar('Copiando el PDF…');
      await guardarEnFicha(ctx, { tipo, firmado, personaId, doc, fecha: v.fecha, vence: v.vence });
      avisar(`${tipo.nombre} quedó en la ficha de ${nombre}.`);
      alCambiar?.();
    },
  });
}

// Copia el PDF firmado a la ficha de RRHH (lo usan el chip y "Pasar firmados de SST")
async function guardarEnFicha(ctx, { tipo, firmado, personaId, doc, fecha, vence = null }) {
  const res = await fetch(await urlFirmada(ctx.api, firmado.ruta, 300));
  if (!res.ok) throw new Error('No se pudo leer el PDF firmado.');
  const blob = await res.blob();
  const archivo = new File([blob], `${tipo.slug}-${firmado.fecha}.pdf`, { type: blob.type || 'application/pdf' });
  const personal = tipo.ambito === 'persona';
  const { ruta } = await subirArchivo(ctx.api, { ...(personal ? { personaId } : { empresaId: ctx.empresa.id }), modulo: 'rrhh', archivo, tabla: 'rrhh_documentos' });
  const datos = { estado: 'entregado', fecha, vence: tipo.vence ? vence : null, archivo: ruta, nota: `Desde Prevención SST: ${firmado.titulo}`.slice(0, 300) };
  const r = doc
    ? await ctx.api.from('rrhh_documentos').update(datos).eq('id', doc.id).select('id')
    : await ctx.api.from('rrhh_documentos').insert({ empresa_id: personal ? null : ctx.empresa.id, persona_id: personaId, tipo_slug: tipo.slug, ...datos }).select('id');
  if (r.error || !r.data?.length) {
    await eliminarArchivo(ctx.api, ruta).catch(() => {});
    throw new Error(r.error?.message ?? 'No tienes permiso para guardar en la documentación del trabajador (RRHH).');
  }
}

// Todos los que faltan y están firmados en Prevención, de una vez (solo documentos que no vencen: los que vencen
// piden su fecha uno por uno). pendientes = [{ tipo, firmado, personaId, nombre, doc }]
export function pasarTodos(ctx, pendientes, alCambiar) {
  const lista = pendientes.map((x) => `${x.nombre}: ${x.tipo.corto || x.tipo.nombre} (${fechaCorta(x.firmado.fecha)})`);
  return abrirFormulario({
    titulo: 'Pasar lo firmado en Prevención SST a las fichas',
    mensaje: `Cada uno queda como el documento de RRHH que pide el mandante, con una copia del PDF firmado:\n${lista.join('\n')}`,
    campos: [],
    textoGuardar: `Pasar ${pendientes.length}`,
    alGuardar: async () => {
      let ok = 0; const malos = [];
      for (const x of pendientes) {
        try { await guardarEnFicha(ctx, { ...x, fecha: x.firmado.fecha }); ok += 1; } catch (e) { malos.push(`${x.nombre}: ${e.message}`); }
      }
      avisar(`${ok} de ${pendientes.length} pasados a la ficha.${malos.length ? ` No se pudo: ${malos.join('; ')}` : ''}`, malos.length ? 'error' : undefined);
      alCambiar?.();
    },
  });
}

// Todo lo que la persona firmó en Prevención SST (RC, PTS, IRL, EPP…), para verlo desde la acreditación
// (2026-12-18, Jocelyn: "no puedo ver los documentos firmados dentro de acreditación")
export function verFirmados(ctx, nombre, firmados = []) {
  const cerrar = () => { d.close(); d.remove(); };
  const d = el('dialog', { class: 'modal', 'aria-label': `Firmado por ${nombre}` },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, `Firmado en Prevención SST · ${nombre}`),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' },
      firmados.length ? el('div', { class: 'acr-firmados' }, firmados.map((f) => el('button', { type: 'button', class: 'acr-firmado', onclick: () => verArchivo(ctx, f.ruta) },
        icono('documento', { tam: 18 }), el('span', {}, el('strong', {}, f.titulo), el('small', { class: 'texto-suave' }, fechaLarga(f.fecha))), icono('ojo', { tam: 16 }))))
        : el('p', { class: 'texto-suave' }, 'No tiene nada firmado en Prevención SST.')));
  document.body.append(d);
  d.showModal();
}
