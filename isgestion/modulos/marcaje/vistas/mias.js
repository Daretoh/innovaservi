// Mis horas (2026-12-21, Marcaje 010, pedido de Enzo para Fabián y Benjamín): cada trabajador anota lo que trabajó según
// él (día, faena del día u otra, entrada, salida y observación). Es su registro propio: no cuenta para el pago. A
// Asistencia → Registro de horas le llega como sugerencia ("Según los trabajadores", modulos/asistencia/sugeridas.js)
// y quien carga las horas lo agrega, usa ese horario o lo descarta. Lo revisado ya no se cambia aquí.
// Debajo siguen las marcas de la tablet o de terreno, si las hay (mar_mias).
import { el } from '../../../core/ui/dom.js?v=611b4517';
import { icono } from '../../../core/ui/iconos.js?v=611b4517';
import { boton } from '../../../core/ui/tabla.js?v=611b4517';
import { abrirFormulario } from '../../../core/ui/modal.js?v=611b4517';
import { avisar } from '../../../core/ui/aviso.js?v=611b4517';
import { horas, hoyISO, rangoMes, moverMes, nombreMes, fechaLarga, nombreDia, sumarDias, aMin, hhmm } from '../../../core/ui/formato.js?v=611b4517';

const estado = { mes: hoyISO().slice(0, 7) };
const hora = (ts) => new Date(ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dia = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// Sin hora de salida todavía (Marcaje 013): cuenta 0 hasta completarla
export const minutosReporte = (r) => { if (!r.salida) return 0; const m = aMin(r.salida) - aMin(r.entrada); return m < 0 ? m + 1440 : m; };
const horario = (r) => `${hhmm(r.entrada)} – ${r.salida ? hhmm(r.salida) : 'sin salida'}`;
const ESTADO = { pendiente: ['Por revisar', 'chip-prox'], tomada: ['En el registro', 'chip-ok'], descartada: ['Descartada', 'chip-venc'] };
const OTRA = '';
let css = false;
const ponerCss = () => { if (css) return; css = true; document.head.append(el('style', {}, '.mh-grupos{display:grid;gap:10px}.mh-grupo{padding:0}.mh-grupo>summary{list-style:none;cursor:pointer;display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:12px 16px}.mh-grupo>summary::-webkit-details-marker{display:none}.mh-grupo-tit{display:flex;flex-direction:column;min-width:180px;flex:1}.mh-grupo-tit span{color:var(--texto-suave)}.mh-grupo-dat{display:flex;gap:12px;flex-wrap:wrap}.mh-grupo-est{display:flex;gap:6px;flex-wrap:wrap}.mh-grupo>summary>svg{transition:transform .2s}.mh-grupo[open]>summary>svg{transform:rotate(180deg)}.mh-grupo .tabla-contenedor{margin:0 12px 12px}.form-fila[hidden]{display:none}.mh-con-vueltas{display:inline-flex;align-items:center;gap:6px}.mh-vueltas{width:64px;padding:4px 6px}.mh-fila-quienes{grid-column:1/-1}.mh-quienes{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}.mh-sub{flex-basis:100%;margin-top:2px}.mh-quienes select{max-width:280px}')); };

export default async function vista(ctx) {
  ponerCss();
  const { desde, hasta } = rangoMes(estado.mes);
  const vin = await ctx.api.from('usuario_empresa').select('persona_id').eq('user_id', ctx.usuario.id).eq('empresa_id', ctx.empresa.id).maybeSingle();
  const persona = vin.data?.persona_id;
  // Lo mío (lo anotado por mí o por otro sobre mí) y lo que anoté de mi cuadrilla (Marcaje 011)
  const filtroMio = persona ? `created_by.eq.${ctx.usuario.id},persona_id.eq.${persona}` : `created_by.eq.${ctx.usuario.id}`;
  const [rep, marcas, hacenRes] = await Promise.all([
    ctx.api.from('mar_reportes').select('id, persona_id, fecha, entrada, salida, faena_id, faena, nota, estado, anotado_por, created_by, vueltas')
      .eq('empresa_id', ctx.empresa.id).or(filtroMio).gte('fecha', desde).lte('fecha', hasta)
      .order('fecha', { ascending: false }).order('entrada', { ascending: false }),
    ctx.api.rpc('mar_mias', { p_empresa: ctx.empresa.id, p_desde: desde, p_hasta: hasta }),
    ctx.api.rpc('mar_hacen_vueltas', { p_empresa: ctx.empresa.id }),
  ]);
  // Vueltas (Marcaje 012): el campo sale a quien hace vueltas (Remuneraciones, Condiciones)
  const hacen = new Set((hacenRes.data ?? []).map((x) => (typeof x === 'string' ? x : x.mar_hacen_vueltas)));
  const vueltasDe = new Map();   // persona_id → vueltas anotadas en el formulario
  if (rep.error) throw new Error(rep.error.message);
  const nombres = new Map();   // persona_id → nombre (de mar_personas_anotar)

  // ---- Formulario para anotar (o corregir uno por revisar)
  const hoy = hoyISO();
  let editando = null;
  const fecha = el('input', { type: 'date', class: 'campo', value: hoy, max: hoy, min: sumarDias(hoy, -62), required: true });
  const faena = el('select', { class: 'campo', 'data-nativo': '' });
  const otra = el('input', { type: 'text', class: 'campo', maxlength: 120, placeholder: 'Ej: Bodega, taller, traslado…' });
  const filaOtra = el('div', { class: 'form-fila' }, el('label', {}, 'Dónde o qué'), otra);
  const entrada = el('input', { type: 'time', class: 'campo', required: true });
  const salida = el('input', { type: 'time', class: 'campo' });
  const nota = el('textarea', { class: 'campo', rows: 2, maxlength: 500, placeholder: 'Opcional: qué hiciste, si saliste antes, colación…' });
  const duracion = el('span', { class: 'texto-suave texto-chico' });
  const vueltasUno = el('input', { type: 'number', class: 'campo', min: 0, max: 60, step: 1, inputmode: 'numeric', placeholder: '0' });
  const filaVueltas = el('div', { class: 'form-fila', hidden: true }, el('label', {}, 'Vueltas'), vueltasUno);
  let editandoPersona = null;
  const titulo = el('h2', {}, 'Anotar horas');
  // ¿A quiénes? Yo y mi cuadrilla (los planificados en esa faena ese día) u otro trabajador activo (Marcaje 011)
  const elegidos = new Set(persona ? [persona] : []);
  const extra = new Set();   // agregados a mano (no planificados)
  let gente = [];
  const quienes = el('div', { class: 'mh-quienes' });
  const filaQuienes = el('div', { class: 'form-fila mh-fila-quienes' }, el('label', {}, '¿A quiénes?'), quienes);
  const campoVueltas = (id) => {
    const v = el('input', { type: 'number', class: 'campo mh-vueltas', min: 0, max: 60, step: 1, inputmode: 'numeric', placeholder: '0', value: vueltasDe.get(id) || '', 'aria-label': 'Vueltas', title: 'Vueltas hechas ese día' });
    v.addEventListener('input', () => vueltasDe.set(id, Math.max(0, Math.min(60, parseInt(v.value, 10) || 0))));
    return v;
  };
  const casilla = (id, texto) => {
    const c = el('input', { type: 'checkbox', checked: elegidos.has(id) });
    c.addEventListener('change', () => { if (c.checked) elegidos.add(id); else elegidos.delete(id); });
    const lab = el('label', { class: 'casilla' }, c, texto);
    return hacen.has(id) ? el('span', { class: 'mh-con-vueltas' }, lab, campoVueltas(id), el('span', { class: 'texto-suave texto-chico' }, 'vueltas')) : lab;
  };
  function pintarQuienes() {
    const cuadrilla = gente.filter((g) => g.en_faena || extra.has(g.persona_id));
    const resto = gente.filter((g) => !g.en_faena && !extra.has(g.persona_id));
    const otro = el('select', { class: 'campo' }, el('option', { value: '' }, 'Agregar a otra persona…'), resto.map((g) => el('option', { value: g.persona_id }, g.nombre)));
    otro.addEventListener('change', () => { if (!otro.value) return; extra.add(otro.value); elegidos.add(otro.value); pintarQuienes(); });
    quienes.replaceChildren(...[
      persona ? casilla(persona, 'Yo') : null,
      cuadrilla.length ? el('span', { class: 'texto-suave texto-chico mh-sub' }, 'Cuadrilla de esta faena ',
        el('button', { type: 'button', class: 'boton-enlace boton-chico', onclick: () => { for (const g of cuadrilla) elegidos.add(g.persona_id); pintarQuienes(); } }, 'Marcar toda')) : null,
      ...cuadrilla.map((g) => casilla(g.persona_id, g.nombre)),
      resto.length ? otro : null].filter(Boolean));
  }
  let pedidoGente = 0;
  async function cargarGente() {
    const n = ++pedidoGente;
    const { data } = await ctx.api.rpc('mar_personas_anotar', { p_empresa: ctx.empresa.id, p_fecha: fecha.value, p_faena: faena.value || null });
    if (n !== pedidoGente) return;
    gente = data ?? [];
    for (const g of gente) nombres.set(g.persona_id, g.nombre);
    pintarQuienes();
  }
  const guardar = boton('Guardar', { tipo: 'primario', type: 'submit', icono: 'check' });
  const cancelar = boton('Cancelar', { type: 'button', hidden: true, onclick: () => limpiar() });

  const pintarDuracion = () => {
    if (!entrada.value || !salida.value || entrada.value === salida.value) { duracion.textContent = ''; return; }
    const m = minutosReporte({ entrada: entrada.value, salida: salida.value });
    duracion.textContent = `${horas(m)}${aMin(salida.value) < aMin(entrada.value) ? ' (termina al día siguiente)' : ''}`;
  };
  entrada.addEventListener('input', pintarDuracion); salida.addEventListener('input', pintarDuracion);
  const pintarOtra = () => { filaOtra.hidden = faena.value !== OTRA; };
  faena.addEventListener('change', () => { pintarOtra(); if (!editando) cargarGente(); });

  let pedido = 0;
  async function cargarFaenas(elegida = null) {
    const n = ++pedido;
    faena.replaceChildren(el('option', { value: OTRA }, 'Cargando…'));
    const { data } = await ctx.api.rpc('mar_mis_faenas', { p_empresa: ctx.empresa.id, p_fecha: fecha.value });
    if (n !== pedido) return;
    const lista = data ?? [];
    faena.replaceChildren(
      ...lista.map((f) => el('option', { value: f.faena_id }, `${f.texto}${f.planificado ? ' · estás planificado' : ''}`)),
      el('option', { value: OTRA }, lista.length ? 'Otra / sin faena' : 'Sin faena (escribe dónde)'));
    faena.value = elegida && lista.some((f) => f.faena_id === elegida) ? elegida : (lista[0]?.faena_id ?? OTRA);
    pintarOtra();
    if (!editando) cargarGente();
  }
  fecha.addEventListener('change', () => cargarFaenas());

  function limpiar() {
    editando = null; editandoPersona = null; titulo.textContent = 'Anotar horas'; cancelar.hidden = true; filaQuienes.hidden = false; filaVueltas.hidden = true; vueltasDe.clear();
    entrada.value = ''; salida.value = ''; nota.value = ''; otra.value = ''; pintarDuracion();
  }
  function editar(r) {
    editando = r.id; titulo.textContent = `Corregir ${nombreDia(r.fecha)} ${fechaLarga(r.fecha)}${r.persona_id !== persona ? ` · ${quien(r)}` : ''}`; cancelar.hidden = false; filaQuienes.hidden = true;
    fecha.value = r.fecha; entrada.value = hhmm(r.entrada); salida.value = r.salida ? hhmm(r.salida) : ''; nota.value = r.nota ?? '';
    editandoPersona = r.persona_id; vueltasUno.value = r.vueltas || ''; filaVueltas.hidden = !(hacen.has(r.persona_id) || r.vueltas > 0);
    otra.value = r.faena_id ? '' : r.faena ?? '';
    cargarFaenas(r.faena_id ?? OTRA).then(() => { if (!r.faena_id) { faena.value = OTRA; pintarOtra(); } });
    pintarDuracion();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const form = el('form', { class: 'ficha' },
    titulo,
    el('div', { class: 'rejilla-campos' },
      el('div', { class: 'form-fila' }, el('label', {}, 'Día'), fecha),
      el('div', { class: 'form-fila' }, el('label', {}, 'Faena'), faena),
      filaOtra,
      el('div', { class: 'form-fila' }, el('label', {}, 'Entrada'), entrada),
      el('div', { class: 'form-fila' }, el('label', {}, 'Salida (la puedes poner después)'), salida, duracion),
      filaVueltas,
      el('div', { class: 'form-fila' }, el('label', {}, 'Observación'), nota),
      filaQuienes),
    el('div', { class: 'listado-acciones' }, guardar, cancelar),
    el('p', { class: 'texto-suave texto-chico' }, 'Es tu registro y el de tu cuadrilla: quien carga las horas lo revisa y lo pasa al Registro de horas. Mientras esté por revisar puedes corregir o eliminar lo que anotaste.'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (entrada.value === salida.value) { avisar('La entrada y la salida no pueden ser iguales.', 'error'); return; }
    if (faena.value === OTRA && !otra.value.trim() && !nota.value.trim()) { avisar('Escribe dónde trabajaste o una observación.', 'error'); return; }
    if (!editando && !elegidos.size) { avisar('Marca a quién anotar.', 'error'); return; }
    guardar.disabled = true;
    const { error } = await ctx.api.rpc('mar_reporte_guardar', {
      p_empresa: ctx.empresa.id, p_id: editando, p_fecha: fecha.value, p_entrada: entrada.value, p_salida: salida.value || null,
      p_faena: faena.value === OTRA ? null : faena.value, p_texto: faena.value === OTRA ? otra.value : null, p_nota: nota.value,
      p_personas: editando ? null : [...elegidos],
      p_vueltas: editando
        ? (filaVueltas.hidden ? null : { [editandoPersona]: Math.max(0, Math.min(60, parseInt(vueltasUno.value, 10) || 0)) })
        : Object.fromEntries([...elegidos].filter((id) => vueltasDe.get(id) > 0).map((id) => [id, vueltasDe.get(id)])),
    });
    guardar.disabled = false;
    if (error) { avisar(error.message, 'error'); return; }
    avisar(editando ? 'Corregido.' : elegidos.size > 1 ? `Anotado para ${elegidos.size} personas.` : 'Anotado.');
    estado.mes = fecha.value.slice(0, 7);
    ctx.refrescar();
  });
  cargarFaenas();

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
  const hayOtros = rep.data.some((r) => r.persona_id !== persona);
  if (hayOtros) {   // nombres de la cuadrilla para la lista (la misma función que el formulario)
    const { data } = await ctx.api.rpc('mar_personas_anotar', { p_empresa: ctx.empresa.id, p_fecha: hoy, p_faena: null });
    for (const g of data ?? []) nombres.set(g.persona_id, g.nombre);
  }
  const total = rep.data.filter((r) => r.estado !== 'descartada' && r.persona_id === persona).reduce((s, r) => s + minutosReporte(r), 0);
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
        el('button', { type: 'button', class: 'boton-icono', title: 'Corregir', 'aria-label': 'Corregir', onclick: () => editar(r) }, icono('editar', { tam: 16 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Eliminar', 'aria-label': 'Eliminar', onclick: () => eliminar(r) }, icono('basura', { tam: 16 })),
      ] : null));
  };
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
  for (const r of rep.data) {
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
    return el('details', { class: 'ficha mh-grupo', open: n === 1 },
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

  return el('section', { class: 'listado' },
    persona ? null : el('p', { class: 'aviso-bandeja' }, icono('alerta', { tam: 16 }), 'Tu cuenta no está ligada a tu ficha de trabajador: puedes anotar a otros, pero no tus propias horas. Pídelo en Administración → Usuarios.'),
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Bitácora'),
      el('div', { class: 'listado-acciones' }, el('span', { class: 'total-grande', title: 'Lo anotado en el mes, sin lo descartado' }, horas(total)))),
    form,
    nav,
    el('div', { class: 'mh-grupos' }, bloques.length ? bloques : el('p', { class: 'texto-suave' }, 'Nada anotado este mes.')),
    filasMarcas.length ? [
      el('h2', {}, 'Marcas de la tablet'),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Día'), el('th', {}, 'Marcas'), el('th', { class: 'num' }, 'Trabajado'))),
        el('tbody', {}, filasMarcas))),
      el('p', { class: 'texto-suave texto-chico' }, '* Marca registrada o corregida por administración. Si ves un error, avísale a tu jefatura.'),
    ] : null);
}
