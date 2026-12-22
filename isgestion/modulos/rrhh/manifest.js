export default {
  id: 'rrhh',
  nombre: 'Recursos Humanos',
  version: '1.0.0',
  icono: 'carpeta',
  // Opción del menú (apartado) y, si se une con pantallas de otro módulo, a cuál
  apartados: { rrhh: { label: 'Trabajadores', icono: 'users' } },
  categoria: 'RRHH',
  depende: ['nucleo', 'personas'],
  rubros: ['todos'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  menu: [
    { id: 'rrhh.trabajadores', label: 'Trabajadores', vista: () => import('./vistas/trabajadores.js?v=373918d') },
    { id: 'rrhh.ficha', label: 'Ficha', oculto: true, padre: 'rrhh.trabajadores', vista: () => import('./vistas/ficha.js?v=373918d') },
    { id: 'rrhh.documentos', label: 'Estado documental', vista: () => import('./vistas/documentos.js?v=373918d') },
    { id: 'rrhh.proximas', label: 'Asignados a faenas próximas', oculto: true, padre: 'rrhh.documentos', vista: () => import('./vistas/proximas.js?v=373918d') },
    { id: 'rrhh.lectura', label: 'Leer vencimientos de cédulas', oculto: true, padre: 'rrhh.documentos', vista: () => import('./vistas/lectura.js?v=373918d') },
    { id: 'rrhh.finiquitos', movil: false, label: 'Finiquitos', pestana: 'Finiquitos', icono: 'documento', vista: () => import('./vistas/finiquitos.js?v=373918d') },
    { id: 'rrhh.tipos', ajustes: true, label: 'Tipos de documento', vista: () => import('./vistas/tipos.js?v=373918d') },
    { id: 'rrhh.fichas', label: 'Fichas de ingreso', vista: () => import('./vistas/fichas.js?v=373918d') },
    { id: 'rrhh.ingreso', label: 'Ficha de ingreso', oculto: true, padre: 'rrhh.fichas', vista: () => import('./vistas/ingreso.js?v=373918d') },
  ],
  config: {
    // Integración con Buk (InnovaServi la usa para generar documentos legales). Apagada por defecto.
    usa_buk: { tipo: 'bool', etiqueta: 'Usa Buk (marca por trabajador y exportación Datos para Buk)', default: false },
    // Núcleo 034: la IA abre cada documento subido y lo compara con la ficha (gasta crédito de IA; tope en la Consola)
    revision_ia: { tipo: 'bool', etiqueta: 'Revisión de documentos con IA', default: false },
  },
<<<<<<< HEAD
  migraciones: ['db/001_rrhh.sql', 'db/002_fichas_ingreso.sql', 'db/003_actividad.sql', 'db/004_contrato_finiquitos.sql', 'db/005_practicas.sql', 'db/006_practica_horario.sql'],
=======
  migraciones: ['db/001_rrhh.sql', 'db/002_fichas_ingreso.sql', 'db/003_actividad.sql', 'db/004_contrato_finiquitos.sql', 'db/005_practicas.sql', 'db/006_practica_horario.sql', 'db/007_firmados_cuentan.sql', 'db/008_fichas_solo_equipo.sql'],
>>>>>>> 7867166 (Trabajadores ordenado: lista por vínculo, ficha y Estado documental por tipo de documento; lo firmado en Prevención cuenta como entregado, también en la acreditación (RRHH 007); Fichas de ingreso solo para el equipo (RRHH 008); sin Nómina para clientes (pedido de Enzo))
};
