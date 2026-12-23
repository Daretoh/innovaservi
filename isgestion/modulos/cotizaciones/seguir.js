// Seguimiento de las cotizaciones enviadas (Cotizaciones 016): cada enviada tiene un próximo contacto (a los 3 días de
// enviada y luego el que se elija al anotar). La lista lo muestra y "Anotar contacto" deja el registro; WhatsApp abre
// la conversación con el cliente y un texto listo. "Aceptó" o "No le interesa" cambian el estado de la cotización.
import { el } from '../../core/ui/dom.js?v=611b4517';
import { abrirFormulario } from '../../core/ui/modal.js?v=611b4517';
import { avisar } from '../../core/ui/aviso.js?v=611b4517';
import { fechaCorta, hoyISO, diaLocal } from '../../core/ui/formato.js?v=611b4517';
import { numeroTexto } from './datos.js?v=611b4517';

export const RESULTADOS = [['sin_respuesta', 'No respondió'], ['lo_piensa', 'Lo está pensando'], ['pide_cambios', 'Pide cambios'], ['acepta', 'Aceptó'], ['no_le_interesa', 'No le interesa']];
const MEDIOS = [['whatsapp', 'WhatsApp'], ['llamada', 'Llamada'], ['correo', 'Correo'], ['presencial', 'En persona'], ['otro', 'Otro']];
const nombreResultado = Object.fromEntries(RESULTADOS);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const masDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

// Mapa cotizacion_id → fila de cot_por_seguir (solo enviadas)
export async function cargarPorSeguir(ctx) {
  const { data } = await ctx.api.from('cot_por_seguir').select('*').eq('empresa_id', ctx.empresa.id);
  return new Map((data ?? []).map((f) => [f.cotizacion_id, f]));
}

const dias = (iso) => Math.round((new Date(`${iso}T12:00:00`) - new Date(`${hoyISO()}T12:00:00`)) / 864e5);

// Chip para la lista: "Seguir hoy", "Atrasada 4 días", "Seguir el 18-dic"
export function chipSeguir(f) {
  if (!f?.proximo) return null;
  const d = dias(f.proximo);
  const texto = d < 0 ? `Seguir: atrasada ${-d} ${-d === 1 ? 'día' : 'días'}` : d === 0 ? 'Seguir hoy' : `Seguir el ${fechaCorta(f.proximo)}`;
  const ultimo = f.ultimo_at ? `Último contacto ${fechaCorta(diaLocal(f.ultimo_at))}: ${nombreResultado[f.ultimo_resultado]}${f.ultima_nota ? ` · ${f.ultima_nota}` : ''}` : 'Sin contactos desde que se envió';
  return el('span', { class: `chip ${d <= 0 ? 'chip-venc' : 'chip-pend'} cot-seguir`, title: ultimo }, texto);
}

export const tocaSeguir = (f) => !!f?.proximo && dias(f.proximo) <= 0;

// Enlace de WhatsApp al cliente con el texto de seguimiento (null si no hay teléfono)
export function waSeguimiento(ctx, c) {
  let d = String(c.cliente_telefono ?? '').replace(/\D/g, '');
  if (d.length === 8) d = `9${d}`;
  if (d.length === 9) d = `56${d}`;
  if (d.length < 11) return null;
  const nombre = (c.cliente_contacto || c.cliente_nombre || '').split(' ')[0];
  const texto = `Hola${nombre ? ` ${nombre}` : ''}, te escribo de ${ctx.empresa.nombre_fantasia || ctx.empresa.razon_social} por la cotización N° ${numeroTexto(c.numero)} que te enviamos. ¿Pudiste revisarla? Si quieres ajustamos algo o coordinamos la instalación.`;
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
}

// Motivos de pérdida (Cotizaciones 018): los mismos que acepta la base
export const MOTIVOS_PERDIDA = [
  ['precio', 'Precio alto'], ['otro_proveedor', 'Se fue con otro taller o proveedor'], ['sin_respuesta', 'No respondió nunca'],
  ['no_necesita', 'Ya no lo necesita o lo postergó'], ['plazo', 'Plazo de entrega'], ['sin_producto', 'No tenemos el producto'], ['otro', 'Otro'],
];
export const nombreMotivo = Object.fromEntries(MOTIVOS_PERDIDA);
// Pasos típicos para sugerir al escribir
const PASOS = ['Preguntar si la revisó', 'Llamar por teléfono', 'Mandar fotos de trabajos parecidos', 'Mandar versión con cambios',
  'Ofrecer otra fecha', 'Confirmar fecha de instalación', 'Último intento antes de darla por perdida'];

// Quiénes pueden ser responsables (ven Cotizaciones en la empresa)
export async function cargarResponsables(ctx) {
  const { data } = await ctx.api.rpc('cot_responsables', { p_empresa: ctx.empresa.id });
  return data ?? [];
}

// Rechazar o dar por perdida con su motivo (la base no deja sin él)
export function darPorPerdida(ctx, c, alListo, { titulo } = {}) {
  abrirFormulario({
    titulo: titulo ?? `Dar por perdida la N° ${numeroTexto(c.numero)}`,
    mensaje: c.cliente_nombre ?? '',
    campos: [
      { id: 'motivo', etiqueta: 'Por qué se perdió', opciones: [['', 'Elegir…'], ...MOTIVOS_PERDIDA], valor: '' },
      { id: 'nota', etiqueta: 'Nota', tipo: 'textarea', ayuda: 'Obligatoria si el motivo es Otro. Ej.: lo cotizó en otro lado a $2,9 M.' },
    ],
    textoGuardar: 'Dar por perdida',
    alGuardar: async (v) => {
      if (!v.motivo) throw new Error('Elige por qué se perdió.');
      if (v.motivo === 'otro' && !v.nota?.trim()) throw new Error('Con "Otro" escribe el motivo en la nota.');
      const { error } = await ctx.api.rpc('cot_dar_por_perdida', { p_cotizacion: c.id, p_motivo: v.motivo, p_nota: v.nota?.trim() || null });
      if (error) throw new Error(error.message);
      avisar('Cotización dada por perdida.');
      alListo?.();
    },
  });
}

// Anotar un contacto: qué pasó, el próximo paso, cuándo y quién (Cotizaciones 018). seg = fila de cot_por_seguir.
// "Aceptó" deja la cotización aceptada; "No le interesa" pide el motivo y la deja perdida. alListo() refresca.
export async function anotarContacto(ctx, c, alListo, seg = null) {
  const responsables = await cargarResponsables(ctx);
  const actual = seg?.responsable ?? ctx.usuario?.id ?? '';
  const opcionesResp = responsables.map((u) => [u.user_id, u.nombre]);
  if (!opcionesResp.some(([id]) => id === actual)) opcionesResp.unshift(['', 'Dejar como está']);
  abrirFormulario({
    titulo: `Seguimiento de la N° ${numeroTexto(c.numero)}`,
    campos: [
      { id: 'medio', etiqueta: 'Cómo lo contactaste', opciones: MEDIOS, valor: 'whatsapp' },
      { id: 'resultado', etiqueta: 'Qué pasó', opciones: RESULTADOS, valor: 'sin_respuesta', alCambiar: ({ valor }) => mostrarSegun(valor),
        ayuda: '"Aceptó" deja la cotización aceptada. "No le interesa" la da por perdida y pide el motivo.' },
      { id: 'nota', etiqueta: 'Nota (opcional)', tipo: 'textarea' },
      { id: 'paso', etiqueta: 'Próximo paso', sugerencias: PASOS, valor: '', ayuda: 'Qué hay que hacer la próxima vez. Ej.: Llamar por teléfono.' },
      { id: 'proximo', etiqueta: 'Cuándo', opciones: [['1', 'Mañana'], ['4', 'En 4 días'], ['8', 'En 8 días'], ['15', 'En 15 días'], ['30', 'En un mes'], ['', 'No seguir más']], valor: '4' },
      { id: 'responsable', etiqueta: 'Responsable', opciones: opcionesResp, valor: opcionesResp.some(([id]) => id === actual) ? actual : '' },
      { id: 'motivo', etiqueta: 'Por qué no le interesa', opciones: [['', 'Elegir…'], ...MOTIVOS_PERDIDA], valor: '' },
    ],
    textoGuardar: 'Anotar',
    alGuardar: async (v) => {
      const cierra = v.resultado === 'acepta' || v.resultado === 'no_le_interesa';
      if (v.resultado === 'no_le_interesa' && !v.motivo) throw new Error('Elige por qué no le interesa.');
      if (v.resultado === 'no_le_interesa' && v.motivo === 'otro' && !v.nota?.trim()) throw new Error('Con "Otro" escribe el motivo en la nota.');
      if (!cierra && v.proximo && !v.paso?.trim()) throw new Error('Escribe el próximo paso.');
      const { error } = await ctx.api.from('cot_contactos').insert({
        empresa_id: ctx.empresa.id, cotizacion_id: c.id, medio: v.medio, resultado: v.resultado,
        nota: v.nota?.trim() || null, proximo: cierra || !v.proximo ? null : masDias(Number(v.proximo)),
        paso: cierra ? null : v.paso?.trim() || null, responsable: cierra ? null : v.responsable || null,
      });
      if (error) throw new Error(error.message);
      if (v.resultado === 'acepta') {
        const { error: e2 } = await ctx.api.from('cot_cotizaciones').update({ estado: 'aceptada', respondida_at: new Date().toISOString() }).eq('id', c.id);
        if (e2) throw new Error(e2.message);
      } else if (v.resultado === 'no_le_interesa') {
        const { error: e2 } = await ctx.api.rpc('cot_dar_por_perdida', { p_cotizacion: c.id, p_motivo: v.motivo, p_nota: v.nota?.trim() || null });
        if (e2) throw new Error(e2.message);
      }
      avisar(cierra ? (v.resultado === 'acepta' ? 'Cotización aceptada.' : 'Cotización dada por perdida.') : 'Contacto anotado.');
      alListo?.();
    },
  });
  // Solo lo que corresponde a lo que pasó: si aceptó o no le interesa ya no hay próximo paso; el motivo, solo si no le interesa
  function mostrarSegun(resultado) {
    const cierra = resultado === 'acepta' || resultado === 'no_le_interesa';
    const fila = (id) => document.getElementById(`f-${id}`)?.closest('.form-fila');
    for (const id of ['paso', 'proximo', 'responsable']) { const f = fila(id); if (f) f.hidden = cierra; }
    const m = fila('motivo'); if (m) m.hidden = resultado !== 'no_le_interesa';
    const g = fila('resultado')?.closest('form')?.querySelector('button[type=submit]');
    if (g) g.textContent = resultado === 'acepta' ? 'Aceptó' : resultado === 'no_le_interesa' ? 'Dar por perdida' : 'Anotar';
  }
  mostrarSegun('sin_respuesta');
}
