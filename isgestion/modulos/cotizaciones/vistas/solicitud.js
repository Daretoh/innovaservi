// Ficha de una solicitud de cotización desde la web (Cotizaciones 015): lo que escribió el cliente, nota interna y
// acciones. Al abrirla, quien edita Cotizaciones la deja "En revisión" (sale de la burbuja del menú). "Crear cotización"
// usa la misma creación que la lista (cliente existente o nuevo con sus datos de contacto, un grupo con el servicio y el
// lugar y una línea con lo que pidió) y la deja Cotizada y ligada.
import { el } from '../../../core/ui/dom.js?v=1c7183aa';
import { icono } from '../../../core/ui/iconos.js?v=1c7183aa';
import { boton } from '../../../core/ui/tabla.js?v=1c7183aa';
import { abrirFormulario } from '../../../core/ui/modal.js?v=1c7183aa';
import { avisar } from '../../../core/ui/aviso.js?v=1c7183aa';
import { telefono, nombrePropio } from '../../../core/ui/formato.js?v=1c7183aa';
import { nombreTercero, numeroTexto } from '../datos.js?v=1c7183aa';
import { nombrePagina } from '../visitas-web.js?v=1c7183aa';
import { nueva } from './lista.js?v=1c7183aa';
import { codigoSol, chipSol, cambiarEstado, glosaSol } from '../solicitudes.js?v=1c7183aa';

const fechaHora = (ts) => new Date(ts).toLocaleString('es-CL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const digitos = (t) => String(t ?? '').replace(/\D/g, '');

function cargarCss() {
  if (document.getElementById('cot-solicitudes-css')) return;
  document.head.append(el('link', { id: 'cot-solicitudes-css', rel: 'stylesheet', href: new URL('../solicitudes.css?v=1c7183aa', import.meta.url).href }));
}

export default async function vista(ctx) {
  cargarCss();
  const volver = el('a', { class: 'volver', href: ctx.ruta('cotizaciones.solicitudes') }, icono('volver', { tam: 16 }), 'Solicitudes');
  const { data: s, error } = await ctx.api.from('cot_solicitudes').select('*').eq('id', ctx.params.id).eq('empresa_id', ctx.empresa.id).maybeSingle();
  if (error) throw error;
  if (!s) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Solicitud no encontrada'));
  const editar = ctx.puede('cotizaciones', 'editar');

  // Abrirla es revisarla: sale de las nuevas (la base anota quién y cuándo)
  if (s.estado === 'nueva' && editar) {
    try { await cambiarEstado(ctx, s, 'revision'); s.estado = 'revision'; } catch { /* se queda nueva */ }
  }
  const [cot, quien] = await Promise.all([
    s.cotizacion_id ? ctx.api.from('cot_cotizaciones').select('id, numero, estado, deleted_at').eq('id', s.cotizacion_id).maybeSingle().then((r) => r.data) : null,
    s.revisada_by ? ctx.api.rpc('cot_usuarios', { p_empresa: ctx.empresa.id }).then((r) => (r.data ?? []).find((u) => u.user_id === s.revisada_by)?.nombre ?? null) : null,
  ]);

  const dato = (etiqueta, valor) => (valor ? el('div', { class: 'sol-dato' }, el('span', { class: 'texto-suave texto-chico' }, etiqueta), el('div', {}, valor)) : null);
  const tel = s.telefono ? digitos(telefono(s.telefono)) : '';
  const contacto = [
    s.telefono ? el('span', {}, el('a', { href: `tel:+${tel.length === 9 ? `56${tel}` : tel}` }, telefono(s.telefono)), ' · ',
      el('a', { href: `https://wa.me/${tel.length === 9 ? `56${tel}` : tel}`, target: '_blank', rel: 'noopener' }, 'WhatsApp')) : null,
    s.telefono && s.correo ? el('br') : null,
    s.correo ? el('a', { href: `mailto:${s.correo}` }, s.correo) : null,
  ];

  const acciones = [];
  if (editar && s.estado !== 'cotizada' && ctx.puede('cotizaciones', 'crear')) {
    acciones.push(boton('Crear cotización', { icono: 'documento', tipo: 'primario', onclick: () => crearCotizacion(ctx, s) }));
  }
  if (editar && s.estado !== 'descartada' && s.estado !== 'cotizada') {
    acciones.push(boton('Descartar', { icono: 'cerrar', onclick: () => abrirFormulario({
      titulo: `Descartar ${codigoSol(s.numero)}`,
      campos: [{ id: 'nota', etiqueta: 'Motivo (interno)', tipo: 'textarea', valor: s.nota ?? '' }],
      textoGuardar: 'Descartar',
      alGuardar: async (v) => { await cambiarEstado(ctx, s, 'descartada', { nota: v.nota.trim() || null }); avisar('Solicitud descartada.'); ctx.refrescar(); },
    }) }));
  }
  if (editar && s.estado === 'descartada') {
    acciones.push(boton('Volver a revisión', { onclick: async () => { await cambiarEstado(ctx, s, 'revision'); ctx.refrescar(); } }));
  }

  const nota = el('textarea', { class: 'campo', rows: 3, maxlength: 2000, disabled: !editar, 'aria-label': 'Nota interna', placeholder: editar ? 'Ej.: llamé el lunes, pide visita técnica…' : '' }, s.nota ?? '');
  const guardarNota = async () => {
    const valor = nota.value.trim() || null;
    if (valor === (s.nota ?? null)) return;
    const { error: e } = await ctx.api.from('cot_solicitudes').update({ nota: valor }).eq('id', s.id);
    if (e) { avisar(e.message, 'error'); return; }
    s.nota = valor; avisar('Nota guardada.');
  };
  if (editar) nota.addEventListener('blur', guardarNota);

  return el('section', { class: 'listado sol-ficha' },
    volver,
    el('header', { class: 'listado-cabecera' },
      el('h1', {}, `Solicitud ${codigoSol(s.numero)}`),
      el('div', { class: 'listado-acciones' }, chipSol(s.estado), acciones)),
    el('p', { class: 'texto-suave texto-chico' },
      `Recibida por el chat de la web el ${fechaHora(s.created_at)}`,
      s.revisada_at ? `. Revisada por ${quien ?? 'alguien del equipo'} el ${fechaHora(s.revisada_at)}.` : '.'),
    cot ? el('p', {}, icono('check', { tam: 14 }), ' Pasó a la ',
      cot.deleted_at ? `cotización N° ${numeroTexto(cot.numero)} (eliminada)` : el('a', { href: ctx.ruta('cotizaciones.editor', { id: cot.id }) }, `cotización N° ${numeroTexto(cot.numero)}`), '.') : null,
    el('div', { class: 'ficha sol-datos' },
      el('h2', {}, 'Lo que pide'),
      dato('Servicio', s.servicio), dato('Lugar', s.lugar), dato('Plazo', s.plazo),
      dato('Qué hay que hacer', s.detalle ? el('p', { class: 'sol-detalle' }, s.detalle) : null)),
    el('div', { class: 'ficha sol-datos' },
      el('h2', {}, 'Quién'),
      dato('Nombre', s.nombre), dato('Empresa', s.empresa_cliente), dato('Contacto', contacto),
      dato('Llegó por', s.llego_por ? [s.llego_por, s.llego_detalle].filter(Boolean).join(' · ') : null),
      dato('Entró por la página', s.llego_pagina ? nombrePagina(s.llego_pagina) : null)),
    el('div', { class: 'ficha' },
      el('h2', {}, 'Nota interna'),
      nota,
      editar ? el('p', { class: 'texto-chico texto-suave' }, 'Se guarda al salir del campo. No la ve el cliente.') : null));
}

// Cliente existente (el que se parezca al nombre de la empresa o la persona) o nuevo con sus datos de contacto
async function crearCotizacion(ctx, s) {
  const { data: clientes } = await ctx.api.from('terceros').select('*').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).contains('tipo', ['cliente']).order('razon_social');
  const norm = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  const buscado = norm(s.empresa_cliente || s.nombre);
  const parecido = buscado.length >= 3 ? (clientes ?? []).find((t) => [t.razon_social, t.nombre_fantasia].some((n) => norm(n) && (norm(n).includes(buscado) || buscado.includes(norm(n))))) : null;
  abrirFormulario({
    titulo: `Cotizar ${codigoSol(s.numero)}`,
    mensaje: parecido ? `Se parece a un cliente que ya existe: ${nombreTercero(parecido)}.` : null,
    campos: [
      { id: 'tercero_id', etiqueta: 'Cliente', valor: parecido?.id ?? '', opciones: [['', 'Cliente nuevo (con los datos de la solicitud)'], ...(clientes ?? []).map((t) => [t.id, nombreTercero(t)])] },
      { id: 'nombre', etiqueta: 'Nombre del cliente nuevo', valor: s.empresa_cliente || s.nombre, ayuda: 'Se agrega a Clientes y proveedores con el teléfono y el correo de la solicitud.' },
      { id: 'glosa', etiqueta: 'Primera línea de la cotización', tipo: 'textarea', valor: glosaSol(s) },
    ],
    textoGuardar: 'Crear cotización',
    alGuardar: async (v) => {
      let t = (clientes ?? []).find((x) => x.id === v.tercero_id) ?? null;
      if (!t) {
        const nombre = nombrePropio(v.nombre.trim() || s.empresa_cliente || s.nombre);
        const { data, error } = await ctx.api.from('terceros').insert({
          empresa_id: ctx.empresa.id, razon_social: nombre, tipo: ['cliente'],
          contacto: s.empresa_cliente ? s.nombre : null, telefono: s.telefono, email: s.correo,
        }).select('*').single();
        if (error) throw new Error(error.message);
        t = data;
      }
      await nueva(ctx, {
        tercero: t,
        grupo: { titulo: [s.servicio, s.lugar].filter(Boolean).join(' · ').slice(0, 120) || null },
        lineas: v.glosa.trim() ? [{ descripcion: v.glosa.trim() }] : [],
        extra: {
          notas: `Solicitud web ${codigoSol(s.numero)}${s.plazo ? ` · plazo: ${s.plazo}` : ''}`,
          cliente_contacto: t.contacto || s.nombre, cliente_telefono: t.telefono || s.telefono, cliente_correo: t.email || s.correo,
        },
        alCrear: (id) => cambiarEstado(ctx, s, 'cotizada', { cotizacion_id: id }),
      });
    },
  });
}
