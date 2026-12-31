// Ventanas para abrir plantillas del generador desde donde corresponde cada documento:
//   elegirRegistro(ctx, { libre }) → Prevención SST → Registros de entrega → Nuevo registro (charla, checklist o libre)
//   elegirPlantillaEmpresa(ctx)    → Prevención SST → Documentos preventivos (PTS, IPER, programa, Ley Karin…)
import { el } from '../../core/ui/dom.js?v=7d2b38ad';
import { icono } from '../../core/ui/iconos.js?v=7d2b38ad';
import { boton } from '../../core/ui/tabla.js?v=7d2b38ad';
import { avisar } from '../../core/ui/aviso.js?v=7d2b38ad';
import { generador } from './servicios.js?v=7d2b38ad';

function ventana(titulo, contenido) {
  const cerrar = () => d.remove();
  const d = el('dialog', { class: 'modal', 'aria-label': titulo },
    el('header', { class: 'modal-cabecera' }, el('h2', {}, titulo),
      el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Cerrar', onclick: cerrar }, icono('cerrar'))),
    el('div', { class: 'modal-cuerpo' }, contenido(cerrar)));
  document.body.append(d);
  d.showModal();
}
const opcion = (titulo, sub, alElegir, extra = null) => el('div', { class: 'doc-fila' },
  el('div', { class: 'doc-nombre' }, el('strong', {}, titulo), sub ? el('span', { class: 'texto-suave texto-chico' }, sub) : null),
  el('div', { class: 'doc-acciones' }, extra, boton('Abrir', { icono: 'documento', onclick: alElegir })));

// Nuevo registro de entrega (2026-12-18, Enzo: "se ve desordenado y no se entiende la diferencia"): dos bloques según
// quién firma qué (una hoja con lista de asistencia, o cada trabajador lo suyo), cada opción como tarjeta con su ícono,
// para qué sirve y un ejemplo. Toda la tarjeta se toca.
const CSS_REG = `
.reg-intro { margin: 0 0 4px; }
.reg-bloque { display: grid; gap: 8px; margin-top: 14px; }
.reg-bloque > h3 { margin: 0; font-size: 1rem; }
.reg-bloque > p { margin: -4px 0 2px; }
.reg-tarjetas { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; }
.reg-tarjeta { display: grid; grid-template-columns: auto 1fr; gap: 10px; align-items: start; text-align: left; font: inherit; padding: 12px; border: 1px solid var(--borde); border-radius: 10px; background: var(--superficie); color: var(--texto); cursor: pointer; }
.reg-tarjeta:hover, .reg-tarjeta:focus-visible { border-color: var(--empresa); background: color-mix(in srgb, var(--empresa) 6%, var(--superficie)); }
.reg-texto { display: grid; gap: 3px; }
.reg-tarjeta .reg-ico { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 9px; background: color-mix(in srgb, var(--empresa) 12%, var(--superficie)); color: var(--empresa); }
.reg-tarjeta strong { line-height: 1.25; }
.reg-tarjeta span.texto-suave { line-height: 1.3; }
.reg-libre { margin-top: 12px; }`;
export function elegirRegistro(ctx, { libre }) {
  if (!document.getElementById('reg-elegir-css')) document.head.append(el('style', { id: 'reg-elegir-css' }, CSS_REG));
  ventana('Nuevo registro de entrega', (cerrar) => {
    const alGuardado = (id) => { location.hash = ctx.ruta('sst.entrega', { id }); };
    const usar = (cual) => async () => {
      cerrar();
      try { const G = await generador(ctx, { alGuardado }); await G[cual](); } catch (e) { avisar(e.message, 'error'); }
    };
    const individual = async () => {
      cerrar();
      try { const { abrirEntregaIndividual } = await import('../sst/individual.js?v=7d2b38ad'); await abrirEntregaIndividual(ctx, { alGuardado }); }
      catch (e) { avisar(e.message, 'error'); }
    };
    const tarjeta = (ico, titulo, para, alElegir) => el('button', { type: 'button', class: 'reg-tarjeta', onclick: alElegir },
      el('span', { class: 'reg-ico' }, icono(ico, { tam: 18 })), el('span', { class: 'reg-texto' }, el('strong', {}, titulo), el('span', { class: 'texto-suave texto-chico' }, para)));
    const bloque = (titulo, explica, ...tarjetas) => el('div', { class: 'reg-bloque' },
      el('h3', {}, titulo), el('p', { class: 'texto-suave texto-chico' }, explica), el('div', { class: 'reg-tarjetas' }, tarjetas));
    return [
      el('p', { class: 'texto-suave texto-chico reg-intro' }, 'Se completa en pantalla, eliges a los trabajadores y se envía a firmar por WhatsApp. Cada firma queda en la ficha de quien firma.'),
      bloque('Cada trabajador firma lo suyo', 'Un PDF por persona, con su nombre, RUT y cargo junto a la firma. Es lo que pide una acreditación (Cermaq, Skretting…).',
        tarjeta('documento', 'Entrega de PTS y documentos', 'PTS, matriz IPER, inventario de riesgos o IRL, completos, con el registro de capacitación', individual),
        tarjeta('escudo', 'Entrega de EPP', 'Lo que recibe cada uno; queda en su ficha', usar('abrirEPP')),
        tarjeta('alerta', 'IRL', 'Información de riesgos laborales; queda en su ficha', usar('abrirIRL')),
        tarjeta('editar', 'Carta de compromiso', 'Para quien trabaja sin examen de altura o espacios confinados', usar('abrirCarta')),
        tarjeta('check', 'Evaluación de aprendizaje', 'La prueba de una capacitación, una por trabajador', usar('abrirEvaluacion'))),
      bloque('Una hoja con lista de asistencia', 'Un solo registro con el tema y la firma de todos los que participaron.',
        tarjeta('birrete', 'Capacitación', 'Un tema del catálogo con su temario (también entrega grupal de un PTS)', usar('abrirCapacitacion')),
        tarjeta('chat', 'Charla de seguridad', 'Una charla propia (Documentos preventivos) o una de las 30 de autocuidado', usar('abrirCharla')),
        tarjeta('lista', 'Checklist diluidores de sal', 'Ítems, medición de gases y firmas en terreno', usar('abrirChecklist'))),
      el('div', { class: 'reg-libre' }, el('button', { type: 'button', class: 'enlace texto-chico', onclick: () => { cerrar(); libre(); } }, 'Otro tema sin plantilla (registro libre)')),
    ];
  });
}

// Documentos de la empresa desde plantilla: se abren, se revisan y se guardan como nueva versión aquí mismo
export async function elegirPlantillaEmpresa(ctx) {
  let G;
  try { G = await generador(ctx); } catch (e) { avisar(e.message, 'error'); return; }
  ventana('Generar desde plantilla', (cerrar) => [
    el('p', { class: 'texto-suave texto-chico' }, 'Con el membrete y los datos de la empresa. Al guardar queda como nueva versión en esta lista.'),
    G.carpetasEmpresa().filter((c) => c.docs.length).map((c) => el('div', { class: 'doc-grupo' },
      el('h3', { class: 'doc-sub' }, c.titulo),
      c.docs.map(({ slug, nombre }) => opcion(nombre, G.lineaVersion(slug), () => { cerrar(); G.docEmpresa(slug, nombre); },
        G.P.PTS_DOC[slug] && ctx.puede('documentos', 'editar')
          ? boton('Editar', { icono: 'editar', onclick: () => { cerrar(); location.hash = ctx.ruta('documentos.pts', { s: slug }); } }) : null)))),
  ]);
}
