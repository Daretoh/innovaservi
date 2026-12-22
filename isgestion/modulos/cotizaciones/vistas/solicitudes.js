// Cotizaciones → Solicitudes (Cotizaciones 015, 2026-12-04, pedido de Enzo): lo que llega del chat de la web de la
// empresa (servicio, lugar, plazo, qué hay que hacer, nombre y empresa, contacto) con su número SC-<n>. Las nuevas
// cuentan en la burbuja del menú; al abrir una se revisa, se pasa a cotización o se descarta. Quien edita Cotizaciones
// ve aquí el enlace (token) que usa la web: la Edge Function pública cot-solicitud.
import { el } from '../../../core/ui/dom.js?v=a871fc9a';
import { icono } from '../../../core/ui/iconos.js?v=a871fc9a';
import { listado, boton } from '../../../core/ui/tabla.js?v=a871fc9a';
import { avisar } from '../../../core/ui/aviso.js?v=a871fc9a';
import { fechaLarga, diaLocal, telefono } from '../../../core/ui/formato.js?v=a871fc9a';
import { panelVisitas } from '../visitas-web.js?v=a871fc9a';
import { ESTADOS_SOL, codigoSol, chipSol, avisarMenu } from '../solicitudes.js?v=a871fc9a';

const filtro = { estado: 'atender' };

export default async function vista(ctx) {
  let q = ctx.api.from('cot_solicitudes').select('*')
    .eq('empresa_id', ctx.empresa.id).order('numero', { ascending: false }).limit(500);
  if (filtro.estado === 'atender') q = q.in('estado', ['nueva', 'revision']);
  else if (filtro.estado !== 'todas') q = q.eq('estado', filtro.estado);
  const { data, error } = await q;
  // Sin la migración Cotizaciones 015 en la base: aviso claro en vez del error de PostgREST
  if (error?.code === 'PGRST205' || /cot_solicitudes/.test(error?.message ?? '')) {
    return el('section', { class: 'listado' }, el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Solicitudes de cotización')),
      el('div', { class: 'estado-vacio' }, icono('chat', { tam: 28 }), el('h2', {}, 'Todavía no está activa'),
        el('p', { class: 'texto-suave' }, 'Falta instalar las solicitudes de cotización en la base de datos (Cotizaciones 015).')));
  }
  if (error) throw error;
  avisarMenu();
  const filas = data ?? [];

  const segmento = el('div', { class: 'segmento', role: 'group', 'aria-label': 'Estado' },
    [['atender', 'Por atender'], ...ESTADOS_SOL, ['todas', 'Todas']].map(([k, n]) =>
      el('button', { type: 'button', 'aria-pressed': String(filtro.estado === k), onclick: () => { filtro.estado = k; ctx.refrescar(); } }, n)));
  const acciones = [segmento];
  if (ctx.puede('cotizaciones', 'editar')) acciones.push(boton('Enlace del chat web', { icono: 'enlace', onclick: () => enlaceWeb(ctx) }));

  const ficha = (s) => ctx.ruta('cotizaciones.solicitud', { id: s.id });
  const lista = listado({
    titulo: 'Solicitudes de cotización',
    filas,
    acciones,
    vacio: filtro.estado === 'atender' ? 'No hay solicitudes por atender.' : 'No hay solicitudes.',
    alFila: (s) => { location.hash = ficha(s); },
    columnas: [
      { titulo: 'N°', valor: (s) => el('a', { href: ficha(s) }, s.estado === 'nueva' ? el('strong', {}, codigoSol(s.numero)) : codigoSol(s.numero)) },
      { titulo: 'Fecha', valor: (s) => fechaLarga(diaLocal(s.created_at)) },
      { titulo: 'Quién', valor: (s) => el('span', {}, s.nombre, s.empresa_cliente ? el('span', { class: 'texto-chico texto-suave' }, el('br'), s.empresa_cliente) : null) },
      { titulo: 'Qué necesita', valor: (s) => el('span', { class: 'cot-lista-detalle' }, [s.servicio, s.lugar].filter(Boolean).join(' · '),
        s.detalle ? el('span', { class: 'texto-chico texto-suave' }, el('br'), s.detalle.length > 120 ? `${s.detalle.slice(0, 120)}…` : s.detalle) : null) },
      { titulo: 'Plazo', valor: (s) => s.plazo ?? '' },
      { titulo: 'Llegó por', valor: (s) => s.llego_por ?? '' },
      { titulo: 'Contacto', valor: (s) => el('span', { class: 'texto-chico' }, s.telefono ? telefono(s.telefono) : '', s.telefono && s.correo ? el('br') : null, s.correo ?? '') },
      { titulo: 'Estado', valor: (s) => chipSol(s.estado) },
    ],
  });
  lista.insertBefore(el('p', { class: 'texto-suave texto-chico' },
    'Llegan del chat de la página web. Ábrela para revisarla, pasarla a cotización o descartarla. Las nuevas se cuentan en el menú.'), lista.children[1]);
  const visitas = await panelVisitas(ctx);
  if (visitas) lista.append(visitas);
  return lista;
}

// Enlace (token) que usa la web para enviar solicitudes. Se crea, renueva o desactiva aquí.
async function enlaceWeb(ctx) {
  const llamar = async (args = {}) => {
    const { data, error } = await ctx.api.rpc('cot_enlace_solicitudes', { p_empresa: ctx.empresa.id, ...args });
    if (error) throw new Error(error.message);
    return data?.[0] ?? null;
  };
  let e;
  try { e = await llamar(); } catch (err) { avisar(err.message, 'error'); return; }
  const base = String(ctx.api.functionsUrl ?? `${ctx.api.supabaseUrl}/functions/v1`).replace(/\/$/, '');
  const url = `${base}/cot-solicitud`;
  const copiar = async (t) => { try { await navigator.clipboard.writeText(t); avisar('Copiado.'); } catch { avisar('No se pudo copiar.', 'error'); } };
  const dlg = el('dialog', { class: 'modal' });
  const cerrar = () => dlg.close();
  const pintar = () => dlg.replaceChildren(
    el('div', { class: 'modal-cabecera' }, el('h2', {}, 'Enlace del chat web'),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' },
      el('p', { class: 'texto-suave' }, 'La página web envía cada solicitud a esta dirección con esta clave. Si la clave se filtra, renuévala y actualiza la web: la anterior deja de funcionar.'),
      e ? [
        el('p', {}, el('strong', {}, 'Estado: '), e.activo ? 'Recibiendo solicitudes' : 'Desactivado (la web no puede enviar)'),
        el('p', {}, el('strong', {}, 'Dirección'), el('br'), el('code', {}, url), ' ', boton('Copiar', { icono: 'copiar', class: 'boton boton-secundario boton-chico', onclick: () => copiar(url) })),
        el('p', {}, el('strong', {}, 'Clave (t)'), el('br'), el('code', {}, e.token), ' ', boton('Copiar', { icono: 'copiar', class: 'boton boton-secundario boton-chico', onclick: () => copiar(e.token) })),
        el('p', { class: 'texto-chico texto-suave' }, 'POST JSON: { t, servicio, lugar, plazo, detalle, nombre, empresa, telefono, correo, privacidad: true }. Responde { ok, numero, codigo } o { error }.'),
      ] : el('p', {}, 'Todavía no hay enlace. Créalo para conectar la web.')),
    el('div', { class: 'modal-pie' },
      e ? boton(e.activo ? 'Desactivar' : 'Activar', { onclick: () => accion({ p_activo: !e.activo }) }) : null,
      boton(e ? 'Renovar clave' : 'Crear enlace', { tipo: 'primario', onclick: () => {
        if (e && !confirm('La clave actual dejará de funcionar y habrá que cambiarla en la web. ¿Renovar?')) return;
        accion({ p_regenerar: true });
      } })));
  const accion = async (args) => {
    try { e = await llamar(args); pintar(); avisar('Listo.'); } catch (err) { avisar(err.message, 'error'); }
  };
  pintar();
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
