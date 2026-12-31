// Motor del generador de documentos: arma las plantillas con los datos de la empresa y abre el documento en un editor
// a pantalla completa (como en InnovaGestión): los campos subrayados se escriben ahí mismo, los bloques opcionales se
// quitan con la ×, se elige el formato (variante) y los trabajadores que firman; luego se imprime, se descarga en PDF
// o se guarda donde corresponde (RRHH o Prevención SST), según lo que pase quien abre el documento.
import { el } from '../../core/ui/dom.js?v=7d2b38ad';
import { icono } from '../../core/ui/iconos.js?v=7d2b38ad';
import { boton } from '../../core/ui/tabla.js?v=7d2b38ad';
import { avisar } from '../../core/ui/aviso.js?v=7d2b38ad';
import { cargarJsPdf, cargarLogo, sellar } from '../../core/pdf.js?v=7d2b38ad';
import { crearPlantillas } from './plantillas.js?v=7d2b38ad';
import { pdfDesde } from './pdf.js?v=7d2b38ad';
import { fmtRut } from '../../core/lector-dte.js?v=7d2b38ad';
import { activarCampos } from './campos.js?v=7d2b38ad';

let estilos = null;
function cargarEstilos() {
  estilos ??= new Promise((ok) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = new URL('./documentos.css?v=7d2b38ad', import.meta.url).href;
    l.onload = ok; l.onerror = ok;
    document.head.append(l);
  });
  return estilos;
}

// PDF de una plantilla sin abrir el editor (p. ej. la entrega individual de documentos de Prevención SST): se arma fuera
// de la pantalla con los mismos estilos y el mismo corte de páginas que "Descargar PDF". Devuelve los bytes del PDF.
export async function pdfDePlantilla(html, { titulo = '', autor = '' } = {}) {
  await cargarEstilos();
  const hoja = el('div', { class: 'dg-doc dg-capturando', style: 'position:absolute;left:-12000px;top:0' });
  hoja.innerHTML = html;   // plantillas: todo dato pasa por esc()/ce()
  for (const img of hoja.querySelectorAll('img[onerror]')) img.removeAttribute('onerror');
  for (const img of hoja.querySelectorAll('img')) if (!img.getAttribute('src')) img.remove();
  document.body.append(hoja);
  try {
    await Promise.all([...hoja.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((ok) => { i.onload = ok; i.onerror = ok; }))));
    const jsPDF = await cargarJsPdf();
    const d = sellar(await pdfDesde(hoja, jsPDF, { escala: 1.6, calidad: 0.72 }), { autor, titulo });
    return Object.assign(new Uint8Array(d.output('arraybuffer')), { firmas: d.__firmas ?? [] });   // .firmas: casillas para la firma electrónica
  } finally { hoja.remove(); }
}

// Las ediciones de PTS se insertan como texto del documento: sin < ni > (aunque alguien las guarde por la API)
const sinEtiquetas = (x) => (typeof x === 'string' ? x.replace(/</g, '‹').replace(/>/g, '›')
  : Array.isArray(x) ? x.map(sinEtiquetas) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, sinEtiquetas(v)])) : x);

const escaparTodo = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')]));

// Temario de un documento preventivo editable: los títulos de sus secciones, sin número y sin las de forma (objetivo,
// alcance, definiciones, responsabilidades, referencias…); si quedan menos de 2, todas.
const SECCION_FORMA = /^(objetivos?|alcance|definiciones?|responsab|referencias?|normativa|marco legal|documentos? de referencia|control de (cambios|versiones)|registros?|anexos?|firmas?|aprobaci|distribuci|historial|vigencia|datos de la capacitaci|preguntas de verificaci|registro de (elaboraci|asistencia)|ilustraciones|control del documento)/i;
function temarioDe(contenido) {
  const t = (contenido?.secciones ?? []).map((x) => String(x.titulo ?? '').replace(/^\s*\d+(\.\d+)*[.)-]?\s*/, '').trim()).filter(Boolean)
    .map((x) => (x === x.toUpperCase() ? x.charAt(0) + x.slice(1).toLowerCase() : x));   // títulos EN MAYÚSCULAS → Primera mayúscula
  const utiles = t.filter((x) => !SECCION_FORMA.test(x));
  return (utiles.length >= 2 ? utiles : t).slice(0, 14);
}

// Datos de la empresa y plantillas listas (una vez por vista)
// ligero: solo para listar plantillas (códigos y títulos), sin imágenes ni el contenido de los documentos preventivos
// (Documentos por cargo tardaba ~5 s en traer lo que no usa; 2026-12-11)
export async function cargarPlantillas(ctx, { ligero = false } = {}) {
  const e = ctx.empresa;
  const [cfgR, ptsR, sstR, docsR] = await Promise.all([
    ctx.api.from('gen_config').select('*').eq('empresa_id', e.id).maybeSingle(),
    ctx.api.from('gen_pts').select('slug, version, datos, cambio, created_at').eq('empresa_id', e.id).order('created_at'),
    ctx.puede('sst', 'ver') ? ctx.api.from('sst_config').select('representante, cargo_rep, firma_ruta, timbre_ruta').eq('empresa_id', e.id).maybeSingle() : Promise.resolve({ data: null }),
    // Documentos preventivos vigentes (PTS, capacitaciones…) para el Registro de capacitación
    !ligero && ctx.puede('sst', 'ver') ? ctx.api.from('sst_documentos').select('id, codigo, titulo, tipo, sst_doc_categorias(nombre, orden), sst_documento_versiones(fecha, created_at, contenido)').eq('empresa_id', e.id).eq('activo', true).is('deleted_at', null).order('codigo').order('titulo')
      .order('fecha', { foreignTable: 'sst_documento_versiones', ascending: false }).order('created_at', { foreignTable: 'sst_documento_versiones', ascending: false }).limit(1, { foreignTable: 'sst_documento_versiones' }) : Promise.resolve({ data: [] }),
  ]);
  if (cfgR.error) throw cfgR.error;
  const c = cfgR.data ?? {};
  const sst = sstR.data ?? {};
  // Firmas: las del generador; si no hay, las de Prevención SST
  const [logo, firma, timbre, firmaPrev] = ligero ? [] : await Promise.all([
    cargarLogo(ctx.api, e.logo_url), cargarLogo(ctx.api, c.firma_ruta || sst.firma_ruta), cargarLogo(ctx.api, c.timbre_ruta || sst.timbre_ruta), cargarLogo(ctx.api, c.firma_prev_ruta),
  ]);
  // Ediciones de PTS: la última versión de cada uno, con el historial de cambios
  const ptsEdit = {};
  for (const p of ptsR.data ?? []) ptsEdit[p.slug] = sinEtiquetas(p.datos);
  const representante = c.representante || sst.representante || '';
  // Los datos de la empresa entran a las plantillas como HTML: se escapan aquí, una sola vez
  const h = (x) => escaparTodo(x);
  const D = {
    EMP: {
      ...h({ rz: e.razon_social, rut: fmtRut(e.rut), dir: [c.direccion, c.ciudad].filter(Boolean).join(', '), rep: representante, repRut: c.rep_rut || '',
        ciudad: c.ciudad || '', direccion: c.direccion || '', region: c.region || '', mutual: c.mutual || 'Mutual de Seguridad' }),
      logo: logo?.dataUrl || '',
    },
    EMP_PREV: h({ nombre: c.prevencionista || '', cargo: c.prev_cargo || 'Técnico en Prevención de Riesgos' }),
    KARIN: h({ resp: c.karin_responsable || 'Gerencia General', receptor: c.karin_receptor || representante, correo: c.karin_correo || '', canal: c.karin_canal || c.karin_correo || '' }),
    firma: firma?.dataUrl || '', timbre: timbre?.dataUrl || '', firmaPrev: firmaPrev?.dataUrl || '',
    ptsEdit,
    // Por orden de su carpeta (las sin carpeta al final), así el panel de carpetas sale como en Documentos preventivos
    docsPrev: (docsR.data ?? []).filter((d) => !/^(AST|PTC|CTC|RMG)-/i.test(d.codigo ?? ''))
      .sort((a, b) => (a.sst_doc_categorias?.orden ?? 999) - (b.sst_doc_categorias?.orden ?? 999))
      .map((d) => ({ id: d.id, codigo: d.codigo ?? '', titulo: d.titulo ?? '', tipo: d.tipo, carpeta: d.sst_doc_categorias?.nombre ?? '', temario: temarioDe(d.sst_documento_versiones?.[0]?.contenido) })),
  };
  return { P: crearPlantillas(D), D, config: c, faltan: [!c.ciudad && 'ciudad', !representante && 'representante legal', !c.prevencionista && 'prevencionista'].filter(Boolean) };
}

// Sueldo base de los contratos fijos (Remuneraciones → Condiciones de pago), si se puede ver: vínculo → monto
export async function sueldosBase(ctx) {
  if (!ctx.puede('remu', 'ver')) return new Map();
  const { data } = await ctx.api.from('remu_condiciones').select('vinculo_id, sueldo_base').eq('empresa_id', ctx.empresa.id).not('sueldo_base', 'is', null);
  return new Map((data ?? []).map((x) => [x.vinculo_id, x.sueldo_base]));
}

// Trabajador para las plantillas, desde su ficha (persona + vínculo con la empresa)
export function trabajador(v, extra = {}) {
  const p = v.personas ?? {};
  return {
    id: v.persona_id, nombre: [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(' '), rut: p.rut ?? '', cargo: v.cargo ?? '',
    fecha_ingreso: v.fecha_ingreso ?? '', direccion: p.direccion ?? '', numero: p.numero ?? '', poblacion: p.poblacion ?? '', comuna: p.comuna ?? '', nacionalidad: p.nacionalidad ?? '',
    estado_civil: p.estado_civil ?? '', nacimiento: p.fecha_nacimiento ?? p.nacimiento ?? '', email: p.email ?? '', telefono: p.telefono ?? '',
    afp: p.afp ?? '', salud: p.salud ?? '', ...extra,
  };
}

// Abre un documento. o: { titulo, construir(variante, personas) → html, variantes?: [{v, n}], variante?,
//   personas?: 'una' | 'lista', elegibles?: [trabajador], elegidos?: [trabajador], guardar?: { texto, validar?(hoja) → boolean, alGuardar(blob, { variante, personas, hoja }) }, firmar?: { texto, alFirmar(blob, …) }, firmaDe?: persona (su casilla de firma),
//   campos?: opciones de activarCampos (campos.js: ítems marcables, listas de datos cargados, lecturas de gases), nombreArchivo }
export async function abrirDocumento(o) {
  await cargarEstilos();
  let variante = o.variante ?? o.variantes?.[0]?.v ?? null;
  let personas = o.elegidos ?? [];
  const hoja = el('div', { class: 'dg-doc' });
  // Color de la empresa en títulos y bandas del documento
  const color = getComputedStyle(document.documentElement).getPropertyValue('--empresa').trim();
  if (color) hoja.style.setProperty('--doc-color', color);
  const campos = o.campos ? activarCampos(hoja, o.campos) : null;
  let pintado = false;
  const pintar = () => {
    const escrito = campos && pintado ? campos.copiar() : null;   // lo escrito se mantiene al cambiar de opción o de trabajadores
    hoja.innerHTML = o.construir(variante, personas);   // plantillas: todo dato pasa por esc()/ce()
    pintado = true;
    if (escrito) campos.restaurar(escrito);
    campos?.refrescar();
    for (const img of hoja.querySelectorAll('img[onerror]')) img.removeAttribute('onerror');
    for (const img of hoja.querySelectorAll('img')) if (!img.getAttribute('src')) img.remove();
    firmaMovible(hoja);
    aplicarFirmas();
    if (o.firmaDe) marcarFirmaTrabajador(hoja, o.firmaDe);
    // Documentos de uno por trabajador (EPP, IRL, evaluación): la casilla de cada hoja es de su trabajador
    for (const u of hoja.querySelectorAll('.dg-una[data-persona]')) marcarFirmaTrabajador(u, u.dataset.persona, true);
  };
  // Quitar bloques opcionales; recordar lo escrito en campos con data-ls (relator, horario…)
  hoja.addEventListener('click', (ev) => { const x = ev.target.closest('.dg-x'); if (x) x.closest('.dg-opt')?.remove(); });
  hoja.addEventListener('input', (ev) => {
    const k = ev.target.getAttribute?.('data-ls');
    if (k) try { localStorage.setItem(k, ev.target.textContent.trim()); } catch { /* */ }
    ev.target.classList?.remove('dg-vacio');
  });

  // Firmas y timbre: botón Firmas para ponerlos o quitarlos (se ocultan sin mover nada; también en el PDF).
  const firmas = { sig: true, tim: true, prev: true };
  const NOMBRE_FIRMA = { sig: 'Firma del representante legal', tim: 'Timbre de la empresa', prev: 'Firma de la prevencionista' };
  const menuFirmas = el('div', { class: 'dg-fmenu', hidden: true });
  const botonFirmas = boton('Firmas', { icono: 'editar', onclick: () => { menuFirmas.hidden = !menuFirmas.hidden; } });
  const cajaFirmas = el('span', { class: 'dg-fwrap', hidden: true }, botonFirmas, menuFirmas);
  function aplicarFirmas() {
    const hay = Object.keys(firmas).filter((k) => hoja.querySelector(`img.rs-${k}`));
    for (const k of Object.keys(firmas)) for (const img of hoja.querySelectorAll(`img.rs-${k}`)) img.style.visibility = firmas[k] ? '' : 'hidden';
    cajaFirmas.hidden = !hay.length || !!panelDer;
    const opciones = () => hay.map((k) => el('label', {}, el('input', { type: 'checkbox', checked: firmas[k], onchange: (ev) => { firmas[k] = ev.currentTarget.checked; aplicarFirmas(); } }), NOMBRE_FIRMA[k]));
    menuFirmas.replaceChildren(...opciones());
    if (panelFirmas) {
      panelFirmas.hidden = !hay.length;
      panelFirmas.replaceChildren(el('h3', {}, icono('editar', { tam: 16 }), 'Firmas'),
        el('div', { class: 'dg-lat-fir' }, ...opciones()),
        el('p', { class: 'texto-suave texto-chico' }, 'Arrastra la firma en el documento para moverla y usa la rueda del mouse para agrandarla.'));
    }
  }
  // Distribución con paneles (pedido de Enzo, 2026-12-04), solo en pantallas de 1000 px o más: a la izquierda los documentos en
  // carpetas plegables (si las opciones traen carpeta), a la derecha Firmas y Trabajadores. En pantallas angostas
  // siguen el selector y los botones de la barra.
  const ancho = window.matchMedia?.('(min-width: 1000px)').matches;
  const conCarpetas = ancho && o.variantes?.some((x) => x.carpeta);
  const panelDer = ancho && (o.personas || o.variantes) ? el('aside', { class: 'dg-lat dg-lat-der' }) : null;
  const panelFirmas = panelDer ? el('section', { class: 'dg-lat-sec', hidden: true }) : null;
  const selVariante = o.variantes ? el('select', { class: 'campo', 'aria-label': 'Formato', onchange: (ev) => { variante = ev.currentTarget.value; pintar(); } },
    o.variantes.map((x) => el('option', { value: x.v, selected: x.v === variante }, x.n))) : null;
  // Carpetas con los documentos (izquierda)
  let panelIzq = null;
  if (conCarpetas) {
    const grupos = new Map();
    for (const x of o.variantes) { const c = x.carpeta || 'Otros'; if (!grupos.has(c)) grupos.set(c, []); grupos.get(c).push(x); }
    const items = [];
    const marcarActivo = () => items.forEach(({ b, x }) => b.classList.toggle('activo', x.v === variante));
    const carpetas = [...grupos].map(([c, xs]) => el('details', { class: 'dg-carpeta', open: xs.some((x) => x.v === variante) },
      el('summary', {}, icono('derecha', { tam: 14 }), icono('carpeta', { tam: 16 }), el('span', {}, c), el('span', { class: 'dg-carpeta-n' }, String(xs.length))),
      xs.map((x) => { const b = el('button', { type: 'button', class: 'dg-arch', title: x.n, onclick: () => { variante = x.v; if (selVariante) selVariante.value = x.v; marcarActivo(); pintar(); } }, x.corto ?? x.n); items.push({ b, x }); return b; })));
    const buscarDoc = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar documento', 'aria-label': 'Buscar documento', oninput: () => {
      const q = buscarDoc.value.trim().toLowerCase();
      items.forEach(({ b, x }) => { b.hidden = !!q && !x.n.toLowerCase().includes(q); });
      carpetas.forEach((d) => { const algun = [...d.querySelectorAll('.dg-arch')].some((b) => !b.hidden); d.hidden = !algun; if (q && algun) d.open = true; });
    } });
    marcarActivo();
    panelIzq = el('aside', { class: 'dg-lat dg-lat-izq' }, el('section', { class: 'dg-lat-sec' }, el('h3', {}, icono('carpeta', { tam: 16 }), 'Documentos'), buscarDoc, el('div', { class: 'dg-carpetas' }, carpetas)));
    selVariante.hidden = true;
  }
  // Trabajadores (derecha): se marcan ahí mismo
  let panelPersonas = null;
  if (panelDer && o.personas) {
    const marcados = new Set(personas.map((t) => t.id));
    const cuenta = el('span', { class: 'dg-carpeta-n' }, String(marcados.size));
    let reloj = null;
    const aplicar = () => { personas = (o.elegibles ?? []).filter((t) => marcados.has(t.id)); cuenta.textContent = String(personas.length); botonPersonas.lastChild.textContent = textoPersonas(personas); clearTimeout(reloj); reloj = setTimeout(pintar, 150); };
    const filas = (o.elegibles ?? []).map((t) => el('label', { class: 'casilla dg-lista-it', 'data-q': `${t.nombre} ${t.rut} ${t.cargo ?? ''}`.toLowerCase() },
      el('input', { type: o.personas === 'una' ? 'radio' : 'checkbox', name: 'dg-persona-lat', value: t.id, checked: marcados.has(t.id), onchange: (ev) => {
        if (o.personas === 'una') marcados.clear();
        if (ev.currentTarget.checked) marcados.add(t.id); else marcados.delete(t.id);
        aplicar();
      } }), el('span', {}, t.nombre, t.cargo ? el('small', { class: 'texto-suave' }, ` · ${t.cargo}`) : null)));
    const buscarPer = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar por nombre o RUT', 'aria-label': 'Buscar trabajador', oninput: () => {
      const q = buscarPer.value.trim().toLowerCase(); filas.forEach((f) => { f.hidden = !!q && !f.dataset.q.includes(q); });
    } });
    panelPersonas = el('section', { class: 'dg-lat-sec dg-lat-per' },
      el('h3', {}, icono('users', { tam: 16 }), o.personas === 'una' ? 'Trabajador' : 'Trabajadores', cuenta,
        o.personas !== 'una' ? el('button', { type: 'button', class: 'boton-texto texto-chico', onclick: () => { marcados.clear(); filas.forEach((f) => { f.querySelector('input').checked = false; }); aplicar(); } }, 'Quitar todos') : null),
      el('p', { class: 'texto-suave texto-chico' }, 'Se completan su nombre, RUT y cargo en el documento.'),
      buscarPer, el('div', { class: 'dg-lista' }, filas));
    panelDer.append(panelFirmas, panelPersonas);
  } else if (panelDer) panelDer.append(panelFirmas);
  const botonPersonas = o.personas ? boton(textoPersonas(personas), { icono: 'users', onclick: () => elegirPersonas(o, personas, (L) => { personas = L; botonPersonas.lastChild.textContent = textoPersonas(L); pintar(); }) }) : null;

  const cerrar = () => { capa.remove(); document.removeEventListener('keydown', tecla); document.removeEventListener('click', fueraFirmas); document.body.style.overflow = ''; };
  const fueraFirmas = (ev) => { if (!cajaFirmas.contains(ev.target)) menuFirmas.hidden = true; };
  const tecla = (ev) => { if (ev.key === 'Escape' && !document.querySelector('dialog[open]')) cerrar(); };
  const accion = (fn) => async (ev) => {
    const b = ev.currentTarget;
    if (!revisarVacios(hoja)) return;
    b.classList.add('cargando'); b.disabled = true;
    try { await fn(); } catch (e) { avisar(e.message || 'No se pudo generar el PDF.', 'error'); } finally { b.classList.remove('cargando'); b.disabled = false; }
  };
  const pdf = async () => {
    const jsPDF = await cargarJsPdf();
    hoja.classList.add('dg-capturando');
    try { return sellar(await pdfDesde(hoja, jsPDF), { autor: o.autor ?? '', titulo: o.titulo }); } finally { hoja.classList.remove('dg-capturando'); }
  };
  const nombre = () => `${(o.nombreArchivo || o.titulo).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.pdf`;

  const barra = el('div', { class: 'dg-barra' },
    el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', title: 'Cerrar', onclick: cerrar }, icono('cerrar')),
    el('strong', { class: 'dg-barra-t' }, o.titulo),
    selVariante, botonPersonas, cajaFirmas,
    el('span', { class: 'dg-barra-acc' },
      boton('Imprimir', { icono: 'documento', onclick: accion(async () => window.open(URL.createObjectURL((await pdf()).output('blob')), '_blank')) }),
      boton('Descargar PDF', { icono: 'descargar', onclick: accion(async () => (await pdf()).save(nombre())) }),
      o.firmar ? boton(o.firmar.texto ?? 'Enviar a firmar', { icono: 'chat', onclick: accion(async () => {
        const d = await pdf();
        await o.firmar.alFirmar(d.output('blob'), { variante, personas, nombre: nombre(), hoja, casillas: d.__firmas ?? [], marcas: d.__marcas ?? [] });
        cerrar();
      }) }) : null,
      o.guardar ? boton(o.guardar.texto ?? 'Guardar', { icono: 'check', tipo: 'primario', onclick: accion(async () => {
        if (o.guardar.validar && !o.guardar.validar(hoja)) return;
        const d = await pdf();
        await o.guardar.alGuardar(d.output('blob'), { variante, personas, nombre: nombre(), hoja, casillas: d.__firmas ?? [], marcas: d.__marcas ?? [] });
        cerrar();
      }) }) : null));
  if (panelPersonas) botonPersonas.hidden = true;
  const centro = [el('p', { class: 'dg-ayuda' }, 'Los campos subrayados se escriben directo en el documento. Los bloques marcados se pueden quitar si no aplican.'), hoja];
  const capa = el('div', { class: `dg-capa${panelDer || panelIzq ? ' dg-con-paneles' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': o.titulo },
    barra,
    panelDer || panelIzq ? el('div', { class: 'dg-cuerpo' }, panelIzq ?? el('span'), el('div', { class: 'dg-centro' }, ...centro), panelDer ?? el('span')) : centro);
  pintar();
  document.body.append(capa);
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', tecla);
  document.addEventListener('click', fueraFirmas);
}

const textoPersonas = (L) => (L.length ? `Trabajadores (${L.length})` : 'Trabajadores');

// Campos vacíos: los marca y pregunta si seguir igual (para completarlos a mano después)
function revisarVacios(hoja) {
  const vacios = [...hoja.querySelectorAll('[contenteditable]:not([data-opc])')].filter((x) => !x.closest('[data-html2canvas-ignore]') && !(x.textContent || '').replace(/[\s_.\-—]/g, ''));
  if (!vacios.length) return true;
  for (const x of vacios) x.classList.add('dg-vacio');
  if (confirm(`Hay ${vacios.length} campo${vacios.length === 1 ? '' : 's'} sin completar (marcados en naranjo). ¿Seguir igual? Quedarán en blanco para completarlos a mano.`)) {
    for (const x of vacios) x.classList.remove('dg-vacio');
    return true;
  }
  vacios[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); vacios[0].focus();
  return false;
}

// Selector de trabajadores que firman (una o varias personas)
function elegirPersonas(o, actuales, listo) {
  const marcados = new Set(actuales.map((t) => t.id));
  const buscar = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar por nombre o RUT', 'aria-label': 'Buscar' });
  const lista = el('div', { class: 'dg-lista' }, (o.elegibles ?? []).map((t) => el('label', { class: 'casilla dg-lista-it', 'data-q': `${t.nombre} ${t.rut}`.toLowerCase() },
    el('input', { type: o.personas === 'una' ? 'radio' : 'checkbox', name: 'dg-persona', value: t.id, checked: marcados.has(t.id) }), `${t.nombre}${t.rut ? ` · ${t.rut}` : ''}`)));
  buscar.addEventListener('input', () => { const q = buscar.value.trim().toLowerCase(); for (const x of lista.children) x.hidden = !!q && !x.dataset.q.includes(q); });
  const dialogo = el('dialog', { class: 'modal', 'aria-label': 'Trabajadores' },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, o.personas === 'una' ? 'Trabajador' : 'Trabajadores que firman'),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: () => dialogo.remove() }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' },
      el('p', { class: 'texto-suave texto-chico' }, 'Se completan su nombre, RUT y cargo en el documento. Sin elegir a nadie, sale en blanco.'),
      buscar, lista,
      el('div', { class: 'modal-pie' },
        boton('Ninguno', { onclick: () => { dialogo.remove(); listo([]); } }),
        boton('Usar seleccionados', { tipo: 'primario', onclick: () => {
          const ids = new Set([...lista.querySelectorAll('input:checked')].map((x) => x.value));
          dialogo.remove(); listo((o.elegibles ?? []).filter((t) => ids.has(t.id)));
        } }))));
  document.body.append(dialogo);
  dialogo.showModal();
}

// Documento de un trabajador: su firma electrónica va justo arriba de "Firma del trabajador" (o "Toma de conocimiento")
// soloPrimera: solo la primera casilla (un documento con dos firmas del trabajador lleva el sello en la primera)
function marcarFirmaTrabajador(hoja, personaId, soloPrimera = false) {
  for (const d of hoja.querySelectorAll('.dg-firmas > div')) {
    if (/^\s*(firma (del )?trabajador|toma de conocimiento)/i.test(d.textContent || '')) {
      d.setAttribute('data-firma', personaId); d.setAttribute('data-encima', '');
      if (soloPrimera) return;
    }
  }
}

// Firma y timbre editables en el documento (como InnovaGestión): arrastrar para mover, rueda del mouse para agrandar o
// achicar (proporción fija, sin deformar). Se aplica al imprimir o descargar el PDF. Se mueven con transform (encima del
// papel): no ocupan espacio, así las líneas y textos de firma no se corren.
let avisoFirma = false;
function firmaMovible(raiz) {
  let hubo = false;
  for (const img of raiz.querySelectorAll('img.rs-sig, img.rs-tim, img.rs-prev')) {
    hubo = true; img.classList.add('fmov'); img.title = 'Arrastra para mover · rueda del mouse para agrandar o achicar';
    let t0 = null; let sc = 1; let dx = 0; let dy = 0; let arrastre = null;
    const base = () => { if (t0 !== null) return; const t = getComputedStyle(img).transform; t0 = t && t !== 'none' ? `${t} ` : ''; };
    const aplicar = () => { img.style.transform = `${t0}translate(${dx}px, ${dy}px) scale(${sc})`; };
    img.addEventListener('pointerdown', (ev) => { base(); ev.preventDefault(); try { img.setPointerCapture(ev.pointerId); } catch { /* */ } arrastre = { x: ev.clientX, y: ev.clientY, dx, dy }; });
    img.addEventListener('pointermove', (ev) => { if (!arrastre) return; dx = arrastre.dx + (ev.clientX - arrastre.x); dy = arrastre.dy + (ev.clientY - arrastre.y); aplicar(); });
    const fin = (ev) => { arrastre = null; try { img.releasePointerCapture(ev.pointerId); } catch { /* */ } };
    img.addEventListener('pointerup', fin); img.addEventListener('pointercancel', fin);
    img.addEventListener('wheel', (ev) => { base(); ev.preventDefault(); sc = Math.max(0.4, Math.min(4, sc * (ev.deltaY < 0 ? 1.08 : 0.92))); aplicar(); }, { passive: false });
  }
  if (hubo && !avisoFirma) { avisoFirma = true; avisar('Puedes arrastrar la firma para moverla y usar la rueda del mouse para agrandarla.'); }
}
