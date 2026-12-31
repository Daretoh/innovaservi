// Planificar una faena en un día: horario, dotación del día, cuadrilla, vehículos, notas,
// enviar / reabrir y generar las horas en Asistencia.
// Ruta: #/ope.plan?f=<faena_id>&d=<fecha>
import { el } from '../../../core/ui/dom.js?v=d450de3c';
import { icono } from '../../../core/ui/iconos.js?v=d450de3c';
import { boton } from '../../../core/ui/tabla.js?v=d450de3c';
import { abrirFormulario } from '../../../core/ui/modal.js?v=d450de3c';
import { avisar } from '../../../core/ui/aviso.js?v=d450de3c';
import { hhmm, nombreDia, fechaLarga, hoyISO, sumarDias, diaLocal } from '../../../core/ui/formato.js?v=d450de3c';
import { seccionPreparacion } from './preparacion.js?v=d450de3c';
import { cargarBase, cargarSemana, etiquetaFaena, horarioDe, dotacionDe, dotTotal, dotTexto, ocupacion, ROLES, nombreRol, nombreCompleto, partesDeRango, estadoParte, pideInformeFaena, carpetaTerreno } from '../datos.js?v=d450de3c';

export default async function vista(ctx) {
  const { f: faenaId, d: fecha } = ctx.params;
  const [base, semana, partes] = await Promise.all([cargarBase(ctx), cargarSemana(ctx, fecha, fecha), partesDeRango(ctx, fecha, fecha)]);
  const f = semana.faenas.find((x) => x.id === faenaId);
  const volver = el('a', { class: 'volver', href: ctx.ruta('ope.planificacion') }, icono('volver', { tam: 16 }), 'Planificación semanal');
  if (!f) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Faena no encontrada para ese día'));

  const p = semana.planDe(f, fecha);
  const enviada = p?.estado === 'enviada';
  const editable = ctx.puede('ope', 'editar') && ctx.puede('ope', 'crear') && !enviada;
  const e = etiquetaFaena(f, base);
  const h = horarioDe(f, p);
  const dot = dotacionDe(f, p);
  const asignados = p?.ope_plan_personas ?? [];
  const ocup = ocupacion(semana, fecha);
  // Faenas juntas (Faenas 014): las otras del grupo ese día; la cuadrilla es la misma y las horas se generan una vez
  const juntas = p?.junta_id ? semana.faenas.filter((x) => x.id !== f.id && semana.planDe(x, fecha)?.junta_id === p.junta_id) : [];
  const generadasJunta = p?.horas_generadas_at ?? juntas.map((x) => semana.planDe(x, fecha)?.horas_generadas_at).find(Boolean);

  // Crea la planificación del día la primera vez que se cambia algo
  // Una sola vez aunque se hagan dos cambios seguidos antes del refresco (antes el segundo chocaba con unique (faena_id, fecha))
  let planProm = null;
  const asegurarPlan = () => {
    if (p) return Promise.resolve(p.id);
    planProm ??= (async () => {
      const { data, error } = await ctx.api.from('ope_plan').insert({
        empresa_id: ctx.empresa.id, faena_id: f.id, fecha,   // sin copiar el horario: rige el de la faena (Calendario), Faenas 010
      }).select('id').single();
      if (!error) return data.id;
      const r = await ctx.api.from('ope_plan').select('id').eq('faena_id', f.id).eq('fecha', fecha).maybeSingle();
      if (r.data) return r.data.id;
      planProm = null; throw new Error(error.message);
    })();
    return planProm;
  };
  const accion = (fn, ok) => async (...a) => {
    try { await fn(...a); if (ok) avisar(ok); ctx.refrescar(); } catch (err) { avisar(err.message, 'error'); }
  };

  // ---- Cuadrilla
  const conteo = Object.fromEntries(ROLES.map(([k]) => [k, asignados.filter((x) => x.rol === k).length]));
  const filasCuadrilla = asignados.map((x) => {
    const v = base.personas.get(x.persona_id);
    const otras = (ocup.get(x.persona_id) ?? []).filter((o) => o.id !== f.id);
    const inic = v ? `${v.personas.nombres?.[0] ?? ''}${v.personas.apellido_paterno?.[0] ?? ''}`.toUpperCase() : '?';
    return el('div', { class: 'doc-fila' },
      el('span', { class: `mini-avatar rol-${x.rol}` }, inic),
      el('div', { class: 'doc-nombre' }, el('strong', {}, v ? nombreCompleto(v.personas) : 'Persona'),
        el('span', { class: 'etiqueta' }, nombreRol[x.rol]),
        otras.length ? el('span', { class: 'chip chip-venc', title: otras.map((o) => o.titulo).join(', ') }, `También en: ${otras.map((o) => o.titulo).join(', ')}`) : null),
      editable ? el('div', { class: 'doc-acciones' }, el('button', {
        type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar a ${v ? nombreCompleto(v.personas) : 'persona'}`,
        onclick: accion(async () => {
          const { error } = await ctx.api.from('ope_plan_personas').delete().eq('plan_id', p.id).eq('persona_id', x.persona_id);
          if (error) throw new Error(error.message);
        }, 'Persona quitada.'),
      }, icono('basura', { tam: 16 }))) : null);
  });

  const yaAsignados = new Set(asignados.map((x) => x.persona_id));
  const candidatos = base.activos.filter((v) => !yaAsignados.has(v.persona_id));
  // Postulantes en proceso (módulo Postulantes): como "en espera" de InnovaGestión; al asignarlos se contratan
  const postulantes = editable && ctx.puede('postulantes', 'ver') && ctx.puede('postulantes', 'editar') && ctx.puede('personas', 'crear')
    ? ((await ctx.api.from('sel_postulantes').select('id, nombres, apellido_paterno, apellido_materno, rut, cargo').eq('empresa_id', ctx.empresa.id).eq('estado', 'activo').is('deleted_at', null).order('nombres')).data ?? [])
    : [];
  const selector = el('select', { class: 'campo', 'aria-label': 'Persona para agregar' },
    el('option', { value: '' }, 'Agregar persona…'),
    el('optgroup', { label: 'Trabajadores' }, candidatos.map((v) => {
      const otras = ocup.get(v.persona_id) ?? [];
      return el('option', { value: v.persona_id }, `${nombreCompleto(v.personas)} · ${nombreRol[v.rol]}${otras.length ? ` · ocupado en ${otras.map((o) => o.titulo).join(', ')}` : ' · libre'}`);
    })),
    postulantes.length ? el('optgroup', { label: 'Postulantes (se contratan al asignarlos)' }, postulantes.map((x) => el('option', { value: `post:${x.id}` },
      `${[x.nombres, x.apellido_paterno, x.apellido_materno].filter(Boolean).join(' ')}${x.rut ? '' : ' · sin RUT'}`))) : null);
  const asignarTrabajador = accion(async (v) => {
    const planId = await asegurarPlan();
    const { error } = await ctx.api.from('ope_plan_personas').insert({ plan_id: planId, empresa_id: ctx.empresa.id, persona_id: v.persona_id, rol: v.rol });
    if (error) throw new Error(error.message);
  }, 'Persona asignada.');
  selector.addEventListener('change', () => {
    if (selector.value.startsWith('post:')) {
      try { contratarYAsignar(ctx, postulantes.find((x) => `post:${x.id}` === selector.value), f, fecha, asegurarPlan); } catch (err) { avisar(err.message, 'error'); }
      selector.value = '';
      return;
    }
    const v = base.activos.find((x) => x.persona_id === selector.value);
    if (v) asignarTrabajador(v);
  });

  // ---- Notas (se guardan al salir del campo). Sin horario del día ni vehículos (Enzo, 2026-11-30): el horario es el de la faena (Calendario)
  const notas = Object.assign(el('textarea', { class: 'campo', rows: 3, disabled: !editable, 'aria-label': 'Notas' }), { value: p?.notas ?? '' });
  const guardarCampos = accion(async () => {
    const planId = await asegurarPlan();
    const { error } = await ctx.api.from('ope_plan').update({ notas: notas.value.trim() || null }).eq('id', planId);
    if (error) throw new Error(error.message);
  }, 'Guardado.');
  const enCuadrilla = asignados.map((x) => base.personas.get(x.persona_id)).filter(Boolean);
  const otros = base.activos.filter((v) => !yaAsignados.has(v.persona_id));
  const preparador = el('select', { class: 'campo', disabled: !editable, 'aria-label': 'Preparador' },
    el('option', { value: '' }, 'Sin preparador'),
    enCuadrilla.length ? el('optgroup', { label: 'De la cuadrilla' }, enCuadrilla.map((v) => el('option', { value: v.persona_id, selected: v.persona_id === p?.preparador_id }, nombreCompleto(v.personas)))) : null,
    el('optgroup', { label: 'Otras personas' }, otros.map((v) => el('option', { value: v.persona_id, selected: v.persona_id === p?.preparador_id }, nombreCompleto(v.personas)))));
  preparador.addEventListener('change', accion(async () => {
    const planId = await asegurarPlan();
    const { error } = await ctx.api.from('ope_plan').update({ preparador_id: preparador.value || null }).eq('id', planId);
    if (error) throw new Error(error.message);
  }, 'Preparador guardado.'));
  notas.addEventListener('change', guardarCampos);

  // ---- Acciones de estado
  const acciones = [];
  if (!enviada && ctx.puede('ope', 'editar') && asignados.length) {
    acciones.push(boton('Enviar planificación', { icono: 'check', tipo: 'primario', onclick: accion(async () => {
      const { error } = await ctx.api.from('ope_plan').update({ estado: 'enviada', enviada_at: new Date().toISOString(), enviada_por: ctx.usuario.id }).eq('id', p.id);
      if (error) throw new Error(error.message);
    }, 'Planificación enviada.') }));
  }
  if (enviada && ctx.puede('ope', 'editar')) {
    acciones.push(boton('Reabrir', { icono: 'editar', onclick: accion(async () => {
      const { error } = await ctx.api.from('ope_plan').update({ estado: 'borrador' }).eq('id', p.id);
      if (error) throw new Error(error.message);
    }, 'Planificación reabierta.') }));
  }
  if (enviada && ctx.puede('asistencia', 'crear')) {
    acciones.push(generadasJunta
      ? el('span', { class: 'chip chip-ok' }, icono('check', { tam: 14 }), `Horas generadas el ${new Date(generadasJunta).toLocaleDateString('es-CL')}`)
      : boton('Generar horas en Asistencia', { icono: 'reloj', onclick: () => generarHoras(ctx, f, p, e, base, juntas.map((x) => ({ f: x, p: semana.planDe(x, fecha) }))) }));
  }

  // Días de la misma faena (si dura más de un día)
  // Días a elección: solo esos; si no, todo el rango
  const diasFaena = f.dias?.length ? [...f.dias].sort() : (() => { const l = []; for (let d = f.fecha_inicio; d <= f.fecha_fin; d = sumarDias(d, 1)) l.push(d); return l; })();
  const iDia = diasFaena.indexOf(fecha);
  const irDia = (n) => { const d = diasFaena[iDia + n]; return iDia >= 0 && d ? ctx.ruta('ope.plan', { f: f.id, d }) : null; };
  const navDia = diasFaena.length > 1 ? el('div', { class: 'nav-periodo faena-dias' },
    irDia(-1) ? el('a', { class: 'boton-icono', href: irDia(-1), 'aria-label': 'Día anterior de la faena' }, icono('volver')) : el('span', { class: 'boton-icono' }),
    el('span', { class: 'texto-chico texto-suave' }, `Día ${iDia + 1} de ${diasFaena.length}${f.dias?.length ? ' (días a elección)' : ''}`),
    irDia(1) ? el('a', { class: 'boton-icono', href: irDia(1), 'aria-label': 'Día siguiente de la faena' }, icono('derecha')) : el('span', { class: 'boton-icono' })) : null;
  const nec = dotTotal(dot);
  const barra = el('div', { class: 'faena-dotacion', title: `${asignados.length} de ${nec || '?'} asignados` },
    el('i', { class: asignados.length >= nec && nec ? 'completa' : '', style: `width:${nec ? Math.min(100, Math.round((asignados.length / nec) * 100)) : 0}%` }));
  return el('section', { class: 'listado' },
    volver,
    el('header', { class: 'listado-cabecera faena-cabecera', style: `--c:${e.color}` },
      el('div', {},
        el('span', { class: 'faena-fecha' }, `${nombreDia(fecha)} ${fechaLarga(fecha)}${fecha === hoyISO() ? ' · hoy' : ''}`),
        el('h1', {}, f.titulo),
        el('p', { class: 'texto-suave' }, el('span', { class: 'punto', style: `background:${e.color}` }), ` ${e.texto}`, h.ini ? ` · ${hhmm(h.ini)}${h.fin ? `–${hhmm(h.fin)}` : ''}` : ''), navDia),
      el('div', { class: 'listado-acciones' }, el('span', { class: `chip ${enviada ? 'chip-ok' : 'chip-pend'}` }, enviada ? 'Enviada' : 'Borrador'), acciones)),
    enviada ? el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Planificación enviada: está bloqueada. Para cambiarla, reábrela.') : null,
    juntas.length ? el('p', { class: 'aviso-bandeja' }, icono('enlace', { tam: 16 }),
      `Junta con ${juntas.map((x) => `${etiquetaFaena(x, base).texto} · ${x.titulo}`).join(', ')}: la misma cuadrilla ese día (quien pongas o quites aquí queda igual allá, y se envían juntas). Se separa en la Planificación semanal.`) : null,
    el('div', { class: 'plan-editor' },
      el('div', { class: 'ficha doc-grupo' },
        el('div', { class: 'listado-cabecera' },
          el('h2', {}, `Cuadrilla (${asignados.length}/${dotTotal(dot) || '?'})`),
          editable ? boton('Ajustar dotación del día', { onclick: () => ajustarDotacion(ctx, f, p, asegurarPlan) }) : null),
        barra,
        el('p', { class: 'texto-suave' }, `Necesarios: ${dotTexto(dot)}${p?.dotacion ? ' (ajustado para este día)' : ''}. Asignados: `,
          ROLES.filter(([k]) => conteo[k] || k !== 'cap').map(([k, s, pl]) => `${conteo[k]} ${(conteo[k] === 1 ? s : pl).toLowerCase()}`).join(' · ')),
        filasCuadrilla.length ? filasCuadrilla : el('p', { class: 'texto-suave' }, 'Nadie asignado todavía.'),
        editable ? selector : null),
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Preparador'),
        el('div', { class: 'form-fila' }, el('label', {}, 'Prepara la carga'), preparador),
        el('h2', {}, 'Notas'), notas),
      el('div', { class: 'ficha doc-grupo' },
        el('h2', {}, 'Lo que pide la faena'),
        f.tareas?.length ? el('ol', {}, f.tareas.map((t) => { const ok = (f.tareas_check ?? []).some((x) => x.ok && String(x.t).trim().toLowerCase() === t.trim().toLowerCase()); return el('li', { class: ok ? 'tarea-ok' : '' }, t); })) : el('p', { class: 'texto-suave' }, 'Sin tareas.'),
        await observaciones(ctx, f),
        el('p', { class: 'texto-suave texto-chico' }, diasFaena.length > 1 ? (f.dias?.length ? `Faena de ${diasFaena.length} días a elección (${diasFaena.map((d) => fechaLarga(d)).join(', ')}): cada día se planifica por separado.` : `Faena del ${fechaLarga(f.fecha_inicio)} al ${fechaLarga(f.fecha_fin)}: cada día se planifica por separado.`) : ''),
        await seccionCarpeta(ctx, f, base, fecha),
        partes ? seccionParte(ctx, f, fecha, base, estadoParte(partes, f, fecha, base, hoyISO()), partes) : null)),
    await seccionPreparacion(ctx, { f, p, base, asegurarPlan }),
  );
}

// Carpeta a terreno (Faenas 006): AST y permiso de trabajo que hay que imprimir y llevar. Por omisión, lo del cliente.
async function seccionCarpeta(ctx, f, base, fecha) {
  const { cargarDocsTerreno, bloqueDocsTerreno, formatosParaImprimir, bloqueFormatosImprimir } = await import('../terreno-docs.js?v=d450de3c');
  const nuestros = await formatosParaImprimir(ctx).catch(() => []);
  const docs = (await cargarDocsTerreno(ctx, fecha, fecha).catch(() => new Map())).get(`${f.id}|${fecha}`) ?? [];
  const cli = base.clientes.find((c) => c.id === f.tercero_id) ?? {};
  const editable = ctx.puede('ope', 'editar');
  const casilla = (col, k, texto) => {
    const porCliente = !!cli[k];
    const i = el('input', { type: 'checkbox', class: 'interruptor', checked: f[col] ?? porCliente, disabled: !editable });
    i.addEventListener('change', async () => {
      const valor = i.checked === porCliente ? null : i.checked;
      const { data, error } = await ctx.api.from('ope_faenas').update({ [col]: valor }).eq('id', f.id).select('id');
      if (error || !data?.length) { i.checked = !i.checked; avisar(error?.message ?? 'Sin permiso para cambiar la faena.', 'error'); return; }
      f[col] = valor;
      avisar(`${texto}: ${i.checked ? 'sí' : 'no'}.`);
    });
    return el('label', { class: 'casilla' }, i, texto, el('span', { class: 'texto-suave texto-chico' }, ` (el cliente, por omisión: ${porCliente ? 'sí' : 'no'})`));
  };
  return el('div', {},
    el('h2', {}, 'Carpeta a terreno'),
    el('p', { class: 'texto-suave texto-chico' }, 'Lo que hay que imprimir y llevar a la faena. Se ve también en Prevención SST → Documentos de terreno.'),
    casilla('pide_ast', 'pideAst', 'Lleva AST'),
    casilla('pide_permiso', 'pidePermiso', 'Exige permiso de trabajo'),
    bloqueFormatosImprimir(ctx, nuestros, [cli.nombre, base.sitios.find((x) => x.id === f.sitio_id)?.nombre].filter(Boolean).join(' '), { faenaId: f.id, fecha, terceroId: f.tercero_id }),
    el('p', { class: 'texto-suave texto-chico' }, 'Firmados en terreno, se adjuntan aquí (foto o PDF):'),
    bloqueDocsTerreno(ctx, { f, fecha, docs, alCambiar: () => ctx.refrescar() }));
}

// Parte de trabajo de esta faena-día (módulo Reportes): estado y acceso, o crearlo
function seccionParte(ctx, f, fecha, base, rep, partes) {
  const parte = partes.get(`${f.id}|${fecha}`);
  const crear = async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const { data: cfg } = await ctx.api.from('rep_config').select('responsable').eq('empresa_id', ctx.empresa.id).maybeSingle();
      const sitio = base.sitios.find((s) => s.id === f.sitio_id);
      const { data: nuevo, error } = await ctx.api.from('rep_partes').insert({
        empresa_id: ctx.empresa.id, tercero_id: f.tercero_id, sitio_id: f.sitio_id, lugar: sitio?.nombre ?? null, fecha, responsable: cfg?.responsable ?? null,
      }).select('id').single();
      if (error) throw new Error(error.message);
      const { error: e2 } = await ctx.api.from('rep_parte_faenas').insert({ parte_id: nuevo.id, empresa_id: ctx.empresa.id, faena_id: f.id, fecha });
      if (e2) { await ctx.api.from('rep_partes').delete().eq('id', nuevo.id); throw new Error(e2.code === '23505' ? 'Esta faena-día ya tiene parte.' : e2.message); }
      location.hash = ctx.ruta('reportes.parte', { id: nuevo.id });
    } catch (err) { avisar(err.message, 'error'); b.disabled = false; }
  };
  // Esta faena lleva informe (por omisión, lo del cliente). Si lleva y no tiene parte, se avisa en Partes de trabajo.
  const porCliente = !!base.clientes.find((c) => c.id === f.tercero_id)?.pideInforme;
  const lleva = el('input', { type: 'checkbox', class: 'interruptor', checked: pideInformeFaena(f, base), disabled: !ctx.puede('ope', 'editar') });
  lleva.addEventListener('change', async () => {
    const valor = lleva.checked === porCliente ? null : lleva.checked;   // igual que el cliente: vuelve a seguirlo
    const { data, error } = await ctx.api.from('ope_faenas').update({ pide_informe: valor }).eq('id', f.id).select('id');
    if (error || !data?.length) { lleva.checked = !lleva.checked; avisar(error?.message ?? 'Sin permiso para cambiar la faena.', 'error'); return; }
    f.pide_informe = valor;
    avisar(lleva.checked ? 'Esta faena lleva informe de trabajo.' : 'Esta faena no lleva informe.');
  });
  return el('div', {},
    el('h2', {}, 'Parte de trabajo'),
    el('label', { class: 'casilla', title: 'Si lleva informe y no tiene parte, se avisa en Partes de trabajo y en Planificación' }, lleva,
      'Esta faena lleva informe', el('span', { class: 'texto-suave texto-chico' }, ` (el cliente, por omisión: ${porCliente ? 'sí' : 'no'})`)),
    el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' }, rep ? el('span', { class: `chip ${rep.clase}` }, rep.texto) : el('span', { class: 'texto-suave' }, 'Sin parte')),
      parte
        ? el('a', { class: 'boton boton-secundario', href: ctx.ruta('reportes.parte', { id: parte.id }) }, icono('camara', { tam: 16 }), 'Abrir parte')
        : ctx.puede('reportes', 'crear') ? boton('Crear parte', { icono: 'camara', onclick: crear }) : null),
    el('p', { class: 'texto-suave texto-chico' }, 'La cuadrilla también puede subir las fotos por etapa desde el link del checklist.'));
}

// Un postulante asignado a una faena se contrata (como el "en espera" que pasaba a activo en InnovaGestión)
function contratarYAsignar(ctx, x, f, fecha, asegurarPlan) {
  if (!x) return;
  const nombre = [x.nombres, x.apellido_paterno].filter(Boolean).join(' ');
  if (!x.rut) throw new Error(`${nombre} no tiene RUT: complétalo en Postulantes para poder contratarlo.`);
  abrirFormulario({
    titulo: `Contratar y asignar a ${nombre}`,
    mensaje: `Queda como trabajador de la empresa desde el ${fechaLarga(fecha)} (con el vínculo que elijas) y asignado a ${f.titulo}. En Postulantes queda como contratado.`,
    campos: [
      { id: 'cargo', etiqueta: 'Cargo', valor: x.cargo ?? '' },
      { id: 'tipo_vinculo', etiqueta: 'Vínculo', opciones: [['spot', 'Spot'], ['contrato', 'Contrato'], ['honorarios', 'Honorarios'], ['practica', 'Práctica']], valor: 'spot' },
    ],
    textoGuardar: 'Contratar y asignar',
    alGuardar: async (v) => {
      const { data: personaId, error } = await ctx.api.rpc('sel_contratar', { p_postulante: x.id, p_cargo: v.cargo || null, p_tipo_vinculo: v.tipo_vinculo, p_fecha_ingreso: fecha });
      if (error) throw new Error(error.message);
      const planId = await asegurarPlan();
      const { error: e2 } = await ctx.api.from('ope_plan_personas').insert({ plan_id: planId, empresa_id: ctx.empresa.id, persona_id: personaId, rol: 'op' });
      if (e2) throw new Error(`Quedó contratado, pero no se pudo asignar: ${e2.message}`);
      avisar(`${nombre} contratado y asignado.`);
      ctx.refrescar();
    },
  });
}

function ajustarDotacion(ctx, f, p, asegurarPlan) {
  const d = dotacionDe(f, p);
  abrirFormulario({
    titulo: 'Dotación de este día',
    mensaje: `La faena pide ${dotTexto(f.dotacion)}. Puedes cambiarla solo para este día o para todo el trabajo.`,
    campos: [
      ...ROLES.map(([k, , pl]) => ({ id: k, etiqueta: pl, tipo: 'number', valor: String(d[k] ?? 0) })),
      { id: 'alcance', etiqueta: 'Aplicar a', opciones: [['dia', 'Solo este día'], ['todo', f.fecha_inicio !== f.fecha_fin ? 'Todo el trabajo (todos sus días y el Calendario)' : 'La faena (y el Calendario)']], valor: 'dia' },
      ...(p?.dotacion ? [{ id: 'volver', etiqueta: '¿Volver a la dotación de la faena?', opciones: [['no', 'No, usar estos valores'], ['si', 'Sí, quitar el ajuste']], valor: 'no' }] : []),
    ],
    alGuardar: async (v) => {
      const valores = Object.fromEntries(ROLES.map(([k]) => [k, Math.max(0, Number(v[k]) || 0)]));
      if (v.alcance === 'todo') {
        // La faena completa: cambia su dotación y los días sin enviar dejan de tener ajuste propio (siguen a la faena)
        const { error } = await ctx.api.from('ope_faenas').update({ dotacion: valores }).eq('id', f.id);
        if (error) throw new Error(error.message);
        const { error: e2 } = await ctx.api.from('ope_plan').update({ dotacion: null }).eq('faena_id', f.id).eq('estado', 'borrador');
        if (e2) throw new Error(e2.message);
        avisar('Dotación del trabajo guardada (todos sus días).');
      } else {
        const planId = await asegurarPlan();
        const { error } = await ctx.api.from('ope_plan').update({ dotacion: v.volver === 'si' ? null : valores }).eq('id', planId);
        if (error) throw new Error(error.message);
        avisar('Dotación del día guardada.');
      }
      ctx.refrescar();
    },
  });
}

// Crea los registros de horas de la cuadrilla en Asistencia (una vez por planificación).
function generarHoras(ctx, f, p, e, base, juntas = []) {
  const h = horarioDe(f, p);
  if (!h.ini || !h.fin) { avisar('La faena no tiene horario: agrégalo en el Calendario antes de generar las horas.', 'error'); return; }
  const n = p.ope_plan_personas.length;
  abrirFormulario({
    titulo: 'Generar horas en Asistencia',
    mensaje: `Se registrarán ${hhmm(h.ini)}–${hhmm(h.fin)} para ${n} ${n === 1 ? 'persona' : 'personas'} el ${fechaLarga(p.fecha)}. Después puedes corregir a quien entró o salió a otra hora en Registro de horas.`,
    campos: [],
    textoGuardar: 'Generar',
    alGuardar: async () => {
      const origen = `ope:${p.id}`;
      const { count } = await ctx.api.from('asis_horas').select('id', { count: 'exact', head: true }).eq('empresa_id', ctx.empresa.id).eq('origen', origen);
      if (count) throw new Error('Las horas de esta planificación ya se generaron.');
      const filas = p.ope_plan_personas.map((x) => ({
        empresa_id: ctx.empresa.id, persona_id: x.persona_id, fecha: p.fecha, entrada: h.ini, salida: h.fin,
        faena: [`${e.texto} · ${f.titulo}`, ...juntas.map((j) => j.f.titulo)].join(' + '), vueltas: 0, notas: 'Desde la planificación', origen,
      }));
      const { error } = await ctx.api.from('asis_horas').insert(filas);
      if (error) throw new Error(error.message);
      // En faenas juntas la gente trabaja una sola vez: se marcan todas como generadas
      const { error: e2 } = await ctx.api.from('ope_plan').update({ horas_generadas_at: new Date().toISOString() }).in('id', [p.id, ...juntas.map((j) => j.p?.id).filter(Boolean)]);
      if (e2) throw new Error(`Se generaron las horas, pero no se marcó la planificación: ${e2.message}`);
      avisar(`Horas registradas para ${filas.length} ${filas.length === 1 ? 'persona' : 'personas'}.`);
      ctx.refrescar();
    },
  });
}


// Observaciones de la faena (con autor y fecha) y las de faenas iguales anteriores (mismo cliente, sitio y título)
async function observaciones(ctx, f) {
  const [{ data: propias }, { data: iguales }, us] = await Promise.all([
    ctx.api.from('ope_faena_obs').select('*').eq('faena_id', f.id).order('created_at'),
    ctx.api.from('ope_faenas').select('id, fecha_inicio').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).neq('id', f.id).lt('fecha_inicio', f.fecha_inicio)
      .ilike('titulo', f.titulo.replace(/[\\%_]/g, '\\$&')).order('fecha_inicio', { ascending: false }).limit(10)
      .filter('tercero_id', f.tercero_id ? 'eq' : 'is', f.tercero_id ?? null).filter('sitio_id', f.sitio_id ? 'eq' : 'is', f.sitio_id ?? null),
    ctx.api.rpc('nombres_usuarios', { p_empresa: ctx.empresa.id }),
  ]);
  const quien = new Map((us.data ?? []).map((u) => [u.user_id, u.nombre]));
  const ids = (iguales ?? []).map((x) => x.id);
  const anteriores = ids.length ? (await ctx.api.from('ope_faena_obs').select('*').in('faena_id', ids).order('created_at', { ascending: false }).limit(10)).data ?? [] : [];
  const fila = (o) => el('div', { class: 'faena-obs' }, el('span', { class: 'texto-chico texto-suave' }, `${quien.get(o.autor) ?? 'Sin autor'} · ${fechaLarga(diaLocal(o.created_at))}`), el('span', {}, o.texto));
  const lista = el('div', { class: 'faena-obs-lista' }, (propias ?? []).length ? (propias ?? []).map(fila) : el('p', { class: 'texto-suave texto-chico sin-obs' }, 'Sin observaciones.'));
  const nueva = el('textarea', { class: 'campo', rows: 2, placeholder: 'Agregar observación (queda con tu nombre y la fecha)' });
  return el('div', {},
    el('h3', { class: 'ind-sub' }, 'Observaciones'),
    anteriores.length ? el('details', { class: 'aviso-bandeja' }, el('summary', {}, icono('alerta', { tam: 14 }), ` Observaciones anteriores (${anteriores.length}) de faenas iguales`), anteriores.map(fila)) : null,
    lista,
    ctx.puede('ope', 'ver') ? el('div', { class: 'faena-obs-nueva' }, nueva, boton('Agregar', { icono: 'mas', onclick: async () => {
      if (!nueva.value.trim() || nueva.disabled) return;
      nueva.disabled = true;   // doble toque no deja dos observaciones
      const { data, error } = await ctx.api.from('ope_faena_obs').insert({ empresa_id: ctx.empresa.id, faena_id: f.id, texto: nueva.value.trim() }).select('*').single();
      nueva.disabled = false;
      if (error) { avisar(error.message, 'error'); return; }
      lista.querySelector('.sin-obs')?.remove(); lista.append(fila(data)); nueva.value = '';
    } })) : null);
}
