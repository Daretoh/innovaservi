// Alertas para el Panel de gerencia: lo que requiere atención en cada módulo que el usuario puede ver.
// Cada alerta: { modulo, texto, cantidad, nivel ('venc' | 'prox'), ruta }. Si una consulta falla, se omite.
import { hoyISO, sumarDias } from '../../core/ui/formato.js?v=53b87a42';
import { ctxTareas } from '../../core/tareas-unidas.js?v=53b87a42';

const DIAS_AVISO = 30;

// Último registro por clave (manda el último, como en Flota y Acreditación)
function ultimos(filas, clave, orden = 'fecha') {
  const m = new Map();
  for (const f of filas) {
    const k = clave(f);
    if (!m.has(k) || String(f[orden]) > String(m.get(k)[orden])) m.set(k, f);
  }
  return [...m.values()];
}
const contar = (filas, hoy) => {
  const lim = sumarDias(hoy, DIAS_AVISO);
  return { vencidos: filas.filter((f) => f.vence < hoy).length, porVencer: filas.filter((f) => f.vence >= hoy && f.vence <= lim).length };
};

// Las alertas piden ~20 consultas: se guardan 2 minutos por empresa (volver a Inicio o al Grupo es inmediato;
// 2026-11-02). sinMemoria: true para recalcular.
// Tareas del grupo (core/tareas-unidas.js): dentro de una empresa (Inicio, Panel) las tareas vencidas suman todas las
// empresas con tareas_grupo, como la lista de Tareas; en el espacio Grupo (ctx.grupo) cada empresa cuenta solo las suyas
// para no sumarlas dos veces. Por eso la memoria distingue ambos casos.
const memoria = new Map();
export function cargarAlertas(ctx, { sinMemoria = false } = {}) {
  const k = `${ctx.empresa.id}|${ctx.grupo ? 'grupo' : 'empresa'}`;
  const m = memoria.get(k);
  if (!sinMemoria && m && Date.now() - m.hora < 120000) return m.promesa;
  const promesa = calcularAlertas(ctx).catch((e) => { memoria.delete(k); throw e; });
  memoria.set(k, { hora: Date.now(), promesa });
  return promesa;
}

async function calcularAlertas(ctx) {
  const e = ctx.empresa.id;
  const hoy = hoyISO();
  const mes = hoy.slice(0, 7);
  const hace = (dias) => new Date(Date.now() - dias * 864e5).toISOString();
  const alertas = [];
  const agregar = (modulo, texto, cantidad, nivel, ruta) => { if (cantidad > 0) alertas.push({ modulo, texto, cantidad, nivel, ruta }); };
  const tareas = [];
  const si = (modulo, fn) => { if (ctx.puede(modulo, 'ver')) tareas.push(fn().catch(() => {})); };

  si('flota', async () => {
    const { data } = await ctx.api.from('flo_registros').select('vehiculo_id, categoria, fecha, vence').eq('empresa_id', e).is('deleted_at', null).not('vence', 'is', null);
    const c = contar(ultimos(data ?? [], (r) => `${r.vehiculo_id}|${r.categoria}`), hoy);
    agregar('Flota', 'documentos de vehículos vencidos (permiso, revisión, SOAP o seguro)', c.vencidos, 'venc', ctx.ruta('flota.lista'));
    agregar('Flota', `documentos de vehículos que vencen en ${DIAS_AVISO} días`, c.porVencer, 'prox', ctx.ruta('flota.lista'));
    const [m, v] = await Promise.all([
      ctx.api.from('flo_mantenciones').select('*').eq('empresa_id', e).eq('activo', true),
      ctx.api.from('flo_vehiculos').select('id, km').eq('empresa_id', e).is('deleted_at', null),
    ]);
    const { estadoMantencion } = await import('../flota/datos.js?v=53b87a42');
    const km = new Map((v.data ?? []).map((x) => [x.id, x.km]));
    const est = (m.data ?? []).filter((x) => km.has(x.vehiculo_id)).map((x) => estadoMantencion(x, km.get(x.vehiculo_id)).k);
    agregar('Flota', 'mantenciones programadas vencidas', est.filter((k) => k === 'venc').length, 'venc', ctx.ruta('flota.lista'));
    agregar('Flota', 'mantenciones programadas próximas', est.filter((k) => k === 'prox').length, 'prox', ctx.ruta('flota.lista'));
  });
  si('acreditacion', async () => {
    const { data } = await ctx.api.from('acr_documentos').select('tipo_id, titular, fecha, vence').eq('empresa_id', e).is('deleted_at', null).not('vence', 'is', null);
    const c = contar(ultimos(data ?? [], (r) => `${r.tipo_id}|${r.titular ?? ''}`), hoy);
    agregar('Acreditación', 'documentos de empresa vencidos', c.vencidos, 'venc', ctx.ruta('acreditacion.documentos'));
    agregar('Acreditación', `documentos de empresa que vencen en ${DIAS_AVISO} días`, c.porVencer, 'prox', ctx.ruta('acreditacion.documentos'));
  });
  si('sst', async () => {
    const { data } = await ctx.api.from('sst_documentos').select('*, sst_documento_versiones(fecha, created_at, version, archivo)').eq('empresa_id', e).eq('activo', true).is('deleted_at', null);
    const { estadoDocumento } = await import('../sst/vistas/documentos.js?v=53b87a42');
    const est = (data ?? []).map((d) => estadoDocumento(d).k);
    agregar('Prevención SST', 'documentos preventivos con revisión vencida', est.filter((k) => k === 'venc').length, 'venc', ctx.ruta('sst.documentos'));
    agregar('Prevención SST', 'documentos preventivos por revisar en 30 días', est.filter((k) => k === 'prox').length, 'prox', ctx.ruta('sst.documentos'));
  });
  si('rrhh', async () => {
    const { data } = await ctx.api.from('rrhh_documentos').select('persona_id, tipo_slug, fecha, vence').is('deleted_at', null).not('vence', 'is', null);
    const c = contar(ultimos(data ?? [], (r) => `${r.persona_id}|${r.tipo_slug}`), hoy);
    agregar('RRHH', 'documentos de trabajadores vencidos', c.vencidos, 'venc', ctx.ruta('rrhh.documentos'));
    agregar('RRHH', `documentos de trabajadores que vencen en ${DIAS_AVISO} días`, c.porVencer, 'prox', ctx.ruta('rrhh.documentos'));
    // Contratos a plazo fijo: vencidos o que vencen en 30 días
    const { data: con } = await ctx.api.from('persona_empresa').select('contrato_vence').eq('empresa_id', e).eq('estado', 'activo').is('deleted_at', null).eq('contrato_indefinido', false).not('contrato_vence', 'is', null);
    const en30 = new Date(Date.now() + 30 * 864e5).toLocaleDateString('sv');
    agregar('RRHH', 'contratos a plazo fijo vencidos', (con ?? []).filter((x) => x.contrato_vence < hoy).length, 'venc', ctx.ruta('rrhh.trabajadores'));
    agregar('RRHH', 'contratos que vencen en 30 días', (con ?? []).filter((x) => x.contrato_vence >= hoy && x.contrato_vence <= en30).length, 'prox', ctx.ruta('rrhh.trabajadores'));
    // Asignados a faenas de los próximos 14 días con documentos vencidos o pendientes (necesita ver Faenas)
    const { asignadosConPendientes, DIAS_PROXIMAS } = await import('../rrhh/proximas.js?v=53b87a42');
    const asig = await asignadosConPendientes(ctx);
    if (asig) {
      agregar('RRHH', `asignados a faenas de los próximos ${DIAS_PROXIMAS} días con documentos vencidos`, asig.filter((x) => x.venc.length).length, 'venc', ctx.ruta('rrhh.proximas'));
      agregar('RRHH', `asignados a faenas de los próximos ${DIAS_PROXIMAS} días con documentos pendientes`, asig.filter((x) => !x.venc.length).length, 'prox', ctx.ruta('rrhh.proximas'));
    }
  });
  si('inventario', async () => {
    const [p, s, sol] = await Promise.all([
      ctx.api.from('inv_productos').select('id, stock_min').eq('empresa_id', e).eq('activo', true).is('deleted_at', null).gt('stock_min', 0),
      ctx.api.from('inv_stock').select('producto_id, cantidad').eq('empresa_id', e),
      ctx.api.from('inv_solicitudes').select('urgencia').eq('empresa_id', e).eq('estado', 'pendiente'),
    ]);
    // Solicitudes de pedido sin comprar (Inventario 004, 2026-11-27): las urgentes aparte y en rojo
    const pend = sol.data ?? [];
    agregar('Inventario', 'solicitudes de pedido urgentes sin comprar', pend.filter((x) => x.urgencia === 'urgente').length, 'venc', ctx.ruta('inventario.solicitudes'));
    agregar('Inventario', 'solicitudes de pedido pendientes', pend.filter((x) => x.urgencia !== 'urgente').length, 'prox', ctx.ruta('inventario.solicitudes'));
    const stock = new Map();
    for (const x of s.data ?? []) stock.set(x.producto_id, (stock.get(x.producto_id) ?? 0) + Number(x.cantidad));
    agregar('Inventario', 'productos bajo el stock mínimo', (p.data ?? []).filter((x) => (stock.get(x.id) ?? 0) < Number(x.stock_min)).length, 'prox', ctx.ruta('inventario.stock'));
  });
  si('costos', async () => {
    // (2026-11-24) Ya no se avisa "recurrentes sin generar" (no se generan); desde el 27-nov, los recurrentes sin pagar
    // Sin los trabajos de contratistas con cuenta corriente (van a su saldo, no se pagan uno a uno)
    const [g, ctas] = await Promise.all([
      ctx.api.from('fin_registros').select('tercero_id').eq('empresa_id', e).eq('tipo', 'gasto').neq('estado_pago', 'pagado').is('deleted_at', null).is('parte_de', null).lt('fecha', sumarDias(hoy, -30)).limit(2000),
      ctx.api.from('fin_proveedores').select('tercero_id').eq('empresa_id', e).eq('modalidad', 'cuenta')]);
    const conCuenta = new Set((ctas.data ?? []).map((c) => c.tercero_id));
    agregar('Costos y gastos', 'gastos por pagar con más de 30 días', (g.data ?? []).filter((r) => !conCuenta.has(r.tercero_id)).length, 'venc', ctx.ruta('costos.registros'));
    // Recurrentes (Costos 017): sin pagar del mes, vencidos o por vencer dentro de su aviso (no los de pago automático)
    const mesHoy = hoy.slice(0, 7);
    const [rs, gs, { tocaEnMes, fechaEnMes }] = await Promise.all([
      ctx.api.from('fin_recurrentes').select('id, activo, desde, hasta, ciclo, mes_anual, dia, aviso_dias, autopago').eq('empresa_id', e).eq('activo', true).eq('autopago', false).not('dia', 'is', null),
      ctx.api.from('fin_registros').select('recurrente_id, estado_pago').eq('empresa_id', e).eq('periodo', mesHoy).is('deleted_at', null).not('recurrente_id', 'is', null),
      import('../costos/datos.js?v=53b87a42')]);
    // Pagado = tiene pagos del mes y todos están pagados (Costos 019: puede haber varios)
    const conPago = new Set((gs.data ?? []).map((x) => x.recurrente_id));
    const pagados = new Set([...conPago].filter((id) => !(gs.data ?? []).some((x) => x.recurrente_id === id && x.estado_pago !== 'pagado')));
    const sinPagar = (rs.data ?? []).filter((r) => tocaEnMes(r, mesHoy) && !pagados.has(r.id)).map((r) => fechaEnMes(mesHoy, r.dia) <= hoy ? 'venc' : fechaEnMes(mesHoy, r.dia) <= sumarDias(hoy, r.aviso_dias ?? 3) ? 'prox' : null);
    agregar('Costos y gastos', 'pagos recurrentes vencidos sin pagar', sinPagar.filter((x) => x === 'venc').length, 'venc', ctx.ruta('costos.recurrentes'));
    agregar('Costos y gastos', 'pagos recurrentes por vencer', sinPagar.filter((x) => x === 'prox').length, 'prox', ctx.ruta('costos.recurrentes'));
  });
  si('cierres', async () => {
    const [c, b] = await Promise.all([
      ctx.api.from('cie_cierres').select('id', { count: 'exact', head: true }).eq('empresa_id', e).in('estado', ['emitido', 'oc', 'facturado']).is('cotizacion_id', null).lt('emitido_at', hace(30)),
      ctx.api.from('cie_cierres').select('id', { count: 'exact', head: true }).eq('empresa_id', e).eq('estado', 'borrador').lt('mes', mes),
    ]);
    agregar('Cierres', 'cierres emitidos hace más de 30 días sin cobrar', c.count ?? 0, 'venc', ctx.ruta('cierres.mensuales'));
    agregar('Cierres', 'cierres de meses anteriores sin emitir', b.count ?? 0, 'prox', ctx.ruta('cierres.mensuales'));
  });
  si('taller', async () => {
    const { count } = await ctx.api.from('tal_ordenes').select('id', { count: 'exact', head: true }).eq('empresa_id', e).eq('cobrado', false)
      .in('estado', ['terminado', 'entregado']).eq('tipo_venta', 'normal').lt('termino_at', hace(7));
    agregar('Taller', 'órdenes terminadas hace más de 7 días sin cobrar (incluye las de cierre o cuenta)', count ?? 0, 'prox', ctx.ruta('taller.cobros'));
  });
  si('cotizaciones', async () => {
    // Seguimiento (Cotizaciones 016): las enviadas cuyo próximo contacto es hoy o ya pasó (3 días después de enviarla
    // si nadie anotó un contacto). Si la vista no está, la regla antigua de 7 días.
    const { count, error } = await ctx.api.from('cot_por_seguir').select('cotizacion_id', { count: 'exact', head: true }).eq('empresa_id', e).lte('proximo', hoy);
    if (!error) { agregar('Cotizaciones', 'cotizaciones enviadas por seguir con el cliente (hoy o atrasadas)', count ?? 0, 'prox', ctx.ruta(ctx.hayVista?.('cotizaciones.embudo') ? 'cotizaciones.embudo' : 'cotizaciones.lista')); return; }
    const r = await ctx.api.from('cot_cotizaciones').select('id', { count: 'exact', head: true }).eq('empresa_id', e).eq('estado', 'enviada').is('deleted_at', null).lt('enviada_at', hace(7));
    agregar('Cotizaciones', 'cotizaciones enviadas hace más de 7 días sin respuesta', r.count ?? 0, 'prox', ctx.ruta('cotizaciones.lista'));
  });
  si('asistencia', async () => {
    const { count } = await ctx.api.from('asis_marcas').select('id', { count: 'exact', head: true }).eq('empresa_id', e).eq('tipo', 'entrada')
      .is('horas_id', null).is('anulada_at', null).lt('ts', hace(0.5)).gt('ts', hace(14));
    agregar('Asistencia', 'entradas sin salida (marcaje en tablet)', count ?? 0, 'prox', ctx.ruta('asistencia.horas'));
  });

  si('tareas', async () => {
    const ids = ctx.grupo ? [e] : ctxTareas(ctx).map((c) => c.empresa.id);
    const { count } = await ctx.api.from('tar_tareas').select('id', { count: 'exact', head: true }).in('empresa_id', ids).neq('estado', 'hecha').is('deleted_at', null).lt('fecha', hoy);
    agregar('Tareas', 'tareas vencidas sin hacer', count ?? 0, 'venc', ctx.ruta('tareas.lista'));
  });

  await Promise.all(tareas);
  return alertas.sort((a, b) => (a.nivel === 'venc' ? 0 : 1) - (b.nivel === 'venc' ? 0 : 1) || a.modulo.localeCompare(b.modulo, 'es'));
}
