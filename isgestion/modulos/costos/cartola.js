// Leer la cartola del banco en el navegador (2026-12-14, Costos 022): Excel (.xlsx, con ExcelJS) o CSV/TXT.
// Busca la fila de títulos (Fecha + Cargo/Abono o Monto, como la de Santander Office Banking) y devuelve los movimientos
// { fecha 'AAAA-MM-DD', descripcion, documento, monto (cargo negativo), saldo, huella }. La huella (fecha, monto,
// descripción, documento y n° de repetición en el archivo) evita cargar dos veces una línea al subir cartolas que se pisan.
// El formato .xls antiguo no se lee: se pide guardarlo como .xlsx o descargar en CSV.
import { cargarExcelJS } from '../../core/excel.js?v=38615376';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Valor de una celda de ExcelJS a texto, número o fecha
function valorCelda(v) {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return valorCelda(v.result);
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    return '';
  }
  return v;
}

function filasCsv(texto) {
  const lineas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const muestra = lineas.slice(0, 15).join('\n');
  const sep = [';', '\t', ','].map((s) => [s, muestra.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  return lineas.map((l) => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  });
}

async function leerFilas(archivo) {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith('.xls')) throw new Error('Ese archivo es Excel antiguo (.xls). Ábrelo y guárdalo como "Libro de Excel (.xlsx)", o descarga la cartola en CSV, y súbelo de nuevo.');
  if (nombre.endsWith('.xlsx')) {
    const ExcelJS = await cargarExcelJS();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await archivo.arrayBuffer());
    // La hoja con más filas
    const hoja = [...wb.worksheets].sort((a, b) => b.rowCount - a.rowCount)[0];
    if (!hoja) throw new Error('El Excel no tiene hojas.');
    const filas = [];
    hoja.eachRow({ includeEmpty: false }, (fila) => { filas.push((fila.values || []).slice(1).map(valorCelda)); });
    return filas;
  }
  // CSV o TXT (Latin-1 si no es UTF-8 válido)
  const buf = await archivo.arrayBuffer();
  let texto;
  try { texto = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { texto = new TextDecoder('latin1').decode(buf); }
  return filasCsv(texto);
}

function fechaISO(v) {
  if (v instanceof Date && !isNaN(v)) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
  if (typeof v === 'number' && v > 30000 && v < 80000) {   // número de serie de Excel
    return fechaISO(new Date(Math.round((v - 25569) * 86400000)));
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const a = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function monto(v) {
  if (typeof v === 'number') return Math.round(v);
  let s = String(v ?? '').trim();
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[^\d,.]/g, '');
  if (!s) return 0;
  // En Chile el punto separa miles y la coma, decimales
  s = s.replace(/\./g, '').replace(',', '.');
  const n = Math.round(Number(s));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

const TITULOS = {
  fecha: (t) => t.startsWith('fecha'),
  descripcion: (t) => /descrip|glosa|detalle|concepto|movimiento|transacci/.test(t),
  documento: (t) => /document|n° doc|nro|numero|serial|n doc/.test(t),
  cargo: (t) => /cargo|debito|giro|egreso|retiro/.test(t),
  abono: (t) => /abono|credito|deposito|ingreso/.test(t),
  monto: (t) => /^monto|importe|^valor/.test(t),
  saldo: (t) => t.startsWith('saldo'),
};

export async function leerCartola(archivo) {
  const filas = await leerFilas(archivo);
  // Fila de títulos: tiene Fecha y Cargo/Abono o Monto
  let ti = -1; let col = {};
  for (let i = 0; i < Math.min(filas.length, 60) && ti < 0; i++) {
    const t = filas[i].map(norm);
    const c = {};
    for (const [k, f] of Object.entries(TITULOS)) {
      const j = t.findIndex((x, n) => x && f(x) && !Object.values(c).includes(n));
      if (j >= 0) c[k] = j;
    }
    if (c.fecha != null && (c.cargo != null || c.abono != null || c.monto != null)) { ti = i; col = c; }
  }
  if (ti < 0) throw new Error('No reconocí el formato: no encontré una fila con "Fecha" y "Cargo", "Abono" o "Monto". Mándale el archivo a Enzo para agregar este banco.');

  const vistos = new Map();
  const movs = [];
  for (const f of filas.slice(ti + 1)) {
    const fecha = fechaISO(f[col.fecha]);
    if (!fecha) continue;   // totales, saldos iniciales u otras filas sin fecha
    let m;
    if (col.cargo != null || col.abono != null) m = Math.abs(monto(f[col.abono])) - Math.abs(monto(f[col.cargo]));
    else m = monto(f[col.monto]);
    if (!m) continue;
    const descripcion = String(f[col.descripcion] ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const doc = col.documento != null ? String(f[col.documento] ?? '').trim().slice(0, 60) : '';
    const documento = doc && !/^0+$/.test(doc) ? doc : null;
    const base = `${fecha}|${m}|${norm(descripcion).slice(0, 200)}|${documento ?? ''}`;
    const k = (vistos.get(base) ?? 0) + 1; vistos.set(base, k);
    movs.push({ fecha, descripcion, documento, monto: m, saldo: col.saldo != null ? monto(f[col.saldo]) || null : null, huella: `${base}|${k}` });
  }
  if (!movs.length) throw new Error('La cartola no trae movimientos con fecha y monto.');
  movs.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return movs;
}
