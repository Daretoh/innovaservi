// Revisión de lo cotizado contra el catálogo (Catálogo 1.4, sin migración): reconoce el producto de cada línea
// de una cotización, calcula cuánto costaba (lo anotado en la línea o, si no hay, el costo del catálogo con envío
// e instalación), cuánto dejó y qué le faltó. Lo usan la pestaña Revisión de cotizaciones y el semáforo del editor
// de Cotizaciones. Solo lectura: no escribe nada.
import { costearOferta } from './costeo.js?v=7092fa90';
import { cargarCatalogo, cargarCosteo, preciosPara, todas } from './datos.js?v=7092fa90';
import { reglasDe } from './precios-ui.js?v=7092fa90';

// ---------------------------------------------------------------- Reconocer el producto de un texto
const RELLENO = new Set(('de la el los las del para con sin y en un una por al su sus pick up pickup cabina doble simple extendida '
  + 'instalacion incluida incluye instalado modelo kit color negro negra marca nuevo nueva nuevos').split(' '));
export const normalizar = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const palabras = (s) => new Set(normalizar(s).split(' ').filter((w) => w.length > 2 && !RELLENO.has(w)));

// Índice del catálogo: cada producto (y cada camioneta con precios propios) con su costo calculado hoy.
// cat = cargarCatalogo, costeo = cargarCosteo, versiones = cat_versiones de la empresa.
export function armarIndice(cat, costeo, versiones) {
  const versionesDe = new Map();
  for (const v of versiones) { if (!versionesDe.has(v.producto_id)) versionesDe.set(v.producto_id, []); versionesDe.get(v.producto_id).push(v); }
  const productos = cat.productos.map((p) => {
    const marca = cat.marcaDe.get(p.marca_id)?.nombre ?? '';
    const reglas = reglasDe(costeo, p);
    const calcDe = (v) => {
      const { lista } = preciosPara(costeo, p.id, v?.id ?? null);
      const vigente = lista.find((x) => x.vigente) ?? null;
      return vigente ? costearOferta(vigente, reglas, v ? (v.precio ?? p.precio) : p.precio) : null;
    };
    const vs = (versionesDe.get(p.id) ?? []).map((v) => ({ v, claves: palabras(`${v.vehiculo_marca ?? ''} ${v.vehiculo_modelo ?? ''}`), calc: calcDe(v) }));
    // La marca no cuenta para reconocer ("Pisos calce perfecto Bultech" = pisos calce perfecto); solo desempata
    const deMarca = palabras(marca);
    const claves = new Set([...palabras(p.nombre)].filter((w) => !deMarca.has(w)));
    return { p, claves: claves.size ? claves : palabras(p.nombre), conMarca: palabras(`${p.nombre} ${marca}`), calc: calcDe(null), vs };
  });
  return { productos, objetivo: costeo.general?.margen != null ? Number(costeo.general.margen) : null };
}

// Mejor producto para una descripción (y el título del vehículo, para elegir la camioneta).
// Pide que coincidan al menos 2 palabras del nombre y 60 % de ellas (o la única, si es larga y está al principio).
// Trabajos del taller (pintura, PPF, cerámico, instalación o envío sueltos…): no son un producto del catálogo
const ES_SERVICIO = /^\s*(instalaci|env[ií]o|mano de obra|mmo|servicio|cambio|mantenci)|\b(d ?& ?p|d ?y ?p|pintura|pintar|desabollad|pulido|restauraci|detallado|reparaci|difuminad|ppf|cer[aá]mic|lavado|tratamiento|recubrimiento|cuadratura)/i;
export function reconocer(indice, descripcion, vehiculo = '') {
  if (!indice || ES_SERVICIO.test(descripcion ?? '')) return null;
  const texto = palabras(descripcion);
  if (!texto.size) return null;
  const inicio = new Set(normalizar(descripcion).split(' ').slice(0, 3));
  let mejor = null; let puntaje = 0;
  for (const x of indice.productos) {
    let n = 0;
    for (const w of x.claves) if (texto.has(w)) n++;
    const extra = [...x.conMarca].filter((w) => !x.claves.has(w) && texto.has(w)).length;   // la marca ayuda a desempatar
    const ok = x.claves.size === 1 ? n === 1 && [...x.claves][0].length >= 5 && inicio.has([...x.claves][0]) : n >= 2 && n / x.claves.size >= 0.6;
    const s = n / Math.max(2, x.claves.size) + extra * 0.05;
    if (ok && s > puntaje) { puntaje = s; mejor = x; }
  }
  if (!mejor) return null;
  const dudoso = mejor.claves.size === 1;   // por una sola palabra: la pantalla pregunta "¿es este?"
  // Camioneta: la que nombra la descripción o el vehículo del grupo; si no, el producto o la más barata (estimado)
  const donde = palabras(`${descripcion} ${vehiculo}`);
  const conCalc = mejor.vs.filter((y) => y.calc);
  const camioneta = conCalc.find((y) => y.claves.size && [...y.claves].every((w) => donde.has(w)))
    ?? conCalc.find((y) => [...y.claves].some((w) => w.length > 3 && donde.has(w)));
  if (camioneta) return { p: mejor.p, v: camioneta.v, calc: camioneta.calc, estimado: false, dudoso };
  if (mejor.calc) return { p: mejor.p, v: null, calc: mejor.calc, estimado: false, dudoso };
  const barata = conCalc.sort((a, b) => a.calc.costo - b.calc.costo)[0];
  return { p: mejor.p, v: barata?.v ?? null, calc: barata?.calc ?? null, estimado: !!barata, dudoso };
}

// ---------------------------------------------------------------- Revisar una línea
const ES_ENVIO = /env[ií]o|flete|despacho|traslado|transporte/i;
const ES_INST = /instal|mano de obra|mmo|\bmo\b/i;
export const FALTAS = {
  perdida: ['Pierde plata', 'chip-venc'],
  bajo: ['Ganancia bajo el objetivo', 'chip-prox'],
  descuento: ['El descuento la dejó bajo el objetivo', 'chip-prox'],
  sin_costo: ['Sin costo anotado', 'chip-pend'],
  sin_catalogo: ['Sin costo en el catálogo', 'chip-na'],
  sin_envio: ['Faltó el envío', 'chip-pend'],
  sin_inst: ['Faltó la instalación', 'chip-pend'],
  costo_subio: ['El costo de hoy es mayor', 'chip-pend'],
  compartido: ['Costo mayor que la venta', 'chip-na'],
};

// l: cot_lineas (precio, cantidad, desc_pct, costos), match: reconocer(), objetivo: margen general (%)
export function revisarLinea(l, match, objetivoGeneral = null) {
  const cant = Number(l.cantidad || 0) || 1;
  const bruto = Math.round(cant * Number(l.precio || 0));
  const venta = Math.round(bruto * (1 - Number(l.desc_pct || 0) / 100));
  const costos = Array.isArray(l.costos) ? l.costos : [];
  const anotado = costos.reduce((s, c) => s + Number(c.monto || 0), 0);
  const calc = match?.calc ?? null;
  const delCatalogo = calc ? Math.round(calc.costo * cant) : null;
  const costo = anotado > 0 ? anotado : delCatalogo;
  const fuente = anotado > 0 ? 'anotado' : delCatalogo != null ? 'catalogo' : null;
  const objetivo = calc?.margen ?? objetivoGeneral;
  const pct = (v, c) => (v > 0 && c != null ? ((v - c) / v) * 100 : null);
  const margen = pct(venta, costo);
  const debio = calc?.sugeridoNeto != null ? Math.round(calc.sugeridoNeto * cant) : (costo != null && objetivo != null && objetivo < 100 ? Math.ceil(costo * 100 / (100 - objetivo)) : null);
  const faltas = [];
  if (costo == null) faltas.push(match ? 'sin_catalogo' : 'sin_costo');
  else {
    if (margen != null && margen < 0) faltas.push(anotado > venta * 1.5 ? 'compartido' : 'perdida');
    else if (objetivo != null && margen != null && margen < objetivo - 0.05) {
      const antes = pct(bruto, costo);
      faltas.push(Number(l.desc_pct) > 0 && antes != null && antes >= objetivo - 0.05 ? 'descuento' : 'bajo');
    }
    if (anotado === 0 && match) faltas.push('sin_costo');
    if (anotado > 0 && calc) {
      const tipos = costos.map((c) => `${c.tipo ?? ''} ${c.desc ?? c.descripcion ?? ''}`);
      if (calc.envio > 0 && !tipos.some((t) => /flete/.test(t) || ES_ENVIO.test(t))) faltas.push('sin_envio');
      if (calc.inst.monto > 0 && !tipos.some((t) => /instalacion|trabajo/.test(t) || ES_INST.test(t)) && !ES_INST.test(l.descripcion ?? '')) faltas.push('sin_inst');
      if (delCatalogo > anotado * 1.1) faltas.push('costo_subio');
    }
  }
  return { venta, bruto, anotado, delCatalogo, costo, fuente, margen, objetivo, debio, falta: debio != null && venta < debio && !faltas.includes('compartido') ? debio - venta : 0, faltas, match };
}

// Índice listo para usar (el editor de Cotizaciones lo pide una vez). Sin permiso de costos devuelve null.
export async function cargarIndice(ctx) {
  if (!ctx.puede('catalogo', 'aprobar')) return null;
  const [cat, costeo, versiones] = await Promise.all([
    cargarCatalogo(ctx), cargarCosteo(ctx),
    todas(() => ctx.api.from('cat_versiones').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('producto_id').order('id')),
  ]);
  return armarIndice(cat, costeo, versiones);
}
