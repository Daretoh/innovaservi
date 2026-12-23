export default {
  id: 'marcaje',
  nombre: 'Marcaje en tablet',
  version: '1.0.0',
  icono: 'reloj',
  // Opción del menú (apartado) y, si se une con pantallas de otro módulo, a cuál
  apartados: { asistencia: { label: 'Asistencia', icono: 'reloj' }, bitacora: { label: 'Bitácora', icono: 'lapiz', categoria: 'Operaciones' } },   // Bitácora en Operaciones (Enzo, 2026-12-21)
  categoria: 'RRHH',
  // Sin opción en el "+" del teléfono (2026-11-25, Enzo): marcar es cosa de la tablet, que entra por el menú
  depende: ['nucleo', 'personas', 'asistencia'],
  rubros: ['todos'],
  acciones: ['ver', 'crear'],
  menu: [
    { id: 'marcaje.tablet', movil: false, requiere: 'crear', label: 'Marcar asistencia', pestana: 'Marcar en tablet', apartado: 'asistencia', vista: () => import('./vistas/tablet.js?v=7092fa90') },
    { id: 'marcaje.terreno', requiere: 'crear', label: 'Asistencia en terreno', pestana: 'En terreno', apartado: 'asistencia', icono: 'users', vista: () => import('./vistas/terreno.js?v=7092fa90') },
    { id: 'marcaje.vueltas', requiere: 'crear', label: 'Vueltas del chofer', pestana: 'Vueltas', apartado: 'asistencia', icono: 'camion', vista: () => import('./vistas/vueltas.js?v=7092fa90') },
    { id: 'marcaje.mias', label: 'Bitácora', pestana: 'Bitácora', apartado: 'bitacora', icono: 'lapiz', vista: () => import('./vistas/mias.js?v=7092fa90') },
  ],
  config: {},
  migraciones: ['db/001_marcaje.sql', 'db/002_terreno.sql', 'db/003_vueltas.sql', 'db/004_motivo_salida.sql', 'db/005_solo_fijos.sql', 'db/006_varias_empresas.sql', 'db/007_salida_cierra.sql', 'db/008_licencia_vueltas.sql', 'db/009_ubicacion.sql', 'db/010_mis_horas.sql', 'db/011_mis_horas_cuadrilla.sql', 'db/012_bitacora_vueltas.sql', 'db/013_bitacora_sin_salida.sql'],
};
