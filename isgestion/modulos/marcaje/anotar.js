// Bitácora → Anotar horas (Marcaje 010 a 013): el formulario, en una ventana desde 2026-12-29 (antes ocupaba la pantalla).
// Se abre desde la tarjeta de una faena (con su día, su horario y su cuadrilla puestos), sin faena o para corregir.
import { el } from '../../core/ui/dom.js?v=7d2b38ad';
import { icono } from '../../core/ui/iconos.js?v=7d2b38ad';
import { boton } from '../../core/ui/tabla.js?v=7d2b38ad';
import { avisar } from '../../core/ui/aviso.js?v=7d2b38ad';
import { horas, hoyISO, fechaLarga, nombreDia, sumarDias, aMin, hhmm } from '../../core/ui/formato.js?v=7d2b38ad';

const OTRA = '';
// Sin hora de salida todavía (Marcaje 013): cuenta 0 hasta completarla
export const minutosReporte = (r) => { if (!r.salida) return 0; const m = aMin(r.salida) - aMin(r.entrada); return m < 0 ? m + 1440 : m; };

// Ventana (hoja inferior en el teléfono). Devuelve cómo cerrarla; se cierra sola al cambiar de pantalla.
export function ventana(titulo, cuerpo) {
  const cerrar = () => { removeEventListener('hashchange', cerrar); d.close(); d.remove(); };
  const d = el('dialog', { class: 'modal', 'aria-label': titulo },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, titulo),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => cerrar() }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' }, cuerpo));
  d.addEventListener('cancel', (ev) => { ev.preventDefault(); cerrar(); });
  addEventListener('hashchange', cerrar);
  document.body.append(d); d.showModal();
  return cerrar;
}

// persona: la ficha de quien usa la cuenta · nombres: Map que se completa · hacen: quiénes hacen vueltas
// yaAnotados: personas que ya tienen horas en esa faena ese día (no se marcan de nuevo)
export function abrirAnotar(ctx, { persona, nombres, hacen, fecha: fechaIni = hoyISO(), faenaId = null, faenaTexto = '', sinFaena = false, horario = null, cuadrillaMarcada = false, yaAnotados = new Set(), corregir = null, alGuardar = null }) {
  const vueltasDe = new Map();   // persona_id → vueltas anotadas en el formulario
  // ---- Formulario para anotar (o corregir uno por revisar)
  const hoy = hoyISO();
  let editando = null;
  let cerrar = () => {};
  const fecha = el('input', { type: 'date', class: 'campo', value: fechaIni, max: hoy, min: sumarDias(hoy, -62), required: true });
  const faena = el('select', { class: 'campo', 'data-nativo': '' });
  const otra = el('input', { type: 'text', class: 'campo', maxlength: 120, placeholder: 'Ej: Bodega, taller, traslado…' });
  const filaOtra = el('div', { class: 'form-fila' }, el('label', {}, 'Dónde o qué'), otra);
  const entrada = el('input', { type: 'time', class: 'campo', required: true, value: hhmm(horario?.ini) ?? '' });
  const salida = el('input', { type: 'time', class: 'campo' });
  const nota = el('textarea', { class: 'campo', rows: 2, maxlength: 500, placeholder: 'Opcional: qué hiciste, si saliste antes, colación…' });
  const duracion = el('span', { class: 'texto-suave texto-chico' });
  const vueltasUno = el('input', { type: 'number', class: 'campo', min: 0, max: 60, step: 1, inputmode: 'numeric', placeholder: '0' });
  const filaVueltas = el('div', { class: 'form-fila', hidden: true }, el('label', {}, 'Vueltas'), vueltasUno);
  let editandoPersona = null;
  let titulo = 'Anotar horas';
  // ¿A quiénes? Yo y mi cuadrilla (los planificados en esa faena ese día) u otro trabajador activo (Marcaje 011)
  const elegidos = new Set(persona && !yaAnotados.has(persona) ? [persona] : []);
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
    // Desde la tarjeta de la faena: la cuadrilla planificada que falta por anotar queda marcada
    if (cuadrillaMarcada && faena.value === faenaId) { for (const g of gente) if (g.en_faena && !yaAnotados.has(g.persona_id)) elegidos.add(g.persona_id); }
    pintarQuienes();
  }
  const guardar = boton('Guardar', { tipo: 'primario', type: 'submit', icono: 'check' });
  const cancelar = boton('Cancelar', { type: 'button', onclick: () => cerrar() });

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
    const lista = [...(data ?? [])];
    // La faena desde donde se abrió va siempre, aunque la función no la ofrezca (nunca cambiarla por otra)
    if (elegida && elegida === faenaId && !lista.some((f) => f.faena_id === elegida)) lista.unshift({ faena_id: faenaId, texto: faenaTexto });
    faena.replaceChildren(
      ...lista.map((f) => el('option', { value: f.faena_id }, `${f.texto}${f.planificado ? ' · estás planificado' : ''}`)),
      el('option', { value: OTRA }, lista.length ? 'Otra / sin faena' : 'Sin faena (escribe dónde)'));
    faena.value = elegida && lista.some((f) => f.faena_id === elegida) ? elegida : (lista[0]?.faena_id ?? OTRA);
    pintarOtra();
    if (!editando) cargarGente();
  }
  fecha.addEventListener('change', () => cargarFaenas());

  if (corregir) {
    const r = corregir;
    editando = r.id; titulo = `Corregir ${nombreDia(r.fecha)} ${fechaLarga(r.fecha)}`; filaQuienes.hidden = true;
    fecha.value = r.fecha; entrada.value = hhmm(r.entrada); salida.value = r.salida ? hhmm(r.salida) : ''; nota.value = r.nota ?? '';
    editandoPersona = r.persona_id; vueltasUno.value = r.vueltas || ''; filaVueltas.hidden = !(hacen.has(r.persona_id) || r.vueltas > 0);
    otra.value = r.faena_id ? '' : r.faena ?? '';
    cargarFaenas(r.faena_id ?? OTRA).then(() => { if (!r.faena_id) { faena.value = OTRA; pintarOtra(); } });
  } else cargarFaenas(faenaId).then(() => { if (sinFaena) { faena.value = OTRA; pintarOtra(); cargarGente(); } });
  pintarDuracion();

  // Desde la tarjeta ya se sabe el día y la faena: quedan escritos arriba y el formulario pide solo lo que falta
  const fija = !!faenaId && !corregir;
  const form = el('form', { class: 'mh-form' },
    fija ? el('p', { class: 'mh-donde' }, el('strong', {}, faenaTexto), ` · ${nombreDia(fechaIni)} ${fechaLarga(fechaIni)}`) : null,
    el('div', { class: 'rejilla-campos' },
      el('div', { class: 'form-fila', hidden: fija }, el('label', {}, 'Día'), fecha),
      el('div', { class: 'form-fila', hidden: fija }, el('label', {}, 'Faena'), faena),
      filaOtra,
      el('div', { class: 'form-fila' }, el('label', {}, 'Entrada'), entrada),
      el('div', { class: 'form-fila' }, el('label', {}, 'Salida'), salida, duracion),
      filaVueltas,
      filaQuienes,
      el('div', { class: 'form-fila mh-fila-quienes' }, el('label', {}, 'Observación'), nota)),
    el('p', { class: 'texto-suave texto-chico' }, 'Si aún no sales, deja la salida vacía y ponla después. Mientras esté por revisar lo puedes corregir.'),
    el('div', { class: 'modal-pie' }, cancelar, guardar));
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
    cerrar();
    alGuardar?.(fecha.value);
    ctx.refrescar();
  });
  cerrar = ventana(titulo, form);
}

