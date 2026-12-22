// Ficha de una salida médica (SST 017): su carpeta. Archivos (varios, con nombre), licencias, nota interna y datos.
// Ruta: #/sst.salida?id=<salida>
import { el } from '../../../core/ui/dom.js?v=38615376';
import { icono } from '../../../core/ui/iconos.js?v=38615376';
import { boton } from '../../../core/ui/tabla.js?v=38615376';
import { avisar } from '../../../core/ui/aviso.js?v=38615376';
import { fechaLarga, hhmm, sumarDias } from '../../../core/ui/formato.js?v=38615376';
import { tipoSalida, cargarPersonas, nombreTercero } from '../datos.js?v=38615376';
import { cargarLicencias, filaLicencia, formularioLicencia, puedeLicencias } from '../../../core/licencias.js?v=38615376';
import { archivosDe, seccionArchivos, renombrar } from '../salida-archivos.js?v=38615376';
import { formularioSalida, generarDocumento, estilosSalidas, cargarResponsables } from '../salida.js?v=38615376';
import { firmasDe, seccionFirmas, confirmarRehacer } from '../salida-firmas.js?v=38615376';

export default async function vista(ctx) {
  estilosSalidas();
  const volver = el('a', { class: 'volver', href: ctx.ruta('sst.salidas') }, icono('volver', { tam: 16 }), 'Salidas médicas');
  const [{ data: s, error }, personas] = await Promise.all([
    ctx.api.from('sst_salidas').select('*, terceros(razon_social, nombre_fantasia)').eq('id', ctx.params.id).eq('empresa_id', ctx.empresa.id).is('deleted_at', null).maybeSingle(),
    cargarPersonas(ctx, { todas: true }),
  ]);
  if (error) throw error;
  if (!s) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Salida no encontrada'));
  const [archivos, licencias, firmas, responsables] = await Promise.all([archivosDe(ctx, [s.id]), cargarLicencias(ctx, { salidaIds: [s.id] }).catch(() => []),
    firmasDe(ctx, [s]).then((m) => m.get(s.id)), cargarResponsables(ctx, personas).catch(() => [])]);
  const firmaron = [...firmas.values()].filter((f) => f.estado === 'firmada').map((f) => personas.de.get(f.persona_id)?.nombre ?? 'Alguien');
  const p = personas.de.get(s.persona_id);
  const t = tipoSalida(s.tipo);
  const editar = ctx.puede('sst', 'editar');
  const nota = seccionNota(ctx, s, editar);
  // Antes de volver a pintar se guarda la nota que se esté escribiendo
  const refrescar = async () => { await nota.guardar(); ctx.refrescar(); };

  // Documento con membrete: con un accidente fatal no hay salida que firmar
  const documento = async (b) => {
    const v = window.open('', '_blank');   // antes de generar: si no, el teléfono la bloquea
    b.disabled = true; b.classList.add('cargando');
    try {
      const doc = await generarDocumento(ctx, s, p);
      const u = doc.output('bloburl'); if (v) v.location = u; else window.open(u, '_blank', 'noopener');
      avisar('Documento generado: quedó en Archivos. Envíalo a firmar por WhatsApp o imprímelo.'); refrescar();
    } catch (e) { v?.close(); avisar(`No se pudo generar: ${e.message}`, 'error'); b.disabled = false; b.classList.remove('cargando'); }
  };

  const dato = (k, v) => (v ? [el('dt', {}, k), el('dd', {}, v)] : []);
  const datos = el('section', { class: 'ficha sm-sec' }, el('h2', {}, 'Datos'),
    el('dl', { class: 'sm-datos' },
      dato('Fecha', fechaLarga(s.fecha)), dato('Cargo', s.cargo), dato('Área o faena', s.area), dato('Cliente o mandante', nombreTercero(s.terceros)), dato('Qué ocurrió', s.descripcion),
      dato('Síntomas o lesión', [...s.sintomas, s.otro].filter(Boolean).join(', ')),
      dato('Hora de aviso', hhmm(s.hora_aviso)), dato('Hora de salida', hhmm(s.hora_salida)), dato('Centro médico', s.centro), dato('Traslado', s.traslado),
      dato(s.responsable_id ? 'Responsable' : 'Autorizado por', personas.de.get(s.responsable_id)?.nombre ?? s.autorizado_por), dato('Observaciones', s.observaciones)));

  const secLicencias = el('section', { class: 'ficha sm-sec' },
    el('div', { class: 'sm-sec-cab' }, el('h2', {}, 'Licencia u orden de reposo'),
      puedeLicencias(ctx, 'crear') ? boton(licencias.length ? 'Registrar otra (prórroga)' : 'Registrar', { icono: 'mas', onclick: () => formularioLicencia(ctx, {
        personaId: s.persona_id, salidaId: s.id, tipo: t.licencia, desde: licencias[0] ? sumarDias(licencias[0].hasta, 1) : s.fecha, alGuardar: refrescar }) }) : null),
    licencias.length ? el('div', { class: 'lic-lista' }, licencias.map((l) => filaLicencia(ctx, l, refrescar, { alRenombrar: (a) => renombrar(ctx, a, refrescar) })))
      : el('p', { class: 'texto-suave texto-chico' }, 'Sin licencia registrada.'));

  return el('section', { class: 'listado sm-ficha' }, volver,
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('span', { class: `chip ${t.chip}` }, t.nombre), el('h1', {}, p?.nombre ?? 'Persona'), el('p', { class: 'texto-suave' }, `Salida del ${fechaLarga(s.fecha)}`)),
      editar ? el('div', { class: 'listado-acciones' },
        s.tipo && s.tipo !== 'fatal' ? boton(s.pdf_ruta ? 'Rehacer documento' : 'Generar documento', { icono: 'documento', onclick: (ev) => { const b = ev.currentTarget; confirmarRehacer(firmaron, () => documento(b)); } }) : null,
        boton('Editar datos', { icono: 'editar', onclick: () => { nota.guardar(); formularioSalida(ctx, s, personas, { firmaron }); } })) : null),
    s.tipo !== 'comun' ? el('p', { class: `aviso-bandeja${t.critico ? ' sm-aviso-critico' : ''}` }, icono('alerta', { tam: 16 }), t.aviso) : null,
    el('div', { class: 'sm-rejilla' },
      el('div', { class: 'sm-col' }, seccionArchivos(ctx, s, archivos, refrescar), s.tipo && s.tipo !== 'fatal' ? seccionFirmas(ctx, s, personas, responsables, firmas, refrescar) : null, secLicencias),
      el('div', { class: 'sm-col' }, nota.nodo, datos)));
}

// Nota interna: se guarda sola al dejar de escribir y al salir del campo. No sale en el documento.
function seccionNota(ctx, s, editar) {
  const estado = el('span', { class: 'texto-suave texto-chico', 'aria-live': 'polite' }, 'Interna: no sale en el documento.');
  let guardada = s.nota ?? ''; let reloj = null; let cola = Promise.resolve();
  const guardar = () => {
    clearTimeout(reloj);
    cola = cola.then(async () => {
      const v = area.value.trim();
      if (v === guardada) return;
      estado.textContent = 'Guardando…';
      const { data, error } = await ctx.api.from('sst_salidas').update({ nota: v || null }).eq('id', s.id).select('id');
      if (error || !data.length) { estado.textContent = 'No se guardó la nota.'; avisar(error?.message ?? 'No tienes permiso para cambiar la nota.', 'error'); return; }
      guardada = v; s.nota = v || null; estado.textContent = 'Nota guardada.';
    });
    return cola;
  };
  const area = Object.assign(el('textarea', { class: 'campo', rows: 6, maxlength: 5000, readonly: !editar, 'aria-label': 'Nota', placeholder: editar ? 'Ej.: control el lunes, falta el certificado de alta…' : 'Sin nota.',
    oninput: () => { clearTimeout(reloj); reloj = setTimeout(guardar, 1200); }, onblur: guardar }), { value: guardada });
  return { nodo: el('section', { class: 'ficha sm-sec' }, el('h2', {}, 'Nota'), area, estado), guardar };
}
