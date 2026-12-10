import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/core/auth';
import { api } from '@/shared/api/http-client';
import { fechaLocal, hoyLocal } from '@/shared/lib/formato';

/** Algo que le toca a la persona, con su plazo (ver `accounts/mi_dia.py`). */
export interface Pendiente {
  clave: string;
  /** Código de la app de donde sale: con él se cuenta en el menú. */
  app: string;
  titulo: string;
  detalle: string;
  cantidad: number;
  ruta: string;
  /** Último día para hacerlo (AAAA-MM-DD), o `null` si no tiene. */
  vence: string | null;
}

export interface MiDia {
  hoy: string;
  /** En qué día hábil va el mes, con el calendario de oficina. */
  diaHabil: number;
  diasHabiles: number;
  esHabil: boolean;
  pendientes: Pendiente[];
}

/**
 * «Tu día»: una sola consulta para la campana, el menú y el inicio. Cada uno
 * lee la misma caché, así que no se piden tres veces. Se refresca cada cinco
 * minutos mientras la pestaña está a la vista.
 */
export function useMiDia() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['auth', 'mi-dia', user?.id],
    queryFn: () => api.get<MiDia>('/auth/me/dia'),
    enabled: !!user,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

/** Cuántas cosas pendientes hay en cada app, por su código. */
export function pendientesPorApp(pendientes: Pendiente[] = []): Record<string, number> {
  const cuenta: Record<string, number> = {};
  for (const { app, cantidad } of pendientes) cuenta[app] = (cuenta[app] ?? 0) + cantidad;
  return cuenta;
}

export type Urgencia = 'vencida' | 'hoy' | 'pronto' | 'tranquila';

/** Qué tan cerca está el plazo: hoy o mañana es urgente, hasta 3 días es pronto. */
export function plazoDe(vence: string | null): { texto: string; urgencia: Urgencia } | null {
  if (!vence) return null;
  const dias = Math.round(
    (fechaLocal(vence).getTime() - fechaLocal(hoyLocal()).getTime()) / 86_400_000,
  );
  if (dias < 0) return { texto: 'Venció', urgencia: 'vencida' };
  if (dias === 0) return { texto: 'Vence hoy', urgencia: 'hoy' };
  if (dias === 1) return { texto: 'Vence mañana', urgencia: 'hoy' };
  if (dias <= 3) return { texto: `Vence en ${dias} días`, urgencia: 'pronto' };
  const fecha = fechaLocal(vence).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
  return { texto: `Vence el ${fecha}`, urgencia: 'tranquila' };
}

/**
 * El color de cada urgencia, dentro de la marca: rojo si es hoy o ya pasó,
 * violeta si es pronto y gris si hay tiempo. Nunca verde ni naranja.
 */
export const ESTILO_URGENCIA: Record<Urgencia, string> = {
  vencida: 'border-destructive/30 bg-destructive/10 text-destructive',
  hoy: 'border-destructive/30 bg-destructive/10 text-destructive',
  pronto: 'border-primary/40 bg-primary/15 text-primary',
  tranquila: 'border-border bg-muted/60 text-muted-foreground',
};
