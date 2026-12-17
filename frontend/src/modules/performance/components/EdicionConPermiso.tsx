import { useState, type FormEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRightIcon,
  CircleCheckIcon,
  CircleXIcon,
  ClockIcon,
  EyeIcon,
  PencilIcon,
  PencilLineIcon,
  SendIcon,
} from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Spinner,
  Textarea,
} from '@/shared/components/ui';
import { cn } from '@/shared/lib/utils';
import {
  etiquetaMes,
  type CamposEditables,
  type EstadoSolicitudEdicion,
  type Objetivo,
  type SolicitudEdicion,
  type SolicitudEdicionListado,
} from '../api';
import { fechaHora } from '../flujo';
import { useResolverEdicion, useSolicitarEdicion, useSolicitudesEdicion } from '../hooks';

/**
 * Editar un objetivo cuando su mes ya se congeló (ver `edicion.py`).
 *
 * El jefe —o People, o un administrador— lo pide con «Editar»; lo aprueba o
 * lo rechaza quien tiene el permiso de aprobar ediciones, y si lo aprueba,
 * quien lo pidió lo edita una sola vez. El backend dice quién puede qué en
 * cada fila (`puedeSolicitarEdicion`, `puedeResolverEdicion`,
 * `puedeEditarConPermiso`): acá solo se pinta.
 */

const ESTILO: Record<EstadoSolicitudEdicion, { icono: LucideIcon; clase: string }> = {
  pendiente: {
    icono: ClockIcon,
    clase: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200',
  },
  aprobada: {
    icono: CircleCheckIcon,
    clase: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  rechazada: {
    icono: CircleXIcon,
    clase: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300',
  },
  usada: {
    icono: PencilLineIcon,
    clase: 'border-primary/40 bg-primary/10 text-primary',
  },
};

/** El titular de una solicitud, como lo lee la gente. */
function titular(solicitud: SolicitudEdicion): string {
  const quien = solicitud.resueltaPorNombre;
  switch (solicitud.estado) {
    case 'pendiente':
      return `Se ha solicitado editar por ${solicitud.solicitadoPorNombre || 'alguien'}`;
    case 'aprobada':
      return `Edición aprobada${quien ? ` por ${quien}` : ''}`;
    case 'rechazada':
      return `Solicitud de edición no aceptada${quien ? ` por ${quien}` : ''}`;
    default:
      return 'Editado con permiso';
  }
}

function Etiqueta({ solicitud }: { solicitud: SolicitudEdicion }) {
  const { icono: Icono, clase } = ESTILO[solicitud.estado];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium text-pretty',
        clase,
      )}
    >
      <Icono className="size-3.5 shrink-0" aria-hidden />
      {titular(solicitud)}
    </span>
  );
}

/** Una línea de texto con su rótulo, recortada para que la fila no crezca de más. */
function Nota({ rotulo, texto, clase }: { rotulo: string; texto: string; clase?: string }) {
  if (!texto) return null;
  return (
    <p className={cn('mt-1 line-clamp-2 max-w-md text-xs text-pretty', clase)} title={texto}>
      <span className="font-medium">{rotulo}:</span> {texto}
    </p>
  );
}

/**
 * En la fila, en qué va la última solicitud: por aprobar (y quién la pidió),
 * aprobada o no aceptada (con el comentario). Ya usada no se repite acá: está
 * en el historial, con el antes y el después.
 */
export function EstadoEdicion({ objetivo }: { objetivo: Objetivo }) {
  const solicitud = objetivo.solicitudesEdicion[0];
  if (!solicitud || solicitud.estado === 'usada') return null;
  return (
    <div className="mt-1">
      <Etiqueta solicitud={solicitud} />
      {solicitud.estado === 'pendiente' && (
        <Nota rotulo="Motivo" texto={solicitud.motivo} clase="text-muted-foreground" />
      )}
      {solicitud.estado === 'aprobada' && (
        <p className="mt-1 text-xs text-muted-foreground">
          {solicitud.solicitadoPorNombre || 'Quien la pidió'} puede editarlo una vez.
        </p>
      )}
      {solicitud.estado !== 'pendiente' && (
        <Nota
          rotulo={`Comentario${solicitud.resueltaPorNombre ? ` de ${solicitud.resueltaPorNombre}` : ''}`}
          texto={solicitud.comentarioResolucion}
          clase={
            solicitud.estado === 'rechazada'
              ? 'text-red-700 dark:text-red-300'
              : 'text-muted-foreground'
          }
        />
      )}
    </div>
  );
}

/**
 * Los botones de la fila: «Editar» para pedir permiso (o, ya aprobado, para
 * editar), y «Aprobar» / «Rechazar» para quien tiene el permiso.
 */
export function AccionesEdicion({
  objetivo,
  onEditar,
}: {
  objetivo: Objetivo;
  onEditar?: (objetivo: Objetivo) => void;
}) {
  const [pidiendo, setPidiendo] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const resolver = useResolverEdicion();
  const solicitud = objetivo.solicitudesEdicion[0];

  if (objetivo.puedeEditarConPermiso) {
    return (
      <Button size="sm" onClick={() => onEditar?.(objetivo)}>
        <PencilIcon data-icon="inline-start" />
        Editar
      </Button>
    );
  }

  return (
    <>
      {objetivo.puedeSolicitarEdicion && (
        <Button
          variant="outline"
          size="sm"
          title="El mes ya está congelado: pide permiso para editarlo"
          onClick={() => setPidiendo(true)}
        >
          <PencilIcon data-icon="inline-start" />
          Editar
        </Button>
      )}
      {objetivo.puedeResolverEdicion && solicitud && (
        <div className="inline-flex gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="border-emerald-500/50 text-emerald-700 dark:text-emerald-300"
            disabled={resolver.isPending}
            onClick={() => resolver.mutate({ solicitud: solicitud.id, estado: 'aprobada' })}
          >
            <CircleCheckIcon data-icon="inline-start" />
            Aprobar
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-red-500/50 text-red-700 dark:text-red-300"
            disabled={resolver.isPending}
            onClick={() => setRechazando(true)}
          >
            <CircleXIcon data-icon="inline-start" />
            Rechazar
          </Button>
        </div>
      )}

      <DialogoSolicitar
        abierto={pidiendo}
        onCerrar={() => setPidiendo(false)}
        objetivoId={objetivo.id}
        texto={objetivo.objetivo}
        periodo={objetivo.periodo}
      />
      {solicitud && (
        <DialogoRechazar
          abierto={rechazando}
          onCerrar={() => setRechazando(false)}
          solicitud={solicitud}
          texto={objetivo.objetivo}
        />
      )}
    </>
  );
}

function DialogoSolicitar({
  abierto,
  onCerrar,
  objetivoId,
  texto,
  periodo,
}: {
  abierto: boolean;
  onCerrar: () => void;
  objetivoId: number;
  texto: string;
  periodo: string;
}) {
  const solicitar = useSolicitarEdicion();
  const [motivo, setMotivo] = useState('');

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    try {
      await solicitar.mutateAsync({ objetivo: objetivoId, motivo: motivo.trim() });
      setMotivo('');
      onCerrar();
    } catch {
      // El aviso lo da la mutación con su toast.
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={(valor) => !valor && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Solicitar edición</DialogTitle>
          <DialogDescription className="text-pretty">
            «{texto}». Los objetivos de {etiquetaMes(periodo)} ya están congelados: para cambiarlo,
            quien aprueba las ediciones tiene que darte permiso. Si lo aprueba, podrás editarlo una
            vez y quedará en el historial cómo estaba y cómo quedó.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor={`motivo-edicion-${objetivoId}`}>Motivo (opcional)</FieldLabel>
            <Textarea
              id={`motivo-edicion-${objetivoId}`}
              rows={3}
              maxLength={2000}
              placeholder="Uno de los hitos se movió a enero y hay que ajustar el KPI…"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              autoFocus
            />
            <FieldDescription>Ayuda a quien aprueba a decidir.</FieldDescription>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={solicitar.isPending}>
              {solicitar.isPending ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SendIcon data-icon="inline-start" />
              )}
              Enviar solicitud
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DialogoRechazar({
  abierto,
  onCerrar,
  solicitud,
  texto,
}: {
  abierto: boolean;
  onCerrar: () => void;
  solicitud: SolicitudEdicion;
  texto: string;
}) {
  const resolver = useResolverEdicion();
  const [comentario, setComentario] = useState('');

  const rechazar = async (evento: FormEvent) => {
    evento.preventDefault();
    try {
      await resolver.mutateAsync({
        solicitud: solicitud.id,
        estado: 'rechazada',
        comentario: comentario.trim(),
      });
      setComentario('');
      onCerrar();
    } catch {
      // El aviso lo da la mutación con su toast.
    }
  };

  const quien = solicitud.solicitadoPorNombre || 'quien la pidió';
  return (
    <Dialog open={abierto} onOpenChange={(valor) => !valor && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Rechazar la solicitud de edición</DialogTitle>
          <DialogDescription className="text-pretty">
            «{texto}». {quien} verá en el objetivo que no fue aceptada, con tu comentario, y el
            objetivo sigue como está.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={rechazar} noValidate className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor={`comentario-edicion-${solicitud.id}`}>
              Comentario para {quien} (opcional)
            </FieldLabel>
            <Textarea
              id={`comentario-edicion-${solicitud.id}`}
              rows={3}
              maxLength={2000}
              placeholder="El objetivo se revisa en el cierre del mes…"
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={resolver.isPending}>
              {resolver.isPending ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <CircleXIcon data-icon="inline-start" />
              )}
              Rechazar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── La tarjeta de solicitudes de «Objetivos del equipo» ────────────────────

/**
 * Lo que espera respuesta, en un solo lugar: a quien aprueba, las solicitudes
 * por aprobar de toda la compañía; a quien pidió, las suyas (por aprobar,
 * aprobadas sin usar y las no aceptadas de los últimos 30 días). Cada una
 * lleva a la persona y al mes del objetivo, donde está la fila.
 */
export function TarjetaSolicitudesEdicion({
  onVer,
  puedeVer,
}: {
  onVer: (solicitud: SolicitudEdicionListado) => void;
  /** Si la persona del objetivo está en el listado de colaboradores de quien mira. */
  puedeVer: (solicitud: SolicitudEdicionListado) => boolean;
}) {
  const { data } = useSolicitudesEdicion();
  const porAprobar = data?.porAprobar ?? [];
  const mias = data?.mias ?? [];
  if (porAprobar.length === 0 && mias.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PencilLineIcon className="size-4 text-muted-foreground" />
          Solicitudes de edición
        </CardTitle>
        <CardDescription>
          Objetivos de meses ya congelados que alguien pidió editar. Si se aprueba, quien la pidió
          puede editarlo una vez.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {porAprobar.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Por aprobar ({porAprobar.length})</h3>
            <ul className="flex flex-col gap-2">
              {porAprobar.map((solicitud) => (
                <FilaSolicitud
                  key={solicitud.id}
                  solicitud={solicitud}
                  onVer={puedeVer(solicitud) ? () => onVer(solicitud) : undefined}
                  conRespuesta
                />
              ))}
            </ul>
          </section>
        )}
        {mias.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Tus solicitudes</h3>
            <ul className="flex flex-col gap-2">
              {mias.map((solicitud) => (
                <FilaSolicitud
                  key={solicitud.id}
                  solicitud={solicitud}
                  onVer={puedeVer(solicitud) ? () => onVer(solicitud) : undefined}
                />
              ))}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

function FilaSolicitud({
  solicitud,
  onVer,
  conRespuesta = false,
}: {
  solicitud: SolicitudEdicionListado;
  onVer?: () => void;
  /** Con los botones de aprobar y rechazar: es de quien tiene el permiso. */
  conRespuesta?: boolean;
}) {
  const resolver = useResolverEdicion();
  const [rechazando, setRechazando] = useState(false);
  const aprobada = solicitud.estado === 'aprobada';

  return (
    <li className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 text-sm">
        <p className="text-xs text-muted-foreground">
          {solicitud.colaboradorNombre} · {etiquetaMes(solicitud.periodo)} ·{' '}
          {Number(solicitud.peso)}%
        </p>
        <p className="font-medium text-pretty">{solicitud.objetivoTexto}</p>
        <div className="mt-1">
          <Etiqueta solicitud={solicitud} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Pedida el {fechaHora(solicitud.createdAt)}
          {solicitud.fechaResolucion && (
            <> · respondida el {fechaHora(solicitud.fechaResolucion)}</>
          )}
        </p>
        <Nota rotulo="Motivo" texto={solicitud.motivo} clase="text-muted-foreground" />
        <Nota
          rotulo="Comentario"
          texto={solicitud.comentarioResolucion}
          clase={
            solicitud.estado === 'rechazada'
              ? 'text-red-700 dark:text-red-300'
              : 'text-muted-foreground'
          }
        />
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        {conRespuesta && (
          <>
            <Button
              size="sm"
              variant="outline"
              className="border-emerald-500/50 text-emerald-700 dark:text-emerald-300"
              disabled={resolver.isPending}
              onClick={() => resolver.mutate({ solicitud: solicitud.id, estado: 'aprobada' })}
            >
              <CircleCheckIcon data-icon="inline-start" />
              Aprobar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-red-500/50 text-red-700 dark:text-red-300"
              disabled={resolver.isPending}
              onClick={() => setRechazando(true)}
            >
              <CircleXIcon data-icon="inline-start" />
              Rechazar
            </Button>
          </>
        )}
        {onVer && (
          <Button
            size="sm"
            variant={aprobada && !conRespuesta ? 'default' : 'ghost'}
            onClick={onVer}
          >
            {aprobada && !conRespuesta ? (
              <PencilIcon data-icon="inline-start" />
            ) : (
              <EyeIcon data-icon="inline-start" />
            )}
            {aprobada && !conRespuesta ? 'Editar' : 'Ver'}
          </Button>
        )}
      </div>
      {conRespuesta && (
        <DialogoRechazar
          abierto={rechazando}
          onCerrar={() => setRechazando(false)}
          solicitud={solicitud}
          texto={solicitud.objetivoTexto}
        />
      )}
    </li>
  );
}

// ── El historial aparte: cada solicitud, y el antes y el después ───────────

const CAMPOS: Array<{ campo: keyof CamposEditables; rotulo: string }> = [
  { campo: 'objetivo', rotulo: 'Objetivo' },
  { campo: 'kpi', rotulo: 'KPI' },
  { campo: 'peso', rotulo: 'Peso' },
  { campo: 'fuenteDatos', rotulo: 'Fuente' },
];

const valorLegible = (campo: keyof CamposEditables, valor: string) =>
  campo === 'peso' ? `${Number(valor)}%` : valor || '—';

/** Lo que cambió con la edición: solo los campos distintos, como estaban y como quedaron. */
function AntesYDespues({ antes, despues }: { antes: CamposEditables; despues: CamposEditables }) {
  const cambios = CAMPOS.filter(({ campo }) => antes[campo] !== despues[campo]);
  return (
    <dl className="mt-2 flex flex-col gap-1.5 rounded-md bg-muted/50 px-2.5 py-2 text-xs">
      {cambios.map(({ campo, rotulo }) => (
        <div key={campo} className="grid gap-0.5">
          <dt className="font-medium text-muted-foreground">{rotulo}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-1.5 text-pretty">
            <span className="text-muted-foreground line-through decoration-muted-foreground/60">
              {valorLegible(campo, antes[campo])}
            </span>
            <ArrowRightIcon className="size-3 shrink-0 self-center text-muted-foreground" />
            <span>{valorLegible(campo, despues[campo])}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Las solicitudes de edición del objetivo, de la más reciente a la más vieja:
 * quién la pidió y por qué, quién la aprobó o no, y, si se usó, qué cambió.
 */
export function HistorialEdiciones({ objetivo }: { objetivo: Objetivo }) {
  return (
    <ol className="flex flex-col gap-3">
      {objetivo.solicitudesEdicion.map((solicitud) => {
        const { icono: Icono, clase } = ESTILO[solicitud.estado];
        return (
          <li key={solicitud.id} className="flex gap-3">
            <span
              className={cn(
                'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border',
                clase,
              )}
              aria-hidden
            >
              <Icono className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="font-medium">{titular(solicitud)}</span>
                <time className="text-xs text-muted-foreground" dateTime={solicitud.createdAt}>
                  {fechaHora(
                    solicitud.fechaEdicion ?? solicitud.fechaResolucion ?? solicitud.createdAt,
                  )}
                </time>
              </p>
              <p className="text-xs text-muted-foreground">
                Pedida por {solicitud.solicitadoPorNombre || '—'} el{' '}
                {fechaHora(solicitud.createdAt)}
                {solicitud.resueltaPorNombre && solicitud.fechaResolucion && (
                  <>
                    {' · '}
                    {solicitud.estado === 'rechazada' ? 'no aceptada' : 'aprobada'} por{' '}
                    {solicitud.resueltaPorNombre} el {fechaHora(solicitud.fechaResolucion)}
                  </>
                )}
              </p>
              {solicitud.motivo && (
                <p className="mt-1.5 text-pretty whitespace-pre-line">
                  <span className="text-xs font-medium text-muted-foreground">Motivo: </span>
                  {solicitud.motivo}
                </p>
              )}
              {solicitud.comentarioResolucion && (
                <p className="mt-1.5 text-pretty whitespace-pre-line">
                  <span className="text-xs font-medium text-muted-foreground">Comentario: </span>
                  {solicitud.comentarioResolucion}
                </p>
              )}
              {solicitud.antes && solicitud.despues && (
                <AntesYDespues antes={solicitud.antes} despues={solicitud.despues} />
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
