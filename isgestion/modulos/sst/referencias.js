// Referencias de un documento preventivo para la IA del editor (SST 013, 2026-12-11, pedido de Enzo): archivos (PDF o
// Word), imágenes y enlaces que se adjuntan solo para ese documento. El chat los lee al redactar y al corregir. Del Word
// se guarda el texto (se lee aquí, en el navegador); el PDF, las imágenes y los enlaces los abre la función.
// Los datos fijos de la empresa (mutual, dotación, turnos, ficha) van en Prevención → Datos y firmas, no aquí.
import { el } from '../../core/ui/dom.js?v=b08be62e';
import { icono } from '../../core/ui/iconos.js?v=b08be62e';
import { boton } from '../../core/ui/tabla.js?v=b08be62e';
import { abrirFormulario } from '../../core/ui/modal.js?v=b08be62e';
import { avisar } from '../../core/ui/aviso.js?v=b08be62e';
import { subirArchivo, urlFirmada, eliminarArchivo } from '../../core/adjuntos.js?v=b08be62e';
import { comprimirFoto } from '../../core/imagenes.js?v=b08be62e';
import { leerContenido, esDocx, esPdf } from './revisar-ia.js?v=b08be62e';

const TIPOS = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'image/webp'];
const ICONO = { archivo: 'documento', imagen: 'camara', enlace: 'enlace' };

// Sube un archivo como referencia del documento (también desde Nueva charla)
export async function subirReferencia(ctx, documentoId, f) {
  const imagen = /^image\//.test(f.type);
  if (!imagen && !esPdf(f.name, f.type) && !esDocx(f.name, f.type)) throw new Error(`${f.name}: sube un PDF, un Word (.docx) o una imagen.`);
  // Del Word, el texto (la IA no abre .docx); se revisa antes de subir para no dejar archivos sin fila
  const texto = esDocx(f.name, f.type) ? (await leerContenido(f)).texto.slice(0, 200000) : null;
  const archivo = imagen ? await comprimirFoto(f).catch(() => f) : f;
  const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'sst', archivo, tabla: 'sst_doc_referencias', tipos: TIPOS, maxBytes: 10 * 1024 * 1024 });
  const { error } = await ctx.api.from('sst_doc_referencias').insert({
    empresa_id: ctx.empresa.id, documento_id: documentoId, tipo: imagen ? 'imagen' : 'archivo', nombre: f.name.slice(0, 200), ruta, texto });
  if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.message); }
}

export function panelReferencias(ctx, d, { editable }) {
  const caja = el('details', { class: 'ed-refs' });
  const resumen = el('summary', {}, icono('enlace', { tam: 14 }), el('span', {}, 'Referencias para la IA'));
  const lista = el('div', { class: 'ed-refs-lista' });
  const acciones = editable ? el('div', { class: 'ed-refs-acc' },
    boton('Archivo o imagen', { icono: 'mas', onclick: () => elegir.click() }),
    boton('Enlace', { icono: 'enlace', onclick: () => nuevoEnlace() })) : null;
  const elegir = el('input', { type: 'file', hidden: true, multiple: true, accept: '.pdf,.docx,image/jpeg,image/png,image/webp',
    onchange: () => { const fs = [...elegir.files]; elegir.value = ''; caja.agregar(fs); } });
  // Para el chat: Adjuntar, pegar o arrastrar; subiendo se espera antes de preguntarle a la IA
  caja.adjuntar = () => elegir.click();
  caja.subiendo = Promise.resolve();
  caja.agregar = (fs) => { caja.open = true; const espera = el('p', { class: 'texto-suave texto-chico' }, `Subiendo ${fs.length === 1 ? fs[0].name : `${fs.length} archivos`}…`); lista.append(espera);
    return (caja.subiendo = caja.subiendo.then(async () => { for (const f of fs) await subir(f); await cargar(); espera.remove(); })); };
  caja.append(resumen, el('p', { class: 'texto-suave texto-chico' },
    'Documentos, fotos o enlaces que la IA debe tener en cuenta solo para este documento (ej.: el PTS del cliente, la ficha del equipo, una ley). Los datos que siempre son los mismos van en Datos y firmas.'),
  lista, acciones, elegir);

  async function cargar() {
    const { data, error } = await ctx.api.from('sst_doc_referencias').select('id, tipo, nombre, ruta, url, nota, created_by')
      .eq('documento_id', d.id).order('created_at');
    if (error) { lista.replaceChildren(el('p', { class: 'texto-suave texto-chico' }, error.message)); return; }
    resumen.querySelector('span').textContent = `Referencias para la IA${data.length ? ` (${data.length})` : ''}`;
    if (data.length && !caja.dataset.visto) { caja.open = true; caja.dataset.visto = '1'; }
    lista.replaceChildren(...(data.length ? data.map(fila) : [el('p', { class: 'texto-suave texto-chico' }, 'Sin referencias.')]));
  }
  const fila = (r) => el('div', { class: 'ed-ref' },
    icono(ICONO[r.tipo] ?? 'documento', { tam: 16 }),
    el('button', { type: 'button', class: 'ed-ref-nombre', title: r.url || r.nombre, onclick: () => abrir(r) },
      el('span', {}, r.nombre), r.nota ? el('span', { class: 'texto-suave texto-chico' }, r.nota) : null),
    editable ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${r.nombre}`, onclick: () => quitar(r) }, icono('basura', { tam: 14 })) : null);

  async function abrir(r) {
    if (r.url) { window.open(r.url, '_blank', 'noopener'); return; }
    try { window.open(await urlFirmada(ctx.api, r.ruta, 300), '_blank', 'noopener'); } catch (e) { avisar(e.message, 'error'); }
  }
  async function quitar(r) {
    const { error } = await ctx.api.from('sst_doc_referencias').delete().eq('id', r.id);
    if (error) { avisar(error.message, 'error'); return; }
    if (r.ruta) await eliminarArchivo(ctx.api, r.ruta).catch(() => {});
    cargar();
  }
  async function subir(f) {
    try { await subirReferencia(ctx, d.id, f); avisar(`${f.name} agregado a las referencias.`); } catch (e) { avisar(e.message, 'error'); }
  }
  const nuevoEnlace = () => abrirFormulario({
    titulo: 'Agregar enlace',
    campos: [
      { id: 'url', etiqueta: 'Enlace', requerido: true, ayuda: 'Una página o PDF público (ej.: una ley en bcn.cl, una guía del ISP o de la mutual).' },
      { id: 'nombre', etiqueta: 'Nombre', ayuda: 'Cómo se verá en la lista. Si lo dejas vacío, se usa el enlace.' },
      { id: 'nota', etiqueta: 'Para qué sirve (opcional)', ayuda: 'Ej.: "usar los límites de exposición de aquí".' },
    ],
    textoGuardar: 'Agregar',
    alGuardar: async (v) => {
      let url = v.url.trim();
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      try { new URL(url); } catch { throw new Error('El enlace no es válido.'); }
      const nombre = (v.nombre?.trim() || url.replace(/^https?:\/\//i, '')).slice(0, 200);
      const { error } = await ctx.api.from('sst_doc_referencias').insert({ empresa_id: ctx.empresa.id, documento_id: d.id, tipo: 'enlace', nombre, url, nota: v.nota?.trim() || null });
      if (error) throw new Error(error.message.includes('sst_doc_ref_forma') ? 'El enlace no es válido.' : error.message);
      cargar();
    },
  });

  cargar();
  return caja;
}

// Lo que la función no pudo leer, como aviso en el chat
export const textoAvisosReferencias = (r) => (r?.avisos_referencias?.length ? r.avisos_referencias.join(' ') : '');
