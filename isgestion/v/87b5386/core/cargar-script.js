// Cargar una librería desde un CDN (versión fija, 08 Seguridad §5) una sola vez y solo cuando se usa.
// mensaje: el error que ve el usuario si no carga (cada pantalla dice qué no pudo cargar).
// Uso: if (!window.JSZip) await cargarScript(JSZIP, 'No se pudo cargar el generador de ZIP. Revisa la conexión.');
const cargas = new Map();

export function cargarScript(src, mensaje = 'No se pudo cargar una librería. Revisa la conexión.') {
  if (!cargas.has(src)) {
    cargas.set(src, new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => { cargas.delete(src); mal(new Error(mensaje)); };
      document.head.append(s);
    }));
  }
  return cargas.get(src);
}
