// Datos compartidos del Catálogo de equipamiento: categorías, marcas y productos de la empresa activa,
// fotos con URL firmada y la hoja de estilos del módulo.
import { el } from '../../core/ui/dom.js?v=084c9a1d';
import { icono } from '../../core/ui/iconos.js?v=084c9a1d';
import { urlsFirmadas, subirArchivo } from '../../core/adjuntos.js?v=084c9a1d';
import { comprimirFoto, esImagen } from '../../core/imagenes.js?v=084c9a1d';
import { resolverReglas, instalacion } from './costeo.js?v=084c9a1d';

export async function cargarCatalogo(ctx, { conEliminados = false } = {}) {
  const sinEliminar = (q) => (conEliminados ? q : q.is('deleted_at', null));
  const [cats, marcas, prods, tipos, stock] = await Promise.all([
    sinEliminar(ctx.api.from('cat_categorias').select('*').eq('empresa_id', ctx.empresa.id)).order('orden').order('nombre'),
    sinEliminar(ctx.api.from('cat_marcas').select('*').eq('empresa_id', ctx.empresa.id)).order('orden').order('nombre'),
    sinEliminar(ctx.api.from('cat_productos').select('*').eq('empresa_id', ctx.empresa.id)).order('orden').order('nombre'),
    cargarTipos(ctx),
    cargarCantidades(ctx),
  ]);
  for (const r of [cats, marcas, prods]) if (r.error) throw new Error(r.error.message);
  return {
    categorias: cats.data, marcas: marcas.data, productos: prods.data, tipos, stock,
    marcaDe: new Map(marcas.data.map((m) => [m.id, m])),
    categoriaDe: new Map(cats.data.map((c) => [c.id, c])),
    tipoDe: new Map(tipos.map((t) => [t.id, t])),
  };
}

// ---- Cantidades (Catálogo 011): salen de Inventario. Map producto → { cantidad (null = aún sin contar), minimo }
export async function cargarCantidades(ctx) {
  const { data, error } = await ctx.api.rpc('cat_stock', { p_empresa: ctx.empresa.id });
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((x) => [x.producto_id, { cantidad: x.cantidad == null ? null : Number(x.cantidad), minimo: Number(x.minimo) }]));
}

// ¿Hay? Con cantidades manda Inventario; sin contar, la marca a mano (igual que cat_web_datos en la base)
export function disponible(p, stock) {
  const cantidad = stock.get(p.id)?.cantidad ?? null;
  return { cantidad, hay: cantidad == null ? !!p.en_stock : cantidad > 0 };
}

// ---- Tipos de producto (Catálogo 006): qué es cada cosa, en palabras simples, para quien vende sin saber de equipamiento
export async function cargarTipos(ctx) {
  const { data, error } = await ctx.api.from('cat_tipos').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('orden').order('nombre');
  if (error) throw new Error(error.message);
  return data ?? [];
}

// Explicación de un tipo: qué es, a quién le conviene y (interno) qué preguntar y ojo con. abierto: parte desplegada
export function cajaTipo(t, { abierto = false, titulo = null } = {}) {
  if (!t) return null;
  const parte = (ic, rotulo, texto, clase = '') => (texto ? el('div', { class: `cat-tipo-parte ${clase}` },
    el('span', { class: 'cat-tipo-rotulo' }, icono(ic, { tam: 14 }), rotulo), el('p', {}, texto)) : null);
  return el('details', { class: 'cat-tipo-caja', open: abierto },
    el('summary', {}, icono('etiqueta', { tam: 16 }), el('span', {}, titulo ?? `Qué es: ${t.nombre}`),
      t.resumen ? el('small', { class: 'texto-suave' }, t.resumen) : null),
    el('div', { class: 'cat-tipo-cuerpo' },
      parte('documento', 'Qué es', t.que_es),
      parte('users', 'A quién le conviene', t.conviene),
      parte('chat', 'Qué preguntarle al cliente', t.preguntar, 'interno'),
      parte('alerta', 'Ojo con', t.ojo, 'interno')));
}

// Etiqueta corta con el tipo (en tarjetas y listas); el resumen va al pasar el mouse
export function chipTipo(t) {
  return t ? el('span', { class: 'cat-tipo-chip', title: t.resumen ?? t.nombre }, t.nombre) : null;
}

// URL firmadas de las fotos (Map ruta → url); sin permiso o sin archivo quedan fuera
export async function urlsFotos(ctx, rutas) {
  try { return await urlsFirmadas(ctx.api, [...new Set(rutas.filter(Boolean))], 3600); } catch { return new Map(); }
}

// Sube una foto (comprimida) a la carpeta del catálogo y devuelve su ruta
export async function subirFoto(ctx, archivo, tabla, registroId) {
  if (!esImagen(archivo)) throw new Error('Elige una imagen (JPG, PNG o WEBP).');
  const foto = archivo.type === 'image/png' ? archivo : await comprimirFoto(archivo, 1200);
  const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'catalogo', archivo: foto, tabla, registroId });
  return ruta;
}

// Productos agrupados por categoría y sección, en el orden del catálogo
export function agrupar(datos, productos) {
  return datos.categorias.map((c) => {
    const suyos = productos.filter((p) => p.categoria_id === c.id);
    const secciones = [];
    for (const p of suyos) {
      const nombre = p.seccion || '';
      let s = secciones.find((x) => x.nombre === nombre);
      if (!s) secciones.push((s = { nombre, productos: [] }));
      s.productos.push(p);
    }
    return { categoria: c, secciones, total: suyos.length };
  }).filter((g) => g.total);
}

export function cargarEstilos() {
  if (document.getElementById('catalogo-css')) return;
  document.head.append(el('link', { id: 'catalogo-css', rel: 'stylesheet', href: new URL('./catalogo.css?v=084c9a1d', import.meta.url).href }));
}

// ---- Fase 1 del catálogo web (002): versiones por camioneta, galería y costos

export const MARCAS_VEHICULO = ['Chevrolet', 'Ford', 'Great Wall', 'JAC', 'Jeep', 'Kia', 'Maxus', 'Mazda', 'Mitsubishi', 'Nissan', 'Peugeot', 'Ram', 'Renault', 'SsangYong', 'Subaru', 'Suzuki', 'Toyota', 'Volkswagen'];
export const CABINAS = ['Cabina doble', 'Cabina simple', 'Cabina extendida'];

// "2021 en adelante", "2019–2023", "2025"
export function anios(v) {
  if (v.anio_desde && v.anio_hasta) return v.anio_desde === v.anio_hasta ? String(v.anio_desde) : `${v.anio_desde}–${v.anio_hasta}`;
  if (v.anio_desde) return `${v.anio_desde} en adelante`;
  if (v.anio_hasta) return `hasta ${v.anio_hasta}`;
  return '';
}
export const nombreVersion = (v) => [v.vehiculo_marca, v.vehiculo_modelo, v.cabina, anios(v)].filter(Boolean).join(' ');

// Un producto con su galería, versiones y (con permiso aprobar) costos
export async function cargarProducto(ctx, id) {
  const conCostos = ctx.puede('catalogo', 'aprobar');
  const [p, fotos, versiones, costos] = await Promise.all([
    ctx.api.from('cat_productos').select('*').eq('id', id).eq('empresa_id', ctx.empresa.id).maybeSingle(),
    ctx.api.from('cat_fotos').select('*').eq('producto_id', id).is('deleted_at', null).order('orden').order('created_at'),
    ctx.api.from('cat_versiones').select('*').eq('producto_id', id).is('deleted_at', null).order('vehiculo_marca').order('vehiculo_modelo').order('anio_desde'),
    conCostos ? ctx.api.from('cat_costos').select('*').eq('producto_id', id) : Promise.resolve({ data: [] }),
  ]);
  for (const r of [p, fotos, versiones, costos]) if (r.error) throw new Error(r.error.message);
  if (!p.data || p.data.deleted_at) return null;
  const costoDe = new Map((costos.data ?? []).map((c) => [c.version_id ?? 'base', c]));
  return { producto: p.data, fotos: fotos.data, versiones: versiones.data, costoDe, conCostos };
}

// ---- Cotizador interno (005): precios de proveedores y reglas de envío, instalación y margen (solo con aprobar)
// El costo vigente de cada producto o versión lo copia la base en cat_costos: la app ya no escribe cat_costos.

// Todas las filas de una consulta (de a 1.000, el máximo que entrega la API por vez)
export async function todas(armar) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await armar().range(desde, desde + 999);
    if (error) throw new Error(error.message);
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

// Precios de proveedores (de un producto o de toda la empresa), reglas y proveedores de Clientes y proveedores
export async function cargarCosteo(ctx, { productoId = null } = {}) {
  const precios = () => {
    let q = ctx.api.from('cat_precios_compra').select('*').eq('empresa_id', ctx.empresa.id);
    if (productoId) q = q.eq('producto_id', productoId);
    return q.order('producto_id').order('costo_neto').order('id');
  };
  const [lista, reglas, terceros] = await Promise.all([
    todas(precios),
    ctx.api.from('cat_costeo').select('*').eq('empresa_id', ctx.empresa.id),
    ctx.puede('terceros', 'ver')
      ? ctx.api.from('terceros').select('id, razon_social, nombre_fantasia, contacto, telefono').eq('empresa_id', ctx.empresa.id).contains('tipo', ['proveedor']).is('deleted_at', null).order('razon_social')
      : Promise.resolve({ data: [] }),
  ]);
  if (reglas.error) throw new Error(reglas.error.message);
  const general = reglas.data.find((r) => !r.categoria_id && !r.producto_id) ?? null;
  const deCategoria = new Map(reglas.data.filter((r) => r.categoria_id).map((r) => [r.categoria_id, r]));
  const deProducto = new Map(reglas.data.filter((r) => r.producto_id).map((r) => [r.producto_id, r]));
  // Precios por producto|versión ('base' = todo el producto), del más barato al más caro
  const preciosDe = new Map();
  for (const x of lista) {
    const k = `${x.producto_id}|${x.version_id ?? 'base'}`;
    if (!preciosDe.has(k)) preciosDe.set(k, []);
    preciosDe.get(k).push(x);
  }
  const proveedores = (terceros.data ?? []).map((t) => ({ id: t.id, nombre: t.nombre_fantasia?.trim() || t.razon_social, contacto: t.contacto ?? '', telefono: t.telefono ?? '' }));
  return { precios: lista, preciosDe, general, deCategoria, deProducto, proveedores };
}

// Datos de proveedores de un producto o de una versión (la versión sin datos propios usa los del producto)
export function preciosPara(costeo, productoId, versionId = null) {
  const propios = costeo.preciosDe.get(`${productoId}|${versionId ?? 'base'}`) ?? [];
  if (propios.length || !versionId) return { lista: propios, delProducto: false };
  return { lista: costeo.preciosDe.get(`${productoId}|base`) ?? [], delProducto: true };
}

// Guarda una regla (general: sin categoría ni producto). Con todo vacío la borra.
export async function guardarRegla(ctx, { categoriaId = null, productoId = null, actual = null }, cambios) {
  const fila = { ...(actual ?? {}), ...cambios };
  const vacia = ['envio', 'inst_modo', 'inst_horas', 'valor_hora', 'insumos', 'inst_fijo', 'margen', 'nota'].every((c) => fila[c] == null || fila[c] === '');
  if (actual?.id && vacia) {
    const { error } = await ctx.api.from('cat_costeo').delete().eq('id', actual.id);
    if (error) throw new Error(error.message);
    return null;
  }
  if (actual?.id) {
    const { data, error } = await ctx.api.from('cat_costeo').update(cambios).eq('id', actual.id).select('*').single();
    if (error) throw new Error(error.message);
    return data;
  }
  if (vacia) return null;
  const { data, error } = await ctx.api.from('cat_costeo')
    .insert({ ...cambios, empresa_id: ctx.empresa.id, categoria_id: categoriaId, producto_id: productoId }).select('*').single();
  if (error) throw new Error(error.message);
  return data;
}

// Para Cotizaciones (botón Costo de una línea): el producto o la camioneta del catálogo que calza con la descripción
// ("Nombre" o "Nombre · Kia Tasman Cabina doble 2025 en adelante", como las sugiere Cotizaciones), sus precios de
// proveedores y las reglas de envío, instalación y margen. Solo con catalogo.aprobar; null si no calza.
export async function costeoParaLinea(ctx, descripcion) {
  const texto = (descripcion ?? '').trim();
  if (!texto || !ctx.puede('catalogo', 'aprobar')) return null;
  const partes = texto.split(' · ');
  // El nombre del producto puede llevar " · ": se prueba desde el más largo
  const candidatos = partes.map((_, i) => partes.slice(0, i + 1).join(' · ')).reverse();
  const { data: prods, error } = await ctx.api.from('cat_productos').select('id, nombre, precio, categoria_id')
    .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).in('nombre', candidatos);
  if (error || !prods?.length) return null;
  const p = candidatos.map((c) => prods.find((x) => x.nombre === c)).find(Boolean);
  const resto = texto.slice(p.nombre.length).replace(/^ · /, '');
  let version = null;
  if (resto) {
    const { data: vs } = await ctx.api.from('cat_versiones').select('*').eq('producto_id', p.id).is('deleted_at', null);
    version = (vs ?? []).find((v) => nombreVersion(v) === resto) ?? null;
    if (!version) return null;
  }
  const costeo = await cargarCosteo(ctx, { productoId: p.id });
  const { lista, delProducto } = preciosPara(costeo, p.id, version?.id ?? null);
  const reglas = resolverReglas({ general: costeo.general, categoria: costeo.deCategoria.get(p.categoria_id) ?? null, producto: costeo.deProducto.get(p.id) ?? null });
  return { producto: p, version, precios: lista, delProducto, reglas, instalacion: instalacion(reglas), precio: version?.precio ?? p.precio };
}

// Margen sobre el precio neto: "$ 120.000 (24 %)"
export function margen(precio, costo) {
  if (precio == null || costo == null) return null;
  const m = Number(precio) - Number(costo);
  return { monto: m, pct: Number(precio) ? Math.round((m / Number(precio)) * 100) : null };
}

// Llama a la función del servidor que lee otra página o copia sus fotos
export async function traerDesdeEnlace(ctx, cuerpo) {
  const { data, error } = await ctx.api.functions.invoke('catalogo-traer', { body: { empresa_id: ctx.empresa.id, ...cuerpo } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context?.json())?.error ?? msg; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Carrusel a pantalla completa (vista previa de cómo se verá en la web): flechas, miniaturas, teclado y deslizar
export function abrirCarrusel(fotos, inicio = 0) {
  if (!fotos.length) return;
  let i = inicio;
  const img = el('img', { class: 'car-img', alt: '' });
  const contador = el('span', { class: 'car-contador' });
  const minis = el('div', { class: 'car-minis' }, fotos.map((f, k) => el('button', { type: 'button', class: 'car-mini', 'aria-label': `Foto ${k + 1}`, onclick: () => ir(k) }, el('img', { src: f.url, alt: '' }))));
  const ir = (k) => {
    i = (k + fotos.length) % fotos.length;
    img.src = fotos[i].url; contador.textContent = `${i + 1} / ${fotos.length}`;
    [...minis.children].forEach((b, n) => b.classList.toggle('activa', n === i));
    minis.children[i]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const cerrar = () => { document.removeEventListener('keydown', teclas); caja.close(); caja.remove(); };
  const teclas = (ev) => { if (ev.key === 'ArrowLeft') ir(i - 1); if (ev.key === 'ArrowRight') ir(i + 1); };
  const flecha = (d, ic, t) => el('button', { type: 'button', class: `car-flecha car-${d}`, 'aria-label': t, onclick: () => ir(i + (d === 'izq' ? -1 : 1)) }, icono(ic, { tam: 26 }));
  const escena = el('div', { class: 'car-escena' }, img, fotos.length > 1 ? flecha('izq', 'volver', 'Anterior') : null, fotos.length > 1 ? flecha('der', 'derecha', 'Siguiente') : null);
  let x0 = null;
  escena.addEventListener('touchstart', (ev) => { x0 = ev.touches[0].clientX; }, { passive: true });
  escena.addEventListener('touchend', (ev) => { if (x0 == null) return; const dx = ev.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) ir(i + (dx < 0 ? 1 : -1)); x0 = null; });
  const caja = el('dialog', { class: 'car-dialogo', 'aria-label': 'Fotos' },
    el('div', { class: 'car-barra' }, contador, el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    escena, fotos.length > 1 ? minis : null);
  caja.addEventListener('cancel', (ev) => { ev.preventDefault(); cerrar(); });
  caja.addEventListener('click', (ev) => { if (ev.target === caja) cerrar(); });
  document.addEventListener('keydown', teclas);
  document.body.append(caja); caja.showModal(); ir(i);
}
