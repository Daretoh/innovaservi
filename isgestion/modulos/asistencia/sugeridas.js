// "Según los trabajadores" (2026-12-21, Marcaje 010): lo que cada trabajador anotó en Mis horas (mar_reportes) y aún
// está por revisar, para la semana del Registro de horas. No cuenta para el pago hasta pasarlo al registro:
// - Agregar al registro: crea la línea en asis_horas con ese horario y faena (nota "Según el trabajador: …").
// - Usar este horario: cuando ese día ya tiene una sola línea de la persona, le pone la entrada y salida anotadas.
// - Está bien: el registro ya coincide; queda revisado (ligado a la línea si hay una sola).
// - Descartar: no se usa.
// Agrupado por día y faena (2026-12-21, Enzo): un bloque por día y faena con cuántos y "Agregar todos" (solo a quien no
// tiene nada ese día) y "Descartar todos"; al abrirlo, cada persona con sus botones.
// Se arma sola (no frena la pantalla) y no muestra nada si no hay pendientes o la tabla no existe.
import { el } from '../../core/ui/dom.js?v=9615797d';
import { icono } from '../../core/ui/iconos.js?v=9615797d';
import { avisar } from '../../core/ui/aviso.js?v=9615797d';
import { nombreDia, fechaCorta, hhmm, horas, aMin } from '../../core/ui/formato.js?v=9615797d';

// Sin salida (Marcaje 013): lo anotado todavía está incompleto. No entra en "Agregar todos"; uno por uno sí se puede.
const salidaDe = (r) => (r.salida ? hhmm(r.salida) : 'sin salida');
const minutos = (r) => { const m = aMin(r.salida) - aMin(r.entrada); return m <= 0 ? m + 1440 : m; };
let css = false;

/**
 * @param ctx      contexto de la vista
 * @param opts     { desde, hasta, regs: líneas de asis_horas de la semana, nombre: (persona_id) => texto, alCambiar }
 */
export function panelSugeridas(ctx, { desde, hasta, regs, nombre, alCambiar }) {
  if (!css) { css = true; document.head.append(el('link', { rel: 'stylesheet', href: new URL('./sugeridas.css?v=9615797d', import.meta.url).href })); }
  const caja = el('div', { class: 'sug', hidden: true });
  const puedeCrear = ctx.puede('asistencia', 'crear');
  const puedeEditar = ctx.puede('asistencia', 'editar');
  const puedeRevisar = puedeCrear || puedeEditar;

  ctx.api.from('mar_reportes').select('id, persona_id, fecha, entrada, salida, faena, nota, anotado_por, created_at, vueltas')
    .eq('empresa_id', ctx.empresa.id).eq('estado', 'pendiente').gte('fecha', desde).lte('fecha', hasta)
    .order('fecha').order('entrada')
    .then(({ data, error }) => { if (!error && data?.length) pintar(data); });

  const revisar = async (r, estado, horasId = null) => {
    const { error } = await ctx.api.rpc('mar_reporte_revisar', { p_id: r.id, p_estado: estado, p_horas: horasId });
    if (error) { avisar(error.message, 'error'); return false; }
    return true;
  };

  function pintar(lista) {
    const abierto = sessionStorage.getItem('isg.sug.abierto') !== '0';
    const cuerpo = el('div', { class: 'sug-lista', hidden: !abierto });
    const cab = el('button', { type: 'button', class: 'sug-cab', 'aria-expanded': String(abierto), onclick: () => {
      cuerpo.hidden = !cuerpo.hidden; cab.setAttribute('aria-expanded', String(!cuerpo.hidden));
      sessionStorage.setItem('isg.sug.abierto', cuerpo.hidden ? '0' : '1');
    } },
    icono('users', { tam: 16 }), el('strong', {}, 'Según los trabajadores'),
    el('span', { class: 'sug-num' }, String(lista.length)),
    el('span', { class: 'texto-suave texto-chico' }, 'Horas anotadas en la Bitácora por cada trabajador o su capataz, por revisar. No cuentan hasta pasarlas al registro.'),
    el('span', { class: 'sug-flecha' }, icono('abajo', { tam: 16 })));

    // Bloques por día y faena
    const grupos = new Map();
    for (const r of lista) { const k = `${r.fecha}|${r.faena ?? ''}`; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r); }
    for (const filas of grupos.values()) {
      const g = filas[0];
      const detalle = el('div', { class: 'sug-detalle' });
      const acciones = [];   // por persona: { agregar (si no tiene nada ese día), descartar }
      const contar = el('span', { class: 'texto-suave texto-chico' });
      const bloque = el('details', { class: 'sug-grupo', open: filas.length === 1 });
      const pintarCuenta = () => {
        const n = detalle.querySelectorAll('.sug-fila').length;
        if (!n) { bloque.remove(); if (!cuerpo.querySelector('.sug-fila')) caja.hidden = true; return; }
        const hs = [...new Set(filas.filter((r) => detalle.querySelector(`[data-id="${r.id}"]`)).map((r) => `${hhmm(r.entrada)} → ${salidaDe(r)}`))];
        const vtas = filas.filter((r) => detalle.querySelector(`[data-id="${r.id}"]`)).reduce((t, r) => t + (r.vueltas || 0), 0);
        contar.textContent = `${n} persona${n > 1 ? 's' : ''} · ${hs.length === 1 ? hs[0] : `${hs.length} horarios`}${vtas ? ` · ${vtas} vuelta${vtas > 1 ? 's' : ''}` : ''}`;
        btnTodos.hidden = !acciones.some((a) => a.agregar && detalle.contains(a.fila));
      };
      const enLote = async (tipo) => {
        const lote = acciones.filter((a) => detalle.contains(a.fila) && (tipo === 'descartar' || a.agregar));
        if (!lote.length) return;
        if (tipo === 'descartar' && !confirm(`¿Descartar lo anotado por ${lote.length} persona${lote.length > 1 ? 's' : ''}?`)) return;
        btnTodos.disabled = true; btnDescartar.disabled = true;
        let ok = 0;
        for (const a of lote) if (await (tipo === 'descartar' ? a.descartar(true) : a.agregar(true))) ok++;
        btnTodos.disabled = false; btnDescartar.disabled = false;
        avisar(`${tipo === 'descartar' ? 'Descartadas' : 'Agregadas al registro'}: ${ok} de ${lote.length}.`, ok === lote.length ? undefined : 'error');
        pintarCuenta(); alCambiar?.();
      };
      const btnTodos = el('button', { type: 'button', class: 'boton boton-primario boton-chico', title: 'Agrega al registro a quienes no tienen nada ese día y ya tienen salida; los demás se revisan uno por uno', onclick: (ev) => { ev.preventDefault(); enLote('agregar'); } }, 'Agregar todos');
      const btnDescartar = el('button', { type: 'button', class: 'boton-enlace boton-chico', onclick: (ev) => { ev.preventDefault(); enLote('descartar'); } }, 'Descartar todos');
      bloque.append(
        el('summary', {},
          el('div', { class: 'sug-gtit' }, el('strong', {}, `${nombreDia(g.fecha)} ${fechaCorta(g.fecha)}`), el('span', {}, g.faena || 'Sin faena'), contar),
          puedeRevisar ? el('div', { class: 'sug-acciones' }, puedeCrear ? btnTodos : null, btnDescartar) : null,
          el('span', { class: 'sug-flecha' }, icono('abajo', { tam: 16 }))),
        detalle);
      cuerpo.append(bloque);

    for (const r of filas) {
      const delDia = regs.filter((h) => h.persona_id === r.persona_id && h.fecha === r.fecha && !String(h.id).startsWith('marca:'));   // sin las entradas abiertas del marcaje
      const unaSola = delDia.length === 1 ? delDia[0] : null;
      const coincide = delDia.some((h) => hhmm(h.entrada) === hhmm(r.entrada) && (!r.salida || hhmm(h.salida) === hhmm(r.salida)));
      const fila = el('div', { class: 'sug-fila', 'data-id': r.id });
      const ocupado = (b) => { for (const x of fila.querySelectorAll('button')) x.disabled = b; };
      const listo = (msg, callado) => { if (!callado) avisar(msg); fila.remove(); if (!callado) { pintarCuenta(); alCambiar?.(); } return true; };

      const agregar = async (callado = false) => {
        ocupado(true);
        const notas = `Según el trabajador${r.nota ? `: ${r.nota}` : ''}`.slice(0, 500);
        const { data, error } = await ctx.api.from('asis_horas').insert({ empresa_id: ctx.empresa.id, persona_id: r.persona_id, fecha: r.fecha,
          entrada: r.entrada, salida: r.salida, faena: r.faena || null, vueltas: r.vueltas || 0, notas }).select('id').single();
        if (error) { ocupado(false); avisar(error.message, 'error'); return false; }
        if (await revisar(r, 'tomada', data.id)) return listo('Agregado al registro.', callado);
        ocupado(false); return false;
      };
      const usarHorario = async () => {
        ocupado(true);
        const { data, error } = await ctx.api.from('asis_horas').update({ entrada: r.entrada, ...(r.salida ? { salida: r.salida } : {}), ...(r.vueltas > 0 ? { vueltas: r.vueltas } : {}) }).eq('id', unaSola.id).select('id');
        if (error || !data?.length) { ocupado(false); avisar(error?.message ?? 'No se pudo cambiar esa línea.', 'error'); return; }
        if (await revisar(r, 'tomada', unaSola.id)) listo('Horario cambiado en el registro.'); else ocupado(false);
      };
      const estaBien = async () => { ocupado(true); if (await revisar(r, 'tomada', unaSola?.id ?? null)) listo('Revisado.'); else ocupado(false); };
      const descartar = async (callado = false) => { ocupado(true); if (await revisar(r, 'descartada')) return listo('Descartado.', callado); ocupado(false); return false; };
      acciones.push({ fila, agregar: puedeCrear && !delDia.length && r.salida ? agregar : null, descartar });

      fila.append(
        el('div', { class: 'sug-quien' }, el('strong', {}, nombre(r.persona_id)), r.anotado_por ? el('span', { class: 'texto-suave texto-chico' }, `Anotó ${r.anotado_por}`) : null),
        el('div', { class: 'sug-dato' },
          el('span', { class: 'sug-horario' }, `${hhmm(r.entrada)} → ${salidaDe(r)}`, r.salida ? el('span', { class: 'texto-suave' }, ` · ${horas(minutos(r))}`) : null,
            r.vueltas > 0 ? el('span', { class: 'texto-suave' }, ` · ${r.vueltas} vuelta${r.vueltas > 1 ? 's' : ''}`) : null),
          r.nota ? el('span', { class: 'texto-suave texto-chico sug-nota' }, `“${r.nota}”`) : null),
        el('div', { class: 'sug-registro texto-chico' },
          el('span', { class: 'texto-suave' }, 'En el registro: '),
          delDia.length ? delDia.map((h, i) => el('span', { class: coincide && hhmm(h.entrada) === hhmm(r.entrada) && (!r.salida || hhmm(h.salida) === hhmm(r.salida)) ? 'sug-igual' : '' },
            `${i ? ', ' : ''}${h.entrada ? hhmm(h.entrada) : '—'} → ${h.salida ? hhmm(h.salida) : '—'}`)) : el('span', { class: 'sug-nada' }, 'nada ese día')),
        puedeRevisar ? el('div', { class: 'sug-acciones' },
          puedeCrear && !coincide ? el('button', { type: 'button', class: 'boton boton-primario boton-chico', onclick: () => agregar() }, 'Agregar al registro') : null,
          puedeEditar && unaSola && !coincide && unaSola.origen !== 'marcaje' ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', title: 'Cambia la entrada y la salida de la línea que ya está ese día', onclick: usarHorario }, 'Usar este horario') : null,
          delDia.length ? el('button', { type: 'button', class: `boton ${coincide ? 'boton-primario' : 'boton-secundario'} boton-chico`, title: 'El registro ya está bien: lo marca revisado sin cambiar nada', onclick: estaBien }, 'Está bien') : null,
          el('button', { type: 'button', class: 'boton-enlace boton-chico', onclick: () => descartar() }, 'Descartar')) : null);
      detalle.append(fila);
    }
      pintarCuenta();
    }
    caja.replaceChildren(cab, cuerpo);
    caja.hidden = false;
  }
  return caja;
}
