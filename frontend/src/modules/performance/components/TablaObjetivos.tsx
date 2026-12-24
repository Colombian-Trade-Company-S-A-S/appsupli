import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  CircleCheckIcon,
  CircleXIcon,
  ClipboardListIcon,
  ClockIcon,
  EyeIcon,
  HistoryIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/components/ui';
import type { Objetivo } from '../api';
import { cn } from '@/shared/lib/utils';
import {
  ETIQUETA_REVISION,
  estadoRevision,
  porRevisar,
  ultimoRechazo,
  type EstadoRevision,
} from '../flujo';
import {
  AceptacionBadge,
  BotonesRespuesta,
  HistorialObjetivo,
  MotivoDelRechazo,
} from './AceptacionObjetivo';
import { AccionesEdicion, EstadoEdicion, HistorialEdiciones } from './EdicionConPermiso';
import { HistorialResultado } from './HistorialResultado';
import { SemaforoBadge } from './Piezas';
import { ResumenPlanCelda } from './plan/PiezasPlan';

/** El color de cada estado del flujo: lo que pide una acción se nota. */
const ESTILO_REVISION: Record<EstadoRevision, { icono: LucideIcon; clase: string }> = {
  por_revisar: { icono: ClockIcon, clase: 'border-border bg-muted text-muted-foreground' },
  corregido: {
    icono: RotateCcwIcon,
    clase: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200',
  },
  devuelto: {
    icono: CircleXIcon,
    clase: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300',
  },
  aprobado: {
    icono: CircleCheckIcon,
    clase: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
};

function EstadoRevisionBadge({ estado }: { estado: EstadoRevision }) {
  const { icono: Icono, clase } = ESTILO_REVISION[estado];
  return (
    <span
      className={cn(
        'mt-1 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium',
        clase,
      )}
    >
      <Icono className="size-3.5 shrink-0" aria-hidden />
      {ETIQUETA_REVISION[estado]}
    </span>
  );
}

/**
 * Lo que dijo el jefe con su última decisión: el motivo si lo devolvió, el
 * comentario si lo aprobó. Mientras está por revisar no hay nada que mostrar.
 */
function ComentarioDeLaDecision({ objetivo }: { objetivo: Objetivo }) {
  const resultado = objetivo.resultado;
  if (!resultado) return null;
  const estado = estadoRevision(resultado);
  const rechazo = estado === 'devuelto' ? ultimoRechazo(resultado) : undefined;
  const texto = rechazo ? rechazo.comentario : estado === 'aprobado' ? resultado.feedback : '';
  if (!texto) return null;
  const autor = rechazo ? rechazo.autorNombre : resultado.validadoPorNombre;
  return (
    <p
      className={cn(
        'mt-1 line-clamp-2 max-w-56 text-xs text-pretty',
        rechazo ? 'text-red-700 dark:text-red-300' : 'text-muted-foreground',
      )}
      title={texto}
    >
      <span className="font-medium">
        {`${rechazo ? 'Motivo' : 'Comentario'}${autor ? ` de ${autor}` : ''}:`}
      </span>{' '}
      {texto}
    </p>
  );
}

/**
 * La tabla de objetivos del mes.
 *
 * Muestra el % de cumplimiento cuando ya está registrado; mientras no lo
 * esté, la columna dice «sin cargar» y no se pinta de rojo: no es una brecha,
 * es un dato que todavía no está.
 */
export function TablaObjetivos({
  objetivos,
  soloLectura = false,
  onEditar,
  onEliminar,
  onCargar,
  onRevisar,
  puedeCargar,
  conEdicionConPermiso = false,
  onPlan,
}: {
  objetivos: Objetivo[];
  soloLectura?: boolean;
  onEditar?: (objetivo: Objetivo) => void;
  onEliminar?: (objetivo: Objetivo) => void;
  onCargar?: (objetivo: Objetivo) => void;
  /** Abre la revisión: ver lo cargado (o qué cambió) y, si le toca, aprobar o devolver. */
  onRevisar?: (objetivo: Objetivo) => void;
  /** Si en esta fila se ofrece registrar el % (el backend dice quién puede; acá se suma el mes). */
  puedeCargar?: (objetivo: Objetivo) => boolean;
  /**
   * Con el mes congelado, los botones para pedir editar, aprobar o rechazar
   * esa solicitud y, ya aprobada, editar una vez. Solo en «Objetivos del equipo».
   */
  conEdicionConPermiso?: boolean;
  /** Abre el plan del objetivo. Sin esto, la columna del plan no se muestra. */
  onPlan?: (objetivo: Objetivo) => void;
}) {
  const [historialDe, setHistorialDe] = useState<Objetivo | null>(null);
  // La columna del plan, solo si alguna fila lo trae: el piloto se activa por persona.
  const conPlan = !!onPlan && objetivos.some((objetivo) => objetivo.plan !== null);
  // El historial lo abre cualquiera que vea la fila: el colaborador, su jefe,
  // People y admin (el backend solo manda los objetivos que cada quien ve).
  // Trae la aceptación del objetivo y el resultado; el del resultado, quien
  // revisa lo tiene dentro de la revisión, así que no se le repite.
  const conHistorialDeResultado = (objetivo: Objetivo) => !!objetivo.resultado && !onRevisar;
  const conHistorial = (objetivo: Objetivo) =>
    objetivo.historial.length > 0 ||
    objetivo.solicitudesEdicion.length > 0 ||
    conHistorialDeResultado(objetivo);
  // Lo que se puede hacer con el mes congelado lo dice el backend, fila por fila.
  const accionesDeEdicion = (objetivo: Objetivo) =>
    conEdicionConPermiso &&
    (objetivo.puedeSolicitarEdicion ||
      objetivo.puedeResolverEdicion ||
      objetivo.puedeEditarConPermiso);
  const conAcciones =
    !soloLectura ||
    !!onCargar ||
    !!onRevisar ||
    objetivos.some(
      (o) => !!o.resultado || o.puedeResponder || conHistorial(o) || accionesDeEdicion(o),
    );

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Objetivo</TableHead>
            <TableHead className="text-right">Peso</TableHead>
            {conPlan && <TableHead>Plan</TableHead>}
            <TableHead>Cumplimiento</TableHead>
            {conAcciones && <TableHead className="w-32" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {objetivos.map((objetivo) => (
            <TableRow key={objetivo.id}>
              <TableCell className="max-w-md">
                <p className="font-medium text-pretty">{objetivo.objetivo}</p>
                <p className="text-xs text-muted-foreground text-pretty">KPI: {objetivo.kpi}</p>
                {objetivo.fuenteDatos && (
                  <p className="text-xs text-muted-foreground">Fuente: {objetivo.fuenteDatos}</p>
                )}
                {objetivo.aprobadorNombre && (
                  <p className="text-xs text-muted-foreground">
                    Aprueba: {objetivo.aprobadorNombre}
                  </p>
                )}
                <AceptacionBadge objetivo={objetivo} />
                <MotivoDelRechazo objetivo={objetivo} />
                <EstadoEdicion objetivo={objetivo} />
              </TableCell>
              <TableCell className="text-right font-medium tabular-nums">
                {Number(objetivo.peso)}%
              </TableCell>
              {conPlan && (
                <TableCell>
                  {objetivo.plan ? (
                    <div className="flex flex-col items-start gap-2">
                      <ResumenPlanCelda plan={objetivo.plan} />
                      {objetivo.plan.disponible && (
                        <Button
                          variant={
                            objetivo.plan.esEditor && objetivo.plan.estado === 'sin_plan'
                              ? 'default'
                              : 'outline'
                          }
                          size="sm"
                          onClick={() => onPlan?.(objetivo)}
                        >
                          <ClipboardListIcon data-icon="inline-start" />
                          {objetivo.plan.esEditor && objetivo.plan.estado === 'sin_plan'
                            ? 'Registrar plan'
                            : 'Ver plan'}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </TableCell>
              )}
              <TableCell>
                <SemaforoBadge semaforo={objetivo.semaforo} cumplimiento={objetivo.cumplimiento} />
                {objetivo.resultado && (
                  <div>
                    <EstadoRevisionBadge estado={estadoRevision(objetivo.resultado)} />
                    <ComentarioDeLaDecision objetivo={objetivo} />
                  </div>
                )}
              </TableCell>
              {conAcciones && (
                <TableCell className="text-right whitespace-nowrap">
                  {/* Solo al colaborador, mientras el mes no termina: lo dice el backend. */}
                  {objetivo.puedeResponder && <BotonesRespuesta objetivo={objetivo} />}
                  {accionesDeEdicion(objetivo) && (
                    <AccionesEdicion objetivo={objetivo} onEditar={onEditar} />
                  )}
                  {onCargar &&
                    puedeCargar?.(objetivo) &&
                    (objetivo.resultado?.estadoValidacion === 'rechazado' ? (
                      // Devuelto: lo que toca es corregir, y se dice con palabras.
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-red-500/50 text-red-700 dark:text-red-300"
                        onClick={() => onCargar(objetivo)}
                      >
                        <RotateCcwIcon data-icon="inline-start" />
                        Corregir
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Registrar el % de ${objetivo.objetivo}`}
                        title="Registrar % de cumplimiento y evidencia"
                        onClick={() => onCargar(objetivo)}
                      >
                        <UploadIcon />
                      </Button>
                    ))}
                  {conHistorial(objetivo) && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Historial de ${objetivo.objetivo}`}
                      title="Historial: asignación, aceptación o rechazo con su motivo, y resultado"
                      onClick={() => setHistorialDe(objetivo)}
                    >
                      <HistoryIcon />
                    </Button>
                  )}
                  {onRevisar &&
                    objetivo.resultado &&
                    (porRevisar(objetivo.resultado) && objetivo.puedeValidar ? (
                      // Le toca decidir a quien aprueba: botón con texto, que se vea.
                      <Button size="sm" onClick={() => onRevisar(objetivo)}>
                        <EyeIcon data-icon="inline-start" />
                        Revisar
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Ver la revisión de ${objetivo.objetivo}`}
                        title="Ver la revisión y el historial"
                        onClick={() => onRevisar(objetivo)}
                      >
                        <EyeIcon />
                      </Button>
                    ))}
                  {!soloLectura && (
                    <>
                      {/* Congelado, el «Editar» de arriba pide permiso o edita con él. */}
                      {!(accionesDeEdicion(objetivo) && !objetivo.editable) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Editar ${objetivo.objetivo}`}
                          disabled={!objetivo.editable}
                          onClick={() => onEditar?.(objetivo)}
                        >
                          <PencilIcon />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Eliminar ${objetivo.objetivo}`}
                        disabled={!objetivo.editable}
                        onClick={() => onEliminar?.(objetivo)}
                      >
                        <Trash2Icon />
                      </Button>
                    </>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={!!historialDe} onOpenChange={(abierto) => !abierto && setHistorialDe(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Historial del objetivo</DialogTitle>
            <DialogDescription className="text-pretty">
              {historialDe?.objetivo} · quién lo asignó, si se aceptó o se rechazó y por qué, las
              ediciones con el mes congelado y su resultado.
            </DialogDescription>
          </DialogHeader>
          {historialDe && historialDe.historial.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-medium">Asignación y aceptación</h3>
              <HistorialObjetivo objetivo={historialDe} />
            </section>
          )}
          {historialDe && historialDe.solicitudesEdicion.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-medium">Ediciones con el mes congelado</h3>
              <HistorialEdiciones objetivo={historialDe} />
            </section>
          )}
          {historialDe && conHistorialDeResultado(historialDe) && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-medium">Resultado</h3>
              <HistorialResultado objetivo={historialDe} />
            </section>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
