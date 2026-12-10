import { Link } from 'react-router-dom';
import {
  BellIcon,
  CalendarClockIcon,
  CheckIcon,
  ChevronRightIcon,
  SparklesIcon,
} from 'lucide-react';
import { aplanarApps, useAuth } from '@/core/auth';
import { iconoDeApp } from '@/shared/lib/appIcons';
import { fechaLocal } from '@/shared/lib/formato';
import { cn } from '@/shared/lib/utils';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/shared/components/ui';
import { ESTILO_URGENCIA, plazoDe, useMiDia, type Pendiente } from './miDia';
import { useNovedades, useNovedadesSinVer, useNovedadesVistas } from './novedades';
import { useShellUi, type PestanaCampana } from './shellUi';

/**
 * La campana de la barra de arriba: lo que le toca a la persona, con su
 * plazo, y lo nuevo de la plataforma. El número cuenta los pendientes; si solo
 * hay novedades sin ver, es un punto.
 */
export function Campana() {
  const { data, isLoading } = useMiDia();
  const { campana, pestana, setCampana, setPestana } = useShellUi();
  const novedades = useNovedades();
  const sinVer = useNovedadesSinVer();
  const marcarVistas = useNovedadesVistas((estado) => estado.marcarVistas);

  const pendientes = data?.pendientes ?? [];
  const total = pendientes.reduce((suma, p) => suma + p.cantidad, 0);
  const etiqueta = total
    ? `${total} pendiente${total === 1 ? '' : 's'}`
    : sinVer
      ? 'Novedades sin ver'
      : 'Sin pendientes';

  const cambiarPestana = (valor: PestanaCampana) => {
    setPestana(valor);
    if (valor === 'novedades') marcarVistas();
  };

  return (
    <Popover
      open={campana}
      onOpenChange={(abierta) => {
        setCampana(abierta);
        if (abierta && pestana === 'novedades') marcarVistas();
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative rounded-full"
            aria-label={`Notificaciones: ${etiqueta}`}
          />
        }
      >
        <BellIcon className={cn(total > 0 && 'motion-safe:animate-[campanazo_1s_ease-in-out_1]')} />
        {total > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-gradient px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-background">
            {total > 99 ? '99+' : total}
          </span>
        ) : (
          sinVer > 0 && (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[#83e6ff] ring-2 ring-background" />
          )
        )}
      </PopoverTrigger>

      <PopoverContent className="flex w-[min(24rem,calc(100vw-1rem))] flex-col">
        <Tabs value={pestana} onValueChange={(valor) => cambiarPestana(valor as PestanaCampana)}>
          <div className="flex items-center justify-between gap-2 border-b px-3 pt-3 pb-2">
            <TabsList>
              <TabsTrigger value="pendientes">
                Pendientes
                {total > 0 && (
                  <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary tabular-nums">
                    {total}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="novedades">
                Novedades
                {sinVer > 0 && <span className="ml-1 size-1.5 rounded-full bg-[#83e6ff]" />}
              </TabsTrigger>
            </TabsList>
            {data && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarClockIcon className="size-3.5" />
                Día hábil {data.diaHabil} de {data.diasHabiles}
              </span>
            )}
          </div>

          <TabsContent value="pendientes" className="max-h-[min(26rem,60vh)] overflow-y-auto p-2">
            {isLoading ? (
              <div className="flex flex-col gap-2 p-1">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : pendientes.length === 0 ? (
              <AlDia />
            ) : (
              <ul className="flex flex-col gap-1">
                {pendientes.map((pendiente) => (
                  <li key={pendiente.clave}>
                    <FilaPendiente pendiente={pendiente} onAbrir={() => setCampana(false)} />
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="novedades" className="max-h-[min(26rem,60vh)] overflow-y-auto p-2">
            <ol className="flex flex-col">
              {novedades.map((novedad, i) => (
                <li key={`${novedad.fecha}-${i}`} className="flex gap-3 rounded-lg px-2 py-2.5">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-gradient text-white">
                    <SparklesIcon className="size-3.5" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium">{novedad.titulo}</span>
                    <span className="text-xs text-pretty text-muted-foreground">
                      {novedad.detalle}
                    </span>
                    <time dateTime={novedad.fecha} className="text-[11px] text-muted-foreground/80">
                      {fechaLocal(novedad.fecha).toLocaleDateString('es-CO', {
                        day: 'numeric',
                        month: 'long',
                      })}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}

/** Una cosa por hacer: el ícono de su app, qué es, cuántas y para cuándo. */
export function FilaPendiente({
  pendiente,
  onAbrir,
  className,
}: {
  pendiente: Pendiente;
  onAbrir?: () => void;
  className?: string;
}) {
  const { user } = useAuth();
  const app = aplanarApps(user?.applications ?? []).find((a) => a.code === pendiente.app);
  const Icono = iconoDeApp(app?.icon ?? 'LayoutGrid');
  const plazo = plazoDe(pendiente.vence);

  return (
    <Link
      to={pendiente.ruta}
      onClick={onAbrir}
      className={cn(
        'group flex items-center gap-3 rounded-lg p-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50',
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icono className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{pendiente.titulo}</span>
        <span className="truncate text-xs text-muted-foreground">{pendiente.detalle}</span>
      </span>
      {plazo && (
        <span
          className={cn(
            'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
            ESTILO_URGENCIA[plazo.urgencia],
          )}
        >
          {plazo.texto}
        </span>
      )}
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  );
}

/** Sin pendientes: un chulo en el violeta de la marca, no en verde. */
export function AlDia({ compacto = false }: { compacto?: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 text-sm',
        compacto ? 'py-1' : 'flex-col justify-center px-4 py-8 text-center',
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-white shadow-md shadow-[#5932d7]/30">
        <CheckIcon className="size-5" strokeWidth={2.5} />
      </span>
      <span className="flex flex-col">
        <span className="font-medium">Estás al día</span>
        <span className="text-xs text-muted-foreground">No tienes nada pendiente por ahora.</span>
      </span>
    </div>
  );
}
