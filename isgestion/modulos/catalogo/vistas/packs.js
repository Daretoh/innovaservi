// Packs (Catálogo 008): productos del catálogo agrupados ("Tapa", "Pisos", "Organizador") con un descuento. Los productos
// de un mismo grupo son alternativas: el cliente elige una por grupo. El precio de cada parte sale del producto y de su
// versión para la camioneta (el pack no guarda precios): aquí se muestra "desde" la suma de lo más barato de cada grupo.
// Con crear se arman packs; con editar se cambian y se agregan o quitan productos; eliminar pide eliminar.
// Ruta: #/catalogo.packs
import { el } from '../../../core/ui/dom.js?v=7092fa90';
import { icono } from '../../../core/ui/iconos.js?v=7092fa90';
import { boton } from '../../../core/ui/tabla.js?v=7092fa90';
import { abrirFormulario } from '../../../core/ui/modal.js?v=7092fa90';
import { avisar } from '../../../core/ui/aviso.js?v=7092fa90';
import { dinero } from '../../../core/ui/formato.js?v=7092fa90';
import { cargarCatalogo, cargarEstilos, chipTipo } from '../datos.js?v=7092fa90';

export default async function vista(ctx) {
  cargarEstilos();
  const [datos, packs, items, versiones] = await Promise.all([
    cargarCatalogo(ctx),
    ctx.api.from('cat_packs').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('orden').order('nombre'),
    ctx.api.from('cat_pack_items').select('*').eq('empresa_id', ctx.empresa.id).order('orden'),
    ctx.api.from('cat_versiones').select('producto_id, precio').eq('empresa_id', ctx.empresa.id).eq('activo', true).is('deleted_at', null),
  ]);
  for (const r of [packs, items, versiones]) if (r.error) throw new Error(r.error.message);
  const prod = new Map(datos.productos.map((p) => [p.id, p]));
  // Precio más bajo y más alto de cada producto (sus versiones por camioneta o el del producto)
  const rango = new Map();
  for (const p of datos.productos) if (p.precio > 0) rango.set(p.id, [p.precio, p.precio]);
  for (const v of versiones.data) {
    if (!(v.precio > 0)) continue;
    const r = rango.get(v.producto_id);
    rango.set(v.producto_id, r ? [Math.min(r[0], v.precio), Math.max(r[1], v.precio)] : [v.precio, v.precio]);
  }
  const partes = (k) => items.data.filter((i) => i.pack_id === k.id && prod.get(i.producto_id));

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Packs'),
      ctx.puede('catalogo', 'crear') ? boton('Nuevo pack', { icono: 'mas', tipo: 'primario', onclick: () => editar(ctx, null) }) : null),
    el('p', { class: 'texto-suave' }, 'Productos que se venden juntos con descuento. En cada grupo el cliente elige una opción (por ejemplo, qué tapa); la tienda muestra solo las que le quedan a su camioneta y calcula el total.'),
    packs.data.length
      ? el('div', { class: 'cat-packs' }, ...packs.data.map((k) => tarjeta(ctx, k, partes(k), prod, rango, datos)))
      : el('p', { class: 'texto-suave' }, 'Aún no hay packs. Crea el primero con "Nuevo pack".'));
}

function tarjeta(ctx, k, ps, prod, rango, datos) {
  const grupos = [...new Set(ps.map((i) => i.grupo))];
  const editable = ctx.puede('catalogo', 'editar');
  // "Desde": lo más barato de cada grupo, con el descuento
  const minimos = grupos.map((g) => Math.min(...ps.filter((i) => i.grupo === g).map((i) => rango.get(i.producto_id)?.[0] ?? Infinity)));
  const completo = minimos.every((m) => Number.isFinite(m));
  const suma = minimos.filter(Number.isFinite).reduce((a, b) => a + b, 0);
  const conDesc = Math.round(suma * (1 - Number(k.descuento_pct) / 100));
  return el('article', { class: `tarjeta cat-pack ${k.activo ? '' : 'inactivo'}` },
    el('header', { class: 'cat-guia-cab' },
      el('div', {},
        el('h2', {}, k.nombre, ' ', Number(k.descuento_pct) ? el('span', { class: 'chip cat-pack-dcto' }, `${Number(k.descuento_pct)} % dcto.`) : null,
          !k.activo ? el('span', { class: 'chip' }, 'Inactivo') : !k.publicar_web ? el('span', { class: 'chip' }, 'No sale en la web') : null),
        k.resumen ? el('p', { class: 'cat-guia-resumen' }, k.resumen) : null),
      editable ? el('button', { type: 'button', class: 'boton-icono', title: 'Editar', 'aria-label': `Editar ${k.nombre}`, onclick: () => editar(ctx, k) }, icono('editar', { tam: 16 })) : null),
    grupos.length ? el('div', { class: 'cat-pack-grupos' }, ...grupos.map((g) => el('div', { class: 'cat-pack-grupo' },
      el('span', { class: 'cat-tipo-rotulo' }, g, ps.filter((i) => i.grupo === g).length > 1 ? ' · elige uno' : ''),
      el('ul', {}, ...ps.filter((i) => i.grupo === g).map((i) => {
        const p = prod.get(i.producto_id), r = rango.get(i.producto_id);
        return el('li', {},
          el('a', { href: ctx.ruta('catalogo.producto', { id: p.id }) }, p.nombre), ' ', chipTipo(datos.tipoDe.get(p.tipo_id)),
          el('span', { class: 'texto-suave texto-chico' }, r ? (r[0] === r[1] ? dinero(r[0]) : `${dinero(r[0])} a ${dinero(r[1])}`) : 'sin precio', !p.activo ? ' · inactivo' : ''),
          editable ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar del pack', 'aria-label': `Quitar ${p.nombre}`, onclick: () => quitar(ctx, i, p) }, icono('cerrar', { tam: 14 })) : null);
      }))))) : el('p', { class: 'texto-suave' }, 'Sin productos todavía.'),
    el('footer', { class: 'cat-pack-pie' },
      suma ? el('span', {}, 'Desde ', el('strong', {}, dinero(conDesc)), ' + IVA',
        Number(k.descuento_pct) ? el('span', { class: 'texto-suave texto-chico' }, ` (sin descuento ${dinero(suma)})`) : null,
        !completo ? el('span', { class: 'texto-suave texto-chico' }, ' · hay grupos sin precio') : null) : el('span', { class: 'texto-suave' }, 'Sin precios'),
      editable ? boton('Agregar producto', { icono: 'mas', onclick: () => agregar(ctx, k, grupos, datos) }) : null));
}

function editar(ctx, k) {
  abrirFormulario({
    titulo: k ? `Editar: ${k.nombre}` : 'Nuevo pack',
    campos: [
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: k?.nombre ?? '', ayuda: 'Ej.: Batea completa, Campo y rescate.' },
      { id: 'resumen', etiqueta: 'En una línea', tipo: 'textarea', filas: 2, valor: k?.resumen ?? '', ayuda: 'Se ve en la tarjeta de la tienda.' },
      { id: 'descripcion', etiqueta: 'Descripción', tipo: 'textarea', filas: 4, valor: k?.descripcion ?? '' },
      { id: 'descuento_pct', etiqueta: 'Descuento del pack (%)', tipo: 'number', valor: k?.descuento_pct ?? 5, ayuda: 'De 0 a 30 %. Se descuenta de la suma de lo que elige el cliente.' },
      { id: 'activo', etiqueta: 'Activo', opciones: [['si', 'Sí'], ['no', 'No']], valor: k && !k.activo ? 'no' : 'si' },
      { id: 'publicar_web', etiqueta: 'Publicar en la web', opciones: [['si', 'Sí'], ['no', 'No']], valor: k && !k.publicar_web ? 'no' : 'si' },
      { id: 'orden', etiqueta: 'Orden', tipo: 'number', valor: k?.orden ?? '' },
    ],
    alGuardar: async (v) => {
      const d = Number(v.descuento_pct);
      if (!(d >= 0 && d <= 30)) throw new Error('El descuento va de 0 a 30 %.');
      const fila = {
        nombre: v.nombre.trim(), resumen: v.resumen.trim() || null, descripcion: v.descripcion.trim() || null,
        descuento_pct: Math.round(d * 10) / 10, activo: v.activo === 'si', publicar_web: v.publicar_web === 'si',
        orden: v.orden === '' ? 0 : Math.round(Number(v.orden) || 0),
      };
      const { error } = k
        ? await ctx.api.from('cat_packs').update(fila).eq('id', k.id)
        : await ctx.api.from('cat_packs').insert({ ...fila, empresa_id: ctx.empresa.id });
      if (error) throw new Error(/duplicate/.test(error.message) ? 'Ya hay un pack con ese nombre.' : error.message);
      avisar(k ? 'Pack guardado.' : 'Pack creado. Ahora agrégale productos.');
      ctx.refrescar();
    },
  });
  if (k && ctx.puede('catalogo', 'eliminar')) {
    const dialogo = [...document.querySelectorAll('dialog.modal')].pop();
    dialogo?.querySelector('.modal-pie')?.prepend(boton('Eliminar', { icono: 'basura', class: 'boton boton-secundario cat-eliminar', onclick: () => {
      dialogo.close(); dialogo.remove();
      abrirFormulario({
        titulo: 'Eliminar pack', mensaje: `"${k.nombre}" deja de existir (los productos no se tocan).`, campos: [], textoGuardar: 'Eliminar',
        alGuardar: async () => {
          const { error } = await ctx.api.from('cat_packs').update({ deleted_at: new Date().toISOString() }).eq('id', k.id);
          if (error) throw new Error(error.message);
          avisar('Pack eliminado.'); ctx.refrescar();
        },
      });
    } }));
  }
}

function agregar(ctx, k, grupos, datos) {
  const activos = datos.productos.filter((p) => p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  abrirFormulario({
    titulo: `Agregar a ${k.nombre}`,
    campos: [
      { id: 'producto_id', etiqueta: 'Producto', requerido: true, opciones: [['', 'Elige un producto'], ...activos.map((p) => [p.id, p.nombre])], valor: '' },
      { id: 'grupo', etiqueta: 'Grupo', requerido: true, valor: grupos[0] ?? '', sugerencias: grupos,
        ayuda: 'Los productos de un mismo grupo son alternativas: el cliente elige uno. Ej.: Tapa, Pisos, Organizador.' },
    ],
    alGuardar: async (v) => {
      const { error } = await ctx.api.from('cat_pack_items').insert({
        empresa_id: ctx.empresa.id, pack_id: k.id, producto_id: v.producto_id, grupo: v.grupo.trim(), orden: Date.now() % 100000,
      });
      if (error) throw new Error(/duplicate|unique/.test(error.message) ? 'Ese producto ya está en el pack.' : error.message);
      avisar('Producto agregado.'); ctx.refrescar();
    },
  });
}

function quitar(ctx, i, p) {
  abrirFormulario({
    titulo: 'Quitar del pack', mensaje: `"${p.nombre}" sale de este pack (el producto no se toca).`, campos: [], textoGuardar: 'Quitar',
    alGuardar: async () => {
      const { error } = await ctx.api.from('cat_pack_items').delete().eq('id', i.id);
      if (error) throw new Error(error.message);
      avisar('Producto quitado.'); ctx.refrescar();
    },
  });
}
