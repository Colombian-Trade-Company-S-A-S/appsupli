import { useState, type ReactElement } from 'react';
import {
  ClockAlertIcon,
  CornerDownRightIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SendIcon,
  Trash2Icon,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/shared/components/ui';
import { cn } from '@/shared/lib/utils';
import {
  fechaCorta,
  roadmapApi,
  useRoadmapMutation,
  type GranObjetivo,
  type Hito,
} from '../../roadmap';
import {
  Avance,
  EstadoHitoBadge,
  HorizonteBadge,
  ICONO_TIPO,
  SemaforoBadge,
} from './PiezasRoadmap';

/** Dirección y área, como se lee: «Dirección Comercial · Trade Marketing». */
export const lugarDe = (objetivo: GranObjetivo) =>
  [objetivo.direccion, objetivo.areaNombre].filter(Boolean).join(' · ');

function FilaHito({ hito, onAbrir }: { hito: Hito; onAbrir: (id: number) => void }) {
  const Icono = ICONO_TIPO[hito.tipo];
  return (
    <TableRow className="cursor-pointer" onClick={() => onAbrir(hito.id)}>
      <TableCell className="w-14 font-semibold tabular-nums">{hito.codigo}</TableCell>
      <TableCell className="min-w-64">
        <button
          type="button"
          className="flex items-start gap-2 text-left"
          onClick={(evento) => {
            evento.stopPropagation();
            onAbrir(hito.id);
          }}
        >
          <Icono
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-label={hito.tipoLabel}
          />
          <span
            className={cn('text-pretty', hito.estado === 'cancelado' && 'line-through opacity-70')}
          >
            {hito.nombre}
          </span>
        </button>
        {(hito.bloqueadoPor.length > 0 || hito.sinActualizar || hito.dependeDe.length > 0) && (
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 pl-6 text-xs">
            {hito.bloqueadoPor.length > 0 && (
              <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300">
                <LockIcon className="size-3" /> Bloqueado
              </span>
            )}
            {hito.sinActualizar && (
              <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-200">
                <ClockAlertIcon className="size-3" /> Sin actualizar
              </span>
            )}
            {hito.dependeDe.length > 0 && (
              <span className="text-muted-foreground">
                Depende de{' '}
                {hito.dependeDe.length === 1 ? 'un hito' : `${hito.dependeDe.length} hitos`}
              </span>
            )}
          </span>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {hito.duenoNombre}
        {hito.esDueno && (
          <Badge variant="outline" className="ml-1.5">
            Tú
          </Badge>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">
        {fechaCorta(hito.fecha)}
        {hito.reprogramaciones > 0 && (
          <span
            className="ml-1.5 inline-flex items-center gap-0.5 text-xs text-muted-foreground"
            title={`Fecha original: ${fechaCorta(hito.fechaOriginal)}`}
          >
            <RotateCcwIcon className="size-3" />
            {hito.reprogramaciones}
          </span>
        )}
      </TableCell>
      <TableCell>
        <EstadoHitoBadge estado={hito.estado} />
      </TableCell>
      <TableCell className="w-36">
        <Avance porcentaje={hito.avance} />
      </TableCell>
      <TableCell>
        <SemaforoBadge semaforo={hito.semaforo} />
      </TableCell>
    </TableRow>
  );
}

function ConTooltip({ motivo, children }: { motivo: string | null; children: ReactElement }) {
  if (!motivo) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} />}>{children}</TooltipTrigger>
      <TooltipContent className="max-w-64 text-pretty">{motivo}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Un gran objetivo con sus hitos: a cuál aporta, de qué dirección o área es,
 * quién lo lidera y cómo va. Quien lo edita le agrega hitos, lo publica y lo
 * edita desde aquí.
 */
export function TarjetaObjetivo({
  objetivo,
  hitos,
  onAbrir,
  onAgregarHito,
  onEditar,
}: {
  objetivo: GranObjetivo;
  /** Los hitos que pasan los filtros. */
  hitos: Hito[];
  onAbrir: (id: number) => void;
  onAgregarHito: () => void;
  onEditar: () => void;
}) {
  const [confirmar, setConfirmar] = useState<'publicar' | 'borrar' | null>(null);
  const publicar = useRoadmapMutation(
    () => roadmapApi.publicar(objetivo.id),
    'Gran objetivo publicado: ya lo ve el equipo',
  );
  const borrar = useRoadmapMutation(
    () => roadmapApi.borrarObjetivo(objetivo.id),
    'Gran objetivo borrado',
  );
  const borrador = objetivo.estado === 'borrador';
  const vigentes = objetivo.hitos.filter((h) => h.estado !== 'cancelado');
  const completados = vigentes.filter((h) => h.estado === 'completado').length;
  const enRiesgo = vigentes.filter(
    (h) => h.semaforo === 'rojo' || h.semaforo === 'amarillo',
  ).length;

  return (
    <Card className={cn('gap-0 py-0', borrador && 'border-dashed')}>
      <CardHeader className="gap-2 border-b py-4">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="text-pretty">{objetivo.nombre}</span>
          <HorizonteBadge horizonte={objetivo.horizonte} />
          {borrador && (
            <Badge variant="outline" className="gap-1">
              <LockIcon className="size-3" />
              Borrador
            </Badge>
          )}
        </CardTitle>
        <CardDescription className="flex flex-col gap-1 text-pretty">
          {objetivo.aportaANombre && (
            <span className="inline-flex items-center gap-1">
              <CornerDownRightIcon className="size-3.5 shrink-0" />
              Aporta a: {objetivo.aportaANombre}
            </span>
          )}
          <span>
            {lugarDe(objetivo)} · Líder: {objetivo.liderNombre}
          </span>
          {objetivo.resultadoEsperado && (
            <span className="text-foreground/80">
              Resultado esperado: {objetivo.resultadoEsperado}
            </span>
          )}
        </CardDescription>
        {objetivo.puedeEditar && (
          <CardAction className="flex flex-wrap justify-end gap-1.5">
            <Button variant="outline" size="sm" onClick={onAgregarHito}>
              <PlusIcon data-icon="inline-start" />
              Hito
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onEditar}
              aria-label="Editar el gran objetivo"
            >
              <PencilIcon />
            </Button>
            {borrador && (
              <>
                <ConTooltip motivo={objetivo.porQueNoBorra}>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!!objetivo.porQueNoBorra}
                    onClick={() => setConfirmar('borrar')}
                    aria-label="Borrar el gran objetivo"
                  >
                    <Trash2Icon />
                  </Button>
                </ConTooltip>
                <ConTooltip motivo={objetivo.porQueNoPublica}>
                  <Button
                    size="sm"
                    disabled={!!objetivo.porQueNoPublica || publicar.isPending}
                    onClick={() => setConfirmar('publicar')}
                  >
                    <SendIcon data-icon="inline-start" />
                    Publicar
                  </Button>
                </ConTooltip>
              </>
            )}
          </CardAction>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
          <Avance porcentaje={objetivo.avance} className="w-40" />
          <span>
            {completados} de {vigentes.length} completados
            {enRiesgo > 0 && ` · ${enRiesgo} en riesgo o vencidos`}
          </span>
        </div>
      </CardHeader>
      {hitos.length === 0 ? (
        <p className="px-6 py-5 text-sm text-muted-foreground">
          {objetivo.hitos.length === 0
            ? 'Todavía no tiene hitos. Un gran objetivo se aterriza en hitos, entregas y lanzamientos con dueño y fecha.'
            : 'Ningún hito de este gran objetivo pasa los filtros.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Hito</TableHead>
                <TableHead>Dueño</TableHead>
                <TableHead>Fecha compromiso</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Avance</TableHead>
                <TableHead>Semáforo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hitos.map((hito) => (
                <FilaHito key={hito.id} hito={hito} onAbrir={onAbrir} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog open={confirmar !== null} onOpenChange={(valor) => !valor && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmar === 'publicar'
                ? '¿Publicar el gran objetivo?'
                : '¿Borrar el gran objetivo?'}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-pretty">
              {confirmar === 'publicar'
                ? `«${objetivo.nombre}» y sus ${objetivo.hitos.length} hitos quedan a la vista de todo el que tiene el roadmap. Desde ahí, cambiar una fecha pide motivo y conserva la original, y un hito ya no se borra: se cancela.`
                : `«${objetivo.nombre}» y sus hitos se borran del todo: sigue en borrador, nadie más lo ha visto.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                confirmar === 'publicar' ? publicar.mutate(undefined) : borrar.mutate(undefined)
              }
            >
              {confirmar === 'publicar' ? 'Publicar' : 'Borrar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
