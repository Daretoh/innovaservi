// Vender un producto en la orden (Taller 023): queda como una línea más de Servicios, con su precio, y sale del almacén de
// venta. La base descuenta el stock al agregarla y lo devuelve al quitarla; no hace falta permiso de Inventario.
import { abrirFormulario } from '../../core/ui/modal.js?v=38615376';
import { avisar } from '../../core/ui/aviso.js?v=38615376';
import { dinero } from '../../core/ui/formato.js?v=38615376';
import { el } from '../../core/ui/dom.js?v=38615376';
import { boton } from '../../core/ui/tabla.js?v=38615376';
import { IVA } from './datos.js?v=38615376';

// Productos en venta con su cantidad; vacío si la empresa no tiene Inventario o nada en venta
export async function cargarProductosVenta(ctx) {
  const { data, error } = await ctx.api.rpc('tal_productos_venta', { p_empresa: ctx.empresa.id });
  return error ? [] : (data ?? []).map((p) => ({ ...p, cantidad: Number(p.cantidad) }));
}

// El precio de Inventario es el que paga el público (con IVA). Con factura la orden suma el IVA aparte, así que va el neto.
const precioPara = (o, p) => (o.doc_tipo === 'factura' ? Math.round(p.precio / (1 + IVA)) : p.precio);

// Si la orden pasó a factura después de agregar el producto, el precio con IVA volvería a sumar IVA
export function avisoIva(o, linea, productos) {
  const p = productos.find((x) => x.id === linea.producto_id);
  if (!p?.precio || o.doc_tipo !== 'factura' || linea.precio < Math.round(p.precio * Number(linea.cantidad))) return null;
  return ` · con factura se suma IVA: el neto es ${dinero(Math.round(precioPara(o, p) * Number(linea.cantidad)))}`;
}

export function venderProducto(ctx, o, productos) {
  const conStock = productos.filter((p) => p.cantidad > 0);
  if (!conStock.length) { avisar('No queda ningún producto en venta con stock.', 'error'); return; }
  const factura = o.doc_tipo === 'factura';
  const de = (id) => conStock.find((p) => p.id === id);
  abrirFormulario({
    titulo: `Agregar producto · Orden N° ${o.numero}`,
    mensaje: 'Se cobra con la orden y se descuenta del stock.',
    campos: [
      { id: 'producto', etiqueta: 'Producto', requerido: true, opciones: [['', 'Elige…'], ...conStock.map((p) => [p.id, `${p.nombre} (${p.cantidad === 1 ? 'queda 1' : `quedan ${p.cantidad}`})`])],
        alCambiar: ({ valor, poner }) => { const p = de(valor); if (p) poner('precio', p.precio ? String(precioPara(o, p)) : ''); } },
      { id: 'cantidad', etiqueta: 'Cantidad', tipo: 'number', requerido: true, valor: '1' },
      { id: 'precio', etiqueta: factura ? 'Precio neto de cada uno ($)' : 'Precio de cada uno, con IVA ($)', tipo: 'number', requerido: true,
        ayuda: factura ? 'La factura le suma el IVA.' : 'Es lo que paga el cliente.' },
    ],
    textoGuardar: 'Agregar',
    alGuardar: async (v) => {
      const p = de(v.producto); const n = Number(v.cantidad); const precio = Math.round(Number(v.precio));
      if (!p) throw new Error('Elige un producto.');
      if (!Number.isInteger(n) || n < 1) throw new Error('La cantidad tiene que ser 1 o más.');
      if (n > p.cantidad) throw new Error(`Solo ${p.cantidad === 1 ? 'queda 1' : `quedan ${p.cantidad}`}.`);
      if (String(v.precio).trim() === '' || !(precio >= 0)) throw new Error('Escribe el precio.');
      const { error } = await ctx.api.rpc('tal_vender_producto', { p_orden: o.id, p_producto: p.id, p_cantidad: n, p_precio: precio });
      if (error) throw new Error(error.message);
      avisar(`${p.nombre} agregado a la orden.`); ctx.refrescar();
    },
  });
}

// Plumillas del vehículo (Catálogo 013): según marca, modelo y año, las medidas del conductor y del acompañante con su stock,
// y "Agregar" las suma a la orden como productos (mismo camino que venderProducto). No bloquea la carga: se pinta al llegar.
export function sugerenciaPlumillas(ctx, o, v, productos, lineas) {
  const caja = el('div', { class: 'tal-plumillas', hidden: true });
  if (!v?.marca || !v?.modelo || !productos.length) return caja;

  const deId = (id) => productos.find((p) => p.id === id);
  const yaEstan = (w) => lineas.some((s) => s.producto_id && [w.piloto_inv, w.copiloto_inv].includes(s.producto_id));
  const anos = (w) => (w.anio_desde && w.anio_hasta ? `${w.anio_desde}–${w.anio_hasta}` : w.anio_desde ? `desde ${w.anio_desde}` : w.anio_hasta ? `hasta ${w.anio_hasta}` : '');
  const lado = (n, id) => { const p = deId(id); return `${n}" ${!p ? '(no la vendemos)' : p.cantidad > 0 ? `(${p.cantidad === 1 ? 'queda 1' : `quedan ${p.cantidad}`})` : '(sin stock)'}`; };

  function pintar(filas) {
    caja.hidden = false;
    caja.replaceChildren(el('strong', {}, `Plumillas para ${v.marca} ${v.modelo}${v.anio ? ` ${v.anio}` : ''}`),
      ...filas.map((w) => {
        // Lo que hay para agregar: una por lado; si los dos lados son de la misma medida, dos de ese producto
        const pedir = new Map();
        for (const id of [w.piloto_inv, w.copiloto_inv]) { const p = deId(id); if (p && p.cantidad > 0) pedir.set(p.id, (pedir.get(p.id) ?? 0) + 1); }
        for (const [id, n] of pedir) if (n > deId(id).cantidad) pedir.set(id, deId(id).cantidad);
        const total = [...pedir.values()].reduce((a, b) => a + b, 0);
        const texto = `${filas.length > 1 && anos(w) ? `${anos(w)}: ` : ''}conductor ${lado(w.piloto, w.piloto_inv)} · acompañante ${lado(w.copiloto, w.copiloto_inv)}`;
        const agregar = async (b) => {
          b.disabled = true;
          try {
            for (const [id, n] of pedir) {
              const { error } = await ctx.api.rpc('tal_vender_producto', { p_orden: o.id, p_producto: id, p_cantidad: n, p_precio: precioPara(o, deId(id)) });
              if (error) throw new Error(error.message);
            }
            avisar(total === 2 ? 'Plumillas agregadas a la orden.' : 'Plumilla agregada a la orden.'); ctx.refrescar();
          } catch (e) { avisar(e.message, 'error'); b.disabled = false; }
        };
        return el('div', { class: 'tal-plumillas-fila' }, el('span', {}, texto),
          yaEstan(w) ? el('span', { class: 'chip chip-ok' }, 'Ya están en la orden')
            : total ? boton(total === 2 ? 'Agregar las dos' : 'Agregar la que hay', { icono: 'mas', onclick: (ev) => agregar(ev.currentTarget) }) : null);
      }));
  }
  ctx.api.rpc('cat_plumillas_para', { p_empresa: ctx.empresa.id, p_marca: v.marca, p_modelo: v.modelo, p_anio: v.anio ? Number(v.anio) : null })
    .then(({ data, error }) => { if (!error && data?.length) pintar(data.slice(0, 3)); });
  return caja;
}
