// Documento preventivo editable con chat de IA (SST 007, pedido de Enzo y Yocelyn, 2026-11-24). El documento mismo es la
// plantilla: se ve como hoja, se corrige haciendo clic en el texto, y al lado un chat propone cambios (aplicar, descartar
// o seguir pidiendo). Tocar un bloque lo marca para el chat. Lo que se edita queda como borrador (se guarda solo) hasta
// "Guardar versión", que arma el PDF o Word con el logo y el color de la empresa y lo deja como versión nueva.
// Ruta: #/sst.editar?id=<documento>
import { el } from '../../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../../core/ui/tabla.js?v=8ba11047';
import { abrirFormulario } from '../../../core/ui/modal.js?v=8ba11047';
import { avisar } from '../../../core/ui/aviso.js?v=8ba11047';
import { urlFirmada } from '../../../core/adjuntos.js?v=8ba11047';
import { fechaLarga, hoyISO } from '../../../core/ui/formato.js?v=8ba11047';
import { guardarVersion, estadoDocumento } from './documentos.js?v=8ba11047';
import { cargarFirmasDoc, vistaFirmas, nuevaFirma } from '../firmas-doc.js?v=8ba11047';
import { barraSeccion, barraBloque, bloqueNuevo, elegirTipo, agregarSeccion, quitarSeccion, teclasLista } from '../editor-partes.js?v=8ba11047';
import { ubicacion } from '../../../core/ui/ubicacion.js?v=8ba11047';
import { ubicacionPreventivo } from '../../acreditacion/preventivo.js?v=8ba11047';
import { panelReferencias, textoAvisosReferencias } from '../referencias.js?v=8ba11047';
import { numeroItem, leerContenido, pedirIA, exportarWord, exportarPdf, descargar, nombreArchivo, esDocx, esPdf, MIME_DOCX } from '../revisar-ia.js?v=8ba11047';

const ACCION = { reemplazar: 'Cambiar', insertar_despues: 'Agregar', eliminar: 'Quitar', titulo_seccion: 'Cambiar título', nueva_seccion: 'Nueva sección' };
const vacioBloque = () => ({ tipo: 'parrafo', texto: '', items: [], columnas: [], filas: [] });
// Espacios por rellenar (sugerencia #64, Yocelyn): lo que va entre corchetes, ej. [nombre del supervisor] o [ ], y los
// párrafos o puntos vacíos. Se marcan en la hoja y se avisa antes de guardar la versión. Las líneas ____ no cuentan: son
// para llenar a mano en terreno.
const CORCHETES = /\[[^[\]\n]{0,80}\]/g;
export function espaciosPorRellenar(doc) {
  const out = [];
  (doc?.secciones || []).forEach((sec, si) => (sec.bloques || []).forEach((b, bi) => {
    if (b.tipo === 'firmas') return;
    const textos = b.tipo === 'parrafo' ? [b.texto] : b.tipo === 'tabla' ? [...(b.columnas || []), ...(b.filas || []).flat()] : (b.items || []);
    const marcas = textos.flatMap((t) => String(t ?? '').match(CORCHETES) ?? []);
    const vacio = b.tipo === 'parrafo' ? !String(b.texto ?? '').trim() : b.tipo !== 'tabla' && (!(b.items || []).length || (b.items || []).some((t) => !String(t ?? '').trim()));
    if (marcas.length || vacio) out.push({ si, bi, seccion: sec.titulo || `Sección ${si + 1}`, que: marcas.length ? marcas.join(' ') : 'texto vacío' });
  }));
  return out;
}

function css() {
  for (const [id, f] of [['sst-revisar-css', '../revisar.css'], ['sst-editar-css', '../editar.css']]) {
    if (!document.getElementById(id)) document.head.append(el('link', { id, rel: 'stylesheet', href: new URL(f, import.meta.url).href }));
  }
}

export default async function vista(ctx) {
  css();
  const lista = ctx.ruta('sst.documentos');
  const { data: d, error } = await ctx.api.from('sst_documentos').select('*, sst_documento_versiones(*)').eq('id', ctx.params.id).maybeSingle();
  if (error) throw error;
  const volver = el('a', { class: 'volver', href: d ? ctx.ruta('sst.documentos', { id: d.id }) : lista }, icono('volver', { tam: 16 }), d ? 'Documento' : 'Documentos preventivos');
  if (!d || d.deleted_at) return el('section', { class: 'listado' }, volver, el('h1', {}, 'Documento no encontrado'));
  // Guardar el borrador o una versión es un update de sst_documentos, que la base pide con editar (SST 002): con solo crear
  // el update no cambiaba nada y la pantalla decía "Borrador guardado"
  const editable = ctx.puede('sst', 'editar');
  const s = estadoDocumento(d);
  const vig = s.vigente;
  const titulo = [d.codigo, d.titulo].filter(Boolean).join(' · ');
  // Dónde vive el documento y dónde más se ve (Acreditación 005): el editor es el mismo desde Prevención y Acreditación
  const ubic = await ubicacionPreventivo(ctx, d).catch(() => null);
  const cab = el('header', { class: 'listado-cabecera' }, el('div', {}, el('h1', {}, titulo),
    ubic ? ubicacion(ubic) : null,
    el('p', { class: 'texto-suave' }, vig ? `Vigente: versión ${vig.version} del ${fechaLarga(vig.fecha)}${ubic?.tambien.length ? '. Al guardar una versión se ve al tiro en todos esos lugares.' : ''}` : 'Sin versión guardada')));

  let doc = d.borrador ?? vig?.contenido ?? null;
  if (doc) doc = structuredClone(doc);
  // El código vive en el documento (SST 012: correlativo de la carpeta); la hoja siempre muestra el actual
  if (doc && d.codigo) doc.codigo = d.codigo;
  const cuerpo = el('div', {});
  const pantalla = el('section', { class: 'listado' }, volver, cab, cuerpo);

  // ---------- Borrador: se guarda solo ----------
  let reloj = null; let sucio = false;
  const estadoGuardado = el('span', { class: 'texto-suave texto-chico' }, d.borrador ? `Borrador guardado ${new Date(d.borrador_at).toLocaleString('es-CL')}` : 'Sin cambios');
  async function guardarBorrador(ya = false) {
    sucio = true;
    clearTimeout(reloj);
    const hacer = async () => {
      if (!sucio || !editable) return;
      estadoGuardado.textContent = 'Guardando…';
      const { data: g, error: e } = await ctx.api.from('sst_documentos').update({ borrador: doc }).eq('id', d.id).select('id');
      if (e || !g?.length) { estadoGuardado.textContent = 'No se pudo guardar el borrador'; avisar(e?.message ?? 'Sin permiso para guardar: pide editar en Prevención SST.', 'error'); return; }
      sucio = false; estadoGuardado.textContent = `Borrador guardado ${new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`;
    };
    if (ya) return hacer();
    reloj = setTimeout(hacer, 1500);
  }
  const alSalir = () => { if (sucio) guardarBorrador(true); };
  window.addEventListener('hashchange', alSalir, { once: true });

  // ---------- Aún no es editable: pasar la versión vigente (Word o PDF) a secciones y bloques ----------
  if (!doc) {
    const deVersion = vig && (esDocx(vig.archivo) || esPdf(vig.archivo));
    const enBlanco = () => { doc = { titulo: d.titulo, subtitulo: d.area ?? '', codigo: d.codigo ?? '', version: vig ? String((Number(vig.version) || 0) + 1) : '1', cambios: '', secciones: [{ titulo: '1. Objetivo', bloques: [vacioBloque()] }] }; guardarBorrador(true).then(editor); };
    const pasar = async (b) => {
      b.disabled = true; b.classList.add('cargando');
      try {
        avisar('Pasando el documento a editable. Suele tardar menos de un minuto…');
        const blob = await (await fetch(await urlFirmada(ctx.api, vig.archivo, 120))).blob();
        const nombre = vig.archivo.split('/').pop().replace(/^[0-9a-f-]{36}-/, '');
        const contenido = await leerContenido(new File([blob], nombre, { type: blob.type || (esDocx(nombre) ? MIME_DOCX : 'application/pdf') }), nombre);
        const r = await pedirIA(ctx.api, { empresa_id: ctx.empresa.id, accion: 'estructurar', nombre: titulo, contenido, documento_id: d.id });
        doc = r.documento; doc.codigo ||= d.codigo ?? ''; doc.version ||= vig.version; doc.cambios = '';
        await guardarBorrador(true);
        editor();
      } catch (err) { avisar(err.message, 'error'); b.disabled = false; b.classList.remove('cargando'); }
    };
    // Documento nuevo, sin versión: directo al editor; el chat lo escribe (preguntar → redactar)
    if (!vig && editable) { enBlanco(); return pantalla; }
    cuerpo.append(el('div', { class: 'ficha doc-grupo' },
      el('h2', {}, 'Pasar a editable'),
      el('p', {}, deVersion
        ? 'La versión vigente es un archivo (Word o PDF). Para editarlo aquí y pedirle cambios a la IA, primero se pasa a texto editable: se transcribe tal cual, sin cambiar nada. Revisa que quede completo antes de guardar una versión.'
        : 'La versión vigente no es Word ni PDF (o no hay versión). Puedes empezar el documento en blanco.'),
      editable ? el('div', { class: 'listado-acciones' },
        deVersion ? boton('Pasar a editable', { icono: 'editar', tipo: 'primario', onclick: (ev) => pasar(ev.currentTarget) }) : null,
        boton('Empezar en blanco', { icono: 'mas', onclick: enBlanco })) : el('p', { class: 'texto-suave' }, 'Necesitas permiso para crear o editar en Prevención SST.')));
    return pantalla;
  }


  editor();
  return pantalla;

  // ---------- Editor + chat ----------
  function editor() {
    let seleccion = null;            // { s, b, sec, blo, texto }
    const deshacer = [];             // copias del documento antes de aplicar cambios de la IA
    // Firmas guardadas (Prevención SST → Datos y firmas): se cargan aparte y la hoja se vuelve a pintar al tenerlas
    let firmasCargadas = null;
    cargarFirmasDoc(ctx).then((x) => { firmasCargadas = x; if (tieneBloqueFirmas()) pintar(); }).catch(() => {});
    const tieneBloqueFirmas = () => (doc.secciones || []).some((x) => (x.bloques || []).some((b) => b.tipo === 'firmas'));
    // Agregar firmas: las que se marquen, en un bloque después de lo marcado (o al final); si lo marcado ya es un bloque
    // de firmas, se suman ahí. Se pueden agregar varias y volver a agregar más.
    const agregarFirmas = async () => {
      const F = firmasCargadas ?? await cargarFirmasDoc(ctx).catch(() => null);
      firmasCargadas = F;
      const ops = [['prev', `Prevencionista${F?.prev?.nombre ? ` · ${F.prev.nombre}` : ''}${F?.prev?.img ? '' : ' (sin imagen de firma)'}`],
        ['rep', `Representante legal${F?.rep?.nombre ? ` · ${F.rep.nombre}` : ''}${F?.rep?.img ? '' : ' (sin imagen de firma)'}`],
        ['', 'Firma en blanco (para firmar a mano)']];
      abrirFormulario({
        titulo: 'Agregar firmas',
        mensaje: 'Las firmas y el timbre son los de Prevención SST → Datos y firmas. Después puedes cambiar en cada casilla quién firma, el rol (Elaborado, Revisado, Aprobado por), el nombre y el cargo, o agregar más.',
        campos: [
          { id: 'quienes', etiqueta: 'Firmas', tipo: 'checks', opciones: ops, valor: ['prev', 'rep'] },
          F?.timbre ? { id: 'timbre', etiqueta: 'Timbre de la empresa', opciones: [['rep', 'Junto a la firma del representante'], ['', 'Sin timbre']], valor: 'rep' } : null,
        ].filter(Boolean),
        textoGuardar: 'Agregar',
        alGuardar: (v) => {
          const qs = v.quienes ?? [];
          if (!qs.length) throw new Error('Marca al menos una firma.');
          const nuevas = qs.map((q) => ({ ...nuevaFirma(F, q), timbre: !!F?.timbre && v.timbre === 'rep' && q === 'rep' }));
          deshacer.push(structuredClone(doc)); bDeshacer.disabled = false;
          if (seleccion?.blo?.tipo === 'firmas') seleccion.blo.firmas.push(...nuevas);
          else {
            const bloque = { tipo: 'firmas', firmas: nuevas };
            if (seleccion?.sec) { const bs = seleccion.sec.bloques; bs.splice(seleccion.blo ? bs.indexOf(seleccion.blo) + 1 : 0, 0, bloque); }
            else { if (!doc.secciones.length) doc.secciones.push({ titulo: '', bloques: [] }); doc.secciones.at(-1).bloques.push(bloque); }
          }
          pintar(); guardarBorrador();
          avisar(`${nuevas.length === 1 ? 'Firma agregada' : `${nuevas.length} firmas agregadas`}.`);
        },
      });
    };
    const papel = el('article', { class: 'rv-papel ed-papel' });
    const chipSel = el('div', { class: 'ed-sel', hidden: true });
    const historial = [];
    // Documento sin texto: el primer mensaje del chat lo escribe completo (acción redactar), con los datos de la empresa
    const vacio = () => !JSON.stringify((doc.secciones || []).map((x) => (x.bloques || []).map((b) => [b.texto, b.items, b.columnas, b.filas]))).replace(/[[\]",\s]/g, '');
    const mensajes = el('div', { class: 'ed-mensajes', 'aria-live': 'polite' },
      vacio() ? el('div', { class: 'ed-msg ed-ia' }, `Hola. El documento está vacío: dime qué debe incluir (o solo "escríbelo") y redacto «${d.titulo}» completo con los datos de la empresa. Lo que no sepa queda entre corchetes. Después me pides los cambios aquí mismo.`) : null,
      vacio() ? null : el('div', { class: 'ed-msg ed-ia' }, 'Hola. Edita el texto haciendo clic sobre él, o pídeme cambios: toca un párrafo, tabla o lista para que sepa a qué te refieres, y escríbeme abajo. Ej.: "agrega el riesgo de caída a distinto nivel en esta tabla" o "redacta mejor este paso".'));
    const entrada = el('textarea', { class: 'campo ed-entrada', rows: 3, placeholder: 'Escribe lo que quieres cambiar…', disabled: !editable });
    const enviar = boton('Enviar', { icono: 'chat', tipo: 'primario', onclick: () => preguntar() });
    // Referencias para la IA (SST 013): archivos, fotos y enlaces de este documento; también se pegan o arrastran al chat
    const refs = panelReferencias(ctx, d, { editable });
    entrada.addEventListener('paste', (ev) => { const fs = [...(ev.clipboardData?.files ?? [])]; if (fs.length) { ev.preventDefault(); refs.agregar(fs); } });
    entrada.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); preguntar(); } });
    const bDeshacer = boton('Deshacer', { icono: 'deshacer', onclick: () => { if (!deshacer.length) return; doc = deshacer.pop(); bDeshacer.disabled = !deshacer.length; pintar(); guardarBorrador(); } });
    bDeshacer.disabled = true;

    // Espacios por rellenar: marcados en la hoja, con un botón que lleva al siguiente
    let relojFaltas = null; let faltas = []; let iFalta = 0;
    const txtFaltas = el('span', {}, '');
    const bFaltas = boton(txtFaltas, { icono: 'alerta', onclick: () => {
      if (!faltas.length) return;
      const f = faltas[iFalta++ % faltas.length];
      const caja = papel.querySelector(`.ed-bloque[data-si="${f.si}"][data-bi="${f.bi}"]`);
      caja?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      caja?.classList.add('ed-falta-ir'); setTimeout(() => caja?.classList.remove('ed-falta-ir'), 1200);
    } });
    bFaltas.classList.add('ed-faltan');
    function revisarFaltas() {
      faltas = espaciosPorRellenar(doc);
      papel.querySelectorAll('.ed-bloque').forEach((c) => c.classList.toggle('ed-falta', faltas.some((f) => String(f.si) === c.dataset.si && String(f.bi) === c.dataset.bi)));
      bFaltas.hidden = !faltas.length;
      txtFaltas.textContent = `${faltas.length} por rellenar`;
      // El texto entre corchetes resaltado en la hoja (Highlight API: no toca el texto que se edita)
      if (globalThis.CSS?.highlights && globalThis.Highlight) {
        const rangos = [];
        const recorrer = document.createTreeWalker(papel, NodeFilter.SHOW_TEXT);
        for (let n = recorrer.nextNode(); n; n = recorrer.nextNode()) {
          for (const m of n.data.matchAll(CORCHETES)) { const r = new Range(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); rangos.push(r); }
        }
        CSS.highlights.set('isg-falta', new Highlight(...rangos));
      }
      bFaltas.title = 'Ir al siguiente espacio por rellenar';
    }

    // Un cambio en la hoja (agregar, mover o eliminar partes): se puede deshacer y se guarda en el borrador. foco = bloque
    // donde queda el cursor (y qué punto, en una lista)
    const cambio = (fn, aviso = null, foco = null, punto = 0) => {
      deshacer.push(structuredClone(doc)); bDeshacer.disabled = false;
      const nueva = fn();
      pintar(); guardarBorrador();
      if (aviso) avisar(aviso);
      const si = doc.secciones.findIndex((x) => x === nueva || x.bloques.includes(foco));
      if (si < 0) return;
      const seccion = papel.querySelectorAll('section')[si];
      const nodo = foco ? seccion.querySelectorAll('.ed-bloque')[doc.secciones[si].bloques.indexOf(foco)]?.querySelectorAll('[contenteditable="true"]')[punto] : seccion.querySelector('h2');
      if (!nodo) return;
      nodo.focus(); nodo.scrollIntoView({ block: 'nearest' });
      const sel = window.getSelection(); sel.selectAllChildren(nodo); if (foco) sel.collapseToEnd();
    };

    const editableEl = (obj, clave, etiqueta = 'span', clase = '') => el(etiqueta, {
      class: clase, contenteditable: editable ? 'true' : 'false', spellcheck: 'true',
      oninput: (ev) => { obj[clave] = ev.currentTarget.innerText.trim(); guardarBorrador(); clearTimeout(relojFaltas); relojFaltas = setTimeout(revisarFaltas, 400); },
    }, obj[clave] ?? '');
    const marcar = (si, bi, nodo) => {
      papel.querySelectorAll('.ed-marcado').forEach((x) => x.classList.remove('ed-marcado'));
      const sec = doc.secciones[si]; const blo = bi == null ? null : sec?.bloques[bi];
      const texto = String(window.getSelection?.() ?? '').trim().slice(0, 1500);
      seleccion = { s: si, b: bi, sec, blo, texto };
      nodo.classList.add('ed-marcado');
      chipSel.hidden = false;
      chipSel.replaceChildren(icono('enlace', { tam: 14 }),
        el('span', {}, `${sec?.titulo || `Sección ${si + 1}`}${bi == null ? ' (título)' : ` · ${{ parrafo: 'párrafo', lista: 'lista', numerada: 'lista numerada', tabla: 'tabla' }[blo?.tipo] ?? 'bloque'} ${bi + 1}`}${texto ? `: «${texto.slice(0, 60)}${texto.length > 60 ? '…' : ''}»` : ''}`),
        el('button', { type: 'button', class: 'boton-icono', 'aria-label': 'Quitar selección', onclick: () => { seleccion = null; chipSel.hidden = true; papel.querySelectorAll('.ed-marcado').forEach((x) => x.classList.remove('ed-marcado')); } }, icono('cerrar', { tam: 14 })));
    };
    const vistaBloque = (b, editar, sec = null) => {
      const ed = (obj, k, tag) => (editar ? editableEl(obj, k, tag) : el(tag, {}, obj[k] ?? ''));
      const punto = (x, i) => { const li = ed(x.items, i, 'li'); if (editar && editable) teclasLista(li, x, i, cambio); return li; };
      if (b.tipo === 'firmas') return vistaFirmas(b, firmasCargadas, { editar: editar && editable, editableEl, alGuardar: () => guardarBorrador(), alCambiarTodo: () => {
        if (!(b.firmas || []).length) for (const x of doc.secciones) { const i = (x.bloques || []).indexOf(b); if (i >= 0) x.bloques.splice(i, 1); }
        pintar(); guardarBorrador();
      } });
      if (b.tipo === 'parrafo') return ed(b, 'texto', 'p');
      if (b.tipo === 'lista') return el('ul', {}, (b.items || []).map((_, i) => punto(b, i)));
      if (b.tipo === 'numerada') return el('ol', { class: 'ed-numerada' }, (b.items || []).map((_, i) => { const li = punto(b, i); li.dataset.n = numeroItem(sec, i); return li; }));
      if (b.tipo === 'tabla') {
        const n = (b.columnas || []).length;
        return el('div', { class: 'rv-tabla' }, el('table', {},
          el('thead', {}, el('tr', {}, (b.columnas || []).map((_, i) => ed(b.columnas, i, 'th')))),
          el('tbody', {}, (b.filas || []).map((f) => { while (f.length < n) f.push(''); return el('tr', {}, f.slice(0, n).map((_, i) => ed(f, i, 'td'))); }))));
      }
      return null;
    };
    function pintar() {
      papel.replaceChildren(
        el('header', { class: 'rv-papel-cab' },
          ctx.empresa.logo_url ? el('img', { class: 'rv-logo', alt: '' }) : null,
          el('div', {}, editableEl(doc, 'titulo', 'h1'), editableEl(doc, 'subtitulo', 'p', 'rv-sub'), el('p', { class: 'texto-suave texto-chico' }, `${ctx.empresa.razon_social}${ctx.empresa.rut ? ` · RUT ${ctx.empresa.rut}` : ''}`)),
          el('dl', {}, el('dt', {}, 'Código'), editableEl(doc, 'codigo', 'dd'), el('dt', {}, 'Versión'), el('dd', {}, doc.version || '—'))),
        ...(doc.secciones || []).map((sec, si) => el('section', {},
          (() => {
            const h = editableEl(sec, 'titulo', 'h2'); h.addEventListener('click', () => marcar(si, null, h));
            // Sin título no sale franja en el PDF ni en el Word: en la hoja se ve punteada, no como una franja vacía
            const alDia = () => h.classList.toggle('ed-sin-titulo', !h.innerText.trim());
            h.classList.toggle('ed-sin-titulo', !String(sec.titulo ?? '').trim()); h.addEventListener('input', alDia);
            h.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.preventDefault(); });
            return el('div', { class: 'ed-titulo' }, h, editable ? barraSeccion(doc, sec, cambio) : null);
          })(),
          (sec.bloques || []).map((b, bi) => {
            const caja = el('div', { class: 'ed-bloque', 'data-si': si, 'data-bi': bi }, vistaBloque(b, true, sec), editable ? barraBloque(doc, sec, b, cambio) : null);
            caja.addEventListener('mouseup', () => marcar(si, bi, caja));
            return caja;
          }),
          editable && !(sec.bloques || []).length ? el('div', { class: 'ed-agregar' }, el('span', {}, 'Sección vacía. Agregar:'), elegirTipo((t) => { const n = bloqueNuevo(t); cambio(() => { sec.bloques = [n]; }, null, n); })) : null)),
        editable ? el('button', { type: 'button', class: 'edf-mas ed-seccion-mas', onclick: () => cambio(() => agregarSeccion(doc)) }, icono('mas', { tam: 16 }), 'Agregar sección') : '');
      revisarFaltas();
      const img = papel.querySelector('.rv-logo');
      if (img) urlFirmada(ctx.api, ctx.empresa.logo_url, 300).then((u) => { img.src = u; }).catch(() => img.remove());
      // Mantener la marca después de volver a pintar (si el bloque sigue)
      if (seleccion) {
        const si = doc.secciones.indexOf(seleccion.sec); const bi = seleccion.blo ? seleccion.sec?.bloques.indexOf(seleccion.blo) : null;
        if (si < 0 || bi === -1) { seleccion = null; chipSel.hidden = true; }
        else { seleccion.s = si; seleccion.b = bi; const n = bi == null ? papel.querySelectorAll('section')[si]?.querySelector('h2') : papel.querySelectorAll('section')[si]?.querySelectorAll('.ed-bloque')[bi]; n?.classList.add('ed-marcado'); }
      }
    }

    // Cambios de la IA: se resuelven contra los objetos del documento al recibirlos (así aplicar uno no corre los otros)
    const resolver = (c) => {
      const sec = doc.secciones[c.seccion] ?? null;
      const blo = sec && c.bloque >= 0 ? sec.bloques[c.bloque] ?? null : null;
      return { ...c, sec, blo };
    };
    const aplicar = (c) => {
      const si = doc.secciones.indexOf(c.sec);
      if (si < 0 && c.accion !== 'nueva_seccion') throw new Error('Esa sección ya no existe.');
      const bloques = c.sec?.bloques;
      const bi = c.blo ? bloques.indexOf(c.blo) : -1;
      if ((c.accion === 'reemplazar' || (c.accion === 'eliminar' && c.bloque >= 0)) && bi < 0) throw new Error('Esa parte ya cambió; pídelo de nuevo.');
      const nuevo = { ...vacioBloque(), ...(c.bloque_nuevo ?? {}) };
      if (c.accion === 'reemplazar') { bloques[bi] = nuevo; c.blo = nuevo; }
      else if (c.accion === 'insertar_despues') bloques.splice(bi + 1, 0, nuevo);
      else if (c.accion === 'eliminar') { if (c.bloque < 0) quitarSeccion(doc, c.sec); else bloques.splice(bi, 1); }   // bloque -1: la sección entera
      else if (c.accion === 'titulo_seccion') c.sec.titulo = c.titulo;
      else if (c.accion === 'nueva_seccion') doc.secciones.splice(Math.max(si, -1) + 1, 0, { titulo: c.titulo || 'Nueva sección', bloques: c.bloque_nuevo?.texto || c.bloque_nuevo?.items?.length || c.bloque_nuevo?.filas?.length ? [nuevo] : [vacioBloque()] });
    };
    const tarjetaCambio = (c) => {
      const estado = el('div', { class: 'ed-cambio-acc' });
      const caja = el('div', { class: 'ed-cambio' },
        el('div', { class: 'ed-cambio-cab' }, el('span', { class: 'chip chip-prox' }, ACCION[c.accion] ?? c.accion),
          el('span', { class: 'texto-chico' }, `${c.sec?.titulo || (c.accion === 'nueva_seccion' ? 'Nueva sección' : '')}${c.blo ? ` · bloque ${c.bloque + 1}` : ''}`)),
        c.motivo ? el('p', { class: 'texto-chico' }, c.motivo) : null,
        ['reemplazar', 'insertar_despues', 'nueva_seccion'].includes(c.accion) && c.bloque_nuevo ? el('div', { class: 'ed-previa rv-papel' }, c.accion === 'nueva_seccion' ? el('h2', {}, c.titulo) : null, vistaBloque({ ...vacioBloque(), ...c.bloque_nuevo }, false))
          : c.accion === 'titulo_seccion' ? el('p', { class: 'texto-chico' }, el('strong', {}, c.titulo))
            : c.accion === 'eliminar' && !c.blo && c.sec ? el('p', { class: 'texto-chico ed-quitar' }, `Sección completa: ${c.sec.titulo || 'sin título'}`)
            : c.accion === 'eliminar' && c.blo ? el('div', { class: 'ed-previa ed-quitar rv-papel' }, vistaBloque(c.blo, false)) : null,
        estado);
      const hecho = (t, clase) => estado.replaceChildren(el('span', { class: `chip ${clase}` }, t));
      estado.append(
        boton('Aplicar', { icono: 'check', tipo: 'primario', onclick: () => {
          try { deshacer.push(structuredClone(doc)); /* las copias rompen las referencias: se vuelven a resolver al deshacer */ aplicar(c); bDeshacer.disabled = false; pintar(); guardarBorrador(); hecho('Aplicado', 'chip-ok'); c.listo = true; }
          catch (err) { deshacer.pop(); avisar(err.message, 'error'); }
        } }),
        boton('Descartar', { icono: 'cerrar', onclick: () => { hecho('Descartado', 'chip-na'); c.listo = true; } }));
      return caja;
    };
    async function preguntar() {
      const texto = entrada.value.trim();
      if (!texto || !editable) return;
      entrada.value = '';
      mensajes.append(el('div', { class: 'ed-msg ed-yo' }, texto, seleccion ? el('div', { class: 'texto-suave texto-chico' }, `Sobre: ${chipSel.textContent}`) : null));
      const espera = el('div', { class: 'ed-msg ed-ia ed-espera' }, 'Pensando…');
      mensajes.append(espera); mensajes.scrollTop = mensajes.scrollHeight;
      enviar.disabled = true;
      try {
        await refs.subiendo;   // lo que se está adjuntando alcanza a ir en esta pregunta
        await guardarBorrador(true);
        if (vacio()) {
          const n = await pedirIA(ctx.api, { empresa_id: ctx.empresa.id, accion: 'redactar', nombre: d.titulo, area: d.area ?? '', codigo: d.codigo ?? '', indicaciones: texto, documento_id: d.id });
          deshacer.push(structuredClone(doc)); bDeshacer.disabled = false;
          doc = n.documento; doc.codigo ||= d.codigo ?? ''; doc.version = vig ? String((Number(vig.version) || 0) + 1) : '1'; doc.cambios = vig ? '' : 'Versión inicial';
          pintar(); guardarBorrador();
          const respuesta = 'Listo, escribí el documento completo. Revisa lo que está entre corchetes (faltan esos datos) y pídeme aquí los cambios que quieras.';
          historial.push({ rol: 'yo', texto }, { rol: 'ia', texto: respuesta });
          espera.replaceWith(el('div', { class: 'ed-msg ed-ia' }, respuesta, textoAvisosReferencias(n) ? el('div', { class: 'texto-suave texto-chico' }, textoAvisosReferencias(n)) : null));
          return;
        }
        const r = await pedirIA(ctx.api, { empresa_id: ctx.empresa.id, accion: 'chat', nombre: titulo, documento: doc, mensaje: texto, documento_id: d.id,
          seleccion: seleccion ? { seccion: seleccion.s, bloque: seleccion.b ?? -1, texto: seleccion.texto } : null, historial });
        historial.push({ rol: 'yo', texto }, { rol: 'ia', texto: r.respuesta });
        const cambios = (r.cambios ?? []).map(resolver);
        espera.replaceWith(el('div', { class: 'ed-msg ed-ia' }, r.respuesta || 'Listo.',
          textoAvisosReferencias(r) ? el('div', { class: 'texto-suave texto-chico' }, textoAvisosReferencias(r)) : null,
          cambios.length > 1 ? el('div', { class: 'ed-cambio-acc' }, boton(`Aplicar los ${cambios.length}`, { icono: 'check', onclick: (ev) => {
            const pend = cambios.filter((c) => !c.listo);
            deshacer.push(structuredClone(doc));
            try { for (const c of pend) { aplicar(c); c.listo = true; } bDeshacer.disabled = false; pintar(); guardarBorrador(); ev.currentTarget.closest('.ed-msg').querySelectorAll('.ed-cambio-acc').forEach((x) => x.replaceChildren(el('span', { class: 'chip chip-ok' }, 'Aplicado'))); }
            catch (err) { avisar(err.message, 'error'); }
          } })) : null,
          cambios.map(tarjetaCambio)));
      } catch (err) { espera.replaceWith(el('div', { class: 'ed-msg ed-ia ed-error' }, err.message)); }
      finally { enviar.disabled = false; mensajes.scrollTop = mensajes.scrollHeight; }
    }

    // Guardar como versión nueva: PDF (o Word) con el logo y el color de la empresa
    const guardar = () => {
      revisarFaltas();
      if (!faltas.length) return guardarVersionNueva();
      const lista = faltas.slice(0, 8).map((f) => `${f.seccion}: ${f.que}`).join('; ') + (faltas.length > 8 ? `; y ${faltas.length - 8} más` : '');
      abrirFormulario({
        titulo: 'Falta rellenar',
        mensaje: `Hay ${faltas.length} espacio${faltas.length === 1 ? '' : 's'} sin rellenar (${lista}). Si se guarda así, el documento sale con esos espacios sin completar.`,
        campos: [], textoGuardar: 'Guardar igual',
        alGuardar: () => { setTimeout(guardarVersionNueva, 50); },
      });
      setTimeout(() => {   // además del aviso, la hoja salta al primero
        const f = faltas[0]; papel.querySelector(`.ed-bloque[data-si="${f.si}"][data-bi="${f.bi}"]`)?.scrollIntoView({ block: 'center' });
      }, 0);
    };
    const guardarVersionNueva = () => abrirFormulario({
      titulo: 'Guardar como versión nueva',
      mensaje: vig ? `Vigente: versión ${vig.version} del ${fechaLarga(vig.fecha)}. Queda en el historial.` : null,
      campos: [
        { id: 'version', etiqueta: 'N° de versión', requerido: true, valor: vig ? String((Number(vig.version) || 0) + 1 || '') : '1' },
        { id: 'fecha', etiqueta: 'Fecha de aprobación', tipo: 'date', requerido: true, valor: hoyISO() },
        { id: 'aprobado', etiqueta: 'Aprobado por' },
        { id: 'cambios', etiqueta: 'Qué cambió', tipo: 'textarea', requerido: true, valor: doc.cambios || historial.filter((h) => h.rol === 'yo').map((h) => h.texto).join('; ').slice(0, 500) },
        { id: 'formato', etiqueta: 'Archivo de la versión', opciones: [['pdf', 'PDF (para entregar y firmar)'], ['docx', 'Word']], valor: 'pdf' },
      ],
      textoGuardar: 'Guardar versión',
      alGuardar: async (v) => {
        const final = { ...structuredClone(doc), version: String(v.version).trim(), codigo: doc.codigo || d.codigo || '', cambios: v.cambios.trim() };
        const archivo = v.formato === 'docx'
          ? new File([await exportarWord(ctx, final)], nombreArchivo(final, 'docx'), { type: MIME_DOCX })
          : new File([await exportarPdf(ctx, final)], nombreArchivo(final, 'pdf'), { type: 'application/pdf' });
        await guardarVersion(ctx, d.id, { version: v.version, fecha: v.fecha, aprobado: v.aprobado, cambios: v.cambios, archivo, contenido: final });
        clearTimeout(reloj); sucio = false;
        await ctx.api.from('sst_documentos').update({ borrador: null }).eq('id', d.id);
        avisar(`Versión ${v.version} guardada.`);
        // Vuelve a donde se abrió el editor (la ficha en Prevención o el documento en Acreditación)
        location.hash = volver.getAttribute('href') || ctx.ruta('sst.documentos', { id: d.id });
      },
    });
    const vistaPrevia = async (b) => {
      b.disabled = true;
      try { const u = URL.createObjectURL(await exportarPdf(ctx, doc)); window.open(u, '_blank', 'noopener'); } catch (err) { avisar(err.message, 'error'); } finally { b.disabled = false; }
    };
    const descartarBorrador = () => abrirFormulario({
      titulo: 'Descartar el borrador', mensaje: 'Se pierden los cambios sin guardar y el documento vuelve a la versión vigente.', campos: [], textoGuardar: 'Descartar',
      alGuardar: async () => { clearTimeout(reloj); sucio = false; const { error: e } = await ctx.api.from('sst_documentos').update({ borrador: null }).eq('id', d.id); if (e) throw new Error(e.message); ctx.refrescar(); },
    });

    pintar();
    cuerpo.replaceChildren(
      el('div', { class: 'rv-barra-acciones' }, estadoGuardado, el('span', { class: 'rv-espaciador' }), bFaltas, bDeshacer,
        editable ? boton('Firmas', { icono: 'lapiz', onclick: agregarFirmas, title: 'Agregar firmas guardadas (o en blanco) donde marcaste, o al final' }) : null,
        boton('Vista previa PDF', { icono: 'ojo', onclick: (ev) => vistaPrevia(ev.currentTarget) }),
        boton('Descargar Word', { icono: 'descargar', onclick: async () => { try { descargar(await exportarWord(ctx, doc), nombreArchivo(doc, 'docx')); } catch (err) { avisar(err.message, 'error'); } } }),
        editable && d.borrador !== undefined ? boton('Descartar borrador', { icono: 'basura', onclick: descartarBorrador }) : null,
        ctx.puede('sst', 'crear') ? boton('Guardar versión', { icono: 'check', tipo: 'primario', onclick: guardar }) : null),
      el('div', { class: 'ed-grid' },
        el('div', { class: 'ed-hoja' }, el('p', { class: 'texto-suave texto-chico' }, 'Haz clic en cualquier texto para corregirlo. Con los botones de cada franja o bloque lo subes, bajas, eliminas o agregas algo debajo. Lo que tocas queda marcado para el chat.'), papel),
        el('aside', { class: 'ed-chat ficha', ondragover: (ev) => { if (editable && ev.dataTransfer?.types?.includes('Files')) ev.preventDefault(); },
          ondrop: (ev) => { const fs = [...(ev.dataTransfer?.files ?? [])]; if (editable && fs.length) { ev.preventDefault(); refs.agregar(fs); } } },
          el('div', { class: 'ed-chat-cab' }, icono('chat', { tam: 18 }), el('strong', {}, 'Pedir cambios a la IA')),
          refs, mensajes, chipSel, entrada,
          el('div', { class: 'ed-escribir' }, editable ? boton('Adjuntar', { icono: 'mas', onclick: refs.adjuntar, title: 'PDF, Word o fotos para que la IA los lea (también puedes pegar una imagen o arrastrar el archivo al chat)' }) : null, el('span', { class: 'rv-espaciador' }), enviar),
          el('p', { class: 'texto-suave texto-chico' }, 'Propone cambios; tú decides si se aplican. Revisa siempre antes de guardar la versión.'))));
  }
}
