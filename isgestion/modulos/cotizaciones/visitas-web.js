// Visitas a la página web (Cotizaciones 017): panel de los últimos 30 días bajo las Solicitudes. Solo sumas por día,
// página y medio que anota la web (srv/medir.js → Edge Function cot-solicitud); no hay datos de las personas.
import { el } from '../../core/ui/dom.js?v=9615797d';

const PAGINAS = { '/': 'Inicio', '/trabajos/': 'Trabajos', '/equipo/': 'Equipo', '/limpieza-y-sanitizacion/': 'Limpieza y sanitización',
  '/limpieza-de-estanques/': 'Limpieza de estanques', '/obras-menores/': 'Obras menores', '/servicios-generales/': 'Servicios generales', '/otra': 'Otra página' };
export const nombrePagina = (p) => PAGINAS[p] ?? PAGINAS[`${p}/`] ?? p;
const DIAS = 30;

const sumar = (filas, clave) => {
  const m = new Map();
  for (const f of filas) m.set(f[clave], (m.get(f[clave]) ?? 0) + f.n);
  return [...m].sort((a, b) => b[1] - a[1]);
};

// La API entrega como máximo 1.000 filas por consulta: se piden por tandas (si no, el panel sumaría de menos)
async function contar(ctx, dia) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await ctx.api.from('cot_web_conteo').select('dia, evento, pagina, medio, n').eq('empresa_id', ctx.empresa.id)
      .gte('dia', dia).order('dia').order('evento').order('pagina').order('medio').range(desde, desde + 999);
    if (error) return { error };
    filas.push(...data);
    if (data.length < 1000) return { data: filas };
  }
}

export async function panelVisitas(ctx) {
  const inicio = new Date(Date.now() - (DIAS - 1) * 86400000);
  const dia = inicio.toLocaleDateString('en-CA');
  const [v, s] = await Promise.all([
    contar(ctx, dia),
    ctx.api.from('cot_solicitudes').select('id', { count: 'exact', head: true }).eq('empresa_id', ctx.empresa.id).gte('created_at', new Date(`${dia}T00:00:00`).toISOString())]);
  if (v.error) return null;   // sin la migración: la lista sigue igual
  return pintarVisitas(v.data ?? [], s.count ?? 0);
}

export function pintarVisitas(filas, solicitudes) {
  const de = (e) => filas.filter((f) => f.evento === e);
  const total = (e) => de(e).reduce((t, f) => t + f.n, 0);
  const visitas = total('visita');
  const cifra = (n, texto) => el('div', { class: 'vw-cifra' }, el('strong', {}, n.toLocaleString('es-CL')), el('span', { class: 'texto-suave texto-chico' }, texto));
  const barras = (titulo, datos, nombre = (x) => x) => {
    const max = Math.max(1, ...datos.map((d) => d[1]));
    return el('div', {}, el('h3', {}, titulo), el('ul', { class: 'vw-barras' }, datos.slice(0, 7).map(([k, n]) =>
      el('li', {}, el('span', {}, nombre(k)), el('i', { style: `--p:${Math.round((n / max) * 100)}%` }), el('b', {}, n.toLocaleString('es-CL'))))));
  };
  return el('section', { class: 'ficha vw' },
    el('style', {}, `.ficha.vw{margin-top:20px;max-width:none;display:block}.vw p{margin:0}.vw h2{margin:0 0 4px}.vw h3{margin:0 0 8px;font-size:.95rem}
.vw-cifras{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin:14px 0 20px}
.vw-cifra{display:flex;flex-direction:column;padding:12px 14px;border-radius:12px;background:var(--fondo-sutil)}.vw-cifra strong{font-size:1.5rem;line-height:1.2}
.vw-dos{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:20px 32px}
.vw-barras{list-style:none;margin:0;padding:0;display:grid;gap:8px}.vw-barras li{display:grid;grid-template-columns:minmax(0,10rem) 1fr auto;gap:10px;align-items:center}
.vw-barras i{height:8px;border-radius:8px;background:linear-gradient(90deg,var(--empresa) var(--p),var(--fondo-hundido) var(--p))}`),
    el('h2', {}, 'Visitas a la página web'),
    el('p', { class: 'texto-suave texto-chico' }, `Últimos ${DIAS} días. Una visita es cada vez que alguien entra, aunque vea varias páginas; si vuelve otro día, cuenta de nuevo. No se guardan datos de quien entra.`),
    visitas === 0 ? el('p', { class: 'texto-suave' }, 'Todavía no hay visitas contadas.') : [
      el('div', { class: 'vw-cifras' }, cifra(visitas, 'Visitas'), cifra(total('nova'), 'Conversaron con Nova'), cifra(solicitudes, 'Solicitudes enviadas'),
        cifra(total('whatsapp'), 'Tocaron WhatsApp'), cifra(total('telefono'), 'Tocaron el teléfono'), cifra(total('correo'), 'Tocaron el correo')),
      el('div', { class: 'vw-dos' }, barras('Por dónde llegaron', sumar(de('visita'), 'medio')), barras('Páginas más vistas', sumar(de('pagina'), 'pagina'), nombrePagina))]);
}
