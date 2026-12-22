// Aviso de la revisión con IA dentro de cada área (Núcleo 034–035, 2026-11-27, pedido de Enzo: sin pestaña aparte).
// La IA abre cada documento subido y lo compara con lo anotado; aquí se muestra lo que encontró, como una tarjeta
// plegable en la misma pantalla: RRHH (Trabajadores, Estado documental y la ficha de la persona), Acreditación
// (Documentos de empresa y cada documento) y Prevención SST (Documentos preventivos y cada documento).
//   avisosIA(ctx, { origen: 'rrhh' | 'acreditacion' | 'sst', persona?, documentos?: [id], abierto? })
// Devuelve null si la opción "Revisión de documentos con IA" del módulo está apagada o si no hay nada que mostrar.
// Con persona o documento (una ficha) muestra también una línea discreta cuando todo está bien.
import { el } from './dom.js?v=49f505ca';
import { icono } from './iconos.js?v=49f505ca';
import { avisar } from './aviso.js?v=49f505ca';
import { abrirFormulario } from './modal.js?v=49f505ca';
import { urlFirmada } from '../adjuntos.js?v=49f505ca';
import { diaLocal, fechaLarga } from './formato.js?v=49f505ca';

const ESTADO = {
  error:    { txt: 'Con error',       chip: 'chip-venc', ic: 'alerta' },
  revisar:  { txt: 'Por revisar',     chip: 'chip-prox', ic: 'revisar' },
  ok:       { txt: 'Bien',            chip: 'chip-ok',   ic: 'check' },
  no_leido: { txt: 'No se pudo leer', chip: 'chip-pend', ic: 'circulo' },
};
const FIRMADO = { si: 'Firmado', no: 'Sin firma', no_aplica: null, no_se_ve: 'Firma no se ve' };
const verRevisados = new Set();   // por tarjeta (origen + filtro): muestra también los marcados como revisados

const atiende = (x) => (x.estado === 'error' || x.estado === 'revisar') && !x.atendida_at;

export async function avisosIA(ctx, { origen, persona = null, documentos = null, abierto = false } = {}) {
  if (documentos && !documentos.length) return null;
  if (!ctx.config?.revision_ia) return null;
  const { api, empresa } = ctx;
  let q = api.from('doc_revisiones').select('*').eq('origen', origen);
  if (documentos) q = q.in('documento_id', documentos.slice(0, 150));
  else if (persona) q = q.eq('persona_id', persona);
  q = origen === 'rrhh' ? q.or(`empresa_id.eq.${empresa.id},empresa_id.is.null`) : q.eq('empresa_id', empresa.id);
  // Documentos personales de RRHH: solo de personas activas en esta empresa (se pide a la vez)
  const soloActivos = origen === 'rrhh' && !persona && !documentos;
  // En la lista de Acreditación, el tipo de cada documento (para el enlace) también a la vez: son pocos por empresa
  const conTipos = origen === 'acreditacion' && !persona && !documentos;
  const [{ data, error }, activos, docsTipo] = await Promise.all([
    q.order('revisado_at', { ascending: false }).limit(2000),
    soloActivos ? api.from('persona_empresa').select('persona_id').eq('empresa_id', empresa.id).eq('estado', 'activo').is('deleted_at', null) : null,
    conTipos ? api.from('acr_documentos').select('id,tipo_id').eq('empresa_id', empresa.id) : null,
  ]);
  if (error) return null;
  let lista = data || [];
  if (soloActivos) {
    const aqui = new Set((activos?.data || []).map((x) => x.persona_id));
    lista = lista.filter((x) => x.empresa_id || aqui.has(x.persona_id));
  }
  if (!lista.length) return null;

  const ficha = !!(persona || documentos);
  const clave = `${origen}|${persona || (documentos || []).join(',')}`;
  const pendientes = lista.filter(atiende);
  const revisados = lista.filter((x) => x.atendida_at && x.estado !== 'ok');
  const errores = pendientes.filter((x) => x.estado === 'error').length;
  if (!pendientes.length) {
    if (!ficha) return null;
    return el('p', { class: 'avisos-ia-ok texto-suave texto-chico' }, icono('brillo', { tam: 14 }),
      revisados.length ? ' La IA revisó estos documentos; lo que observó ya está marcado como revisado.' : ' La IA revisó estos documentos: sin observaciones.');
  }

  // Enlace a donde está el documento (solo en las tarjetas de lista)
  const tipos = new Map();
  if (!ficha && origen === 'acreditacion') (docsTipo?.data || []).forEach((x) => tipos.set(x.id, x.tipo_id));
  const enlace = (x) => (ficha ? null
    : origen === 'rrhh' ? (x.persona_id ? ctx.ruta('rrhh.ficha', { p: x.persona_id }) : null)
    : origen === 'sst' ? ctx.ruta('sst.documentos', { id: x.documento_id })
    : tipos.get(x.documento_id) ? ctx.ruta('acreditacion.tipo', { id: tipos.get(x.documento_id) }) : null);

  const puedeEditar = ctx.puede(origen, 'editar');
  async function abrirArchivo(x) {
    const consulta = origen === 'rrhh' ? api.from('rrhh_documentos').select('archivo,archivo2').eq('id', x.documento_id)
      : origen === 'acreditacion' ? api.from('acr_documentos').select('archivo').eq('id', x.documento_id)
      : api.from('sst_documento_versiones').select('archivo').eq('documento_id', x.documento_id).order('fecha', { ascending: false }).order('created_at', { ascending: false }).limit(1);
    const { data: d } = await consulta.maybeSingle();
    const rutas = [d?.archivo, d?.archivo2].filter(Boolean);
    if (!rutas.length) { avisar('El documento ya no tiene archivo.', 'error'); return; }
    for (const r of rutas) { try { window.open(await urlFirmada(api, r, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); } }
  }
  const atender = (x) => abrirFormulario({
    titulo: x.atendida_at ? 'Quitar la marca de revisado' : 'Marcar como revisado',
    mensaje: x.atendida_at ? 'Volverá a aparecer en el aviso.' : 'Sale del aviso y queda anotado quién lo revisó. Si se sube otro archivo, la IA lo revisa de nuevo.',
    campos: x.atendida_at ? [] : [{ id: 'nota', etiqueta: 'Nota (opcional)', tipo: 'textarea', valor: x.nota || '', ayuda: 'Ej.: se pidió la cédula nueva; el RUT está bien, la IA leyó mal.' }],
    textoGuardar: x.atendida_at ? 'Quitar marca' : 'Marcar revisado',
    alGuardar: async (v) => {
      const { error: e } = await api.rpc('doc_rev_atender', { p_id: x.id, p_atendida: !x.atendida_at, p_nota: v.nota ?? null });
      if (e) throw new Error(e.message);
      avisar(x.atendida_at ? 'Marca quitada' : 'Marcado como revisado'); ctx.refrescar();
    },
  });
  async function repetir(x) {
    const { error: e } = await api.rpc('doc_rev_repetir', { p_id: x.id });
    if (e) { avisar(e.message, 'error'); return; }
    avisar('La IA lo revisará de nuevo en los próximos 15 minutos.'); ctx.refrescar();
  }

  function item(x) {
    const e = ESTADO[x.estado] || ESTADO.no_leido;
    const l = x.leido || {};
    const h = x.hallazgos || [];
    const datos = [
      l.documento && l.documento.toLowerCase() !== String(x.tipo || '').toLowerCase() ? `Es: ${l.documento}` : null,
      l.titular ? `Titular: ${l.titular}` : null, l.rut ? `RUT ${l.rut}` : null,
      l.emision ? `Emitido ${fechaLarga(l.emision)}` : null, l.vence ? `Vence ${fechaLarga(l.vence)}` : null,
      l.periodo ? `Período ${l.periodo}` : null, FIRMADO[l.firmado] || null,
    ].filter(Boolean);
    const href = enlace(x);
    const principal = h.find((y) => y.gravedad === 'error') || h[0];
    return el('details', { class: 'aviso-ia-item' },
      el('summary', {},
        el('span', { class: `chip ${e.chip}` }, icono(e.ic, { tam: 13 }), e.txt),
        el('span', { class: 'aviso-ia-titulo' },
          el('strong', {}, ficha && origen !== 'acreditacion' ? x.tipo || 'Documento' : [x.tipo, x.sujeto].filter(Boolean).join(' · ') || 'Documento'),
          el('span', { class: 'texto-suave' }, principal?.texto || x.resumen || '')),
        x.atendida_at ? el('span', { class: 'chip chip-na' }, icono('check', { tam: 13 }), 'Revisado') : null),
      el('div', { class: 'aviso-ia-cuerpo' },
        x.resumen ? el('p', {}, x.resumen) : null,
        h.length ? el('ul', { class: 'docrev-hallazgos' }, h.map((y) =>
          el('li', { class: y.gravedad === 'error' ? 'docrev-error' : 'docrev-revisar' }, icono(y.gravedad === 'error' ? 'alerta' : 'revisar', { tam: 14 }), y.texto))) : null,
        datos.length ? el('p', { class: 'texto-suave texto-chico' }, datos.join(' · ')) : null,
        x.nota ? el('p', { class: 'texto-chico' }, el('strong', {}, 'Nota: '), x.nota) : null,
        el('div', { class: 'docrev-pie' },
          el('span', { class: 'texto-suave texto-chico' }, `Revisado por la IA el ${fechaLarga(diaLocal(x.revisado_at))}`),
          el('div', { class: 'listado-acciones' },
            href ? el('a', { class: 'boton boton-secundario boton-chico', href }, icono('derecha', { tam: 14 }), origen === 'rrhh' ? 'Ficha' : 'Abrir') : null,
            el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: () => abrirArchivo(x) }, icono('ojo', { tam: 14 }), 'Ver archivo'),
            puedeEditar ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: () => atender(x) },
              icono('check', { tam: 14 }), x.atendida_at ? 'Quitar marca' : 'Marcar revisado') : null,
            puedeEditar && !x.repetir ? el('button', { type: 'button', class: 'boton boton-secundario boton-chico', onclick: () => repetir(x), title: 'La IA lo vuelve a abrir' },
              icono('deshacer', { tam: 14 }), 'Revisar de nuevo') : null,
            x.repetir ? el('span', { class: 'texto-suave texto-chico' }, 'En cola para revisar de nuevo') : null))));
  }

  const conRevisados = verRevisados.has(clave);
  const visibles = [...pendientes].sort((a, b) => (a.estado === 'error' ? 0 : 1) - (b.estado === 'error' ? 0 : 1))
    .concat(conRevisados ? revisados : []);
  const cuenta = [errores ? `${errores} con error` : null, pendientes.length - errores ? `${pendientes.length - errores} por revisar` : null].filter(Boolean).join(' · ');
  return el('details', { class: `ficha avisos-ia ${errores ? 'avisos-ia-error' : ''}`, open: abierto || ficha },
    el('summary', {},
      el('span', { class: 'avisos-ia-icono' }, icono('brillo', { tam: 18 })),
      el('span', { class: 'avisos-ia-texto' },
        el('strong', {}, ficha ? 'La IA encontró observaciones' : `La IA encontró observaciones en ${pendientes.length} documento${pendientes.length === 1 ? '' : 's'}`),
        el('span', { class: 'texto-suave texto-chico' }, `${cuenta}${ficha ? '' : ` · ${lista.length} revisados`}`)),
      icono('abajo', { tam: 16, clase: 'icono avisos-ia-flecha' })),
    el('div', { class: 'avisos-ia-lista' }, visibles.map(item)),
    revisados.length ? el('button', { type: 'button', class: 'boton-enlace texto-chico', onclick: () => { conRevisados ? verRevisados.delete(clave) : verRevisados.add(clave); ctx.refrescar(); } },
      conRevisados ? 'Ocultar los marcados como revisados' : `Ver también los marcados como revisados (${revisados.length})`) : null);
}
