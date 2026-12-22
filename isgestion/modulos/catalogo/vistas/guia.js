// Guía para vender (Catálogo 006): cada tipo de producto explicado en palabras simples para quien atiende al cliente
// sin saber de equipamiento: qué es, a quién le conviene, qué preguntarle al cliente y ojo con. Con crear y editar se
// escriben y corrigen; "Ver productos" abre el catálogo filtrado por ese tipo. La tienda web muestra solo lo público.
// Ruta: #/catalogo.guia
import { el } from '../../../core/ui/dom.js?v=53b87a42';
import { icono } from '../../../core/ui/iconos.js?v=53b87a42';
import { boton } from '../../../core/ui/tabla.js?v=53b87a42';
import { abrirFormulario } from '../../../core/ui/modal.js?v=53b87a42';
import { avisar } from '../../../core/ui/aviso.js?v=53b87a42';
import { cargarCatalogo, cargarEstilos } from '../datos.js?v=53b87a42';

let buscar = '';   // se mantiene al refrescar

export default async function vista(ctx) {
  cargarEstilos();
  const datos = await cargarCatalogo(ctx);
  const cuantos = (t) => datos.productos.filter((p) => p.tipo_id === t.id && p.activo).length;
  const sinTipo = datos.productos.filter((p) => p.activo && !p.tipo_id).length;
  const sinTilde = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const lista = el('div', { class: 'cat-guia' });
  const pintar = () => {
    const q = sinTilde(buscar.trim());
    const ts = datos.tipos.filter((t) => !q || q.split(/\s+/).every((w) => sinTilde([t.nombre, t.resumen, t.que_es, t.conviene, t.preguntar, t.ojo].join(' ')).includes(w)));
    lista.replaceChildren(...(ts.length ? ts.map((t) => tarjeta(ctx, t, cuantos(t)))
      : [el('p', { class: 'texto-suave' }, datos.tipos.length ? 'Ningún tipo con esa búsqueda.' : 'Aún no hay tipos. Crea el primero con "Nuevo tipo".')]));
  };
  const buscador = el('input', { type: 'search', class: 'campo', placeholder: 'Buscar: retráctil, barro, escalón…', 'aria-label': 'Buscar en la guía', value: buscar });
  buscador.addEventListener('input', () => { buscar = buscador.value; pintar(); });
  pintar();

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Guía para vender'),
      ctx.puede('catalogo', 'crear') ? boton('Nuevo tipo', { icono: 'mas', tipo: 'primario', onclick: () => editar(ctx, null) }) : null),
    el('p', { class: 'texto-suave' }, 'Qué es cada producto, explicado simple, para atender a un cliente sin saber de equipamiento. "Qué preguntarle al cliente" y "Ojo con" son solo internos; la tienda web muestra el resto.'),
    el('div', { class: 'listado-acciones cat-filtros' }, el('label', { class: 'buscador' }, icono('buscar', { tam: 16 }), buscador),
      sinTipo ? el('a', { class: 'texto-suave texto-chico', href: ctx.ruta('catalogo.productos', { tipo: 'sin' }) }, `${sinTipo} productos activos sin tipo`) : null),
    lista);
}

function tarjeta(ctx, t, n) {
  const parte = (ic, rotulo, texto, clase = '') => (texto ? el('div', { class: `cat-tipo-parte ${clase}` },
    el('span', { class: 'cat-tipo-rotulo' }, icono(ic, { tam: 14 }), rotulo), el('p', {}, texto)) : null);
  return el('article', { class: 'tarjeta cat-guia-tipo' },
    el('header', { class: 'cat-guia-cab' },
      el('div', {}, el('h2', {}, t.nombre), t.resumen ? el('p', { class: 'cat-guia-resumen' }, t.resumen) : null),
      ctx.puede('catalogo', 'editar') ? el('button', { type: 'button', class: 'boton-icono', title: 'Editar', 'aria-label': `Editar ${t.nombre}`, onclick: () => editar(ctx, t) }, icono('editar', { tam: 16 })) : null),
    el('div', { class: 'cat-tipo-cuerpo' },
      parte('documento', 'Qué es', t.que_es),
      parte('users', 'A quién le conviene', t.conviene),
      parte('chat', 'Qué preguntarle al cliente', t.preguntar, 'interno'),
      parte('alerta', 'Ojo con', t.ojo, 'interno')),
    el('a', { class: 'cat-guia-ver', href: ctx.ruta('catalogo.productos', { tipo: t.id }) }, icono('etiqueta', { tam: 14 }), n ? `Ver ${n} ${n === 1 ? 'producto' : 'productos'}` : 'Sin productos activos'));
}

function editar(ctx, t) {
  abrirFormulario({
    titulo: t ? `Editar: ${t.nombre}` : 'Nuevo tipo',
    campos: [
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: t?.nombre ?? '', ayuda: 'Ej.: Tapa retráctil, Pisadera eléctrica.' },
      { id: 'resumen', etiqueta: 'En una línea', tipo: 'textarea', filas: 2, valor: t?.resumen ?? '', ayuda: 'Se ve en la tarjeta y en la tienda web.' },
      { id: 'que_es', etiqueta: 'Qué es y cómo funciona', tipo: 'textarea', filas: 4, valor: t?.que_es ?? '' },
      { id: 'conviene', etiqueta: 'A quién le conviene', tipo: 'textarea', filas: 3, valor: t?.conviene ?? '' },
      { id: 'preguntar', etiqueta: 'Qué preguntarle al cliente (interno)', tipo: 'textarea', filas: 3, valor: t?.preguntar ?? '' },
      { id: 'ojo', etiqueta: 'Ojo con (interno)', tipo: 'textarea', filas: 3, valor: t?.ojo ?? '' },
      { id: 'orden', etiqueta: 'Orden', tipo: 'number', valor: t?.orden ?? '' },
    ],
    alGuardar: async (v) => {
      const fila = {
        nombre: v.nombre.trim(), resumen: v.resumen.trim() || null, que_es: v.que_es.trim() || null, conviene: v.conviene.trim() || null,
        preguntar: v.preguntar.trim() || null, ojo: v.ojo.trim() || null, orden: v.orden === '' ? 0 : Math.round(Number(v.orden) || 0),
      };
      const { error } = t
        ? await ctx.api.from('cat_tipos').update(fila).eq('id', t.id)
        : await ctx.api.from('cat_tipos').insert({ ...fila, empresa_id: ctx.empresa.id });
      if (error) throw new Error(/duplicate/.test(error.message) ? 'Ya hay un tipo con ese nombre.' : error.message);
      avisar(t ? 'Tipo guardado.' : 'Tipo creado.');
      ctx.refrescar();
    },
  });
  if (t && ctx.puede('catalogo', 'eliminar')) {
    const dialogo = [...document.querySelectorAll('dialog.modal')].pop();
    dialogo?.querySelector('.modal-pie')?.prepend(boton('Eliminar', { icono: 'basura', class: 'boton boton-secundario cat-eliminar', onclick: () => {
      dialogo.close(); dialogo.remove();
      abrirFormulario({
        titulo: 'Eliminar tipo', mensaje: `"${t.nombre}" deja de existir y sus productos quedan sin tipo.`, campos: [], textoGuardar: 'Eliminar',
        alGuardar: async () => {
          const { error } = await ctx.api.from('cat_tipos').update({ deleted_at: new Date().toISOString() }).eq('id', t.id);
          if (error) throw new Error(error.message);
          avisar('Tipo eliminado.'); ctx.refrescar();
        },
      });
    } }));
  }
}
