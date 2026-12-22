// Documentos de empresa: carpetas con sus documentos, estado de la versión vigente y avisos de vencimiento.
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { boton } from '../../../core/ui/tabla.js?v=53b87a42';
import { abrirFormulario } from '../../../core/ui/modal.js?v=53b87a42';
import { avisar } from '../../../core/ui/aviso.js?v=53b87a42';
import { urlFirmada } from '../../../core/adjuntos.js?v=53b87a42';
import { fechaLarga } from '../../../core/ui/formato.js?v=53b87a42';
import { cargarDocumentos, CHIP, textoEstado } from '../datos.js?v=53b87a42';
import { CARPETAS } from '../sugeridos.js?v=53b87a42';
import { subirVersion } from './tipo.js?v=53b87a42';
import { plegable } from '../../../core/ui/plegable.js?v=53b87a42';
import { avisosIA } from '../../../core/ui/avisos-ia.js?v=53b87a42';
import { nombrePreventivo } from '../preventivo.js?v=53b87a42';

let buscar = '';

export default async function vista(ctx) {
  // Datos y avisos de la IA a la vez
  const [{ carpetas, tipos, preventivos }, avisos] = await Promise.all([cargarDocumentos(ctx), avisosIA(ctx, { origen: 'acreditacion' })]);
  const puede = { crear: ctx.puede('acreditacion', 'crear'), editar: ctx.puede('acreditacion', 'editar'), eliminar: ctx.puede('acreditacion', 'eliminar') };
  const activos = tipos.filter((t) => t.activo);
  const cuenta = (k) => activos.filter((t) => t.estado.k === k).length;

  const fila = (t) => {
    const e = t.estado;
    const ultima = e.vigentes?.[0];
    const p = t.preventivo && !t.preventivo.sinPermiso ? t.preventivo : null;
    return el('div', { class: 'doc-fila' },
      el('div', { class: 'doc-nombre' },
        el('a', { href: ctx.ruta('acreditacion.tipo', { id: t.id }) }, el('strong', {}, t.nombre)),
        el('span', { class: 'texto-suave texto-chico' }, [
          t.preventivo ? `vive en Prevención${p ? ` › ${p.carpeta}${p.codigo ? ` › ${p.codigo}` : ''}` : ''}` : null,
          t.multi && e.vigentes?.length ? e.vigentes.map((d) => d.titular || 'Sin titular').join(' · ') : null,
          ultima ? `${p ? `versión ${ultima.version} del ${fechaLarga(ultima.fecha)}` : `${t.multi ? 'último' : 'versión'} del ${fechaLarga(ultima.fecha)}`}${ultima.vence ? ` · vence ${fechaLarga(ultima.vence)}` : ''}` : null,
          !p && t.docs.length > 1 ? `${t.docs.length} archivos` : null,
        ].filter(Boolean).join(' · '))),
      t.preventivo ? el('span', { class: 'chip chip-vive', title: 'Vive y se edita en Prevención SST → Documentos preventivos' }, icono('enlace', { tam: 12 }), 'Prevención') : null,
      el('span', { class: `chip ${CHIP[e.k][0]}` }, textoEstado(e)),
      el('div', { class: 'doc-acciones' },
        ultima?.archivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Ver', 'aria-label': `Ver ${t.nombre}`, onclick: () => abrir(ctx, ultima.archivo) }, icono('ojo', { tam: 16 })) : null,
        p ? el('a', { class: 'boton-icono', href: ctx.ruta('sst.editar', { id: p.id }), title: 'Editar (en el editor de Prevención)', 'aria-label': `Editar ${t.nombre}` }, icono('editar', { tam: 16 }))
          : puede.crear && !t.preventivo ? el('button', { type: 'button', class: 'boton-icono', title: 'Subir nueva versión', 'aria-label': `Subir ${t.nombre}`, onclick: () => subirVersion(ctx, t) }, icono('descargar', { tam: 16 })) : null));
  };

  const q = buscar.trim().toLowerCase();
  const grupos = carpetas.map((c) => {
    const lista = tipos.filter((t) => t.carpeta_id === c.id && t.activo && (!q || t.nombre.toLowerCase().includes(q)));
    if (q && !lista.length) return null;
    // Desplegable por carpeta (como Empresa en InnovaGestión): cuántos están cargados y qué falta, sin abrirla
    const todos = activos.filter((t) => t.carpeta_id === c.id);
    const cargados = todos.filter((t) => t.estado.k !== 'sin').length;
    const nVenc = todos.filter((t) => t.estado.k === 'venc').length; const nProx = todos.filter((t) => t.estado.k === 'prox').length;
    return plegable({
      clave: `acr-carpeta-${c.id}`, titulo: c.nombre, ico: 'carpeta', abierta: !!q,
      meta: todos.length ? `${cargados} de ${todos.length} cargados${todos.length - cargados ? ` · faltan ${todos.length - cargados}` : ''}` : 'Vacía',
      avance: todos.length ? Math.round((cargados / todos.length) * 100) : null,
      chips: [nVenc ? el('span', { class: 'chip chip-venc' }, `${nVenc} vencido${nVenc === 1 ? '' : 's'}`) : null, nProx ? el('span', { class: 'chip chip-prox' }, `${nProx} por vencer`) : null],
      acciones: [
        puede.crear ? el('button', { type: 'button', class: 'boton-icono', title: 'Agregar documento', 'aria-label': `Agregar documento a ${c.nombre}`, onclick: () => nuevoTipo(ctx, carpetas, c.id, tipos, preventivos) }, icono('mas', { tam: 16 })) : null,
        puede.editar ? el('button', { type: 'button', class: 'boton-icono', title: 'Renombrar carpeta', 'aria-label': `Renombrar ${c.nombre}`, onclick: () => carpeta(ctx, c, tipos) }, icono('editar', { tam: 16 })) : null],
      cuerpo: lista.length ? lista.map(fila) : el('p', { class: 'texto-suave' }, 'Sin documentos en esta carpeta.'),
    });
  }).filter(Boolean);

  const buscador = el('input', { class: 'campo campo-filtro', type: 'search', placeholder: 'Buscar documento…', value: buscar, 'aria-label': 'Buscar documento' });
  buscador.addEventListener('input', () => { buscar = buscador.value; clearTimeout(buscador.t); buscador.t = setTimeout(() => ctx.refrescar(), 300); });
  const acciones = [buscador];
  if (puede.crear) acciones.push(boton('Nueva carpeta', { icono: 'carpeta', onclick: () => carpeta(ctx, null, tipos) }));
  // Nuevo documento (pedido de Enzo, 2026-12-01): de partida "lo redacta la empresa" si se puede crear en Prevención
  if (puede.crear && carpetas.length) acciones.push(boton('Nuevo documento', { icono: 'mas', tipo: 'primario', onclick: () => nuevoTipo(ctx, carpetas, carpetas[0].id, tipos, preventivos, true) }));
  if (puede.crear && !carpetas.length) acciones.push(boton('Cargar carpetas sugeridas', { icono: 'mas', tipo: 'primario', onclick: (ev) => sugeridas(ctx, ev.currentTarget) }));

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Documentos de empresa'), el('div', { class: 'listado-acciones' }, acciones)),
    avisos,
    activos.length ? el('div', { class: 'resumen-chips' },
      cuenta('venc') ? el('span', { class: 'chip chip-venc' }, `${cuenta('venc')} vencidos`) : null,
      cuenta('prox') ? el('span', { class: 'chip chip-prox' }, `${cuenta('prox')} por vencer`) : null,
      cuenta('sin') ? el('span', { class: 'chip chip-pend' }, `${cuenta('sin')} sin archivo`) : null,
      el('span', { class: 'chip chip-ok' }, `${cuenta('ok') + cuenta('cargado')} al día`)) : null,
    grupos.length ? el('div', { class: 'plegables' }, grupos) : el('p', { class: 'texto-suave' }, carpetas.length ? 'Sin resultados.' : 'Aún no hay carpetas. Carga las sugeridas o crea las tuyas.'),
    tipos.some((t) => !t.activo) ? el('p', { class: 'texto-suave texto-chico' }, 'Desactivados: ',
      tipos.filter((t) => !t.activo).flatMap((t, i) => [i ? ' · ' : '', el('a', { href: ctx.ruta('acreditacion.tipo', { id: t.id }) }, t.nombre)])) : null,
    el('p', { class: 'texto-suave texto-chico' }, 'Cada subida es una versión: manda la de fecha más reciente. Los documentos que vencen avisan antes según sus días de aviso. ',
      'Los marcados "Prevención" son documentos que la empresa redacta: viven y se editan en Prevención SST → Documentos preventivos, y aquí se ve su versión vigente.'));
}

export async function abrir(ctx, ruta) {
  try { window.open(await urlFirmada(ctx.api, ruta, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); }
}

function carpeta(ctx, c, tipos) {
  const vacia = c && !tipos.some((t) => t.carpeta_id === c.id);
  abrirFormulario({
    titulo: c ? 'Carpeta' : 'Nueva carpeta',
    mensaje: c && !vacia ? 'Para eliminar la carpeta, primero mueve o desactiva sus documentos.' : null,
    campos: [
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: c?.nombre ?? '' },
      { id: 'orden', etiqueta: 'Orden', tipo: 'number', valor: String(c?.orden ?? 0) },
      ...(vacia && ctx.puede('acreditacion', 'eliminar') ? [{ id: 'eliminar', etiqueta: 'Eliminar esta carpeta', opciones: [['no', 'No'], ['si', 'Sí, eliminarla']], valor: 'no' }] : []),
    ],
    alGuardar: async (v) => {
      const r = v.eliminar === 'si'
        ? await ctx.api.from('acr_carpetas').delete().eq('id', c.id)
        : c
          ? await ctx.api.from('acr_carpetas').update({ nombre: v.nombre.trim(), orden: Number(v.orden) || 0 }).eq('id', c.id)
          : await ctx.api.from('acr_carpetas').insert({ empresa_id: ctx.empresa.id, nombre: v.nombre.trim(), orden: Number(v.orden) || 0 });
      if (r.error) throw new Error(r.error.code === '23505' ? 'Ya existe una carpeta con ese nombre.' : r.error.message);
      avisar('Guardado.'); ctx.refrescar();
    },
  });
}

async function nuevoTipo(ctx, carpetas, carpetaId, tipos = [], preventivos = new Map(), redactar = false) {
  const ligados = new Set(tipos.map((x) => x.sst_documento_id).filter(Boolean));
  const opcionesPrev = [...preventivos.values()].filter((p) => p.activo && !ligados.has(p.id))
    .sort((a, b) => a.carpeta.localeCompare(b.carpeta) || nombrePreventivo(a).localeCompare(nombrePreventivo(b)))
    .map((p) => [p.id, `${p.carpeta} › ${nombrePreventivo(p)}`]);
  // Escribirlo desde cero: se crea en Prevención SST (donde vive, con el editor y su chat) y aquí queda ligado
  const creaPrev = ctx.puede('sst', 'crear') && ctx.hayVista?.('sst.editar') !== false;
  const cats = creaPrev ? ((await ctx.api.from('sst_doc_categorias').select('id, nombre').eq('empresa_id', ctx.empresa.id).order('orden').order('nombre')).data ?? []) : [];
  const opcionesVive = [['', 'Se sube un archivo (certificado, póliza, escritura…)'], ...(creaPrev ? [['nuevo', 'Lo redacta la empresa: escribirlo en el editor (con el chat de IA)']] : []), ...opcionesPrev];
  abrirFormulario({
    titulo: redactar ? 'Nuevo documento' : 'Agregar documento',
    campos: [
      ...(opcionesVive.length > 1 ? [{ id: 'sst_documento_id', etiqueta: 'Cómo se hace', opciones: opcionesVive, valor: redactar && creaPrev ? 'nuevo' : '',
        ayuda: 'Lo que la empresa redacta (reglamento, políticas, procedimientos, PTS) vive en Prevención SST → Documentos preventivos y aquí se ve ligado.' }] : []),
      ...(creaPrev && cats.length ? [{ id: 'categoria_id', etiqueta: 'Carpeta en Prevención (si lo redacta la empresa)', opciones: [['', 'Sin carpeta'], ...cats.map((c) => [c.id, c.nombre])],
        valor: cats.find((c) => c.nombre.toLowerCase() === (carpetas.find((x) => x.id === carpetaId)?.nombre ?? '').toLowerCase())?.id ?? cats[0].id }] : []),
      { id: 'nombre', etiqueta: 'Nombre del documento', requerido: true, ayuda: 'Ej.: Certificado de vigencia, Póliza de responsabilidad civil.' },
      { id: 'carpeta_id', etiqueta: 'Carpeta', opciones: carpetas.map((c) => [c.id, c.nombre]), valor: carpetaId },
      { id: 'vence', etiqueta: '¿Vence?', opciones: [['no', 'No'], ['si', 'Sí, pide fecha de vencimiento']], valor: 'no' },
      { id: 'multi', etiqueta: '¿Varios vigentes a la vez?', opciones: [['no', 'No, manda la versión más reciente'], ['si', 'Sí, uno por titular (ej.: e-RUT de cada socio)']], valor: 'no' },
    ],
    textoGuardar: 'Agregar',
    alGuardar: async (v) => {
      // Lo redacta la empresa: primero el documento en Prevención (vacío; el chat del editor lo escribe)
      let nuevo = null;
      if (v.sst_documento_id === 'nuevo') {
        const r = await ctx.api.from('sst_documentos').insert({ empresa_id: ctx.empresa.id, tipo: 'otro', titulo: v.nombre.trim(), categoria_id: v.categoria_id || null, revisar_meses: 12 }).select('id').single();
        if (r.error) throw new Error(r.error.message);
        nuevo = r.data.id; v.sst_documento_id = nuevo;
      }
      const { error } = await ctx.api.from('acr_tipos').insert({
        empresa_id: ctx.empresa.id, carpeta_id: v.carpeta_id, nombre: v.nombre.trim(), vence: v.vence === 'si', multi: v.multi === 'si',
        ...(v.sst_documento_id ? { sst_documento_id: v.sst_documento_id } : {}),
      });
      if (error) {
        if (nuevo) await ctx.api.from('sst_documentos').update({ deleted_at: new Date().toISOString() }).eq('id', nuevo);
        throw new Error(error.code === '23505' ? 'Ya existe ese documento en la carpeta (o ese preventivo ya está ligado).' : error.message);
      }
      if (nuevo) { avisar('Documento creado: escríbelo con el chat de la derecha.'); location.hash = ctx.ruta('sst.editar', { id: nuevo }); return; }
      avisar(v.sst_documento_id ? 'Documento agregado: se ve ligado a Prevención.' : 'Documento agregado. Ya puedes subir su archivo.'); ctx.refrescar();
    },
  });
}

async function sugeridas(ctx, b) {
  b.disabled = true;
  try {
    for (const [i, [nombre, docs]] of CARPETAS.entries()) {
      const { data: c, error } = await ctx.api.from('acr_carpetas').insert({ empresa_id: ctx.empresa.id, nombre, orden: i + 1 }).select('id').single();
      if (error) throw new Error(error.message);
      const { error: e2 } = await ctx.api.from('acr_tipos').insert(docs.map(([n, vence, multi], j) => ({ empresa_id: ctx.empresa.id, carpeta_id: c.id, nombre: n, vence, multi, orden: j + 1 })));
      if (e2) throw new Error(e2.message);
    }
    avisar('Carpetas sugeridas cargadas. Cámbialas a tu gusto.');
    ctx.refrescar();
  } catch (e) { avisar(e.message, 'error'); b.disabled = false; }
}
