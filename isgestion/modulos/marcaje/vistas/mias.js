// Mis horas (2026-12-21, Marcaje 010, pedido de Enzo para Fabián y Benjamín): cada trabajador anota lo que trabajó según
// él (día, faena del día u otra, entrada, salida y observación). Es su registro propio: no cuenta para el pago. A
// Asistencia → Registro de horas le llega como sugerencia ("Según los trabajadores", modulos/asistencia/sugeridas.js)
// y quien carga las horas lo agrega, usa ese horario o lo descarta. Lo revisado ya no se cambia aquí.
// Debajo siguen las marcas de la tablet o de terreno, si las hay (mar_mias).
import { el } from '../../../core/ui/dom.js?v=a2e8077';
import { icono } from '../../../core/ui/iconos.js?v=a2e8077';
import { boton } from '../../../core/ui/tabla.js?v=a2e8077';
import { avisar } from '../../../core/ui/aviso.js?v=a2e8077';
import { horas, hoyISO, rangoMes, moverMes, nombreMes, fechaLarga, nombreDia, sumarDias, aMin, hhmm } from '../../../core/ui/formato.js?v=a2e8077';

const estado = { mes: hoyISO().slice(0, 7) };
const hora = (ts) => new Date(ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dia = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const minutosReporte = (r) => { const m = aMin(r.salida) - aMin(r.entrada); return m < 0 ? m + 1440 : m; };
const ESTADO = { pendiente: ['Por revisar', 'chip-prox'], tomada: ['En el registro', 'chip-ok'], descartada: ['Descartada', 'chip-venc'] };
const OTRA = '';
let css = false;
const ponerCss = () => { if (css) return; css = true; document.head.append(el('style', {}, '.mh-fila-quienes{grid-column:1/-1}.mh-quienes{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}.mh-sub{flex-basis:100%;margin-top:2px}.mh-quienes select{max-width:280px}')); };

export default async function vista(ctx) {
  ponerCss();
  const { desde, hasta } = rangoMes(estado.mes);
  const vin = await ctx.api.from('usuario_empresa').select('persona_id').eq('user_id', ctx.usuario.id).eq('empresa_id', ctx.empresa.id).maybeSingle();
  const persona = vin.data?.persona_id;
  // Lo mío (lo anotado por mí o por otro sobre mí) y lo que anoté de mi cuadrilla (Marcaje 011)
  const filtroMio = persona ? `created_by.eq.${ctx.usuario.id},persona_id.eq.${persona}` : `created_by.eq.${ctx.usuario.id}`;
  const [rep, marcas] = await Promise.all([
    ctx.api.from('mar_reportes').select('id, persona_id, fecha, entrada, salida, faena_id, faena, nota, estado, anotado_por, created_by')
      .eq('empresa_id', ctx.empresa.id).or(filtroMio).gte('fecha', desde).lte('fecha', hasta)
      .order('fecha', { ascending: false }).order('entrada', { ascending: false }),
    ctx.api.rpc('mar_mias', { p_empresa: ctx.empresa.id, p_desde: desde, p_hasta: hasta }),
  ]);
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
  const salida = el('input', { type: 'time', class: 'campo', required: true });
  const nota = el('textarea', { class: 'campo', rows: 2, maxlength: 500, placeholder: 'Opcional: qué hiciste, si saliste antes, colación…' });
  const duracion = el('span', { class: 'texto-suave texto-chico' });
  const titulo = el('h2', {}, 'Anotar horas');
  // ¿A quiénes? Yo y mi cuadrilla (los planificados en esa faena ese día) u otro trabajador activo (Marcaje 011)
  const elegidos = new Set(persona ? [persona] : []);
  const extra = new Set();   // agregados a mano (no planificados)
  let gente = [];
  const quienes = el('div', { class: 'mh-quienes' });
  const filaQuienes = el('div', { class: 'form-fila mh-fila-quienes' }, el('label', {}, '¿A quiénes?'), quienes);
  const casilla = (id, texto) => {
    const c = el('input', { type: 'checkbox', checked: elegidos.has(id) });
    c.addEventListener('change', () => { if (c.checked) elegidos.add(id); else elegidos.delete(id); });
    return el('label', { class: 'casilla' }, c, texto);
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
    editando = null; titulo.textContent = 'Anotar horas'; cancelar.hidden = true; filaQuienes.hidden = false;
    entrada.value = ''; salida.value = ''; nota.value = ''; otra.value = ''; pintarDuracion();
  }
  function editar(r) {
    editando = r.id; titulo.textContent = `Corregir ${nombreDia(r.fecha)} ${fechaLarga(r.fecha)}${r.persona_id !== persona ? ` · ${quien(r)}` : ''}`; cancelar.hidden = false; filaQuienes.hidden = true;
    fecha.value = r.fecha; entrada.value = hhmm(r.entrada); salida.value = hhmm(r.salida); nota.value = r.nota ?? '';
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
      el('div', { class: 'form-fila' }, el('label', {}, 'Salida'), salida, duracion),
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
      p_empresa: ctx.empresa.id, p_id: editando, p_fecha: fecha.value, p_entrada: entrada.value, p_salida: salida.value,
      p_faena: faena.value === OTRA ? null : faena.value, p_texto: faena.value === OTRA ? otra.value : null, p_nota: nota.value,
      p_personas: editando ? null : [...elegidos],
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
  const filas = rep.data.map((r) => {
    const [txt, cls] = ESTADO[r.estado] ?? ESTADO.pendiente;
    return el('tr', {},
      el('td', {}, el('strong', {}, `${nombreDia(r.fecha)} ${fechaLarga(r.fecha)}`)),
      hayOtros ? el('td', {}, quien(r), r.created_by !== ctx.usuario.id && r.anotado_por ? el('div', { class: 'texto-suave texto-chico' }, `Anotó ${r.anotado_por}`) : null) : null,
      el('td', {}, `${hhmm(r.entrada)} – ${hhmm(r.salida)}`),
      el('td', { class: 'num' }, horas(minutosReporte(r))),
      el('td', {}, r.faena || '—', r.nota ? el('div', { class: 'texto-suave texto-chico' }, r.nota) : null),
      el('td', {}, el('span', { class: `chip ${cls}` }, txt)),
      el('td', { class: 'num' }, r.estado === 'pendiente' && r.created_by === ctx.usuario.id ? [
        el('button', { type: 'button', class: 'boton-icono', title: 'Corregir', 'aria-label': 'Corregir', onclick: () => editar(r) }, icono('editar', { tam: 16 })),
        el('button', { type: 'button', class: 'boton-icono', title: 'Eliminar', 'aria-label': 'Eliminar', onclick: () => eliminar(r) }, icono('basura', { tam: 16 })),
      ] : null));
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
    el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
      el('thead', {}, el('tr', {}, ['Día', hayOtros ? 'Quién' : null, 'Horario', 'Horas', 'Faena', 'Estado', ''].filter((t) => t !== null).map((t) => el('th', { class: t === 'Horas' ? 'num' : '' }, t)))),
      el('tbody', {}, filas.length ? filas : el('tr', {}, el('td', { colspan: 7, class: 'tabla-vacia' }, 'Nada anotado este mes.'))))),
    filasMarcas.length ? [
      el('h2', {}, 'Marcas de la tablet'),
      el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Día'), el('th', {}, 'Marcas'), el('th', { class: 'num' }, 'Trabajado'))),
        el('tbody', {}, filasMarcas))),
      el('p', { class: 'texto-suave texto-chico' }, '* Marca registrada o corregida por administración. Si ves un error, avísale a tu jefatura.'),
    ] : null);
}
