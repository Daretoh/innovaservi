// Plumillas por vehículo (Catálogo 013): medida del lado del conductor, del acompañante y trasera por marca, modelo y años.
// Cada producto que es plumilla dice su medida ("Medidas de los productos"); con eso la tienda web le dice a cada cliente
// qué plumillas usa su auto y la orden del taller las sugiere con su stock. Ver y buscar: catalogo.ver; agregar y cambiar:
// catalogo.editar; eliminar: catalogo.eliminar. La nota y la fuente son internas (no van a la web).
// Ruta: #/catalogo.plumillas
import { el } from '../../../core/ui/dom.js?v=5557880f';
import { listado, boton } from '../../../core/ui/tabla.js?v=5557880f';
import { abrirFormulario } from '../../../core/ui/modal.js?v=5557880f';
import { avisar } from '../../../core/ui/aviso.js?v=5557880f';
import { cargarCatalogo, cargarEstilos } from '../datos.js?v=5557880f';

const anos = (w) => (w.anio_desde && w.anio_hasta ? (w.anio_desde === w.anio_hasta ? `${w.anio_desde}` : `${w.anio_desde} a ${w.anio_hasta}`)
  : w.anio_desde ? `${w.anio_desde} en adelante` : w.anio_hasta ? `hasta ${w.anio_hasta}` : 'Todos');

export default async function vista(ctx) {
  cargarEstilos();
  const [datos, r] = await Promise.all([
    cargarCatalogo(ctx),
    ctx.api.from('cat_plumillas').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('marca').order('modelo').order('anio_desde'),
  ]);
  if (r.error) throw new Error(r.error.message);
  // Producto de cada medida (el activo, primero el que lleva inventario) y su cantidad
  const porMedida = new Map();
  for (const p of datos.productos.filter((x) => x.activo && x.plumilla_pulgadas).sort((a, b) => (a.inv_producto_id ? 0 : 1) - (b.inv_producto_id ? 0 : 1))) {
    if (!porMedida.has(p.plumilla_pulgadas)) porMedida.set(p.plumilla_pulgadas, p);
  }
  const medida = (n) => {
    if (!n) return '';
    const p = porMedida.get(n); const c = p ? datos.stock.get(p.id)?.cantidad : null;
    const estado = !p ? 'no la vendemos' : c == null ? (p.en_stock ? 'en stock' : 'a pedido') : c > 0 ? `${c} en stock` : 'sin stock';
    return el('span', { class: 'cat-plum-medida' }, el('b', {}, `${n}"`), ' ', el('span', { class: `chip ${!p ? 'chip-venc' : c > 0 || (c == null && p.en_stock) ? 'chip-ok' : ''}` }, estado));
  };
  const editable = ctx.puede('catalogo', 'editar');
  const vistaLista = listado({
    titulo: 'Plumillas por vehículo',
    columnas: [
      { titulo: 'Vehículo', valor: (w) => el('span', {}, el('b', {}, `${w.marca} ${w.modelo}`), w.activo ? null : el('span', { class: 'chip' }, 'Oculta')) },
      { titulo: 'Años', valor: anos },
      { titulo: 'Conductor', valor: (w) => medida(w.piloto) },
      { titulo: 'Acompañante', valor: (w) => medida(w.copiloto) },
      { titulo: 'Trasera', valor: (w) => (w.trasera ? `${w.trasera}"` : '') },
      { titulo: 'Nota', valor: (w) => w.nota ?? '' },
    ],
    filas: r.data,
    vacio: 'Aún no hay vehículos. Agrega el primero.',
    alFila: editable ? (w) => editar(ctx, w) : null,
    acciones: [
      editable ? boton('Medidas de los productos', { icono: 'etiqueta', onclick: () => medidas(ctx, datos) }) : null,
      editable ? boton('Agregar vehículo', { icono: 'mas', tipo: 'primario', onclick: () => editar(ctx, null) }) : null,
    ],
  });
  const sinMedida = !porMedida.size;
  vistaLista.querySelector('.listado-cabecera').after(
    el('p', { class: 'texto-suave' }, 'Qué plumillas usa cada auto o camioneta. La tienda web le muestra al cliente las de su vehículo y la orden del taller las sugiere con su stock. Busca por marca, modelo o medida.'),
    sinMedida ? el('p', {}, el('span', { class: 'chip chip-prox' }, 'Falta'), ' Ningún producto tiene su medida de plumilla: indícala en "Medidas de los productos".') : '');
  return vistaLista;
}

function editar(ctx, w) {
  const n = (x) => (x === '' || x == null ? null : Math.round(Number(x)));
  abrirFormulario({
    titulo: w ? `${w.marca} ${w.modelo}` : 'Agregar vehículo',
    mensaje: 'Medidas en pulgadas. Si cambian según la generación, agrega una fila por rango de años.',
    campos: [
      { id: 'marca', etiqueta: 'Marca', requerido: true, valor: w?.marca ?? '' },
      { id: 'modelo', etiqueta: 'Modelo', requerido: true, valor: w?.modelo ?? '', ayuda: 'Sin la versión: "Hilux", no "Hilux SRV". Sirve para todas las versiones.' },
      { id: 'anio_desde', etiqueta: 'Desde el año', tipo: 'number', valor: w?.anio_desde ?? '' },
      { id: 'anio_hasta', etiqueta: 'Hasta el año', tipo: 'number', valor: w?.anio_hasta ?? '', ayuda: 'Vacío si se sigue vendiendo.' },
      { id: 'piloto', etiqueta: 'Lado del conductor (pulgadas)', tipo: 'number', requerido: true, valor: w?.piloto ?? '' },
      { id: 'copiloto', etiqueta: 'Lado del acompañante (pulgadas)', tipo: 'number', requerido: true, valor: w?.copiloto ?? '' },
      { id: 'trasera', etiqueta: 'Trasera (pulgadas)', tipo: 'number', valor: w?.trasera ?? '', ayuda: 'Vacío si no tiene o no se sabe.' },
      { id: 'activo', etiqueta: 'Se muestra', opciones: [['si', 'Sí, en la tienda y en el taller'], ['no', 'No (oculta)']], valor: w && !w.activo ? 'no' : 'si' },
      { id: 'nota', etiqueta: 'Nota interna', tipo: 'textarea', valor: w?.nota ?? '', ayuda: 'No sale en la web. Ej.: enganche distinto, cambia según la versión.' },
      { id: 'fuente', etiqueta: 'De dónde salió la medida', valor: w?.fuente ?? '' },
    ],
    alGuardar: async (v) => {
      const fila = {
        marca: v.marca.trim(), modelo: v.modelo.trim(), anio_desde: n(v.anio_desde), anio_hasta: n(v.anio_hasta),
        piloto: n(v.piloto), copiloto: n(v.copiloto), trasera: n(v.trasera), activo: v.activo === 'si',
        nota: v.nota.trim() || null, fuente: v.fuente.trim() || null,
      };
      if (fila.anio_desde && fila.anio_hasta && fila.anio_hasta < fila.anio_desde) throw new Error('"Hasta" no puede ser antes que "Desde".');
      for (const [k, t] of [['piloto', 'conductor'], ['copiloto', 'acompañante']]) if (!(fila[k] >= 10 && fila[k] <= 34)) throw new Error(`La medida del ${t} va de 10 a 34 pulgadas.`);
      if (fila.trasera != null && !(fila.trasera >= 6 && fila.trasera <= 34)) throw new Error('La trasera va de 6 a 34 pulgadas.');
      const { error } = w
        ? await ctx.api.from('cat_plumillas').update(fila).eq('id', w.id)
        : await ctx.api.from('cat_plumillas').insert({ ...fila, empresa_id: ctx.empresa.id });
      if (error) throw new Error(error.message);
      avisar(w ? 'Guardado.' : 'Vehículo agregado.'); ctx.refrescar();
    },
  });
  if (w && ctx.puede('catalogo', 'eliminar')) {
    const dialogo = [...document.querySelectorAll('dialog.modal')].pop();
    dialogo?.querySelector('.modal-pie')?.prepend(boton('Eliminar', { icono: 'basura', class: 'boton boton-secundario cat-eliminar', onclick: () => {
      dialogo.close(); dialogo.remove();
      abrirFormulario({
        titulo: 'Eliminar vehículo', mensaje: `Se quitan las medidas de ${w.marca} ${w.modelo} (${anos(w)}).`, campos: [], textoGuardar: 'Eliminar',
        alGuardar: async () => {
          const { error } = await ctx.api.from('cat_plumillas').update({ deleted_at: new Date().toISOString() }).eq('id', w.id);
          if (error) throw new Error(error.message);
          avisar('Eliminado.'); ctx.refrescar();
        },
      });
    } }));
  }
}

// Medida de cada producto que es plumilla. Propone la que trae el nombre ("22"" o "550 mm").
function medidas(ctx, datos) {
  const deNombre = (t) => { const m = String(t).match(/(\d{2})\s*(?:"|''|”|pulg)/i) || String(t).match(/(\d{3})\s*mm/i); return m ? (m[1].length === 3 ? Math.round(Number(m[1]) / 25) : Number(m[1])) : ''; };
  const ps = datos.productos.filter((p) => p.activo && (p.plumilla_pulgadas || /plumill|limpiaparabrisa/i.test(p.nombre)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  if (!ps.length) { avisar('No hay productos con "plumilla" en el nombre.', 'error'); return; }
  abrirFormulario({
    titulo: 'Medidas de los productos',
    mensaje: 'La medida en pulgadas de cada plumilla. Vacío = no es plumilla. Las que estaban vacías traen la del nombre: revisa y guarda.',
    campos: ps.map((p) => ({ id: p.id, etiqueta: p.nombre, tipo: 'number', valor: p.plumilla_pulgadas ?? deNombre(p.nombre) })),
    alGuardar: async (v) => {
      for (const p of ps) {
        const x = v[p.id] === '' ? null : Math.round(Number(v[p.id]));
        if (x != null && !(x >= 6 && x <= 34)) throw new Error(`${p.nombre}: la medida va de 6 a 34 pulgadas.`);
        if (x === (p.plumilla_pulgadas ?? null)) continue;
        const { error } = await ctx.api.from('cat_productos').update({ plumilla_pulgadas: x }).eq('id', p.id);
        if (error) throw new Error(error.message);
      }
      avisar('Medidas guardadas.'); ctx.refrescar();
    },
  });
}
