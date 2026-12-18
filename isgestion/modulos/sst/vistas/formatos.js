// Formatos del cliente (SST 009): lista, subir un formato nuevo, ajustar sus campos y rellenarlo.
// Rutas: #/sst.formatos · #/sst.formatos?id=<formato>[&l=<llenado>][&modo=ajustar]
// Rellenar: se escribe sobre el PDF del cliente (los campos detectados, o tocando cualquier parte de la hoja para un
// texto suelto). En el teléfono, si el formato tiene pasos, se rellena con un formulario (formulario-pasos.js) y la hoja
// queda a un toque. Lo no rellenado queda en blanco para completarlo en terreno. "Imprimir PDF" escribe sobre el original:
// queda el formato del cliente tal cual, sin nada de ISgestión.
import { el } from '../../../core/ui/dom.js?v=c48deee';
import { icono } from '../../../core/ui/iconos.js?v=c48deee';
import { boton } from '../../../core/ui/tabla.js?v=c48deee';
import { abrirFormulario } from '../../../core/ui/modal.js?v=c48deee';
import { avisar } from '../../../core/ui/aviso.js?v=c48deee';
import { subirArchivo, urlFirmada, eliminarArchivo } from '../../../core/adjuntos.js?v=c48deee';
import { fechaLarga, hoyISO, sumarDias, nombreDia } from '../../../core/ui/formato.js?v=c48deee';
import { cargarPdfJs, detectarCampos, pdfRellenado, datosDeFaenas, camposVariasFaenas, faenasCercanas, DATOS, MARCAS, SIGUIENTE_MARCA } from '../formatos.js?v=c48deee';
import { rutaFormatos, puedeRellenar, moduloArchivo, clientesTerreno, vinculosTerreno } from '../../terreno/datos.js?v=c48deee';
import { tienePasos, formularioPasos, copiarDe } from '../formulario-pasos.js?v=c48deee';

export const TIPOS_FORMATO = [['ast', 'AST (análisis seguro de trabajo)'], ['permiso', 'Permiso de trabajo'], ['otro', 'Otro formato']];
const nombreTipo = { ast: 'AST', permiso: 'Permiso de trabajo', otro: 'Formato' };

function css() {
  if (!document.getElementById('sst-formatos-css')) document.head.append(el('link', { id: 'sst-formatos-css', rel: 'stylesheet', href: new URL('../formatos.css?v=c48deee', import.meta.url).href }));
}

export default async function vista(ctx) {
  css();
  return ctx.params.id ? hoja(ctx) : lista(ctx);
}

// Abre (o crea) el llenado de un formato para una faena-día, con los datos propuestos. Antes de crearlo pregunta qué otras
// faenas del cliente ese día cubre el mismo formato y si se ponen los trabajadores (SST 014; por omisión, en blanco).
export async function abrirLlenado(ctx, formato, { faenaId = null, fecha = hoyISO(), titulo = null } = {}) {
  if (faenaId) {
    const { data: ya } = await ctx.api.from('sst_formato_llenados').select('id').eq('formato_id', formato.id).or(`faena_id.eq.${faenaId},mas_faenas.cs.{${faenaId}}`).eq('fecha', fecha).is('deleted_at', null).order('created_at').limit(1).maybeSingle();
    if (ya) { location.hash = rutaFormatos(ctx, { id: formato.id, l: ya.id }); return; }
    const campos = await camposVariasFaenas(ctx, { faenaId, fecha });
    return abrirFormulario({
      titulo: `Rellenar ${formato.nombre}`,
      mensaje: `Faena del ${fechaLarga(fecha)}. Un mismo formato puede cubrir varias faenas: se juntan sus trabajos en la descripción.`,
      campos, textoGuardar: 'Rellenar',
      alGuardar: (v) => crearLlenado(ctx, formato, { faenaId, fecha, titulo, otras: v.otras ?? [], conGente: v.gente === 'planificados' }),
    });
  }
  return crearLlenado(ctx, formato, { fecha, titulo });
}
async function crearLlenado(ctx, formato, { faenaId = null, fecha, titulo = null, otras = [], conGente = false }) {
  const d = await datosDeFaenas(ctx, [faenaId, ...otras].filter(Boolean), fecha, { conGente });
  const valores = {};
  for (const c of formato.campos ?? []) if (c.dato && d[c.dato]) valores[c.id] = d[c.dato];
  const { data, error } = await ctx.api.from('sst_formato_llenados').insert({ empresa_id: ctx.empresa.id, formato_id: formato.id, faena_id: faenaId, mas_faenas: otras, fecha, titulo, valores }).select('id').single();
  if (error) throw new Error(error.message);
  if (d.gente_de) avisar(`Ese día aún no tiene gente planificada: se pusieron los trabajadores del ${fechaLarga(d.gente_de)}. Revísalos.`);
  location.hash = rutaFormatos(ctx, { id: formato.id, l: data.id });
}

// Rellenar desde la lista: a qué faena-día va (así se completan solos los trabajadores, el supervisor y los horarios)
async function elegirFaena(ctx, formato) {
  const hoy = hoyISO();
  const [delCliente, todas] = await Promise.all([
    formato.tercero_id ? faenasCercanas(ctx, { desde: sumarDias(hoy, -7), hasta: sumarDias(hoy, 21), terceroId: formato.tercero_id }) : [],
    faenasCercanas(ctx, { desde: sumarDias(hoy, -7), hasta: sumarDias(hoy, 21) }),
  ]);
  const lista = delCliente.length ? delCliente : todas;
  const proxima = lista.find((x) => x.fecha >= hoy);
  const etiqueta = (x) => `${nombreDia(x.fecha)} ${fechaLarga(x.fecha)} · ${x.titulo}`;
  return abrirFormulario({
    titulo: `Rellenar ${formato.nombre}`,
    mensaje: 'Elige la faena y el día: se completan solos el trabajo, el supervisor, la fecha y la hora. Las firmas quedan en blanco.',
    campos: [
      { id: 'faena', etiqueta: 'Faena', valor: proxima ? `${proxima.faenaId}|${proxima.fecha}` : '',
        opciones: [['', 'Sin faena (se escribe todo a mano)'], ...lista.map((x) => [`${x.faenaId}|${x.fecha}`, etiqueta(x)])],
        ayuda: delCliente.length ? 'Faenas de este cliente, de la semana pasada a tres semanas más.' : 'Faenas de la semana pasada a tres semanas más.' },
    ],
    textoGuardar: 'Rellenar',
    alGuardar: async (v) => {
      const [faenaId, fecha] = v.faena ? v.faena.split('|') : [null, hoy];
      // Se abre después de cerrar esta ventana (pregunta por las otras faenas del día)
      setTimeout(() => abrirLlenado(ctx, formato, { faenaId, fecha }).catch((e) => avisar(e.message, 'error')), 50);
    },
  });
}

async function lista(ctx) {
  const [fs, ls, cli] = await Promise.all([
    ctx.api.from('sst_formatos').select('id, nombre, tipo, tercero_id, campos, activo, created_at').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('nombre'),
    ctx.api.from('sst_formato_llenados').select('id, formato_id, faena_id, fecha, titulo, archivo, updated_at, created_at, ope_faenas(titulo)').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('fecha', { ascending: false }).order('created_at', { ascending: false }).limit(40),
    clientesTerreno(ctx).then((c) => (c ? { data: c } : ctx.api.from('terceros').select('id, razon_social, nombre_fantasia').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).contains('tipo', ['cliente']).order('razon_social'))),
  ]);
  if (fs.error) throw fs.error;
  const clientes = cli.data ?? [];
  const nomCli = (id) => { const c = clientes.find((x) => x.id === id); return c ? c.nombre_fantasia || c.razon_social : 'General (todos los clientes)'; };
  const subir = () => abrirFormulario({
    titulo: 'Subir formato del cliente',
    mensaje: 'El PDF tal como lo entrega el cliente (en blanco). ISgestión busca solo las casillas y espacios para rellenar; después puedes ajustarlos.',
    campos: [
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, ayuda: 'Ej.: AST Cermaq, Permiso de trabajo crítico Cermaq.' },
      { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_FORMATO, valor: 'ast' },
      { id: 'cliente', etiqueta: 'Cliente', opciones: [['', 'General (todos los clientes)'], ...clientes.map((c) => [c.id, c.nombre_fantasia || c.razon_social])] },
      { id: 'archivo', etiqueta: 'PDF del formato', tipo: 'file', accept: 'application/pdf,.pdf', requerido: true, multiple: false },
    ],
    textoGuardar: 'Subir',
    alGuardar: async (v) => {
      if (!v.archivo?.size) throw new Error('Elige el PDF.');
      const bytes = new Uint8Array(await v.archivo.arrayBuffer());
      const { paginas, campos } = await detectarCampos(bytes, (t) => avisar(t));
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'sst', archivo: v.archivo, tabla: 'sst_formatos', tipos: ['application/pdf'] });
      const { data, error } = await ctx.api.from('sst_formatos').insert({ empresa_id: ctx.empresa.id, tercero_id: v.cliente || null, nombre: v.nombre.trim(), tipo: v.tipo, archivo: ruta, paginas, campos }).select('id').single();
      if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
      avisar(`Formato subido: ${campos.length} campos encontrados. Revisa y ajusta los que falten.`);
      location.hash = rutaFormatos(ctx, { id: data.id, modo: 'ajustar' });
    },
  });
  const porCliente = new Map();
  for (const f of fs.data) { const k = f.tercero_id ?? ''; if (!porCliente.has(k)) porCliente.set(k, []); porCliente.get(k).push(f); }
  const nomFormato = (id) => fs.data.find((f) => f.id === id)?.nombre ?? 'Formato';
  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, 'Formatos del cliente'), el('p', { class: 'texto-suave' }, 'AST, permisos de trabajo y otros formatos del cliente: se rellenan aquí y se imprimen tal cual el formato del cliente (sin nada de ISgestión). Lo que se completa en terreno se deja en blanco.')),
      el('div', { class: 'listado-acciones' }, ctx.puede('sst', 'crear') ? boton('Subir formato', { icono: 'mas', tipo: 'primario', onclick: subir }) : null)),
    fs.data.length ? [...porCliente.entries()].map(([k, lista]) => el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, nomCli(k)),
      lista.map((f) => el('div', { class: 'doc-fila' },
        el('div', { class: 'doc-nombre' }, el('strong', {}, f.nombre), el('span', { class: 'texto-suave texto-chico' }, `${nombreTipo[f.tipo]} · ${(f.campos ?? []).length} campos`)),
        el('div', { class: 'doc-acciones' },
          puedeRellenar(ctx) ? boton('Rellenar', { icono: 'editar', tipo: 'primario', onclick: () => elegirFaena(ctx, f).catch((e) => avisar(e.message, 'error')) }) : null,
          ctx.puede('sst', 'editar') ? boton('Ajustar campos', { icono: 'ajustes', onclick: () => { location.hash = rutaFormatos(ctx, { id: f.id, modo: 'ajustar' }); } }) : null)))))
      : el('p', { class: 'texto-suave' }, 'Aún no hay formatos. Sube la AST o el permiso de trabajo del cliente en PDF.'),
    ls.data?.length ? el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Rellenados recientes'),
      ls.data.map((x) => el('a', { class: 'doc-fila', href: rutaFormatos(ctx, { id: x.formato_id, l: x.id }) },
        el('div', { class: 'doc-nombre' }, el('strong', {}, `${nomFormato(x.formato_id)}${x.ope_faenas?.titulo ? ` · ${x.ope_faenas.titulo}` : x.titulo ? ` · ${x.titulo}` : ''}`),
          el('span', { class: 'texto-suave texto-chico' }, fechaLarga(x.fecha))),
        el('span', { class: `chip ${x.archivo ? 'chip-ok' : 'chip-prox'}` }, x.archivo ? 'PDF listo' : 'Borrador')))) : null);
}

async function hoja(ctx) {
  const { data: f, error } = await ctx.api.from('sst_formatos').select('*').eq('id', ctx.params.id).maybeSingle();
  if (error) throw error;
  const volver = el('a', { class: 'volver', href: rutaFormatos(ctx) }, icono('volver', { tam: 16 }), 'Formatos del cliente');
  if (!f || f.deleted_at) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Formato no encontrado'));
  let ll = null;
  if (ctx.params.l) {
    const r = await ctx.api.from('sst_formato_llenados').select('*, ope_faenas(titulo)').eq('id', ctx.params.l).maybeSingle();
    ll = r.data;
    if (!ll || ll.deleted_at) return el('section', { class: 'listado' }, volver, el('h1', {}, 'No se encontró el formato rellenado'));
  }
  const ajustar = ctx.params.modo === 'ajustar' && ctx.puede('sst', 'editar');
  const puedeEscribir = puedeRellenar(ctx) || ctx.puede('sst', 'editar') || ctx.puede('ope', 'editar');
  const campos = structuredClone(f.campos ?? []);
  const valores = { ...(ll?.valores ?? {}) };
  const extras = structuredClone(ll?.extras ?? []);
  const bytes = new Uint8Array(await (await fetch(await urlFirmada(ctx.api, f.archivo, 300))).arrayBuffer());
  const L = await cargarPdfJs();
  const pdf = await L.getDocument({ data: bytes.slice(0) }).promise;

  // ---------- Guardado (rellenar: valores y textos sueltos; ajustar: campos) ----------
  const estado = el('span', { class: 'texto-suave texto-chico' }, ajustar ? `${campos.length} campos` : ll?.updated_at ? `Guardado ${new Date(ll.updated_at).toLocaleString('es-CL')}` : '');
  let reloj = null;
  let listo = null;
  const guardar = (ya = false) => {
    clearTimeout(reloj);
    if (!ajustar && !ll) return Promise.resolve();   // vista del formato sin rellenado: no hay dónde guardar
    const hacer = async () => {
      estado.textContent = 'Guardando…';
      const r = ajustar ? await ctx.api.from('sst_formatos').update({ campos }).eq('id', f.id) : await ctx.api.from('sst_formato_llenados').update({ valores, extras }).eq('id', ll.id);
      estado.textContent = r.error ? 'No se pudo guardar' : ajustar ? `${campos.length} campos · guardado` : `Guardado ${new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`;
      if (r.error) avisar(r.error.message, 'error');
    };
    if (ya) return hacer();
    if (listo) listo.hidden = true;   // cambió algo: el PDF generado ya no sirve
    reloj = setTimeout(hacer, 1200);
  };
  if (!ajustar && ll) {
    // También al cambiar de aplicación: en el teléfono se pasa a WhatsApp sin cerrar la pantalla
    const alOcultar = () => { if (document.hidden && reloj) guardar(true); };
    document.addEventListener('visibilitychange', alOcultar);
    window.addEventListener('hashchange', () => { document.removeEventListener('visibilitychange', alOcultar); if (reloj) guardar(true); }, { once: true });
  }

  // ---------- Páginas con su capa de campos ----------
  const paginas = el('div', { class: 'fm-paginas' });
  let seleccion = null; const panel = el('div', { class: 'ficha fm-panel', hidden: true });
  const capas = [];
  // Ancho disponible: el de la sección (menos el panel al ajustar); la hoja nunca más ancha que la pantalla
  const escala = () => Math.min(1.6, Math.max(320, (pantallaEl?.clientWidth || 860) - (ajustar && window.innerWidth > 900 ? 290 : 0) - 4) / (f.paginas?.[0]?.[0] || 612));
  let pantallaEl = null;
  async function pintarPaginas() {
    paginas.replaceChildren(); capas.length = 0;
    const s = escala();
    for (let pi = 0; pi < pdf.numPages; pi++) {
      const pg = await pdf.getPage(pi + 1);
      const vp = pg.getViewport({ scale: s * (window.devicePixelRatio > 1 ? 2 : 1) });
      const cv = el('canvas', { class: 'fm-lienzo', width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
      await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      const vp1 = pg.getViewport({ scale: 1 });
      const capa = el('div', { class: `fm-capa${ajustar ? ' fm-ajustar' : ''}`, style: `width:${vp1.width * s}px;height:${vp1.height * s}px` });
      const hojaEl = el('div', { class: 'fm-hoja', style: `width:${vp1.width * s}px` }, cv, capa);
      cv.style.width = `${vp1.width * s}px`;
      capas.push({ capa, s, pi });
      paginas.append(el('div', { class: 'texto-suave texto-chico fm-pag' }, `Página ${pi + 1} de ${pdf.numPages}`), hojaEl);
      eventosCapa(capa, s, pi);
    }
    pintarCampos();
  }
  const pos = (c, s) => `left:${c.x * s}px;top:${c.y * s}px;width:${c.w * s}px;height:${c.h * s}px`;
  function pintarCampos() {
    for (const { capa, s, pi } of capas) {
      capa.replaceChildren();
      for (const c of campos.filter((x) => x.pagina === pi)) {
        if (ajustar) {
          const caja = el('div', { class: `fm-campo fm-${c.tipo}${seleccion === c ? ' fm-sel' : ''}`, style: pos(c, s), title: [c.tipo, c.dato].filter(Boolean).join(' · ') },
            c.dato ? el('span', { class: 'fm-dato' }, DATOS.find(([k]) => k === c.dato)?.[1] ?? c.dato) : null);
          caja.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); elegir(c); });
          capa.append(caja);
          continue;
        }
        const tam = Math.max(8, Math.min(13, c.h * s * 0.6));
        if (c.tipo === 'marca') {
          const b = el('button', { type: 'button', class: `fm-campo fm-marca${valores[c.id] ? ' fm-lleno' : ''}`, style: `${pos(c, s)};font-size:${Math.min(c.h, c.w) * s * 0.7}px`, disabled: !puedeEscribir, title: 'Toca: ✓ cumple, x no cumple, N no aplica, vacío' }, MARCAS[valores[c.id]] ?? '');
          b.addEventListener('click', () => { const v = c.equis ? (valores[c.id] ? '' : 'x') : SIGUIENTE_MARCA[valores[c.id] ?? '']; if (v) valores[c.id] = v; else delete valores[c.id]; b.textContent = MARCAS[v] ?? ''; b.classList.toggle('fm-lleno', !!v); guardar(); });
          capa.append(b);
        } else {
          const t = el(c.tipo === 'multilinea' ? 'textarea' : 'input', { class: 'fm-campo fm-texto', style: `${pos(c, s)};font-size:${tam}px`, disabled: !puedeEscribir, 'aria-label': c.etiqueta || 'Campo', placeholder: c.dato ? (DATOS.find(([k]) => k === c.dato)?.[1] ?? '') : '' });
          t.value = valores[c.id] ?? '';
          t.addEventListener('input', () => { if (t.value) valores[c.id] = t.value; else delete valores[c.id]; guardar(); });
          capa.append(t);
        }
      }
      if (!ajustar) for (const x of extras.filter((e) => e.pagina === pi)) capa.append(extraEl(x, s));
    }
  }
  // Texto suelto (tocar una parte de la hoja sin campo)
  function extraEl(x, s) {
    const t = el('textarea', { class: 'fm-campo fm-texto fm-extra', style: `${pos(x, s)};font-size:${Math.max(8, Math.min(13, (x.h ?? 13) * s * 0.6))}px`, disabled: !puedeEscribir, placeholder: 'Escribe…' });
    t.value = x.texto ?? '';
    t.addEventListener('input', () => { x.texto = t.value; guardar(); });
    t.addEventListener('blur', () => { if (!t.value.trim()) { extras.splice(extras.indexOf(x), 1); t.remove(); guardar(); } });
    return t;
  }
  function eventosCapa(capa, s, pi) {
    if (!ajustar) {
      if (!puedeEscribir || !ll) return;
      capa.addEventListener('click', (ev) => {
        if (ev.target !== capa) return;
        const r = capa.getBoundingClientRect();
        const x = { pagina: pi, x: Math.round(((ev.clientX - r.left) / s) * 10) / 10, y: Math.round(((ev.clientY - r.top) / s - 7) * 10) / 10, w: 170, h: 13, texto: '' };
        extras.push(x); const t = extraEl(x, s); capa.append(t); t.focus();
      });
      return;
    }
    // Ajustar: arrastrar en un lugar vacío crea un campo
    let ini = null; let guia = null;
    capa.addEventListener('pointerdown', (ev) => {
      if (ev.target !== capa) return;
      const r = capa.getBoundingClientRect(); ini = { x: ev.clientX - r.left, y: ev.clientY - r.top };
      guia = el('div', { class: 'fm-campo fm-guia' }); capa.append(guia); capa.setPointerCapture(ev.pointerId);
    });
    capa.addEventListener('pointermove', (ev) => {
      if (!ini) return; const r = capa.getBoundingClientRect(); const x = ev.clientX - r.left, y = ev.clientY - r.top;
      Object.assign(guia.style, { left: `${Math.min(ini.x, x)}px`, top: `${Math.min(ini.y, y)}px`, width: `${Math.abs(x - ini.x)}px`, height: `${Math.abs(y - ini.y)}px` });
    });
    capa.addEventListener('pointerup', (ev) => {
      if (!ini) return; const r = capa.getBoundingClientRect(); const x = ev.clientX - r.left, y = ev.clientY - r.top;
      const c = { pagina: pi, x: Math.min(ini.x, x) / s, y: Math.min(ini.y, y) / s, w: Math.abs(x - ini.x) / s, h: Math.abs(y - ini.y) / s };
      ini = null; guia.remove();
      if (c.w < 6 || c.h < 6) { // un toque: campo de texto de una línea
        Object.assign(c, { y: c.y - 7, w: 150, h: 14 });
      }
      for (const k of ['x', 'y', 'w', 'h']) c[k] = Math.round(c[k] * 10) / 10;
      c.tipo = c.w <= 40 && c.h <= 30 ? 'marca' : c.h >= 30 ? 'multilinea' : 'texto';
      c.id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      campos.push(c); elegir(c); guardar();
    });
  }
  function elegir(c) {
    seleccion = c; pintarCampos();
    const tipo = el('select', { class: 'campo' }, [['texto', 'Texto (una línea)'], ['multilinea', 'Texto (varias líneas)'], ['marca', 'Casilla para marcar']].map(([k, t]) => el('option', { value: k, selected: c.tipo === k }, t)));
    tipo.addEventListener('change', () => { c.tipo = tipo.value; pintarCampos(); guardar(); });
    const dato = el('select', { class: 'campo', 'data-nativo': '' }, DATOS.map(([k, t]) => el('option', { value: k, selected: (c.dato ?? '') === k }, t)));
    dato.addEventListener('change', () => { if (dato.value) c.dato = dato.value; else delete c.dato; pintarCampos(); guardar(); });
    const mover = (dx, dy, dw = 0, dh = 0) => { c.x += dx; c.y += dy; c.w = Math.max(5, c.w + dw); c.h = Math.max(5, c.h + dh); pintarCampos(); guardar(); };
    panel.hidden = false;
    panel.replaceChildren(
      el('div', { class: 'listado-cabecera' }, el('strong', {}, 'Campo elegido'), el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => { seleccion = null; panel.hidden = true; pintarCampos(); } }, icono('cerrar', { tam: 16 }))),
      el('label', { class: 'texto-chico' }, 'Tipo'), tipo,
      el('label', { class: 'texto-chico' }, 'Se rellena solo con'), dato,
      el('div', { class: 'fm-flechas' },
        boton('←', { onclick: () => mover(-1, 0) }), boton('→', { onclick: () => mover(1, 0) }), boton('↑', { onclick: () => mover(0, -1) }), boton('↓', { onclick: () => mover(0, 1) }),
        boton('Más ancho', { onclick: () => mover(0, 0, 4) }), boton('Más angosto', { onclick: () => mover(0, 0, -4) }), boton('Más alto', { onclick: () => mover(0, 0, 0, 2) }), boton('Más bajo', { onclick: () => mover(0, 0, 0, -2) })),
      boton('Eliminar campo', { icono: 'basura', onclick: () => { campos.splice(campos.indexOf(c), 1); seleccion = null; panel.hidden = true; pintarCampos(); guardar(); } }));
  }

  // ---------- Acciones ----------
  // Genera el PDF, guarda la copia y devuelve el archivo. `alTener` lo recibe apenas está listo (antes de subirlo).
  const generar = async (b, alTener) => {
    b.disabled = true;
    try {
      await guardar(true);
      const salida = await pdfRellenado(bytes, { campos }, { valores, extras });
      const archivo = new File([salida], `${f.nombre}${ll?.fecha ? ` ${ll.fecha}` : ''}.pdf`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]+/g, ' '), { type: 'application/pdf' });
      alTener(archivo, URL.createObjectURL(archivo));
      if (!ll) return;   // vista del formato: solo se abre el PDF
      // Se guarda una copia del PDF generado (reemplaza la anterior)
      const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: moduloArchivo(ctx), archivo, tabla: 'sst_formato_llenados', registroId: ll.id, tipos: ['application/pdf'] });
      const anterior = ll.archivo;
      const { error: e } = await ctx.api.from('sst_formato_llenados').update({ archivo: ruta }).eq('id', ll.id);
      if (e) throw new Error(e.message);
      ll.archivo = ruta; if (anterior) eliminarArchivo(ctx.api, anterior).catch(() => {});
    } catch (err) { avisar(err.message, 'error'); } finally { b.disabled = false; }
  };
  const imprimir = (b) => generar(b, (_, u) => window.open(u, '_blank', 'noopener'));
  // En el teléfono el PDF se comparte con un segundo toque: el navegador solo deja compartir justo después de tocar
  const compartir = (b) => generar(b, (archivo, u) => {
    const puedeCompartir = navigator.canShare?.({ files: [archivo] });
    listo.hidden = false;
    listo.replaceChildren(...[el('strong', {}, 'PDF listo'),
      el('p', { class: 'texto-suave texto-chico' }, puedeCompartir ? 'Compártelo por WhatsApp o ábrelo para revisarlo. Si cambias algo, genéralo de nuevo.' : 'Ábrelo para revisarlo o descárgalo. Si cambias algo, genéralo de nuevo.'),
      puedeCompartir ? boton('Compartir por WhatsApp', { icono: 'chat', tipo: 'primario', onclick: () => navigator.share({ files: [archivo], title: f.nombre }).catch((e) => { if (e.name !== 'AbortError') avisar('No se pudo compartir. Abre el PDF y compártelo desde ahí.', 'error'); }) }) : null,
      el('a', { class: 'boton', href: u, target: '_blank', rel: 'noopener' }, 'Ver PDF'),
      el('a', { class: 'boton', href: u, download: archivo.name }, 'Descargar')].filter(Boolean));
    listo.scrollIntoView({ block: 'center' });
  });
  // Traer etapas, peligros y EPP de otro llenado del mismo formato
  const copiarAnterior = async (repintar) => {
    const { data, error: e } = await ctx.api.from('sst_formato_llenados').select('id, fecha, titulo, valores, ope_faenas(titulo)').eq('formato_id', f.id).neq('id', ll.id).is('deleted_at', null).order('fecha', { ascending: false }).order('created_at', { ascending: false }).limit(40);
    if (e) return avisar(e.message, 'error');
    const copiables = campos.filter((c) => c.copia);
    const otros = (data ?? []).filter((x) => copiables.some((c) => x.valores?.[c.id]));
    if (!otros.length) return avisar('Aún no hay otro formato rellenado para copiar.');
    const resumen = (x) => String(x.valores[campos.find((c) => c.dato === 'descripcion')?.id] || x.ope_faenas?.titulo || x.titulo || 'Sin nombre').slice(0, 70);
    return abrirFormulario({
      titulo: 'Copiar de una anterior', textoGuardar: 'Copiar',
      mensaje: `Trae ${f.tipo === 'ast' ? 'las etapas, los peligros, los equipos y los EPP' : 'los EPP y las medidas adicionales'}. Reemplaza lo que tengas en esa parte. Revisa que sirva para el trabajo de hoy.`,
      campos: [{ id: 'cual', etiqueta: 'De cuál', requerido: true, valor: otros[0].id, opciones: otros.map((x) => [x.id, `${fechaLarga(x.fecha)} · ${resumen(x)}`]) }],
      alGuardar: async (v) => { copiarDe(campos, otros.find((x) => x.id === v.cual).valores, valores); await guardar(true); repintar(); },
    });
  };
  const cargarPersonas = async () => {
    const deTerreno = await vinculosTerreno(ctx);
    const { data } = deTerreno ? { data: deTerreno.filter((x) => x.estado === 'activo') } : await ctx.api.from('persona_empresa').select('personas(id, nombres, apellido_paterno, apellido_materno, rut)').eq('empresa_id', ctx.empresa.id).eq('estado', 'activo').is('deleted_at', null);
    return (data ?? []).map((x) => x.personas).filter(Boolean).map((p) => ({ nombre: [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(' '), rut: p.rut ?? '' })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  };
  const reproponer = async () => {
    const antes = ll.mas_faenas ?? [];
    const previo = await datosDeFaenas(ctx, [ll.faena_id, ...antes], ll.fecha);
    await abrirFormulario({
      titulo: 'Faenas y trabajadores', textoGuardar: 'Aplicar',
      mensaje: 'Lo que escribiste a mano se conserva.',
      campos: await camposVariasFaenas(ctx, { faenaId: ll.faena_id, fecha: ll.fecha, otras: antes, gente: 'igual',
        opcionesGente: [['igual', 'Dejar como están'], ['planificados', 'Poner los planificados'], ['blanco', 'En blanco, se anotan en terreno']] }),
      alGuardar: async (v) => {
        const otras = v.otras ?? [];
        const d = await datosDeFaenas(ctx, [ll.faena_id, ...otras], ll.fecha, { conGente: v.gente === 'planificados' });
        const r = await ctx.api.from('sst_formato_llenados').update({ mas_faenas: otras }).eq('id', ll.id).select('id');
        if (r.error) throw new Error(r.error.message);
        if (!r.data?.length) throw new Error('Sin permiso para cambiar este formato.');
        ll.mas_faenas = otras;
        for (const c of campos) {
          if (!c.dato) continue;
          if (/^trab_/.test(c.dato)) {
            if (v.gente === 'igual') continue;
            if (d[c.dato]) valores[c.id] = d[c.dato]; else delete valores[c.id];
          } else if (d[c.dato] && (!valores[c.id] || valores[c.id] === previo[c.dato])) valores[c.id] = d[c.dato];   // solo lo vacío o lo que había puesto ISgestión
        }
        await guardar(true); pintarCampos(); pasosEl?.repintar(); pintarCubre();
        avisar(d.gente_de ? `Listo. Ese día aún no tiene gente planificada: se pusieron los trabajadores del ${fechaLarga(d.gente_de)}.` : 'Listo.');
      },
    });
  };
  const cubre = el('p', { class: 'texto-suave texto-chico', hidden: true });
  const pintarCubre = async () => {
    const ids = ll?.mas_faenas ?? [];
    const { data } = ids.length ? await ctx.api.from('ope_faenas').select('titulo').in('id', ids) : { data: [] };
    cubre.hidden = !data?.length; cubre.textContent = data?.length ? `También cubre: ${data.map((x) => x.titulo).join(', ')}.` : '';
  };
  pintarCubre();
  const redetectar = () => abrirFormulario({
    titulo: 'Buscar los campos de nuevo', mensaje: 'Se reemplazan los campos de este formato por los que se encuentren ahora (se pierden los ajustes hechos a mano).', campos: [], textoGuardar: 'Buscar',
    alGuardar: async () => { const r = await detectarCampos(bytes, (t) => avisar(t)); campos.splice(0, campos.length, ...r.campos); await guardar(true); pintarCampos(); },
  });
  const quitar = () => abrirFormulario({
    titulo: ajustar ? `Quitar el formato ${f.nombre}` : 'Quitar este formato rellenado', campos: [], textoGuardar: 'Quitar',
    mensaje: ajustar ? 'Deja de aparecer para rellenar. Lo ya rellenado se conserva.' : 'Sale de la lista. El formato del cliente sigue disponible.',
    alGuardar: async () => {
      const r = ajustar ? await ctx.api.from('sst_formatos').update({ deleted_at: new Date().toISOString() }).eq('id', f.id) : await ctx.api.from('sst_formato_llenados').update({ deleted_at: new Date().toISOString() }).eq('id', ll.id);
      if (r.error) throw new Error(r.error.message);
      location.hash = rutaFormatos(ctx);
    },
  });
  const datosFormato = () => abrirFormulario({
    titulo: 'Datos del formato', campos: [{ id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: f.nombre }, { id: 'tipo', etiqueta: 'Tipo', opciones: TIPOS_FORMATO, valor: f.tipo }],
    alGuardar: async (v) => { const { error: e } = await ctx.api.from('sst_formatos').update({ nombre: v.nombre.trim(), tipo: v.tipo }).eq('id', f.id); if (e) throw new Error(e.message); ctx.refrescar(); },
  });

  // Vista por pasos (por omisión en el teléfono) u hoja
  listo = el('div', { class: 'ficha fp-seccion fp-listo', hidden: true });
  const conPasos = !ajustar && !!ll && tienePasos(campos);
  let enPasos = conPasos && window.innerWidth < 760;
  let pasosEl = null;
  const zona = el('div', { class: 'fm-grid' }, paginas, ajustar ? panel : null);
  const cambiarVista = conPasos ? boton('Por pasos', { icono: 'lista', onclick: () => { enPasos = !enPasos; mostrarVista(); } }) : null;
  const mostrarVista = () => {
    if (cambiarVista) cambiarVista.lastChild.textContent = enPasos ? 'Ver la hoja' : 'Por pasos';
    ayudaEl.hidden = enPasos;
    if (botonPdf) botonPdf.hidden = enPasos;   // en los pasos se genera al final
    if (enPasos) {
      pasosEl = formularioPasos({ campos, valores, puede: puedeEscribir, guardar, cargarPersonas, copiar: copiarAnterior, terminar: compartir });
      zona.replaceChildren(pasosEl);
    } else { pasosEl = null; zona.replaceChildren(...[paginas, ajustar ? panel : null].filter(Boolean)); requestAnimationFrame(() => pintarPaginas().catch((e) => avisar(e.message, 'error'))); }
  };

  let botonPdf = null;
  const titulo = ajustar ? `Ajustar campos · ${f.nombre}` : `${f.nombre}${ll?.ope_faenas?.titulo ? ` · ${ll.ope_faenas.titulo}` : ''}`;
  const acciones = ajustar
    ? [boton('Datos del formato', { icono: 'editar', onclick: datosFormato }), boton('Buscar campos de nuevo', { icono: 'revisar', onclick: redetectar }), boton('Quitar formato', { icono: 'basura', onclick: quitar }),
      boton('Listo', { icono: 'check', tipo: 'primario', onclick: async () => { await guardar(true); location.hash = rutaFormatos(ctx); } })]
    : [cambiarVista, ll?.faena_id ? boton('Faenas y trabajadores', { icono: 'camion', onclick: () => reproponer().catch((e) => avisar(e.message, 'error')) }) : null,
      ctx.puede('sst', 'editar') ? boton('Ajustar campos', { icono: 'ajustes', class: 'boton boton-secundario fm-solo-pc', onclick: () => { location.hash = rutaFormatos(ctx, { id: f.id, modo: 'ajustar' }); } }) : null,
      ll && puedeEscribir ? boton('Quitar', { icono: 'basura', onclick: quitar }) : null,
      botonPdf = boton('Imprimir PDF', { icono: 'descargar', tipo: 'primario', onclick: (ev) => (window.innerWidth < 760 ? compartir : imprimir)(ev.currentTarget) })];
  const ayuda = ajustar
    ? 'Arrastra sobre la hoja para crear un campo (un toque crea uno de texto). Toca un campo para cambiar su tipo, decir con qué dato se rellena solo, moverlo o eliminarlo. Los cambios se guardan solos.'
    : 'Escribe en los espacios y toca las casillas (✓ cumple, x no cumple, N no aplica). Para escribir donde no hay campo, toca esa parte de la hoja. Lo que quede vacío se completa en terreno. "Imprimir PDF" deja el formato del cliente tal cual, con lo escrito.';
  const ayudaEl = el('p', { class: 'texto-suave texto-chico' }, ayuda);
  const pantalla = el('section', { class: 'listado' }, volver,
    el('header', { class: 'listado-cabecera' }, el('div', {}, el('h1', {}, titulo), el('p', { class: 'texto-suave' }, [ll ? fechaLarga(ll.fecha) : null, estado.textContent ? null : null].filter(Boolean).join(' · '))),
      el('div', { class: 'listado-acciones' }, estado, acciones)),
    cubre,
    ayudaEl,
    !ajustar && !ll ? el('p', { class: 'aviso-bandeja' }, 'Vista del formato. Para rellenarlo, vuelve y toca Rellenar.') : null,
    zona, listo);
  pantallaEl = pantalla;
  mostrarVista();
  return pantalla;
}
