// Catálogo → Revisión de cotizaciones (Catálogo 1.4, sin migración): cada cotización con equipamiento, cuánto
// dejó y qué le faltó (sin costo, sin envío, sin instalación, descuento bajo el objetivo…). Solo lectura.
// Pide costos del Catálogo (aprobar) y ver Cotizaciones.
import { el } from '../../../core/ui/dom.js?v=1c7183aa';
import { icono } from '../../../core/ui/iconos.js?v=1c7183aa';
import { boton } from '../../../core/ui/tabla.js?v=1c7183aa';
import { avisar } from '../../../core/ui/aviso.js?v=1c7183aa';
import { dinero, fechaLarga } from '../../../core/ui/formato.js?v=1c7183aa';
import { exportarExcel } from '../../../core/excel.js?v=1c7183aa';
import { cargarEstilos, nombreVersion, todas } from '../datos.js?v=1c7183aa';
import { fmtPct } from '../costeo.js?v=1c7183aa';
import { cargarIndice, reconocer, revisarLinea, FALTAS } from '../revision.js?v=1c7183aa';

const filtro = { meses: 6, estado: 'enviadas', soloFaltas: true, falta: '', texto: '' };   // se mantiene al refrescar
const ESTADO = { borrador: ['Borrador', 'chip-pend'], enviada: ['Enviada', 'chip-prox'], aceptada: ['Aceptada', 'chip-ok'], rechazada: ['Rechazada', 'chip-na'] };
const numeroTexto = (n) => String(n).padStart(6, '0');
const pctTexto = (v) => (v == null ? '—' : fmtPct(Math.round(v * 10) / 10));

export default async function vista(ctx) {
  cargarEstilos();
  const titulo = el('h1', {}, icono('grafico'), ' Revisión de cotizaciones');
  if (!ctx.puede('catalogo', 'aprobar') || !ctx.puede('cotizaciones', 'ver')) {
    return el('section', { class: 'listado' }, titulo, el('p', {}, 'Esta pantalla necesita el permiso de costos del Catálogo (aprobar) y ver Cotizaciones.'));
  }
  const [indice, cots] = await Promise.all([
    cargarIndice(ctx),
    todas(() => ctx.api.from('cot_cotizaciones')
      .select('id, numero, fecha, estado, cliente_nombre, madre_id, cot_grupos(id, titulo, patente), cot_lineas(id, grupo_id, tipo, descripcion, cantidad, precio, desc_pct, costos)')
      .eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('fecha', { ascending: false }).order('id')),
  ]);

  // ---- Revisar cada cotización (las hijas de una cotización del mes se ven en la madre)
  let serviciosSinCosto = 0; let serviciosConCosto = 0;
  const revisadas = [];
  for (const c of cots.filter((x) => !x.madre_id)) {
    const vehiculo = new Map((c.cot_grupos ?? []).map((g) => [g.id, g.titulo ?? '']));
    const lineas = [];
    for (const l of (c.cot_lineas ?? []).filter((x) => x.tipo === 'item' && Number(x.precio) > 0)) {
      const match = reconocer(indice, l.descripcion, vehiculo.get(l.grupo_id));
      const r = revisarLinea(l, match, indice.objetivo);
      if (match) lineas.push({ l, r });
      else if (r.anotado > 0) { serviciosConCosto++; lineas.push({ l, r }); } else serviciosSinCosto++;
    }
    if (!lineas.some((x) => x.r.match)) continue;   // sin equipamiento: no es de esta revisión
    // Un costo de todo el vehículo anotado en una línea (ej. rollo de PPF) no cuenta en la ganancia ni en lo que faltó
    const conCosto = lineas.filter((x) => x.r.costo != null && !x.r.faltas.includes('compartido'));
    const venta = conCosto.reduce((s, x) => s + x.r.venta, 0);
    const costo = conCosto.reduce((s, x) => s + x.r.costo, 0);
    const faltas = [...new Set(lineas.flatMap((x) => x.r.faltas))];
    revisadas.push({ c, lineas, venta, costo, margen: venta ? ((venta - costo) / venta) * 100 : null,
      falta: conCosto.reduce((s, x) => s + x.r.falta, 0), faltas, sinCosto: lineas.filter((x) => x.r.costo == null).length });
  }

  const cuerpo = el('div', { class: 'cr-lista' });
  const resumen = el('div', { class: 'cp-estados', role: 'group', 'aria-label': 'Qué faltó' });
  const cifras = el('div', { class: 'cr-cifras' });

  const desde = () => { if (!filtro.meses) return ''; const d = new Date(); d.setMonth(d.getMonth() - filtro.meses); return d.toISOString().slice(0, 10); };
  const enPeriodo = () => {
    const d = desde(); const q = filtro.texto.trim().toLowerCase();
    return revisadas.filter((x) => (!d || x.c.fecha >= d)
      && (filtro.estado === 'todas' || (filtro.estado === 'enviadas' ? ['enviada', 'aceptada'].includes(x.c.estado) : x.c.estado === filtro.estado))
      && (!q || [numeroTexto(x.c.numero), x.c.cliente_nombre, ...x.lineas.map((y) => y.l.descripcion)].join(' ').toLowerCase().includes(q)));
  };

  function pintar() {
    const base = enPeriodo();
    const lista = base.filter((x) => (!filtro.soloFaltas || x.faltas.length) && (!filtro.falta || x.faltas.includes(filtro.falta)));
    // Cifras del período
    const lineas = base.flatMap((x) => x.lineas.filter((y) => y.r.match));
    const anotadas = lineas.filter((y) => y.r.anotado > 0).length;
    const conCosto = base.filter((x) => x.venta);
    const venta = conCosto.reduce((s, x) => s + x.venta, 0);
    const ganancia = venta - conCosto.reduce((s, x) => s + x.costo, 0);
    const aceptadas = base.filter((x) => x.c.estado === 'aceptada');
    const dejaste = aceptadas.reduce((s, x) => s + x.falta, 0);
    const cifra = (n, t, extra = null, clase = '') => el('div', { class: `cr-cifra ${clase}` }, el('strong', {}, n), el('span', {}, t), extra ? el('small', {}, extra) : null);
    cifras.replaceChildren(
      cifra(String(base.length), 'cotizaciones con equipamiento'),
      cifra(lineas.length ? `${Math.round((anotadas / lineas.length) * 100)} %` : '—', 'de las líneas con su costo anotado', `${anotadas} de ${lineas.length}`, anotadas < lineas.length / 2 ? 'cr-mal' : ''),
      cifra(venta ? pctTexto((ganancia / venta) * 100) : '—', 'ganancia del equipamiento', indice.objetivo != null ? `quieres ${fmtPct(indice.objetivo)}` : 'falta el objetivo en las reglas',
        venta && indice.objetivo != null && (ganancia / venta) * 100 < indice.objetivo ? 'cr-mal' : ''),
      cifra(dinero(dejaste), 'faltó cobrar en las aceptadas', 'para llegar al objetivo', dejaste ? 'cr-mal' : ''));
    // Qué faltó (filtra)
    const cuenta = new Map();
    for (const x of base) for (const f of x.faltas) cuenta.set(f, (cuenta.get(f) ?? 0) + 1);
    resumen.replaceChildren(...Object.keys(FALTAS).filter((f) => cuenta.get(f)).map((f) => el('button', {
      type: 'button', class: 'cp-estado', 'aria-pressed': String(filtro.falta === f),
      onclick: () => { filtro.falta = filtro.falta === f ? '' : f; pintar(); },
    }, el('strong', {}, String(cuenta.get(f))), el('span', {}, FALTAS[f][0]))));
    if (!lista.length) {
      cuerpo.replaceChildren(el('div', { class: 'cat-vacio' }, icono('check', { tam: 28 }), el('p', {}, base.length ? 'Ninguna cotización de este filtro tiene algo que revisar.' : 'No hay cotizaciones con productos del catálogo en este período.')));
      return;
    }
    cuerpo.replaceChildren(...lista.map((x) => tarjeta(ctx, x, indice)));
  }

  // ---- Filtros
  const sel = (opciones, k, etiqueta) => {
    const s = el('select', { class: 'campo', 'aria-label': etiqueta }, opciones.map(([v, t]) => el('option', { value: v, selected: String(filtro[k]) === String(v) }, t)));
    s.addEventListener('change', () => { filtro[k] = k === 'meses' ? Number(s.value) : s.value; pintar(); });
    return s;
  };
  const buscar = el('input', { class: 'campo', type: 'search', placeholder: 'Buscar N°, cliente o producto', value: filtro.texto, 'aria-label': 'Buscar' });
  buscar.addEventListener('input', () => { filtro.texto = buscar.value; pintar(); });
  const soloFaltas = Object.assign(el('input', { type: 'checkbox' }), { checked: filtro.soloFaltas });
  soloFaltas.addEventListener('change', () => { filtro.soloFaltas = soloFaltas.checked; pintar(); });

  pintar();
  return el('section', { class: 'listado cp' },
    el('header', { class: 'listado-cabecera' },
      el('div', {}, titulo, el('p', { class: 'texto-suave cp-bajada' }, 'Las cotizaciones con productos del catálogo: cuánto dejaron y qué les faltó. Si una línea no tiene costo anotado se usa el del catálogo de hoy.')),
      el('div', { class: 'listado-acciones' }, ctx.puede('catalogo', 'exportar') ? boton('Excel', { icono: 'descargar', onclick: () => excel(ctx, enPeriodo()) }) : null)),
    cifras,
    el('div', { class: 'cp-filtros' },
      sel([[3, 'Últimos 3 meses'], [6, 'Últimos 6 meses'], [12, 'Último año'], [0, 'Todo']], 'meses', 'Período'),
      sel([['enviadas', 'Enviadas y aceptadas'], ['aceptada', 'Solo aceptadas'], ['rechazada', 'Rechazadas'], ['borrador', 'Borradores'], ['todas', 'Todas']], 'estado', 'Estado'),
      buscar, el('label', { class: 'casilla' }, soloFaltas, 'Solo las que tienen algo que revisar')),
    resumen,
    cuerpo,
    serviciosSinCosto ? el('p', { class: 'cr-nota' }, icono('alerta', { tam: 16 }),
      ` Además hay ${serviciosSinCosto} líneas de trabajos del taller (pintura, PPF, cerámico…) sin costo anotado${serviciosConCosto ? ` y ${serviciosConCosto} con costo` : ''}: sin el costo no se sabe si ganan. Se anota con el botón Costo de cada línea.`) : null);
}

// ---- Una cotización: resumen y sus líneas
function tarjeta(ctx, x, indice) {
  const [est, chip] = ESTADO[x.c.estado] ?? [x.c.estado, 'chip-na'];
  const malo = x.faltas.includes('perdida') ? 'mal' : x.faltas.some((f) => ['bajo', 'descuento'].includes(f)) ? 'bajo' : x.faltas.length ? 'falta' : 'bien';
  return el('details', { class: `tarjeta cr-cot cr-est-${malo}` },
    el('summary', {},
      el('div', { class: 'cr-cab' },
        el('a', { href: ctx.ruta('cotizaciones.editor', { id: x.c.id }), onclick: (ev) => ev.stopPropagation() }, el('strong', {}, `N° ${numeroTexto(x.c.numero)}`)),
        el('span', { class: 'texto-suave' }, fechaLarga(x.c.fecha)),
        el('span', { class: 'cr-cliente' }, x.c.cliente_nombre ?? ''),
        el('span', { class: `chip ${chip}` }, est)),
      el('div', { class: 'cr-num' },
        x.venta ? [el('span', {}, 'Ganó ', el('strong', {}, pctTexto(x.margen))), el('span', { class: 'texto-suave texto-chico' }, `${dinero(x.venta - x.costo)} de ${dinero(x.venta)}`)] : el('span', { class: 'texto-suave' }, 'Sin costo'),
        x.falta ? el('span', { class: 'cr-falta' }, `Faltó cobrar ${dinero(x.falta)}`) : null),
      el('div', { class: 'cr-chips' }, x.faltas.map((f) => el('span', { class: `chip ${FALTAS[f][1]}` }, FALTAS[f][0])))),
    el('div', { class: 'tabla-contenedor' }, el('table', { class: 'tabla cr-lineas' },
      el('thead', {}, el('tr', {}, [['Línea'], ['Vendiste a', 'num'], ['Te costó', 'num'], ['Ganaste', 'num'], ['Para ganar lo que quieres', 'num'], ['Qué faltó']].map(([t, c]) => el('th', { class: c ?? '' }, t)))),
      el('tbody', {}, x.lineas.map(({ l, r }) => el('tr', {},
        el('td', {}, el('strong', {}, l.descripcion),
          r.match ? el('div', { class: 'texto-suave texto-chico' }, `${r.match.dudoso ? '¿Es ' : 'Catálogo: '}${r.match.p.nombre}${r.match.v ? ` · ${nombreVersion(r.match.v)}` : ''}${r.match.dudoso ? '?' : ''}${r.match.estimado ? ' (camioneta más barata)' : ''}`) : el('div', { class: 'texto-suave texto-chico' }, 'Trabajo del taller'),
          Number(l.cantidad) !== 1 ? el('div', { class: 'texto-suave texto-chico' }, `${Number(l.cantidad)} unidades`) : null),
        el('td', { class: 'num' }, dinero(r.venta), Number(l.desc_pct) ? el('div', { class: 'texto-suave texto-chico' }, `con ${fmtPct(Number(l.desc_pct))} de descuento`) : null),
        el('td', { class: 'num' }, r.costo != null ? [dinero(r.costo), el('div', { class: 'texto-suave texto-chico' }, r.fuente === 'anotado' ? detalleAnotado(l) : 'catálogo de hoy')] : '—'),
        el('td', { class: 'num' }, r.margen != null ? [el('strong', { class: r.margen < 0 ? 'texto-error' : '' }, dinero(r.venta - r.costo)), el('div', { class: 'texto-suave texto-chico' }, pctTexto(r.margen))] : '—'),
        el('td', { class: 'num' }, r.debio != null && !r.faltas.includes('compartido') ? [dinero(r.debio), el('div', { class: 'texto-suave texto-chico' }, r.objetivo != null ? `ganando ${fmtPct(r.objetivo)}` : '')] : '—'),
        el('td', {}, el('div', { class: 'cr-chips' }, r.faltas.length ? r.faltas.map((f) => el('span', { class: `chip ${FALTAS[f][1]}`, title: ayuda(f, r) }, FALTAS[f][0])) : el('span', { class: 'chip chip-ok' }, 'Bien')))))))),
    x.sinCosto ? el('p', { class: 'texto-suave texto-chico' }, `${x.sinCosto} línea${x.sinCosto === 1 ? '' : 's'} sin costo en ninguna parte.`) : null,
    indice.objetivo == null ? el('p', { class: 'texto-suave texto-chico' }, 'Pon la ganancia que quieres en Precios y proveedores → reglas, fila General.') : null);
}

const detalleAnotado = (l) => (l.costos ?? []).map((c) => `${c.desc ?? c.descripcion ?? c.tipo ?? 'costo'} ${dinero(c.monto)}`).join(' + ');

function ayuda(f, r) {
  const c = r.match?.calc;
  return {
    perdida: 'Lo que costó es más que lo que se cobró.',
    bajo: `Ganó ${pctTexto(r.margen)}; el objetivo es ${fmtPct(r.objetivo)}.`,
    descuento: `Sin el descuento ganaba lo que se quiere; con él queda en ${pctTexto(r.margen)}.`,
    sin_costo: r.delCatalogo != null ? `No se anotó el costo; con el catálogo de hoy sería ${dinero(r.delCatalogo)}.` : 'No se anotó el costo.',
    sin_catalogo: 'El producto está en el catálogo pero sin precio de proveedor.',
    sin_envio: c ? `El catálogo suma ${dinero(c.envio)} de envío por unidad.` : '',
    sin_inst: c ? `El catálogo suma ${dinero(c.inst.monto)} de instalación por unidad.` : '',
    costo_subio: `Se anotó ${dinero(r.anotado)}; hoy el catálogo dice ${dinero(r.delCatalogo)}.`,
    compartido: 'El costo es más que la venta: puede ser un material de todo el vehículo (ej. rollo de PPF) anotado en una sola línea.',
  }[f];
}

async function excel(ctx, lista) {
  try {
    await exportarExcel(ctx, {
      titulo: 'Revisión de cotizaciones', subtitulo: 'Valores netos · ganancia sobre la venta', nombre: 'revision-cotizaciones',
      columnas: ['N°', 'Fecha', 'Cliente', 'Estado', 'Línea', 'Producto del catálogo', { t: 'Vendiste a', tipo: 'dinero' }, { t: 'Descuento', tipo: 'pct' },
        { t: 'Te costó', tipo: 'dinero' }, 'Costo de', { t: 'Ganaste', tipo: 'dinero' }, { t: 'Ganancia', tipo: 'pct' }, { t: 'Objetivo', tipo: 'pct' },
        { t: 'Para ganar lo que quieres', tipo: 'dinero' }, 'Qué faltó'],
      filas: lista.flatMap((x) => x.lineas.map(({ l, r }) => [numeroTexto(x.c.numero), fechaLarga(x.c.fecha), x.c.cliente_nombre ?? '', ESTADO[x.c.estado]?.[0] ?? x.c.estado,
        l.descripcion, r.match ? `${r.match.p.nombre}${r.match.v ? ` · ${nombreVersion(r.match.v)}` : ''}` : '', r.venta, Number(l.desc_pct) / 100,
        r.costo, r.fuente === 'anotado' ? 'anotado' : r.fuente ? 'catálogo de hoy' : '', r.costo != null ? r.venta - r.costo : null,
        r.margen != null ? r.margen / 100 : null, r.objetivo != null ? r.objetivo / 100 : null, r.debio, r.faltas.map((f) => FALTAS[f][0]).join(' · ')])),
    });
    avisar('Excel descargado.');
  } catch (e) { avisar(e.message, 'error'); }
}
