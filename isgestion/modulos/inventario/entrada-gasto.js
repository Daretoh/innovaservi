// Compra que entra al inventario desde el gasto (Inventario 005, 2026-11-27, pedido de Enzo): la compra se carga una sola
// vez en Costos y, si es stock, sus líneas entran al almacén elegido como una entrada ligada al gasto.
// - editorEntrada(ctx, { productos, almacenes, … }): bloque editable (almacén y líneas: ítem de la factura → producto,
//   cantidad y costo unitario neto; producto nuevo ahí mismo). Lo usan el lector de Costos y la ficha del gasto.
// - seccionInventarioGasto(ctx, registro): en la ficha del gasto, la entrada ligada con Corregir (almacén, líneas) y
//   Quitar del inventario, o "Pasar al inventario" si aún no entró. Todo por funciones de la base (inv_entrada_de_gasto,
//   inv_corregir_entrada, inv_quitar_entrada), que corrigen sin permiso de anular en Inventario si el gasto es suyo.
import { el } from '../../core/ui/dom.js?v=4ed0b47d';
import { icono } from '../../core/ui/iconos.js?v=4ed0b47d';
import { boton } from '../../core/ui/tabla.js?v=4ed0b47d';
import { abrirFormulario } from '../../core/ui/modal.js?v=4ed0b47d';
import { avisar } from '../../core/ui/aviso.js?v=4ed0b47d';
import { dinero, fechaLarga } from '../../core/ui/formato.js?v=4ed0b47d';
import { cargarBase, cargarProductos, cant } from './datos.js?v=4ed0b47d';

const sinTildes = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const claveAlmacen = (ctx) => `isg.inv.almacenCompra.${ctx.empresa.id}`;

// Producto que mejor calza con el texto del ítem (el nombre más largo contenido en el ítem, o el ítem en el nombre)
function calzar(item, productos) {
  const t = sinTildes(item);
  if (t.length < 3) return null;
  const cand = productos.filter((p) => { const n = sinTildes(p.nombre); return n.length >= 3 && (t.includes(n) || n.includes(t)); });
  return cand.sort((a, b) => b.nombre.length - a.nombre.length)[0] ?? null;
}

// Almacén sugerido para compras: el último usado aquí; si no, el primero activo que no es el del taller (la Bodega)
function almacenSugerido(ctx, almacenes) {
  const ultimo = localStorage.getItem(claveAlmacen(ctx));
  return almacenes.find((a) => a.id === ultimo) ?? almacenes.find((a) => !a.es_taller) ?? almacenes[0];
}

export async function datosEntrada(ctx) {
  const [base, productos] = await Promise.all([cargarBase(ctx), cargarProductos(ctx)]);
  return { base, productos, almacenes: base.almacenes.filter((a) => a.activo) };
}

// lineas: [{ item?, producto_id, cantidad, costo }]; neto: neto del gasto (para mostrar lo que no entra al stock)
export function editorEntrada(ctx, { productos, almacenes, base, almacenId = null, lineas: iniciales = [], neto = null }) {
  const prodDe = new Map(productos.map((p) => [p.id, p]));
  const lineas = iniciales.map((l) => ({ ...l }));
  let tocado = false;
  const selAlm = el('select', { class: 'campo', 'aria-label': 'Almacén' }, almacenes.map((a) => el('option', { value: a.id }, `${a.nombre}${a.es_taller ? ' (taller)' : ''}`)));
  selAlm.value = almacenId ?? almacenSugerido(ctx, almacenes)?.id ?? '';
  selAlm.addEventListener('change', () => { tocado = true; });
  const cuerpo = el('div', {});
  const resumen = el('p', { class: 'texto-suave texto-chico' });
  let netoGasto = neto;

  const pintarResumen = () => {
    const suma = Math.round(lineas.filter((l) => l.producto_id).reduce((s, l) => s + Number(l.cantidad || 0) * Number(l.costo || 0), 0));
    const dif = netoGasto != null ? netoGasto - suma : null;
    resumen.replaceChildren(`Entra al stock: ${dinero(suma)}`,
      dif != null && Math.abs(dif) >= 1 ? el('span', { class: dif < 0 ? 'texto-error' : '' }, dif > 0 ? ` · No entra al stock: ${dinero(dif)} (flete, servicio u otro)` : ` · ${dinero(-dif)} más que el neto del documento: revisa cantidades y costos`) : '');
  };
  const nuevoProducto = (l) => abrirFormulario({
    titulo: 'Nuevo producto',
    campos: [
      { id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: l.item ?? '' },
      { id: 'tipo_id', etiqueta: 'Tipo (define la categoría y el inicio del SKU)', requerido: true,
        opciones: [['', 'Elige…'], ...base.tipos.filter((t) => t.activo).map((t) => [t.id, `${t.nombre} · ${t.categoria === 'venta' ? 'en venta' : 'insumo'} · SKU ${t.prefijo}…`])] },
      { id: 'udm', etiqueta: 'Unidad de medida', valor: 'unidad', ayuda: 'Unidad, bidón, litro, kg, juego…' },
    ],
    textoGuardar: 'Crear',
    alGuardar: async (v) => {
      const { data: sku, error: e1 } = await ctx.api.rpc('inv_siguiente_sku', { p_empresa: ctx.empresa.id, p_tipo: v.tipo_id });
      if (e1) throw new Error(e1.message);
      const { data, error } = await ctx.api.from('inv_productos').insert({
        empresa_id: ctx.empresa.id, sku, nombre: v.nombre.trim(), tipo_id: v.tipo_id, categoria: base.tipoDe.get(v.tipo_id)?.categoria ?? 'insumo', udm: v.udm.trim() || 'unidad',
      }).select('*').single();
      if (error) throw new Error(error.message);
      productos.push(data); productos.sort((a, b) => a.nombre.localeCompare(b.nombre)); prodDe.set(data.id, data);
      l.producto_id = data.id; tocado = true; pintar();
      avisar(`Producto creado con SKU ${sku}.`);
    },
  });
  const pintar = () => {
    cuerpo.replaceChildren(
      el('div', { class: 'inv-gasto-fila inv-fila-cab' }, el('span', {}, 'Producto'), el('span', {}, 'Cantidad'), el('span', {}, 'Costo unitario'), el('span')),
      ...lineas.map((l, i) => {
        const sel = el('select', { class: 'campo', 'aria-label': 'Producto' }, el('option', { value: '' }, l.item ? 'No entra al stock' : 'Elige un producto…'),
          productos.map((p) => el('option', { value: p.id, selected: p.id === l.producto_id }, `${p.sku} · ${p.nombre}`)));
        sel.addEventListener('change', () => {
          tocado = true;
          const otra = sel.value ? lineas.find((x, j) => j !== i && x.producto_id === sel.value) : null;
          if (otra && !l.item) {   // línea agregada a mano con un producto que ya está: se suma
            otra.cantidad = Number(otra.cantidad || 0) + Number(l.cantidad || 0); lineas.splice(i, 1);
            avisar(`${prodDe.get(sel.value)?.nombre} ya estaba: se sumó a esa línea.`);
          } else l.producto_id = sel.value;
          pintar();
        });
        const q = el('input', { class: 'campo campo-num', type: 'number', step: 'any', min: 0, value: l.cantidad, 'aria-label': 'Cantidad' });
        q.addEventListener('change', () => { tocado = true; l.cantidad = Number(q.value); pintarResumen(); });
        const c = el('input', { class: 'campo campo-num', type: 'number', min: 0, value: l.costo, 'aria-label': 'Costo unitario' });
        c.addEventListener('change', () => { tocado = true; l.costo = Math.max(0, Math.round(Number(c.value) || 0)); pintarResumen(); });
        const udm = l.producto_id ? prodDe.get(l.producto_id)?.udm : null;
        return el('div', { class: `inv-gasto-linea ${l.producto_id ? '' : 'inv-gasto-fuera'}` },
          el('div', { class: 'inv-gasto-fila' }, sel, q, c,
            el('button', { type: 'button', class: 'boton-icono', title: 'Quitar línea', 'aria-label': 'Quitar línea', onclick: () => { tocado = true; lineas.splice(i, 1); pintar(); } }, icono('cerrar', { tam: 14 }))),
          el('div', { class: 'texto-suave texto-chico inv-gasto-item' },
            l.item ? `En el documento: ${l.item}` : null,
            udm ? `${l.item ? ' · ' : ''}${cant(l.cantidad)} ${udm}` : null,
            l.item && !l.producto_id ? el('button', { type: 'button', class: 'boton-enlace', onclick: () => nuevoProducto(l) }, 'Crear como producto nuevo') : null));
      }),
      el('div', { class: 'listado-acciones' },
        boton('Agregar línea', { icono: 'mas', onclick: () => { tocado = true; lineas.push({ producto_id: '', cantidad: 1, costo: 0 }); pintar(); } }),
        boton('Producto nuevo', { icono: 'caja', onclick: () => { const l = { producto_id: '', cantidad: 1, costo: 0 }; lineas.push(l); nuevoProducto(l); } })),
      resumen);
    pintarResumen();
  };
  pintar();

  return {
    nodo: el('div', { class: 'inv-gasto' },
      el('div', { class: 'form-fila' }, el('label', {}, 'Entra al almacén'), selAlm),
      cuerpo),
    get tocado() { return tocado; },
    // Ítems leídos del documento (XML o IA): cada uno con el producto que calza. Costo por unidad como viene: neto en la
    // factura; en boleta con IVA, que no se recupera (igual que el gasto, que en boleta va sin IVA aparte)
    cargarItems(items) {
      lineas.length = 0;
      for (const it of items ?? []) {
        const n = Number(it.cant) || 1;
        const monto = Number(it.monto ?? (it.precio != null ? it.precio * n : 0)) || 0;
        const p = calzar(it.nombre, productos);
        lineas.push({ item: it.nombre ?? '', producto_id: p?.id ?? '', cantidad: n, costo: Math.round(monto / n) });
      }
      if (!lineas.length) lineas.push({ producto_id: '', cantidad: 1, costo: 0 });
      pintar();
    },
    ponerNeto(n) { netoGasto = n; pintarResumen(); },
    // Lo que se envía a la base; lanza un Error si falta algo
    valores() {
      const validas = lineas.filter((l) => l.producto_id);
      if (!selAlm.value) throw new Error('Elige el almacén al que entra la compra.');
      if (!validas.length) throw new Error('Elige al menos un producto que entra al stock (o desmarca "Entra a inventario").');
      if (validas.some((l) => !(Number(l.cantidad) > 0))) throw new Error('Revisa las cantidades de lo que entra al stock.');
      // Un mismo producto en varias líneas se junta (cantidad sumada, costo ponderado)
      const m = new Map();
      for (const l of validas) {
        const x = m.get(l.producto_id) ?? { producto_id: l.producto_id, cantidad: 0, valor: 0 };
        x.cantidad += Number(l.cantidad); x.valor += Number(l.cantidad) * Number(l.costo || 0); m.set(l.producto_id, x);
      }
      localStorage.setItem(claveAlmacen(ctx), selAlm.value);
      return { almacen: selAlm.value, lineas: [...m.values()].map((x) => ({ producto_id: x.producto_id, cantidad: x.cantidad, costo_unitario: Math.round(x.valor / x.cantidad) })) };
    },
  };
}

// ---- Ficha del gasto
export async function seccionInventarioGasto(ctx, r) {
  if (!r || r.tipo !== 'gasto' || !ctx.puede('inventario', 'ver')) return null;
  const [{ data: doc }, datos] = await Promise.all([
    r.documento_id ? ctx.api.from('inv_documentos').select('id, numero, fecha, estado, almacen_id, inv_movimientos(producto_id, cantidad, costo_unitario, inv_productos(nombre, udm))').eq('id', r.documento_id).maybeSingle() : Promise.resolve({ data: null }),
    datosEntrada(ctx),
  ]);
  const vigente = doc?.estado === 'vigente' ? doc : null;
  const crear = ctx.puede('inventario', 'crear');
  const puedeCorregir = ctx.puede('inventario', 'editar') || (crear && (ctx.puede('costos', 'editar') || (ctx.puede('costos', 'crear') && r.created_by === ctx.usuario?.id)));
  const caja = el('div', { class: 'ficha doc-grupo' });

  const abrirEditor = (modo) => {
    const ed = editorEntrada(ctx, {
      ...datos, neto: r.neto ?? r.total,
      almacenId: vigente?.almacen_id ?? null,
      lineas: vigente ? vigente.inv_movimientos.map((m) => ({ producto_id: m.producto_id, cantidad: Number(m.cantidad), costo: m.costo_unitario })) : [],
    });
    if (!vigente) ed.cargarItems(r.posiciones?.items ?? r.dte?.items ?? []);   // factura repartida: solo lo de esta parte
    const motivo = el('input', { class: 'campo', placeholder: 'Ej.: iba al taller, eran 3 y no 2…' });
    const guardar = async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try {
        const v = ed.valores();
        if (modo === 'corregir' && !motivo.value.trim()) throw new Error('Indica qué se corrige.');
        const { error } = modo === 'corregir'
          ? await ctx.api.rpc('inv_corregir_entrada', { p_documento: vigente.id, p_almacen: v.almacen, p_lineas: v.lineas, p_motivo: motivo.value.trim() })
          : await ctx.api.rpc('inv_entrada_de_gasto', { p_registro: r.id, p_almacen: v.almacen, p_lineas: v.lineas });
        if (error) throw new Error(error.message);
        avisar(modo === 'corregir' ? 'Entrada corregida.' : 'La compra entró al inventario.'); ctx.refrescar();
      } catch (e) { avisar(e.message, 'error'); b.disabled = false; }
    };
    caja.replaceChildren(...[
      el('h2', {}, modo === 'corregir' ? `Corregir la entrada N° ${vigente.numero}` : 'Pasar al inventario'),
      el('p', { class: 'texto-suave texto-chico' }, modo === 'corregir'
        ? 'La entrada se anula y se registra de nuevo con estos datos, ligada a este gasto. No se puede si lo que entró ya se usó.'
        : 'Las líneas elegidas entran al almacén como una entrada ligada a este gasto, con su proveedor y N° de documento.'),
      ed.nodo,
      modo === 'corregir' ? el('div', { class: 'form-fila' }, el('label', {}, 'Qué se corrige'), motivo) : null,
      el('div', { class: 'listado-acciones' },
        boton(modo === 'corregir' ? 'Guardar corrección' : 'Pasar al inventario', { icono: 'check', tipo: 'primario', onclick: guardar }),
        boton('Cancelar', { onclick: pintarVista }))].filter(Boolean));
  };
  const quitar = () => abrirFormulario({
    titulo: `Quitar del inventario la entrada N° ${vigente.numero}`,
    mensaje: 'Lo que entró sale del stock y el gasto queda sin entrada (si no era stock). No se puede si ya se usó.',
    campos: [{ id: 'motivo', etiqueta: 'Motivo', requerido: true, valor: 'No era stock' }],
    textoGuardar: 'Quitar',
    alGuardar: async (v) => {
      const { error } = await ctx.api.rpc('inv_quitar_entrada', { p_documento: vigente.id, p_motivo: v.motivo.trim() });
      if (error) throw new Error(error.message);
      avisar('La compra salió del inventario.'); ctx.refrescar();
    },
  });
  function pintarVista() {
    if (vigente) {
      const valor = vigente.inv_movimientos.reduce((s, m) => s + Number(m.cantidad) * m.costo_unitario, 0);
      caja.replaceChildren(
        el('div', { class: 'listado-cabecera' },
          el('h2', {}, 'Inventario'),
          puedeCorregir ? el('div', { class: 'listado-acciones' },
            boton('Corregir', { icono: 'lapiz', onclick: () => abrirEditor('corregir') }),
            boton('Quitar del inventario', { icono: 'cerrar', onclick: quitar })) : null),
        el('p', {}, icono('caja', { tam: 16 }), ' Entró a ', el('strong', {}, datos.base.almacenDe.get(vigente.almacen_id)?.nombre ?? 'almacén'), ' · ',
          el('a', { href: ctx.ruta('inventario.documento', { id: vigente.id }) }, `Entrada N° ${vigente.numero}`), ` · ${fechaLarga(vigente.fecha)} · ${dinero(valor)} neto`),
        el('ul', { class: 'texto-chico' }, vigente.inv_movimientos.map((m) => el('li', {}, `${m.inv_productos?.nombre} × ${cant(m.cantidad)} ${m.inv_productos?.udm ?? ''} · ${dinero(m.costo_unitario)} c/u`))));
    } else {
      caja.replaceChildren(
        el('div', { class: 'listado-cabecera' },
          el('h2', {}, 'Inventario'),
          crear && ctx.puede('costos', 'crear') ? boton('Pasar al inventario', { icono: 'caja', onclick: () => abrirEditor('crear') }) : null),
        el('p', { class: 'texto-suave' }, doc ? `Su entrada N° ${doc.numero} está anulada: no suma al stock.` : 'Esta compra no entró al inventario.'));
    }
  }
  pintarVista();
  return caja;
}
