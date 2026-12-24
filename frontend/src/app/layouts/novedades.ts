import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useAuth, type User } from '@/core/auth';

/**
 * Lo nuevo de la plataforma, para la pestaña «Novedades» de la campana y el
 * punto del menú. Se escribe aquí a mano, con lo que la gente nota: no es el
 * historial de git. La más nueva va primero.
 */
export interface Novedad {
  fecha: string;
  titulo: string;
  detalle: string;
  /**
   * Quién la ve: con cualquiera de estos permisos (el administrador, siempre).
   * Sin la lista, es para todos. Así lo de un informe solo le sale a quien
   * entra a ese informe.
   */
  permisos?: string[];
}

/** Los permisos de cada informe de BI Trade (ver `modules/bi-trade/permisos.ts`). */
const ADMIN_BI = 'bi-trade:data:manage';
const informeBi = (informe: string) => [`bi-trade:informe:${informe}`, ADMIN_BI];
/** Ver la lista y el detalle de las personas (ver `modules/admin/permisos.ts`). */
const VER_USUARIOS = ['admin:users:view', 'admin:users:manage'];

export const NOVEDADES: Novedad[] = [
  {
    fecha: '2026-12-22',
    titulo: 'Roadmap',
    detalle:
      'Una pestaña nueva en Objetivos y KPIs: los grandes objetivos de corto, mediano y largo plazo y sus hitos con dueño y fecha, en lista o en la línea de tiempo, con el semáforo de hitos. Si eres dueño de un hito, cuéntale al equipo cómo va.',
    permisos: [
      'performance:roadmap:ver',
      'performance:roadmap:gestionar',
      'performance:roadmap:administrar',
    ],
  },
  {
    fecha: '2026-12-22',
    titulo: 'Plan del objetivo',
    detalle:
      'Cada objetivo del mes lleva su plan: hasta 5 focos, los riesgos, los apoyos que necesitas de otras áreas y el cierre con qué funcionó y qué ajustamos. Tu líder lo revisa en «Planes del equipo».',
    permisos: ['performance:plan:usar'],
  },
  {
    fecha: '2026-12-10',
    titulo: 'appsupli se renueva',
    detalle:
      'Campana con tus pendientes y sus plazos, ruta de navegación arriba, páginas fijadas en el menú, «Tu día» en el inicio y atajos de teclado (presiona ?).',
  },
  {
    fecha: '2026-12-10',
    titulo: 'Hora del último ingreso',
    detalle: 'El detalle de cada usuario muestra la fecha y la hora de su último ingreso.',
    permisos: VER_USUARIOS,
  },
  {
    fecha: '2026-12-10',
    titulo: 'Falabella con dos años de historia',
    detalle:
      'Ventas y metas desde enero de 2025, con el precio de cada mes. Puntos de venta se exporta a Excel.',
    permisos: informeBi('falabella'),
  },
  {
    fecha: '2026-12-09',
    titulo: 'HC: Comparativo Sell Out',
    detalle: 'Cada año contra el anterior por punto de venta y por mes, abierto en semanas.',
    permisos: informeBi('hc'),
  },
  {
    fecha: '2026-12-04',
    titulo: 'Claro: «Cuenta ventas» por producto',
    detalle: 'Decide qué productos entran al importar las ventas del ERP o del Excel.',
    permisos: informeBi('claro'),
  },
  {
    fecha: '2026-12-03',
    titulo: 'Tmk: Análisis de información y Variaciones',
    detalle: 'El corte del mes contra la meta y la variación mes a mes, como en el Power BI.',
    permisos: informeBi('tmk'),
  },
];

const laVe = (novedad: Novedad, user: User | null) =>
  !novedad.permisos ||
  (!!user && (user.isAdmin || novedad.permisos.some((p) => user.permissions.includes(p))));

/** Las novedades que le tocan a la persona: lo de apps o informes a los que no entra, no. */
export function useNovedades(): Novedad[] {
  const { user } = useAuth();
  return useMemo(() => NOVEDADES.filter((novedad) => laVe(novedad, user)), [user]);
}

interface EstadoNovedades {
  /** La fecha de la última novedad que la persona ya vio. */
  vista: string | null;
  marcarVistas: () => void;
}

export const useNovedadesVistas = create<EstadoNovedades>()(
  persist(
    (set) => ({
      vista: null,
      marcarVistas: () => set({ vista: NOVEDADES[0]?.fecha ?? null }),
    }),
    { name: 'supli.novedades' },
  ),
);

/** Cuántas de sus novedades no ha visto. */
export function useNovedadesSinVer(): number {
  const novedades = useNovedades();
  const vista = useNovedadesVistas((estado) => estado.vista);
  return vista ? novedades.filter((n) => n.fecha > vista).length : novedades.length;
}
