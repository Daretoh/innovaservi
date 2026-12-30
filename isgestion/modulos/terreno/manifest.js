// AST y permisos en terreno (2026-12-17, pedido de Enzo: los capataces rellenan la AST). Las mismas pantallas de
// Prevención SST → AST y permisos (desde 2026-12-18; antes En terreno y Formatos del cliente), para quien va a la faena, sin abrirle Prevención SST (ahí hay
// datos de salud). Aparece como pestaña de Faenas y planificación. Quien ya ve Prevención SST no necesita este módulo.
export default {
  id: 'terreno',
  nombre: 'Documentos de terreno (charlas, AST y permisos)',
  version: '1.0.0',
  icono: 'documento',
  categoria: 'Operaciones',
  depende: ['nucleo', 'ope', 'sst'],
  rubros: ['servicios'],
  acciones: ['ver', 'crear'],
  menu: [
    { id: 'terreno.faenas', label: 'Documentos de terreno', pestana: 'Documentos de terreno', apartado: 'ope', icono: 'camion', vista: () => import('../sst/vistas/ast.js?v=7f2b42c5') },
    { id: 'terreno.formatos', label: 'Rellenar AST o permiso', oculto: true, padre: 'terreno.faenas', icono: 'documento', vista: () => import('../sst/vistas/formatos.js?v=7f2b42c5') },
  ],
  migraciones: ['db/001_terreno.sql', 'db/002_charlas.sql', 'db/003_charla_faena.sql'],
};
