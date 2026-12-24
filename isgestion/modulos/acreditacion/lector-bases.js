// Lector de bases del cliente (2026-12-23, pedido de Enzo): se sube el PDF, Word o fotos con lo que pide el cliente y Claude
// (Edge Function leer-documento, modo requisitos) lo separa en puntos, dice de qué tipo es cada uno y busca en ISgestión
// qué documento lo cumple. La persona lo revisa y corrige; recién al confirmar se ordena la carpeta (acr_aplicar_bases,
// todo o nada). No se borra nada: lo que ya estaba conserva sus archivos.
import { el } from '../../core/ui/dom.js?v=8ba11047';
import { icono } from '../../core/ui/iconos.js?v=8ba11047';
import { boton } from '../../core/ui/tabla.js?v=8ba11047';
import { avisar } from '../../core/ui/aviso.js?v=8ba11047';
import { subirArchivo, eliminarArchivo } from '../../core/adjuntos.js?v=8ba11047';
import { prepararArchivos } from '../../core/imagenes.js?v=8ba11047';
import { leerArchivosConIA } from '../../core/lector-ia.js?v=8ba11047';
import { selector, ventana, ponerCss } from './selector.js?v=8ba11047';
import { paraBase, idDe, docsDePunto } from './catalogo.js?v=8ba11047';
import { estadoPunto } from './datos.js?v=8ba11047';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const TIPOS = [['empresa|unica', 'De la empresa'], ['empresa|mensual', 'Cada mes'], ['trabajador|unica', 'De cada trabajador'], ['terreno|unica', 'En terreno']];

// Catálogo corto para la IA: D1, D2… (documentos) y R1, R2… (requisitos que ya están)
export function paraLaIA(items, req) {
  const dRef = new Map(); const rRef = new Map();
  const catalogo = items.filter((i) => i.origen !== 'Cada mes').map((i, n) => { dRef.set(`D${n + 1}`, i); return { ref: `D${n + 1}`, origen: i.origen, nombre: `${i.nombre} [${i.grupo}]`.slice(0, 160) }; });
  const existentes = req.map((r, n) => { rRef.set(`R${n + 1}`, r); return { ref: `R${n + 1}`, nombre: r.nombre.slice(0, 160), tipo: r.periodicidad === 'mensual' ? 'mensual' : r.clase }; });
  return { catalogo, existentes, dRef, rRef };
}

// Lo que devolvió la IA → puntos para revisar. Solo se aceptan referencias que existen y que sirven para ese tipo de punto.
export function leerPuntos(datos, { dRef, rRef }) {
  const usados = new Set();
  return (Array.isArray(datos?.puntos) ? datos.puntos : []).slice(0, 150).map((p) => {
    const clase = p.periodicidad === 'mensual' ? 'empresa' : ['empresa', 'trabajador', 'terreno'].includes(p.clase) ? p.clase : 'empresa';
    const r = rRef.get(p.requisito); const toma = r && !usados.has(r.id) ? r : null; if (toma) usados.add(toma.id);
    return {
      // Lo de cada mes es opcional: viene sin marcar, salvo que ya se pida
      incluir: p.periodicidad !== 'mensual' || (toma?.activo && toma.periodicidad === 'mensual') || false, numero: String(p.numero ?? '').slice(0, 12), seccion: String(p.seccion ?? '').slice(0, 160).trim(), nombre: String(p.nombre ?? '').slice(0, 400).trim(), nota: String(p.detalle ?? '').slice(0, 600).trim(),
      tipo: `${clase}|${clase === 'empresa' && p.periodicidad === 'mensual' ? 'mensual' : 'unica'}`,
      docs: new Set((Array.isArray(p.docs) ? p.docs : []).map((x) => dRef.get(x)?.id).filter(Boolean)),
      faltan: (Array.isArray(p.faltan) ? p.faltan : []).map((x) => String(x).slice(0, 200).trim()).filter(Boolean), req: toma,
    };
  }).filter((p) => p.nombre);
}

export async function abrirLector(ctx, { c, nombre, items, docs, req, cumplimientos = [], sitios, lugar, conTrabajadores }) {
  await ponerCss();
  let archivos = []; let puntos = []; let titulo = ''; let sitio = lugar || ''; let sobran = [];
  const porId = new Map(items.map((i) => [i.id, i]));
  const deSitio = () => req.filter((r) => (r.sitio_id ?? '') === sitio);
  const v = ventana(`Leer requisitos de ${nombre}`, { textoGuardar: 'Ordenar la carpeta', alGuardar: confirmar });
  v.guardar.hidden = true;

  // Documentos de un punto que sirven para su tipo (empresa: el documento; trabajador: lo de cada uno)
  const sirven = (p) => { const [clase, per] = p.tipo.split('|'); return per === 'mensual' || clase === 'terreno' ? [] : [...p.docs].filter((id) => porId.get(id)?.modos.includes(clase === 'trabajador' ? 'trab' : 'doc')); };
  function estadoDe(p) {
    const [clase, per] = p.tipo.split('|');
    if (clase === 'terreno') return ['En terreno', 'chip-na'];
    if (per === 'mensual') return ['Cada mes', 'chip-na'];
    const l = sirven(p);
    if (clase === 'trabajador') return p.faltan.length ? ['Falta', 'chip-venc'] : ['Por trabajador', 'chip-na'];
    const e = estadoPunto({ id: p.req?.id ?? 'x', tipo_id: null }, cumplimientos, docs, [...l.map((id) => { const b = paraBase(id); return { requisito_id: p.req?.id ?? 'x', sst_documento_id: b.sst, tipo_id: b.tipo_id }; }), ...p.faltan.map((etiqueta) => ({ requisito_id: p.req?.id ?? 'x', etiqueta }))]);
    return e.k === 'ok' ? ['Lo tienes', 'chip-ok'] : e.k === 'prox' ? ['Por vencer', 'chip-prox'] : e.k === 'parte' ? [`${e.bien} de ${e.docs.length}`, 'chip-prox'] : ['Falta', 'chip-venc'];
  }

  // ---- 1. Elegir el archivo
  function paso1(error = '') {
    const entrada = el('input', { type: 'file', multiple: true, hidden: true, accept: `application/pdf,.pdf,${DOCX},.docx,image/*`, onchange: (ev) => leer([...ev.currentTarget.files]) });
    const zona = el('div', { class: 'acr-suelta', ondragover: (ev) => { ev.preventDefault(); zona.classList.add('sobre'); }, ondragleave: () => zona.classList.remove('sobre'), ondrop: (ev) => { ev.preventDefault(); leer([...ev.dataTransfer.files]); } },
      icono('documento', { tam: 30 }), el('strong', {}, 'Las bases o requisitos del cliente'), el('p', { class: 'texto-suave' }, 'PDF, Word o hasta 4 fotos del papel'), boton('Elegir archivo', { tipo: 'primario', onclick: () => entrada.click() }), entrada);
    v.cuerpo.replaceChildren(sitios.length ? el('div', { class: 'form-fila' }, el('label', { for: 'acr-lec-lugar' }, 'Para'), el('select', { class: 'campo', id: 'acr-lec-lugar', onchange: (ev) => { sitio = ev.currentTarget.value; } },
      [['', 'Todos los lugares'], ...sitios.map((s) => [s.id, `Solo ${s.nombre}`])].map(([x, t]) => el('option', { value: x, selected: x === sitio }, t)))) : '',
    zona, el('p', { class: 'texto-suave texto-chico' }, 'Se lee con IA y la revisas antes de guardar. Nada de lo que ya está se borra.'), conTrabajadores ? '' : el('p', { class: 'acr-aviso' }, 'Tu cuenta no ve los documentos de los trabajadores: esos puntos quedarán sin ligar.'), error ? el('p', { class: 'texto-error', role: 'alert' }, error) : '');
  }

  // ---- 2. Leer
  async function leer(fs) {
    if (!fs.length) return;
    archivos = fs;
    const reloj = el('span', { class: 'texto-suave' }, 'Un papel de una página toma cerca de un minuto.');
    v.cuerpo.replaceChildren(el('div', { class: 'acr-suelta', role: 'status' }, el('span', { class: 'boton boton-secundario cargando', 'aria-hidden': 'true' }, 'Leyendo'), el('strong', {}, `Leyendo ${fs[0].name}`), reloj));
    const refs = paraLaIA(items, deSitio());
    try {
      const word = fs.find((f) => f.type === DOCX || /\.docx$/i.test(f.name));
      const extra = { catalogo: refs.catalogo, existentes: refs.existentes };
      if (word) { const { leerContenido } = await import('../sst/revisar-ia.js?v=8ba11047'); extra.texto = (await leerContenido(word)).texto; archivos = [word]; }
      const r = await leerArchivosConIA(ctx.api, { empresaId: ctx.empresa.id, modulo: 'acreditacion', modo: 'requisitos', fuentes: word ? [] : fs, extra });
      if (!v.d.isConnected) return;
      puntos = leerPuntos(r.datos, refs); titulo = String(r.datos?.titulo ?? '').slice(0, 280).trim() || fs[0].name.replace(/\.\w+$/, '');
      // Lo que ya está marcado como subido no se anota como faltante
      for (const p of puntos) if (p.req && !p.docs.size && cumplimientos.some((x) => x.requisito_id === p.req.id && x.periodo === 'unica')) { p.faltan = []; p.subido = true; }
      if (!puntos.length) throw new Error('No se encontraron requisitos en ese documento.');
      const tomados = new Set(puntos.map((p) => p.req?.id)); sobran = deSitio().filter((x) => x.activo && !tomados.has(x.id)).map((x) => ({ r: x, quitar: false }));
      paso2();
    } catch (e) { if (v.d.isConnected) paso1(e.message); }
  }

  // ---- 3. Revisar
  function paso2() {
    const resumen = el('div', { class: 'acr-lec-res' });
    const refrescar = () => {
      const l = puntos.filter((p) => p.incluir); const n = (t) => l.filter((p) => estadoDe(p)[0] === t).length;
      const nuevos = l.filter((p) => !p.req).length;
      resumen.replaceChildren(el('strong', {}, `${l.length} puntos`), ...[[n('Lo tienes'), 'ya los tienes', 'chip-ok'], [l.filter((p) => estadoDe(p)[1] === 'chip-prox').length, 'por completar', 'chip-prox'], [n('Falta'), 'faltan', 'chip-venc'], [l.length - nuevos, 'ya estaban en la carpeta', 'chip-na'], [nuevos, 'nuevos', 'chip-na']].filter(([x]) => x).map(([x, t, cl]) => el('span', { class: `chip ${cl}` }, `${x} ${t}`)));
      v.guardar.disabled = !l.length;
    };
    const fila = (p) => {
      const cont = el('div', { class: 'acr-lec' });
      const pintar = () => {
        const [clase, per] = p.tipo.split('|'); const [t, cl] = estadoDe(p); const conDocs = per !== 'mensual' && clase !== 'terreno';
        cont.classList.toggle('fuera', !p.incluir);
        const area = el('textarea', { class: 'campo', rows: 2, 'aria-label': `Punto ${p.numero}`, oninput: (ev) => { p.nombre = ev.currentTarget.value; } }); area.value = p.nombre;
        cont.replaceChildren(
          el('input', { type: 'checkbox', checked: p.incluir, 'aria-label': 'Incluir este punto', onchange: (ev) => { p.incluir = ev.currentTarget.checked; pintar(); refrescar(); } }),
          el('span', { class: 'acr-num' }, p.numero),
          el('div', {}, area, p.nota ? el('div', { class: 'texto-suave texto-chico' }, p.nota) : null, p.req ? el('div', { class: 'texto-chico' }, `Ya estaba como "${p.req.nombre}"`, ' ', el('button', { type: 'button', class: 'boton-enlace', onclick: () => { sobran.push({ r: p.req, quitar: false }); p.req = null; pintarSobran(); pintar(); refrescar(); } }, 'No es el mismo')) : null),
          el('select', { class: 'campo', 'aria-label': 'Tipo', 'data-nativo': '', onchange: (ev) => { p.tipo = ev.currentTarget.value; pintar(); refrescar(); } }, TIPOS.map(([x, n]) => el('option', { value: x, selected: x === p.tipo }, n))),
          el('div', { class: 'acr-lec-docs' }, conDocs ? [sirven(p).map((id) => el('span', {}, porId.get(id).nombre)), p.faltan.map((x) => el('span', { class: 'acr-falta' }, `No existe aún: ${x}`)), p.subido && !sirven(p).length && !p.faltan.length ? el('span', { class: 'texto-suave' }, 'Con el archivo que ya se subió') : null,
            el('button', { type: 'button', class: 'boton-enlace', onclick: () => elegir(p, () => { pintar(); refrescar(); }) }, sirven(p).length || p.faltan.length ? 'Cambiar' : 'Elegir documento')] : el('span', { class: 'texto-suave' }, per === 'mensual' ? (p.incluir ? 'Se marca mes a mes' : 'Opcional: márcalo si de verdad lo van a pedir') : 'Se revisa antes de ir')),
          el('div', {}, el('span', { class: `chip ${cl}` }, t)));
      };
      pintar(); return cont;
    };
    const cajaSobran = el('div', { class: 'acr-lec-sobran' });
    const pintarSobran = () => cajaSobran.replaceChildren(...(sobran.length ? [el('h3', {}, 'Ya estaban en la carpeta y no vienen en este papel'), el('p', { class: 'texto-suave texto-chico' }, 'Se mantienen, salvo los que marques. Al dejar de pedirlos conservan sus archivos.'),
      ...sobran.map((x) => el('label', { class: 'casilla' }, el('input', { type: 'checkbox', checked: x.quitar, onchange: (ev) => { x.quitar = ev.currentTarget.checked; } }), `Dejar de pedir: ${x.r.nombre}`))] : []));
    const secciones = [...new Set(puntos.map((p) => p.seccion))];
    const nom = el('input', { class: 'campo', id: 'acr-lec-tit', value: titulo, oninput: (ev) => { titulo = ev.currentTarget.value; } });
    v.cuerpo.replaceChildren(resumen, el('div', { class: 'form-fila' }, el('label', { for: 'acr-lec-tit' }, 'Nombre del documento'), nom),
      ...secciones.map((s) => el('div', {}, el('h3', {}, s || 'Sin ítem'), puntos.filter((p) => p.seccion === s).map(fila))), cajaSobran,
      el('div', {}, boton('Leer otro archivo', { icono: 'volver', onclick: () => { v.guardar.hidden = true; paso1(); } })));
    pintarSobran(); refrescar(); v.guardar.hidden = false; v.d.querySelector('.modal-cuerpo').scrollTop = 0;
  }

  function elegir(p, alCambiar) {
    const modo = p.tipo.startsWith('trabajador') ? 'trab' : 'doc'; const sel = new Set(sirven(p).map((id) => `${modo}|${id}`));
    const area = el('textarea', { class: 'campo', rows: 2, id: 'acr-lec-faltan' }); area.value = p.faltan.join('\n');
    const w = ventana(p.nombre, { textoGuardar: 'Listo', alGuardar: async () => { p.docs = new Set([...sel].map((k) => k.slice(k.indexOf('|') + 1))); p.faltan = area.value.split('\n').map((x) => x.trim().slice(0, 200)).filter(Boolean); alCambiar(); } });
    w.cuerpo.append(selector({ items, sel, modos: [modo] }), el('div', { class: 'form-fila' }, el('label', { for: 'acr-lec-faltan' }, 'Lo que piden y aún no existe en ISgestión (uno por línea)'), area));
  }

  // ---- 4. Guardar todo junto
  async function confirmar() {
    const l = puntos.filter((p) => p.incluir); if (l.some((p) => !p.nombre.trim())) throw new Error('Hay un punto sin nombre.');
    const rep = l.map((p) => p.nombre.trim()).filter((n, i, a) => a.indexOf(n) !== i);
    if (rep.length) throw new Error(`Hay dos puntos con el mismo nombre: ${rep[0]}`);
    const archivo = await prepararArchivos(archivos);
    const { ruta } = await subirArchivo(ctx.api, { empresaId: ctx.empresa.id, modulo: 'acreditacion', archivo, tabla: 'acr_bases' });
    const { error } = await ctx.api.rpc('acr_aplicar_bases', {
      p_empresa: ctx.empresa.id, p_tercero: c.id, p_sitio: sitio || null, p_nombre: titulo.trim() || archivo.name, p_archivo: ruta,
      p_puntos: l.map((p) => { const [clase, periodicidad] = p.tipo.split('|'); const conDocs = periodicidad !== 'mensual' && clase !== 'terreno';
        const elegidos = sirven(p).map(paraBase);
        // Un requisito que ya tenía su documento lo conserva si la lectura no trajo ninguno
        const previos = conDocs && p.req && !elegidos.length && !p.faltan.length ? docsDePunto(p.req, [], docs.tipos).map((d) => paraBase(idDe(d))).filter((b) => clase !== 'trabajador' || !b.tipo_id) : [];
        return { id: p.req?.id ?? null, nombre: p.nombre.trim(), numero: p.numero, seccion: p.seccion, nota: p.nota, clase, periodicidad, docs: conDocs ? [...elegidos, ...previos, ...p.faltan.map((etiqueta) => ({ etiqueta }))] : [] }; }),
      p_quitar: sobran.filter((x) => x.quitar).map((x) => x.r.id),
    });
    if (error) { await eliminarArchivo(ctx.api, ruta).catch(() => {}); throw new Error(error.code === '23505' ? 'Hay dos requisitos con el mismo nombre. Cambia uno.' : error.message); }
    avisar(`Carpeta de ${nombre} ordenada con ${l.length} puntos.`); ctx.refrescar();
  }

  paso1();
}
