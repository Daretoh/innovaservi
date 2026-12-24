// Destino directo en la Bandeja (2026-12-15, pedido de Enzo): una factura del SII que va a un solo destino se registra
// desde la misma lista: se elige a qué va y la categoría (propuesta: la del último gasto de ese proveedor) y Registrar.
// Los montos, el N° y el detalle salen del XML del SII. Si trae cosas para varios destinos o para bodega, se abre con Cargar.
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { boton } from '../../core/ui/tabla.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';
import { urlFirmada } from '../../core/adjuntos.js?v=8ba11047';
import { dinero } from '../../core/ui/formato.js?v=8ba11047';
import { TIPOS_DTE, docTipoDe, leerParte, combinar, fmtRut, limpioRut, rutValido } from '../../core/lector-dte.js?v=8ba11047';
import { cargarBase, nombreTercero } from './datos.js?v=8ba11047';
import { campoDestino, cargarDestinos } from './posiciones.js?v=8ba11047';

// Datos comunes de la lista (una sola carga): { fila(f) }
export async function prepararRapido(ctx, alRegistrar) {
  const e = ctx.empresa.id;
  const base = await cargarBase(ctx);
  const [{ destinos: todos }, ult] = await Promise.all([cargarDestinos(ctx, base),
    ctx.api.from('fin_registros').select('tercero_id, categoria_id').eq('empresa_id', e).eq('tipo', 'gasto').is('deleted_at', null).not('tercero_id', 'is', null).order('created_at', { ascending: false }).limit(800)]);
  const categorias = base.categorias.filter((c) => c.activo && (c.clase === 'gasto' || c.clase === 'personal'));
  const destinos = todos.filter((d) => d.tipo !== 'inventario');
  const porRut = new Map(base.terceros.filter((t) => t.rut).map((t) => [limpioRut(t.rut), t]));
  const ultima = new Map();
  for (const r of ult.data ?? []) if (!ultima.has(r.tercero_id) && categorias.some((c) => c.id === r.categoria_id)) ultima.set(r.tercero_id, r.categoria_id);

  const fila = (f) => {
    if (f.origen !== 'sii' || !f.xml_ruta || ![33, 34].includes(Number(f.dte?.td))) return null;
    const prov = porRut.get(limpioRut(f.dte.rut));
    const destino = campoDestino({ destinos, de: `la factura N° ${f.dte.folio}`, alSeguir: () => categoria.focus() });
    destino.nodo.classList.add('sin-marca');
    const categoria = el('select', { class: 'campo', 'aria-label': `Categoría de la factura N° ${f.dte.folio}` }, el('option', { value: '' }, 'Elige la categoría'), categorias.map((c) => el('option', { value: c.id }, c.nombre)));
    categoria.value = ultima.get(prov?.id) ?? '';
    const registrar = async (ev) => {
      const b = ev.currentTarget; const d = destino.valor();
      if (!d) { avisar('Elige a qué va esta factura.', 'error'); destino.enfocar(); return; }
      if (!categoria.value) { avisar('Elige la categoría.', 'error'); categoria.focus(); return; }
      b.disabled = true; b.classList.add('cargando');
      try {
        const resp = await fetch(await urlFirmada(ctx.api, f.xml_ruta, 300));
        if (!resp.ok) throw new Error('No se pudo abrir la factura. Revisa la conexión o usa Cargar.');
        const x = combinar([await leerParte(new File([await resp.blob()], 'factura.xml', { type: 'text/xml' }))], [ctx.empresa.rut]);
        // El XML debe ser el mismo documento de la lista
        if (!(x.total > 0) || limpioRut(x.rut) !== limpioRut(f.dte.rut) || String(x.folio) !== String(f.dte.folio) || Number(x.total) !== Number(f.dte.total)) throw new Error('El XML no calza con la lista: ábrela con Cargar para revisarla.');
        let t = prov;
        if (!t && rutValido(x.rut) && ctx.puede('terceros', 'crear')) {
          const { data, error } = await ctx.api.from('terceros').insert({ empresa_id: e, rut: `${limpioRut(x.rut).slice(0, -1)}-${limpioRut(x.rut).slice(-1)}`, razon_social: x.razon || fmtRut(x.rut), tipo: ['proveedor'] }).select('id, rut, razon_social, nombre_fantasia, tipo').single();
          if (error) throw new Error(`No se pudo crear el proveedor: ${error.message}`);
          t = data; porRut.set(limpioRut(x.rut), t);
        }
        if (d.cols.a_cuenta_de && d.cols.a_cuenta_de === t?.id) throw new Error('El tercero es el mismo proveedor que cobra: elige otro destino.');
        const doc = docTipoDe(x.td); const iva = doc === 'factura' ? x.iva ?? 0 : 0; const neto = x.total - iva;
        const concepto = `${x.razon ?? nombreTercero(t)} · ${(TIPOS_DTE[x.td] ?? 'Documento').replace(' electrónica', '')} N° ${x.folio}`;
        const { data: id, error } = await ctx.api.rpc('fin_registrar_repartido', {
          p_datos: { empresa_id: e, fecha: x.fecha, concepto, tercero_id: t?.id ?? null, doc_tipo: doc, doc_numero: String(x.folio), total: x.total, neto, iva, estado_pago: 'listo', archivo: f.ruta, adjuntos: [f.xml_ruta],
            dte: { td: String(x.td), folio: String(x.folio), fecha: x.fecha, rut: fmtRut(x.rut), razon: x.razon, neto: x.neto ?? null, iva: x.iva ?? null, exento: x.exento ?? null, otros: x.otros ?? null, total: x.total, items: x.items ?? [], origen: 'xml' } },
          p_partes: [{ destino: d.id, categoria_id: categoria.value, ...d.cols, total: x.total, neto, iva, items: [] }],
        });
        if (error) throw new Error(error.code === '23505' ? 'Esta factura ya estaba registrada en Gastos: descártala de la Bandeja.' : error.message);
        const { error: eb } = await ctx.api.from('fin_bandeja').update({ estado: 'registrado', registro_id: id }).eq('id', f.id);
        avisar(eb ? `Gasto registrado, pero no salió de la Bandeja: ${eb.message}` : `${nombreTercero(t) || x.razon} N° ${x.folio} por ${dinero(x.total)}: registrada en ${d.corto}.`, eb ? 'error' : 'ok');
        alRegistrar(f);
      } catch (err) { avisar(err.message, 'error'); b.disabled = false; b.classList.remove('cargando'); }
    };
    return el('div', { class: 'ban-rapido' }, destino.nodo, categoria, boton('Registrar', { icono: 'check', onclick: registrar }));
  };
  return { fila };
}
