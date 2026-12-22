// Planificación de la orden (Taller 019, pedido de Enzo para Performance, 2026-12-01):
// - Tiempo estimado manual en horas, días o semanas, comparado con lo real (horas: tiempo de trabajo; días y
//   semanas: tiempo en el taller desde el ingreso).
// - Gestiones: lo que hay que hacer fuera del trabajo mismo (comprar, coordinar, cotizar…). Son tareas del módulo
//   Tareas ligadas a la orden (tar_tareas.orden_id): llegan con aviso al responsable y se ven también en Tareas.
//   Se escriben en una planilla (filas y columnas, sin ventanas; pedido de Enzo).
import { el } from '../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../core/ui/iconos.js?v=53b87a42';
import { avisar } from '../../core/ui/aviso.js?v=53b87a42';
import { hoyISO } from '../../core/ui/formato.js?v=53b87a42';
import { verPatente, textoMinutos } from './datos.js?v=53b87a42';

export const UNIDADES = [['horas', 'Horas'], ['dias', 'Días'], ['semanas', 'Semanas']];
// Tipo de gestión → categoría de Tareas
const ESTADOS = [['pendiente', 'Pendiente'], ['en_proceso', 'En proceso'], ['hecha', 'Hecha']];
const TIPOS = [['compras', 'Compra'], ['operaciones', 'Coordinar'], ['cotizaciones', 'Cotizar'], ['general', 'Otro']];
const MIN = { horas: 60, dias: 60 * 24, semanas: 60 * 24 * 7 };

export function textoEstimado(o) {
  if (!o.estimado_cant) return '';
  const n = Number(o.estimado_cant);
  const u = { horas: ['hora', 'horas'], dias: ['día', 'días'], semanas: ['semana', 'semanas'] }[o.estimado_unidad] ?? ['hora', 'horas'];
  return `${String(n).replace('.', ',')} ${n === 1 ? u[0] : u[1]}`;
}

// Lo real contra lo estimado: en horas cuenta el tiempo de trabajo; en días o semanas, el tiempo en el taller
function comparacion(o, durTrabajo) {
  if (!o.estimado_cant) return null;
  const meta = Number(o.estimado_cant) * (MIN[o.estimado_unidad] ?? 60);
  const desde = o.ingreso_at ? new Date(o.ingreso_at) : null;
  const real = o.estimado_unidad === 'horas' ? durTrabajo
    : desde ? Math.max(0, Math.round(((o.entregado_at ? new Date(o.entregado_at) : new Date()) - desde) / 60000)) : null;
  if (real == null) return el('span', { class: 'texto-suave texto-chico' }, o.estimado_unidad === 'horas' ? 'Aún sin tiempo de trabajo.' : 'Aún no ingresa al taller.');
  const pasa = real > meta;
  // En días o semanas se lee mejor en días y horas
  const fmt = (m) => (o.estimado_unidad === 'horas' ? textoMinutos(m) : [Math.floor(m / 1440) ? `${Math.floor(m / 1440)} d` : null, `${Math.round((m % 1440) / 60)} h`].filter(Boolean).join(' '));
  const etiqueta = o.estimado_unidad === 'horas' ? 'de trabajo' : 'en el taller';
  return el('span', { class: `chip ${pasa ? 'chip-venc' : 'chip-ok'}` },
    `${fmt(real)} ${etiqueta}${pasa ? ` · pasa por ${fmt(real - meta)}` : ` · ${Math.round((real / meta) * 100)} %`}`);
}

// Todo se guarda ahí mismo, sin rearmar la orden (la sección sigue abierta). alCambiar({ texto, cuenta }) pone al
// día el botón de la orden (estimado y gestiones pendientes).
export async function seccionPlanificacion(ctx, o, { durTrabajo, anulada, alCambiar = () => {} }) {
  const puedeEstimar = ctx.puede('taller', 'editar') && !o.cobrado && !anulada;
  const conTareas = ctx.puede('tareas', 'ver');
  const edita = ctx.puede('tareas', 'editar') && !anulada;
  const crea = ctx.puede('tareas', 'crear') && !anulada;
  const yo = ctx.usuario.id;
  const us = conTareas ? await ctx.api.rpc('tar_usuarios', { p_empresa: ctx.empresa.id }) : { data: [] };
  const usuarios = us.data ?? [];
  let gestiones = [];
  let nodo = null;
  const pendientes = () => gestiones.filter((g) => g.estado !== 'hecha').length;
  const avisarCambio = () => { if (!nodo) return; nodo.dataset.cuenta = String(pendientes()); alCambiar({ texto: textoEstimado(o), cuenta: pendientes() }); };

  // ---- Tiempo estimado (se guarda al salir del campo; la comparación se pone al día ahí mismo)
  const zonaComp = el('span', {}, comparacion(o, durTrabajo));
  const guardarEstimado = async (cambios) => {
    const { error } = await ctx.api.from('tal_ordenes').update(cambios).eq('id', o.id);
    if (error) { avisar(error.message, 'error'); return; }
    Object.assign(o, cambios);
    zonaComp.replaceChildren(comparacion(o, durTrabajo) ?? '');
    avisarCambio();
  };
  const cant = el('input', { class: 'campo campo-num', type: 'number', min: 0.5, max: 999, step: 0.5, value: o.estimado_cant ?? '', placeholder: '—', disabled: !puedeEstimar, 'aria-label': 'Tiempo estimado' });
  const unidad = el('select', { class: 'campo', disabled: !puedeEstimar, 'aria-label': 'Unidad del estimado', 'data-nativo': '' },
    UNIDADES.map(([k, n]) => el('option', { value: k, selected: (o.estimado_unidad ?? 'horas') === k }, n)));
  cant.addEventListener('change', () => {
    const n = Math.round(Number(String(cant.value).replace(',', '.')) * 10) / 10;
    guardarEstimado({ estimado_cant: n > 0 ? Math.min(n, 999) : null });
  });
  unidad.addEventListener('change', () => guardarEstimado({ estimado_unidad: unidad.value }));
  const bloqueEstimado = el('div', { class: 'plan-ot-estimado' },
    el('h3', {}, 'Tiempo estimado'),
    el('div', { class: 'plan-ot-fila' }, cant, unidad, zonaComp));

  // ---- Gestiones: planilla. Cada celda se guarda al salir de ella; la última fila, vacía, agrega una gestión al
  // escribir qué hay que hacer (Enter o salir del campo) con el tipo, responsable y fecha elegidos en esa fila.
  const hoy = hoyISO();
  const selTipo = (actual, dis) => el('select', { class: 'pl-in', 'data-nativo': '', disabled: dis, 'aria-label': 'Tipo' },
    TIPOS.map(([k, n]) => el('option', { value: k, selected: k === actual }, n)));
  const selResp = (actual, dis) => el('select', { class: 'pl-in', 'data-nativo': '', disabled: dis, 'aria-label': 'Responsable' },
    el('option', { value: '' }, 'Sin asignar'), usuarios.map((u) => el('option', { value: u.user_id, selected: u.user_id === actual }, u.nombre)));
  const cuerpo = el('tbody');
  const tituloGestiones = el('h3', {});

  const cargar = async () => {
    if (!conTareas) return;
    const { data, error } = await ctx.api.from('tar_tareas').select('*').eq('orden_id', o.id).is('deleted_at', null).order('created_at');
    if (error) { avisar(error.message, 'error'); return; }
    gestiones = (data ?? []).sort((a, b) => (a.estado === 'hecha') - (b.estado === 'hecha') || String(a.fecha ?? '9').localeCompare(String(b.fecha ?? '9')));
  };
  const guardarFila = async (g, cambios) => {
    const { error } = await ctx.api.from('tar_tareas').update(cambios).eq('id', g.id);
    if (error) { avisar(error.message, 'error'); await pintar(); return; }
    Object.assign(g, cambios);
  };
  const filaGestion = (g) => {
    const dis = !edita;
    const hecha = g.estado === 'hecha';
    // Estado (pendiente, en proceso, hecha) con tar_estado: lo cambian quien edita Tareas o los responsables
    const estado = el('select', { class: `pl-in plan-ot-estado est-${g.estado}`, 'data-nativo': '', 'aria-label': `Estado de ${g.titulo}` },
      ESTADOS.map(([k, n]) => el('option', { value: k, selected: k === g.estado }, n)));
    estado.addEventListener('change', async () => {
      const { error } = await ctx.api.rpc('tar_estado', { p_tarea: g.id, p_estado: estado.value });
      if (error) avisar(error.message.includes('Sin permiso') ? 'Solo el responsable o quien edita Tareas cambia el estado.' : error.message, 'error');
      await pintar();
    });
    const titulo = el('input', { class: 'pl-in', value: g.titulo, disabled: dis, 'aria-label': 'Qué hay que hacer' });
    titulo.addEventListener('change', () => { const t = titulo.value.trim(); if (t) guardarFila(g, { titulo: t }); else titulo.value = g.titulo; });
    const tipo = selTipo(g.categoria, dis);
    tipo.addEventListener('change', () => guardarFila(g, { categoria: tipo.value }));
    const resp = selResp(g.responsable_id, dis);
    resp.addEventListener('change', () => guardarFila(g, { responsable_id: resp.value || null }));
    const fecha = el('input', { class: 'pl-in', type: 'date', value: g.fecha ?? '', disabled: dis, 'aria-label': 'Para cuándo' });
    fecha.addEventListener('change', () => guardarFila(g, { fecha: fecha.value || null }).then(() => fila.classList.toggle('plan-ot-vencida', !!(g.fecha && g.fecha < hoy && g.estado !== 'hecha'))));
    const fila = el('tr', { class: [hecha ? 'plan-ot-hecha' : '', !hecha && g.fecha && g.fecha < hoy ? 'plan-ot-vencida' : ''].filter(Boolean).join(' ') },
      el('td', {}, titulo), el('td', {}, estado), el('td', {}, tipo), el('td', {}, resp), el('td', {}, fecha),
      el('td', { class: 'plan-ot-acc' },
        el('button', { type: 'button', class: 'boton-icono', title: 'Abrir en Tareas (seguimiento y archivos)', 'aria-label': `Abrir ${g.titulo}`, onclick: async () => {
          const { abrirDetalle } = await import('../tareas/vistas/detalle.js?v=53b87a42');
          abrirDetalle(ctx, g, { usuarios, alCambiar: () => pintar() });
        } }, icono('expandir', { tam: 15 })),
        ctx.puede('tareas', 'eliminar') && !anulada ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${g.titulo}`, onclick: async () => {
          if (!confirm(`¿Quitar «${g.titulo}»?`)) return;
          const { error } = await ctx.api.from('tar_tareas').update({ deleted_at: new Date().toISOString() }).eq('id', g.id);
          if (error) avisar(error.message, 'error');
          await pintar();
        } }, icono('basura', { tam: 15 })) : null));
    return fila;
  };
  const filaNueva = () => {
    const titulo = el('input', { class: 'pl-in', placeholder: 'Agregar gestión…', 'aria-label': 'Nueva gestión: qué hay que hacer' });
    const tipo = selTipo('compras', false);
    const resp = selResp(yo, false);
    const fecha = el('input', { class: 'pl-in', type: 'date', 'aria-label': 'Nueva gestión: para cuándo' });
    let creando = false;
    const crear = async () => {
      const t = titulo.value.trim();
      if (!t || creando) return;
      creando = true;
      const { error } = await ctx.api.from('tar_tareas').insert({
        empresa_id: ctx.empresa.id, orden_id: o.id, titulo: t, categoria: tipo.value, prioridad: 'media',
        responsable_id: resp.value || null, fecha: fecha.value || null,
        detalle: `Orden de trabajo N° ${o.numero}${o.tal_vehiculos?.patente ? ` · ${verPatente(o.tal_vehiculos.patente)}` : ''}`,
      });
      creando = false;
      if (error) { avisar(error.message, 'error'); return; }
      await pintar();
      cuerpo.querySelector('tr.plan-ot-nueva input')?.focus();   // para seguir con la siguiente
    };
    titulo.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); crear(); } });
    titulo.addEventListener('change', crear);
    return el('tr', { class: 'plan-ot-nueva' },
      el('td', {}, titulo), el('td', { class: 'plan-ot-nueva-estado' }, 'Pendiente'), el('td', {}, tipo), el('td', {}, resp), el('td', {}, fecha), el('td', {}));
  };
  const pintar = async () => {
    await cargar();
    const n = pendientes();
    tituloGestiones.textContent = `Gestiones${gestiones.length ? ` (${n} pendiente${n === 1 ? '' : 's'})` : ''}`;
    cuerpo.replaceChildren(...gestiones.map(filaGestion), ...(crea ? [filaNueva()] : []));
    if (!gestiones.length && !crea) cuerpo.append(el('tr', {}, el('td', { colspan: 6, class: 'tabla-vacia' }, 'Sin gestiones.')));
    avisarCambio();
  };
  const bloqueGestiones = !conTareas ? null : el('div', { class: 'plan-ot-gestiones' }, tituloGestiones,
    el('div', { class: 'tabla-contenedor' },
      el('table', { class: 'tabla planilla plan-ot-tabla' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Qué hay que hacer'), el('th', {}, 'Estado'), el('th', {}, 'Tipo'),
          el('th', {}, 'Responsable'), el('th', {}, 'Para cuándo'), el('th', {}))),
        cuerpo)),
    el('p', { class: 'texto-suave texto-chico' }, 'Cada gestión queda como tarea en Tareas, ligada a esta orden, y le llega el aviso al responsable.'));

  await pintar();
  nodo = el('div', { class: 'ficha doc-grupo', 'data-cuenta': String(pendientes()) },
    el('h2', {}, 'Planificación'),
    bloqueEstimado,
    bloqueGestiones);
  return nodo;
}
