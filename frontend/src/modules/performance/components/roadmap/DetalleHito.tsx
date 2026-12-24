import { useState, type FormEvent, type ReactNode } from 'react';
import {
  CalendarClockIcon,
  ChevronDownIcon,
  CircleSlashIcon,
  ClockAlertIcon,
  ExternalLinkIcon,
  LockIcon,
  PencilIcon,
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
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  InputFecha,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Spinner,
  Textarea,
} from '@/shared/components/ui';
import { formatoFechaHora } from '@/shared/lib/formato';
import { cn } from '@/shared/lib/utils';
import { Selector } from '../Piezas';
import {
  ETIQUETA_ESTADO_HITO,
  estaAbierto,
  fechaCorta,
  roadmapApi,
  useHito,
  useRoadmapMutation,
  type DetalleHito as Detalle,
  type EstadoHito,
  type Hito,
  type HitoResumen,
} from '../../roadmap';
import {
  Avance,
  COLOR_SEMAFORO,
  EstadoHitoBadge,
  ICONO_TIPO,
  SemaforoBadge,
} from './PiezasRoadmap';

const MINIMO_MOTIVO = 10;

const faltan = (valor: string, minimo: number) => {
  const largo = valor.trim().length;
  return largo < minimo ? `Faltan ${minimo - largo} caracteres.` : null;
};

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b px-4 py-5 sm:px-6">
      <h3 className="text-sm font-semibold">{titulo}</h3>
      {children}
    </section>
  );
}

function Aviso({
  icono,
  tono,
  children,
}: {
  icono: ReactNode;
  tono: 'rojo' | 'ambar' | 'neutro';
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg border px-3 py-2 text-sm text-pretty [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0',
        tono === 'rojo' && 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-200',
        tono === 'ambar' &&
          'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-100',
        tono === 'neutro' && 'border-border bg-muted text-muted-foreground',
      )}
    >
      {icono}
      <div>{children}</div>
    </div>
  );
}

/** Una ficha de hito que se puede abrir: en las dependencias y en los avisos. */
export function FichaHito({
  hito,
  onAbrir,
}: {
  hito: Pick<HitoResumen, 'id' | 'codigo' | 'nombre' | 'fecha' | 'semaforo'>;
  onAbrir?: (id: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onAbrir?.(hito.id)}
      className={cn(
        'flex min-w-0 max-w-full items-center gap-2 rounded-md border border-l-4 bg-card px-2 py-1 text-left text-xs hover:bg-muted',
        COLOR_SEMAFORO[hito.semaforo].borde,
      )}
    >
      <span className="font-semibold tabular-nums">{hito.codigo}</span>
      <span className="truncate">{hito.nombre}</span>
      <span className="shrink-0 text-muted-foreground">{fechaCorta(hito.fecha)}</span>
    </button>
  );
}

/**
 * Cambiar la fecha compromiso. Publicado, pide motivo y queda en la
 * trazabilidad. Avisa a quiénes se correrían en cascada si se corre hacia
 * adelante. Lo abre la ficha del hito o el arrastre en la línea de tiempo.
 */
export function DialogoReprogramar({
  hito,
  publicado,
  cascada,
  fechaInicial,
  onCerrar,
}: {
  hito: Pick<Hito, 'id' | 'codigo' | 'nombre' | 'fecha' | 'fechaOriginal'>;
  publicado: boolean;
  /** Los abiertos que dependen de él, en toda la cadena. */
  cascada: Array<Pick<Hito, 'id' | 'codigo'>>;
  fechaInicial?: string;
  onCerrar: () => void;
}) {
  const [fecha, setFecha] = useState(fechaInicial ?? '');
  const [motivo, setMotivo] = useState('');
  const reprogramar = useRoadmapMutation(
    () => roadmapApi.reprogramar(hito.id, fecha, motivo.trim()),
    (respuesta) =>
      respuesta.movidos?.length
        ? `Hito reprogramado. Se corrieron en cascada: ${respuesta.movidos.map((m) => m.codigo).join(', ')}`
        : 'Hito reprogramado',
  );
  const corto = publicado ? faltan(motivo, MINIMO_MOTIVO) : null;
  const adelante = !!fecha && fecha > hito.fecha;
  const listo = !!fecha && fecha !== hito.fecha && !corto;

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (listo) reprogramar.mutate(undefined, { onSuccess: onCerrar });
  };

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reprogramar {hito.codigo}</DialogTitle>
          <DialogDescription className="text-pretty">
            {hito.nombre} · hoy para el {fechaCorta(hito.fecha)}
            {publicado &&
              hito.fechaOriginal !== hito.fecha &&
              ` · fecha original: ${fechaCorta(hito.fechaOriginal)}`}
            .
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor={`reprogramar-hito-${hito.id}`}>Fecha compromiso nueva</FieldLabel>
            <InputFecha
              id={`reprogramar-hito-${hito.id}`}
              value={fecha}
              onChange={setFecha}
              required
            />
          </Field>
          {adelante && cascada.length > 0 && (
            <Aviso icono={<CalendarClockIcon />} tono="ambar">
              Se correrán también, los mismos días:{' '}
              <span className="font-medium">{cascada.map((h) => h.codigo).join(', ')}</span>. Sus
              dueños lo verán en la campana.
            </Aviso>
          )}
          {publicado ? (
            <Field>
              <FieldLabel htmlFor={`reprogramar-motivo-${hito.id}`}>
                Motivo (obligatorio)
              </FieldLabel>
              <Textarea
                id={`reprogramar-motivo-${hito.id}`}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Ej.: depende de la jerarquía de Odoo, cambió la prioridad del trimestre"
                aria-invalid={motivo.length > 0 && !!corto}
              />
              <FieldDescription>
                Queda en la trazabilidad con la fecha original. {motivo.length > 0 && corto}
              </FieldDescription>
            </Field>
          ) : (
            <p className="text-sm text-muted-foreground text-pretty">
              El gran objetivo sigue en borrador: la fecha cambia sin dejar rastro. Al publicarlo,
              cada cambio pedirá motivo.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={reprogramar.isPending || !listo}>
              {reprogramar.isPending && <Spinner data-icon="inline-start" />}
              Reprogramar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DialogoCancelar({ hito, onCerrar }: { hito: Detalle; onCerrar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const cancelar = useRoadmapMutation(
    () => roadmapApi.cancelar(hito.id, motivo.trim()),
    'Hito cancelado',
  );
  const corto = faltan(motivo, MINIMO_MOTIVO);
  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Cancelar {hito.codigo}</DialogTitle>
          <DialogDescription className="text-pretty">
            Un hito publicado no se borra: queda cancelado, en gris, con su motivo. Los que dependen
            de él ya no lo esperan.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(evento) => {
            evento.preventDefault();
            if (!corto) cancelar.mutate(undefined, { onSuccess: onCerrar });
          }}
          className="flex flex-col gap-4"
        >
          <Field>
            <FieldLabel htmlFor={`cancelar-motivo-${hito.id}`}>Motivo (obligatorio)</FieldLabel>
            <Textarea
              id={`cancelar-motivo-${hito.id}`}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              maxLength={2000}
              aria-invalid={motivo.length > 0 && !!corto}
            />
            <FieldDescription>{motivo.length > 0 && corto}</FieldDescription>
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Volver
            </Button>
            <Button type="submit" variant="destructive" disabled={cancelar.isPending || !!corto}>
              {cancelar.isPending && <Spinner data-icon="inline-start" />}
              Cancelar el hito
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ESTADOS_AVANCE: Array<Exclude<EstadoHito, 'cancelado'>> = [
  'no_iniciado',
  'en_curso',
  'completado',
];

/** El dueño cuenta cómo va: estado, % de avance, evidencia y un comentario si quiere. */
function FormularioAvance({ hito }: { hito: Detalle }) {
  const [estado, setEstado] = useState<Exclude<EstadoHito, 'cancelado'>>(
    hito.estado === 'cancelado' ? 'en_curso' : hito.estado,
  );
  const [avance, setAvance] = useState(String(hito.avance));
  const [evidencia, setEvidencia] = useState(hito.evidencia);
  const [comentario, setComentario] = useState('');
  const guardar = useRoadmapMutation(
    () =>
      roadmapApi.avance(hito.id, {
        estado,
        avance: estado === 'completado' ? 100 : Number(avance) || 0,
        evidencia: evidencia.trim(),
        comentario: comentario.trim() || undefined,
      }),
    estado === 'completado' ? 'Hito completado' : 'Avance actualizado',
  );
  const numero = Number(avance);
  const fueraDeRango = avance === '' || Number.isNaN(numero) || numero < 0 || numero > 100;
  const sinEvidencia = estado === 'completado' && !evidencia.trim();
  const contradiccion = estado === 'no_iniciado' && numero > 0;

  return (
    <form
      onSubmit={(evento) => {
        evento.preventDefault();
        if (!sinEvidencia && !contradiccion && (estado === 'completado' || !fueraDeRango)) {
          guardar.mutate(undefined, { onSuccess: () => setComentario('') });
        }
      }}
      className="flex flex-col gap-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector
          id={`avance-estado-${hito.id}`}
          label="Estado"
          placeholder="Elige el estado"
          value={estado}
          onChange={(valor) => {
            setEstado(valor as typeof estado);
            if (valor === 'completado') setAvance('100');
            if (valor === 'no_iniciado') setAvance('0');
          }}
          opciones={ESTADOS_AVANCE.map((e) => ({ value: e, label: ETIQUETA_ESTADO_HITO[e] }))}
        />
        <Field>
          <FieldLabel htmlFor={`avance-porcentaje-${hito.id}`}>% de avance</FieldLabel>
          <Input
            id={`avance-porcentaje-${hito.id}`}
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={estado === 'completado' ? '100' : avance}
            disabled={estado === 'completado'}
            onChange={(e) => setAvance(e.target.value)}
            aria-invalid={fueraDeRango || contradiccion}
          />
          {contradiccion && (
            <FieldDescription className="text-red-700 dark:text-red-300">
              Si ya tiene avance, está en curso.
            </FieldDescription>
          )}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`avance-evidencia-${hito.id}`}>
          Evidencia {estado === 'completado' ? '(obligatoria para completarlo)' : '(enlace)'}
        </FieldLabel>
        <Input
          id={`avance-evidencia-${hito.id}`}
          type="url"
          value={evidencia}
          onChange={(e) => setEvidencia(e.target.value)}
          placeholder="https://… el acta, el informe o el soporte"
          aria-invalid={sinEvidencia}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`avance-comentario-${hito.id}`}>Comentario (opcional)</FieldLabel>
        <Textarea
          id={`avance-comentario-${hito.id}`}
          rows={2}
          maxLength={2000}
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          placeholder="Qué pasó desde la última vez, qué viene"
        />
      </Field>
      <div>
        <Button
          type="submit"
          disabled={
            guardar.isPending ||
            sinEvidencia ||
            contradiccion ||
            (estado !== 'completado' && fueraDeRango)
          }
        >
          {guardar.isPending && <Spinner data-icon="inline-start" />}
          {estado === 'completado' && hito.estado !== 'completado'
            ? 'Completar el hito'
            : 'Guardar el avance'}
        </Button>
      </div>
    </form>
  );
}

function Comentarios({ hito }: { hito: Detalle }) {
  const [texto, setTexto] = useState('');
  const comentar = useRoadmapMutation(
    () => roadmapApi.comentar(hito.id, texto.trim()),
    'Comentario agregado',
  );
  return (
    <div className="flex flex-col gap-3">
      {hito.comentarios.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay comentarios.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {hito.comentarios.map((c) => (
            <li key={c.id} className="rounded-lg border bg-muted/40 px-3 py-2">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{c.autorNombre}</span> ·{' '}
                {formatoFechaHora(c.creado)}
              </p>
              <p className="mt-1 text-sm whitespace-pre-line text-pretty">{c.texto}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(evento) => {
          evento.preventDefault();
          if (texto.trim().length >= 2)
            comentar.mutate(undefined, { onSuccess: () => setTexto('') });
        }}
        className="flex flex-col gap-2"
      >
        <Textarea
          aria-label="Nuevo comentario"
          rows={2}
          maxLength={2000}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Deja un comentario o pide un cambio de fecha al líder"
        />
        <div>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={comentar.isPending || texto.trim().length < 2}
          >
            {comentar.isPending && <Spinner data-icon="inline-start" />}
            Comentar
          </Button>
        </div>
      </form>
    </div>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/**
 * La ficha del hito: cómo va, de quién depende y quién depende de él, sus
 * cambios de fecha, los comentarios y el historial. El dueño actualiza el
 * avance; el líder además lo edita, lo reprograma o lo cancela.
 */
export function DetalleHito({
  id,
  onCerrar,
  onAbrir,
  onEditar,
}: {
  id: number | null;
  onCerrar: () => void;
  /** Abrir otro hito (desde las dependencias). */
  onAbrir: (id: number) => void;
  onEditar: (hito: Detalle) => void;
}) {
  const { data: hito, isLoading } = useHito(id);
  const [dialogo, setDialogo] = useState<'reprogramar' | 'cancelar' | 'quitar' | null>(null);
  const quitar = useRoadmapMutation(() => roadmapApi.quitarHito(id as number), 'Hito quitado');
  const Icono = hito ? ICONO_TIPO[hito.tipo] : null;
  const abierto = hito ? estaAbierto(hito) : false;

  return (
    <Sheet open={id !== null} onOpenChange={(valor) => !valor && onCerrar()}>
      <SheetContent className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b px-4 py-4 pr-12 sm:px-6">
          <SheetTitle className="flex flex-wrap items-center gap-2 text-lg">
            {hito ? (
              <>
                {Icono && <Icono className="size-4 text-muted-foreground" aria-hidden />}
                <span className="tabular-nums">{hito.codigo}</span>
                <span className="text-pretty">{hito.nombre}</span>
              </>
            ) : (
              'Hito'
            )}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-2">
            {hito ? (
              <>
                <SemaforoBadge semaforo={hito.semaforo} />
                <EstadoHitoBadge estado={hito.estado} />
                <span>
                  {hito.tipoLabel} · {hito.objetivoNombre}
                </span>
              </>
            ) : (
              'Cargando el hito…'
            )}
          </SheetDescription>
        </SheetHeader>

        {isLoading || !hito ? (
          <div className="flex flex-col gap-3 p-4 sm:p-6">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <>
            {(hito.bloqueadoPorDetalle.length > 0 ||
              hito.sinActualizar ||
              hito.estado === 'cancelado' ||
              !hito.objetivoPublicado) && (
              <div className="flex flex-col gap-2 border-b px-4 py-4 sm:px-6">
                {!hito.objetivoPublicado && (
                  <Aviso icono={<LockIcon />} tono="neutro">
                    El gran objetivo sigue en borrador: solo lo ve quien lo edita.
                  </Aviso>
                )}
                {hito.bloqueadoPorDetalle.length > 0 && (
                  <Aviso icono={<ClockAlertIcon />} tono="rojo">
                    Bloqueado: espera a{' '}
                    {hito.bloqueadoPorDetalle.length === 1 ? 'un hito vencido' : 'hitos vencidos'}.
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      {hito.bloqueadoPorDetalle.map((h) => (
                        <FichaHito key={h.id} hito={h} onAbrir={onAbrir} />
                      ))}
                    </span>
                  </Aviso>
                )}
                {hito.sinActualizar && (
                  <Aviso icono={<ClockAlertIcon />} tono="ambar">
                    Sin actualizar desde el {formatoFechaHora(hito.actualizadoEn)}: su dueño debe
                    contar cómo va al menos cada dos semanas.
                  </Aviso>
                )}
                {hito.estado === 'cancelado' && (
                  <Aviso icono={<CircleSlashIcon />} tono="neutro">
                    Cancelado: {hito.motivoCancelacion}
                  </Aviso>
                )}
              </div>
            )}

            <Seccion titulo="Cómo va">
              <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
                <Dato etiqueta="Dueño">
                  {hito.duenoNombre}
                  {hito.duenoArea && (
                    <span className="text-muted-foreground"> · {hito.duenoArea}</span>
                  )}
                </Dato>
                <Dato etiqueta="Fecha compromiso">
                  <span className="font-medium">{fechaCorta(hito.fecha)}</span>
                  {hito.fechaOriginal !== hito.fecha && (
                    <span className="text-muted-foreground">
                      {' '}
                      · original: {fechaCorta(hito.fechaOriginal)} · reprogramado{' '}
                      {hito.reprogramaciones === 1 ? 'una vez' : `${hito.reprogramaciones} veces`}
                    </span>
                  )}
                </Dato>
                <Dato etiqueta="Avance">
                  <Avance porcentaje={hito.avance} className="max-w-60" />
                </Dato>
                <Dato etiqueta="Evidencia">
                  {hito.evidencia ? (
                    <a
                      href={hito.evidencia}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1 text-primary underline-offset-2 hover:underline"
                    >
                      <span className="truncate">{hito.evidencia}</span>
                      <ExternalLinkIcon className="size-3.5 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-muted-foreground">Sin evidencia</span>
                  )}
                </Dato>
                {hito.descripcion && (
                  <Dato etiqueta="Descripción">
                    <span className="whitespace-pre-line text-pretty">{hito.descripcion}</span>
                  </Dato>
                )}
              </dl>
              {hito.puedeEditar && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={() => onEditar(hito)}>
                    <PencilIcon data-icon="inline-start" />
                    Editar
                  </Button>
                  {abierto && (
                    <Button variant="outline" size="sm" onClick={() => setDialogo('reprogramar')}>
                      <CalendarClockIcon data-icon="inline-start" />
                      Reprogramar
                    </Button>
                  )}
                  {abierto && hito.objetivoPublicado && (
                    <Button variant="outline" size="sm" onClick={() => setDialogo('cancelar')}>
                      <CircleSlashIcon data-icon="inline-start" />
                      Cancelar
                    </Button>
                  )}
                  {!hito.objetivoPublicado && (
                    <Button variant="outline" size="sm" onClick={() => setDialogo('quitar')}>
                      <Trash2Icon data-icon="inline-start" />
                      Quitar
                    </Button>
                  )}
                </div>
              )}
            </Seccion>

            {hito.puedeActualizar && (
              <Seccion titulo={hito.esDueno ? 'Actualiza tu hito' : 'Actualizar el avance'}>
                <FormularioAvance key={`${hito.id}-${hito.actualizadoEn}`} hito={hito} />
              </Seccion>
            )}

            <Seccion titulo="Dependencias">
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground">Antes de este hito</p>
                {hito.antes.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {hito.antes.map((h) => (
                      <FichaHito key={h.id} hito={h} onAbrir={onAbrir} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Ninguno: puede arrancar sin esperar a otro hito.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground">
                  Después de este hito
                  {hito.despues.length > 0 &&
                    ` · ${hito.despues.length === 1 ? 'uno depende' : `${hito.despues.length} dependen`} de él`}
                </p>
                {hito.despues.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {hito.despues.map((h) => (
                      <FichaHito key={h.id} hito={h} onAbrir={onAbrir} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Ninguno.</p>
                )}
              </div>
            </Seccion>

            <Seccion titulo="Trazabilidad de fechas">
              {hito.reprogramacionesDetalle.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Sin reprogramaciones: la fecha original se mantiene.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {hito.reprogramacionesDetalle.map((r) => (
                    <li key={r.id} className="rounded-lg border px-3 py-2 text-sm">
                      <p>
                        <span className="text-muted-foreground">{fechaCorta(r.fechaAnterior)}</span>{' '}
                        → <span className="font-medium">{fechaCorta(r.fechaNueva)}</span>
                        {r.origenCodigo && (
                          <span className="text-muted-foreground">
                            {' '}
                            · en cascada por {r.origenCodigo}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-pretty">{r.motivo}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {r.autorNombre || 'El sistema'} · {formatoFechaHora(r.creado)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            <Seccion titulo="Comentarios">
              <Comentarios hito={hito} />
            </Seccion>

            <Collapsible className="px-4 py-5 sm:px-6">
              <CollapsibleTrigger className="group flex w-full items-center justify-between text-sm font-semibold">
                Historial ({hito.historial.length})
                <ChevronDownIcon className="size-4 transition-transform group-data-panel-open:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-3 flex flex-col gap-2">
                  {hito.historial.map((h) => (
                    <li key={h.id} className="text-sm">
                      <p>
                        <span className="font-medium">{h.accionLabel}</span>
                        {h.detalle && <span className="text-pretty"> · {h.detalle}</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {h.autorNombre} · {formatoFechaHora(h.creado)}
                      </p>
                    </li>
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>

            {dialogo === 'reprogramar' && (
              <DialogoReprogramar
                hito={hito}
                publicado={hito.objetivoPublicado}
                cascada={hito.despues.filter(estaAbierto)}
                onCerrar={() => setDialogo(null)}
              />
            )}
            {dialogo === 'cancelar' && (
              <DialogoCancelar hito={hito} onCerrar={() => setDialogo(null)} />
            )}
            <AlertDialog
              open={dialogo === 'quitar'}
              onOpenChange={(valor) => !valor && setDialogo(null)}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>¿Quitar {hito.codigo}?</AlertDialogTitle>
                  <AlertDialogDescription className="text-pretty">
                    «{hito.nombre}». El gran objetivo sigue en borrador, así que se borra del todo.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Volver</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => quitar.mutate(undefined, { onSuccess: onCerrar })}
                  >
                    Quitar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
