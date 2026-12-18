// Vender un producto en la orden (Taller 023): queda como una línea más de Servicios, con su precio, y sale del almacén de
// venta. La base descuenta el stock al agregarla y lo devuelve al quitarla; no hace falta permiso de Inventario.
import { abrirFormulario } from '../../core/ui/modal.js?v=3952e43';
import { avisar } from '../../core/ui/aviso.js?v=3952e43';
import { dinero } from '../../core/ui/formato.js?v=3952e43';
import { IVA } from './datos.js?v=3952e43';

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
