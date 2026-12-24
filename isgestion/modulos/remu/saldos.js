// Pagar un saldo al tiro (Remuneraciones 025, 2026-12-22): la diferencia de una semana ya pagada se puede pagar de
// inmediato, sin esperar otra semana. Si el saldo ya estaba puesto en otra semana, al pagarlo sale solo de ella (lo
// hace la base en remu_pagar_saldo). Lo usan Pago semanal (vistas/semana.js) y el detalle de una persona.
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../core/ui/tabla.js?v=8ba11047';
import { abrirFormulario } from '../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';
import { dinero, hoyISO, sumarDias, fechaCorta, fechaLarga, numSemana } from '../../core/ui/formato.js?v=8ba11047';
import { subirArchivo, urlFirmada } from '../../core/adjuntos.js?v=8ba11047';
import { nombreCompleto } from './datos.js?v=8ba11047';
import { ensayo, permisosVb } from './vb.js?v=8ba11047';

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
      const m = item ? monto : Math.round(Number(v.monto));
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

// Origen de los saldos puestos en una semana: ¿esa semana de la persona ya tiene su pago? → Set de "semana|persona".
// Con pago, el saldo es una diferencia (se puede pagar al tiro); sin pago, es la semana completa sumada (se puede quitar).
export async function origenesPagados(ctx, items) {
  const semanas = [...new Set(items.map((it) => it.origen_semana).filter(Boolean))];
  if (!semanas.length) return new Set();
  const { data } = await ctx.api.from('remu_pagos_semana').select('semana, persona_id').eq('empresa_id', ctx.empresa.id).in('semana', semanas).is('anulado_at', null);
  return new Set((data ?? []).map((x) => `${x.semana}|${x.persona_id}`));
}

// Lo que quedó sin pagar de una semana se suma al pago de otra (Remuneraciones 026)
export async function sumarSemana(ctx, { personaId, origen, semana, monto }) {
  const e = ctx.empresa.id;
  const [pg, it] = await Promise.all([
    ctx.api.from('remu_pagos_semana').select('semana').eq('empresa_id', e).eq('persona_id', personaId).in('semana', [origen, semana]).is('anulado_at', null),
    ctx.api.from('remu_items').select('id').eq('empresa_id', e).eq('persona_id', personaId).eq('origen_semana', origen).eq('monto', monto),
  ]);
  if (pg.error || it.error) throw new Error((pg.error ?? it.error).message);
  if (pg.data.length || it.data.length) throw new Error('Esto cambió recién: recarga la página para ver cómo quedó.');
  const { error } = await ctx.api.from('remu_items').insert({
    empresa_id: e, persona_id: personaId, semana, tipo: 'extra', monto, origen_semana: origen,
    concepto: `Saldo semana ${numSemana(origen)} (${rangoSemana(origen)})`, nota: `Quedó sin pagar en la semana ${numSemana(origen)}`,
  });
  if (error) throw new Error(error.message);
}

// Un saldo es todo lo que viene de una misma semana: si esa semana volvió a cambiar, quedan varias líneas (+44.688 y
// −15.000) y lo que vale es el neto. → [{ origen_semana, semana, monto (neto, puede ser negativo), item (el extra), ids }]
export function saldosNetos(items) {
  const m = new Map();
  for (const it of items) {
    if (!it.origen_semana) continue;
    const o = m.get(it.origen_semana) ?? { origen_semana: it.origen_semana, semana: it.semana, monto: 0, item: null, ids: [] };
    o.monto += it.tipo === 'extra' ? it.monto : -it.monto;
    if (it.tipo === 'extra' && !o.item) o.item = it;
    o.ids.push(it.id); m.set(it.origen_semana, o);
  }
  return [...m.values()];
}

// La semana de origen cambió después de poner su saldo en otra: la diferencia (con signo) se agrega a ese mismo saldo
export async function actualizarSaldo(ctx, { personaId, origen, semana, dif }) {
  const e = ctx.empresa.id;
  const pg = await ctx.api.from('remu_pagos_semana').select('id').eq('empresa_id', e).eq('persona_id', personaId).eq('semana', semana).is('anulado_at', null).limit(1);
  if (pg.error) throw new Error(pg.error.message);
  if (pg.data.length) throw new Error(`La semana ${numSemana(semana)} ya está pagada: recarga la página.`);
  const { error } = await ctx.api.from('remu_items').insert({
    empresa_id: e, persona_id: personaId, semana, tipo: dif > 0 ? 'extra' : 'descuento', monto: Math.abs(dif), origen_semana: origen,
    concepto: `Saldo semana ${numSemana(origen)} (${rangoSemana(origen)})`, nota: `La semana ${numSemana(origen)} cambió después de poner el saldo`,
  });
  if (error) throw new Error(error.message);
}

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
