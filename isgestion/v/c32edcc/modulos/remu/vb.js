// Doble VB del pago semanal (Remuneraciones 014): lo común entre Pago semanal (vistas/semana.js) y el detalle de una
// persona (vistas/detalle.js). VB 1 = revisión (Innova: Jorge), VB 2 = aprobación (otra persona, Innova: Cristopher);
// recién aprobado se registra el pago.
// Modo ensayo (solo en local, #/remu.semana?ensayo=1): los VB y pagos quedan en memoria (este módulo), sin escribir en
// la base, para aprender el flujo con una sola cuenta. Se borra al recargar.

export const enLocal = ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost');
// rol del ensayo: 'revisa' (como Jorge), 'aprueba' (como Cristopher) o 'paga' (quien registra el pago)
export const ensayo = { activo: false, rol: 'revisa', vbs: new Map(), pagos: new Map(), revisor: null, aprobador: null, n: 0 };
export const ROLES_ENSAYO = [['revisa', 'revisa'], ['aprueba', 'aprueba'], ['paga', 'paga']];
export const claveE = (lunes, pid) => `${lunes}|${pid}`;

// Activa o apaga el ensayo según ?ensayo= (solo en local) y anota a quién se le atribuyen los VB del ensayo
export function prepararEnsayo(ctx, config) {
  if (enLocal && ctx.params.ensayo) ensayo.activo = ctx.params.ensayo === '1';
  if (ensayo.activo && ['revisa', 'aprueba', 'paga'].includes(ctx.params.rol)) ensayo.rol = ctx.params.rol;
  ensayo.revisor = config.vb_revisan?.[0] ?? ctx.usuario.id;
  ensayo.aprobador = config.vb_aprueban?.[0] ?? ctx.usuario.id;
}

// ¿Se exigen los VB? ¿Puede la cuenta dar cada uno? (las cuentas elegidas en Parámetros o, si no hay, quien tiene
// remu.editar / remu.aprobar). En el ensayo, ambos.
export function permisosVb(ctx, config) {
  const activo = !!config.vb_pago || ensayo.activo;
  const toca = (lista, accion) => (lista?.length ? lista.includes(ctx.usuario.id) : ctx.puede('remu', accion));
  if (ensayo.activo) return { activo, revisar: ensayo.rol === 'revisa', aprobar: ensayo.rol === 'aprueba', pagar: ensayo.rol === 'paga' };
  return {
    activo,
    revisar: activo && toca(config.vb_revisan, 'editar'),
    aprobar: activo && toca(config.vb_aprueban, 'aprobar'),
    pagar: ctx.puede('remu', 'editar'),
  };
}

// VB vigentes de una semana (persona → VB)
export async function cargarVbs(ctx, lunes, personaId = null) {
  if (ensayo.activo) return new Map([...ensayo.vbs.values()].filter((v) => v.semana === lunes && (!personaId || v.persona_id === personaId)).map((v) => [v.persona_id, v]));
  let q = ctx.api.from('remu_vb_semana').select('*').eq('empresa_id', ctx.empresa.id).eq('semana', lunes).is('anulado_at', null);
  if (personaId) q = q.eq('persona_id', personaId);
  const { data, error } = await q;
  if (error) return new Map();
  return new Map(data.map((v) => [v.persona_id, v]));
}

// Nombre corto (primer nombre) de cada cuenta de la empresa
export async function cargarNombres(ctx) {
  const { data } = await ctx.api.rpc('nombres_usuarios', { p_empresa: ctx.empresa.id });
  return new Map((data ?? []).map((x) => [x.user_id, String(x.nombre ?? '').split(' ')[0] || x.nombre]));
}

// Lo que queda guardado con el VB: monto y desglose de la fila calculada
export const filaVb = (f) => ({ persona_id: f.vinculo.persona_id, monto: f.total,
  detalle: { dias: f.dias, min: f.totMin, base: f.baseContable, vueltas: f.montoVueltas, extra: f.extra, descuento: f.descuento, real: f.real } });

// Da el VB de revisión o de aprobación a varias filas ([{ persona_id, monto, detalle }])
export async function darVbFilas(ctx, paso, lunes, filas) {
  const revisar = paso === 'revisar';
  if (ensayo.activo) {
    const ahora = new Date().toISOString();
    for (const x of filas) {
      const k = claveE(lunes, x.persona_id);
      const vb = ensayo.vbs.get(k);
      if (revisar) {
        if (vb?.aprobado_at) throw new Error('Ya tiene el VB de aprobación: quítalo para revisar de nuevo.');
        ensayo.vbs.set(k, { persona_id: x.persona_id, semana: lunes, monto: x.monto, revisado_at: ahora, revisado_por: ensayo.revisor, aprobado_at: null, aprobado_por: null });
      } else {
        if (!vb) throw new Error('Aún no tiene el VB de revisión.');
        if (vb.monto !== x.monto) throw new Error('El monto cambió desde la revisión: debe revisarse de nuevo.');
        Object.assign(vb, { aprobado_at: ahora, aprobado_por: ensayo.aprobador });
      }
    }
    return;
  }
  const { error } = await ctx.api.rpc(revisar ? 'remu_vb_revisar' : 'remu_vb_aprobar', { p_empresa: ctx.empresa.id, p_semana: lunes, p_filas: filas });
  if (error) throw new Error(error.message);
}

// Quita el VB de una persona (vuelve a por revisar), con motivo
export async function quitarVbPersona(ctx, lunes, personaId, motivo) {
  if (!motivo?.trim()) throw new Error('Para quitar el VB, escribe el motivo.');
  if (ensayo.activo) {
    if (ensayo.pagos.has(claveE(lunes, personaId))) throw new Error('Ya está pagado: primero anula el pago.');
    ensayo.vbs.delete(claveE(lunes, personaId));
    return;
  }
  const { error } = await ctx.api.rpc('remu_vb_quitar', { p_empresa: ctx.empresa.id, p_semana: lunes, p_persona: personaId, p_motivo: motivo.trim() });
  if (error) throw new Error(error.message);
}

// Pago vigente de una persona en la semana (o el del ensayo)
export async function pagoDe(ctx, lunes, personaId) {
  if (ensayo.activo && ensayo.pagos.has(claveE(lunes, personaId))) return ensayo.pagos.get(claveE(lunes, personaId));
  const { data } = await ctx.api.from('remu_pagos_semana').select('*').eq('empresa_id', ctx.empresa.id).eq('semana', lunes).eq('persona_id', personaId).is('anulado_at', null).maybeSingle();
  return data ?? null;
}
