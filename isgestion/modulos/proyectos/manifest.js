export default {
  id: 'proyectos',
  nombre: 'Proyectos',
  version: '1.0.0',
  icono: 'building',
  apartados: { proyectos: { label: 'Proyectos', icono: 'building' } },
  categoria: 'Comercial',
  depende: ['nucleo'],
  rubros: ['servicios'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  menu: [
    { id: 'proyectos.hoja', label: 'Proyectos', pestana: 'Proyecto', icono: 'building', vista: () => import('./vistas/hoja.js?v=b14673e') },
    { id: 'proyectos.modelo', label: 'Modelo SketchUp', pestana: 'Modelo SketchUp', icono: 'caja', vista: () => import('./vistas/modelo.js?v=b14673e') },
    { id: 'proyectos.resumen', label: 'Resumen para imprimir', pestana: 'Resumen', icono: 'documento', vista: () => import('./vistas/resumen.js?v=b14673e') },
    { id: 'proyectos.lista', label: 'Lista detallada', pestana: 'Lista detallada', icono: 'lista', vista: () => import('./vistas/lista.js?v=b14673e') },
  ],
  migraciones: ['db/001_proyectos.sql'],
};
