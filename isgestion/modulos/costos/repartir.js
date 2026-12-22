// Reparto de un gasto ya cargado (Costos 025, 2026-12-15): en la ficha del gasto muestra sus destinos y permite
// repartirlo, cambiar el reparto o juntarlo en uno solo, con las mismas posiciones del lector (posiciones.js).
// fin_repartir revisa permiso, montos, inventario, servicios del taller y meses cerrados.
import { el } from '../../core/ui/dom.js?v=a871fc9a';
import { boton } from '../../core/ui/tabla.js?v=a871fc9a';
import { avisar } from '../../core/ui/aviso.js?v=a871fc9a';
import { dinero } from '../../core/ui/formato.js?v=a871fc9a';
import { esRepartido } from './datos.js?v=a871fc9a';
import { CON_POSICIONES, bloquePosiciones, cargarDestinos, destinoDeFila } from './posiciones.js?v=a871fc9a';

export async function seccionReparto(ctx, r, base, puedeGuardar) {
  if (!r || r.tipo !== 'gasto' || r.remu_ref || (!CON_POSICIONES && !esRepartido(r))) return null;
  const raiz = r.parte_de ?? r.id;
  const { data, error } = await ctx.api.from('fin_registros').select('*').or(`id.eq.${raiz},parte_de.eq.${raiz}`).is('deleted_at', null);
  if (error) return el('p', { class: 'texto-error' }, error.message);
  const n = (x) => { const k = Math.min(...(x.posiciones?.items ?? []).map((i) => (i.n < 0 ? 1e6 : i.n))); return Number.isFinite(k) ? k : 1e7; };
  const partes = data.sort((a, b) => n(a) - n(b) || (b.id === raiz) - (a.id === raiz));
  const principal = partes.find((x) => x.id === raiz) ?? r;
  const total = principal.doc_total ?? principal.total; const neto = principal.doc_neto ?? principal.neto;
  const caja = el('div', { class: 'ficha doc-grupo' });

  // Nombres de los destinos de hoy
  const idsFaena = partes.map((x) => x.faena_id).filter(Boolean); const idsCot = partes.map((x) => x.cot_grupo_id).filter(Boolean);
  const [fae, cot] = partes.length > 1 ? await Promise.all([
    idsFaena.length && ctx.puede('ope', 'ver') ? ctx.api.from('ope_faenas').select('id, titulo').in('id', idsFaena) : { data: [] },
    idsCot.length && ctx.puede('cotizaciones', 'ver') ? ctx.api.from('cot_grupos').select('id, cot_cotizaciones(numero)').in('id', idsCot) : { data: [] }]) : [{ data: [] }, { data: [] }];
  const nombre = (x) => {
    if (x.cot_grupo_id) return `Cotización ${(cot.data ?? []).find((g) => g.id === x.cot_grupo_id)?.cot_cotizaciones?.numero ?? ''}`.trim();
    const t = x.a_cuenta_de ? base.terceros.find((y) => y.id === x.a_cuenta_de) : null;
    return x.a_cuenta_de ? `A cuenta de ${t?.nombre_fantasia || t?.razon_social || 'un tercero'}` : x.patente ?? (x.faena_id ? (fae.data ?? []).find((f) => f.id === x.faena_id)?.titulo ?? 'Faena'
      : x.documento_id || x.posiciones?.destino?.startsWith('inv:') ? 'Inventario' : 'Gasto general');
  };

  const guardar = async (ev, pedir, corregidos = () => null) => {
    const b = ev.currentTarget; b.disabled = true; b.classList.add('cargando');
    try {
      const nuevas = pedir();
      const { data: id, error: e2 } = await ctx.api.rpc('fin_repartir', { p_registro: raiz, p_partes: nuevas });
      if (e2) throw new Error(e2.message);
      // Un solo destino no guarda posiciones: los nombres y montos corregidos quedan en el detalle del documento
      const items = nuevas.length === 1 ? corregidos() : null;
      if (items) { const { error: e3 } = await ctx.api.from('fin_registros').update({ dte: { ...(principal.dte ?? {}), items } }).eq('id', id); if (e3) throw new Error(e3.message); }
      avisar(nuevas.length > 1 ? `Repartido en ${nuevas.length} destinos que suman ${dinero(total)}.` : 'Quedó en un solo destino.');
      if (r.id === id) ctx.refrescar(); else location.hash = ctx.ruta('costos.registro', { id });   // la parte abierta puede no existir ya
    } catch (err) { avisar(err.message, 'error'); b.disabled = false; b.classList.remove('cargando'); }
  };

  const editar = async (ev) => {
    const b = ev.currentTarget; b.disabled = true; b.classList.add('cargando');
    try {
      const conEntrada = partes.filter((x) => x.documento_id).map((x) => x.documento_id);
      const [{ inv, destinos }, docs] = await Promise.all([cargarDestinos(ctx, base),
        conEntrada.length && ctx.puede('inventario', 'ver') ? ctx.api.from('inv_documentos').select('id, almacen_id').in('id', conEntrada) : { data: [] }]);
      const destinoDe = new Map(partes.map((x) => [x.id, destinoDeFila(x, destinos, (docs.data ?? []).find((d) => d.id === x.documento_id)?.almacen_id ?? null)]));
      const categorias = base.categorias.filter((c) => c.clase !== 'ingreso' && (c.activo || partes.some((x) => x.categoria_id === c.id)));
      const bloque = bloquePosiciones(ctx, { destinos, categorias, categoriaInicial: partes.length === 1 ? principal.categoria_id : '', destinoInicial: partes.length === 1 ? destinoDe.get(principal.id) : null, inv });
      const montos = { neto, iva: total - neto, total }; const factura = principal.doc_tipo === 'factura';
      if (partes.length === 1) bloque.pos.cargar(principal.dte?.items ?? [], montos, factura);
      else {
        const completas = partes.every((x) => x.posiciones?.items?.length);
        const lista = partes.flatMap((x, i) => (completas ? x.posiciones.items : [{ n: i, nombre: x.concepto, cant: 1, monto: x.neto }])
          .map((p) => ({ item: p.n, nombre: p.nombre, cant: p.cant, monto: p.monto, destino: destinoDe.get(x.id), categoria: x.categoria_id })));
        bloque.pos.cargarReparto(lista.sort((a, c) => (a.item < 0 ? 1e6 : a.item) - (c.item < 0 ? 1e6 : c.item)), montos, factura);
      }
      caja.replaceChildren(el('h2', {}, partes.length > 1 ? 'Cambiar reparto' : 'Repartir en varios destinos'),
        el('p', { class: 'texto-suave texto-chico' }, `Documento de ${dinero(total)}. Los destinos siempre suman ese total.`),
        bloque.nodo,
        el('div', { class: 'listado-acciones' }, boton('Guardar reparto', { icono: 'check', tipo: 'primario', onclick: (e) => guardar(e, () => bloque.partes(principal.concepto), () => bloque.pos.corregidos()) }), boton('Cancelar', { onclick: pintar })));
    } catch (err) { avisar(err.message, 'error'); b.disabled = false; b.classList.remove('cargando'); }
  };

  // Todo a un destino: el de la parte más grande (dice cuál) y pide un segundo toque
  const juntar = (ev) => {
    const b = ev.currentTarget; const m = partes.reduce((a, x) => (x.total > a.total ? x : a));
    if (b.dataset.seguro !== '1') {
      b.dataset.seguro = '1'; b.textContent = `Toca de nuevo: todo a ${nombre(m)}`;
      setTimeout(() => { if (b.isConnected && !b.disabled) { b.dataset.seguro = ''; b.textContent = 'Juntar en un solo gasto'; } }, 4000);
      return;
    }
    guardar(ev, () => [{ destino: m.posiciones?.destino ?? 'general', categoria_id: m.categoria_id, patente: m.patente, orden_id: m.orden_id, faena_id: m.faena_id, a_cuenta_de: m.a_cuenta_de, cot_grupo_id: m.cot_grupo_id,
      total, neto, iva: total - neto, items: [] }]);
  };

  function pintar() {
    if (partes.length < 2) {
      caja.replaceChildren(el('div', { class: 'listado-cabecera' }, el('h2', {}, '¿Va a más de un destino?'),
        puedeGuardar ? boton('Repartir', { icono: 'lista', onclick: editar }) : null),
      el('p', { class: 'texto-suave texto-chico' }, 'Si la factura trae cosas para distintos vehículos, para bodega o para un tercero, repártela: se paga y se cuadra como una sola.'));
      return;
    }
    caja.replaceChildren(...[
      el('div', { class: 'listado-cabecera' }, el('h2', {}, `Repartida en ${partes.length} destinos`),
        puedeGuardar && CON_POSICIONES ? el('div', { class: 'listado-acciones' }, boton('Cambiar reparto', { icono: 'editar', onclick: editar }), boton('Juntar en un solo gasto', { onclick: juntar })) : null),
      el('p', { class: 'texto-suave texto-chico' }, `El documento es de ${dinero(total)}. La fecha, el proveedor, el pago y el archivo son de todo el documento: al cambiarlos aquí, cambian en todos sus destinos. Eliminar saca el documento completo.`),
      el('div', { class: 'fin-partes' }, partes.map((x) => el(x.id === r.id ? 'div' : 'a', x.id === r.id ? { class: 'fin-parte-actual' } : { class: 'fin-parte', href: ctx.ruta('costos.registro', { id: x.id }) },
        el('span', {}, el('strong', {}, nombre(x)), ` · ${base.categoriaDe.get(x.categoria_id)?.nombre ?? ''}`,
          el('span', { class: 'texto-suave texto-chico' }, ` ${(x.posiciones?.items ?? []).map((i) => i.nombre).join(', ')}`), x.id === r.id ? el('span', { class: 'chip chip-prox' }, 'Esta') : null),
        el('strong', {}, dinero(x.total)))))].filter(Boolean));
  }
  pintar();
  return caja;
}
