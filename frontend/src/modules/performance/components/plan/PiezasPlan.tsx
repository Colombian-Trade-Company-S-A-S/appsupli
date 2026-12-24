import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleSlashIcon,
  ClipboardListIcon,
  FlagIcon,
  LockIcon,
} from 'lucide-react';
import { BarraProporcion } from '@/shared/components/layout';
import { cn } from '@/shared/lib/utils';
import { diaLegible } from '../../api';
import {
  ETIQUETA_APOYO,
  ETIQUETA_FOCO,
  ETIQUETA_PLAN,
  type EstadoApoyo,
  type EstadoFoco,
  type EstadoPlan,
  type EtapaCiclo,
  type ResumenPlan,
} from '../../plan';

const PILDORA =
  'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium';

const NEUTRO = 'border-border bg-muted text-muted-foreground';
const AZUL = 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300';
const VERDE = 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
const MORADO = 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300';
const AMBAR = 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200';
const ROJO = 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300';

const ESTILO_PLAN: Record<EstadoPlan, { icono: LucideIcon; clase: string }> = {
  sin_plan: { icono: CircleDashedIcon, clase: NEUTRO },
  registrado: { icono: ClipboardListIcon, clase: AZUL },
  ejecutado: { icono: CircleCheckIcon, clase: VERDE },
  cerrado: { icono: LockIcon, clase: MORADO },
};

/** Sin plan, registrado, ejecutado o cerrado. Sin plan y con el registro vencido, en rojo. */
export function EstadoPlanBadge({
  estado,
  vencido = false,
  className,
}: {
  estado: EstadoPlan;
  vencido?: boolean;
  className?: string;
}) {
  const { icono: Icono, clase } = ESTILO_PLAN[estado];
  return (
    <span className={cn(PILDORA, vencido ? ROJO : clase, className)}>
      <Icono className="size-3.5 shrink-0" aria-hidden />
      {ETIQUETA_PLAN[estado]}
      {vencido && ' · vencido'}
    </span>
  );
}

const ESTILO_FOCO: Record<EstadoFoco, { icono: LucideIcon; clase: string }> = {
  no_iniciado: { icono: CircleDashedIcon, clase: NEUTRO },
  en_curso: { icono: CircleDotIcon, clase: AZUL },
  completado: { icono: CircleCheckIcon, clase: VERDE },
  no_realizado: { icono: CircleSlashIcon, clase: AMBAR },
};

export function EstadoFocoBadge({ estado }: { estado: EstadoFoco }) {
  const { icono: Icono, clase } = ESTILO_FOCO[estado];
  return (
    <span className={cn(PILDORA, clase)}>
      <Icono className="size-3.5 shrink-0" aria-hidden />
      {ETIQUETA_FOCO[estado]}
    </span>
  );
}

const ESTILO_APOYO: Record<EstadoApoyo, string> = {
  recibido: AMBAR,
  en_revision: AZUL,
  derivado: MORADO,
  resuelto: VERDE,
};

export function EstadoApoyoBadge({ estado }: { estado: EstadoApoyo }) {
  return <span className={cn(PILDORA, ESTILO_APOYO[estado])}>{ETIQUETA_APOYO[estado]}</span>;
}

/** Un aviso rojo corto: «vencido», «sin atender a tiempo». */
export function Alerta({ children }: { children: ReactNode }) {
  return <span className={cn(PILDORA, ROJO)}>{children}</span>;
}

/**
 * Lo que dice la fila del objetivo sobre su plan: el estado y cuántos focos
 * van completados. Antes de aceptar el objetivo no hay plan que mostrar.
 */
export function ResumenPlanCelda({ plan }: { plan: ResumenPlan }) {
  if (!plan.disponible) {
    return <span className="text-xs text-muted-foreground">Cuando se acepte el objetivo</span>;
  }
  return (
    <div className="flex min-w-36 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        <EstadoPlanBadge
          estado={plan.estado}
          vencido={plan.estado === 'sin_plan' && plan.registroVencido}
        />
        {plan.vencidos > 0 && (
          <Alerta>
            {plan.vencidos} vencido{plan.vencidos === 1 ? '' : 's'}
          </Alerta>
        )}
      </div>
      {plan.focos > 0 && (
        <>
          <BarraProporcion porcentaje={(plan.completados / plan.focos) * 100} className="h-1.5" />
          <span className="text-xs text-muted-foreground tabular-nums">
            {plan.completados} de {plan.focos} focos completados
          </span>
        </>
      )}
      {plan.apoyosAbiertos > 0 && (
        <span className="text-xs text-muted-foreground">
          {plan.apoyosAbiertos} apoyo{plan.apoyosAbiertos === 1 ? '' : 's'} abierto
          {plan.apoyosAbiertos === 1 ? '' : 's'}
        </span>
      )}
    </div>
  );
}

const PASOS: { etapa: EtapaCiclo; titulo: string; fecha: (c: Ciclo) => string }[] = [
  { etapa: 'registro', titulo: 'Registro', fecha: (c) => `hasta el ${diaLegible(c.registro)}` },
  {
    etapa: 'seguimiento',
    titulo: 'Seguimiento',
    fecha: (c) => `hasta el ${diaLegible(c.revision)}`,
  },
  {
    etapa: 'revision',
    titulo: 'Revisión con el líder',
    fecha: (c) => `el ${diaLegible(c.revision)}`,
  },
  { etapa: 'cierre', titulo: 'Cierre', fecha: (c) => `hasta el ${diaLegible(c.cierre)}` },
];

interface Ciclo {
  registro: string;
  revision: string;
  cierre: string;
  etapa: EtapaCiclo;
}

/** El ciclo del plan en el mes, con la etapa en la que va. */
export function CicloPlan({ ciclo, className }: { ciclo: Ciclo; className?: string }) {
  const actual = PASOS.findIndex((paso) => paso.etapa === ciclo.etapa);
  return (
    <ol
      aria-label="Ciclo del plan"
      className={cn('grid grid-cols-2 gap-2 sm:grid-cols-4', className)}
    >
      {PASOS.map((paso, indice) => (
        <li
          key={paso.etapa}
          aria-current={indice === actual ? 'step' : undefined}
          className={cn(
            'flex flex-col gap-0.5 rounded-md border px-3 py-2 text-xs',
            indice === actual
              ? 'border-primary/50 bg-primary/10 text-foreground'
              : indice < actual
                ? 'border-border bg-muted/40 text-muted-foreground'
                : 'border-dashed border-border text-muted-foreground',
          )}
        >
          <span className="flex items-center gap-1 font-medium">
            {indice === actual && <FlagIcon className="size-3 shrink-0" aria-hidden />}
            {paso.titulo}
          </span>
          <span>{paso.fecha(ciclo)}</span>
        </li>
      ))}
    </ol>
  );
}
