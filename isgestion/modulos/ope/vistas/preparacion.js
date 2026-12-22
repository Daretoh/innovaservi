// Preparación de una faena en un día: checklist (matrices + ropa por talla + ítems sueltos),
// link para que la cuadrilla marque desde el celular y fotos de la carga general.
// Se puede preparar aunque la planificación esté enviada (es lo que pasa después de enviarla).
// Faenas 009 (Enzo, 2026-11-30): cada ítem se edita ahí mismo solo para esta faena-día (nombre y cantidad se guardan al
// salir del campo), "Agregar" en cada sección y "Guardar en la matriz" lleva la lista a una matriz (o crea una nueva)
// con ope_matriz_guardar (todo o nada). La preparación de cada día es propia: no cambia la de otros días.
import { urlApp } from '../../../core/api.js?v=1c7183aa';
import { el } from '../../../core/ui/dom.js?v=1c7183aa';
import { icono } from '../../../core/ui/iconos.js?v=1c7183aa';
import { boton } from '../../../core/ui/tabla.js?v=1c7183aa';
import { abrirFormulario } from '../../../core/ui/modal.js?v=1c7183aa';
import { avisar } from '../../../core/ui/aviso.js?v=1c7183aa';
import { urlFirmada, eliminarArchivo } from '../../../core/adjuntos.js?v=1c7183aa';
import { fechaLarga } from '../../../core/ui/formato.js?v=1c7183aa';
import { nombreCorto } from '../datos.js?v=1c7183aa';
import { TIPOS_ITEM } from './matrices.js?v=1c7183aa';

if (!document.getElementById('ope-prep-css')) document.head.append(el('link', { id: 'ope-prep-css', rel: 'stylesheet', href: new URL('../preparacion.css?v=1c7183aa', import.meta.url).href }));

const SECCIONES = [['epp', 'EPP'], ['ropa', 'Ropa de trabajo'], ['herramienta', 'Herramientas'], ['maquinaria', 'Maquinaria'], ['material', 'Materiales']];
const PRENDAS = [['Overol', 'ropa'], ['Botas', 'botas']];

export async function seccionPreparacion(ctx, { f, p, base, asegurarPlan }) {
  const items = p ? (await ctx.api.from('ope_prep_items').select('*').eq('plan_id', p.id).order('orden').order('item')).data ?? [] : [];
  const editable = ctx.puede('ope', 'editar') && ctx.puede('ope', 'crear');
  const listos = items.filter((i) => i.cargado).length;
  const quien = ctx.usuario.email;

  const marcar = async (ids, cargado) => {
    const { error } = await ctx.api.from('ope_prep_items')
      .update({ cargado, cargado_at: cargado ? new Date().toISOString() : null, cargado_por: cargado ? quien : null }).in('id', ids);
    if (error) avisar(error.message, 'error');
    ctx.refrescar();
  };
  const fila = (ids, texto, cant, cargado, extra) => el('label', { class: `check-fila ${cargado ? 'listo' : ''}` },
    el('input', { type: 'checkbox', checked: cargado, disabled: !editable, onchange: (ev) => marcar(ids, ev.target.checked) }),
    el('span', { class: 'check-texto' }, texto, extra),
    el('span', { class: 'texto-suave' }, cant),
    editable ? el('button', {
      type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${texto}`,
      onclick: async (ev) => { ev.preventDefault(); const { error } = await ctx.api.from('ope_prep_items').delete().in('id', ids); if (error) avisar(error.message, 'error'); ctx.refrescar(); },
    }, icono('basura', { tam: 15 })) : null);

  // Ítem editable (EPP, herramientas, maquinaria, materiales): nombre y cantidad en la misma fila
  const guardarCampo = async (i, campo, entrada, valor) => {
    const { error } = await ctx.api.from('ope_prep_items').update({ [campo]: valor }).eq('id', i.id);
    if (error) { avisar(`No se guardó: ${error.message}`, 'error'); entrada.value = campo === 'cantidad' ? String(Number(i[campo])) : i[campo]; return; }
    i[campo] = valor;
  };
  const filaEditable = (i) => {
    const nombre = el('input', { class: 'campo prep-item', value: i.item, 'aria-label': 'Ítem', maxlength: '120' });
    const cant = el('input', { class: 'campo prep-cant', type: 'number', min: '0.01', step: 'any', value: String(Number(i.cantidad)), 'aria-label': `Cantidad de ${i.item}` });
    nombre.addEventListener('change', () => { const v = nombre.value.trim(); if (!v) { nombre.value = i.item; avisar('El ítem necesita un nombre.', 'error'); return; } if (v !== i.item) guardarCampo(i, 'item', nombre, v); });
    cant.addEventListener('change', () => { const v = Number(cant.value); if (!(v > 0)) { cant.value = String(Number(i.cantidad)); avisar('La cantidad debe ser mayor que cero.', 'error'); return; } if (v !== Number(i.cantidad)) guardarCampo(i, 'cantidad', cant, v); });
    for (const n of [nombre, cant]) n.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); n.blur(); } });
    return el('div', { class: `check-fila prep-fila ${i.cargado ? 'listo' : ''}` },
      el('input', { type: 'checkbox', checked: i.cargado, 'aria-label': `Cargado: ${i.item}`, onchange: (ev) => marcar([i.id], ev.target.checked) }),
      el('span', { class: 'check-texto' }, nombre, i.cargado && i.cargado_por ? el('span', { class: 'texto-suave texto-chico' }, i.cargado_por) : null),
      el('span', { class: 'prep-x texto-suave' }, '×'), cant,
      ctx.puede('ope', 'eliminar') ? el('button', {
        type: 'button', class: 'boton-icono', title: 'Quitar de esta faena', 'aria-label': `Quitar ${i.item}`,
        onclick: async () => { const { error } = await ctx.api.from('ope_prep_items').delete().eq('id', i.id); if (error) avisar(error.message, 'error'); ctx.refrescar(); },
      }, icono('basura', { tam: 15 })) : null);
  };

  const bloques = SECCIONES.map(([tipo, titulo]) => {
    const lista = items.filter((i) => i.tipo === tipo);
    if (!lista.length) return null;
    let filas;
    if (tipo === 'ropa') {
      // Agrupada por prenda y talla (como en InnovaGestión); "sin talla" muestra de quién falta
      const grupos = new Map();
      for (const i of lista) {
        const k = `${i.item}|${i.talla ?? ''}`;
        if (!grupos.has(k)) grupos.set(k, []);
        grupos.get(k).push(i);
      }
      filas = [...grupos.values()].map((g) => fila(g.map((i) => i.id), `${g[0].item}${g[0].talla ? ` talla ${g[0].talla}` : ''}`, `× ${g.length}`, g.every((i) => i.cargado),
        g[0].talla ? null : el('span', { class: 'chip chip-venc' }, `sin talla: ${g.map((i) => { const v = base.personas.get(i.persona_id); return v ? nombreCorto(v.personas) : '?'; }).join(', ')}`)));
    } else {
      filas = lista.map((i) => (editable
        ? filaEditable(i)
        : fila([i.id], i.item, `× ${Number(i.cantidad)}`, i.cargado, i.cargado && i.cargado_por ? el('span', { class: 'texto-suave texto-chico' }, ` · ${i.cargado_por}`) : null)));
    }
    const ok = lista.filter((i) => i.cargado).length;
    return el('div', { class: 'check-seccion' }, el('h3', {}, `${titulo} `, el('span', { class: `chip ${ok === lista.length ? 'chip-ok' : 'chip-pend'}` }, `${ok}/${lista.length}`),
      editable && tipo !== 'ropa' ? el('button', { type: 'button', class: 'boton-enlace texto-chico prep-agregar', onclick: () => agregarItem(ctx, asegurarPlan, tipo) }, icono('mas', { tam: 13 }), 'Agregar') : null), filas);
  }).filter(Boolean);

  const acciones = editable ? [
    boton('Aplicar matriz', { icono: 'copiar', onclick: () => aplicarMatriz(ctx, f, items, asegurarPlan) }),
    boton('Ropa desde la cuadrilla', { onclick: () => ropaCuadrilla(ctx, p, base, items) }),
    boton('Agregar ítem', { icono: 'mas', onclick: () => agregarItem(ctx, asegurarPlan) }),
    items.some((i) => i.tipo !== 'ropa') ? boton('Guardar en la matriz', { icono: 'caja', onclick: () => guardarEnMatriz(ctx, f, items) }) : null,
  ].filter(Boolean) : [];

  return el('div', { class: 'ficha doc-grupo seccion-prep' },
    el('div', { class: 'listado-cabecera' },
      el('h2', {}, 'Preparación ', items.length ? el('span', { class: `chip ${listos === items.length ? 'chip-ok' : 'chip-prox'}` }, `${listos}/${items.length} listos`) : null),
      el('div', { class: 'listado-acciones' }, acciones)),
    bloques.length && editable ? el('p', { class: 'texto-suave texto-chico' }, 'Los cambios valen solo para esta faena y este día. Para usarlos la próxima vez, Guardar en la matriz.') : null,
    bloques.length ? bloques : el('p', { class: 'texto-suave' }, 'Checklist vacío. Aplica una matriz, agrega la ropa de la cuadrilla o ítems sueltos.'),
    p ? await cajaLink(ctx, p, editable) : null);
}

async function cajaLink(ctx, p, editable) {
  const url = p.prep_token ? urlApp(`checklist/?t=${p.prep_token}`) : '';
  const accion = async (a, msj) => {
    const { error } = await ctx.api.rpc('ope_prep_link', { p_plan: p.id, p_accion: a });
    if (error) { avisar(error.message, 'error'); return; }
    avisar(msj); ctx.refrescar();
  };
  const fotos = await Promise.all((p.prep_fotos ?? []).map(async (ruta) => ({ ruta, url: await urlFirmada(ctx.api, ruta, 600).catch(() => '') })));
  return el('div', { class: 'caja-link' },
    el('h3', {}, 'Link para la cuadrilla'),
    p.prep_token
      ? el('div', { class: 'caja-enlace' },
          el('input', { class: 'campo', value: url, readonly: true, 'aria-label': 'Link del checklist', onfocus: (ev) => ev.target.select() }),
          el('div', { class: 'listado-acciones' },
            boton('Copiar link', { icono: 'copiar', onclick: async () => { try { await navigator.clipboard.writeText(url); avisar('Link copiado. Envíalo por WhatsApp a la cuadrilla.'); } catch { avisar('Selecciona el link y cópialo.', 'error'); } } }),
            editable ? boton('Renovar', { onclick: () => accion('renovar', 'Se creó un link nuevo; el anterior dejó de funcionar.') }) : null,
            editable ? boton('Desactivar', { onclick: () => accion('desactivar', 'Link desactivado.') }) : null),
          el('p', { class: 'texto-suave texto-chico' }, `Sin cuenta: ven la faena y la cuadrilla, marcan lo cargado y suben la foto de la carga. Vence el ${fechaLarga(p.prep_vence)}.`))
      : editable ? el('div', {}, boton('Crear link', { icono: 'mas', onclick: () => accion('crear', 'Link creado.') }),
          el('p', { class: 'texto-suave texto-chico' }, 'La cuadrilla marca el checklist desde el celular, sin iniciar sesión.')) : el('p', { class: 'texto-suave' }, 'Sin link.'),
    fotos.length ? el('div', {},
      el('h3', {}, `Fotos de la carga (${fotos.length})`),
      el('div', { class: 'fotos-carga' }, fotos.map((ft) => el('div', { class: 'foto-carga' },
        el('a', { href: ft.url, target: '_blank', rel: 'noopener' }, el('img', { src: ft.url, alt: 'Foto de la carga', loading: 'lazy' })),
        editable ? el('button', {
          type: 'button', class: 'boton-icono', title: 'Quitar foto', 'aria-label': 'Quitar foto',
          onclick: async () => {
            const { error } = await ctx.api.from('ope_plan').update({ prep_fotos: p.prep_fotos.filter((r) => r !== ft.ruta) }).eq('id', p.id);
            if (error) { avisar(error.message, 'error'); return; }
            await eliminarArchivo(ctx.api, ft.ruta).catch(() => {});
            avisar('Foto quitada.'); ctx.refrescar();
          },
        }, icono('basura', { tam: 15 })) : null)))) : null);
}

async function aplicarMatriz(ctx, f, items, asegurarPlan) {
  const { data, error } = await ctx.api.from('ope_matrices').select('id, nombre, tercero_id, sitio_id, ope_matriz_items(tipo, item, cantidad, orden)')
    .eq('empresa_id', ctx.empresa.id).eq('activo', true).order('nombre');
  if (error) { avisar(error.message, 'error'); return; }
  const aplicables = data.filter((m) => (!m.tercero_id || m.tercero_id === f.tercero_id) && (!m.sitio_id || m.sitio_id === f.sitio_id));
  const usadas = new Set(items.map((i) => i.matriz_id).filter(Boolean));
  if (!aplicables.length) { avisar('No hay matrices para este cliente y sitio. Créalas en Matriz de trabajos.', 'error'); return; }
  abrirFormulario({
    titulo: 'Aplicar matriz',
    mensaje: 'Se copian sus ítems al checklist. Si después cambias la matriz, este checklist no cambia.',
    campos: [{ id: 'matrices', etiqueta: 'Matrices de este cliente y sitio', tipo: 'checks',
      opciones: aplicables.map((m) => [m.id, `${m.nombre} (${m.ope_matriz_items.length} ítems)${usadas.has(m.id) ? ' · ya aplicada' : ''}`]),
      valor: aplicables.filter((m) => !usadas.has(m.id)).length === 1 ? [aplicables.find((m) => !usadas.has(m.id)).id] : [] }],
    textoGuardar: 'Aplicar',
    alGuardar: async (v) => {
      const elegidas = aplicables.filter((m) => v.matrices.includes(m.id) && !usadas.has(m.id));
      if (!elegidas.length) throw new Error('Elige una matriz que no esté aplicada.');
      const planId = await asegurarPlan();
      const filas = elegidas.flatMap((m) => m.ope_matriz_items.map((i) => ({
        plan_id: planId, empresa_id: ctx.empresa.id, tipo: i.tipo, item: i.item, cantidad: i.cantidad, orden: i.orden, matriz_id: m.id,
      })));
      if (!filas.length) throw new Error('Las matrices elegidas no tienen ítems.');
      const { error: e } = await ctx.api.from('ope_prep_items').insert(filas);
      if (e) throw new Error(e.message);
      avisar(`Se agregaron ${filas.length} ítems.`);
      ctx.refrescar();
    },
  });
}

async function ropaCuadrilla(ctx, p, base, items) {
  const asignados = p?.ope_plan_personas ?? [];
  if (!asignados.length) { avisar('Primero asigna la cuadrilla.', 'error'); return; }
  const ya = new Set(items.filter((i) => i.tipo === 'ropa').map((i) => `${i.persona_id}|${i.item}`));
  const filas = [];
  for (const x of asignados) {
    const tallas = base.personas.get(x.persona_id)?.personas?.tallas ?? {};
    for (const [prenda, clave] of PRENDAS) {
      if (!ya.has(`${x.persona_id}|${prenda}`)) filas.push({ plan_id: p.id, empresa_id: ctx.empresa.id, tipo: 'ropa', item: prenda, talla: tallas[clave] || null, persona_id: x.persona_id });
    }
  }
  if (!filas.length) { avisar('La ropa de la cuadrilla ya está en el checklist.'); return; }
  const { error } = await ctx.api.from('ope_prep_items').insert(filas);
  if (error) { avisar(error.message, 'error'); return; }
  const sinTalla = filas.filter((x) => !x.talla).length;
  avisar(sinTalla ? `Ropa agregada. ${sinTalla} sin talla: complétalas en la ficha (RRHH).` : 'Ropa de la cuadrilla agregada.', sinTalla ? 'error' : 'ok');
  ctx.refrescar();
}

function agregarItem(ctx, asegurarPlan, tipo = 'epp') {
  abrirFormulario({
    titulo: 'Agregar ítem',
    mensaje: 'Solo para esta faena y este día.',
    campos: [
      { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_ITEM, valor: tipo },
      { id: 'item', etiqueta: 'Ítem', requerido: true },
      { id: 'cantidad', etiqueta: 'Cantidad', tipo: 'number', valor: '1' },
    ],
    textoGuardar: 'Agregar',
    alGuardar: async (v) => {
      const planId = await asegurarPlan();
      const { error } = await ctx.api.from('ope_prep_items').insert({ plan_id: planId, empresa_id: ctx.empresa.id, tipo: v.tipo, item: v.item.trim(), cantidad: Math.max(0.01, Number(v.cantidad) || 1) });
      if (error) throw new Error(error.message);
      avisar('Ítem agregado.');
      ctx.refrescar();
    },
  });
}

// Lleva la lista de esta faena-día a una matriz (reemplaza sus ítems) o crea una matriz nueva para este cliente y sitio
async function guardarEnMatriz(ctx, f, items) {
  const lista = items.filter((i) => i.tipo !== 'ropa');
  const { data, error } = await ctx.api.from('ope_matrices').select('id, nombre, tercero_id, sitio_id').eq('empresa_id', ctx.empresa.id).eq('activo', true).order('nombre');
  if (error) { avisar(error.message, 'error'); return; }
  const usadas = new Set(lista.map((i) => i.matriz_id).filter(Boolean));
  const aplicables = data.filter((m) => usadas.has(m.id) || ((!m.tercero_id || m.tercero_id === f.tercero_id) && (!m.sitio_id || m.sitio_id === f.sitio_id)));
  aplicables.sort((a, b) => Number(usadas.has(b.id)) - Number(usadas.has(a.id)));
  const nombreTipo = Object.fromEntries(TIPOS_ITEM);
  abrirFormulario({
    titulo: 'Guardar en la matriz',
    mensaje: 'Los ítems marcados reemplazan los de la matriz elegida (para las próximas faenas). Las preparaciones ya hechas no cambian.',
    campos: [
      { id: 'matriz', etiqueta: 'Matriz', requerido: true, opciones: [...aplicables.map((m) => [m.id, `${m.nombre}${usadas.has(m.id) ? ' · aplicada aquí' : ''}`]), ['nueva', 'Crear una matriz nueva']],
        valor: aplicables.find((m) => usadas.has(m.id))?.id ?? (aplicables.length ? aplicables[0].id : 'nueva') },
      { id: 'nombre', etiqueta: 'Nombre de la matriz nueva', ayuda: 'Solo si eliges crear una nueva (queda para este cliente y sitio).' },
      { id: 'items', etiqueta: 'Ítems', tipo: 'checks', opciones: lista.map((i) => [i.id, `${nombreTipo[i.tipo] ?? i.tipo} · ${i.item} × ${Number(i.cantidad)}`]), valor: lista.map((i) => i.id) },
    ],
    textoGuardar: 'Guardar en la matriz',
    alGuardar: async (v) => {
      const elegidos = lista.filter((i) => v.items.includes(i.id));
      if (!elegidos.length) throw new Error('Marca al menos un ítem.');
      let matrizId = v.matriz;
      if (matrizId === 'nueva') {
        const nombre = (v.nombre ?? '').trim();
        if (!nombre) throw new Error('Escribe el nombre de la matriz nueva.');
        const { data: m, error: e1 } = await ctx.api.from('ope_matrices').insert({ empresa_id: ctx.empresa.id, tercero_id: f.tercero_id ?? null, sitio_id: f.sitio_id ?? null, nombre }).select('id').single();
        if (e1) throw new Error(e1.message);
        matrizId = m.id;
      }
      const orden = TIPOS_ITEM.map(([k]) => k);
      const filas = [...elegidos].sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo) || a.orden - b.orden)
        .map((i) => ({ tipo: i.tipo, item: i.item, cantidad: Number(i.cantidad) }));
      const { data: n, error: e2 } = await ctx.api.rpc('ope_matriz_guardar', { p_matriz: matrizId, p_items: filas });
      if (e2) throw new Error(e2.message);
      avisar(`Matriz guardada con ${n} ítem${n === 1 ? '' : 's'}.`);
    },
  });
}
