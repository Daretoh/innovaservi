// Salida médica: formulario y documento con membrete. Los usan la lista (vistas/salidas.js) y la ficha (vistas/salida.js).
import { el } from '../../core/ui/dom.js?v=a871fc9a';
import { abrirFormulario } from '../../core/ui/modal.js?v=a871fc9a';
import { avisar } from '../../core/ui/aviso.js?v=a871fc9a';
import { subirArchivo, eliminarArchivo } from '../../core/adjuntos.js?v=a871fc9a';
import { hoyISO, hhmm } from '../../core/ui/formato.js?v=a871fc9a';
import { SINTOMAS, TRASLADOS, TIPOS_SALIDA, tipoSalida, cargarClientes } from './datos.js?v=a871fc9a';

const ahora = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(Math.floor(d.getMinutes() / 5) * 5).padStart(2, '0')}`; };

// Las carpetas usan los estilos de Documentos preventivos (sd-*) y los propios (sm-*)
// Quiénes pueden ser responsables: de capataz hacia arriba, según el cargo de su ficha (lo decide la base)
export async function cargarResponsables(ctx, personas) {
  const { data, error } = await ctx.api.rpc('sst_responsables', { p_empresa: ctx.empresa.id });
  if (error) throw new Error(error.message);
  return data.map((x) => personas.de.get(x.persona_id)).filter(Boolean).sort((a, b) => a.nombre.localeCompare(b.nombre));
}
export const opcionesResponsable = (responsables) => responsables.map((p) => [p.id, `${p.nombre}${p.cargo ? ` · ${p.cargo}` : ''}`]);

export function estilosSalidas() {
  for (const [id, f] of [['sst-documentos-css', './documentos.css'], ['sst-salidas-css', './salidas.css']]) {
    if (!document.getElementById(id)) document.head.append(el('link', { id, rel: 'stylesheet', href: new URL(f, import.meta.url).href }));
  }
}

// Genera el documento, lo guarda entre los archivos de la salida y reemplaza el anterior
export async function generarDocumento(ctx, s, persona) {
  const { pdfSalida } = await import('./documentos.js?v=a871fc9a');
  const doc = await pdfSalida(ctx, s, persona);
  const archivo = new File([doc.output('blob')], `Salida médica ${s.fecha}.pdf`, { type: 'application/pdf' });
  const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'sst', archivo, tabla: 'sst_salidas', registroId: s.id });
  const { error } = await ctx.api.from('sst_salidas').update({ pdf_ruta: ruta, firma_casillas: doc.__firmas ?? [] }).eq('id', s.id);
  if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
  s.firma_casillas = doc.__firmas ?? [];
  // El anterior sale de la carpeta (queda en la base, como todo lo que se quita)
  if (s.pdf_ruta) await ctx.api.from('adjuntos').update({ deleted_at: new Date().toISOString() }).eq('empresa_id', ctx.empresa.id).eq('ruta', s.pdf_ruta);
  return doc;
}

// firmaron: nombres de quienes ya firmaron el documento vigente (no se rehace solo)
export async function formularioSalida(ctx, s, personas, { tipo = '', firmaron = [] } = {}) {
  let responsables = []; let clientes = [];
  try { [responsables, clientes] = await Promise.all([cargarResponsables(ctx, personas), cargarClientes(ctx)]); } catch (e) { avisar(e.message, 'error'); }
  const actual = personas.de.get(s?.responsable_id);
  if (actual && !responsables.includes(actual)) responsables.unshift(actual);
  const activas = personas.lista.filter((p) => p.estado === 'activo' || p.id === s?.persona_id);
  abrirFormulario({
    titulo: s ? 'Datos de la salida médica' : 'Nueva salida médica',
    campos: [
      { id: 'tipo', etiqueta: 'Tipo', requerido: true, opciones: [['', 'Elige…'], ...TIPOS_SALIDA.map((t) => [t.k, t.nombre])], valor: s?.tipo ?? tipo,
        alCambiar: ({ valor, estado }) => estado(valor ? tipoSalida(valor).aviso : '', tipoSalida(valor).critico ? 'mal' : '') },
      { id: 'persona_id', etiqueta: 'Trabajador', requerido: true, opciones: [['', 'Elige…'], ...activas.map((p) => [p.id, `${p.nombre}${p.rut ? ` · ${p.rut}` : ''}`])], valor: s?.persona_id ?? '' },
      { id: 'fecha', etiqueta: 'Fecha', tipo: 'date', requerido: true, valor: s?.fecha ?? hoyISO() },
      { id: 'area', etiqueta: 'Área o faena', valor: s?.area ?? '' },
      { id: 'tercero_id', etiqueta: 'Cliente o mandante donde ocurrió', opciones: [['', 'Ninguno (fuera de una faena)'], ...clientes.map((c) => [c.id, c.nombre])], valor: s?.tercero_id ?? '',
        ayuda: 'Los accidentes y la enfermedad profesional cuentan en la Estadística, también en la de este mandante.' },
      { id: 'descripcion', etiqueta: 'Qué ocurrió', tipo: 'textarea', valor: s?.descripcion ?? '', ayuda: 'Obligatorio en accidentes y enfermedad profesional.' },
      { id: 'sintomas', etiqueta: 'Síntomas informados', tipo: 'checks', opciones: SINTOMAS.map((x) => [x, x]), valor: s?.sintomas ?? [] },
      { id: 'otro', etiqueta: 'Otro síntoma o lesión', valor: s?.otro ?? '' },
      { id: 'hora_aviso', etiqueta: 'Hora de aviso', tipo: 'time', valor: s ? hhmm(s.hora_aviso) : ahora() },
      { id: 'hora_salida', etiqueta: 'Hora de salida', tipo: 'time', valor: s ? hhmm(s.hora_salida) : ahora() },
      { id: 'centro', etiqueta: 'Centro médico (si corresponde)', valor: s?.centro ?? '' },
      { id: 'traslado', etiqueta: 'Traslado', opciones: [['', 'Elige…'], ...TRASLADOS.map((t) => [t, t])], valor: s?.traslado ?? '' },
      { id: 'responsable_id', etiqueta: 'Responsable que firma', opciones: [['', 'Elige…'], ...opcionesResponsable(responsables)], valor: s?.responsable_id ?? '',
        ayuda: `De capataz hacia arriba. Firma por WhatsApp junto con el trabajador.${s?.autorizado_por && !s.responsable_id ? ` Antes decía: ${s.autorizado_por}.` : ''}` },
      { id: 'observaciones', etiqueta: 'Observaciones (salen en el documento)', valor: s?.observaciones ?? '' },
    ],
    textoGuardar: s ? 'Guardar' : 'Crear',
    alGuardar: async (v) => {
      if (v.tipo === 'comun') { if (!v.sintomas.length && !v.otro.trim()) throw new Error('Marca al menos un síntoma.'); }
      else if (!v.descripcion.trim()) throw new Error('Escribe qué ocurrió.');
      const p = personas.de.get(v.persona_id);
      const datos = {
        tipo: v.tipo, persona_id: v.persona_id, fecha: v.fecha, cargo: s?.persona_id === v.persona_id ? s.cargo : p?.cargo ?? null, area: v.area.trim() || null, tercero_id: v.tercero_id || null, sintomas: v.sintomas, otro: v.otro.trim() || null,
        descripcion: v.descripcion.trim() || null, hora_aviso: v.hora_aviso || null, hora_salida: v.hora_salida || null, centro: v.centro.trim() || null,
        traslado: v.traslado || null, responsable_id: v.responsable_id || null, autorizado_por: personas.de.get(v.responsable_id)?.nombre ?? (s?.responsable_id ? null : s?.autorizado_por ?? null), observaciones: v.observaciones.trim() || null,
      };
      const r = s
        ? await ctx.api.from('sst_salidas').update(datos).eq('id', s.id).select('*').single()
        : await ctx.api.from('sst_salidas').insert({ ...datos, empresa_id: ctx.empresa.id }).select('*').single();
      if (r.error) throw new Error(r.error.message);
      if (s) {
        // El documento se rehace solo con los cambios, salvo que alguien ya lo haya firmado
        let nota = 'Guardado.';
        if (s.pdf_ruta && firmaron.length) nota = 'Guardado. El documento firmado no cambia: usa "Rehacer documento" si hay que firmarlo de nuevo.';
        else if (s.pdf_ruta && r.data.tipo !== 'fatal') { try { await generarDocumento(ctx, r.data, p); nota = 'Guardado, y el documento quedó al día.'; } catch (e) { nota = `Guardado, pero no se pudo rehacer el documento: ${e.message}`; } }
        avisar(nota); ctx.refrescar();
      }
      else { avisar('Salida creada: agrega aquí sus archivos.'); location.hash = ctx.ruta('sst.salida', { id: r.data.id }); }
    },
  });
  // Con el tipo ya elegido, muestra de entrada lo que corresponde hacer
  if (s?.tipo || tipo) [...document.querySelectorAll('dialog[open] select[name="tipo"]')].at(-1)?.dispatchEvent(new Event('change'));
}
