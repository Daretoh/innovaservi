// Precios y proveedores (cotizador interno, Catálogo 005; solo con el permiso aprobar):
// - cómo se calcula el precio (IVA, envío, instalación, margen sobre la venta) y una calculadora rápida;
// - reglas de envío, instalación y margen objetivo: general y por categoría (cada producto puede cambiarlas en su ficha);
// - cada producto y camioneta con su proveedor vigente, costo total, precio sugerido (neto y con IVA), precio publicado
//   y su margen real, con aviso si queda bajo el objetivo; filtros y Excel.
// Ruta: #/catalogo.precios
import { el } from '../../../core/ui/dom.js?v=611b4517';
import { icono } from '../../../core/ui/iconos.js?v=611b4517';
import { boton } from '../../../core/ui/tabla.js?v=611b4517';
import { avisar } from '../../../core/ui/aviso.js?v=611b4517';
import { dinero } from '../../../core/ui/formato.js?v=611b4517';
import { exportarExcel } from '../../../core/excel.js?v=611b4517';
import { cargarCatalogo, cargarCosteo, cargarEstilos, nombreVersion, preciosPara, todas } from '../datos.js?v=611b4517';
import { costear, costearOferta, aNeto, fmtPct, resolverReglas } from '../costeo.js?v=611b4517';
import { explicacion, desglose, camposRegla, reglasDe } from '../precios-ui.js?v=611b4517';

const filtro = { texto: '', categoria: '', estado: '', inactivos: false };   // se mantiene al refrescar
const PASO = 150;

export default async function vista(ctx) {
  cargarEstilos();
  if (!ctx.puede('catalogo', 'aprobar')) return el('section', { class: 'listado' }, el('h1', {}, 'Precios y proveedores'), el('p', {}, 'Esta pantalla necesita el permiso de costos y márgenes (aprobar) del Catálogo.'));
  const [cat, costeo, versiones] = await Promise.all([
    cargarCatalogo(ctx), cargarCosteo(ctx),
    todas(() => ctx.api.from('cat_versiones').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('producto_id').order('vehiculo_marca').order('vehiculo_modelo').order('anio_desde').order('id')),
  ]);
  if (filtro.categoria && !cat.categoriaDe.has(filtro.categoria)) filtro.categoria = '';

  // ---- Filas: cada producto (todo el producto) y cada camioneta, con su cálculo
  const versionesDe = new Map();
  for (const v of versiones) { if (!versionesDe.has(v.producto_id)) versionesDe.set(v.producto_id, []); versionesDe.get(v.producto_id).push(v); }
  const filas = [];
  for (const p of cat.productos) {
    const reglas = reglasDe(costeo, p);
    const vs = versionesDe.get(p.id) ?? [];
    const agregar = (v) => {
      const { lista, delProducto } = preciosPara(costeo, p.id, v?.id ?? null);
      const vigente = lista.find((x) => x.vigente) ?? null;
      const precio = v ? (v.precio ?? p.precio) : p.precio;
      const calc = costearOferta(vigente, reglas, precio);
      const masBarato = lista.length > 1 ? lista.reduce((a, b) => (Number(b.costo_neto) < Number(a.costo_neto) ? b : a)) : null;
      filas.push({ p, v, lista, delProducto, vigente, calc, precio, masBarato, activo: p.activo && (!v || v.activo),
        nombre: v ? `${p.nombre} · ${nombreVersion(v)}` : p.nombre,
        estado: !vigente ? 'sin' : calc?.precio == null ? 'sinprecio' : calc.ganancia < 0 ? 'perdida' : calc.bajo ? 'bajo' : 'ok' });
    };
    // Sin camionetas: una fila; con camionetas: la del producto solo si tiene precios propios, y una por camioneta
    if (!vs.length || (costeo.preciosDe.get(`${p.id}|base`) ?? []).length) agregar(null);
    for (const v of vs) agregar(v);
  }

  const cuerpo = el('div', {});
  let mostrar = PASO;

  function visibles(sinEstado = false) {
    const q = filtro.texto.trim().toLowerCase();
    return filas.filter((f) => (filtro.inactivos || f.activo)
      && (!filtro.categoria || f.p.categoria_id === filtro.categoria)
      && (sinEstado || !filtro.estado || f.estado === filtro.estado)
      && (!q || [f.nombre, f.p.sku, f.v?.sku, f.vigente?.proveedor, cat.marcaDe.get(f.p.marca_id)?.nombre].filter(Boolean).join(' ').toLowerCase().includes(q)));
  }

  const ESTADOS = [
    ['', 'Todos', null], ['ok', 'Bien', 'chip-ok'], ['bajo', 'Ganas menos de lo que quieres', 'chip-prox'], ['perdida', 'Pierdes plata', 'chip-venc'],
    ['sin', 'Falta el proveedor', 'chip-na'], ['sinprecio', 'Sin precio de venta', 'chip-na'],
  ];
  const nombreEstado = new Map(ESTADOS.map(([k, t, c]) => [k, [t, c]]));
  const tarjetas = el('div', { class: 'cp-estados', role: 'group', 'aria-label': 'Filtrar por estado' });

  function pintar() {
    const base = visibles(true);
    const lista = filtro.estado ? base.filter((f) => f.estado === filtro.estado) : base;
    tarjetas.replaceChildren(...ESTADOS.map(([k, t]) => {
      const n = k ? base.filter((f) => f.estado === k).length : base.length;
      if (k && !n) return null;
      return el('button', { type: 'button', class: `cp-estado cp-estado-${k || 'todos'}`, 'aria-pressed': String(filtro.estado === k),
        onclick: () => { filtro.estado = filtro.estado === k ? '' : k; mostrar = PASO; pintar(); } },
      el('strong', {}, String(n)), el('span', {}, t));
    }).filter(Boolean));
    if (!lista.length) { cuerpo.replaceChildren(el('div', { class: 'cat-vacio' }, icono('dinero', { tam: 28 }), el('p', {}, 'No hay productos con ese filtro.'))); return; }
    const chipEstado = (f) => {
      const [t, clase] = nombreEstado.get(f.estado);
      const corto = { ok: 'Bien', bajo: 'Gana poco', perdida: 'Pierde', sin: 'Sin proveedor', sinprecio: 'Sin precio' }[f.estado];
      return el('span', { class: `chip ${clase}`, title: t }, corto);
    };
    const tabla = el('table', { class: 'tabla cp-lista' },
      el('thead', {}, el('tr', {}, [['Producto'], ['Proveedor'], ['Te cuesta', 'num'], ['Deberías vender a', 'num'], ['Hoy vendes a', 'num'], ['Ganas', 'num'], ['']]
        .map(([t, c]) => el('th', { class: c ?? '' }, t)))),
      el('tbody', {}, lista.slice(0, mostrar).map((f) => {
        const c = f.calc;
        const abrir = () => { location.hash = ctx.ruta('catalogo.producto', { id: f.p.id, p: 'proveedores' }); };
        return el('tr', { class: `fila-enlace cp-fila-${f.estado} ${f.activo ? '' : 'inactiva'}`, tabindex: 0, onclick: abrir, onkeydown: (ev) => { if (ev.key === 'Enter') abrir(); } },
          el('td', {}, el('strong', {}, f.p.nombre), f.v ? el('div', { class: 'texto-suave texto-chico' }, nombreVersion(f.v)) : null),
          el('td', {}, f.vigente ? f.vigente.proveedor : el('span', { class: 'texto-suave' }, '—'),
            f.lista.length > 1 ? el('div', { class: 'texto-suave texto-chico' }, `${f.lista.length} proveedores${f.masBarato && !f.masBarato.vigente ? ` · más barato: ${f.masBarato.proveedor}` : ''}`) : null),
          el('td', { class: 'num', title: c ? `Compra ${dinero(c.compraNeto)} + envío ${dinero(c.envio)} + instalación ${dinero(c.inst.monto)}` : null },
            c ? [el('strong', {}, dinero(c.costo)), el('div', { class: 'texto-suave texto-chico' }, 'con envío e instalación')] : ''),
          el('td', { class: 'num' }, c?.sugeridoNeto != null ? [el('strong', { class: 'cp-sugerido' }, dinero(c.sugeridoNeto)),
            el('div', { class: 'texto-suave texto-chico' }, `+ IVA = ${dinero(c.sugeridoIva)} · ganando ${fmtPct(c.margen)}`)] : ''),
          el('td', { class: 'num' }, f.precio != null ? [dinero(f.precio), el('div', { class: 'texto-suave texto-chico' }, `${dinero(c?.precioIva ?? Math.round(f.precio * 1.19))} con IVA`)] : el('span', { class: 'texto-suave' }, '—')),
          el('td', { class: 'num' }, c?.precio != null ? [el('strong', { class: c.ganancia < 0 ? 'texto-error' : '' }, dinero(c.ganancia)), el('div', { class: 'texto-suave texto-chico' }, fmtPct(c.margenReal))] : ''),
          el('td', {}, chipEstado(f)));
      })));
    cuerpo.replaceChildren(el('div', { class: 'tabla-contenedor' }, tabla),
      ...(lista.length > mostrar ? [el('div', { class: 'cp-mas' }, boton(`Mostrar ${Math.min(PASO, lista.length - mostrar)} más (de ${lista.length - mostrar})`, { onclick: () => { mostrar += PASO; pintar(); } }))] : []));
  }

  // ---- Filtros
  const buscar = el('input', { class: 'campo', type: 'search', placeholder: 'Buscar producto, camioneta, SKU o proveedor', value: filtro.texto, 'aria-label': 'Buscar' });
  buscar.addEventListener('input', () => { filtro.texto = buscar.value; mostrar = PASO; pintar(); });
  const selCat = el('select', { class: 'campo', 'aria-label': 'Categoría' }, el('option', { value: '' }, 'Todas las categorías'),
    cat.categorias.map((c) => el('option', { value: c.id, selected: c.id === filtro.categoria }, c.nombre)));
  selCat.addEventListener('change', () => { filtro.categoria = selCat.value; mostrar = PASO; pintar(); });
  const inactivos = Object.assign(el('input', { type: 'checkbox' }), { checked: filtro.inactivos });
  inactivos.addEventListener('change', () => { filtro.inactivos = inactivos.checked; mostrar = PASO; pintar(); });

  pintar();
  return el('section', { class: 'listado cp' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, el('h1', {}, icono('dinero'), ' Precios y proveedores'),
        el('p', { class: 'texto-suave cp-bajada' }, 'Cuánto te cuesta cada producto y a cuánto venderlo para ganar lo que quieres. Solo lo ve quien tiene permiso de costos.')),
      el('div', { class: 'listado-acciones' },
        ctx.puede('catalogo', 'exportar') ? boton('Excel', { icono: 'descargar', onclick: () => excel(ctx, visibles()) }) : null)),
    explicacion(),
    calculadora(costeo),
    el('h2', { class: 'cp-titulo' }, 'Tus productos'),
    tarjetas,
    el('div', { class: 'cp-filtros' }, buscar, selCat, el('label', { class: 'casilla' }, inactivos, 'Ver inactivos')),
    cuerpo,
    reglas(ctx, cat, costeo));
}

// ---------------------------------------------------------------- Calculadora (sin guardar): el ejemplo, editable
function calculadora(costeo) {
  const v = { compra: 476000, iva: true, envio: 25000, inst: 30000, margen: costeo.general?.margen ?? 30, precio: '' };
  const res = el('div', { class: 'cp-calc-res' });
  const num = (k, t, ayuda) => {
    const c = el('input', { class: 'campo campo-num', type: 'number', min: 0, value: v[k], 'aria-label': t, inputmode: 'numeric' });
    c.addEventListener('input', () => { v[k] = c.value === '' ? '' : Number(c.value); calc(); });
    return el('label', { class: 'cp-campo' }, el('span', {}, t), c, ayuda ? el('small', {}, ayuda) : null);
  };
  const iva = el('div', { class: 'segmento', role: 'group', 'aria-label': 'El precio del proveedor' },
    ...[['si', 'Con IVA'], ['no', 'Sin IVA']].map(([k, t]) => el('button', { type: 'button', 'aria-pressed': String((k === 'si') === v.iva),
      onclick: (ev) => { v.iva = k === 'si'; for (const b of iva.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget)); calc(); } }, t)));
  function calc() {
    const compraNeto = aNeto(v.compra === '' ? null : v.compra, v.iva);
    const r = costear({ compraNeto, envio: v.envio, instalacion: v.inst, margen: v.margen === '' ? null : v.margen, precioPublicado: v.precio });
    res.replaceChildren(desglose(r ? { ...r, compraNeto, pagado: Number(v.compra), pagadoConIva: v.iva, envio: Number(v.envio) || 0, envioDe: null, inst: { monto: Number(v.inst) || 0, detalle: null } } : null, { proveedor: 'el proveedor' }));
  }
  calc();
  return el('section', { class: 'tarjeta cp-calc' },
    el('h2', {}, icono('grafico', { tam: 18 }), ' Calcula un precio'),
    el('p', { class: 'texto-suave texto-chico' }, 'Prueba con cualquier producto: cambia los números y mira el resultado. No se guarda.'),
    el('div', { class: 'cp-calc-cuerpo' },
      el('div', { class: 'cp-calc-campos' },
        num('compra', 'El proveedor te lo vende a'),
        el('div', { class: 'cp-campo' }, el('span', {}, 'Ese precio viene'), iva),
        num('envio', 'Envío por unidad', 'sin IVA'),
        num('inst', 'Instalación', 'sin IVA: horas, insumos'),
        num('margen', 'Quieres ganar (%)', 'del precio de venta'),
        num('precio', 'Hoy lo vendes a (opcional)', 'sin IVA')),
      res));
}

// ---------------------------------------------------------------- Reglas: general y por categoría
function reglas(ctx, cat, costeo) {
  const cuerpo = el('tbody', {});
  const fila = (nombre, opciones) => {
    const { campos, recargo } = camposRegla(ctx, { ...opciones, etiqueta: nombre, alGuardar: () => ctx.refrescar() });
    return el('tr', {}, el('th', { scope: 'row' }, nombre),
      ...['envio', 'inst_modo', 'inst_horas', 'valor_hora', 'insumos', 'inst_fijo'].map((k) => el('td', {}, campos[k])),
      el('td', {}, campos.margen, recargo));
  };
  cuerpo.append(fila('General', { actual: costeo.general, heredado: {} }));
  const heredadoGeneral = resolverReglas({ general: costeo.general });
  for (const c of cat.categorias) cuerpo.append(fila(c.nombre, { categoriaId: c.id, actual: costeo.deCategoria.get(c.id) ?? null, heredado: heredadoGeneral }));
  return el('details', { class: 'tarjeta cp-reglas', open: !costeo.general },
    el('summary', {}, icono('ajustes', { tam: 18 }), ' Lo que se suma a cada producto: envío, instalación y ganancia'),
    el('p', { class: 'texto-suave texto-chico' }, 'Todo sin IVA y por unidad. La fila General vale para todo; en una categoría llena solo lo que cambia (lo vacío usa lo General). Un producto distinto se ajusta en su ficha. Instalación: horas × valor hora + insumos, o un monto fijo.'),
    el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla cp-tabla-reglas' },
      el('thead', {}, el('tr', {}, ['', 'Envío', 'Instalación', 'Horas', 'Valor hora', 'Insumos', 'Monto fijo', 'Ganancia %'].map((t) => el('th', {}, t)))),
      cuerpo)));
}

// ---------------------------------------------------------------- Excel (lo filtrado)
async function excel(ctx, lista) {
  try {
    await exportarExcel(ctx, {
      titulo: 'Precios y proveedores', subtitulo: 'Valores netos por unidad · margen sobre la venta', nombre: 'precios-proveedores',
      columnas: ['Producto', 'Camioneta', 'Proveedor vigente', { t: 'Precio proveedor', tipo: 'dinero' }, 'Viene', { t: 'Compra neta', tipo: 'dinero' },
        { t: 'Envío', tipo: 'dinero' }, { t: 'Instalación', tipo: 'dinero' }, { t: 'Costo total', tipo: 'dinero' }, { t: 'Margen objetivo', tipo: 'pct' },
        { t: 'Sugerido neto', tipo: 'dinero' }, { t: 'Sugerido con IVA', tipo: 'dinero' }, { t: 'Publicado neto', tipo: 'dinero' }, { t: 'Margen real', tipo: 'pct' }, 'Otros proveedores'],
      filas: lista.map((f) => {
        const c = f.calc;
        return [f.p.nombre, f.v ? nombreVersion(f.v) : '', f.vigente?.proveedor ?? '', f.vigente?.precio_compra ?? null, f.vigente ? (f.vigente.con_iva ? 'con IVA' : 'neto') : '',
          c?.compraNeto ?? null, c?.envio ?? null, c?.inst.monto ?? null, c?.costo ?? null, c?.margen != null ? c.margen / 100 : null,
          c?.sugeridoNeto ?? null, c?.sugeridoIva ?? null, f.precio ?? null, c?.margenReal != null ? c.margenReal / 100 : null,
          f.lista.filter((x) => !x.vigente).map((x) => `${x.proveedor} ${dinero(x.costo_neto)}`).join(' · ')];
      }),
    });
    avisar('Excel descargado.');
  } catch (e) { avisar(e.message, 'error'); }
}
