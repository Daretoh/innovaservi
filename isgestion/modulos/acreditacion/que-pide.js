// "Qué pide" de un mandante (o de uno de sus lugares): deja configurado a la empresa (acr_requisitos con su documento), a
// cada trabajador (acr_req_trabajador) y cada mes. Quitar un requisito no lo borra: queda inactivo, con sus archivos.
import { avisar } from '../../core/ui/aviso.js?v=084c9a1d';
import { el } from '../../core/ui/dom.js?v=084c9a1d';
import { selector, ventana, ponerCss } from './selector.js?v=084c9a1d';
import { docsDePunto, idDe, paraBase } from './catalogo.js?v=084c9a1d';

const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

// nuevoRequisito(nombre): abre el formulario de requisito para lo que no está en ISgestión
export async function abrirQuePide(ctx, { c, nombre, items, req, links, tipos, reqTrab, lugar, nombreLugar, nuevoRequisito }) {
  await ponerCss();
  const sitio = lugar || null;
  const propios = req.filter((r) => (r.sitio_id ?? null) === sitio);
  const activos = propios.filter((r) => r.activo);
  const trab = reqTrab.filter((r) => r.tercero_id === c.id && (r.sitio_id ?? null) === sitio);
  const visible = new Set(items.map((i) => i.id));
  const sel = new Set();
  for (const r of activos) {
    if (r.periodicidad === 'mensual') sel.add(`mes|M:${r.nombre}`);
    else if (r.clase === 'empresa') for (const d of docsDePunto(r, links, tipos)) { const id = idDe(d); if (id && visible.has(id)) sel.add(`doc|${id}`); }
  }
  for (const r of trab) if (visible.has(idDe(r))) sel.add(`trab|${idDe(r)}`);
  const antes = new Set(sel);
  const v = ventana(`Qué pide ${nombre}${nombreLugar ? `, ${nombreLugar}` : ''}`, { textoGuardar: 'Guardar', alGuardar: async () => {
    const nuevos = [...sel].filter((k) => !antes.has(k)); const fuera = [...antes].filter((k) => !sel.has(k));
    if (!nuevos.length && !fuera.length) return;
    const e = ctx.empresa.id; const nom = (id) => items.find((i) => i.id === id)?.nombre ?? '';
    let orden = Math.max(0, ...propios.map((r) => r.orden));
    for (const k of nuevos) {
      const [m, id] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
      if (m === 'trab') { const b = paraBase(id); ok(await ctx.api.from('acr_req_trabajador').insert({ empresa_id: e, tercero_id: c.id, sitio_id: sitio, tipo_slug: b.slug ?? null, sst_documento_id: b.sst ?? null, orden: 50 })); continue; }
      const n = m === 'mes' ? id.slice(2) : nom(id);
      // Si ya estuvo (inactivo o con el mismo nombre) se retoma, con su historial
      let r = propios.find((x) => x.nombre === n);
      if (r) ok(await ctx.api.from('acr_requisitos').update({ activo: true, ...(m === 'mes' ? { periodicidad: 'mensual' } : {}) }).eq('id', r.id));
      else r = ok(await ctx.api.from('acr_requisitos').insert({ empresa_id: e, tercero_id: c.id, sitio_id: sitio, nombre: n, periodicidad: m === 'mes' ? 'mensual' : 'unica', orden: orden += 1 }).select('*').single());
      if (m === 'doc') ok(await ctx.api.rpc('acr_punto_docs', { p_requisito: r.id, p_docs: [...links.filter((d) => d.requisito_id === r.id && idDe(d) && idDe(d) !== id).map((d) => paraBase(idDe(d))), paraBase(id)] }));
    }
    for (const k of fuera) {
      const [m, id] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
      if (m === 'trab') {
        // También sale de los puntos de trabajadores que lo tenían
        for (const r of activos.filter((x) => x.clase === 'trabajador')) {
          const l = links.filter((d) => d.requisito_id === r.id);
          if (l.some((d) => idDe(d) === id)) ok(await ctx.api.rpc('acr_punto_docs', { p_requisito: r.id, p_docs: l.filter((d) => idDe(d) !== id).map((d) => (idDe(d) ? paraBase(idDe(d)) : { etiqueta: d.etiqueta })) }));
        }
        ok(await ctx.api.from('acr_req_trabajador').delete().in('id', trab.filter((r) => idDe(r) === id).map((r) => r.id)));
        continue;
      }
      for (const r of activos.filter((x) => (m === 'mes' ? x.periodicidad === 'mensual' && x.nombre === id.slice(2) : x.clase === 'empresa' && x.periodicidad === 'unica'))) {
        if (m === 'mes') { ok(await ctx.api.from('acr_requisitos').update({ activo: false }).eq('id', r.id)); continue; }
        const l = docsDePunto(r, links, tipos);
        if (!l.some((d) => idDe(d) === id)) continue;
        const quedan = l.filter((d) => idDe(d) !== id);
        // Un punto con más documentos sigue con los que quedan; si era el único, el requisito deja de pedirse
        if (quedan.length) ok(await ctx.api.rpc('acr_punto_docs', { p_requisito: r.id, p_docs: quedan.map((d) => (idDe(d) ? paraBase(idDe(d)) : { etiqueta: d.etiqueta })) }));
        else ok(await ctx.api.from('acr_requisitos').update({ activo: false }).eq('id', r.id));
      }
    }
    avisar('Guardado.'); ctx.refrescar();
  } });
  // Lo de cada mes es opcional: casi ningún cliente lo pide. Al apagarlo deja de pedirse; al prenderlo vuelve lo que tenía
  const mensuales = () => [...sel].filter((k) => k.startsWith('mes|')); let apagados = [];
  const caja = el('div', {});
  const pintar = (conMes) => caja.replaceChildren(selector({ items: conMes ? items : items.filter((i) => !i.modos.includes('mes')), sel, crear: (n) => { v.cerrar(); nuevoRequisito(n); } }));
  const casilla = el('label', { class: 'casilla' }, el('input', { type: 'checkbox', checked: mensuales().length > 0, onchange: (ev) => {
    if (ev.currentTarget.checked) apagados.forEach((k) => sel.add(k)); else { apagados = mensuales(); apagados.forEach((k) => sel.delete(k)); }
    pintar(ev.currentTarget.checked);
  } }), 'Pide documentos cada mes (F30-1, Previred, nómina…)');
  pintar(mensuales().length > 0);
  v.cuerpo.append(el('p', { class: 'texto-suave' }, nombreLugar ? `Lo que pide solo ${nombreLugar}, además de lo general.` : 'Marca lo que pide. De un documento de Prevención puedes elegir que lo entregue la empresa, que lo firme cada trabajador, o las dos cosas.'),
    casilla, caja);
}

// Documentos que cumplen un punto
export async function documentosDelPunto(ctx, { r, items, links, tipos }) {
  await ponerCss();
  const modo = r.clase === 'trabajador' ? 'trab' : 'doc';
  const actuales = docsDePunto(r, links, tipos);
  const sel = new Set(actuales.map(idDe).filter(Boolean).map((id) => `${modo}|${id}`));
  let faltan = actuales.filter((d) => !idDe(d)).map((d) => d.etiqueta);
  const area = el('textarea', { class: 'campo', rows: 2, id: 'acr-faltan', placeholder: 'Uno por línea' }); area.value = faltan.join('\n');
  const v = ventana(`${r.numero ? `${r.numero}. ` : ''}${r.nombre}`, { textoGuardar: 'Guardar', alGuardar: async () => {
    faltan = area.value.split('\n').map((x) => x.trim().slice(0, 200)).filter(Boolean);
    ok(await ctx.api.rpc('acr_punto_docs', { p_requisito: r.id, p_docs: [...[...sel].map((k) => paraBase(k.slice(k.indexOf('|') + 1))), ...faltan.map((etiqueta) => ({ etiqueta }))] }));
    avisar('Guardado.'); ctx.refrescar();
  } });
  v.cuerpo.append(el('p', { class: 'texto-suave' }, modo === 'trab' ? 'Documentos que tiene que tener cada trabajador para cumplir este punto.' : 'Documentos de la empresa que cumplen este punto. Está listo cuando todos están al día.'),
    selector({ items, sel, modos: [modo] }),
    el('div', { class: 'form-fila' }, el('label', { for: 'acr-faltan' }, 'Lo que piden y aún no existe en ISgestión'), area));
}
