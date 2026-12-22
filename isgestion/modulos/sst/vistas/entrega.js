// Registro de entrega: participantes, imprimir para firmar, subir el escaneo firmado (marca RRHH) y reabrir.
// Ruta: #/sst.entrega?id=<id>
import { el } from '../../../core/ui/dom.js?v=38615376';
import { icono } from '../../../core/ui/iconos.js?v=38615376';
import { boton } from '../../../core/ui/tabla.js?v=38615376';
import { abrirFormulario } from '../../../core/ui/modal.js?v=38615376';
import { avisar } from '../../../core/ui/aviso.js?v=38615376';
import { subirArchivo, urlFirmada, eliminarArchivo } from '../../../core/adjuntos.js?v=38615376';
import { fechaLarga } from '../../../core/ui/formato.js?v=38615376';
import { TIPOS_ENTREGA, nombreDe, cargarPersonas } from '../datos.js?v=38615376';
import { tiposRrhh } from './entregas.js?v=38615376';
import { seccionFirmasEntrega, verPdf } from '../../../core/firmas.js?v=38615376';
import { cargarDestinos, elegirAcreditacion, valorDestino } from '../acreditacion.js?v=38615376';
import { eliminarEntregas, quitarParticipantes, listaNombres } from '../eliminar.js?v=38615376';

const ESCANEOS = ['application/pdf', 'image/jpeg', 'image/png'];

export default async function vista(ctx) {
  const [{ data: ent, error }, personas, tipos, dest] = await Promise.all([
    ctx.api.from('sst_entregas').select('*, sst_entrega_personas(persona_id, cargo)').eq('id', ctx.params.id).maybeSingle(),
    cargarPersonas(ctx, { todas: true }),
    tiposRrhh(ctx),
    cargarDestinos(ctx).catch(() => null),
  ]);
  if (error) throw error;
  const volver = el('a', { class: 'volver', href: ctx.ruta('sst.entregas') }, icono('volver', { tam: 16 }), 'Registros de entrega');
  if (ent?.lote_id) volver.href = ctx.ruta('sst.lote', { id: ent.lote_id });
  if (!ent || ent.deleted_at) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Registro no encontrado'));
  const firmado = ent.estado === 'firmado';
  // Entrega individual (SST 005): un PDF por documento con la casilla de una sola persona; no se agregan participantes
  const docs = Array.isArray(ent.documentos) && ent.documentos.length ? ent.documentos : null;
  const editable = ctx.puede('sst', 'editar') && !firmado && !docs;
  const participantes = ent.sst_entrega_personas.map((x) => ({ ...personas.de.get(x.persona_id), id: x.persona_id, cargo: x.cargo ?? personas.de.get(x.persona_id)?.cargo }))
    .sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? ''));
  const tipoDoc = tipos.find((t) => t.slug === ent.tipo_doc);
  // Quién ya firmó el PDF vigente: a esa persona no se la quita del registro
  const { data: sols } = ent.archivo && !firmado ? await ctx.api.from('firma_solicitudes').select('id, persona_id, estado').eq('entrega_id', ent.id).eq('archivo', ent.archivo).in('estado', ['firmada', 'pendiente']) : { data: [] };
  const yaFirmo = new Set((sols ?? []).filter((s) => s.estado === 'firmada').map((s) => s.persona_id));
  const firmaron = participantes.filter((p) => firmado || yaFirmo.has(p.id)).map((p) => p.nombre ?? 'Persona');

  // ---- Participantes
  const quitar = async (id) => {
    try { await quitarParticipantes(ctx, ent.id, [id]); } catch (e) { avisar(e.message, 'error'); }
    ctx.refrescar();
  };
  const ya = new Set(participantes.map((p) => p.id));
  const selector = el('select', { class: 'campo', 'aria-label': 'Agregar participante' }, el('option', { value: '' }, 'Agregar participante…'),
    personas.lista.filter((p) => p.estado === 'activo' && !ya.has(p.id)).map((p) => el('option', { value: p.id }, p.nombre)));
  selector.addEventListener('change', async () => {
    const p = personas.de.get(selector.value);
    if (!p) return;
    const { error: e } = await ctx.api.from('sst_entrega_personas').insert({ entrega_id: ent.id, empresa_id: ctx.empresa.id, persona_id: p.id, cargo: p.cargo ?? null });
    if (e) avisar(e.message, 'error'); else ctx.refrescar();
  });

  // ---- Acciones
  // Los registros del generador (charla, checklist) ya traen su PDF: ese es el que se imprime para firmar
  const acciones = firmado || !ent.archivo ? [boton('Imprimir para firmar', { icono: 'descargar', onclick: (ev) => imprimir(ctx, ent, participantes, ev.currentTarget) })] : [];
  // El PDF con las firmas que haya (las electrónicas se estampan en su casilla, aunque falte gente por firmar)
  if (docs) acciones.push(boton('Descargar ZIP', { icono: 'descargar', onclick: async (ev) => {
    const b = ev.currentTarget;
    const { descargarEntregasZip } = await import('../zip.js?v=38615376');
    await descargarEntregasZip(ctx, [ent.id], { nombre: `Entrega ${participantes[0]?.nombre ?? ''}`.trim(), boton: b });
  } }));
  if (ent.archivo && !docs) acciones.push(boton(firmado ? 'Ver firmado' : 'Ver PDF', { icono: 'ojo', onclick: () => verPdf(ctx, ent) }));
  const verDoc = async (d) => {
    const v = window.open('', '_blank');
    try { const u = await urlFirmada(ctx.api, d.archivo_firmado || d.archivo, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
    catch (e) { v?.close(); avisar(e.message, 'error'); }
  };
  const listaDocs = docs ? el('div', {}, el('h3', {}, `Documentos (${docs.length})`),
    el('p', { class: 'texto-suave texto-chico' }, 'Cada uno es un PDF aparte con la firma al pie. Se firma una sola vez y el sello queda en todos.'),
    docs.map((d, k) => el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' }, el('strong', {}, `${k + 1}. ${d.titulo}`), d.archivo_firmado ? el('span', { class: 'chip chip-ok' }, icono('check', { tam: 14 }), 'Firmado') : el('span', { class: 'chip chip-prox' }, 'Por firmar')),
      el('div', { class: 'doc-acciones' }, boton(d.archivo_firmado ? 'Ver firmado' : 'Ver PDF', { icono: 'ojo', onclick: () => verDoc(d) }))))) : null;
  // Entrega individual: se firma por WhatsApp (subir un escaneo dejaría los documentos sin firma y borraría el primero)
  if (!firmado && !docs && ctx.puede('sst', 'editar')) acciones.push(boton('Subir registro firmado', { icono: 'check', tipo: 'primario', onclick: () => subirFirmado(ctx, ent, participantes, tipoDoc) }));
  // Entrega individual: reabrir dejaría su firma electrónica vigente y los PDF firmados; eso se corrige anulando la firma
  if (firmado && !docs && ctx.puede('sst', 'editar')) acciones.push(boton('Volver a por firmar', { icono: 'editar', onclick: () => reabrir(ctx, ent) }));
  // Editar los datos: mientras nadie firme y el PDF sea el que se arma aquí (el de una entrega individual o del generador
  // ya trae los datos impresos: se elimina y se hace de nuevo)
  const pdfPropio = !ent.archivo || ent.archivo.includes(`registro-${ent.id}`);
  if (editable && !firmaron.length && pdfPropio) acciones.push(boton('Editar datos', { icono: 'editar', onclick: () => editarDatos(ctx, ent, (sols ?? []).filter((s) => s.estado === 'pendiente')) }));
  if (ctx.puede('sst', 'eliminar')) acciones.push(boton('Eliminar', { icono: 'basura', onclick: () => eliminarEntregas(ctx, {
    ids: [ent.id], que: `${ent.tema} (${fechaLarga(ent.fecha)})`, firmaron,
    extra: docs?.length > 1 ? `Son ${docs.length} documentos: ${listaNombres(docs.map((d) => d.titulo), 4)}.`
      : firmaron.length && firmaron.length < participantes.length ? 'Si solo sobran quienes no firmaron, usa "Cerrar solo con los que firmaron" y las firmas se conservan.' : '',
    alTerminar: () => { location.hash = ent.lote_id ? ctx.ruta('sst.lote', { id: ent.lote_id }) : ctx.ruta('sst.entregas'); },
  }) }));

  // Firma por WhatsApp: necesita el PDF del registro (el del generador, o el que se arma aquí)
  const bloqueFirmas = ent.archivo || firmado ? await seccionFirmasEntrega(ctx, ent, participantes)
    : editable ? el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Firma por WhatsApp'),
      el('p', { class: 'texto-suave texto-chico' }, 'Cada participante firma desde su teléfono, sin imprimir. Primero se arma el PDF del registro con los participantes de ahora.'),
      boton('Preparar para firmar por WhatsApp', { icono: 'chat', tipo: 'primario', onclick: (ev) => prepararPdf(ctx, ent, participantes, ev.currentTarget) }))
    : null;
  const puntos = (ent.contenido ?? '').split('\n').map((t) => t.trim()).filter(Boolean);
  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, ent.tema), el('p', { class: 'texto-suave' }, `${nombreDe(TIPOS_ENTREGA)[ent.tipo]} · ${fechaLarga(ent.fecha)}${ent.relator ? ` · ${ent.relator}` : ''}`)),
      el('div', { class: 'listado-acciones' }, el('span', { class: `chip ${firmado ? 'chip-ok' : 'chip-prox'}` }, firmado ? 'Firmado' : 'Por firmar'), acciones)),
    firmado ? el('p', { class: 'aviso-bandeja' }, icono('check', { tam: 16 }), docs ? 'Registro firmado: no se puede cambiar.' : 'Registro firmado: no se puede cambiar. Para corregirlo, vuélvelo a "por firmar".') : null,
    // La firma por WhatsApp va arriba: es lo primero que se mira
    bloqueFirmas,
    // Para qué acreditación es (SST 006); en una entrega de varios trabajadores se cambia para todos desde la entrega
    el('div', { class: 'ficha doc-grupo' }, el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' }, el('strong', {}, 'Para la acreditación de'),
        el('span', { class: ent.acr_tercero_id ? '' : 'texto-suave' }, ent.acr_tercero_id ? dest?.texto(ent.acr_tercero_id, ent.acr_sitio_id) ?? '' : 'Sin asignar'),
        ent.lote_id ? el('a', { class: 'texto-chico', href: ctx.ruta('sst.lote', { id: ent.lote_id }) }, 'Ver la entrega completa (todos los trabajadores)') : null),
      ctx.puede('sst', 'editar') && !ent.lote_id ? el('div', { class: 'doc-acciones' },
        boton(ent.acr_tercero_id ? 'Cambiar' : 'Asignar', { icono: 'editar', onclick: () => elegirAcreditacion(ctx, [ent.id], valorDestino(ent.acr_tercero_id, ent.acr_sitio_id)) })) : null)),
    el('div', { class: 'plan-editor' },
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, `Participantes (${participantes.length})`),
        participantes.length ? participantes.map((p) => el('div', { class: 'doc-fila' },
          el('div', { class: 'doc-nombre' }, el('strong', {}, p.nombre ?? 'Persona'), el('span', { class: 'texto-suave' }, [p.rut, p.cargo].filter(Boolean).join(' · '))),
          editable && !yaFirmo.has(p.id) ? el('div', { class: 'doc-acciones' }, el('button', { type: 'button', class: 'boton-icono', title: 'Quitar del registro', 'aria-label': `Quitar a ${p.nombre}`, onclick: () => quitar(p.id) }, icono('basura', { tam: 16 }))) : null))
          : el('p', { class: 'texto-suave' }, 'Sin participantes.'),
        editable ? selector : null),
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Detalle'),
        // SST 011: horario y lugar de la entrega (van impresos junto a la firma)
        ent.hora_inicio ? el('p', {}, `Horario: ${ent.hora_inicio.slice(0, 5)} a ${ent.hora_termino.slice(0, 5)} hrs.`) : null,
        ent.duracion ? el('p', {}, `Duración: ${ent.duracion}`) : null,
        ent.lugar ? el('p', {}, `Lugar o modalidad: ${ent.lugar}`) : null,
        docs ? listaDocs : puntos.length ? el('ul', {}, puntos.map((t) => el('li', {}, t))) : el('p', { class: 'texto-suave' }, 'Sin contenido.'),
        ent.items?.length ? el('div', {}, el('h3', {}, 'Elementos entregados'), el('ul', {}, ent.items.map((x) => el('li', {}, `${x.item} × ${x.cantidad}`)))) : null,
        el('h3', {}, 'Documento de RRHH'),
        el('p', { class: tipoDoc ? '' : 'texto-suave' }, tipoDoc
          ? `Al subir el registro firmado, cada participante queda con "${tipoDoc.nombre}" entregado${ent.vence ? ` (vence ${fechaLarga(ent.vence)})` : ''}.`
          : ent.tipo_doc ? 'El documento elegido no está disponible (revisa Tipos de documento en RRHH).' : 'No marca ningún documento en RRHH.'))),
  );
}

// Cambia tema, fecha, relator y lugar. Si el PDF ya estaba armado queda con los datos viejos: se quita, sus enlaces se
// anulan y se prepara de nuevo.
function editarDatos(ctx, ent, enlaces) {
  abrirFormulario({
    titulo: 'Editar datos',
    mensaje: ent.archivo ? 'El PDF se vuelve a preparar con los datos nuevos y hay que enviarlo otra vez a firmar.' : '',
    campos: [
      { id: 'tema', etiqueta: 'Tema', requerido: true, valor: ent.tema },
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true, valor: ent.fecha },
      { id: 'relator', etiqueta: 'Relator', valor: ent.relator ?? '' },
      { id: 'contenido', etiqueta: 'Contenido (un punto por línea)', tipo: 'textarea', valor: ent.contenido ?? '' },
    ],
    textoGuardar: 'Guardar',
    alGuardar: async (v) => {
      for (const s of enlaces) { const { error } = await ctx.api.rpc('firma_anular', { p_id: s.id }); if (error) throw new Error(error.message); }
      const { error } = await ctx.api.from('sst_entregas').update({ tema: v.tema.trim(), fecha: v.fecha, relator: v.relator?.trim() || null, contenido: v.contenido?.trim() || null,
        ...(ent.archivo ? { archivo: null, firma_casillas: null } : {}) }).eq('id', ent.id);
      if (error) throw new Error(error.message);
      avisar('Datos guardados.');
      ctx.refrescar();
    },
  });
}

async function imprimir(ctx, ent, participantes, b) {
  b.disabled = true;
  try {
    const { pdfEntrega } = await import('../documentos.js?v=38615376');
    const doc = await pdfEntrega(ctx, ent, participantes);
    window.open(doc.output('bloburl'), '_blank', 'noopener');
  } catch (e) { avisar(`No se pudo generar: ${e.message}`, 'error'); } finally { b.disabled = false; }
}

// Arma el PDF del registro y lo deja como el documento por firmar (en SST: aún no es documentación de RRHH)
async function prepararPdf(ctx, ent, participantes, b) {
  if (!participantes.length) { avisar('Agrega los participantes antes de enviar a firmar.', 'error'); return; }
  b.disabled = true;
  try {
    const { pdfEntrega } = await import('../documentos.js?v=38615376');
    const doc = await pdfEntrega(ctx, ent, participantes);
    const archivo = new File([doc.output('blob')], `registro-${ent.id}.pdf`, { type: 'application/pdf' });
    const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'sst', archivo, tabla: 'sst_entregas', registroId: ent.id, tipos: ['application/pdf'] });
    const { error } = await ctx.api.from('sst_entregas').update({ archivo: ruta, firma_casillas: doc.__firmas?.length ? doc.__firmas : null }).eq('id', ent.id);
    if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
    ctx.refrescar();
  } catch (e) { avisar(`No se pudo preparar: ${e.message}`, 'error'); b.disabled = false; }
}

function subirFirmado(ctx, ent, participantes, tipoDoc) {
  if (!participantes.length) { avisar('Agrega los participantes antes de subir el registro.', 'error'); return; }
  const marcaRrhh = tipoDoc && ctx.puede('rrhh', 'crear') && ctx.puede('rrhh', 'editar');
  abrirFormulario({
    titulo: 'Subir registro firmado',
    mensaje: tipoDoc
      ? (marcaRrhh ? `Se guarda el escaneo y ${participantes.length} ${participantes.length === 1 ? 'persona queda' : 'personas quedan'} con "${tipoDoc.nombre}" entregado en RRHH.`
        : `Se guarda el escaneo. No tienes permiso para editar RRHH: "${tipoDoc.nombre}" no se marcará en las fichas.`)
      : 'Se guarda el escaneo y el registro queda firmado.',
    campos: [
      { id: 'archivo', etiqueta: 'Escaneo o foto del registro firmado (PDF, JPG o PNG)', tipo: 'file', accept: ESCANEOS.join(','), requerido: true },
      // El documento de RRHH vence: sin fecha quedaría entregado sin vencimiento
      ...(marcaRrhh && tipoDoc.vence ? [{ id: 'vence', etiqueta: `Vencimiento de "${tipoDoc.nombre}"`, tipo: 'date', requerido: true, valor: ent.vence ?? '' }] : []),
    ],
    textoGuardar: 'Subir',
    alGuardar: async (v) => {
      if (!v.archivo?.size) throw new Error('Elige el archivo.');
      // Va a la carpeta de RRHH (es documentación de cada trabajador); sin permiso de RRHH, a la de SST
      const modulo = ctx.puede('rrhh', 'crear') ? 'rrhh' : 'sst';
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo, archivo: v.archivo, tabla: 'sst_entregas', registroId: ent.id, tipos: ESCANEOS });
      if (v.vence) ent.vence = v.vence;
      const { error } = await ctx.api.from('sst_entregas').update({ archivo: ruta, estado: 'firmado', vence: ent.vence ?? null }).eq('id', ent.id);
      if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
      // El PDF del generador queda reemplazado por el firmado (por firmar no lo usa ninguna ficha de RRHH)
      // (salvo que se haya enviado a firmar por WhatsApp: las solicitudes lo citan como el documento firmado)
      const { count: enviadas } = await ctx.api.from('firma_solicitudes').select('id', { count: 'exact', head: true }).eq('entrega_id', ent.id);
      if (ent.archivo && ent.estado === 'pendiente' && !enviadas) await eliminarArchivo(ctx.api, ent.archivo).catch(() => {});
      let marcadas = 0;
      if (marcaRrhh) {
        for (const p of participantes) if (await marcarDocumento(ctx, p.id, tipoDoc, ent, ruta)) marcadas += 1;
      }
      avisar(marcaRrhh ? `Registro firmado. ${marcadas} de ${participantes.length} fichas actualizadas en RRHH.` : 'Registro firmado.');
      ctx.refrescar();
    },
  });
}

// Deja el documento entregado en la ficha (si no hay uno más reciente)
async function marcarDocumento(ctx, personaId, tipoDoc, ent, ruta) {
  const datos = { estado: 'entregado', fecha: ent.fecha, vence: tipoDoc.vence ? ent.vence : null, archivo: ruta, nota: `Registro de entrega: ${ent.tema}` };
  const { data: doc } = await ctx.api.from('rrhh_documentos').select('id, estado, fecha').eq('empresa_id', ctx.empresa.id)
    .eq('persona_id', personaId).eq('tipo_slug', tipoDoc.slug).is('deleted_at', null).maybeSingle();
  if (doc && doc.estado === 'entregado' && doc.fecha && doc.fecha > ent.fecha) return false;
  const r = doc
    ? await ctx.api.from('rrhh_documentos').update(datos).eq('id', doc.id).select('id')
    : await ctx.api.from('rrhh_documentos').insert({ empresa_id: ctx.empresa.id, persona_id: personaId, tipo_slug: tipoDoc.slug, ...datos }).select('id');
  return !r.error && !!r.data?.length;
}

function reabrir(ctx, ent) {
  abrirFormulario({
    titulo: 'Volver a por firmar',
    mensaje: 'El registro vuelve a editable. El escaneo subido se conserva en las fichas de RRHH que ya lo usan; al subir uno nuevo se reemplaza en el registro.',
    campos: [],
    textoGuardar: 'Volver a por firmar',
    alGuardar: async () => {
      const { error } = await ctx.api.from('sst_entregas').update({ estado: 'pendiente', archivo: null }).eq('id', ent.id);
      if (error) throw new Error(error.message);
      avisar('El registro está de nuevo por firmar.');
      ctx.refrescar();
    },
  });
}
