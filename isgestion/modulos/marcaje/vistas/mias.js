// Bitácora: el día en terreno (2026-12-29, pedido de Enzo: "comprensible y accesible todo para la parte operativa, sobre todo
// en el teléfono"). Cada faena del día es una tarjeta con sus pasos en orden, un toque cada uno: qué llevar, charla, AST,
// permiso de trabajo, horas y fotos del reporte. Cada persona ve solo los pasos que puede hacer (permisos).
// Primero las faenas donde uno está planificado; las otras, plegadas. La semana completa y las carpetas quedan en
// Documentos de terreno (modulos/sst/vistas/ast.js).
//
// Las horas (Marcaje 010 a 013, pedido de Enzo para Fabián y Benjamín) son el registro propio de cada uno y de su
// cuadrilla: no cuentan para el pago. A Asistencia → Registro de horas le llegan como sugerencia ("Según los
// trabajadores", modulos/asistencia/sugeridas.js). Lo revisado ya no se cambia aquí. El formulario está en ../anotar.js.
// Abajo, plegado, lo anotado en el mes y las marcas de la tablet o de terreno (mar_mias).
import { el } from '../../../core/ui/dom.js?v=288e693a';
import { icono } from '../../../core/ui/iconos.js?v=288e693a';
import { boton } from '../../../core/ui/tabla.js?v=288e693a';
import { abrirFormulario } from '../../../core/ui/modal.js?v=288e693a';
import { avisar } from '../../../core/ui/aviso.js?v=288e693a';
import { plegable } from '../../../core/ui/plegable.js?v=288e693a';
import { nombreDiaLargo } from '../../../core/ui/semana.js?v=288e693a';
import { horas, hoyISO, rangoMes, moverMes, nombreMes, fechaLarga, nombreDia, sumarDias, hhmm } from '../../../core/ui/formato.js?v=288e693a';
import { abrirAnotar, ventana, minutosReporte } from '../anotar.js?v=288e693a';

const estado = { dia: null, mes: hoyISO().slice(0, 7) };
const hora = (ts) => new Date(ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dia = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const horario = (r) => `${hhmm(r.entrada)} – ${r.salida ? hhmm(r.salida) : 'sin salida'}`;
const personas = (n) => `${n} persona${n === 1 ? '' : 's'}`;
const ESTADO = { pendiente: ['Por revisar', 'chip-prox'], tomada: ['En el registro', 'chip-ok'], descartada: ['Descartada', 'chip-venc'] };
const ponerCss = (id, ruta) => { if (!document.getElementById(id)) document.head.append(el('link', { id, rel: 'stylesheet', href: new URL(ruta, import.meta.url).href })); };

let cerrarHoja = null;   // la hoja de un paso: se cierra al volver a pintar (algo cambió)

export default async function vista(ctx) {
  cerrarHoja?.(); cerrarHoja = null;
  ponerCss('mar-bitacora-css', '../bitacora.css');
  const hoy = hoyISO();
  const elDia = estado.dia ?? hoy;
  const { desde, hasta } = rangoMes(estado.mes);
  const vin = await ctx.api.from('usuario_empresa').select('persona_id').eq('user_id', ctx.usuario.id).eq('empresa_id', ctx.empresa.id).maybeSingle();
  const persona = vin.data?.persona_id;
  // Lo mío (lo anotado por mí o por otro sobre mí) y lo que anoté de mi cuadrilla (Marcaje 011)
  const filtroMio = persona ? `created_by.eq.${ctx.usuario.id},persona_id.eq.${persona}` : `created_by.eq.${ctx.usuario.id}`;
  const reportes = (d, h) => ctx.api.from('mar_reportes').select('id, persona_id, fecha, entrada, salida, faena_id, faena, nota, estado, anotado_por, created_by, vueltas')
    .eq('empresa_id', ctx.empresa.id).or(filtroMio).gte('fecha', d).lte('fecha', h)
    .order('fecha', { ascending: false }).order('entrada', { ascending: false });
  const [rep, repDia, marcas, hacenRes, jornada] = await Promise.all([
    reportes(desde, hasta),
    reportes(elDia, elDia),
    ctx.api.rpc('mar_mias', { p_empresa: ctx.empresa.id, p_desde: desde, p_hasta: hasta }),
    ctx.api.rpc('mar_hacen_vueltas', { p_empresa: ctx.empresa.id }),
    cargarJornada(ctx, elDia),
  ]);
  if (rep.error) throw new Error(rep.error.message);
  if (repDia.error) throw new Error(repDia.error.message);
  const delMes = rep.data;
  // Vueltas (Marcaje 012): el campo sale a quien hace vueltas (Remuneraciones, Condiciones)
  const hacen = new Set((hacenRes.data ?? []).map((x) => (typeof x === 'string' ? x : x.mar_hacen_vueltas)));
  const nombres = new Map();   // persona_id → nombre (de mar_personas_anotar)
  const comun = { persona, nombres, hacen, alGuardar: (f) => { estado.dia = f; estado.mes = f.slice(0, 7); } };

  // ---- Lo anotado en el mes
  const nav = el('div', { class: 'nav-periodo' },
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes anterior', onclick: () => { estado.mes = moverMes(estado.mes, -1); ctx.refrescar(); } }, icono('volver')),
    el('strong', {}, nombreMes(estado.mes)),
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Mes siguiente', onclick: () => { estado.mes = moverMes(estado.mes, 1); ctx.refrescar(); } }, icono('derecha')));
  const eliminar = async (r) => {
    if (!confirm(`¿Eliminar lo anotado el ${fechaLarga(r.fecha)}?`)) return;
    const { error } = await ctx.api.rpc('mar_reporte_eliminar', { p_id: r.id });
    if (error) avisar(error.message, 'error'); else { avisar('Eliminado.'); ctx.refrescar(); }
  };
  const quien = (r) => (r.persona_id === persona ? 'Yo' : nombres.get(r.persona_id) ?? 'Trabajador');
  const hayOtros = [...rep.data, ...repDia.data].some((r) => r.persona_id !== persona);
  if (hayOtros) {   // nombres de la cuadrilla para la lista (la misma función que el formulario)
    const { data } = await ctx.api.rpc('mar_personas_anotar', { p_empresa: ctx.empresa.id, p_fecha: hoyISO(), p_faena: null });
    for (const g of data ?? []) nombres.set(g.persona_id, g.nombre);
  }
  const total = delMes.filter((r) => r.estado !== 'descartada' && r.persona_id === persona).reduce((s, r) => s + minutosReporte(r), 0);
  // Agrupado por día y faena (2026-12-21, Enzo: "si tengo 3 faenas con 10 trabajadores no quiero 30 filas"): una fila
  // por día y faena con cuántos, el horario y el total; al abrirla, el detalle de cada persona con corregir y eliminar.
  const filaPersona = (r) => {
    const [txt, cls] = ESTADO[r.estado] ?? ESTADO.pendiente;
    return el('tr', {},
      el('td', {}, quien(r), r.created_by !== ctx.usuario.id && r.anotado_por ? el('div', { class: 'texto-suave texto-chico' }, `Anotó ${r.anotado_por}`) : null),
      el('td', {}, r.salida ? horario(r) : [`${hhmm(r.entrada)} – `, el('span', { class: 'pct-medio' }, 'sin salida')]),
      el('td', { class: 'num' }, r.salida ? horas(minutosReporte(r)) : '—', r.vueltas > 0 ? el('div', { class: 'texto-suave texto-chico' }, `${r.vueltas} vuelta${r.vueltas > 1 ? 's' : ''}`) : null),
      el('td', {}, r.nota ? el('span', { class: 'texto-suave texto-chico' }, r.nota) : '—'),
      el('td', {}, el('span', { class: `chip ${cls}` }, txt)),
      el('td', { class: 'num' }, r.estado === 'pendiente' && r.created_by === ctx.usuario.id ? [
        el('button', { type: 'button', class: 'boton-icono', title: 'Corregir', 'aria-label': 'Corregir', onclick: () => abrirAnotar(ctx, { ...comun, corregir: r }) }, icono('editar', { tam: 16 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Eliminar', 'aria-label': 'Eliminar', onclick: () => eliminar(r) }, icono('basura', { tam: 16 })),
      ] : null));
  };
  // La misma persona en la hoja de la faena (teléfono)
  const filaCorta = (r) => el('div', { class: 'doc-fila' },
    el('div', { class: 'doc-nombre' }, el('strong', {}, quien(r)),
      el('span', { class: 'texto-suave texto-chico' }, [horario(r), r.salida ? horas(minutosReporte(r)) : null, r.vueltas > 0 ? `${r.vueltas} vuelta${r.vueltas > 1 ? 's' : ''}` : null, r.nota].filter(Boolean).join(' · '))),
    el('span', { class: `chip ${(ESTADO[r.estado] ?? ESTADO.pendiente)[1]}` }, (ESTADO[r.estado] ?? ESTADO.pendiente)[0]),
    r.estado === 'pendiente' && r.created_by === ctx.usuario.id ? el('div', { class: 'doc-acciones' },
      boton('Corregir', { icono: 'editar', onclick: () => abrirAnotar(ctx, { ...comun, corregir: r }) }),
      boton('Eliminar', { icono: 'basura', onclick: () => eliminar(r) })) : null);
  // Poner la salida a todos los que falten del día y faena (lo anotado por esta cuenta y aún por revisar)
  const ponerSalida = (g, faltan) => abrirFormulario({
    titulo: 'Poner la salida',
    mensaje: `${nombreDia(g.fecha)} ${fechaLarga(g.fecha)} · ${g.faena}: ${faltan.length === 1 ? quien(faltan[0]) : `${faltan.length} personas sin hora de salida`}.`,
    campos: [{ id: 'salida', etiqueta: 'Hora de salida', tipo: 'time', requerido: true }],
    textoGuardar: 'Guardar',
    alGuardar: async (v) => {
      const malos = [];
      for (const r of faltan) {
        const { error } = await ctx.api.rpc('mar_reporte_guardar', { p_empresa: ctx.empresa.id, p_id: r.id, p_fecha: r.fecha, p_entrada: r.entrada, p_salida: v.salida,
          p_faena: r.faena_id, p_texto: r.faena_id ? null : r.faena, p_nota: r.nota, p_personas: null, p_vueltas: null });
        if (error) malos.push(`${quien(r)}: ${error.message}`);
      }
      if (malos.length === faltan.length) throw new Error(malos[0]);
      const n = faltan.length - malos.length;
      avisar(`${n === 1 ? 'Salida guardada.' : `Salida guardada para ${n} personas.`}${malos.length ? ` Quedó pendiente ${malos.join('; ')}` : ''}`, malos.length ? 'error' : undefined);
      ctx.refrescar();
    },
  });
  const grupos = new Map();
  for (const r of delMes) {
    const k = `${r.fecha}|${r.faena_id ?? `t:${r.faena ?? ''}`}`;
    if (!grupos.has(k)) grupos.set(k, { fecha: r.fecha, faena: r.faena || 'Sin faena', filas: [] });
    grupos.get(k).filas.push(r);
  }
  const bloques = [...grupos.values()].map((g) => {
    const vivos = g.filas.filter((r) => r.estado !== 'descartada');
    const min = vivos.reduce((t, r) => t + minutosReporte(r), 0);
    const vueltas = vivos.reduce((t, r) => t + (r.vueltas || 0), 0);
    const horarios = [...new Set(g.filas.map(horario))];
    const cuenta = (e) => g.filas.filter((r) => r.estado === e).length;
    const n = g.filas.length;
    const faltan = g.filas.filter((r) => !r.salida && r.estado === 'pendiente' && r.created_by === ctx.usuario.id);
    return el('details', { class: 'ficha mh-grupo', open: false },
      el('summary', {},
        el('div', { class: 'mh-grupo-tit' }, el('strong', {}, `${nombreDia(g.fecha)} ${fechaLarga(g.fecha)}`), el('span', {}, g.faena)),
        el('div', { class: 'mh-grupo-dat texto-suave texto-chico' },
          el('span', {}, `${n} persona${n > 1 ? 's' : ''}`),
          el('span', {}, horarios.length === 1 ? horarios[0] : `${horarios.length} horarios`),
          el('span', {}, horas(min)),
          vueltas ? el('span', {}, `${vueltas} vuelta${vueltas > 1 ? 's' : ''}`) : null),
        el('div', { class: 'mh-grupo-est' }, Object.keys(ESTADO).filter(cuenta).map((e) => el('span', { class: `chip ${ESTADO[e][1]}` }, `${cuenta(e)} ${ESTADO[e][0].toLowerCase()}`)),
          faltan.length ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: (ev) => { ev.preventDefault(); ponerSalida(g, faltan); } }, 'Poner salida') : null),
        icono('abajo', { tam: 16 })),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
        el('thead', {}, el('tr', {}, ['Quién', 'Horario', 'Horas', 'Observación', 'Estado', ''].map((t) => el('th', { class: t === 'Horas' ? 'num' : '' }, t)))),
        el('tbody', {}, g.filas.map(filaPersona)))));
  });

  // ---- Marcas de la tablet o de terreno (si hay)
  const porDia = new Map();
  for (const m of marcas.data ?? []) { const d = dia(m.ts); if (!porDia.has(d)) porDia.set(d, []); porDia.get(d).push(m); }
  const filasMarcas = [...porDia].map(([d, ms]) => {
    let min = 0; let ent = null;
    for (const m of ms) {
      if (m.tipo === 'entrada') ent = m;
      else if (ent) { min += Math.round((new Date(m.ts) - new Date(ent.ts)) / 60000); ent = null; }
    }
    return el('tr', {},
      el('td', {}, el('strong', {}, `${nombreDia(d)} ${fechaLarga(d)}`)),
      el('td', {}, ms.map((m) => el('span', { class: `chip ${m.tipo === 'entrada' ? 'chip-ok' : 'chip-prox'}`, title: m.corregida ? 'Corregida por administración' : m.origen === 'manual' ? 'Registrada por administración' : '' },
        `${m.tipo === 'entrada' ? 'Entrada' : 'Salida'} ${hora(m.ts)}${m.corregida || m.origen === 'manual' ? ' *' : ''}`))),
      el('td', { class: 'num' }, min ? horas(min) : ent ? el('span', { class: 'pct-medio' }, 'sin salida') : '—'));
  });

  // ---- El día
  const mover = (n) => { estado.dia = sumarDias(elDia, n); ctx.refrescar(); };
  const relativo = { [hoy]: 'Hoy', [sumarDias(hoy, -1)]: 'Ayer', [sumarDias(hoy, 1)]: 'Mañana' }[elDia];
  const navDia = el('div', { class: 'ficha bit-dia' },
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Día anterior', onclick: () => mover(-1) }, icono('volver', { tam: 22 })),
    el('div', {}, el('strong', {}, `${relativo ? `${relativo}, ` : ''}${relativo ? nombreDiaLargo(elDia).toLowerCase() : nombreDiaLargo(elDia)}`), el('span', { class: 'texto-suave texto-chico' }, fechaLarga(elDia))),
    elDia !== hoy ? boton('Hoy', { onclick: () => { estado.dia = null; ctx.refrescar(); } }) : null,
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Día siguiente', onclick: () => mover(1) }, icono('derecha', { tam: 22 })));

  const anotadas = repDia.data.filter((r) => r.estado !== 'descartada');
  const tarjeta = (x, sinCab = false) => tarjetaFaena(ctx, x, { sinCab, jornada, elDia, hoy, comun, quien, ponerSalida, filaCorta, reps: anotadas.filter((r) => r.faena_id === x.id) });
  const mia = (x) => (persona && x.gente.includes(persona)) || anotadas.some((r) => r.faena_id === x.id);
  const mias = jornada.faenas.filter(mia);
  const otras = jornada.faenas.filter((x) => !mia(x));
  const sueltas = anotadas.filter((r) => !r.faena_id);
  const anotarSuelto = elDia <= hoy ? boton(jornada.faenas.length ? 'Anotar horas sin faena' : 'Anotar horas', { icono: 'reloj', tipo: jornada.faenas.length ? 'secundario' : 'primario', onclick: () => abrirAnotar(ctx, { ...comun, fecha: elDia, sinFaena: true }) }) : null;

  return el('section', { class: 'listado' },
    persona ? null : el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Tu cuenta no está ligada a tu ficha de trabajador: puedes anotar a otros, pero no tus propias horas. Pídelo en Administración → Usuarios.'),
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Bitácora')),
    navDia,
    mias.length ? el('div', { class: 'bit-faenas' }, mias.map((x) => tarjeta(x))) : null,
    !jornada.faenas.length ? el('p', { class: 'texto-suave' }, 'No hay faenas este día.')
      : !mias.length ? el('p', { class: 'texto-suave' }, otras.length > 2 ? 'No estás planificado este día. Abre la faena donde trabajas:' : 'No estás planificado este día. Estas son las faenas:') : null,
    otras.length ? (mias.length
      ? plegable({ clave: `bit-otras|${elDia}`, titulo: 'Otras faenas del día', meta: `${otras.length}`, ico: 'camion', cuerpo: el('div', { class: 'bit-faenas' }, otras.map((x) => tarjeta(x))) })
      : el('div', { class: 'bit-faenas' }, otras.map((x) => (otras.length <= 2 ? tarjeta(x) : plegable({ clave: `bit-otra|${x.id}|${elDia}`, titulo: x.lugar || x.titulo, meta: [x.lugar ? x.titulo : null, x.horario].filter(Boolean).join(' · '), ico: 'camion', cuerpo: tarjeta(x, true) }))))) : null,
    el('div', { class: 'bit-pie' },
      sueltas.map((r) => el('p', { class: 'texto-suave texto-chico' }, `${quien(r)}: ${r.faena || 'sin faena'} · ${horario(r)}`)),
      anotarSuelto,
      ctx.hayVista?.('reportes.lista') ? el('a', { class: 'boton boton-secundario', href: ctx.ruta('reportes.lista') }, icono('camara', { tam: 16 }), 'Ver todos los reportes') : null),
    plegable({ clave: 'bit-mes', titulo: 'Horas anotadas en el mes', meta: `${nombreMes(estado.mes)} · las mías suman ${horas(total)}`, ico: 'reloj', cuerpo: [
      nav,
      el('div', { class: 'mh-grupos' }, bloques.length ? bloques : el('p', { class: 'texto-suave' }, 'Nada anotado este mes.')),
      filasMarcas.length ? [
        el('h2', {}, 'Marcas de la tablet'),
        el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Día'), el('th', {}, 'Marcas'), el('th', { class: 'num' }, 'Trabajado'))),
          el('tbody', {}, filasMarcas))),
        el('p', { class: 'texto-suave texto-chico' }, '* Marca registrada o corregida por administración. Si ves un error, avísale a tu jefatura.'),
      ] : null] }));
}

// ---------- Las faenas del día y lo que tiene cada una ----------
// Con permiso de ver Faenas, todo; sin él (empresas sin Faenas o cuentas básicas), solo los nombres (mar_mis_faenas).
async function cargarJornada(ctx, d) {
  if (!ctx.puede('ope', 'ver')) {
    const { data } = await ctx.api.rpc('mar_mis_faenas', { p_empresa: ctx.empresa.id, p_fecha: d });
    return { faenas: (data ?? []).map((f) => ({ id: f.faena_id, titulo: f.texto, lugar: '', gente: [], horario: '', simple: true, mia: f.planificado })) };
  }
  const ope = await import('../../ope/datos.js?v=288e693a');
  const doc = await import('../../ope/terreno-docs.js?v=288e693a');
  const terreno = await import('../../terreno/datos.js?v=288e693a');
  const rellena = terreno.puedeRellenar(ctx);
  const charla = await import('../../terreno/charlas.js?v=288e693a');
  const daCharla = charla.puedeDarCharla(ctx);
  const nada = { data: [] };
  const [base, semana, docs, partes, dadas, formatos, nuestros, llenados] = await Promise.all([
    ope.cargarBase(ctx), ope.cargarSemana(ctx, d, d), rellena ? doc.cargarDocsTerreno(ctx, d, d) : new Map(), ope.partesDeRango(ctx, d, d),
    daCharla ? charla.charlasDadas(ctx) : [],
    rellena ? ctx.api.from('sst_formatos').select('id, nombre, tipo, tercero_id, campos, activo').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).eq('activo', true).order('nombre') : nada,
    rellena ? doc.formatosParaImprimir(ctx) : [],
    rellena ? ctx.api.from('sst_formato_llenados').select('id, formato_id, faena_id, mas_faenas, fecha, archivo').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).eq('fecha', d) : nada,
  ]);
  const { cargarCarga } = await import('../../sst/carga.js?v=288e693a');
  const carga = await cargarCarga(ctx, semana);
  return {
    ope, doc, terreno, charla, rellena, daCharla, base, docs, partes, dadas, nuestros, carga,
    formatos: formatos.data ?? [], llenados: llenados.data ?? [],
    faenas: ope.faenasDelDia(semana.faenas, d).map((f) => {
      const plan = semana.planDe(f, d); const h = ope.horarioDe(f, plan); const et = ope.etiquetaFaena(f, base);
      return { id: f.id, f, plan, titulo: f.titulo || 'Faena', lugar: et.texto, color: et.color, ini: h.ini, fin: h.fin, tercero_id: f.tercero_id,
        gente: (plan?.ope_plan_personas ?? []).map((p) => p.persona_id), horario: h.ini ? `${hhmm(h.ini)}${h.fin ? ` a ${hhmm(h.fin)}` : ''}` : '' };
    }),
  };
}

// ---------- La tarjeta ----------
function tarjetaFaena(ctx, x, { jornada: j, elDia, hoy, comun, quien, ponerSalida, filaCorta, reps, sinCab }) {
  const futuro = elDia > hoy;
  const pasos = [];
  // est: 'ok' hecho · 'falta' por hacer · 'info' no cuenta en el avance
  const paso = (ico, nombre, texto, est, abrir) => pasos.push({ est, nodo: typeof abrir === 'string'
    ? el('a', { class: `bit-paso bit-${est}`, href: abrir }, interior(ico, nombre, texto, est))
    : el('button', { type: 'button', class: `bit-paso bit-${est}`, disabled: !abrir, onclick: conError(abrir) }, interior(ico, nombre, texto, est, !!abrir)) });
  const interior = (ico, nombre, texto, est, flecha = true) => [
    el('span', { class: 'bit-ico' }, icono(est === 'ok' ? 'check' : ico, { tam: 22 })),
    el('span', { class: 'bit-txt' }, el('strong', {}, nombre), el('span', {}, texto)),
    flecha ? icono('derecha', { tam: 18 }) : el('span')];
  // Una hoja con lo del paso; al cambiar algo se cierra y la pantalla queda al día
  const hoja = (titulo, armar) => {
    cerrarHoja?.();
    cerrarHoja = ventana(titulo, el('div', { class: 'bit-hoja' }, armar(ctx)));
  };

  if (!x.simple) {
    const k = j.carga(x.f, x.plan);
    if (k.items) paso('lista', 'Qué llevar', `${k.items} cosa${k.items === 1 ? '' : 's'} en la lista`, 'info', () => hoja('Qué llevar', () => k.bloque()));

    if (j.daCharla) {
      const suyas = j.dadas.filter((c) => c.faena_id === x.id && c.fecha === elDia);
      const total = suyas.reduce((n, c) => n + c.personas.length, 0);
      const firmaron = suyas.reduce((n, c) => n + c.personas.filter((p) => p.firma === 'firmada').length, 0);
      const dar = () => j.charla.darCharla(ctx, { faenaId: x.id, fecha: elDia }, j.dadas);
      if (!suyas.length) paso('megafono', 'Charla', futuro ? 'El día de la faena' : 'Falta darla', futuro ? 'info' : 'falta', futuro ? null : dar);
      else paso('megafono', 'Charla', firmaron === total ? `Firmada por ${firmaron === 1 ? '1 persona' : `los ${firmaron}`}` : `Dada · firmaron ${firmaron} de ${total}`, firmaron === total ? 'ok' : 'falta',
        () => hoja('Charla', (c) => [suyas.map((s) => j.charla.filaDada(c, s)), j.charla.botonCharla(c, { faenaId: x.id, fecha: elDia }, j.dadas, 'Dar otra charla', 'secundario')]));
    }

    if (j.rellena) {
      const lista = j.docs.get(`${x.id}|${elDia}`) ?? [];
      for (const e of j.doc.estadoCarpeta(j.ope.carpetaTerreno(x.f, j.base), lista)) {
        const suyos = j.formatos.filter((fm) => fm.tipo === e.tipo && (!fm.tercero_id || fm.tercero_id === x.tercero_id));
        const llenado = (fm) => j.llenados.find((l) => l.formato_id === fm.id && (l.faena_id === x.id || l.mas_faenas?.includes(x.id)));
        const rellenada = suyos.some(llenado);
        paso('documento', e.texto, e.ok ? 'Firmada y adjunta' : rellenada ? 'Rellenada · falta la foto firmada' : 'Falta hacerla', e.ok ? 'ok' : 'falta',
          () => hoja(e.texto, (c) => [
            el('h3', {}, '1. Rellenar e imprimir'),
            suyos.length ? el('div', { class: 'ter-formatos' }, suyos.map((fm) => {
              const ya = llenado(fm);
              return ya ? el('a', { class: 'boton boton-secundario', href: j.terreno.rutaFormatos(ctx, { id: fm.id, l: ya.id }) }, icono(ya.archivo ? 'check' : 'editar', { tam: 16 }), `${ya.archivo ? 'Ver' : 'Seguir'} ${fm.nombre}`)
                : boton(`Rellenar ${fm.nombre}`, { icono: 'editar', tipo: 'primario', onclick: conError(async () => (await import('../../sst/vistas/formatos.js?v=288e693a')).abrirLlenado(ctx, fm, { faenaId: x.id, fecha: elDia })) });
            })) : null,
            j.doc.bloqueFormatosImprimir(ctx, j.nuestros, x.lugar, { faenaId: x.id, fecha: elDia, terceroId: x.tercero_id, clase: e.tipo })
              ?? (suyos.length ? null : el('p', { class: 'texto-suave texto-chico' }, 'Todavía no hay un formato para este cliente. Pídeselo a Prevención.')),
            el('h3', {}, '2. Subir la foto firmada'),
            j.doc.bloqueDocsTerreno(c, { f: x.f, fecha: elDia, docs: lista, tipo: e.tipo, alCambiar: () => c.refrescar() }),
          ]));
      }
    }
  }

  // Horas: anotar la entrada, poner la salida después, o ver lo anotado
  const yaAnotados = new Set(reps.map((r) => r.persona_id));
  const anotar = () => abrirAnotar(ctx, { ...comun, fecha: elDia, faenaId: x.id, faenaTexto: x.lugar ? `${x.titulo} · ${x.lugar}` : x.titulo, horario: { ini: x.ini }, cuadrillaMarcada: j.daCharla, yaAnotados });
  const faltan = reps.filter((r) => !r.salida && r.estado === 'pendiente' && r.created_by === ctx.usuario.id);
  const sinSalida = reps.filter((r) => !r.salida).length;
  const horarios = [...new Set(reps.map(horario))];
  if (!reps.length) paso('reloj', 'Horas', futuro ? 'El día de la faena' : 'Falta anotarlas', futuro ? 'info' : 'falta', futuro ? null : anotar);
  else paso('reloj', 'Horas', sinSalida ? `Entrada anotada · falta la salida${reps.length > 1 ? ` de ${sinSalida}` : ''}` : `${personas(reps.length)} · ${horarios.length === 1 ? horarios[0] : `${horarios.length} horarios`}`, sinSalida ? 'falta' : 'ok',
    () => hoja('Horas de la faena', () => [
      faltan.length ? boton('Poner la salida', { icono: 'reloj', tipo: 'primario', onclick: () => ponerSalida({ fecha: elDia, faena: x.titulo }, faltan) }) : null,
      el('div', {}, reps.map(filaCorta)),
      boton('Anotar a alguien más', { icono: 'mas', onclick: anotar })]));

  if (!x.simple && j.partes) {
    const parte = j.partes.get(`${x.id}|${elDia}`);
    const pide = j.ope.pideInformeFaena(x.f, j.base);
    const crear = async () => {
      const [{ nuevo }, { faenasSinParte }] = await Promise.all([import('../../reportes/vistas/lista.js?v=288e693a'), import('../../reportes/datos.js?v=288e693a')]);
      await nuevo(ctx, (await faenasSinParte(ctx, elDia, elDia)).find((f) => f.id === x.id) ?? null);
    };
    if (parte) paso('camara', 'Fotos y reporte', parte.estado === 'confirmado' ? 'Reporte listo' : 'Empezado · sigue agregando fotos', parte.estado === 'confirmado' ? 'ok' : 'falta', ctx.ruta('reportes.parte', { id: parte.id }));
    else if (!futuro && ctx.puede('reportes', 'crear')) paso('camara', 'Fotos y reporte', pide ? 'Falta empezarlo' : 'Opcional en esta faena', pide ? 'falta' : 'info', crear);
  }

  const cuentan = pasos.filter((p) => p.est !== 'info');
  const listos = cuentan.filter((p) => p.est === 'ok').length;
  if (sinCab) return el('div', { class: 'bit-pasos' }, pasos.map((p) => p.nodo));
  return el('article', { class: 'ficha bit-faena', style: x.color ? `--bit-color:${x.color}` : null },
    el('div', { class: 'bit-cab' },
      el('h2', {}, x.lugar || x.titulo),
      x.lugar ? el('span', {}, x.titulo) : null,
      el('span', { class: 'texto-suave' }, [x.horario, x.gente.length ? personas(x.gente.length) : null].filter(Boolean).join(' · ')),
      cuentan.length > 1 ? el('div', { class: 'bit-avance' }, el('span', {}, el('i', { style: `width:${Math.round((listos / cuentan.length) * 100)}%` })), `${listos} de ${cuentan.length} listos`) : null),
    pasos.map((p) => p.nodo));
}
const conError = (fn) => async () => { try { await fn(); } catch (e) { avisar(e.message, 'error'); } };
