// Documentos que la persona recibió por Prevención SST, uno por documento (no por entrega): el mismo PTS entregado
// tres veces es una fila con su última firma y las anteriores guardadas. El registro de capacitación (RC) no es un
// documento aparte: acompaña al PTS del que trata (los códigos vienen en el tema de la entrega).
const CODIGO = /\b[A-Z]{2,5}(?:-[A-Z]{2,5})+-\d+\b/g;
const claveDe = (c) => c.replace(/^PTS-FUN-\d+$/, 'PTS-FUN');
const sinCodigo = (t) => String(t ?? '').replace(/^[A-Z]{2,5}(?:-[A-Z0-9]+)+\s*·\s*/, '').trim();
const legible = (t) => (t && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t);
export const mismoNombre = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const seccionDe = (clave, tipo) => (/^PTS/.test(clave) ? 'pts' : /^CAP/.test(clave) || (tipo === 'capacitacion' && !/^[A-Z]+-/.test(clave)) ? 'cursos'
  : tipo === 'pts' && !/^[A-Z]{2,5}-|^IRL$/.test(clave) ? 'pts' : 'preventivos');

export async function documentosFirmados(ctx, personaId) {
  if (!ctx.puede('sst', 'ver')) return [];
  const e = ctx.empresa.id;
  const [regs, sols, docs, dest] = await Promise.all([
    ctx.api.from('sst_entrega_personas').select('entrega_id, sst_entregas!inner(id, tema, fecha, tipo, tipo_doc, estado, archivo, documentos, deleted_at, acr_tercero_id, acr_sitio_id)')
      .eq('empresa_id', e).eq('persona_id', personaId).is('sst_entregas.deleted_at', null).limit(500),
    ctx.api.from('firma_solicitudes').select('entrega_id, estado, firmado_at, archivo_firmado').eq('empresa_id', e).eq('persona_id', personaId)
      .eq('origen', 'sst_entrega').eq('estado', 'firmada'),
    ctx.api.from('sst_documentos').select('codigo, titulo').eq('empresa_id', e).not('codigo', 'is', null).is('deleted_at', null),
    import('../sst/acreditacion.js?v=a032dd16').then((m) => m.cargarDestinos(ctx)).catch(() => null),
  ]);
  const falla = regs.error ?? sols.error ?? docs.error;
  if (falla) throw falla;
  const firma = new Map(sols.data.map((x) => [x.entrega_id, x]));
  const titulo = new Map(docs.data.map((x) => [x.codigo, x.titulo]));
  const mapa = new Map();
  const anotar = (clave, nombre, r, x) => {
    if (!mapa.has(clave)) mapa.set(clave, { clave, codigo: /^[A-Z]{2,5}-/.test(clave) && clave !== 'PTS-FUN' ? clave : '', nombre: null, seccion: seccionDe(clave, r.tipo), tipoDoc: r.tipo_doc ?? { IRL: 'odi', 'PTS-FUN': 'pts_funciones' }[clave], lugares: new Set(), veces: [] });
    const g = mapa.get(clave);
    g.nombre ??= nombre;
    if (r.acr_tercero_id && dest) g.lugares.add(dest.texto(r.acr_tercero_id, r.acr_sitio_id));
    // El documento y el registro de una misma entrega son la misma vez
    let v = g.veces.find((y) => y.entrega === r.id);
    if (!v) { v = { entrega: r.id, fecha: r.fecha, firmado: x.firmado, wsp: x.wsp, doc: null, registro: null }; g.veces.push(v); }
    v.doc ??= x.doc ?? null; v.registro ??= x.registro ?? null;
  };
  for (const { sst_entregas: r } of regs.data) {
    const f = firma.get(r.id);
    const base = { firmado: !!f || r.estado === 'firmado', wsp: !!f };
    const codigosTema = [...new Set(r.tema.match(CODIGO) ?? [])];
    if (!r.documentos?.length) {   // un solo archivo para todos (registro de grupo)
      const clave = codigosTema.length === 1 ? claveDe(codigosTema[0]) : r.tema;
      anotar(clave, legible(titulo.get(clave) ?? (sinCodigo(r.tema) || r.tema)), r, { ...base, doc: (r.estado === 'firmado' ? r.archivo : f?.archivo_firmado) ?? r.archivo });
      continue;
    }
    const propios = r.documentos.filter((d) => d.codigo !== 'RC');
    for (const d of propios) {
      const irl = !d.codigo && /^IRL\b/.test(d.titulo ?? '');
      const clave = irl ? 'IRL' : d.codigo ? claveDe(d.codigo) : d.titulo;
      const nombre = irl ? 'Información de riesgos laborales (IRL)' : clave === 'PTS-FUN' ? sinCodigo(d.titulo) : legible(titulo.get(clave) ?? sinCodigo(d.titulo));
      anotar(clave, nombre, r, { ...base, doc: d.archivo_firmado ?? d.archivo });
    }
    for (const d of r.documentos.filter((x) => x.codigo === 'RC')) {
      const temas = String(d.titulo).split(' · ')[2] ?? 'Registro de capacitación';
      const ruta = d.archivo_firmado ?? d.archivo;
      const completo = /documentos entregados/.test(d.titulo);   // trae los documentos dentro del mismo PDF
      if (!codigosTema.length) { anotar(temas, legible(temas), r, { ...base, registro: ruta }); continue; }
      for (const c of codigosTema) {
        const junto = propios.some((p) => p.codigo === c);
        anotar(claveDe(c), legible(titulo.get(c) ?? (codigosTema.length === 1 ? temas : c)), r, { ...base, registro: ruta, doc: completo && !junto ? ruta : null });
      }
    }
  }
  // La que vale es la última firmada; si no hay ninguna, la última por firmar
  return [...mapa.values()].map((g) => {
    const veces = g.veces.sort((a, b) => Number(b.firmado) - Number(a.firmado) || String(b.fecha).localeCompare(String(a.fecha)));
    return { ...g, veces, u: veces[0], para: g.lugares.size ? `Acreditación ${[...g.lugares].join(' · ')}` : null, doc: veces.find((v) => v.firmado && v.doc)?.doc ?? veces[0].doc, registro: veces.find((v) => v.firmado && v.registro)?.registro ?? veces[0].registro };
  }).sort((a, b) => (a.codigo || a.nombre).localeCompare(b.codigo || b.nombre, 'es'));
}
