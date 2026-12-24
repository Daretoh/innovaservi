export default {
  id: 'acreditacion',
  nombre: 'Acreditación',
  version: '1.0.0',
  icono: 'carpeta',
  categoria: 'RRHH',
  depende: ['nucleo', 'terceros'],
  rubros: ['contratistas'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  menu: [
    { id: 'acreditacion.mandantes', label: 'Requisitos por mandante', vista: () => import('./vistas/mandantes.js?v=084c9a1d') },
    { id: 'acreditacion.mandante', label: 'Mandante', oculto: true, padre: 'acreditacion.mandantes', vista: () => import('./vistas/mandante.js?v=084c9a1d') },
    { id: 'acreditacion.documentos', label: 'Documentos de empresa', pestana: 'Empresa', vista: () => import('./vistas/documentos.js?v=084c9a1d') },
    { id: 'acreditacion.tipo', label: 'Documento', oculto: true, padre: 'acreditacion.documentos', vista: () => import('./vistas/tipo.js?v=084c9a1d') },
  ],
  config: {
    // Núcleo 034: la IA abre cada documento de la empresa y lo compara con lo anotado (gasta crédito de IA)
    revision_ia: { tipo: 'bool', etiqueta: 'Revisión de documentos con IA', default: false },
  },
  migraciones: ['db/001_acreditacion.sql', 'db/002_nomina.sql', 'db/003_trabajadores.sql', 'db/004_requisitos_lugar.sql', 'db/005_documento_preventivo.sql', 'db/006_carpeta_requisitos.sql'],
};
