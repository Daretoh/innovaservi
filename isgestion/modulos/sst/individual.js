// Entrega individual de documentos (pedido de Enzo, 2026-11-23): cada trabajador recibe su propio PDF con cada documento
// completo (Matriz IPER, Inventario de riesgos, cada PTS, PTS acorde al cargo, IRL…) y, al pie de la última hoja de cada
// uno, la recepción con su casilla de firma (nombre, RUT y cargo) y la firma del relator. Se guarda un registro de entrega
// por trabajador y se envía a firmar por WhatsApp: con una sola firma su sello queda bajo cada documento (función firmar).
// Los documentos salen de Prevención SST → Documentos preventivos (última versión en PDF) o de un PDF que se sube aquí.
// pdf-lib 1.17.1 fijo desde cdnjs, se carga solo al usarlo.
import { el } from '../../core/ui/dom.js?v=084c9a1d';
import { icono } from '../../core/ui/iconos.js?v=084c9a1d';
import { boton } from '../../core/ui/tabla.js?v=084c9a1d';
import { avisar } from '../../core/ui/aviso.js?v=084c9a1d';
import { hoyISO, fechaLarga } from '../../core/ui/formato.js?v=084c9a1d';
import { urlFirmada, subirArchivo, eliminarArchivo } from '../../core/adjuntos.js?v=084c9a1d';
import { enviarPorPersona } from '../../core/firmas.js?v=084c9a1d';
import { cargarPlantillas, pdfDePlantilla } from '../documentos/editor.js?v=084c9a1d';
import { cargarDestinos, selectDestino, leerDestino } from './acreditacion.js?v=084c9a1d';
import { cargarScript } from '../../core/cargar-script.js?v=084c9a1d';

const PDFLIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
const MM = 72 / 25.4;
// Alto de la franja de recepción (pt por cada 612 pt de ancho). Bajo las casillas queda libre el pie, donde la función
// firmar escribe la nota de la firma electrónica (a 8,8 mm del borde).
const ALTO_FRANJA = 178;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const nombreDe = (p) => [p?.nombres, p?.apellido_paterno, p?.apellido_materno].filter(Boolean).join(' ');
const rutDe = (r) => {
  const s = String(r ?? '').replace(/[^0-9kK]/g, '').toUpperCase(); if (s.length < 2) return r ?? '';
  return `${s.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${s.slice(-1)}`;
};
// Tema del Registro de capacitación: los títulos de lo que se explicó (sin códigos)
const temaRc = (ds) => (ds ?? []).map((d) => d.titulo).filter(Boolean).join(', ') || 'Procedimientos de trabajo';
// Solo caracteres que la fuente estándar del PDF sabe escribir
const ansi = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[•·]/g, '·')
  .replace(/[^\x20-\x7E\xA0-\xFF·]/g, '');

async function cargarPdfLib() {
  if (!window.PDFLib) await cargarScript(PDFLIB, 'No se pudo cargar el armador de PDF. Revisa la conexión.');
  return window.PDFLib;
}
const colorDe = (hex, L) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const n = m ? parseInt(m[1], 16) : 0x1d2b55; return L.rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };

// Líneas que caben en un ancho
function partir(texto, fuente, tam, ancho) {
  const out = []; let linea = '';
  for (const p of texto.split(' ')) {
    const prueba = linea ? `${linea} ${p}` : p;
    if (fuente.widthOfTextAtSize(prueba, tam) > ancho && linea) { out.push(linea); linea = p; } else linea = prueba;
  }
  if (linea) out.push(linea);
  return out;
}
function centrado(pg, texto, cx, y, fuente, tam, color, ancho) {
  const t = ansi(texto); let k = tam;
  while (ancho && fuente.widthOfTextAtSize(t, k) > ancho && k > tam * 0.6) k -= tam * 0.04;
  pg.drawText(t, { x: cx - fuente.widthOfTextAtSize(t, k) / 2, y, size: k, font: fuente, color });
}

// Agrega el documento (todas sus hojas) y, al pie de la última, la recepción. Devuelve la casilla del trabajador (mm desde arriba a la izquierda).
// cap (SST 011): { inicio, termino, duracion, lugar } de la entrega (Cermaq pide que la entrega de un PTS evidencie el día
// y el tiempo destinado a explicarlo; el sello solo dice cuándo firmó). Con `enBlanco`, deja las líneas para llenar.
async function agregarDocumento(L, salida, bytes, doc, t, rel, F, fecha, color, cap = null) {
  const ALTO = ALTO_FRANJA + (cap ? 22 : 0);
  const fuente = await L.PDFDocument.load(bytes, { ignoreEncryption: true });
  const n = fuente.getPageCount();
  // Todas las hojas se copian de una vez (las imágenes compartidas van una sola vez); la última se alarga hacia abajo:
  // su contenido sube y abajo queda la franja de recepción, con el origen en 0 (así lo espera la función firmar).
  const copias = await salida.copyPages(fuente, [...Array(n).keys()]);
  for (const c of copias) salida.addPage(c);
  let pg = copias[n - 1];
  const mb = pg.getMediaBox();
  let W = mb.width, H = mb.height;
  const k0 = W / 612, S0 = ALTO * k0;
  if ((pg.getRotation()?.angle ?? 0) % 360 === 0) {
    pg.setMediaBox(0, 0, W, H + S0); pg.setCropBox(0, 0, W, H + S0);
    pg.translateContent(-mb.x, S0 - mb.y);
    // pdf-lib deja su propio bloque de dibujo dentro de lo trasladado: se empieza uno nuevo para que la franja no se corra
    pg.contentStream = undefined; pg.contentStreamRef = undefined;
  } else {
    // Hoja girada: se dibuja como imagen vectorial en una hoja nueva
    salida.removePage(salida.getPageCount() - 1);
    const [emb] = await salida.embedPdf(fuente, [n - 1]);
    W = emb.width; H = emb.height;
    pg = salida.addPage([W, H + W / 612 * ALTO]);
    pg.drawPage(emb, { x: 0, y: W / 612 * ALTO, width: W, height: H });
  }
  const k = W / 612, S = ALTO * k;
  const m = 22 * k, gris = L.rgb(0.3, 0.32, 0.38), negro = L.rgb(0.08, 0.08, 0.1), blanco = L.rgb(1, 1, 1);
  // Banda con el nombre del documento
  pg.drawRectangle({ x: m, y: S - 22 * k, width: W - 2 * m, height: 15 * k, color });
  pg.drawText(ansi(`RECEPCIÓN DEL DOCUMENTO · ${[doc.codigo, doc.titulo].filter(Boolean).join(' · ')}${doc.version ? ` · Versión ${doc.version}` : ''}`).slice(0, 140),
    { x: m + 6 * k, y: S - 17.5 * k, size: 7.6 * k, font: F.b, color: blanco });
  let y = S - 31 * k;
  if (cap) {
    // Datos de la entrega en recuadros: fecha, inicio, término, duración y lugar
    const linea = '____________';
    const datos = [['Fecha de entrega', cap.enBlanco ? linea : fechaLarga(fecha)], ['Hora de inicio', cap.enBlanco ? '_______' : `${cap.inicio} hrs.`],
      ['Hora de término', cap.enBlanco ? '_______' : `${cap.termino} hrs.`], ['Duración', cap.enBlanco ? '__________' : cap.duracion],
      ['Lugar o modalidad', cap.enBlanco ? '______________________________' : (cap.lugar || '-')]];
    const anchos = [0.15, 0.13, 0.13, 0.15, 0.44].map((f) => f * (W - 2 * m));
    let x = m;
    for (const [i, [et, val]] of datos.entries()) {
      pg.drawRectangle({ x, y: y - 14 * k, width: anchos[i], height: 20 * k, borderColor: color, borderWidth: 0.6 * k });
      pg.drawText(ansi(et).toUpperCase(), { x: x + 4 * k, y: y - 1 * k, size: 5.6 * k, font: F.b, color });
      let v = ansi(val), tam = 7.4 * k;
      while (F.b.widthOfTextAtSize(v, tam) > anchos[i] - 8 * k && tam > 5 * k) tam -= 0.3 * k;
      pg.drawText(v, { x: x + 4 * k, y: y - 10.5 * k, size: tam, font: F.b, color: negro });
      x += anchos[i];
    }
    y -= 24 * k;
  }
  const decl = ansi(cap
    ? `Declaro haber recibido este documento en la fecha, el horario y el lugar indicados, y que el relator que firma me explicó su contenido, los riesgos y las medidas de control que aplican a mis tareas (D.S. N° 44/2024 y Ley N° 16.744). Me comprometo a cumplirlo.`
    : `Declaro haber recibido este documento y que se me explicó su contenido, los riesgos y las medidas de control que aplican a mis tareas (D.S. N° 44/2024 y Ley N° 16.744). Me comprometo a cumplirlo. Fecha de entrega: ${fechaLarga(fecha)}.`);
  for (const l of partir(decl, F.r, 7 * k, W - 2 * m - 12 * k)) { pg.drawText(l, { x: m + 6 * k, y, size: 7 * k, font: F.r, color: gris }); y -= 8.6 * k; }
  const zt = casillasFirma(L, pg, F, color, k, m, W, y - 2 * k, Math.max(34, 12 * k), t, rel);
  return casillaMm(salida, zt, H + S);
}

// Dos casillas al pie: trabajador (su sello va arriba de la línea) y relator (con su firma si la tiene). Devuelve la zona
// de firma del trabajador en pt desde abajo.
function casillasFirma(L, pg, F, color, k, m, W, top, bot, t, rel) {
  const gris = L.rgb(0.3, 0.32, 0.38), negro = L.rgb(0.08, 0.08, 0.1);
  const gap = 16 * k, bw = (W - 2 * m - gap) / 2, bh = top - bot;
  const caja = (x0, titulo, nom, rut, cargo) => {
    pg.drawRectangle({ x: x0, y: bot, width: bw, height: bh, borderColor: color, borderWidth: 0.8 * k });
    pg.drawText(ansi(titulo), { x: x0 + 5 * k, y: top - 9 * k, size: 6.8 * k, font: F.b, color });
    const ly = bot + 27 * k;
    pg.drawLine({ start: { x: x0 + 14 * k, y: ly }, end: { x: x0 + bw - 14 * k, y: ly }, thickness: 0.5 * k, color: gris });
    centrado(pg, nom, x0 + bw / 2, ly - 8.5 * k, F.b, 7.2 * k, negro, bw - 10 * k);
    centrado(pg, rut ? `RUT ${rut}` : '', x0 + bw / 2, ly - 16.5 * k, F.r, 6.8 * k, gris);
    centrado(pg, cargo || '', x0 + bw / 2, ly - 24 * k, F.r, 6.8 * k, gris, bw - 10 * k);
    return { x: x0 + 8 * k, y: ly + 2 * k, w: bw - 16 * k, h: top - 12 * k - (ly + 2 * k) };   // zona de la firma (pt, desde abajo)
  };
  const zt = caja(m, 'FIRMA DEL TRABAJADOR', t.nombre, t.rut, t.cargo);
  const zr = caja(m + bw + gap, 'FIRMA DEL RELATOR', rel?.nombre || '', rel?.rut || '', rel?.cargo || '');
  if (rel?.firma) {
    const img = rel.firma; const e = Math.min(zr.w / img.width, zr.h / img.height);
    pg.drawImage(img, { x: zr.x + (zr.w - img.width * e) / 2, y: zr.y + (zr.h - img.height * e) / 2, width: img.width * e, height: img.height * e });
  }
  return zt;
}
// Casilla para la función firmar: página y mm desde arriba a la izquierda
const casillaMm = (salida, z, alto) => ({ pagina: salida.getPageCount() - 1, x: +(z.x / MM).toFixed(2), y: +((alto - (z.y + z.h)) / MM).toFixed(2), w: +(z.w / MM).toFixed(2), h: +(z.h / MM).toFixed(2) });

// Registro de capacitación (2026-12-02, pedido de Cermaq vía Jocelyn y Cristopher): la capacitación es la entrega y
// explicación del PTS; el PTS queda limpio y este registro, aparte, lleva fecha, horario, duración, lugar, relator, lo que
// se explicó y la firma del trabajador. rc = { cap, emp: { razon_social, rut, logo }, lista: [{ codigo, titulo, version }], solo }
function paginaCapacitacion(L, salida, F, color, t, rel, fecha, rc) {
  const W = 612, H = 792, k = 1, m = 40;
  const pg = salida.addPage([W, H]);
  const gris = L.rgb(0.3, 0.32, 0.38), negro = L.rgb(0.08, 0.08, 0.1), blanco = L.rgb(1, 1, 1), suave = L.rgb(0.95, 0.96, 0.97);
  // Membrete: logo (o nombre) a la izquierda, razón social y RUT a la derecha, línea del color de la empresa
  let y = H - 36;
  if (rc.emp?.logo) {
    const img = rc.emp.logo; const e = Math.min(120 / img.width, 40 / img.height);
    pg.drawImage(img, { x: m, y: y - img.height * e + 8, width: img.width * e, height: img.height * e });
  } else pg.drawText(ansi(rc.emp?.razon_social || ''), { x: m, y: y - 6, size: 12, font: F.b, color });
  const der = (s, yy, f, tam, col) => { const x = ansi(s); pg.drawText(x, { x: W - m - f.widthOfTextAtSize(x, tam), y: yy, size: tam, font: f, color: col }); };
  der(rc.emp?.razon_social || '', y, F.b, 9.5, negro);
  if (rc.emp?.rut) der(`RUT ${rutDe(rc.emp.rut)}`, y - 12, F.r, 8, gris);
  y -= 40;
  pg.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 1.2, color });
  y -= 30;
  centrado(pg, 'REGISTRO DE CAPACITACIÓN', W / 2, y, F.b, 16, color);
  y -= 15;
  centrado(pg, 'Entrega y explicación de procedimientos de trabajo', W / 2, y, F.r, 9, gris);
  y -= 26;
  // Datos en una tabla de dos columnas
  const cap = rc.cap;
  const filas = [['Tema', temaRc(rc.lista)], ['Trabajador', t.nombre], ['RUT', t.rut], ['Cargo', t.cargo || '-'], ['Relator', [rel?.nombre, rel?.cargo].filter(Boolean).join(' · ') || '-'],
    ['Fecha', fechaLarga(fecha)], ['Hora de inicio', `${cap.inicio} hrs.`], ['Hora de término', `${cap.termino} hrs.`], ['Duración', cap.duracion],
    ['Lugar o modalidad', cap.lugar || '-']];
  const et = 130, alto = 18;
  for (const [i, [a, b]] of filas.entries()) {
    pg.drawRectangle({ x: m, y: y - alto, width: W - 2 * m, height: alto, color: i % 2 ? blanco : suave, borderColor: L.rgb(0.85, 0.86, 0.9), borderWidth: 0.5 });
    pg.drawText(ansi(a).toUpperCase(), { x: m + 6, y: y - 12, size: 7, font: F.b, color });
    let v = ansi(b), tam = 9;
    while (F.b.widthOfTextAtSize(v, tam) > W - 2 * m - et - 12 && tam > 6) tam -= 0.3;
    pg.drawText(v, { x: m + et, y: y - 12.5, size: tam, font: F.b, color: negro });
    y -= alto;
  }
  y -= 22;
  // Lo que se explicó
  pg.drawRectangle({ x: m, y: y - 4, width: W - 2 * m, height: 16, color });
  pg.drawText(ansi('CONTENIDO DE LA CAPACITACIÓN'), { x: m + 6, y: y + 1, size: 8, font: F.b, color: blanco });
  y -= 18;
  const lista = rc.lista ?? [];
  const maxLineas = 14;
  for (const [i, d] of lista.slice(0, maxLineas).entries()) {
    const txt = `${i + 1}. ${[d.codigo, d.titulo].filter(Boolean).join(' · ')}${d.version ? ` · Versión ${d.version}` : ''}`;
    for (const [j, l] of partir(ansi(txt), F.r, 8.5, W - 2 * m - 12).slice(0, 2).entries()) { pg.drawText(l, { x: m + 6 + (j ? 10 : 0), y, size: 8.5, font: F.r, color: negro }); y -= 11; }
  }
  if (lista.length > maxLineas) { pg.drawText(ansi(`… y ${lista.length - maxLineas} más.`), { x: m + 6, y, size: 8.5, font: F.r, color: gris }); y -= 11; }
  y -= 12;
  const decl = ansi(rc.solo
    ? 'Declaro haber participado en esta capacitación, en la fecha, el horario y el lugar indicados, y que el relator me explicó paso a paso los procedimientos indicados, sus riesgos y las medidas de control que aplican a mis tareas (D.S. N° 44/2024 y Ley N° 16.744). Me comprometo a cumplirlos.'
    : 'Declaro haber participado en esta capacitación, en la fecha, el horario y el lugar indicados, que el relator me explicó paso a paso los procedimientos indicados, sus riesgos y las medidas de control que aplican a mis tareas, y haber recibido copia de cada uno (D.S. N° 44/2024 y Ley N° 16.744). Me comprometo a cumplirlos.');
  for (const l of partir(decl, F.r, 8, W - 2 * m - 12)) { pg.drawText(l, { x: m + 6, y, size: 8, font: F.r, color: gris }); y -= 10.5; }
  // Casillas de firma al pie (la función firmar escribe su nota bajo ellas)
  const bot = 50, top = Math.min(y - 10, bot + 110);
  const zt = casillasFirma(L, pg, F, color, k, m, W, top, bot, t, rel);
  return casillaMm(salida, zt, H);
}

// rc: con él, la primera hoja es el Registro de capacitación (y los documentos van con la recepción sin horario)
export async function armarPdf(t, docs, rel, fecha, colorHex, cap = null, rc = null) {
  const L = await cargarPdfLib();
  const salida = await L.PDFDocument.create();
  const F = { r: await salida.embedFont(L.StandardFonts.Helvetica), b: await salida.embedFont(L.StandardFonts.HelveticaBold) };
  const color = colorDe(colorHex, L);
  const img = (b) => salida.embedPng(b).catch(() => salida.embedJpg(b)).catch(() => null);
  const relF = rel?.firmaBytes ? { ...rel, firma: await img(rel.firmaBytes) } : rel;
  const casillas = [];
  if (rc) {
    const emp = { ...rc.emp, logo: rc.emp?.logoBytes ? await img(rc.emp.logoBytes) : null };
    casillas.push({ persona_id: t.id, ...paginaCapacitacion(L, salida, F, color, t, relF, fecha, { ...rc, emp }), encima: false });
  }
  for (const d of docs) casillas.push({ persona_id: t.id, ...await agregarDocumento(L, salida, d.bytes, d, t, relF, F, fecha, color, rc ? null : cap), encima: false });
  salida.setTitle(ansi(`Entrega individual · ${t.nombre}`));
  return { bytes: await salida.save(), casillas };
}

// Un registro de entrega por trabajador, con un PDF por documento (SST 005: columna documentos). El registro guarda el
// primero como su archivo; la función firmar sella cada uno con la casilla de la persona.
// modo del Registro de capacitación: 'aparte' (un PDF del registro y uno por documento), 'junto' (registro y documentos en
// un solo PDF), 'solo' (solo el registro, sin copia de los documentos) o 'sin' (sin registro: el horario, si hay, va en la
// recepción de cada documento, como SST 011)
async function guardarEntrega(ctx, { id, t, ds, rel, fecha, tipo, tema, contenido, lote, destino, cap = null, modo = 'sin', emp = null }) {
  const e = ctx.empresa.id, subidos = [], documentos = [];
  const rc = modo !== 'sin' && cap ? { cap, emp, lista: ds, solo: modo === 'solo' } : null;
  const fRc = fechaLarga(fecha);
  // Cada pieza = un PDF del registro: { titulo, codigo, version, docs, rc }
  const piezas = !rc ? ds.map((d) => ({ ...d, docs: [d], rc: null }))
    : modo === 'junto' ? [{ codigo: 'RC', titulo: `Registro de capacitación · ${temaRc(ds)} · documentos entregados · ${fRc}`, docs: ds, rc }]
    : [{ codigo: 'RC', titulo: `Registro de capacitación · ${temaRc(ds)} · ${fRc}`, docs: [], rc }, ...(modo === 'solo' ? [] : ds.map((d) => ({ ...d, docs: [d], rc: null })))];
  try {
    for (const [k, d] of piezas.entries()) {
      avisar(`${t.nombre}: documento ${k + 1} de ${piezas.length}…`);
      const { bytes, casillas } = await armarPdf(t, d.docs, rel, fecha, ctx.empresa.color, cap, d.rc);
      const nombre = `${[d.codigo, d.titulo].filter(Boolean).join(' ')} - ${t.nombre}`.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);
      const { ruta } = await subirArchivo(ctx.api, { empresaId: e, modulo: 'sst', archivo: new File([bytes], `${nombre}.pdf`, { type: 'application/pdf' }), tabla: 'sst_entregas', registroId: id, tipos: ['application/pdf'] });
      subidos.push(ruta);
      documentos.push({ titulo: [d.codigo, d.titulo].filter(Boolean).join(' · ').slice(0, 300), codigo: d.codigo || null, version: d.version || null, archivo: ruta, casillas });
    }
    const { error } = await ctx.api.from('sst_entregas').insert({ id, empresa_id: e, tipo, tema, fecha, relator: rel?.nombre || null, contenido, archivo: documentos[0].archivo,
      firma_casillas: documentos[0].casillas, documentos, lote_id: lote, ...destino,
      ...(cap ? { hora_inicio: cap.inicio, hora_termino: cap.termino, duracion: cap.duracion, lugar: cap.lugar || null } : {}) });
    if (error) throw new Error(error.message);
  } catch (err) {
    for (const r of subidos) await eliminarArchivo(ctx.api, r).catch(() => {});
    throw err;
  }
  const p = await ctx.api.from('sst_entrega_personas').insert({ entrega_id: id, empresa_id: e, persona_id: t.id, cargo: t.cargo || null });
  if (p.error) throw new Error(`El registro quedó guardado, pero sin el trabajador: ${p.error.message}. Agrégalo en el registro.`);
  return id;
}

const bajar = async (ctx, ruta) => {
  const r = await fetch(await urlFirmada(ctx.api, ruta, 300));
  if (!r.ok) throw new Error('No se pudo descargar un documento.');
  return new Uint8Array(await r.arrayBuffer());
};

// lote / destino: agregar trabajadores a una entrega que ya existe (mismo lote y acreditación); personas y documentos: preelegidos
export async function abrirEntregaIndividual(ctx, { alGuardado = null, lote: loteFijo = null, destino: destinoFijo = null, personas: preelegidas = [], documentos: docsPre = [] } = {}) {
  if (!document.getElementById('sst-individual-css')) document.head.append(el('link', { id: 'sst-individual-css', rel: 'stylesheet', href: new URL('./individual.css?v=084c9a1d', import.meta.url).href }));
  const e = ctx.empresa.id;
  const [vinc, docsR, gen] = await Promise.all([
    ctx.api.from('persona_empresa').select('persona_id, cargo, estado, personas(nombres, apellido_paterno, apellido_materno, rut, telefono)').eq('empresa_id', e).is('deleted_at', null),
    ctx.api.from('sst_documentos').select('id, codigo, titulo, tipo, sst_documento_versiones(version, fecha, archivo, created_at)').eq('empresa_id', e).is('deleted_at', null),
    ctx.api.from('gen_config').select('prevencionista, prev_cargo, firma_prev_ruta').eq('empresa_id', e).maybeSingle(),
  ]);
  if (vinc.error) throw vinc.error;
  if (docsR.error) throw docsR.error;
  const gente = (vinc.data ?? []).filter((v) => v.estado === 'activo' && v.personas)
    .map((v) => ({ id: v.persona_id, nombre: nombreDe(v.personas), rut: rutDe(v.personas.rut), cargo: v.cargo || '', telefono: v.personas.telefono }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  // Última versión en PDF de cada documento preventivo
  const docs = (docsR.data ?? []).map((d) => {
    const v = [...(d.sst_documento_versiones ?? [])].filter((x) => /\.pdf$/i.test(x.archivo || ''))
      .sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0) || String(b.created_at).localeCompare(String(a.created_at)))[0];
    return v ? { id: d.id, codigo: d.codigo || '', titulo: d.titulo, tipo: d.tipo, version: v.version, ruta: v.archivo } : null;
  }).filter(Boolean).sort((a, b) => (a.codigo || a.titulo).localeCompare(b.codigo || b.titulo));
  // Plantillas del generador: Matriz IPER general, cada PTS y el PTS acorde al cargo (según el cargo de cada trabajador)
  let P = null;
  if (ctx.puede('documentos', 'ver')) { try { ({ P } = await cargarPlantillas(ctx)); } catch { P = null; } }
  const plantillas = [];
  if (P) {
    if (P.EMP_GEN?.iper) plantillas.push({ id: 'tpl:iper', codigo: '', titulo: 'Matriz de identificación de peligros y evaluación de riesgos (IPER) · plantilla general', tipo: 'iper', version: '', plantilla: () => P.EMP_GEN.iper.build(), clave: () => 'iper' });
    const pts = Object.keys(P.PTS_DOC ?? {}).map((slug) => { try { return [slug, P.ptsDatos(slug)]; } catch { return [slug, null]; } })
      .sort((a, b) => String(a[1]?.cod ?? a[0]).localeCompare(String(b[1]?.cod ?? b[0])));
    for (const [slug, dd] of pts) {
      let ver = ''; try { ver = P.ptsCambios(dd).at(-1)[0]; } catch { /* sin versión */ }
      plantillas.push({ id: `tpl:${slug}`, codigo: dd?.cod || '', titulo: dd?.titulo || slug, tipo: 'pts', version: ver, plantilla: () => P.docPTSDoc(slug), clave: () => slug });
    }
    plantillas.push({ id: 'tpl:pts_funciones', codigo: 'PTS-FUN', titulo: 'PTS acorde al cargo (según el cargo de cada trabajador)', tipo: 'pts', version: '02',
      plantilla: (t) => P.docPTSFunciones(P.varDefault(t)), clave: (t) => `fun-${P.varDefault(t)}`,
      codigoDe: (t) => `PTS-FUN-${{ oper: '01', prev: '02', prevadm: '03' }[P.varDefault(t)] ?? '01'}`,
      tituloDe: (t) => `PTS acorde a sus funciones · ${(P.DG_VARS ?? []).find((x) => x.v === P.varDefault(t))?.n ?? t.cargo}` });
  }
  const cfg = gen.data ?? {};
  const prev = gente.find((p) => norm(p.nombre) === norm(cfg.prevencionista)) ?? null;

  const elegidosT = new Set(); const elegidosD = new Set(); const subidos = [];
  for (const id of preelegidas) elegidosT.add(id);
  for (const id of docsPre) if (docs.some((d) => d.id === id)) elegidosD.add(id);   // desde Acreditación: lo que falta firmar
  const marca = (set, id, texto, sub) => el('label', { class: 'casilla dg-lista-it' },
    el('input', { type: 'checkbox', checked: set.has(id), onchange: (ev) => { if (ev.currentTarget.checked) set.add(id); else set.delete(id); pintarResumen(); } }),
    el('span', {}, texto, sub ? el('span', { class: 'texto-suave texto-chico' }, ` · ${sub}`) : null));
  const listaT = el('div', { class: 'ind-lista' }, gente.map((p) => marca(elegidosT, p.id, p.nombre, [p.cargo, p.rut].filter(Boolean).join(' · '))));
  const listaD = el('div', { class: 'ind-lista' }, docs.length ? docs.map((d) => marca(elegidosD, d.id, [d.codigo, d.titulo].filter(Boolean).join(' · '), `versión ${d.version}`))
    : el('p', { class: 'texto-suave texto-chico' }, 'No hay documentos en PDF en Documentos preventivos.'));
  const listaP = el('div', { class: 'ind-lista' }, plantillas.map((d) => marca(elegidosD, d.id, [d.codigo, d.titulo].filter(Boolean).join(' · '), d.version ? `versión ${d.version}` : 'plantilla')));
  const listaSub = el('div', { class: 'ind-lista' });
  const subir = el('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true, onchange: async (ev) => {
    for (const f of ev.currentTarget.files ?? []) {
      const id = `sub-${crypto.randomUUID()}`;
      subidos.push({ id, codigo: '', titulo: f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '), version: '', bytes: new Uint8Array(await f.arrayBuffer()) });
      elegidosD.add(id);
      const it = marca(elegidosD, id, subidos.at(-1).titulo, 'PDF subido'); it.querySelector('input').checked = true; listaSub.append(it);
    }
    ev.currentTarget.value = '';
  } });
  const selRel = el('select', { class: 'campo', id: 'ind-rel' }, el('option', { value: '' }, 'Sin relator'),
    gente.map((p) => el('option', { value: p.id, selected: prev?.id === p.id }, p.nombre)));
  const fecha = el('input', { type: 'date', class: 'campo', id: 'ind-fecha', value: hoyISO() });
  // Horario de la entrega (SST 011): si se llena, va impreso junto a la firma de cada documento, con la duración
  const hIni = el('input', { type: 'time', class: 'campo', id: 'ind-hini' });
  const hFin = el('input', { type: 'time', class: 'campo', id: 'ind-hfin' });
  const lugar = el('input', { type: 'text', class: 'campo', id: 'ind-lugar', maxlength: 200, placeholder: 'Ej.: Presencial, sala de reuniones Los Lirios 35' });
  const txtDur = el('span', { class: 'texto-suave texto-chico' });
  const leerCap = () => {
    if (!hIni.value && !hFin.value) return null;
    if (!hIni.value || !hFin.value) throw new Error('Completa la hora de inicio y la de término de la entrega (o deja las dos vacías).');
    const min = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
    const d = min(hFin.value) - min(hIni.value);
    if (d <= 0) throw new Error('La hora de término debe ser después de la de inicio.');
    const h = Math.floor(d / 60), mm = d % 60;
    return { inicio: hIni.value, termino: hFin.value, lugar: lugar.value.trim(), duracion: [h ? `${h} hora${h === 1 ? '' : 's'}` : null, mm ? `${mm} minutos` : null].filter(Boolean).join(' ') };
  };
  const verDur = () => { try { const c = leerCap(); txtDur.textContent = c ? `Duración: ${c.duracion}` : ''; } catch { txtDur.textContent = ''; } };
  hIni.addEventListener('input', verDur); hFin.addEventListener('input', verDur);
  // Registro de capacitación (2026-12-02): aparte, junto con los documentos, solo el registro o sin registro
  const MODOS = [['aparte', 'Aparte: un PDF con el registro y uno por cada documento'], ['junto', 'Junto: el registro y los documentos en un solo PDF'],
    ['solo', 'Solo el registro de capacitación (sin copia de los documentos)'], ['sin', 'Sin registro: solo la recepción al pie de cada documento']];
  const selModo = el('select', { class: 'campo', id: 'ind-modo' }, MODOS.map(([v, t]) => el('option', { value: v }, t)));
  const ayudaModo = el('p', { class: 'texto-suave texto-chico' });
  const verModo = () => {
    ayudaModo.textContent = selModo.value === 'sin'
      ? 'Cada documento lleva al pie su recepción; si llenas el horario, va ahí mismo junto a la firma.'
      : 'El registro de capacitación lleva fecha, horario, duración, lugar, relator, lo que se explicó y la firma del trabajador. Los documentos quedan limpios, solo con su recepción. Con una sola firma por WhatsApp se firma todo.';
  };
  selModo.addEventListener('change', verModo); verModo();
  const leerRc = () => {
    const cap = leerCap();
    if (selModo.value !== 'sin' && !cap) throw new Error('El registro de capacitación lleva la hora de inicio y la de término (o elige "Sin registro").');
    return { cap, modo: selModo.value };
  };
  let emp;
  const empresaRc = async () => {
    if (emp === undefined) emp = { razon_social: ctx.empresa.razon_social, rut: ctx.empresa.rut, logoBytes: ctx.empresa.logo_url ? await bajar(ctx, ctx.empresa.logo_url).catch(() => null) : null };
    return emp;
  };
  // Para qué acreditación es (SST 006): la entrega queda en ese mandante en Acreditación
  const dest = await cargarDestinos(ctx).catch(() => null);
  const selDest = dest ? selectDestino(dest, destinoFijo ?? '', 'ind-acr') : null;
  if (selDest && destinoFijo != null) selDest.disabled = true;

  // Documentos por cargo (SST 010): cada trabajador recibe los de su cargo (para la acreditación elegida, o los generales),
  // más los que se marquen abajo para todos. "IRL propia" pide subir la IRL de cada persona, en el formato que usan.
  const { matrizCargos } = await import('./vistas/cargos.js?v=084c9a1d');
  let matriz = { filas: [], docsDe: () => [] };
  const irlDe = new Map();   // persona → { titulo, bytes }
  const porCargo = el('input', { type: 'checkbox', checked: true });
  const resumen = el('div', { class: 'ind-resumen' });
  const cargarMatriz = async () => {
    const x = leerDestino(selDest?.value);
    matriz = await matrizCargos(ctx, { tercero: x.acr_tercero_id, sitio: x.acr_sitio_id }).catch(() => ({ filas: [], docsDe: () => [] }));
    pintarResumen();
  };
  selDest?.addEventListener('change', cargarMatriz);
  porCargo.addEventListener('change', () => pintarResumen());
  const docPorId = (id) => [...docs, ...plantillas].find((d) => d.id === id);
  // IRL propia ya cargada en Documentos preventivos (tipo IRL, con su nombre en el título): se usa sola
  const normal = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Palabras completas (antes "Ana Rojas" tomaba la IRL de "Mariana Rojas"): el primer nombre y otra palabra del nombre.
  // Si calzan dos IRL, o la misma IRL calza con otro trabajador de la lista, no se adivina: se sube a mano.
  const palabras = (x) => new Set(normal(x).split(/[^a-z0-9ñ]+/).filter((p) => p.length > 2));
  const calza = (t, d) => {
    const partes = [...palabras(t.nombre)];
    const en = palabras(`${d.codigo} ${d.titulo}`);
    return partes.length >= 2 && en.has(partes[0]) && partes.slice(1).some((x) => en.has(x));
  };
  const irlCargada = (t) => {
    const l = docs.filter((d) => d.tipo === 'irl' && calza(t, d));
    if (l.length !== 1) return null;
    return gente.some((o) => o.id !== t.id && calza(o, l[0])) ? null : l[0];
  };
  const deCargo = (t) => (porCargo.checked ? matriz.docsDe(t.cargo) : []);
  function pintarResumen() {
    const ts = gente.filter((p) => elegidosT.has(p.id));
    if (!porCargo.checked || !ts.length) { resumen.replaceChildren(); return; }
    resumen.replaceChildren(el('p', { class: 'texto-suave texto-chico' }, matriz.filas.length ? 'Lo que recibe cada uno según su cargo (más lo que marques abajo para todos):' : 'No hay documentos por cargo para esta acreditación ni generales: elige abajo los documentos (se definen en Documentos preventivos → Documentos por cargo).'),
      ...ts.map((t) => {
        const ids = deCargo(t);
        const nombres = ids.filter((i) => i !== 'irl_persona').map((i) => docPorId(i)).filter(Boolean).map((d) => (d.id === 'tpl:pts_funciones' ? d.codigoDe(t) : d.codigo || d.titulo));
        const faltan = ids.filter((i) => i !== 'irl_persona' && !docPorId(i)).length;
        const pideIrl = ids.includes('irl_persona');
        const irl = irlDe.get(t.id) ?? (irlCargada(t) ? { titulo: [irlCargada(t).codigo, irlCargada(t).titulo].filter(Boolean).join(' · ') + ' (de Documentos preventivos)' } : null);
        const entrada = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true, onchange: async (ev) => {
          const f = ev.currentTarget.files?.[0]; if (!f) return;
          irlDe.set(t.id, { titulo: f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '), bytes: new Uint8Array(await f.arrayBuffer()) });
          pintarResumen();
        } });
        return el('div', { class: 'doc-fila' },
          el('div', { class: 'doc-nombre' }, el('strong', {}, t.nombre), el('span', { class: 'texto-suave texto-chico' }, t.cargo || 'sin cargo'),
            el('span', { class: 'texto-chico' }, ids.length ? [...nombres, pideIrl ? (irl ? `IRL: ${irl.titulo}` : 'IRL propia (falta subirla)') : null].filter(Boolean).join(' · ') : 'Su cargo no tiene documentos definidos: recibe solo lo que marques abajo.'),
            faltan ? el('span', { class: 'texto-chico texto-suave' }, `${faltan} documento(s) del cargo sin versión en PDF: no se incluyen.`) : null),
          pideIrl ? el('div', { class: 'doc-acciones' }, entrada, boton(irl ? 'Cambiar IRL' : 'Subir su IRL', { icono: 'carpeta', tipo: irl ? '' : 'primario', onclick: () => entrada.click() })) : null);
      }));
  }
  // Lo que recibe un trabajador: lo de su cargo + lo marcado abajo (sin repetir) + su IRL propia si su cargo la pide
  const docsPara = (t) => {
    const ids = deCargo(t);
    const L = [...ids.filter((i) => i !== 'irl_persona').map(docPorId).filter(Boolean)];
    for (const d of elegidos()) if (!L.some((x) => x.id === d.id)) L.push(d);
    if (ids.includes('irl_persona')) {
      const irl = irlDe.get(t.id); const cargada = irlCargada(t);
      if (irl) L.push({ id: `irl-${t.id}`, codigo: '', titulo: irl.titulo, tipo: 'otro', version: '', bytes: irl.bytes });
      else if (cargada && !L.some((x) => x.id === cargada.id)) L.push(cargada);
    }
    return L;
  };

  // Relator con su firma (si es la prevencionista con su firma guardada)
  let firmaPrev;
  const relator = async () => {
    const p = gente.find((x) => x.id === selRel.value); if (!p) return null;
    const esPrev = prev && p.id === prev.id;
    if (esPrev && cfg.firma_prev_ruta && firmaPrev === undefined) firmaPrev = await bajar(ctx, cfg.firma_prev_ruta).catch(() => null);
    return { nombre: p.nombre, rut: p.rut, cargo: esPrev ? (cfg.prev_cargo || p.cargo) : p.cargo, firmaBytes: esPrev ? firmaPrev : null };
  };
  const cacheDocs = new Map();
  const todosDocs = () => [...docs, ...plantillas, ...subidos];
  // Documentos elegidos, en el orden de la lista (sin bytes: se arman para cada trabajador con conDatos)
  const elegidos = () => todosDocs().filter((d) => elegidosD.has(d.id));
  const conDatos = async (lista, t) => {
    const L = [];
    for (const d of lista) {
      if (d.bytes) { L.push(d); continue; }
      const k = d.plantilla ? `${d.id}|${d.clave(t)}` : d.id;
      if (!cacheDocs.has(k)) {
        if (d.plantilla) avisar(`Armando ${d.codigoDe?.(t) || d.codigo || d.titulo}…`);
        cacheDocs.set(k, d.plantilla ? await pdfDePlantilla(d.plantilla(t), { titulo: d.titulo, autor: ctx.empresa.razon_social }) : await bajar(ctx, d.ruta));
      }
      L.push({ ...d, codigo: d.codigoDe?.(t) || d.codigo, titulo: d.tituloDe?.(t) || d.titulo, bytes: cacheDocs.get(k) });
    }
    return L;
  };
  const validar = () => {
    if (!elegidosT.size) throw new Error('Elige al menos un trabajador.');
    for (const t of gente.filter((p) => elegidosT.has(p.id))) {
      if (deCargo(t).includes('irl_persona') && !irlDe.has(t.id) && !irlCargada(t)) throw new Error(`Falta subir la IRL de ${t.nombre}.`);
      if (!docsPara(t).length) throw new Error(`${t.nombre} no recibe ningún documento: elige al menos uno.`);
    }
  };

  const verPrevia = async () => {
    const v = window.open('', '_blank');
    try {
      validar();
      const t = gente.find((p) => elegidosT.has(p.id));
      const { cap, modo } = leerRc(); const ds = await conDatos(docsPara(t), t);
      const rc = modo !== 'sin' ? { cap, emp: await empresaRc(), lista: ds, solo: modo === 'solo' } : null;
      const { bytes } = await armarPdf(t, modo === 'solo' ? [] : ds, await relator(), fecha.value || hoyISO(), ctx.empresa.color, cap, rc);
      const u = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (v) v.location = u; else window.open(u, '_blank');
    } catch (err) { v?.close(); avisar(err.message, 'error'); }
  };
  const guardar = async (b) => {
    try {
      validar();
      if (!ctx.puede('sst', 'crear')) throw new Error('No tienes permiso para crear registros de Prevención SST.');
      b.disabled = true;
      const rel = await relator(); const f = fecha.value || hoyISO(); const { cap, modo } = leerRc(); const empR = modo !== 'sin' ? await empresaRc() : null;
      const lotes = []; let primero = null; const lote = loteFijo ?? crypto.randomUUID(); const destino = leerDestino(selDest?.value);
      // Si falla uno, se sigue con los demás y se avisa quiénes faltaron (se agregan después con "Agregar trabajadores")
      const fallas = [];
      for (const t of gente.filter((p) => elegidosT.has(p.id))) {
        // Cada uno con lo de su cargo (Documentos por cargo) más lo marcado para todos
        const ds = docsPara(t);
        const conT = ds.map((d) => (d.id === 'tpl:pts_funciones' ? d.codigoDe(t) : d.codigo || d.titulo));
        const tema = `Entrega individual: ${conT.join(', ')} ${t.nombre}`.slice(0, 200);
        const tipo = ds.every((d) => d.tipo === 'pts') ? 'pts' : 'otro';
        avisar(`Armando el documento de ${t.nombre}…`);
        try {
          const id = await guardarEntrega(ctx, { id: crypto.randomUUID(), t, ds: await conDatos(ds, t), rel, fecha: f, tipo, tema, lote, destino, cap, modo, emp: empR,
            contenido: ds.map((d) => [d.codigo, d.titulo, d.version ? `versión ${d.version}` : ''].filter(Boolean).join(' · ')).join('\n') });
          primero ??= id;
          lotes.push({ origen: 'sst_entrega', id, personas: [t], titulo: tema });
        } catch (err) { fallas.push(`${t.nombre}: ${err.message}`); }
      }
      if (!lotes.length) throw new Error(fallas.join(' · ') || 'No se pudo guardar.');
      cerrar();
      avisar(`${lotes.length} registro${lotes.length === 1 ? '' : 's'} guardado${lotes.length === 1 ? '' : 's'} en Prevención SST → Registros de entrega.`);
      if (fallas.length) avisar(`No se guard${fallas.length === 1 ? 'ó' : 'aron'} ${fallas.length}: ${fallas.join(' · ')}. Créalos de nuevo solo para esas personas.`, 'error');
      if (ctx.puede('sst', 'editar')) {
        // Un enlace por persona con todo lo que tiene por firmar (de esta acreditación, si se eligió): Núcleo 037
        try { await enviarPorPersona(ctx, { tercero: destino.acr_tercero_id, sitio: destino.acr_sitio_id, personas: lotes.flatMap((l) => l.personas), alTerminar: () => ctx.refrescar?.() }); }
        catch (err) { avisar(`Quedaron guardados, pero no se pudo preparar el envío: ${err.message}. Envíalos desde cada registro.`, 'error'); }
      }
      if (lotes.length === 1) alGuardado?.(primero);
    } catch (err) { b.disabled = false; avisar(err.message, 'error'); }
  };

  const cerrar = () => d.remove();
  const bGuardar = boton('Guardar y enviar a firmar', { tipo: 'primario', icono: 'chat' });
  bGuardar.addEventListener('click', () => guardar(bGuardar));
  const d = el('dialog', { class: 'modal ind-modal', 'aria-label': 'Entrega individual de documentos' },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, loteFijo ? 'Agregar trabajadores a la entrega' : 'Entrega individual de documentos'),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' },
      el('p', { class: 'texto-suave texto-chico' }, 'Cada trabajador recibe su propio PDF: cada documento completo y, al pie de su última hoja, su casilla de firma con nombre, RUT y cargo, y la firma del relator. Firma una vez por WhatsApp y su sello queda bajo cada documento.'),
      selDest ? el('div', { class: 'form-fila' }, el('label', { for: 'ind-acr' }, 'Para la acreditación de (mandante y lugar)'), selDest) : null,
      el('label', { class: 'casilla' }, porCargo, 'Documentos según el cargo de cada trabajador (Documentos por cargo)'),
      el('h3', { class: 'doc-sub' }, 'Trabajadores'), listaT,
      resumen,
      el('h3', { class: 'doc-sub' }, 'Documentos para todos (además de los de su cargo)'),
      el('p', { class: 'texto-suave texto-chico' }, 'Guardados en Documentos preventivos (última versión en PDF).'),
      listaD,
      el('h3', { class: 'doc-sub' }, 'Plantillas'),
      el('p', { class: 'texto-suave texto-chico' }, 'Se arman con los datos de la empresa. El PTS acorde al cargo sale según el cargo de cada trabajador.'),
      listaP,
      el('h3', { class: 'doc-sub' }, 'PDF propio'), listaSub,
      boton('Subir PDF', { icono: 'carpeta', onclick: () => subir.click() }), subir,
      el('div', { class: 'ind-fila' },
        el('div', { class: 'form-fila' }, el('label', { for: 'ind-rel' }, 'Relator'), selRel),
        el('div', { class: 'form-fila' }, el('label', { for: 'ind-fecha' }, 'Fecha de entrega'), fecha)),
      el('h3', { class: 'doc-sub' }, 'Registro de capacitación'),
      el('div', { class: 'form-fila' }, el('label', { for: 'ind-modo' }, 'Cómo se entrega'), selModo),
      ayudaModo,
      el('div', { class: 'ind-fila' },
        el('div', { class: 'form-fila' }, el('label', { for: 'ind-hini' }, 'Hora de inicio'), hIni),
        el('div', { class: 'form-fila' }, el('label', { for: 'ind-hfin' }, 'Hora de término'), hFin)),
      txtDur,
      el('div', { class: 'form-fila' }, el('label', { for: 'ind-lugar' }, 'Lugar o modalidad'), lugar),
      el('div', { class: 'modal-pie' }, boton('Vista previa', { icono: 'documento', onclick: verPrevia }), bGuardar)));
  document.body.append(d);
  d.showModal();
  cargarMatriz();
}
