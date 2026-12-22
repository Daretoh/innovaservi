// Firma por WhatsApp de una salida médica (Núcleo 042): el trabajador y el responsable elegido, cada uno desde su teléfono.
// El documento firmado (con los dos sellos) queda solo entre los archivos de la salida.
import { el } from '../../core/ui/dom.js?v=fdcb2250';
import { boton } from '../../core/ui/tabla.js?v=fdcb2250';
import { avisar } from '../../core/ui/aviso.js?v=fdcb2250';
import { abrirFormulario } from '../../core/ui/modal.js?v=fdcb2250';
import { enviarAFirmar } from '../../core/firmas.js?v=fdcb2250';
import { fechaLarga } from '../../core/ui/formato.js?v=fdcb2250';
import { generarDocumento, opcionesResponsable } from './salida.js?v=fdcb2250';

const hora = (t) => new Date(t).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });

// Solicitudes vigentes (las del documento actual) de unas salidas: Map salida → Map persona → solicitud
export async function firmasDe(ctx, salidas) {
  const out = new Map(salidas.map((s) => [s.id, new Map()]));
  const con = salidas.filter((s) => s.pdf_ruta);
  if (!con.length) return out;
  const { data, error } = await ctx.api.from('firma_solicitudes').select('id, salida_id, persona_id, archivo, estado, firmado_at, created_at, intentos, vence')
    .in('salida_id', con.map((s) => s.id)).neq('estado', 'anulada').order('created_at', { ascending: false });
  if (error) throw error;
  const archivo = new Map(con.map((s) => [s.id, s.pdf_ruta]));
  for (const f of data) if (f.archivo === archivo.get(f.salida_id) && !out.get(f.salida_id).has(f.persona_id)) out.get(f.salida_id).set(f.persona_id, f);
  return out;
}
export const firmada = (s, firmas) => !!s.responsable_id && [s.persona_id, s.responsable_id].every((id) => firmas.get(id)?.estado === 'firmada');

function chip(f) {
  if (!f) return el('span', { class: 'chip chip-pend' }, 'Sin enviar');
  if (f.estado === 'firmada') return el('span', { class: 'chip chip-ok' }, `Firmó ${hora(f.firmado_at)}`);
  if (f.intentos >= 5) return el('span', { class: 'chip chip-venc' }, 'Bloqueado: reenviar');
  if (new Date(f.vence) < new Date()) return el('span', { class: 'chip chip-venc' }, 'Enlace vencido');
  return el('span', { class: 'chip chip-prox' }, `Enviado ${hora(f.created_at)}`);
}

// Rehacer un documento con firmas pide confirmar: quien firmó tiene que firmar de nuevo
export function confirmarRehacer(nombres, hacer) {
  if (!nombres.length) return hacer();
  return abrirFormulario({ titulo: 'Rehacer el documento', mensaje: `Ya firmó ${nombres.join(' y ')}. El documento nuevo parte sin firmas y hay que enviarlo otra vez. El firmado queda en Archivos.`,
    campos: [], textoGuardar: 'Rehacer', alGuardar: async () => { setTimeout(hacer, 0); } });
}

export function seccionFirmas(ctx, s, personas, responsables, firmas, refrescar) {
  const editar = ctx.puede('sst', 'editar');
  const trabajador = personas.de.get(s.persona_id); const resp = personas.de.get(s.responsable_id);
  const firmantes = [{ p: trabajador, rol: 'Trabajador' }, resp ? { p: resp, rol: 'Responsable' } : null].filter((x) => x?.p);
  const firmo = (p) => firmas.get(p.id)?.estado === 'firmada';
  const faltan = firmantes.filter((x) => !firmo(x.p)).map((x) => x.p);
  const yaFirmaron = firmantes.filter((x) => firmo(x.p)).map((x) => x.p.nombre);
  const titulo = `Salida a atención médica del ${fechaLarga(s.fecha)}`;

  const enviar = (lista) => async (ev) => {
    const b = ev.currentTarget;
    const listo = s.pdf_ruta && firmantes.every(({ p }) => (s.firma_casillas ?? []).some((c) => c.persona_id === p.id));
    const mandar = async () => {
      b.disabled = true; b.classList.add('cargando');
      try {
        if (!listo) await generarDocumento(ctx, s, trabajador);
        await enviarAFirmar(ctx, { origen: 'sst_salida', id: s.id, personas: lista, titulo, alTerminar: refrescar });
      } catch (e) { avisar(e.message, 'error'); if (!listo) refrescar(); }
      b.disabled = false; b.classList.remove('cargando');
    };
    if (listo) mandar(); else confirmarRehacer(yaFirmaron, mandar);
  };
  const elegir = !resp && editar ? el('label', { class: 'sm-elegir' }, el('span', {}, 'Responsable que firma (de capataz hacia arriba)'),
    el('select', { class: 'campo', onchange: async (ev) => {
      const p = personas.de.get(ev.currentTarget.value); if (!p) return;
      const { error } = await ctx.api.from('sst_salidas').update({ responsable_id: p.id, autorizado_por: p.nombre }).eq('id', s.id);
      if (error) avisar(error.message, 'error'); else refrescar();
    } }, [['', 'Elige…'], ...opcionesResponsable(responsables.filter((p) => p.id !== s.persona_id))].map(([v, t]) => el('option', { value: v }, t)))) : null;

  const bloque = el('section', { class: 'ficha sm-sec' },
    el('div', { class: 'sm-sec-cab' }, el('h2', {}, 'Firma por WhatsApp', firmada(s, firmas) ? el('span', { class: 'chip chip-ok' }, 'Firmada') : null),
      editar && resp && faltan.length > 1 ? boton('Enviar a los dos', { icono: 'chat', tipo: 'primario', onclick: enviar(faltan) }) : null),
    firmantes.map(({ p, rol }) => el('div', { class: 'sm-firmante' },
      el('div', { class: 'sm-firmante-n' }, el('strong', {}, p.nombre), el('span', { class: 'texto-suave texto-chico' }, rol === 'Responsable' && p.cargo ? `${rol} · ${p.cargo}` : rol)),
      chip(firmas.get(p.id)),
      editar && resp && !firmo(p) ? boton(firmas.get(p.id) ? 'Reenviar' : 'Enviar', { icono: 'chat', onclick: enviar([p]) }) : null)),
    elegir,
    el('p', { class: 'texto-suave texto-chico' }, !resp ? 'Elige al responsable para poder enviarlo.'
      : faltan.length ? 'Cada uno confirma su RUT, lee el documento y firma desde su teléfono. El documento firmado queda solo en Archivos.' : 'El documento con las dos firmas está en Archivos.'));

  // Mientras falte una firma, revisa cada 15 s y al volver a la pestaña
  if (faltan.some((p) => firmas.get(p.id)?.estado === 'pendiente')) {
    const antes = yaFirmaron.length;
    const parar = () => { clearInterval(t); document.removeEventListener('visibilitychange', revisar); };
    const revisar = async () => {
      if (!bloque.isConnected) return parar();
      if (document.hidden || document.querySelector('dialog[open]')) return;
      const m = await firmasDe(ctx, [s]).catch(() => null);
      if (m && [...m.get(s.id).values()].filter((f) => f.estado === 'firmada').length !== antes) { parar(); refrescar(); }
    };
    const t = setInterval(revisar, 15000);
    document.addEventListener('visibilitychange', revisar);
  }
  return bloque;
}
