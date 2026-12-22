// AST y permisos en terreno (2026-12-17, pedido de Enzo: los capataces rellenan la AST). Las mismas pantallas de
// Prevención SST → AST y permisos (desde 2026-12-18; antes En terreno y Formatos del cliente), para quien va a la faena, sin abrirle Prevención SST (ahí hay
// datos de salud). Aparece como pestaña de Faenas y planificación. Quien ya ve Prevención SST no necesita este módulo.
export default {
  id: 'terreno',
  nombre: 'AST y permisos en terreno',
  version: '1.0.0',
  icono: 'documento',
  categoria: 'Operaciones',
  depende: ['nucleo', 'ope', 'sst'],
  rubros: ['servicios'],
  acciones: ['ver', 'crear'],
  // Teléfono: lo mismo que Prevención SST (core/movil.js junta las opciones repetidas por nombre)
  movil: { extra: [{ label: 'AST y permisos', icono: 'documento', requiere: ['terreno', 'crear'], ruta: 'terreno.faenas', abrir: (ctx) => { location.hash = ctx.ruta('terreno.faenas'); } }] },
  menu: [
    { id: 'terreno.faenas', label: 'AST y permisos', pestana: 'AST y permisos', apartado: 'ope', icono: 'documento', vista: () => import('../sst/vistas/ast.js?v=a032dd16') },
    { id: 'terreno.formatos', label: 'Rellenar AST o permiso', oculto: true, padre: 'terreno.faenas', icono: 'documento', vista: () => import('../sst/vistas/formatos.js?v=a032dd16') },
  ],
  migraciones: ['db/001_terreno.sql'],
};
