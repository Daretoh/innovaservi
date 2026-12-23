// Un certificado de láminas (Taller 024): formulario a la izquierda y la hoja tal como se imprime a la derecha.
// Parámetros: id (uno hecho), orden (el de esa orden, o uno nuevo con los datos de su vehículo) o ninguno (en blanco).
import { el } from '../../../core/ui/dom.js?v=611b4517';
import { icono } from '../../../core/ui/iconos.js?v=611b4517';
import { boton } from '../../../core/ui/tabla.js?v=611b4517';
import { avisar } from '../../../core/ui/aviso.js?v=611b4517';
import { abrirFormulario } from '../../../core/ui/modal.js?v=611b4517';
import { hoyISO, diaLocal } from '../../../core/ui/formato.js?v=611b4517';
import { esTelefono } from '../../../core/movil.js?v=611b4517';
import { verPatente } from '../datos.js?v=611b4517';
import { pdfCertificado, VIDRIOS, CAMPOS_BASE, TAMANOS, CUIDADOS } from '../certificado.js?v=611b4517';

export default async function vista(ctx) {
  const tabla = () => ctx.api.from('tal_certificados');
  const { id, orden } = ctx.params;
  const [hecho, base, ord, autos] = await Promise.all([
    id ? tabla().select('*').eq('id', id).eq('empresa_id', ctx.empresa.id).is('deleted_at', null).maybeSingle()
      : orden ? tabla().select('*').eq('orden_id', orden).eq('empresa_id', ctx.empresa.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle() : { data: null },
    tabla().select('id, datos').eq('empresa_id', ctx.empresa.id).eq('es_base', true).is('deleted_at', null).maybeSingle(),
    orden && !id ? ctx.api.from('tal_ordenes').select('id, numero, termino_at, tal_vehiculos(patente, marca, modelo, color)').eq('id', orden).eq('empresa_id', ctx.empresa.id).maybeSingle() : { data: null },
    ctx.api.from('tal_vehiculos').select('patente, marca, modelo, color').eq('empresa_id', ctx.empresa.id).is('deleted_at', null).not('patente', 'is', null).order('created_at', { ascending: false }).limit(1000),
  ]);
  for (const r of [hecho, base, ord, autos]) if (r.error) throw r.error;
  const volver = el('a', { class: 'volver', href: ctx.ruta('taller.certificados') }, icono('volver'), 'Certificados');
  if (id && !hecho.data) return el('section', { class: 'listado' }, volver, el('p', {}, 'Este certificado ya no está.'));

  let fila = hecho.data;
  const v = ord.data?.tal_vehiculos;
  const c = fila ? { ...fila.datos, patente: fila.patente ?? '', fecha: fila.fecha ?? '' }
    : { instalador: '', rut: '', direccion: ctx.empresa.direccion ?? '', telefono: ctx.empresa.telefono ?? '', correo: ctx.empresa.email ?? '', flama1: '', flama2: '', uv: '',
      norma: 'Instalado según dto. 70.2019 Sub Transportes', ...(base.data?.datos ?? {}),
      marca: v?.marca ?? '', modelo: v?.modelo ?? '', color: v?.color ?? '', patente: v ? verPatente(v.patente) || '' : '', fecha: ord.data ? diaLocal(ord.data.termino_at) || hoyISO() : hoyISO() };
  c.vidrios = structuredClone(c.vidrios?.length ? c.vidrios : VIDRIOS);
  const edita = ctx.puede('taller', 'editar');
  let sucio = !fila;
  // Formato de impresión: se recuerda en este navegador
  const recordado = (() => { try { return localStorage.getItem('isg.certificado'); } catch { return null; } })();
  let tamano = TAMANOS.some(([t]) => t === recordado) ? recordado : TAMANOS[0][0];
  let bn = (() => { try { return localStorage.getItem('isg.certificado.bn') !== '0'; } catch { return true; } })();
  c.cuidados = [0, 1, 2].map((i) => (c.cuidados ?? CUIDADOS)[i] ?? '');
  c.web ??= ctx.empresa.web ?? '';
  c.timbre = c.timbre !== false;

  // ---- La hoja
  const hoja = el('iframe', { class: 'cert-hoja', title: 'Certificado tal como se imprime' });
  let turno = 0; let url = null;
  const pintar = async () => {
    if (esTelefono()) return;
    const mio = ++turno;
    try {
      const doc = await pdfCertificado(ctx, c, { tamano, bn });
      if (mio !== turno) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(doc.output('blob'));
      hoja.src = `${url}#toolbar=0&navpanes=0&view=Fit`;
    } catch (e) { avisar(`No se pudo armar la hoja: ${e.message}`, 'error'); }
  };
  let espera;
  const cambio = () => { sucio = true; clearTimeout(espera); espera = setTimeout(pintar, 500); };

  // ---- Formulario
  const campo = (k, etiqueta, { tipo = 'text', ayuda, ...attrs } = {}) => {
    const i = el('input', { class: 'campo', id: `cert-${k}`, type: tipo, value: c[k] ?? '', disabled: !edita, maxlength: tipo === 'date' ? null : 120, ...attrs });
    i.addEventListener('input', () => { c[k] = i.value; cambio(); });
    return el('div', { class: 'form-fila' }, el('label', { for: `cert-${k}` }, etiqueta), i, ayuda ? el('span', { class: 'texto-suave texto-chico' }, ayuda) : null);
  };
  const limpia = (p) => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const patente = campo('patente', 'Patente', { list: 'cert-autos', autocomplete: 'off', 'data-nativo': '' });
  patente.querySelector('input').addEventListener('change', (ev) => {
    const a = autos.data.find((x) => limpia(x.patente) === limpia(ev.target.value));
    if (!a) return;
    for (const k of ['marca', 'modelo', 'color']) if (a[k]) { c[k] = a[k]; document.getElementById(`cert-${k}`).value = a[k]; }
    cambio();
  });
  const vidrios = el('div', { class: 'cert-vidrios' });
  const pintarVidrios = () => vidrios.replaceChildren(...c.vidrios.map((x, i) => {
    const entrada = (k, etiqueta, clase) => {
      const n = el('input', { class: `campo ${clase}`, value: x[k] ?? '', disabled: !edita, maxlength: 60, 'aria-label': `${etiqueta} ${i + 1}` });
      n.addEventListener('input', () => { x[k] = n.value; cambio(); });
      return n;
    };
    return el('div', { class: 'cert-vidrio' }, entrada('nombre', 'Vidrio', ''), entrada('pct', 'Paso de luz del vidrio', 'cert-pct'),
      edita ? el('button', { type: 'button', class: 'boton-icono', title: 'Quitar este vidrio', 'aria-label': `Quitar ${x.nombre || 'vidrio'}`, onclick: () => { c.vidrios.splice(i, 1); pintarVidrios(); cambio(); } }, icono('basura', { tam: 16 })) : null);
  }));
  pintarVidrios();
  const cuidados = c.cuidados.map((x, i) => {
    const n = el('input', { class: 'campo', value: x, disabled: !edita, maxlength: 90, 'aria-label': `Cuidado ${i + 1}` });
    n.addEventListener('input', () => { c.cuidados[i] = n.value; cambio(); });
    return n;
  });

  // ---- Guardar, imprimir y descargar
  const usarBase = el('input', { type: 'checkbox' });
  const guardar = async () => {
    const datos = Object.fromEntries(['marca', 'modelo', 'color', ...CAMPOS_BASE].map((k) => [k, typeof c[k] === 'string' ? c[k].trim() : c[k] ?? '']));
    datos.cuidados = c.cuidados.map((x) => x.trim());
    datos.vidrios = c.vidrios.filter((x) => x.nombre?.trim() || x.pct?.trim());
    const cab = { patente: c.patente.trim().toUpperCase() || null, fecha: c.fecha || null, datos };
    const r = fila ? await tabla().update(cab).eq('id', fila.id).select('id').single()
      : await tabla().insert({ ...cab, empresa_id: ctx.empresa.id, orden_id: ord.data?.id ?? null }).select('id').single();
    if (r.error) throw new Error(r.error.message);
    const nuevo = !fila;
    fila = r.data; sucio = false;
    if (usarBase.checked) {
      const partida = Object.fromEntries(CAMPOS_BASE.map((k) => [k, datos[k]]));
      const b = base.data ? await tabla().update({ datos: partida }).eq('id', base.data.id) : await tabla().insert({ empresa_id: ctx.empresa.id, es_base: true, datos: partida });
      if (b.error) throw new Error(b.error.message);
      usarBase.checked = false;
      if (!base.data) base.data = (await tabla().select('id, datos').eq('empresa_id', ctx.empresa.id).eq('es_base', true).is('deleted_at', null).maybeSingle()).data;
    }
    // La dirección pasa a ser la del certificado guardado, sin recargar la pantalla
    if (nuevo) history.replaceState(history.state, '', ctx.ruta('taller.certificado', { id: fila.id }));
  };
  const conBoton = (hacer) => async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try { await hacer(); } catch (e) { avisar(e.message, 'error'); }
    b.disabled = false;
  };
  const botonGuardar = edita ? boton('Guardar', { icono: 'check', onclick: conBoton(async () => { await guardar(); avisar('Certificado guardado.'); }) }) : null;
  const nombre = () => `certificado-laminas-${limpia(c.patente) || 'en-blanco'}.pdf`;
  const imprimir = boton('Imprimir', { icono: 'documento', tipo: 'primario', onclick: conBoton(async () => {
    const ventana = window.open('', '_blank');   // se abre al tocar: después el navegador la bloquearía
    try {
      if (edita && sucio) await guardar();
      const doc = await pdfCertificado(ctx, c, { tamano, bn, imprimir: true });
      if (ventana) ventana.location = URL.createObjectURL(doc.output('blob')); else doc.save(nombre());
    } catch (e) { ventana?.close(); throw e; }
  }) });
  const descargar = boton('Descargar PDF', { icono: 'descargar', onclick: conBoton(async () => { if (edita && sucio) await guardar(); (await pdfCertificado(ctx, c, { tamano, bn })).save(nombre()); }) });
  const quitar = fila && ctx.puede('taller', 'eliminar') ? boton('Eliminar', { icono: 'basura', onclick: () => abrirFormulario({
    titulo: 'Eliminar certificado', mensaje: 'Deja de verse en la lista.', campos: [], textoGuardar: 'Eliminar',
    alGuardar: async () => {
      const { error } = await tabla().update({ deleted_at: new Date().toISOString() }).eq('id', fila.id);
      if (error) throw new Error(error.message);
      location.hash = ctx.ruta('taller.certificados');
    },
  }) }) : null;
  const selTamano = el('select', { class: 'campo campo-filtro', 'aria-label': 'Formato de impresión' }, TAMANOS.map(([k, t]) => el('option', { value: k, selected: k === tamano }, t)));
  selTamano.addEventListener('change', () => { tamano = selTamano.value; try { localStorage.setItem('isg.certificado', tamano); } catch { /* no se recuerda */ } pintar(); });
  const enNegro = el('input', { type: 'checkbox', checked: bn });
  enNegro.addEventListener('change', () => { bn = enNegro.checked; try { localStorage.setItem('isg.certificado.bn', bn ? '1' : '0'); } catch { /* no se recuerda */ } pintar(); });
  const conTimbre = el('input', { type: 'checkbox', checked: c.timbre, disabled: !edita });
  conTimbre.addEventListener('change', () => { c.timbre = conTimbre.checked; cambio(); });

  pintar();
  return el('section', { class: 'listado' }, volver,
    el('header', { class: 'listado-cabecera' }, el('h1', {}, 'Certificado de láminas'),
      el('div', { class: 'listado-acciones' }, el('label', { class: 'casilla' }, enNegro, el('span', {}, 'Blanco y negro')), selTamano, quitar, botonGuardar, descargar, imprimir)),
    el('div', { class: 'cert-editor' },
      el('div', { class: 'cert-form' },
        el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Vehículo'),
          el('div', { class: 'rejilla-campos' }, patente, campo('fecha', 'Fecha de instalación', { tipo: 'date' })),
          el('datalist', { id: 'cert-autos' }, autos.data.map((a) => el('option', { value: verPatente(a.patente) || a.patente }, [a.marca, a.modelo].filter(Boolean).join(' ')))),
          el('div', { class: 'rejilla-campos' }, campo('marca', 'Marca', { maxlength: 40 }), campo('modelo', 'Modelo', { maxlength: 40 })), campo('color', 'Color', { maxlength: 40 })),
        el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Vidrios y paso de luz'), vidrios,
          el('p', { class: 'texto-suave texto-chico' }, 'Deja solo los vidrios donde se instaló lámina.'),
          edita ? boton('Agregar vidrio', { icono: 'mas', onclick: () => { if (c.vidrios.length >= 6) return; c.vidrios.push({ nombre: '', pct: '' }); pintarVidrios(); vidrios.lastElementChild.querySelector('input').focus(); } }) : null),
        el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Lámina'),
          campo('flama1', 'Certificado de flamabilidad'), campo('flama2', 'Norma y ensayo'),
          campo('uv', 'Certificación del filtro UV', { ayuda: 'Solo si la lámina tiene filtro UV. Vacío no se imprime.' }), campo('norma', 'Decreto')),
        el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Instalador'),
          el('div', { class: 'rejilla-campos' }, campo('instalador', 'Nombre'), campo('rut', 'RUT')),
          campo('direccion', 'Dirección'), el('div', { class: 'rejilla-campos' }, campo('telefono', 'Teléfono'), campo('correo', 'Correo')),
          el('label', { class: 'casilla' }, conTimbre, el('span', {}, 'Imprimir el timbre de la empresa'))),
        el('div', { class: 'ficha doc-grupo' }, el('h2', {}, 'Reverso (solo guantera)'), el('div', { class: 'form-fila' }, el('label', {}, 'Cuidados de la lámina'), cuidados),
          campo('web', 'Página del código QR', { ayuda: 'Vacío no se imprime.' })),
        edita ? el('label', { class: 'casilla' }, usarBase, el('span', {}, 'Usar estos vidrios, lámina, instalador y reverso en los próximos certificados')) : null),
      esTelefono() ? null : hoja));
}
