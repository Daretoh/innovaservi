// Acreditación de trabajadores por cliente (como InnovaGestión, 2026-10-27): qué documentos de RRHH pide el cliente a
// cada trabajador (general o por lugar), estado de cada uno (Validado, Por vencer, Listo para enviar, Enviado, Faltan
// documentos), marca de validación con vigencia, "a quién validar" (faenas de los próximos 14 días y validaciones por
// vencer) y ZIP con lo que pide el cliente (LEEME con faltantes y lo que va desde Buk; fotos achicadas; partes de 20 MB).
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../core/ui/tabla.js?v=8ba11047';
import { abrirFormulario } from '../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';
import { urlsFirmadas } from '../../core/adjuntos.js?v=8ba11047';
import { comprimirFoto } from '../../core/imagenes.js?v=8ba11047';
import { cargarScript } from '../../core/cargar-script.js?v=8ba11047';
import { fechaLarga, hoyISO, sumarDias } from '../../core/ui/formato.js?v=8ba11047';
import { nombrePreventivo } from './preventivo.js?v=8ba11047';
import { firmadoPreventivo } from './catalogo.js?v=8ba11047';

export const ESTADOS = { validado: ['Validado', 'chip-ok'], por_vencer: ['Por vencer', 'chip-prox'], listo: ['Listo para enviar', 'chip-pend'], enviado: ['Enviado', 'chip-pend'], rechazado: ['Rechazado', 'chip-venc'], faltan: ['Faltan documentos', 'chip-venc'] };
const CERO = '00000000-0000-0000-0000-000000000000';
const AVISO_DIAS = 15;
const MAX_PARTE = 20 * 1024 * 1024;

// Datos de acreditación de trabajadores de la empresa (todos los clientes)
export async function cargarAcreditacion(ctx) {
  const e = ctx.empresa.id;
  const m = await import('../rrhh/datos.js?v=8ba11047');
  const [rrhh, req, val, sit] = await Promise.all([
    m.cargarRrhh(ctx),
    ctx.api.from('acr_req_trabajador').select('*').eq('empresa_id', e).order('orden'),
    ctx.api.from('acr_validaciones').select('*').eq('empresa_id', e),
    ctx.puede('ope', 'ver') ? ctx.api.from('ope_sitios').select('id, tercero_id, nombre').eq('empresa_id', e) : Promise.resolve({ data: [] }),
  ]);
  const d = { m, rrhh, req: req.data ?? [], val: val.data ?? [], sitios: sit.data ?? [], preventivos: new Map(), firmados: new Map() };
  // Lo que se pide firmado de Prevención SST (Acreditación 006): solo si algún cliente lo pide
  if (d.req.some((r) => r.sst_documento_id) && ctx.puede('sst', 'ver')) {
    const [a, b] = await Promise.all([import('./preventivo.js?v=8ba11047'), import('./papeles.js?v=8ba11047')]);
    [d.preventivos, d.firmados] = await Promise.all([a.cargarPreventivos(ctx).catch(() => new Map()), b.firmadosSst(ctx)]);
  }
  return d;
}

// Lo que pide el cliente en un lugar (los generales + los del lugar)
export const requisitosDe = (d, terceroId, sitioId = null) => d.req.filter((r) => r.tercero_id === terceroId && (!r.sitio_id || r.sitio_id === sitioId));

// Documento que pide un requisito, venga de RRHH o de Prevención SST (null si ya no existe o no se puede ver)
export function tipoDe(d, r) {
  if (!r.sst_documento_id) return d.rrhh.tipos.find((x) => x.slug === r.tipo_slug) ?? null;
  const p = d.preventivos.get(r.sst_documento_id);
  return p ? { slug: `sst:${p.id}`, nombre: nombrePreventivo(p), corto: p.codigo || p.titulo, fuente: 'sst', preventivo: p, vence: false } : null;
}

// Estado de un documento en una persona: { t, k: ok|prox|venc|pend|na|buk, texto, ruta, doc }
export function docTrabajador(d, t, personaId) {
  if (t.fuente === 'sst') {
    const f = firmadoPreventivo(t.preventivo, d.firmados.get(personaId));
    return f ? { t, k: 'ok', texto: `Firmado el ${fechaLarga(f.fecha)}`, ruta: f.ruta, doc: null } : { t, k: 'pend', texto: 'Sin firmar', ruta: null, doc: null };
  }
  const doc = d.rrhh.doc(personaId, t.slug); const e = d.m.estadoDoc(t, doc);
  if (t.fuente === 'buk' && e.k !== 'ok' && e.k !== 'prox') return { t, k: 'buk', texto: 'En Buk', ruta: null, doc };
  return { t, k: e.k, texto: e.k === 'pend' ? 'Falta' : e.k === 'ok' && doc?.fecha ? `Del ${fechaLarga(doc.fecha)}` : e.texto, ruta: doc?.archivo ?? null, doc };
}

// Estado de un trabajador ante un cliente (y lugar)
export function estadoTrabajador(d, terceroId, sitioId, personaId) {
  const hoy = hoyISO();
  const reqs = requisitosDe(d, terceroId, sitioId);
  const faltan = []; const buk = []; const proximos = []; const docs = []; const vistos = new Set();
  for (const r of reqs) {
    const t = tipoDe(d, r);
    if (!t || vistos.has(t.slug)) continue;
    vistos.add(t.slug);
    const x = docTrabajador(d, t, personaId); docs.push(x);
    if (t.fuente === 'buk') buk.push(t);
    if (x.k === 'pend' || x.k === 'venc') faltan.push(t);
    else if (x.k === 'prox') proximos.push(t);
  }
  const v = d.val.find((x) => x.tercero_id === terceroId && x.persona_id === personaId && (x.sitio_id ?? CERO) === (sitioId ?? CERO))
    ?? d.val.find((x) => x.tercero_id === terceroId && x.persona_id === personaId && !x.sitio_id);
  let k;
  if (v?.estado === 'validado' && (!v.hasta || v.hasta >= hoy)) k = (v.hasta && v.hasta <= sumarDias(hoy, AVISO_DIAS)) || proximos.length || faltan.length ? 'por_vencer' : 'validado';
  else if (v?.estado === 'enviado') k = 'enviado';
  else if (faltan.length) k = 'faltan';
  else if (v?.estado === 'rechazado') k = 'rechazado';
  else k = 'listo';
  return { k, texto: ESTADOS[k][0], clase: ESTADOS[k][1], v, faltan, buk, proximos, reqs, docs };
}

// A quién validar: asignados a faenas de los próximos 14 días sin validación vigente y validaciones por vencer
export async function aQuienValidar(ctx) {
  if (!ctx.puede('ope', 'ver')) return null;
  const hoy = hoyISO();
  // Los datos y las faenas de los próximos 14 días a la vez (2026-12-10, velocidad)
  const [d, { data: planes }] = await Promise.all([
    cargarAcreditacion(ctx),
    ctx.api.from('ope_plan').select('fecha, ope_faenas(tercero_id, sitio_id, titulo), ope_plan_personas(persona_id)')
      .eq('empresa_id', ctx.empresa.id).gte('fecha', hoy).lte('fecha', sumarDias(hoy, 14)),
  ]);
  if (!d.req.length) return null;
  const pendientes = new Map();
  for (const p of planes ?? []) {
    const f = p.ope_faenas; if (!f?.tercero_id || !d.req.some((r) => r.tercero_id === f.tercero_id)) continue;
    for (const x of p.ope_plan_personas ?? []) {
      const est = estadoTrabajador(d, f.tercero_id, f.sitio_id, x.persona_id);
      if (est.k === 'validado') continue;
      const k = `${f.tercero_id}|${x.persona_id}`;
      if (!pendientes.has(k) || p.fecha < pendientes.get(k).fecha) pendientes.set(k, { tercero_id: f.tercero_id, persona_id: x.persona_id, fecha: p.fecha, faena: f.titulo, est });
    }
  }
  const porVencer = d.val.filter((v) => v.estado === 'validado' && v.hasta && v.hasta >= hoy && v.hasta <= sumarDias(hoy, AVISO_DIAS));
  return { d, pendientes: [...pendientes.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)), porVencer };
}

// ---- ZIP
const JSZIP = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
async function cargarJsZip() {
  if (!window.JSZip) await cargarScript(JSZIP, 'No se pudo cargar el generador de ZIP.');
  return window.JSZip;
}
const limpio = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .()-]+/g, '').trim().slice(0, 60) || 'archivo';

export async function descargarZip(ctx, d, cliente, vinculos, b, sitioId = null) {
  b?.classList.add('cargando'); if (b) b.disabled = true;
  try {
    const Zip = await cargarJsZip();
    const nombreCli = limpio(cliente.nombre_fantasia || cliente.razon_social);
    const leeme = [`Acreditación para ${cliente.nombre_fantasia || cliente.razon_social} · ${fechaLarga(hoyISO())}`, ''];
    const archivos = [];   // { carpeta, nombre, ruta }
    // Todo lo firmado en Prevención SST (RC, PTS, IRL, EPP…) va también, en su subcarpeta (2026-12-18, pedido de Enzo)
    const firmadosSst = await (await import('./papeles.js?v=8ba11047')).firmadosSst(ctx);
    for (const v of vinculos) {
      const est = estadoTrabajador(d, cliente.id, sitioId, v.persona_id);
      const carpeta = limpio(`${v.personas.apellido_paterno ?? ''} ${v.personas.nombres ?? ''} (${v.personas.rut ?? ''})`);
      leeme.push(`${d.m.nombreCompleto(v.personas)} (${v.personas.rut ?? 'sin RUT'}): ${est.texto}`);
      if (est.faltan.length) leeme.push(`  Faltan: ${est.faltan.map((t) => t.nombre).join(', ')}`);
      if (est.docs.some((x) => x.k === 'buk')) leeme.push(`  Van desde Buk: ${est.docs.filter((x) => x.k === 'buk').map((x) => x.t.nombre).join(', ')}`);
      for (const { t, doc, ruta } of est.docs) {
        if (t.fuente === 'sst' ? !ruta : doc?.estado !== 'entregado') continue;
        (t.fuente === 'sst' ? [ruta] : [doc.archivo, doc.archivo2]).filter(Boolean).forEach((ruta, i) => archivos.push({ carpeta, nombre: `${limpio(t.nombre)}${i ? ' (reverso)' : ''}`, ruta }));
      }
      const vistos = new Set(archivos.map((a) => a.ruta)); const nombres = new Set();
      const sst = (firmadosSst.get(v.persona_id) ?? []).filter((f) => !vistos.has(f.ruta) && vistos.add(f.ruta));
      for (const f of sst) {
        let n = limpio(`${f.fecha} ${f.titulo.replace(/\s·\s\d{2}-\d{2}-\d{4}$/, '')}`).replace(/\s+/g, ' ').slice(0, 110); let k = 2;
        while (nombres.has(n)) n = `${n.replace(/ \(\d+\)$/, '')} (${k++})`;
        nombres.add(n);
        archivos.push({ carpeta: `${carpeta}/Firmados Prevencion SST`, nombre: n, ruta: f.ruta });
      }
      if (sst.length) leeme.push(`  Firmados en Prevención SST: ${sst.length}`);
    }
    leeme.push('', 'Generado con ISgestión.');
    const urls = await urlsFirmadas(ctx.api, archivos.map((a) => a.ruta), 600);
    const partes = [];
    let zip = new Zip(); let tam = 0;
    const cerrar = async () => { zip.file('LEEME.txt', leeme.join('\r\n')); partes.push(await zip.generateAsync({ type: 'blob' })); zip = new Zip(); tam = 0; };
    for (const a of archivos) {
      const url = urls.get(a.ruta); if (!url) continue;
      let blob = await (await fetch(url)).blob();
      const ext = (a.ruta.match(/\.(\w+)$/)?.[1] ?? 'pdf').toLowerCase();
      if (/^(jpe?g|png|webp|heic|heif)$/.test(ext)) blob = await comprimirFoto(new File([blob], `x.${ext}`, { type: blob.type || 'image/jpeg' }), 1600);
      if (tam && tam + blob.size > MAX_PARTE) await cerrar();
      zip.file(`${a.carpeta}/${a.nombre}.${/^(jpe?g|png|webp|heic|heif)$/.test(ext) ? 'jpg' : ext}`, blob);
      tam += blob.size;
    }
    await cerrar();
    partes.forEach((p, i) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(p);
      a.download = `Acreditacion ${nombreCli} ${hoyISO()}${partes.length > 1 ? ` parte ${i + 1}` : ''}.zip`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    });
    avisar(`ZIP descargado${partes.length > 1 ? ` en ${partes.length} partes` : ''}: ${archivos.length} archivo${archivos.length === 1 ? '' : 's'}.`);
  } catch (err) { avisar(err.message, 'error'); } finally { b?.classList.remove('cargando'); if (b) b.disabled = false; }
}
