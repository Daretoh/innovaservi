// Archivos de una salida médica (SST 017): los que haga falta, cada uno con su nombre. Se agregan con el botón, con la
// cámara o arrastrándolos a la carpeta; cada archivo se guarda por separado (no se juntan en un PDF). Cambiar el nombre
// no toca el archivo. Quitar es un borrado lógico: el equipo de ISgestión lo puede recuperar.
import { el } from '../../core/ui/dom.js?v=7092fa90';
import { icono } from '../../core/ui/iconos.js?v=7092fa90';
import { boton } from '../../core/ui/tabla.js?v=7092fa90';
import { abrirFormulario } from '../../core/ui/modal.js?v=7092fa90';
import { avisar } from '../../core/ui/aviso.js?v=7092fa90';
import { elegirArchivos, tomarFotos } from '../../core/ui/camara.js?v=7092fa90';
import { aJpeg, esImagen } from '../../core/imagenes.js?v=7092fa90';
import { subirArchivo, urlFirmada, megas } from '../../core/adjuntos.js?v=7092fa90';
import { fechaLarga, diaLocal } from '../../core/ui/formato.js?v=7092fa90';

const TIPOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
// Windows sin Office entrega .docx y .xlsx sin tipo: se deduce de la extensión
const POR_EXT = { pdf: 0, jpg: 1, jpeg: 1, png: 2, webp: 3, doc: 4, docx: 5, xls: 6, xlsx: 7 };
const conTipo = (f) => { const i = POR_EXT[/\.([a-z0-9]+)$/i.exec(f.name || '')?.[1]?.toLowerCase()]; return f.type || i === undefined ? f : new File([f], f.name, { type: TIPOS[i] }); };
const ACEPTA = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.doc,.docx,.xls,.xlsx';

export async function archivosDe(ctx, salidaIds) {
  if (!salidaIds.length) return [];
  const { data, error } = await ctx.api.from('adjuntos').select('id, nombre, ruta, registro_id, tamano, created_at').eq('empresa_id', ctx.empresa.id)
    .eq('tabla', 'sst_salidas').in('registro_id', salidaIds).is('deleted_at', null).order('created_at');
  if (error) throw error;
  return data;
}

// El nombre se edita sin la extensión, para que el archivo siga abriendo
const partes = (nombre) => { const m = /^(.*?)(\.[A-Za-z0-9]{1,5})?$/.exec(nombre || ''); return [m?.[1] || nombre || 'archivo', m?.[2] ?? '']; };

export function renombrar(ctx, a, alCambiar) {
  const [base, ext] = partes(a.nombre);
  abrirFormulario({
    titulo: 'Cambiar nombre del archivo',
    campos: [{ id: 'nombre', etiqueta: 'Nombre', requerido: true, valor: base, ayuda: 'Ej.: Informe de la mutual, Receta, Certificado de alta.' }],
    alGuardar: async (v) => {
      const limpio = v.nombre.trim().slice(0, 150);
      if (!limpio) throw new Error('Escribe un nombre.');
      const nombre = ext && limpio.toLowerCase().endsWith(ext.toLowerCase()) ? limpio : `${limpio}${ext}`;
      const { data, error } = await ctx.api.from('adjuntos').update({ nombre }).eq('id', a.id).select('id');
      if (error) throw new Error(error.message);
      if (!data.length) throw new Error('No tienes permiso para cambiar este archivo.');
      avisar('Nombre cambiado.'); alCambiar();
    },
  });
}

const quitar = (ctx, a, alCambiar) => abrirFormulario({
  titulo: 'Quitar archivo', mensaje: `"${a.nombre}" sale de la carpeta de esta salida.`, campos: [], textoGuardar: 'Quitar',
  alGuardar: async () => {
    const { error } = await ctx.api.from('adjuntos').update({ deleted_at: new Date().toISOString() }).eq('id', a.id);
    if (error) throw new Error(error.message);
    avisar('Archivo quitado.'); alCambiar();
  },
});

// La ventana se abre antes de pedir el enlace: si no, el teléfono la bloquea
async function ver(ctx, a) {
  const v = window.open('', '_blank');
  try { const u = await urlFirmada(ctx.api, a.ruta, 300); if (v) v.location = u; else window.open(u, '_blank', 'noopener'); }
  catch (e) { v?.close(); avisar(e.message, 'error'); }
}
async function descargar(ctx, a, b) {
  b.disabled = true;
  try {
    const r = await fetch(await urlFirmada(ctx.api, a.ruta, 120));
    if (!r.ok) throw new Error('No se pudo descargar el archivo.');
    const u = URL.createObjectURL(await r.blob());
    const x = el('a', { href: u, download: a.nombre }); document.body.append(x); x.click(); x.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
  } catch (e) { avisar(e.message, 'error'); } finally { b.disabled = false; }
}

// Sección Archivos de la ficha. documento = ruta del registro generado (se marca y no se quita: se rehace)
export function seccionArchivos(ctx, salida, archivos, alCambiar) {
  const crear = ctx.puede('sst', 'crear'); const editar = ctx.puede('sst', 'editar'); const eliminar = ctx.puede('sst', 'eliminar');
  const estado = el('p', { class: 'texto-suave texto-chico', 'aria-live': 'polite' });
  let subiendo = false;
  async function subir(lista) {
    if (!lista.length || subiendo) return;
    subiendo = true;
    let bien = 0; const mal = [];
    for (const [i, f] of lista.entries()) {
      estado.textContent = `Subiendo ${i + 1} de ${lista.length}: ${f.name}`;
      try {
        const archivo = conTipo(esImagen(f) ? await aJpeg(f) : f);
        await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'sst', archivo, tabla: 'sst_salidas', registroId: salida.id, tipos: TIPOS });
        bien += 1;
      } catch (e) { mal.push(`${f.name}: ${e.message}`); }
    }
    subiendo = false; estado.textContent = '';
    if (mal.length) avisar(`No se subió ${mal.join(' · ')}`, 'error');
    else avisar(bien === 1 ? 'Archivo agregado.' : `${bien} archivos agregados.`);
    if (bien) alCambiar();
  }
  const fila = (a) => {
    const firmado = a.ruta === salida.firmado_ruta; const generado = a.ruta === salida.pdf_ruta || firmado;
    return el('div', { class: 'sm-archivo' },
      icono(esImagen({ name: a.nombre }) ? 'camara' : 'documento', { tam: 18 }),
      el('button', { type: 'button', class: 'sm-archivo-n', title: 'Abrir', onclick: () => ver(ctx, a) }, el('strong', {}, a.nombre),
        el('span', { class: 'texto-suave texto-chico' }, [firmado ? 'Con las firmas de WhatsApp' : generado ? 'Documento generado' : null, fechaLarga(diaLocal(a.created_at)), a.tamano ? (a.tamano < 1e5 ? `${Math.max(1, Math.round(a.tamano / 1024))} KB` : megas(a.tamano)) : null].filter(Boolean).join(' · '))),
      el('span', { class: 'sm-archivo-acc' },
        editar ? el('button', { type: 'button', class: 'boton-icono', title: 'Cambiar nombre', 'aria-label': `Cambiar nombre de ${a.nombre}`, onclick: () => renombrar(ctx, a, alCambiar) }, icono('editar', { tam: 16 })) : null,
        el('button', { type: 'button', class: 'boton-icono', title: 'Descargar', 'aria-label': `Descargar ${a.nombre}`, onclick: (ev) => descargar(ctx, a, ev.currentTarget) }, icono('descargar', { tam: 16 })),
        eliminar && !generado ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar', 'aria-label': `Quitar ${a.nombre}`, onclick: () => quitar(ctx, a, alCambiar) }, icono('basura', { tam: 16 })) : null));
  };
  const caja = el('section', { class: 'ficha sm-sec sm-archivos' },
    el('div', { class: 'sm-sec-cab' }, el('h2', {}, icono('carpeta', { tam: 18 }), 'Archivos', el('span', { class: 'sd-cuenta' }, String(archivos.length))),
      crear ? el('div', { class: 'listado-acciones' },
        boton('Foto', { icono: 'camara', onclick: async () => subir(await tomarFotos({ titulo: 'Salida médica', textoListo: 'Subir' })) }),
        boton('Agregar archivos', { icono: 'mas', tipo: 'primario', onclick: async () => subir(await elegirArchivos({ accept: ACEPTA })) })) : null),
    archivos.length ? el('div', { class: 'sm-lista' }, archivos.map(fila)) : el('p', { class: 'texto-suave' }, 'La carpeta está vacía.'),
    estado,
    crear ? el('p', { class: 'texto-suave texto-chico sm-ayuda' }, 'Certificados, informes, recetas, denuncia o el documento firmado. Puedes elegir varios o arrastrarlos aquí.') : null);
  if (crear) {
    caja.addEventListener('dragover', (ev) => { if (![...(ev.dataTransfer?.types ?? [])].includes('Files')) return; ev.preventDefault(); caja.classList.add('sm-soltar'); });
    caja.addEventListener('dragleave', (ev) => { if (!caja.contains(ev.relatedTarget)) caja.classList.remove('sm-soltar'); });
    caja.addEventListener('drop', (ev) => { if (!ev.dataTransfer?.files?.length) return; ev.preventDefault(); caja.classList.remove('sm-soltar'); subir([...ev.dataTransfer.files]); });
  }
  return caja;
}
