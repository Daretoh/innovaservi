// Certificado de instalación de láminas de control solar (Taller 024): textos y PDF.
// Dos formatos de IS Performance: guantera (tarjeta de 9,5 × 13 cm, frente negro y reverso) y el clásico en hoja carta. Lo mínimo que pide el DS 22/2006 art. 16
// (agregado por el DS 70/2019): patente, certificado de flamabilidad, filtro UV si tiene, factor de transmisión de luz,
// vidrios, instalador con RUT, domicilio, correo y teléfono, fecha, firma y timbre.
import { cargarJsPdf, cargarLogo, rgb, sellar } from '../../core/pdf.js?v=7092fa90';

export const VIDRIOS = [{ nombre: 'Laterales Traseros', pct: '28%' }, { nombre: 'Luneta Trasera', pct: '28%' }, { nombre: 'Laterales Delanteros', pct: '70%' }];
export const CAMPOS_BASE = ['vidrios', 'instalador', 'rut', 'direccion', 'telefono', 'correo', 'flama1', 'flama2', 'uv', 'norma', 'timbre', 'cuidados', 'web'];
export const CUIDADOS = ['No bajes los vidrios los primeros días.', 'Limpia con paño de microfibra y jabón neutro, sin amoníaco.', 'No pegues ventosas ni adhesivos sobre la lámina.'];
export const TAMANOS = [['guantera', 'Guantera (9,5 × 13 cm)'], ['guantera2', 'Guantera, 2 copias'], ['carta', 'Formato clásico, hoja carta']];

// ¿La orden lleva láminas? ("laminado" de una gráfica no cuenta)
export const llevaLaminas = (textos) => textos.some((t) => /l[áa]minas?\b|polariza/i.test(t ?? ''));

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const fechaTexto = (iso) => {
  if (!iso) return 'el ____ de ______________ del ______';
  const [a, m, d] = iso.split('-');
  return `el ${d} de ${MESES[Number(m) - 1]} del ${a}`;
};

// Letra del formato (Outfit y Saira Condensed, con versión fija); sin conexión a ellas sale con Helvetica
const CDN = 'https://cdn.jsdelivr.net/fontsource/fonts';
const FUENTES = [['Outfit', 'normal', `${CDN}/outfit@5.2.8/latin-400-normal.ttf`], ['Outfit', 'bold', `${CDN}/outfit@5.2.8/latin-700-normal.ttf`],
  ['Titulo', 'bold', `${CDN}/saira-condensed@5.2.8/latin-800-normal.ttf`]];
let fuentes = null;
const cargarFuentes = () => (fuentes ??= Promise.all(FUENTES.map(async ([familia, estilo, url]) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error('fuente');
  const b = new Uint8Array(await r.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return [familia, estilo, btoa(s)];
})).catch(() => { fuentes = null; return null; }));

const rutPuntos = (r) => { const [n, d] = String(r ?? '').replace(/\./g, '').split('-'); return d ? `${n.replace(/\B(?=(\d{3})+$)/g, '.')}-${d}` : String(r ?? ''); };

// Timbre digital de la empresa: redondo, en azul de tinta (negro en la versión en blanco y negro) y apenas girado, con su nombre, razón social y RUT.
// x, y y r en mm de la hoja; familia: la letra ya cargada en el documento.
function timbre(doc, e, x, y, r, familia, TINTA = [28, 58, 150]) {
  const giro = 8 * Math.PI / 180;
  doc.setDrawColor(...TINTA).setTextColor(...TINTA);
  doc.setLineWidth(r * 0.045).circle(x, y, r);
  doc.setLineWidth(r * 0.02).circle(x, y, r * 0.9).circle(x, y, r * 0.62);
  // Texto en arco, letra por letra; arriba se lee por fuera y abajo por dentro
  const arco = (t, abajo) => {
    const max = Math.PI * (abajo ? 0.62 : 1.1); const radio = r * (abajo ? 0.82 : 0.7);
    let tam = r * 0.5;
    doc.setFont(familia, 'bold').setFontSize(tam);
    const esp = r * 0.02;
    const largo = () => [...t].reduce((s, ch) => s + doc.getTextWidth(ch) + esp, 0);
    if (largo() / radio > max) { tam *= max * radio / largo(); doc.setFontSize(tam); }
    let a = -largo() / radio / 2;
    for (const ch of t) {
      const w = doc.getTextWidth(ch) / radio;
      const m = a + w / 2;   // cada letra, perpendicular al radio en su punto medio
      const ang = (abajo ? Math.PI - m : m) - giro;
      const rot = abajo ? -m - giro : m - giro;
      const px = x + Math.sin(ang) * radio - Math.cos(rot) * (w * radio) / 2;
      const py = y - Math.cos(ang) * radio - Math.sin(rot) * (w * radio) / 2;
      doc.text(ch, px, py, { angle: -rot * 180 / Math.PI });
      a += w + esp / radio;
    }
  };
  arco(String(e.razon_social ?? '').toUpperCase(), false);
  arco('INSTALACIÓN DE LÁMINAS', true);
  // Centro: nombre de fantasía y RUT, centrados sobre la línea girada
  const centro = (t, dy, tam, ancho) => {
    doc.setFont(familia, 'bold').setFontSize(tam);
    const w = doc.getTextWidth(t);
    if (w > ancho) doc.setFontSize(tam * ancho / w);
    const l = doc.getTextWidth(t);
    doc.text(t, x + Math.sin(giro) * dy - Math.cos(giro) * l / 2, y + Math.cos(giro) * dy + Math.sin(giro) * l / 2, { angle: 8 });
  };
  centro(String(e.nombre_fantasia || e.razon_social || '').toUpperCase(), r * 0.02, r * 0.9, r * 1.1);
  centro(`RUT ${rutPuntos(e.rut)}`, r * 0.3, r * 0.6, r * 0.98);
}

const logos = new Map();   // logo de cada empresa, para no bajarlo en cada cambio de la vista previa

// El logo en negro pleno: en una impresora en blanco y negro el color sale gris y punteado
const logosNegros = new Map();
async function logoNegro(logo) {
  if (!logo || logo.formato !== 'PNG') return logo;   // sin transparencia quedaría un rectángulo negro
  if (!logosNegros.has(logo)) {
    const img = new Image();
    img.src = logo.dataUrl;
    await img.decode();
    const lienzo = Object.assign(document.createElement('canvas'), { width: logo.ancho, height: logo.alto });
    const g = lienzo.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillRect(0, 0, logo.ancho, logo.alto);
    logosNegros.set(logo, { ...logo, dataUrl: lienzo.toDataURL('image/png') });
  }
  return logosNegros.get(logo);
}

// bn: para impresora en blanco y negro (fondo blanco, logo y timbre en negro, sin marca de agua)
export async function pdfCertificado(ctx, c, { tamano = 'guantera', bn = false, imprimir = false } = {}) {
  const e = ctx.empresa;
  if (!logos.has(e.logo_url)) logos.set(e.logo_url, await cargarLogo(ctx.api, e.logo_url));
  const [jsPDF, letras] = await Promise.all([cargarJsPdf(), cargarFuentes()]);
  const logo = bn ? await logoNegro(logos.get(e.logo_url)) : logos.get(e.logo_url);
  const TINTA = bn ? [0, 0, 0] : undefined;
  const W = 215.9; const H = 279.4;
  const doc = new jsPDF({ unit: 'mm', format: [W, H] });
  for (const [familia, estilo, datos] of letras ?? []) { doc.addFileToVFS(`${familia}-${estilo}.ttf`, datos); doc.addFont(`${familia}-${estilo}.ttf`, familia, estilo); }
  const TEXTO = letras ? 'Outfit' : 'helvetica'; const TITULO = letras ? 'Titulo' : 'helvetica';

  const cerrar = () => {
    sellar(doc, { autor: e.razon_social, titulo: `Certificado de láminas${c.patente ? ` ${c.patente}` : ''}` });
    if (imprimir) doc.autoPrint();
    return doc;
  };
  if (tamano !== 'carta') { await guantera(doc, e, c, { logo, TEXTO, TITULO, bn, copias: tamano === 'guantera2' ? 2 : 1 }); return cerrar(); }

  // Todo en la medida del formato (210 × 280) y a escala, centrado, con margen para la impresora
  const k = Math.min((W - 10) / 210, (H - 16) / 280);
  const ox = (W - 210 * k) / 2; const oy = (H - 280 * k) / 2 - 1;
  const X = (v) => ox + v * k; const Y = (v) => oy + v * k;
  const escribir = (t, x, y, { tam = 13.5, negrita = false, familia = TEXTO, color = [15, 15, 15], alinear = 'left', max = 0 } = {}) => {
    const s = String(t ?? '');
    if (!s) return;
    doc.setFont(familia, negrita ? 'bold' : 'normal').setFontSize(tam * k).setTextColor(...color);
    const ancho = doc.getTextWidth(s);
    if (max && ancho > max * k) doc.setFontSize(tam * k * (max * k) / ancho);   // un texto largo se achica, no se sale
    doc.text(s, X(x), Y(y), { align: alinear });
  };

  // Marca de agua y marco
  if (logo && !bn) {
    const a = 122; const alto = a * logo.alto / logo.ancho;
    doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.09 }));
    doc.addImage(logo.dataUrl, logo.formato, X(105 - a / 2 + 2), Y(134 - alto / 2), a * k, alto * k, 'logo');
    doc.restoreGraphicsState();
  }
  doc.setDrawColor(0, 0, 0).setLineWidth(1.6 * k).rect(X(3), Y(3), 204 * k, 274 * k);

  // Cabecera
  if (logo) {
    const f = Math.min(56 / logo.ancho, 34 / logo.alto);
    doc.addImage(logo.dataUrl, logo.formato, X(46 - logo.ancho * f / 2), Y(35 - logo.alto * f / 2), logo.ancho * f * k, logo.alto * f * k, 'logo');
  } else escribir(e.nombre_fantasia || e.razon_social, 46, 37, { tam: 20, negrita: true, color: bn ? [0, 0, 0] : rgb(e.color), alinear: 'center', max: 56 });
  doc.setLineWidth(0.4 * k).line(X(81), Y(19.5), X(81), Y(50.5));
  escribir('CERTIFICADO DE INSTALACIÓN', 88, 36.5, { tam: 33, negrita: true, familia: TITULO, max: 110 });
  escribir('DE LÁMINAS DE CONTROL SOLAR', 88, 46, { tam: 19.5, max: 110 });

  // Tablas con borde fino, como el formato
  const tabla = (x, y, filas, col, ancho, alto) => {
    doc.setDrawColor(20, 20, 20).setLineWidth(0.3 * k).rect(X(x), Y(y), ancho * k, filas.length * alto * k);
    doc.line(X(x + col), Y(y), X(x + col), Y(y + filas.length * alto));
    filas.forEach(([t, v], i) => {
      if (i) doc.line(X(x), Y(y + i * alto), X(x + ancho), Y(y + i * alto));
      const base = y + i * alto + alto / 2 + 1.7;
      escribir(t, x + 4, base); escribir(v, x + col + 5, base, { max: ancho - col - 8 });
    });
  };
  tabla(20.5, 64, [['Marca', c.marca], ['Modelo', c.modelo], ['Color', c.color], ['Patente', c.patente]], 36, 107, 9.6);

  const vidrios = (c.vidrios ?? []).filter((v) => v.nombre || v.pct);
  const paso = Math.min(8.8, 26 / Math.max(vidrios.length - 1, 1));
  vidrios.forEach((v, i) => {
    escribir(v.nombre, 20.5, 118 + i * paso, { tam: Math.min(13.5, paso * 1.8), max: 60 });
    escribir(v.pct, 84.5, 118 + i * paso, { tam: Math.min(15, paso * 1.9), negrita: true, max: 40 });
  });

  tabla(20.5, 149, [['Instalador', c.instalador], ['Rut', c.rut], ['Dirección', c.direccion], ['Teléfono', c.telefono], ['Correo', c.correo]], 41.5, 144, 8.7);

  // Franja negra: flamabilidad de la lámina y, si tiene, filtro UV
  const franja = [c.flama1, c.flama2, c.uv].filter(Boolean);
  if (franja.length) {
    const alto = 18.5; const p = franja.length > 2 ? 5.4 : 7;
    doc.setFillColor(0, 0, 0).rect(X(20.5), Y(199.5), 144 * k, alto * k, 'F');
    franja.forEach((t, i) => escribir(t, 92.5, 199.5 + alto / 2 + 1.6 + (i - (franja.length - 1) / 2) * p, { tam: franja.length > 2 ? 11 : 12.5, color: [255, 255, 255], alinear: 'center', max: 136 }));
  }

  escribir(c.norma, 105, 230, { alinear: 'center', max: 170 });
  escribir(fechaTexto(c.fecha), 105, 237, { alinear: 'center' });

  // Firma y timbre (los pide la norma): la firma va a mano; el timbre sale impreso o, si se apaga, se pone a mano
  if (c.timbre !== false) timbre(doc, e, X(174), Y(249.5), 19.5 * k, TEXTO, TINTA);
  doc.setDrawColor(15, 15, 15).setLineWidth(0.5 * k).line(X(71), Y(256.5), X(139), Y(256.5));
  escribir(c.instalador, 105, 262.5, { tam: 14, negrita: true, alinear: 'center', max: 68 });
  escribir(c.rut ? `Rut: ${c.rut}` : '', 105, 269, { alinear: 'center' });
  escribir('Firma y timbre del instalador', 105, 273.6, { tam: 8, alinear: 'center', color: [90, 90, 90] });

  return cerrar();
}

// ---- Guantera: reverso y frente juntos por la misma cara (se corta, se dobla al medio y se plastifica).
// Cada mitad mide 95 × 130 mm; caben dos certificados en una hoja carta.
const AW = 95; const AH = 130; const NEGRO = [13, 13, 13]; const GRIS = [85, 85, 85];
async function guantera(doc, e, c, { logo, TEXTO, TITULO, copias, bn }) {
  const color = bn ? [0, 0, 0] : rgb(e.color);
  const TENUE = bn ? [40, 40, 40] : GRIS;
  const W = doc.internal.pageSize.getWidth();
  const web = String(c.web ?? '').trim();
  const { default: qrcode } = web ? await import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm') : {};
  const x0 = (W - AW * 2) / 2;
  let ox = 0; let oy = 0;
  const t = (texto, x, y, { tam = 8, negrita = false, familia = TEXTO, col = [17, 17, 17], alinear = 'left', max = 0 } = {}) => {
    const s = String(texto ?? '');
    if (!s) return;
    doc.setFont(familia, negrita ? 'bold' : 'normal').setFontSize(tam).setTextColor(...col);
    const an = doc.getTextWidth(s);
    if (max && an > max) doc.setFontSize(tam * max / an);
    doc.text(s, ox + x, oy + y, { align: alinear });
  };
  const caja = (x, y, w, h, col, r = 0) => { doc.setFillColor(...col); if (r) doc.roundedRect(ox + x, oy + y, w, h, r, r, 'F'); else doc.rect(ox + x, oy + y, w, h, 'F'); };
  const poner = (x, y, w) => doc.addImage(logo.dataUrl, logo.formato, ox + x, oy + y, w, w * logo.alto / logo.ancho, 'logo');
  const vidrios = (c.vidrios ?? []).filter((v) => v.nombre || v.pct);

  const frente = () => {
    const BLANCO = bn ? [0, 0, 0] : [255, 255, 255];   // el color de lo escrito sobre el frente
    // Espacios para escribir: blancos sobre el negro, con borde sobre el blanco
    const hueco = (x, y, w, h, r) => { if (bn) doc.setDrawColor(0, 0, 0).setLineWidth(0.5).roundedRect(ox + x, oy + y, w, h, r, r); else caja(x, y, w, h, BLANCO, r); };
    if (bn) caja(0, 0, AW, 3, color); else caja(0, 0, AW, AH, NEGRO);
    if (logo && !bn) {
      doc.saveGraphicsState();
      doc.rect(ox, oy, AW, AH, null).clip().discardPath();
      doc.setGState(new doc.GState({ opacity: 0.1 }));
      poner(5, 22, 120);
      doc.restoreGraphicsState();
    }
    if (logo) poner(8, 8, 31);
    else t(e.nombre_fantasia || e.razon_social, 8, 17, { tam: 17, negrita: true, col: color, max: 44 });
    t('Instalado el', 87, 13, { tam: 7.4, col: BLANCO, alinear: 'right' });
    if (c.fecha) t(c.fecha.split('-').reverse().join('-'), 87, 17.6, { tam: 10, negrita: true, col: BLANCO, alinear: 'right' });
    else hueco(59, 14.8, 28, 7, 0.8);
    t('CERTIFICADO', 8, 42.6, { tam: 25, negrita: true, familia: TITULO, col: BLANCO });
    t('DE INSTALACIÓN', 8, 51, { tam: 25, negrita: true, familia: TITULO, col: BLANCO });
    t('LÁMINAS DE CONTROL SOLAR', 8, 57.8, { tam: 9.6, negrita: true, col: color });
    // Patente; lo que venga vacío queda en blanco para escribirlo a mano
    hueco(8, 63, 46, 13, 1.6);
    t(c.patente, 31, 72.6, { tam: 25, negrita: true, familia: TITULO, alinear: 'center', max: 42 });
    const auto = [c.marca, c.modelo].filter(Boolean).join(' ');
    if (auto) {
      doc.setFont(TEXTO, 'bold').setFontSize(9);
      const lineas = doc.splitTextToSize(auto, 29).slice(0, 2);
      lineas.forEach((l, i) => t(l, 58, (c.color && lineas.length > 1 ? 66.6 : 68.4) + i * 3.9, { tam: 9, negrita: true, col: BLANCO, max: 29 }));
      t(c.color, 58, lineas.length > 1 ? 74.8 : 72.8, { tam: 9, col: BLANCO, max: 29 });
    } else { hueco(58, 63, 29, 13, 1.6); t('Vehículo', 59.5, 66, { tam: 5.5, col: TENUE }); }
    // Un porcentaje por vidrio, de a tres por fila
    const dos = vidrios.length > 3; const an = (79 - 5) / 3;
    vidrios.slice(0, 6).forEach((v, i) => {
      const x = 8 + (i % 3) * (an + 2.5); const y = (dos ? 80.5 : 85) + Math.floor(i / 3) * 18.5;
      caja(x, y, an, 0.8, color);
      t(v.pct, x, y + (dos ? 8 : 10), { tam: dos ? 19 : 25, negrita: true, familia: TITULO, col: BLANCO, max: an });
      doc.setFont(TEXTO, 'normal').setFontSize(7.2);
      doc.splitTextToSize(String(v.nombre ?? ''), an).slice(0, 2).forEach((l, j) => t(l, x, y + (dos ? 11.6 : 14.2) + j * 3.1, { tam: 7.2, col: BLANCO }));
    });
    t('Paso de luz del conjunto vidrio y lámina.', 8, 119.6, { tam: 6.8, col: bn ? TENUE : [207, 207, 207] });
    t(c.norma, 8, 122.8, { tam: 6.8, col: bn ? TENUE : [207, 207, 207], max: 79 });
  };

  const reverso = () => {
    caja(0, 0, AW, 3, color);
    t('INSTALADOR', 8, 12.6, { tam: 14, negrita: true, familia: TITULO });
    [['Instalador', c.instalador], ['RUT', c.rut], ['Dirección', c.direccion], ['Teléfono', c.telefono], ['Correo', c.correo]].forEach(([n, v], i) => {
      const y = 18.9 + i * 5.6;
      t(n, 8, y, { tam: 8.2, col: TENUE }); t(v, 30, y, { tam: 8.2, negrita: true, max: 57 });
      doc.setDrawColor(...(bn ? [110, 110, 110] : [204, 204, 204])).setLineWidth(0.2).line(ox + 8, oy + y + 1.9, ox + 87, oy + y + 1.9);
    });
    const franja = [c.flama1, c.flama2, c.uv].filter(Boolean);
    if (franja.length) {
      if (bn) doc.setDrawColor(0, 0, 0).setLineWidth(0.4).roundedRect(ox + 8, oy + 46, 79, 3.4 + franja.length * 2.9, 1, 1);
      else caja(8, 46, 79, 3.4 + franja.length * 2.9, NEGRO, 1);
      franja.forEach((l, i) => t(l, 47.5, 49.7 + i * 2.9, { tam: 6.6, negrita: bn, col: bn ? [0, 0, 0] : [255, 255, 255], alinear: 'center', max: 75 }));
    }
    doc.setDrawColor(17, 17, 17).setLineWidth(0.3).line(ox + 8, oy + 80, ox + 50, oy + 80);
    t(c.instalador, 29, 83.4, { tam: 8, negrita: true, alinear: 'center', max: 42 });
    t('Firma y timbre del instalador', 29, 86.6, { tam: 6.6, alinear: 'center' });
    if (c.timbre !== false) timbre(doc, e, ox + 71.5, oy + 74, 13.6, TEXTO, bn ? [0, 0, 0] : undefined);
    const cuidados = (c.cuidados ?? []).filter((x) => x?.trim());
    const conQr = qrcode && web;
    if (cuidados.length) {
      t('CUIDA TUS LÁMINAS', 8, 96.4, { tam: 12, negrita: true, familia: TITULO });
      let y = 101; const an = conQr ? 49 : 75;
      for (const x of cuidados) {
        doc.setFont(TEXTO, 'normal').setFontSize(7.4);
        const lineas = doc.splitTextToSize(x.trim(), an);
        if (y + (lineas.length - 1) * 3 > 122) break;   // lo que no cabe no se imprime encima del pie
        doc.setFillColor(...color).circle(ox + 8.8, oy + y - 0.9, 0.6, 'F');
        lineas.forEach((l, i) => t(l, 11, y + i * 3, { tam: 7.4 }));
        y += lineas.length * 3 + 1.1;
      }
    }
    if (conQr) {
      const q = qrcode(0, 'M');
      q.addData(/^https?:/i.test(web) ? web : `https://${web}`); q.make();
      const n = q.getModuleCount(); const m = 21 / n;
      doc.setFillColor(0, 0, 0);
      for (let f = 0; f < n; f++) for (let k = 0; k < n; k++) if (q.isDark(f, k)) doc.rect(ox + 66 + k * m, oy + 92.5 + f * m, m + 0.02, m + 0.02, 'F');
      t(web.replace(/^https?:\/\//i, '').replace(/\/$/, ''), 76.5, 117, { tam: 7, negrita: true, alinear: 'center', max: 27 });
    }
    t('Mantén este certificado dentro del vehículo.', 8, 126.2, { tam: 6.4, col: TENUE });
  };

  doc.setFont('helvetica', 'normal').setFontSize(6.5).setTextColor(136, 136, 136)
    .text('Imprimir a tamaño real (100 %). Cortar por la línea punteada y doblar al medio.', W / 2, 3.8, { align: 'center' });
  for (let i = 0; i < copias; i++) {
    oy = i ? 142 : 7.5;
    ox = x0; reverso();
    ox = x0 + AW; frente();
    doc.setDrawColor(136, 136, 136).setLineWidth(0.2).setLineDashPattern([1.2, 1], 0).rect(x0, oy, AW * 2, AH);
    doc.setLineDashPattern([], 0).line(x0 + AW, oy - 2, x0 + AW, oy).line(x0 + AW, oy + AH, x0 + AW, oy + AH + 2);
  }
}
