// Un documento de empresa: versiones (la vigente arriba), subir una nueva y ajustes del documento.
// Ruta: #/acreditacion.tipo?id=<tipo>
import { el } from '../../../core/ui/dom.js?v=7092fa90';
import { icono } from '../../../core/ui/iconos.js?v=7092fa90';
import { boton } from '../../../core/ui/tabla.js?v=7092fa90';
import { abrirFormulario } from '../../../core/ui/modal.js?v=7092fa90';
import { leerVence } from '../../../core/ui/leer-vence.js?v=7092fa90';
import { avisar } from '../../../core/ui/aviso.js?v=7092fa90';
import { subirArchivo, eliminarArchivo } from '../../../core/adjuntos.js?v=7092fa90';
import { fechaLarga, hoyISO } from '../../../core/ui/formato.js?v=7092fa90';
import { cargarDocumentos, estadoVersion, vigentes, CHIP, textoEstado } from '../datos.js?v=7092fa90';
import { abrir } from './documentos.js?v=7092fa90';
import { avisosIA } from '../../../core/ui/avisos-ia.js?v=7092fa90';
import { ubicacion } from '../../../core/ui/ubicacion.js?v=7092fa90';
import { puedeVerPrevencion, sugerirPreventivo, nombrePreventivo, firmasDePreventivo } from '../preventivo.js?v=7092fa90';

const ARCHIVOS = ['application/pdf', 'image/jpeg', 'image/png',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

export default async function vista(ctx) {
  const { carpetas, tipos, preventivos } = await cargarDocumentos(ctx);
  const t = tipos.find((x) => x.id === ctx.params.id);
  const volver = el('a', { class: 'volver', href: ctx.ruta('acreditacion.documentos') }, icono('volver', { tam: 16 }), 'Documentos de empresa');
  if (!t) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Documento no encontrado'));
  if (t.preventivo && !t.preventivo.sinPermiso) return vistaPreventivo(ctx, t, carpetas, tipos, preventivos, volver);
  const vig = new Set(vigentes(t, t.docs).map((d) => d.id));
  const versiones = [...t.docs].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.created_at.localeCompare(a.created_at));

  const eliminar = (d) => abrirFormulario({
    titulo: 'Eliminar versión', mensaje: `Se elimina la versión del ${fechaLarga(d.fecha)}${d.titular ? ` (${d.titular})` : ''} y su archivo.`, campos: [], textoGuardar: 'Eliminar',
    alGuardar: async () => {
      const { error } = await ctx.api.from('acr_documentos').update({ deleted_at: new Date().toISOString() }).eq('id', d.id);
      if (error) throw new Error(error.message);
      if (d.archivo && ctx.puede('acreditacion', 'eliminar')) await eliminarArchivo(ctx.api, d.archivo).catch(() => {});
      avisar('Versión eliminada.'); ctx.refrescar();
    },
  });

  const filas = versiones.map((d) => {
    const e = estadoVersion(d, t);
    return el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' },
        el('strong', {}, `${d.titular ? `${d.titular} · ` : ''}${fechaLarga(d.fecha)}`),
        el('span', { class: 'texto-suave texto-chico' }, [d.vence ? `vence ${fechaLarga(d.vence)}` : null, d.nota, d.archivo ? null : 'sin archivo'].filter(Boolean).join(' · '))),
      vig.has(d.id) ? el('span', { class: `chip ${CHIP[e.k][0]}` }, textoEstado(e)) : el('span', { class: 'chip chip-na' }, 'Anterior'),
      el('div', { class: 'doc-acciones' },
        d.archivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver', 'aria-label': 'Ver archivo', onclick: () => abrir(ctx, d.archivo) }, icono('ojo', { tam: 16 })) : null,
        ctx.puede('acreditacion', 'editar') ? el('button', { type: 'button', class: 'boton-icono', title: 'Eliminar', 'aria-label': 'Eliminar versión', onclick: () => eliminar(d) }, icono('basura', { tam: 16 })) : null));
  });

  const acciones = [];
  if (ctx.puede('acreditacion', 'crear')) acciones.push(boton('Subir nueva versión', { icono: 'descargar', tipo: 'primario', onclick: () => subirVersion(ctx, t) }));
  if (ctx.puede('acreditacion', 'editar')) acciones.push(boton('Ajustes', { icono: 'editar', onclick: () => ajustes(ctx, t, carpetas, tipos, preventivos) }));
  // ¿Es un documento que la empresa redacta? Sugerir ligarlo a su preventivo (así vive en un solo lugar)
  const ligados = new Set(tipos.map((x) => x.sst_documento_id).filter(Boolean));
  const sug = !t.preventivo && puedeVerPrevencion(ctx) && ctx.puede('acreditacion', 'editar') ? sugerirPreventivo(t, preventivos, ligados) : null;

  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, t.nombre),
        ubicacion({ vive: [{ texto: 'Acreditación' }, { texto: 'Documentos de empresa', href: ctx.ruta('acreditacion.documentos') }, { texto: carpetas.find((c) => c.id === t.carpeta_id)?.nombre ?? 'Sin carpeta' }] }),
        t.preventivo?.sinPermiso ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Este documento vive en Prevención SST: para ver su versión vigente y editarlo necesitas ver Prevención SST.') : null,
        el('p', { class: 'texto-suave' }, [
        t.vence ? `vence · aviso ${t.dias_aviso} días antes` : 'no vence', t.multi ? 'varios vigentes (uno por titular)' : null, t.activo ? null : 'desactivado'].filter(Boolean).join(' · '))),
      el('div', { class: 'listado-acciones' }, el('span', { class: `chip ${CHIP[t.estado.k][0]}` }, textoEstado(t.estado)), acciones)),
    sug ? el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, '¿Es el mismo documento de Prevención?'),
      el('p', {}, 'En Prevención SST → Documentos preventivos está ', el('strong', {}, nombrePreventivo(sug)), ` (carpeta ${sug.carpeta}). Si es el mismo, lígalo: vivirá solo allá (se edita y se versiona en un lugar) y aquí se verá su versión vigente, su estado y quién lo firmó. Lo subido aquí queda como historial.`),
      el('div', { class: 'listado-acciones' }, boton('Ligar a ese documento', { icono: 'enlace', tipo: 'primario', onclick: (ev) => ligar(ctx, t, sug.id, ev.currentTarget) }),
        boton('Elegir otro', { icono: 'editar', onclick: () => ajustes(ctx, t, carpetas, tipos, preventivos) }))) : null,
    await avisosIA(ctx, { origen: 'acreditacion', documentos: versiones.map((d) => d.id) }),
    el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, `Versiones (${versiones.length})`),
      filas.length ? filas : el('p', { class: 'texto-suave' }, 'Aún no hay archivos.')));
}

export function subirVersion(ctx, t) {
  abrirFormulario({
    titulo: `Subir · ${t.nombre}`,
    mensaje: t.multi ? 'Este documento admite varios vigentes: indica a quién corresponde. Una versión nueva del mismo titular reemplaza a la anterior.' : 'La versión nueva pasa a ser la vigente; las anteriores quedan en el historial.',
    campos: [
      { id: 'archivo', etiqueta: 'Archivo (PDF, imagen, Word o Excel; hasta 25 MB)', tipo: 'file', accept: ARCHIVOS.join(','), requerido: true },
      ...(t.multi ? [{ id: 'titular', etiqueta: '¿A quién corresponde?', requerido: true, ayuda: 'Ej.: la empresa, un socio.' }] : [{ id: 'titular', etiqueta: 'Detalle (opcional)' }]),
      { id: 'fecha', etiqueta: 'Fecha del documento', tipo: 'date', requerido: true, valor: hoyISO() },
      ...(t.vence ? [{ id: 'vence', etiqueta: 'Vence', tipo: 'date', requerido: true, accion: leerVence({ tipo: /vigencia/i.test(t.nombre) ? 'vigencia' : t.id, emision: 'fecha', fuentes: async (x) => [x.archivo], ia: { api: ctx.api, empresaId: ctx.empresa.id, modulo: 'acreditacion' } }) }] : []),
      { id: 'nota', etiqueta: 'Nota' },
    ],
    textoGuardar: 'Subir',
    alGuardar: async (v) => {
      if (!v.archivo?.size) throw new Error('Elige el archivo.');
      if (v.vence && v.vence < v.fecha) throw new Error('El vencimiento no puede ser anterior a la fecha del documento.');
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'acreditacion', archivo: v.archivo, tabla: 'acr_documentos', tipos: ARCHIVOS });
      const { error } = await ctx.api.from('acr_documentos').insert({
        empresa_id: ctx.empresa.id, tipo_id: t.id, titular: v.titular.trim() || null, fecha: v.fecha, vence: v.vence || null, archivo: ruta, nota: v.nota.trim() || null,
      });
      if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
      avisar('Versión subida.'); ctx.refrescar();
    },
  });
}

function ajustes(ctx, t, carpetas, tipos = [], preventivos = new Map()) {
  // Dónde vive: se sube aquí, o es un documento preventivo (vive y se edita en Prevención SST)
  const otros = new Set(tipos.filter((x) => x.id !== t.id).map((x) => x.sst_documento_id).filter(Boolean));
  const opcionesPrev = [...preventivos.values()].filter((p) => !otros.has(p.id) && (p.activo || p.id === t.sst_documento_id))
    .sort((a, b) => a.carpeta.localeCompare(b.carpeta) || nombrePreventivo(a).localeCompare(nombrePreventivo(b)))
    .map((p) => [p.id, `${p.carpeta} › ${nombrePreventivo(p)}`]);
  const conPrev = puedeVerPrevencion(ctx) && (opcionesPrev.length > 0 || !!t.sst_documento_id);
  abrirFormulario({
    titulo: `Ajustes · ${t.nombre}`,
    campos: [
      ...(conPrev ? [{ id: 'sst_documento_id', etiqueta: 'Dónde vive este documento', opciones: [['', 'Aquí: sus archivos se suben en Acreditación'], ...opcionesPrev], valor: t.sst_documento_id ?? '',
        ayuda: 'Si la empresa lo redacta (PTS, matriz, programa, procedimiento), elige su documento preventivo: vivirá solo en Prevención SST y aquí se verá ligado.' }] : []),
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: t.nombre },
      { id: 'carpeta_id', etiqueta: 'Carpeta', opciones: carpetas.map((c) => [c.id, c.nombre]), valor: t.carpeta_id },
      { id: 'vence', etiqueta: '¿Vence?', opciones: [['no', 'No'], ['si', 'Sí']], valor: t.vence ? 'si' : 'no' },
      { id: 'dias_aviso', etiqueta: 'Avisar días antes del vencimiento', tipo: 'number', valor: String(t.dias_aviso) },
      { id: 'multi', etiqueta: '¿Varios vigentes a la vez?', opciones: [['no', 'No'], ['si', 'Sí, uno por titular']], valor: t.multi ? 'si' : 'no' },
      { id: 'activo', etiqueta: 'Estado', opciones: [['true', 'Activo'], ['false', 'Desactivado (no aparece en la lista)']], valor: String(t.activo) },
    ],
    alGuardar: async (v) => {
      const { error } = await ctx.api.from('acr_tipos').update({
        nombre: v.nombre.trim(), carpeta_id: v.carpeta_id, vence: v.vence === 'si', dias_aviso: Math.min(365, Math.max(0, Number(v.dias_aviso) || 0)),
        multi: v.multi === 'si', activo: v.activo === 'true',
        ...(conPrev ? { sst_documento_id: v.sst_documento_id || null } : {}),
      }).eq('id', t.id);
      if (error) throw new Error(error.code === '23505' ? 'Ya existe ese documento en la carpeta.' : error.message);
      avisar('Ajustes guardados.'); ctx.refrescar();
    },
  });
}

async function ligar(ctx, t, sstId, b) {
  if (b) b.disabled = true;
  const { error } = await ctx.api.from('acr_tipos').update({ sst_documento_id: sstId }).eq('id', t.id);
  if (error) { if (b) b.disabled = false; avisar(error.code === '23505' ? 'Ese documento preventivo ya está ligado a otro documento de empresa.' : error.message, 'error'); return; }
  avisar('Ligado: ahora vive en Prevención y aquí se ve su versión vigente.'); ctx.refrescar();
}

// Documento ligado a un preventivo (Acreditación 005): vive en Prevención SST; aquí su versión vigente, el estado,
// el mismo editor, quién lo firmó y lo que se subió aquí antes de ligarlo
async function vistaPreventivo(ctx, t, carpetas, tipos, preventivos, volver) {
  const p = t.preventivo;
  const carpetaAcr = carpetas.find((c) => c.id === t.carpeta_id)?.nombre ?? 'Sin carpeta';
  const vig = p.versiones[0];
  const fichaPrev = ctx.ruta('sst.documentos', { id: p.id });
  const firmas = await firmasDePreventivo(ctx, p).catch(() => []);
  const filaV = (v, vigente) => el('div', { class: 'doc-fila' },
    el('div', { class: 'doc-nombre' }, el('strong', {}, `Versión ${v.version} · ${fechaLarga(v.fecha)}`),
      el('span', { class: 'texto-suave texto-chico' }, [v.aprobado_por ? `aprobó ${v.aprobado_por}` : null, v.cambios].filter(Boolean).join(' · '))),
    vigente ? el('span', { class: `chip ${CHIP[t.estado.k][0]}` }, textoEstado(t.estado)) : el('span', { class: 'chip chip-na' }, 'Anterior'),
    el('div', { class: 'doc-acciones' }, v.archivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver', 'aria-label': 'Ver archivo', onclick: () => abrir(ctx, v.archivo) }, icono('ojo', { tam: 16 })) : null));
  const filaF = (g) => {
    const href = g.lote ? ctx.ruta('sst.lote', { id: g.lote, doc: g.clave }) : ctx.ruta('sst.entrega', { id: g.primero.id });
    const ok = g.lote ? g.docFirmados === g.docTotal : g.primero.estado === 'firmado';
    return el('a', { class: 'doc-fila', href },
      el('div', { class: 'doc-nombre' }, el('strong', {}, `${fechaLarga(g.fecha)} · ${g.primero.tema}`),
        el('span', { class: 'texto-suave texto-chico' }, [g.primero.relator ? `relator ${g.primero.relator}` : null,
          g.lote ? `${g.docTotal} trabajador${g.docTotal === 1 ? '' : 'es'}` : `${g.personas} persona${g.personas === 1 ? '' : 's'}`].filter(Boolean).join(' · '))),
      el('span', { class: `chip ${ok ? 'chip-ok' : 'chip-prox'}` }, g.lote ? `${g.docFirmados}/${g.docTotal} firmados` : ok ? 'Firmado' : 'Por firmar'),
      icono('derecha', { tam: 16 }));
  };
  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, t.nombre),
        ubicacion({
          vive: [{ texto: 'Prevención SST' }, { texto: 'Documentos preventivos', href: ctx.ruta('sst.documentos') }, { texto: p.carpeta }, { texto: nombrePreventivo(p), href: fichaPrev }],
          tambien: [[{ texto: 'Acreditación' }, { texto: 'Documentos de empresa', href: ctx.ruta('acreditacion.documentos') }, { texto: carpetaAcr }]],
        })),
      el('div', { class: 'listado-acciones' },
        el('span', { class: `chip ${CHIP[t.estado.k][0]}` }, textoEstado(t.estado)),
        vig?.archivo ? boton('Ver vigente', { icono: 'ojo', onclick: () => abrir(ctx, vig.archivo) }) : null,
        el('a', { class: 'boton boton-primario', href: ctx.ruta('sst.editar', { id: p.id }) }, icono('editar', { tam: 16 }),
          ctx.puede('sst', 'crear') || ctx.puede('sst', 'editar') ? (p.borrador ? 'Seguir editando' : 'Editar') : 'Ver documento'),
        ctx.puede('acreditacion', 'editar') ? boton('Ajustes', { icono: 'ajustes', onclick: () => ajustes(ctx, t, carpetas, tipos, preventivos) }) : null)),
    p.borrador ? el('p', { class: 'aviso-bandeja' }, icono('editar', { tam: 16 }), 'Hay un borrador en el editor sin guardar como versión.') : null,
    await avisosIA(ctx, { origen: 'sst', documentos: [p.id] }),
    el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, 'Versión vigente'),
      vig ? filaV(vig, true) : el('p', { class: 'texto-suave' }, 'Aún no tiene versión en Prevención. Ábrelo en el editor para escribirlo o sube su archivo en Prevención.'),
      p.versiones.length > 1 ? el('details', { class: 'doc-anteriores' },
        el('summary', {}, icono('abajo', { tam: 14 }), `Versiones anteriores (${p.versiones.length - 1})`),
        p.versiones.slice(1).map((v) => filaV(v, false))) : null,
      el('p', { class: 'texto-suave texto-chico' }, 'Las versiones se guardan en Prevención: al editarlo o subir una versión allá, aquí se ve al tiro.')),
    el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, `Quién lo firmó (${firmas.length} ${firmas.length === 1 ? 'entrega' : 'entregas'})`),
      firmas.length ? firmas.map(filaF) : el('p', { class: 'texto-suave' }, 'Aún no se entrega para firmar. Las entregas se hacen en Prevención SST → Registros de entrega.')),
    t.propios.length ? el('details', { class: 'ficha doc-grupo doc-anteriores' },
      el('summary', {}, icono('abajo', { tam: 14 }), `Subidos aquí antes de ligarlo (${t.propios.length})`),
      el('p', { class: 'texto-suave texto-chico' }, 'Historial: ya no cuentan para el estado; manda la versión de Prevención.'),
      [...t.propios].sort((a, b) => b.fecha.localeCompare(a.fecha)).map((d) => el('div', { class: 'doc-fila' },
        el('div', { class: 'doc-nombre' }, el('strong', {}, `${d.titular ? `${d.titular} · ` : ''}${fechaLarga(d.fecha)}`), el('span', { class: 'texto-suave texto-chico' }, d.nota ?? '')),
        el('div', { class: 'doc-acciones' }, d.archivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver', 'aria-label': 'Ver archivo', onclick: () => abrir(ctx, d.archivo) }, icono('ojo', { tam: 16 })) : null)))) : null);
}
