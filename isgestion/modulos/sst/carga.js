// Lista de carga de cada faena-día (EPP, herramientas, maquinaria y materiales): la Preparación de la faena o, si aún no se
// prepara, lo que pide su Matriz de trabajos. La usa En terreno (vistas/ast.js). Lee tablas de Faenas (ope.ver).
import { el } from '../../core/ui/dom.js?v=52d317e2';

const TIPOS = [['epp', 'EPP'], ['herramienta', 'Herramientas'], ['maquinaria', 'Maquinaria'], ['material', 'Materiales'], ['ropa', 'Ropa de trabajo']];

// → (faena, plan) => { items, bloque() }
export async function cargarCarga(ctx, semana) {
  const planes = [...semana.plan.values()];
  const [matrices, prep] = await Promise.all([
    ctx.api.from('ope_matrices').select('id, nombre, tercero_id, sitio_id, activo, ope_matriz_items(tipo, item, cantidad, orden)').eq('empresa_id', ctx.empresa.id).eq('activo', true),
    planes.length ? ctx.api.from('ope_prep_items').select('plan_id, tipo, item, cantidad, talla, cargado').in('plan_id', planes.map((p) => p.id)) : { data: [] },
  ]);
  if (matrices.error) throw matrices.error;
  if (prep.error) throw prep.error;
  const itemsDe = new Map();
  for (const i of prep.data) { if (!itemsDe.has(i.plan_id)) itemsDe.set(i.plan_id, []); itemsDe.get(i.plan_id).push(i); }

  // Sin preparar: la matriz del lugar solo si es una sola (si hay varias, no se adivina cuál usa la faena)
  const carga = (f, p) => {
    const reales = p ? itemsDe.get(p.id) ?? [] : [];
    if (reales.length) return { fuente: 'Preparación de la faena', items: reales };
    const delSitio = matrices.data.filter((m) => m.tercero_id === f.tercero_id && f.sitio_id && m.sitio_id === f.sitio_id);
    if (delSitio.length === 1) return { fuente: `Matriz del lugar "${delSitio[0].nombre}" (la faena aún no se prepara)`, items: delSitio[0].ope_matriz_items ?? [] };
    const posibles = delSitio.length ? delSitio : matrices.data.filter((m) => m.tercero_id === f.tercero_id);
    return { fuente: null, items: [], posibles: posibles.map((m) => m.nombre) };
  };
  const resumen = (items) => TIPOS.map(([k, t]) => {
    const de = items.filter((i) => i.tipo === k);
    if (!de.length) return null;
    // Juntar repetidos (la ropa va por persona y talla)
    const junta = new Map();
    for (const i of de) { const n = `${i.item}${i.talla ? ` talla ${i.talla}` : ''}`; junta.set(n, (junta.get(n) ?? 0) + (Number(i.cantidad) || 1)); }
    return el('div', { class: 'ter-grupo' }, el('strong', {}, t),
      el('ul', {}, [...junta.entries()].map(([n, c]) => el('li', {}, c > 1 ? `${n} × ${c}` : n))));
  }).filter(Boolean);

  return (f, p) => {
    const k = carga(f, p);
    return { items: k.items.length, bloque: () => [
      k.fuente ? el('p', { class: 'texto-suave texto-chico' }, k.fuente) : null,
      k.items.length ? el('div', { class: 'ter-carga' }, resumen(k.items))
        : el('p', { class: 'texto-suave texto-chico' }, k.posibles?.length ? `Aún sin preparar. Matrices de este cliente: ${k.posibles.join(', ')}.` : 'Sin lista de carga: se arma en la Preparación de la faena (Faenas → Planificación).'),
    ] };
  };
}
