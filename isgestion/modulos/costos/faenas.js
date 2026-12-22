// Costo por faena (2026-12-14, pedido de Enzo): junta lo que cuesta cada faena en un período.
// · Mano de obra: el mismo libro de Remuneraciones → Mano de obra (modulos/remu/manoobra.js; solo si se ve Remuneraciones).
// · Compras y gastos: los gastos de Costos ligados a una faena (fin_registros.faena_id).
// Las horas se anotan con el texto de la faena ("Cliente · Lugar · Título", como el Registro de horas) y los gastos con
// su id: se juntan por ese mismo texto (sin distinguir mayúsculas ni espacios), así una faena que se repite en varios
// días o meses suma todo.
import { periodo, libroPeriodo, sumar, SIN_FAENA } from '../remu/manoobra.js?v=fdcb2250';

export { periodo, SIN_FAENA };
export const textoFaena = (f) => [f.terceros?.nombre_fantasia || f.terceros?.razon_social || 'Interno', f.ope_sitios?.nombre, f.titulo].filter(Boolean).join(' · ');
export const claveDe = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const partes = (t) => { const p = String(t).split(' · '); return { cliente: p[0] ?? '', sitio: p.length > 2 ? p[1] : '', titulo: p.length > 2 ? p.slice(2).join(' · ') : p.slice(1).join(' · ') || p[0] }; };

// Faenas por id, de a 150 (la base entrega hasta 1.000 filas por consulta y Innova tiene más faenas que eso)
export async function faenasPorId(ctx, ids) {
  const unicos = [...new Set(ids.filter(Boolean))];
  const out = new Map();
  for (let i = 0; i < unicos.length; i += 150) {
    const { data, error } = await ctx.api.from('ope_faenas').select('id, titulo, terceros(nombre_fantasia, razon_social), ope_sitios(nombre)').in('id', unicos.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const f of data) out.set(f.id, f);
  }
  return out;
}

// { faenas: [{ k, texto, cliente, sitio, titulo, mo: [filas del libro], gastos: [...], MO: sumar(mo), compras, total }], conMO, personas }
export async function cargarCostoFaenas(ctx, P) {
  const e = ctx.empresa.id;
  const conMO = ctx.puede('remu', 'ver');
  const [gas, ters, mo] = await Promise.all([
    ctx.api.from('fin_registros').select('id, fecha, concepto, tercero_id, categoria_id, doc_tipo, doc_numero, total, neto, faena_id, patente')
      .eq('empresa_id', e).eq('tipo', 'gasto').is('deleted_at', null).not('faena_id', 'is', null).gte('fecha', P.ini).lte('fecha', P.fin).order('fecha'),
    ctx.api.from('terceros').select('id, razon_social, nombre_fantasia').eq('empresa_id', e).is('deleted_at', null),
    conMO ? (async () => {
      const { cargarBase, nombreCompleto, modoPorDefecto } = await import('../remu/datos.js?v=fdcb2250');
      const base = await cargarBase(ctx);
      const L = await libroPeriodo(ctx, base, { ...P, prev: [] });
      const personas = new Map();
      for (const v of [...base.vinculos, ...(base.externos ?? [])]) {
        if (personas.has(v.persona_id)) continue;
        const c = v.condicion; const modo = c?.modo ?? modoPorDefecto(v);
        personas.set(v.persona_id, { nombre: nombreCompleto(v.personas), cargo: (c?.cargo_id ? base.cargos.get(c.cargo_id)?.nombre : null) ?? v.cargo ?? '', etq: modo === 'fijo' ? 'Fijo' : modo === 'externo' ? 'Externo' : 'Spot' });
      }
      return { L: L.filter((r) => r.fecha >= P.ini && r.fecha <= P.fin), personas };
    })() : Promise.resolve({ L: [], personas: new Map() }),
  ]);
  for (const r of [gas, ters]) if (r.error) throw new Error(r.error.message);
  const fae = await faenasPorId(ctx, gas.data.map((g) => g.faena_id));
  const faenaTexto = new Map([...fae].map(([id, f]) => [id, textoFaena(f)]));
  const grupos = new Map();
  const de = (texto) => {
    const k = claveDe(texto);
    if (!grupos.has(k)) grupos.set(k, { k, texto, ...partes(texto), mo: [], gastos: [] });
    return grupos.get(k);
  };
  for (const r of mo.L) if (r.faena) de(r.faena).mo.push(r);
  for (const g of gas.data) de(faenaTexto.get(g.faena_id) ?? 'Faena eliminada').gastos.push(g);
  const faenas = [...grupos.values()].map((g) => {
    const MO = sumar(g.mo);
    const compras = g.gastos.reduce((s, x) => s + Number(x.total), 0);
    const dias = new Set([...MO.dias, ...g.gastos.map((x) => x.fecha)]);
    return { ...g, MO, compras, total: MO.m + compras, nDias: dias.size };
  }).sort((a, b) => b.total - a.total);
  // Mano de obra sin faena (sueldos de días sin faena): aparte, para el total del período
  const sinFaena = sumar(mo.L.filter((r) => !r.faena));
  return { faenas, conMO, personas: mo.personas, tercero: new Map(ters.data.map((t) => [t.id, t])), sinFaena };
}
