import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ChevronsUpDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleSlashIcon,
  FlagIcon,
  PackageCheckIcon,
  RocketIcon,
  XIcon,
} from 'lucide-react';
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Field,
  FieldDescription,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/shared/components/ui';
import { cn } from '@/shared/lib/utils';
import {
  ETIQUETA_ESTADO_HITO,
  ETIQUETA_HORIZONTE,
  ETIQUETA_SEMAFORO,
  type EstadoHito,
  type Horizonte,
  type Semaforo,
  type TipoHito,
} from '../../roadmap';

const PILDORA =
  'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap';

const NEUTRO = 'border-border bg-muted text-muted-foreground';
const AZUL = 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300';
const VERDE = 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
const MORADO = 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300';
const AMBAR = 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200';
const ROJO = 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300';

/** El color del semáforo de hitos, para el punto, la píldora y el borde de una ficha. */
export const COLOR_SEMAFORO: Record<Semaforo, { punto: string; pildora: string; borde: string }> = {
  verde: { punto: 'bg-emerald-500', pildora: VERDE, borde: 'border-l-emerald-500' },
  amarillo: { punto: 'bg-amber-500', pildora: AMBAR, borde: 'border-l-amber-500' },
  rojo: { punto: 'bg-red-500', pildora: ROJO, borde: 'border-l-red-500' },
  morado: { punto: 'bg-violet-500', pildora: MORADO, borde: 'border-l-violet-500' },
  gris: { punto: 'bg-zinc-400', pildora: NEUTRO, borde: 'border-l-zinc-400' },
};

export const ORDEN_SEMAFORO: Semaforo[] = ['rojo', 'amarillo', 'verde', 'morado', 'gris'];

export const DESCRIPCION_SEMAFORO: Record<Semaforo, string> = {
  verde: 'En curso y dentro de fecha',
  amarillo: 'Vence en 7 días o menos, o fue reprogramado',
  rojo: 'Pasó la fecha compromiso sin completarse',
  morado: 'Completado con su evidencia',
  gris: 'Cancelado con su motivo',
};

export function PuntoSemaforo({ semaforo, className }: { semaforo: Semaforo; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2.5 shrink-0 rounded-full',
        COLOR_SEMAFORO[semaforo].punto,
        className,
      )}
    />
  );
}

export function SemaforoBadge({ semaforo }: { semaforo: Semaforo }) {
  return (
    <span className={cn(PILDORA, COLOR_SEMAFORO[semaforo].pildora)}>
      <PuntoSemaforo semaforo={semaforo} className="size-2" />
      {ETIQUETA_SEMAFORO[semaforo]}
    </span>
  );
}

const ESTILO_ESTADO: Record<EstadoHito, { icono: LucideIcon; clase: string }> = {
  no_iniciado: { icono: CircleDashedIcon, clase: NEUTRO },
  en_curso: { icono: CircleDotIcon, clase: AZUL },
  completado: { icono: CircleCheckIcon, clase: MORADO },
  cancelado: { icono: CircleSlashIcon, clase: NEUTRO },
};

export function EstadoHitoBadge({ estado }: { estado: EstadoHito }) {
  const { icono: Icono, clase } = ESTILO_ESTADO[estado];
  return (
    <span className={cn(PILDORA, clase)}>
      <Icono className="size-3.5 shrink-0" aria-hidden />
      {ETIQUETA_ESTADO_HITO[estado]}
    </span>
  );
}

const ESTILO_HORIZONTE: Record<Horizonte, string> = {
  corto: AZUL,
  mediano: MORADO,
  largo: 'border-foreground/20 bg-foreground/5 text-foreground',
};

export function HorizonteBadge({ horizonte }: { horizonte: Horizonte }) {
  return (
    <span className={cn(PILDORA, ESTILO_HORIZONTE[horizonte])}>
      {ETIQUETA_HORIZONTE[horizonte]}
    </span>
  );
}

export const ICONO_TIPO: Record<TipoHito, LucideIcon> = {
  hito: FlagIcon,
  lanzamiento: RocketIcon,
  entrega: PackageCheckIcon,
};

/** El avance de un hito o de un gran objetivo: barra y número. */
export function Avance({ porcentaje, className }: { porcentaje: number; className?: string }) {
  const ancho = Math.max(0, Math.min(100, porcentaje));
  return (
    <div className={cn('flex min-w-24 items-center gap-2', className)}>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${ancho}%` }} />
      </div>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {ancho}%
      </span>
    </div>
  );
}

/** «Semáforo de hitos»: qué quiere decir cada color. */
export function LeyendaSemaforo({ className }: { className?: string }) {
  return (
    <ul className={cn('flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground', className)}>
      {ORDEN_SEMAFORO.map((color) => (
        <li key={color} className="flex items-center gap-1.5">
          <PuntoSemaforo semaforo={color} />
          <span>
            <span className="font-medium text-foreground">{ETIQUETA_SEMAFORO[color]}</span>:{' '}
            {DESCRIPCION_SEMAFORO[color].toLowerCase()}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface OpcionBuscador {
  value: string;
  label: string;
  /** Lo que va debajo o al lado: cargo y área, la fecha del hito… */
  detalle?: string;
}

/**
 * Un selector con búsqueda, para listas largas: personas, hitos. Con
 * `multiple`, se eligen varios y se muestran como fichas que se quitan.
 */
export function Buscador({
  id,
  label,
  placeholder,
  vacio = 'Nada coincide con la búsqueda.',
  opciones,
  valor,
  onChange,
  multiple = false,
  descripcion,
  disabled = false,
}: {
  id: string;
  label: string;
  placeholder: string;
  vacio?: string;
  opciones: OpcionBuscador[];
  valor: string[];
  onChange: (valor: string[]) => void;
  multiple?: boolean;
  descripcion?: string;
  disabled?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const elegidas = opciones.filter((o) => valor.includes(o.value));
  const resumen = multiple
    ? elegidas.length
      ? `${elegidas.length} elegido${elegidas.length === 1 ? '' : 's'}`
      : placeholder
    : (elegidas[0]?.label ?? placeholder);

  const alternar = (opcion: string) => {
    if (!multiple) {
      onChange([opcion]);
      setAbierto(false);
      return;
    }
    onChange(valor.includes(opcion) ? valor.filter((v) => v !== opcion) : [...valor, opcion]);
  };

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Popover open={abierto} onOpenChange={setAbierto}>
        <PopoverTrigger
          render={
            <Button
              id={id}
              type="button"
              variant="outline"
              disabled={disabled}
              className="w-full justify-between font-normal"
              aria-expanded={abierto}
            />
          }
        >
          <span className={cn('truncate', !elegidas.length && 'text-muted-foreground')}>
            {resumen}
          </span>
          <ChevronsUpDownIcon className="size-4 shrink-0 opacity-50" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--anchor-width) min-w-72 p-0">
          <Command>
            <CommandInput placeholder="Buscar…" />
            <CommandList>
              <CommandEmpty>{vacio}</CommandEmpty>
              <CommandGroup>
                {opciones.map((opcion) => (
                  <CommandItem
                    key={opcion.value}
                    value={`${opcion.label} ${opcion.detalle ?? ''} ${opcion.value}`}
                    data-checked={valor.includes(opcion.value)}
                    onSelect={() => alternar(opcion.value)}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{opcion.label}</span>
                      {opcion.detalle && (
                        <span className="truncate text-xs text-muted-foreground">
                          {opcion.detalle}
                        </span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {multiple && elegidas.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {elegidas.map((opcion) => (
            <li key={opcion.value}>
              <span className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted px-1.5 py-0.5 text-xs">
                <span className="truncate">{opcion.label}</span>
                <button
                  type="button"
                  className="rounded-sm text-muted-foreground hover:text-foreground"
                  aria-label={`Quitar ${opcion.label}`}
                  onClick={() => onChange(valor.filter((v) => v !== opcion.value))}
                >
                  <XIcon className="size-3" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {descripcion && <FieldDescription>{descripcion}</FieldDescription>}
    </Field>
  );
}
