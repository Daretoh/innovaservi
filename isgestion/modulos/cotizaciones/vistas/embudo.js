// Cotizaciones → Seguimiento (Cotizaciones 018, 2026-12-21, pedido de Enzo): las cotizaciones en cinco etapas con
// cuántas son y el monto neto en juego en cada una, para que ninguna enviada quede en el aire. Cada enviada muestra su
// próximo paso, la fecha, el responsable y el aviso que le toca (3, 7 y 15 días), todo desde la vista cot_por_seguir.
// Etapas: Borrador · Enviada sin respuesta · En conversación (el último contacto dice "lo piensa" o "pide cambios") ·
// Ganada (aceptada) · Perdida (rechazada, con su motivo de cot_perdidas). Ganadas y perdidas, del periodo elegido.
// Sin la migración 018 en la base: aviso arriba, responsable = quien la creó y sin botón Perdida.
import { el } from '../../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../../core/ui/tabla.js?v=8ba11047';
import { dinero, fechaCorta, hoyISO, diaLocal, sumarDias } from '../../../core/ui/formato.js?v=8ba11047';
import { SELECT_COT, totales, numeroTexto, verPatente } from '../datos.js?v=8ba11047';
import { cargarPorSeguir, anotarContacto, waSeguimiento, darPorPerdida, nombreMotivo } from '../seguir.js?v=8ba11047';

const ETAPAS = [
  ['borrador', 'Borrador', 'Sin enviar'], ['enviada', 'Enviada, sin respuesta', 'Esperando al cliente'],
  ['conversa', 'En conversación', 'Lo piensa o pide cambios'], ['ganada', 'Ganada', 'Aceptada'], ['perdida', 'Perdida', 'Rechazada'],
];
const PERIODOS = [['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['365', 'Último año']];
const VISIBLES = 8;   // tarjetas por columna antes de "Ver N más"
const filtro = { responsable: '', periodo: '90', abiertas: new Set() };

const haceDias = (que, d) => (d <= 0 ? `${que} hoy` : d === 1 ? `${que} ayer` : `${que} hace ${d} días`);
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5);

function cargarCss() {
  if (document.getElementById('cot-embudo-css')) return;
  document.head.append(el('link', { id: 'cot-embudo-css', rel: 'stylesheet', href: new URL('../embudo.css?v=8ba11047', import.meta.url).href }));
}

// Etapa de una cotización según su estado y el último contacto anotado
function etapaDe(c, seg) {
  if (c.estado === 'borrador') return 'borrador';
  if (c.estado === 'aceptada') return 'ganada';
  if (c.estado === 'rechazada') return 'perdida';
  return ['lo_piensa', 'pide_cambios'].includes(seg?.ultimo_resultado) ? 'conversa' : 'enviada';
}

// Aviso que corresponde: 1° a los 3 días de enviada, 2° a los 7 y 3° a los 15 (este último también al supervisor).
// Lo calcula la base (cot_por_seguir.aviso); el cálculo aquí es solo sin la migración 018.
function nivelAviso(c, seg) {
  if (seg && 'aviso' in seg) return seg.aviso ?? 0;
  if (!c.enviada_at || seg?.ultimo_resultado && seg.ultimo_resultado !== 'sin_respuesta') return 0;
  const d = diasEntre(diaLocal(c.enviada_at), hoyISO());
  return d >= 15 ? 3 : d >= 7 ? 2 : d >= 3 ? 1 : 0;
}

// Próximo paso: el anotado (018) o, si no hay, uno sugerido según cuántos contactos van. Si el auto ya está terminado
// o entregado en el taller y nadie ha anotado nada, lo que falta es la aprobación (OC), no preguntar si la revisó.
function pasoDe(c, seg, trabajoHecho = false) {
  if (trabajoHecho && !(seg?.contactos > 0)) return 'Trabajo hecho: pedir la OC o la aprobación';
  if (seg?.paso) return seg.paso;
  const n = seg?.contactos ?? 0;
  if (etapaDe(c, seg) === 'conversa') return 'Mandar lo que pidió y confirmar';
  return n === 0 ? 'Preguntar si la revisó' : n === 1 ? 'Segundo contacto: llamar' : 'Último intento o dar por perdida';
}

export default async function vista(ctx) {
  cargarCss();
  const desde = sumarDias(hoyISO(), -Number(filtro.periodo));
  const [{ data, error }, us, seguir, perd, resp] = await Promise.all([
    ctx.api.from('cot_cotizaciones').select(SELECT_COT).eq('empresa_id', ctx.empresa.id).is('deleted_at', null).is('madre_id', null)
      .or(`estado.in.(borrador,enviada),respondida_at.gte.${desde},and(respondida_at.is.null,fecha.gte.${desde})`).order('numero', { ascending: false }).limit(1000),
    ctx.api.rpc('cot_usuarios', { p_empresa: ctx.empresa.id }),
    cargarPorSeguir(ctx).catch(() => new Map()),
    ctx.api.from('cot_perdidas').select('cotizacion_id, motivo, nota, created_at').eq('empresa_id', ctx.empresa.id).order('created_at', { ascending: false }).limit(2000),
    ctx.api.rpc('cot_responsables', { p_empresa: ctx.empresa.id }),
  ]);
  if (error) throw error;
  const con018 = !perd.error;
  // Órdenes del taller ligadas (una enviada con orden ya tiene el auto en el taller: se muestra en su tarjeta)
  const idsOrden = [...new Set((data ?? []).flatMap((c) => c.cot_grupos.map((g) => g.orden_id)).filter(Boolean))];
  const ordenes = new Map();
  if (idsOrden.length && ctx.puede('taller', 'ver')) {
    const { data: os } = await ctx.api.from('tal_ordenes').select('id, numero, estado, cobrado').in('id', idsOrden);
    for (const o of os ?? []) ordenes.set(o.id, o);
  }
  const ESTADO_OT = { agendado: 'agendada', espera: 'en espera', proceso: 'en proceso', terminado: 'terminada', entregado: 'entregada', anulada: 'anulada' };
  // Último motivo de cada perdida
  const motivoDe = new Map();
  for (const m of perd.data ?? []) if (!motivoDe.has(m.cotizacion_id)) motivoDe.set(m.cotizacion_id, m);
  // Nombres: los de las personas (cot_responsables) por sobre los de las cuentas (cot_usuarios)
  const nombre = new Map([...(us.data ?? []), ...(resp.data ?? [])].map((u) => [u.user_id, u.nombre]));
  // Responsable: el del seguimiento (por omisión, el de la empresa o quien la creó); sin seguimiento, quien la creó
  const responsable = (c) => (c.seg && 'responsable' in c.seg ? c.seg.responsable : c.created_by) ?? null;
  const cerradaEn = (c) => (c.respondida_at ? diaLocal(c.respondida_at) : c.fecha);

  const filas = (data ?? []).map((c) => ({ ...c, neto: totales(c, c.cot_grupos, c.cot_lineas).neto, seg: seguir.get(c.id) }))
    .map((c) => ({ ...c, etapa: etapaDe(c, c.seg), aviso: nivelAviso(c, c.seg) }))
    .filter((c) => !['ganada', 'perdida'].includes(c.etapa) || cerradaEn(c) >= desde)
    .filter((c) => !filtro.responsable || responsable(c) === filtro.responsable);

  const editar = ctx.puede('cotizaciones', 'editar');
  const enJuego = filas.filter((c) => ['enviada', 'conversa'].includes(c.etapa)).reduce((s, c) => s + c.neto, 0);
  const atrasadas = filas.filter((c) => c.seg?.proximo && c.seg.proximo < hoyISO()).length;

  const personas = [...new Set((data ?? []).map((c) => responsable({ ...c, seg: seguir.get(c.id) })).filter(Boolean))];
  const selResp = el('select', { class: 'campo', 'aria-label': 'Responsable', onchange: (e) => { filtro.responsable = e.target.value; ctx.refrescar(); } },
    el('option', { value: '' }, 'Responsable: todos'), personas.map((id) => el('option', { value: id, selected: filtro.responsable === id }, nombre.get(id) ?? '—')));
  const selPer = el('select', { class: 'campo', 'aria-label': 'Periodo de ganadas y perdidas', onchange: (e) => { filtro.periodo = e.target.value; ctx.refrescar(); } },
    PERIODOS.map(([k, n]) => el('option', { value: k, selected: filtro.periodo === k }, n)));

  const tarjeta = (c) => {
    const s = c.seg;
    const atrasada = s?.proximo && s.proximo < hoyISO();
    const abierta = ['enviada', 'conversa'].includes(c.etapa);
    const detalle = c.cot_grupos.map((g) => [g.titulo, verPatente(g.patente)].filter(Boolean).join(' · ')).filter(Boolean).join(', ');
    const wa = abierta ? waSeguimiento(ctx, c) : null;
    const ots = [...new Set(c.cot_grupos.map((g) => g.orden_id).filter(Boolean))].map((id) => ordenes.get(id)).filter(Boolean);
    const dEnv = c.enviada_at ? diasEntre(diaLocal(c.enviada_at), hoyISO()) : null;
    let fecha = null;
    if (abierta && s?.proximo) {
      const d = diasEntre(hoyISO(), s.proximo);
      fecha = el('span', { class: `chip ${d < 0 ? 'chip-venc' : d === 0 ? 'chip-prox' : 'chip-pend'}` },
        d < 0 ? `Atrasada ${-d} ${-d === 1 ? 'día' : 'días'}` : d === 0 ? 'Hoy' : fechaCorta(s.proximo));
    }
    return el('div', { class: `emb-tarjeta${atrasada ? ' emb-atrasada' : ''}` },
      el('a', { class: 'emb-titulo', href: ctx.ruta('cotizaciones.editor', { id: c.id }) },
        el('strong', {}, `N° ${numeroTexto(c.numero)}`), el('strong', {}, dinero(c.neto))),
      el('span', {}, c.cliente_nombre || 'Sin cliente'),
      detalle ? el('span', { class: 'texto-chico texto-suave' }, detalle.length > 70 ? `${detalle.slice(0, 70)}…` : detalle) : null,
      c.etapa === 'borrador' ? el('span', { class: 'texto-chico texto-suave' }, haceDias('Creada', diasEntre(c.fecha, hoyISO()))) : null,
      abierta && ots.length ? el('span', { class: 'texto-chico texto-suave' }, `Con OT ${ots.map((o) => `${o.numero} (${o.cobrado ? 'cobrada' : ESTADO_OT[o.estado] ?? o.estado})`).join(', ')}`) : null,
      abierta ? el('span', { class: 'texto-chico emb-paso' }, icono('flecha', { tam: 12 }), pasoDe(c, s, ots.length > 0 && ots.every((o) => ['terminado', 'entregado'].includes(o.estado) || o.cobrado))) : null,
      abierta ? el('span', { class: 'texto-chico texto-suave' }, nombre.get(responsable(c)) ?? 'Sin responsable', ' · ',
        `${s?.contactos ?? 0} ${s?.contactos === 1 ? 'contacto' : 'contactos'}`) : null,
      abierta ? el('span', { class: 'emb-botones' }, fecha,
        dEnv != null ? el('span', { class: `chip ${c.aviso === 3 ? 'chip-venc' : c.aviso ? 'chip-prox' : 'chip-pend'}`, title: 'Avisos a los 3, 7 y 15 días de enviada (a los 15 también al supervisor)' }, haceDias('Enviada', dEnv)) : null) : null,
      c.etapa === 'perdida' ? el('span', { class: 'texto-chico texto-suave', title: motivoDe.get(c.id)?.nota ?? '' },
        motivoDe.get(c.id) ? `Motivo: ${nombreMotivo[motivoDe.get(c.id).motivo]}${motivoDe.get(c.id).nota ? ` · ${motivoDe.get(c.id).nota}` : ''}` : 'Sin motivo anotado') : null,
      abierta && editar ? el('span', { class: 'emb-botones' },
        wa ? el('a', { class: 'boton boton-chico', href: wa, target: '_blank', rel: 'noopener' }, icono('chat', { tam: 14 }), 'WhatsApp') : null,
        boton('Anotar', { class: 'boton boton-secundario boton-chico', onclick: () => anotarContacto(ctx, c, () => ctx.refrescar(), s) }),
        con018 ? boton('Perdida', { class: 'boton boton-secundario boton-chico', onclick: () => darPorPerdida(ctx, c, () => ctx.refrescar()) }) : null) : null);
  };

  const columna = ([k, titulo, sub]) => {
    const lista = filas.filter((c) => c.etapa === k);
    // Primero lo más urgente: atrasadas y próximas; en ganadas y perdidas, lo más reciente
    lista.sort((a, b) => (['enviada', 'conversa'].includes(k) ? (a.seg?.proximo ?? '9') .localeCompare(b.seg?.proximo ?? '9') : b.numero - a.numero));
    const total = lista.reduce((s, c) => s + c.neto, 0);
    const todas = filtro.abiertas.has(k);
    const extra = k === 'perdida' ? motivos(lista) : null;
    return el('div', { class: `emb-columna emb-col-${k}` },
      el('header', { class: 'emb-cab' }, el('strong', {}, titulo), el('span', { class: 'emb-cab-monto' }, dinero(total)),
        el('span', { class: 'texto-chico texto-suave' }, `${lista.length} ${lista.length === 1 ? 'cotización' : 'cotizaciones'} · ${sub}`)),
      extra,
      lista.length ? (todas ? lista : lista.slice(0, VISIBLES)).map(tarjeta) : el('p', { class: 'texto-chico texto-suave' }, 'Nada aquí'),
      lista.length > VISIBLES ? el('button', { type: 'button', class: 'emb-mas', onclick: () => { todas ? filtro.abiertas.delete(k) : filtro.abiertas.add(k); ctx.refrescar(); } },
        todas ? 'Ver menos' : `Ver ${lista.length - VISIBLES} más`) : null);
  };

  // Pérdidas por motivo (con 018; las antiguas no tienen)
  function motivos(lista) {
    if (!lista.length) return null;
    const cuenta = new Map();
    for (const c of lista) { const m = motivoDe.get(c.id)?.motivo ?? 'sin'; cuenta.set(m, (cuenta.get(m) ?? 0) + 1); }
    const nombreM = { ...nombreMotivo, sin: 'Sin motivo anotado' };
    return el('div', { class: 'emb-motivos texto-chico' }, [...cuenta].sort((a, b) => b[1] - a[1]).map(([m, n]) => el('span', {}, el('span', {}, nombreM[m] ?? m), el('strong', {}, String(n)))));
  }

  return el('section', { class: 'listado' },
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Seguimiento de cotizaciones'),
      el('div', { class: 'emb-filtros' }, selResp, selPer)),
    con018 ? null : el('p', { class: 'emb-previa texto-chico' }, el('strong', {}, 'Falta instalar Cotizaciones 018. '),
      'Sin ella el responsable es quien creó la cotización y no se puede dar por perdida con su motivo.'),
    el('div', { class: 'resumen-chips' },
      el('span', { class: 'chip chip-prox' }, `En juego ${dinero(enJuego)} neto`),
      atrasadas ? el('span', { class: 'chip chip-venc' }, atrasadas === 1 ? '1 atrasada' : `${atrasadas} atrasadas`) : null,
      el('span', { class: 'texto-suave texto-chico' }, 'En juego = enviadas sin respuesta + en conversación')),
    el('div', { class: 'emb-tablero' }, ETAPAS.map(columna)));
}
