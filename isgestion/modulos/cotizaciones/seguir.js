// Seguimiento de las cotizaciones enviadas (Cotizaciones 016): cada enviada tiene un próximo contacto (a los 3 días de
// enviada y luego el que se elija al anotar). La lista lo muestra y "Anotar contacto" deja el registro; WhatsApp abre
// la conversación con el cliente y un texto listo. "Aceptó" o "No le interesa" cambian el estado de la cotización.
import { el } from '../../core/ui/dom.js?v=4d02bf3';
import { abrirFormulario } from '../../core/ui/modal.js?v=4d02bf3';
import { avisar } from '../../core/ui/aviso.js?v=4d02bf3';
import { fechaCorta, hoyISO, diaLocal } from '../../core/ui/formato.js?v=4d02bf3';
import { numeroTexto } from './datos.js?v=4d02bf3';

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

// Anotar un contacto. alListo() refresca la pantalla.
export function anotarContacto(ctx, c, alListo) {
  abrirFormulario({
    titulo: `Seguimiento de la N° ${numeroTexto(c.numero)}`,
    campos: [
      { id: 'medio', etiqueta: 'Cómo lo contactaste', opciones: MEDIOS, valor: 'whatsapp' },
      { id: 'resultado', etiqueta: 'Qué pasó', opciones: RESULTADOS, valor: 'sin_respuesta',
        ayuda: '"Aceptó" deja la cotización aceptada y "No le interesa" la deja rechazada.' },
      { id: 'nota', etiqueta: 'Nota (opcional)', tipo: 'textarea' },
      { id: 'proximo', etiqueta: 'Volver a contactar', opciones: [['4', 'En 4 días'], ['8', 'En 8 días'], ['15', 'En 15 días'], ['30', 'En un mes'], ['', 'No seguir más']], valor: '4' },
    ],
    textoGuardar: 'Anotar',
    alGuardar: async (v) => {
      const cierra = v.resultado === 'acepta' || v.resultado === 'no_le_interesa';
      const { error } = await ctx.api.from('cot_contactos').insert({
        empresa_id: ctx.empresa.id, cotizacion_id: c.id, medio: v.medio, resultado: v.resultado,
        nota: v.nota?.trim() || null, proximo: cierra || !v.proximo ? null : masDias(Number(v.proximo)),
      });
      if (error) throw new Error(error.message);
      if (cierra) {
        const { error: e2 } = await ctx.api.from('cot_cotizaciones').update({ estado: v.resultado === 'acepta' ? 'aceptada' : 'rechazada', respondida_at: new Date().toISOString() }).eq('id', c.id);
        if (e2) throw new Error(e2.message);
      }
      avisar(cierra ? (v.resultado === 'acepta' ? 'Cotización aceptada.' : 'Cotización rechazada.') : 'Contacto anotado.');
      alListo?.();
    },
  });
}
