// Charlas propias (SST 019, 2026-12-29, pedido de Enzo y Jocelyn): la de 5 minutos antes de empezar u otra cualquiera. Es un
// documento preventivo de tipo 'charla' en la carpeta Charlas, que le da el código. Se parte a mano (el esquema con sus
// partes) o desde una referencia (archivo, foto o documento ya cargado), que la IA lee para escribirla; las dos quedan en
// el editor para cambiarlas. Con su versión guardada se da en Registros de entrega → Charla (abrirCharla en servicios.js).
import { abrirFormulario } from '../../core/ui/modal.js?v=52d317e2';
import { avisar } from '../../core/ui/aviso.js?v=52d317e2';
import { urlFirmada } from '../../core/adjuntos.js?v=52d317e2';
import { subirReferencia } from './referencias.js?v=52d317e2';
import { pedirIA } from './revisar-ia.js?v=52d317e2';

const CARPETA = 'Charlas';
const PREFIJO = 'CHA-PREV';
export const esCarpetaCharlas = (c) => c?.prefijo === PREFIJO;

// Partes de una charla y qué va en cada una. Lo que está entre corchetes la app lo marca como pendiente
const PARTES = [
  ['Introducción', 'Por qué hablamos de esto hoy, en dos o tres frases'],
  ['Desarrollo', 'Los riesgos y qué hay que hacer para cuidarse'],
  ['Ejemplo', 'Una situación real del trabajo'],
  ['Pregunta para el grupo', 'Una pregunta para que participen'],
  ['Mensaje final', 'La idea que todos deben recordar'],
];
const esquema = (titulo, codigo, minutos) => ({
  titulo, subtitulo: `Charla de seguridad · ${minutos} minutos`, codigo: codigo ?? '', version: '1', cambios: 'Versión inicial',
  secciones: PARTES.map(([t, ayuda], i) => ({ titulo: `${i + 1}. ${t}`, bloques: [{ tipo: 'parrafo', texto: `[${ayuda}]`, items: [], columnas: [], filas: [] }] })),
});

const pedido = (minutos, extra) => [
  `Es una charla de seguridad de ${minutos} minutos que un supervisor o capataz lee en voz alta a su cuadrilla. NO es un procedimiento: no uses la estructura habitual de un documento.`,
  `Usa exactamente estas secciones, en este orden y con estos títulos: ${PARTES.map(([t, a], i) => `"${i + 1}. ${t}" (${a.toLowerCase()})`).join(', ')}.`,
  `Unas ${minutos * 110} palabras en total. Palabras simples y directas, sin tecnicismos ni citas de leyes. Sin tablas; en Desarrollo puedes usar una lista corta.`,
  'Básate en las referencias adjuntas: toma de ahí los riesgos y las medidas, y no agregues datos, cifras ni exigencias que no estén en ellas. No dejes nada entre corchetes.',
  extra ? `Además: ${extra}` : '',
].filter(Boolean).join('\n');

async function carpetaCharlas(ctx, cats) {
  const hay = cats.find(esCarpetaCharlas);
  if (hay) return hay.id;
  const orden = Math.max(0, ...cats.map((c) => c.orden ?? 0)) + 1;
  const { data, error } = await ctx.api.from('sst_doc_categorias').insert({ empresa_id: ctx.empresa.id, nombre: CARPETA, prefijo: PREFIJO, orden }).select('id').single();
  if (error?.code === '23505') {   // ya había una carpeta "Charlas" sin prefijo: se usa esa y se le pone
    const r = await ctx.api.from('sst_doc_categorias').update({ prefijo: PREFIJO }).eq('empresa_id', ctx.empresa.id).ilike('nombre', CARPETA).select('id');
    if (r.data?.length) return r.data[0].id;
  }
  if (error) throw new Error(`No se pudo crear la carpeta ${CARPETA}: ${error.message}`);
  return data.id;
}

// Última versión de un documento ya cargado, como archivo para dejarlo de referencia de la charla
async function archivoDe(ctx, ruta) {
  const r = await fetch(await urlFirmada(ctx.api, ruta, 120));
  if (!r.ok) throw new Error('No se pudo abrir el documento de referencia.');
  const blob = await r.blob();
  return new File([blob], ruta.split('/').pop().replace(/^[0-9a-f-]{36}-/, ''), { type: blob.type });
}

export async function nuevaCharla(ctx, cats) {
  const [sig, docs] = await Promise.all([
    ctx.api.rpc('sst_doc_siguiente_codigo', { p_empresa: ctx.empresa.id, p_prefijo: PREFIJO }),
    ctx.api.from('sst_documentos').select('id, codigo, titulo, sst_documento_versiones(archivo, fecha, created_at)').eq('empresa_id', ctx.empresa.id).eq('activo', true).is('deleted_at', null).order('codigo').order('titulo'),
  ]);
  const conArchivo = (docs.data ?? []).map((d) => ({ ...d, v: [...d.sst_documento_versiones].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.created_at.localeCompare(a.created_at))[0] }))
    .filter((d) => /\.(pdf|docx)$/i.test(d.v?.archivo ?? ''));
  let creada = null;   // si algo falla después de crearla, al reintentar no se crea otra
  abrirFormulario({
    titulo: 'Nueva charla',
    mensaje: `Queda en la carpeta ${CARPETA} con el código ${sig.data ?? `${PREFIJO}-01`}. Para escribirla a mano, deja vacías las referencias. Si eliges una, la IA la lee y escribe la charla. En los dos casos se abre en el editor para cambiar lo que quieras.`,
    campos: [
      { id: 'titulo', etiqueta: 'Tema de la charla', requerido: true, ayuda: 'Ej.: Uso correcto del arnés.' },
      { id: 'minutos', etiqueta: 'Duración', opciones: [['5', '5 minutos (antes de empezar)'], ['10', '10 minutos'], ['15', '15 minutos'], ['30', '30 minutos']], valor: '5' },
      { id: 'documento', etiqueta: 'Referencia: un documento ya cargado (opcional)', opciones: [['', 'Ninguno'], ...conArchivo.map((d) => [d.id, [d.codigo, d.titulo].filter(Boolean).join(' · ')])], valor: '' },
      { id: 'archivo', etiqueta: 'Referencia: PDF, Word o foto (opcional)', tipo: 'file', multiple: false, accept: 'application/pdf,.docx,image/jpeg,image/png' },
      { id: 'extra', etiqueta: 'Qué debe destacar la IA (opcional)', tipo: 'textarea', filas: 2, ayuda: 'Solo si usas una referencia. Ej.: enfocarla en el trabajo sobre estanques.' },
    ],
    textoGuardar: 'Crear charla',
    alGuardar: async (v) => {
      const titulo = v.titulo.trim(); const minutos = Number(v.minutos);
      if (!titulo) throw new Error('Escribe el tema de la charla.');
      if (!creada) {
        const { data, error } = await ctx.api.from('sst_documentos').insert({ empresa_id: ctx.empresa.id, categoria_id: await carpetaCharlas(ctx, cats), tipo: 'charla', titulo, revisar_meses: 12 }).select('id, codigo').single();
        if (error) throw new Error(error.message);
        creada = data;
      }
      const guardar = async (borrador) => {
        const { data, error } = await ctx.api.from('sst_documentos').update({ borrador }).eq('id', creada.id).select('id');
        if (error || !data?.length) throw new Error(error?.message ?? 'Sin permiso para guardar: pide editar en Prevención SST.');
      };
      await guardar(esquema(titulo, creada.codigo, minutos));
      const doc = conArchivo.find((d) => d.id === v.documento);
      let aviso = [`Charla ${creada.codigo ?? ''} creada: complétala y guárdala como versión.`];
      if (doc || v.archivo?.size) {
        try {
          if (doc) await subirReferencia(ctx, creada.id, await archivoDe(ctx, doc.v.archivo));
          if (v.archivo?.size) await subirReferencia(ctx, creada.id, v.archivo);
          avisar('Leyendo la referencia y escribiendo la charla. Suele tardar menos de un minuto…');
          const r = await pedirIA(ctx.api, { empresa_id: ctx.empresa.id, accion: 'redactar', nombre: titulo, area: '', codigo: creada.codigo ?? '', indicaciones: pedido(minutos, v.extra?.trim()), documento_id: creada.id });
          if (r.avisos_referencias?.length) throw new Error(r.avisos_referencias.join(' '));   // sin la referencia, la charla saldría inventada
          await guardar({ ...r.documento, titulo, subtitulo: `Charla de seguridad · ${minutos} minutos`, codigo: creada.codigo ?? '', version: '1', cambios: 'Versión inicial' });
          aviso = [`Charla ${creada.codigo ?? ''} escrita desde la referencia: revísala y guárdala como versión.`];
        } catch (e) { aviso = [`La charla quedó creada con su esquema, pero la IA no la pudo escribir: ${e.message} Puedes escribirla a mano o pedírsela en el chat.`, 'error']; }
      }
      avisar(...aviso);
      location.hash = ctx.ruta('sst.editar', { id: creada.id });
    },
  });
}
