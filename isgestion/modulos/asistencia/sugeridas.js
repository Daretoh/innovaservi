// "Según los trabajadores" (2026-12-21, Marcaje 010): lo que cada trabajador anotó en Mis horas (mar_reportes) y aún
// está por revisar, para la semana del Registro de horas. No cuenta para el pago hasta pasarlo al registro:
// - Agregar al registro: crea la línea en asis_horas con ese horario y faena (nota "Según el trabajador: …").
// - Usar este horario: cuando ese día ya tiene una sola línea de la persona, le pone la entrada y salida anotadas.
// - Está bien: el registro ya coincide; queda revisado (ligado a la línea si hay una sola).
// - Descartar: no se usa.
// Se arma sola (no frena la pantalla) y no muestra nada si no hay pendientes o la tabla no existe.
import { el } from '../../core/ui/dom.js?v=a1977ac';
import { icono } from '../../core/ui/iconos.js?v=a1977ac';
import { avisar } from '../../core/ui/aviso.js?v=a1977ac';
import { nombreDia, fechaCorta, hhmm, horas, aMin } from '../../core/ui/formato.js?v=a1977ac';

const minutos = (r) => { const m = aMin(r.salida) - aMin(r.entrada); return m <= 0 ? m + 1440 : m; };
let css = false;

/**
 * @param ctx      contexto de la vista
 * @param opts     { desde, hasta, regs: líneas de asis_horas de la semana, nombre: (persona_id) => texto, alCambiar }
 */
export function panelSugeridas(ctx, { desde, hasta, regs, nombre, alCambiar }) {
  if (!css) { css = true; document.head.append(el('link', { rel: 'stylesheet', href: new URL('./sugeridas.css?v=a1977ac', import.meta.url).href })); }
  const caja = el('div', { class: 'sug', hidden: true });
  const puedeCrear = ctx.puede('asistencia', 'crear');
  const puedeEditar = ctx.puede('asistencia', 'editar');
  const puedeRevisar = puedeCrear || puedeEditar;

  ctx.api.from('mar_reportes').select('id, persona_id, fecha, entrada, salida, faena, nota, anotado_por, created_at')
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

    for (const r of lista) {
      const delDia = regs.filter((h) => h.persona_id === r.persona_id && h.fecha === r.fecha && !String(h.id).startsWith('marca:'));   // sin las entradas abiertas del marcaje
      const unaSola = delDia.length === 1 ? delDia[0] : null;
      const coincide = delDia.some((h) => hhmm(h.entrada) === hhmm(r.entrada) && hhmm(h.salida) === hhmm(r.salida));
      const fila = el('div', { class: 'sug-fila' });
      const ocupado = (b) => { for (const x of fila.querySelectorAll('button')) x.disabled = b; };
      const listo = (msg) => { avisar(msg); fila.remove(); if (!cuerpo.querySelector('.sug-fila')) caja.hidden = true; alCambiar?.(); };

      const agregar = async () => {
        ocupado(true);
        const notas = `Según el trabajador${r.nota ? `: ${r.nota}` : ''}`.slice(0, 500);
        const { data, error } = await ctx.api.from('asis_horas').insert({ empresa_id: ctx.empresa.id, persona_id: r.persona_id, fecha: r.fecha,
          entrada: r.entrada, salida: r.salida, faena: r.faena || null, vueltas: 0, notas }).select('id').single();
        if (error) { ocupado(false); avisar(error.message, 'error'); return; }
        if (await revisar(r, 'tomada', data.id)) listo('Agregado al registro.'); else ocupado(false);
      };
      const usarHorario = async () => {
        ocupado(true);
        const { data, error } = await ctx.api.from('asis_horas').update({ entrada: r.entrada, salida: r.salida }).eq('id', unaSola.id).select('id');
        if (error || !data?.length) { ocupado(false); avisar(error?.message ?? 'No se pudo cambiar esa línea.', 'error'); return; }
        if (await revisar(r, 'tomada', unaSola.id)) listo('Horario cambiado en el registro.'); else ocupado(false);
      };
      const estaBien = async () => { ocupado(true); if (await revisar(r, 'tomada', unaSola?.id ?? null)) listo('Revisado.'); else ocupado(false); };
      const descartar = async () => { ocupado(true); if (await revisar(r, 'descartada')) listo('Descartado.'); else ocupado(false); };

      fila.append(
        el('div', { class: 'sug-quien' }, el('strong', {}, nombre(r.persona_id)), el('span', { class: 'texto-suave texto-chico' }, `${nombreDia(r.fecha)} ${fechaCorta(r.fecha)}`), r.anotado_por ? el('span', { class: 'texto-suave texto-chico' }, `Anotó ${r.anotado_por}`) : null),
        el('div', { class: 'sug-dato' },
          el('span', { class: 'sug-horario' }, `${hhmm(r.entrada)} → ${hhmm(r.salida)}`, el('span', { class: 'texto-suave' }, ` · ${horas(minutos(r))}`)),
          el('span', {}, r.faena || 'Sin faena'),
          r.nota ? el('span', { class: 'texto-suave texto-chico sug-nota' }, `“${r.nota}”`) : null),
        el('div', { class: 'sug-registro texto-chico' },
          el('span', { class: 'texto-suave' }, 'En el registro: '),
          delDia.length ? delDia.map((h, i) => el('span', { class: coincide && hhmm(h.entrada) === hhmm(r.entrada) && hhmm(h.salida) === hhmm(r.salida) ? 'sug-igual' : '' },
            `${i ? ', ' : ''}${h.entrada ? hhmm(h.entrada) : '—'} → ${h.salida ? hhmm(h.salida) : '—'}`)) : el('span', { class: 'sug-nada' }, 'nada ese día')),
        puedeRevisar ? el('div', { class: 'sug-acciones' },
          puedeCrear && !coincide ? el('button', { type: 'button', class: 'boton boton-primario boton-chico', onclick: agregar }, 'Agregar al registro') : null,
          puedeEditar && unaSola && !coincide && unaSola.origen !== 'marcaje' ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', title: 'Cambia la entrada y la salida de la línea que ya está ese día', onclick: usarHorario }, 'Usar este horario') : null,
          delDia.length ? el('button', { type: 'button', class: `boton ${coincide ? 'boton-primario' : 'boton-secundario'} boton-chico`, title: 'El registro ya está bien: lo marca revisado sin cambiar nada', onclick: estaBien }, 'Está bien') : null,
          el('button', { type: 'button', class: 'boton-enlace boton-chico', onclick: descartar }, 'Descartar')) : null);
      cuerpo.append(fila);
    }
    caja.replaceChildren(cab, cuerpo);
    caja.hidden = false;
  }
  return caja;
}
