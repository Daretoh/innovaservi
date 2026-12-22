export default {
  id: 'tareas',
  nombre: 'Tareas',
  version: '2.1.0',
  icono: 'check',
  categoria: '',   // sin categoría: fija arriba del menú, junto a Inicio (Enzo, 2026-11-02)
  depende: ['nucleo'],
  rubros: ['todos'],
  acciones: ['ver', 'crear', 'editar', 'eliminar', 'exportar'],
  menu: [
    { id: 'tareas.lista', label: 'Tareas', vista: () => import('./vistas/lista.js?v=1c7183aa'),
      // Burbuja: mis tareas pendientes (como "Tareas pendientes" del Inicio; con tareas_grupo, las de todas sus empresas)
      contador: async (api, empresaId, ctx) => {
        const { ctxTareas } = await import('../../core/tareas-unidas.js?v=1c7183aa');
        const yo = ctx.usuario.id;
        const { count } = await api.from('tar_tareas').select('id', { count: 'exact', head: true }).in('empresa_id', ctxTareas(ctx).map((c) => c.empresa.id))
          .is('deleted_at', null).neq('estado', 'hecha').or(`responsable_id.eq.${yo},responsable2_id.eq.${yo}`);
        return count;
      } },
  ],
  config: {},
  migraciones: ['db/001_tareas.sql', 'db/002_v2.sql', 'db/003_categorias.sql'],
};
