// Pagar un saldo al tiro (Remuneraciones 025, 2026-12-22): la diferencia de una semana ya pagada se puede pagar de
// inmediato, sin esperar otra semana. Si el saldo ya estaba puesto en otra semana, al pagarlo sale solo de ella (lo
// hace la base en remu_pagar_saldo). Lo usan Pago semanal (vistas/semana.js) y el detalle de una persona.
import { el } from '../../core/ui/dom.js?v=1c7183aa';
import { icono } from '../../core/ui/iconos.js?v=1c7183aa';
import { boton } from '../../core/ui/tabla.js?v=1c7183aa';
import { abrirFormulario } from '../../core/ui/modal.js?v=1c7183aa';
import { avisar } from '../../core/ui/aviso.js?v=1c7183aa';
import { dinero, hoyISO, sumarDias, fechaCorta, fechaLarga, numSemana } from '../../core/ui/formato.js?v=1c7183aa';
import { subirArchivo, urlFirmada } from '../../core/adjuntos.js?v=1c7183aa';
import { nombreCompleto } from './datos.js?v=1c7183aa';
import { ensayo, permisosVb } from './vb.js?v=1c7183aa';

export const MEDIOS = [['transferencia', 'Transferencia'], ['efectivo', 'Efectivo'], ['cheque', 'Cheque'], ['otro', 'Otro']];
export const TIPOS_COMPROBANTE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const CAMPO_COMPROBANTE = { etiqueta: 'Comprobante (opcional, puedes elegir varios)', tipo: 'file', accept: 'application/pdf,image/*' };
export const rangoSemana = (lunes) => `${fechaCorta(lunes)} al ${fechaCorta(sumarDias(lunes, 6))}`;

// Con doble VB, el pago de un saldo lo registra quien da el VB de aprobación (la base lo exige igual)
export function puedePagarSaldo(ctx, config) {
  const pv = permisosVb(ctx, config);
  return !ensayo.activo && ctx.puede('remu', 'editar') && (!pv.activo || pv.aprobar);
}

// Saldos pagados aparte de una semana: persona → [pago]
export async function cargarSaldos(ctx, lunes) {
  const { data } = await ctx.api.from('remu_pagos_saldo').select('*').eq('empresa_id', ctx.empresa.id).eq('semana', lunes).is('anulado_at', null).order('created_at');
  const m = new Map();
  for (const s of data ?? []) m.set(s.persona_id, [...(m.get(s.persona_id) ?? []), s]);
  return m;
}

// origen: lunes de la semana de la que viene; item: el saldo puesto en otra semana (o null si aún no se lleva)
export function pagarSaldo(ctx, { persona, personaId, origen, monto, item = null }) {
  abrirFormulario({
    titulo: 'Pagar saldo',
    mensaje: `${nombreCompleto(persona)} · saldo de la semana ${numSemana(origen)} (${rangoSemana(origen)}): ${dinero(monto)}.`
      + (item ? ` Ahora está puesto en la semana ${numSemana(item.semana)}: al registrarlo sale solo de ese pago.` : ''),
    campos: [
      ...(item ? [] : [{ id: 'monto', etiqueta: 'Monto pagado ($)', tipo: 'number', requerido: true, valor: String(monto) }]),
      { id: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', requerido: true, valor: hoyISO() },
      { id: 'medio', etiqueta: 'Medio', opciones: MEDIOS, valor: 'transferencia' },
      { id: 'nota', etiqueta: 'Motivo o nota (opcional)', valor: item?.nota ?? '' },
      { id: 'comprobante', ...CAMPO_COMPROBANTE },
    ],
    textoGuardar: 'Registrar pago',
    alGuardar: async (v) => {
      const m = item ? item.monto : Math.round(Number(v.monto));
      if (!(m > 0)) throw new Error('Indica un monto mayor que cero.');
      if (m > monto) throw new Error(`El saldo es ${dinero(monto)}: no se puede pagar más.`);
      const { data: id, error } = await ctx.api.rpc('remu_pagar_saldo', { p_empresa: ctx.empresa.id, p_persona: personaId, p_semana: origen, p_monto: m,
        p_fecha: v.fecha, p_medio: v.medio, p_nota: v.nota?.trim() || null, p_item: item?.id ?? null });
      if (error) throw new Error(error.message);
      if (v.comprobante) {
        try { await guardarComprobanteSaldo(ctx, id, v.comprobante); } catch (e) { avisar(`El pago quedó registrado, pero el comprobante no se subió: ${e.message}`, 'error'); }
      }
      avisar(`Saldo pagado: ${dinero(m)}.`);
      ctx.refrescar();
    },
  });
}

async function guardarComprobanteSaldo(ctx, id, archivo) {
  const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'remu', archivo, tabla: 'remu_pagos_saldo', registroId: id, tipos: TIPOS_COMPROBANTE });
  const { error } = await ctx.api.from('remu_pagos_saldo').update({ comprobante_ruta: ruta, comprobante_nombre: archivo.name || 'comprobante' }).eq('id', id);
  if (error) throw new Error(error.message);
}

export const botonPagarSaldo = (ctx, datos) => boton('Pagar saldo', { icono: 'dinero', onclick: () => pagarSaldo(ctx, datos) });

// Un saldo ya pagado: chip con la fecha (abre el pago) y su comprobante
export function chipSaldo(ctx, s, persona, puede) {
  return el('span', { class: 'remu-saldo' },
    el('button', { type: 'button', class: 'chip chip-ok remu-pago-chip', title: 'Ver el pago del saldo', onclick: () => verSaldo(ctx, s, persona, puede) }, `Saldo ${dinero(s.monto)} pagado ${fechaCorta(s.pagado_el)}`),
    s.comprobante_ruta ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver comprobante del saldo', 'aria-label': 'Ver comprobante del saldo', onclick: async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try { window.open(await urlFirmada(ctx.api, s.comprobante_ruta, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); } finally { b.disabled = false; }
    } }, icono('documento', { tam: 16 })) : null);
}

function verSaldo(ctx, s, persona, puede) {
  abrirFormulario({
    titulo: `Saldo pagado a ${nombreCompleto(persona)}`,
    mensaje: `${dinero(s.monto)} de la semana ${numSemana(s.semana)} (${rangoSemana(s.semana)}), pagado el ${fechaLarga(s.pagado_el)} por ${MEDIOS.find(([k]) => k === s.medio)?.[1].toLowerCase() ?? s.medio}.`
      + `${s.nota ? ` Nota: ${s.nota}.` : ''}${s.comprobante_nombre ? '' : ' Sin comprobante.'}${puede ? ' Para anularlo, escribe el motivo: el saldo vuelve a quedar por pagar.' : ''}`,
    campos: puede ? [
      ...(s.comprobante_ruta ? [] : [{ id: 'comprobante', ...CAMPO_COMPROBANTE, etiqueta: 'Adjuntar comprobante (puedes elegir varios)' }]),
      { id: 'motivo', etiqueta: 'Motivo para anular', tipo: 'textarea' }] : [],
    textoGuardar: puede ? 'Guardar' : 'Cerrar',
    alGuardar: async (v) => {
      if (!puede) return;
      if (v.motivo?.trim()) {
        const { error } = await ctx.api.rpc('remu_anular_saldo', { p_id: s.id, p_motivo: v.motivo.trim() });
        if (error) throw new Error(error.message);
        avisar('Pago del saldo anulado: vuelve a quedar por pagar.');
      } else if (v.comprobante) { await guardarComprobanteSaldo(ctx, s.id, v.comprobante); avisar('Comprobante adjuntado.'); } else throw new Error('Adjunta el comprobante o escribe el motivo para anular.');
      ctx.refrescar();
    },
  });
}
