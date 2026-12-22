// Agregar un pack del catálogo (Catálogo 008) a un vehículo de la cotización: una sección "Pack <nombre>" y una línea por
// parte con el precio de la versión para esa camioneta y el descuento del pack en "Desc. %". En cada parte se elige la
// opción; las versiones que calzan con el vehículo escrito (marca, modelo y año) van primero y la más barata viene puesta.
import { abrirFormulario } from '../../core/ui/modal.js?v=53b87a42';
import { avisar } from '../../core/ui/aviso.js?v=53b87a42';
import { dinero } from '../../core/ui/formato.js?v=53b87a42';
import { nombreVersion } from '../catalogo/datos.js?v=53b87a42';

const sinTilde = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Packs activos con sus partes y las versiones de cada producto (null si no hay permiso o no hay packs)
export async function cargarPacks(ctx) {
  if (!ctx.puede('catalogo', 'ver')) return null;
  const [k, i] = await Promise.all([
    ctx.api.from('cat_packs').select('*').eq('empresa_id', ctx.empresa.id).eq('activo', true).is('deleted_at', null).order('orden').order('nombre'),
    ctx.api.from('cat_pack_items').select('pack_id, grupo, orden, cat_productos(id, nombre, precio, activo, deleted_at, cat_versiones(id, vehiculo_marca, vehiculo_modelo, cabina, variante, anio_desde, anio_hasta, precio, activo, deleted_at))')
      .eq('empresa_id', ctx.empresa.id).order('orden'),
  ]);
  if (k.error || i.error) return null;
  const packs = (k.data ?? []).map((p) => ({ ...p, items: (i.data ?? []).filter((x) => x.pack_id === p.id && x.cat_productos?.activo && !x.cat_productos.deleted_at) }))
    .filter((p) => p.items.length);
  return packs.length ? packs : null;
}

// Opciones de una parte: [valor, texto, precio, calza]. Una por versión (o el producto si no tiene versiones)
function opciones(items, vehiculo) {
  const v = sinTilde(vehiculo.texto), ano = Number(vehiculo.anio) || 0;
  const calza = (x) => !!x.vehiculo_marca && v.includes(sinTilde(x.vehiculo_marca)) && sinTilde(x.vehiculo_modelo).split(/\s+/)[0] && v.includes(sinTilde(x.vehiculo_modelo).split(/\s+/)[0])
    && (!ano || ((!x.anio_desde || ano >= x.anio_desde) && (!x.anio_hasta || ano <= x.anio_hasta)));
  const ops = items.flatMap((it) => {
    const p = it.cat_productos;
    const vs = (p.cat_versiones ?? []).filter((x) => x.activo && !x.deleted_at);
    if (!vs.length) return [{ valor: `p:${p.id}`, texto: p.nombre, precio: p.precio || 0, calza: true }];
    return vs.map((x) => ({ valor: `v:${x.id}`, texto: `${p.nombre} · ${nombreVersion(x)}${x.variante ? ` · ${x.variante.split(' · ')[0]}` : ''}`, precio: x.precio || p.precio || 0, calza: calza(x) }));
  });
  return ops.sort((a, b) => (b.calza - a.calza) || ((a.precio || 1e12) - (b.precio || 1e12)) || a.texto.localeCompare(b.texto, 'es'));
}

// Abre el pack elegido para el vehículo g y agrega sus líneas al final
export function agregarPack({ ctx, c, g, packs, lineasDelGrupo, alTerminar }) {
  const elegir = (pack) => {
    const vehiculo = { texto: g.titulo ?? '', anio: g.anio };
    const grupos = [...new Set(pack.items.map((x) => x.grupo))].map((nombre) => ({ nombre, ops: opciones(pack.items.filter((x) => x.grupo === nombre), vehiculo) }));
    const algunaCalza = grupos.every((x) => x.ops.some((o) => o.calza));
    abrirFormulario({
      titulo: `Pack ${pack.nombre}`,
      mensaje: `${g.titulo ? `Para ${g.titulo}${g.anio ? ` ${g.anio}` : ''}: ` : ''}${algunaCalza ? 'arriba en cada lista lo que calza con el vehículo' : 'escribe marca, modelo y año del vehículo para ver primero lo que calza'}. Descuento del pack: ${Number(pack.descuento_pct)} % en cada línea.`,
      campos: [
        ...grupos.map((x, j) => ({ id: `g${j}`, etiqueta: x.nombre, valor: x.ops[0]?.valor ?? '',
          opciones: [...x.ops.map((o) => [o.valor, `${o.calza ? '' : '(otra camioneta) '}${o.texto} — ${o.precio ? dinero(o.precio) : 'sin precio'}`]), ['', 'No incluir esta parte']] })),
        { id: 'desc', etiqueta: 'Descuento del pack (%)', tipo: 'number', valor: Number(pack.descuento_pct) },
      ],
      textoGuardar: 'Agregar pack',
      alGuardar: async (v) => {
        const desc = Math.min(100, Math.max(0, Number(v.desc) || 0));
        const partes = grupos.map((x, j) => x.ops.find((o) => o.valor === v[`g${j}`])).filter(Boolean);
        if (!partes.length) throw new Error('Elige al menos una parte.');
        const max = Math.max(0, ...lineasDelGrupo().map((x) => x.orden));
        const filas = [{ tipo: 'seccion', descripcion: `Pack ${pack.nombre}${desc ? ` (${desc} % dcto.)` : ''}` },
          ...partes.map((o) => ({ tipo: 'item', descripcion: o.texto, cantidad: 1, precio: o.precio || 0, desc_pct: desc }))]
          .map((f, k) => ({ ...f, grupo_id: g.id, cotizacion_id: c.id, empresa_id: ctx.empresa.id, orden: max + k + 1 }));
        const { error } = await ctx.api.from('cot_lineas').insert(filas);
        if (error) throw new Error(error.message);
        avisar(`Pack ${pack.nombre} agregado${partes.some((o) => !o.precio) ? ': revisa las líneas sin precio' : ''}.`);
        alTerminar?.();
      },
    });
  };
  if (packs.length === 1) { elegir(packs[0]); return; }
  abrirFormulario({
    titulo: 'Agregar pack',
    campos: [{ id: 'pack', etiqueta: 'Pack', requerido: true, valor: packs[0].id, opciones: packs.map((p) => [p.id, `${p.nombre}${Number(p.descuento_pct) ? ` (${Number(p.descuento_pct)} % dcto.)` : ''}`]) }],
    textoGuardar: 'Siguiente',
    alGuardar: async (v) => { setTimeout(() => elegir(packs.find((p) => p.id === v.pack)), 0); },
  });
}
