import { useState, type FormEvent } from 'react';
import {
  CalendarClockIcon,
  MessageSquareIcon,
  PencilIcon,
  PlusIcon,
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
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  InputFecha,
  Spinner,
  Textarea,
} from '@/shared/components/ui';
import { cn } from '@/shared/lib/utils';
import { diaLegible, etiquetaMes } from '../../api';
import { fechaHora } from '../../flujo';
import {
  ETIQUETA_FOCO,
  MINIMOS,
  planApi,
  usePlanMutation,
  type EstadoFoco,
  type Foco,
  type FocoPayload,
  type Plan,
} from '../../plan';
import { Selector } from '../Piezas';
import { Alerta, EstadoFocoBadge } from './PiezasPlan';

const ESTADOS = (Object.keys(ETIQUETA_FOCO) as EstadoFoco[]).map((estado) => ({
  value: estado,
  label: ETIQUETA_FOCO[estado],
}));

/** Cuántos caracteres faltan para el mínimo, dicho como lo lee la persona. */
function faltan(texto: string, minimo: number) {
  const resto = minimo - texto.trim().length;
  return resto > 0 ? `Faltan ${resto} caracteres.` : '';
}

/**
 * Agregar o editar un foco. La fecha se pone una vez (o al foco copiado sin
 * fecha); después se cambia con «Reprogramar», que pide el motivo.
 */
export function FormularioFoco({
  plan,
  foco,
  estadoInicial,
  onListo,
}: {
  plan: Plan;
  foco?: Foco;
  /** Con qué estado abre: «No realizado» cuando se eligió en la tarjeta y falta el motivo. */
  estadoInicial?: EstadoFoco;
  onListo: () => void;
}) {
  const objetivo = plan.objetivo.id;
  const [descripcion, setDescripcion] = useState(foco?.descripcion ?? '');
  const [responsable, setResponsable] = useState(
    String(foco?.responsable ?? plan.objetivo.colaborador),
  );
  const [fecha, setFecha] = useState(foco?.fecha ?? '');
  const [estado, setEstado] = useState<EstadoFoco>(estadoInicial ?? foco?.estado ?? 'no_iniciado');
  const [motivo, setMotivo] = useState(foco?.motivoNoRealizado ?? '');
  const guardar = usePlanMutation(
    objetivo,
    (payload: FocoPayload) =>
      foco ? planApi.editarFoco(foco.id, payload) : planApi.agregarFoco(objetivo, payload),
    foco ? 'Foco actualizado' : 'Foco agregado',
  );
  const conFecha = !!foco?.fecha;
  const corto = faltan(descripcion, MINIMOS.descripcion);
  const sinMotivo = estado === 'no_realizado' && !!faltan(motivo, MINIMOS.motivo);

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (corto || sinMotivo || (!conFecha && !fecha)) return;
    guardar.mutate(
      {
        descripcion: descripcion.trim(),
        responsable: Number(responsable),
        ...(conFecha ? {} : { fecha }),
        estado,
        motivoNoRealizado: estado === 'no_realizado' ? motivo.trim() : '',
      },
      { onSuccess: onListo },
    );
  };

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor={`foco-descripcion-${foco?.id ?? 'nuevo'}`}>
          Qué se logra y cómo
        </FieldLabel>
        <Textarea
          id={`foco-descripcion-${foco?.id ?? 'nuevo'}`}
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="Ej.: Cerrar 3 activaciones en PDV con inventario confirmado"
          aria-invalid={descripcion.length > 0 && !!corto}
        />
        <FieldDescription>
          Un foco es el cómo, no una tarea: las tareas siguen en Planner. Evita algo como «mejorar
          ventas». {descripcion.length > 0 && corto}
        </FieldDescription>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector
          id={`foco-responsable-${foco?.id ?? 'nuevo'}`}
          label="Responsable"
          placeholder="Elige quién responde"
          value={responsable}
          onChange={setResponsable}
          opciones={plan.responsables.map((p) => ({
            value: String(p.id),
            label: p.cargo ? `${p.nombre} · ${p.cargo}` : p.nombre,
          }))}
        />
        <Field>
          <FieldLabel htmlFor={`foco-fecha-${foco?.id ?? 'nuevo'}`}>Fecha compromiso</FieldLabel>
          <InputFecha
            id={`foco-fecha-${foco?.id ?? 'nuevo'}`}
            value={fecha}
            onChange={setFecha}
            min={plan.mesInicio}
            max={plan.mesFin}
            disabled={conFecha}
            required={!conFecha}
          />
          {conFecha && (
            <FieldDescription>Para cambiarla usa «Reprogramar»: pide el motivo.</FieldDescription>
          )}
        </Field>
      </div>
      <Selector
        id={`foco-estado-${foco?.id ?? 'nuevo'}`}
        label="Estado"
        placeholder="Elige el estado"
        value={estado}
        onChange={(valor) => setEstado(valor as EstadoFoco)}
        opciones={ESTADOS}
      />
      {estado === 'no_realizado' && (
        <Field>
          <FieldLabel htmlFor={`foco-motivo-${foco?.id ?? 'nuevo'}`}>
            Por qué no se realizó
          </FieldLabel>
          <Textarea
            id={`foco-motivo-${foco?.id ?? 'nuevo'}`}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={2}
            maxLength={2000}
            aria-invalid={motivo.length > 0 && sinMotivo}
          />
          <FieldDescription>
            No impide cerrar el plan. {motivo.length > 0 && faltan(motivo, MINIMOS.motivo)}
          </FieldDescription>
        </Field>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onListo}>
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={guardar.isPending || !!corto || sinMotivo || (!conFecha && !fecha)}
        >
          {guardar.isPending && <Spinner data-icon="inline-start" />}
          {foco ? 'Guardar foco' : 'Agregar foco'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Una fecha nueva con su motivo; la original se conserva. Si cae en el mes
 * siguiente, el foco pasa al plan de un objetivo de ese mes que se elige acá.
 */
function DialogoReprogramar({
  plan,
  foco,
  onCerrar,
}: {
  plan: Plan;
  foco: Foco;
  onCerrar: () => void;
}) {
  const [fecha, setFecha] = useState('');
  const [motivo, setMotivo] = useState('');
  const [destino, setDestino] = useState('');
  const reprogramar = usePlanMutation(
    plan.objetivo.id,
    () => planApi.reprogramar(foco.id, fecha, motivo.trim(), destino ? Number(destino) : undefined),
    'Foco reprogramado',
  );
  const alSiguiente = fecha >= plan.siguienteInicio;
  const destinos = plan.destinosSiguienteMes.filter((d) => d.disponible);
  const mesSiguiente = etiquetaMes(plan.siguienteInicio);
  const corto = faltan(motivo, MINIMOS.motivo);
  const listo = !!fecha && fecha !== foco.fecha && !corto && (!alSiguiente || !!destino);

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (listo) reprogramar.mutate(undefined, { onSuccess: onCerrar });
  };

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reprogramar el foco</DialogTitle>
          <DialogDescription className="text-pretty">
            {foco.descripcion}
            {foco.fechaOriginal && ` · fecha original: ${diaLegible(foco.fechaOriginal)}.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor={`reprogramar-fecha-${foco.id}`}>Fecha nueva</FieldLabel>
            <InputFecha
              id={`reprogramar-fecha-${foco.id}`}
              value={fecha}
              onChange={setFecha}
              min={plan.mesInicio}
              max={plan.siguienteFin}
              required
            />
            <FieldDescription>
              Dentro de {etiquetaMes(plan.mesInicio).toLowerCase()}, o en{' '}
              {mesSiguiente.toLowerCase()}: en ese caso el foco pasa al plan de un objetivo de ese
              mes.
            </FieldDescription>
          </Field>
          {alSiguiente &&
            (destinos.length > 0 ? (
              <Selector
                id={`reprogramar-destino-${foco.id}`}
                label={`Objetivo de ${mesSiguiente} al que pasa`}
                placeholder="Elige el objetivo"
                value={destino}
                onChange={setDestino}
                opciones={destinos.map((d) => ({
                  value: String(d.id),
                  label: `${d.objetivo} (${d.focos} de ${plan.maximoFocos} focos)`,
                }))}
              />
            ) : (
              <p className="text-sm text-pretty text-red-700 dark:text-red-300">
                Todavía no hay objetivos aceptados de {mesSiguiente} con espacio en su plan. Cuando
                los tengas, podrás pasar este foco; mientras tanto, elige una fecha de este mes.
              </p>
            ))}
          <Field>
            <FieldLabel htmlFor={`reprogramar-motivo-${foco.id}`}>Motivo del cambio</FieldLabel>
            <Textarea
              id={`reprogramar-motivo-${foco.id}`}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              rows={3}
              maxLength={2000}
              aria-invalid={motivo.length > 0 && !!corto}
            />
            <FieldDescription>
              Queda en el historial del plan. {motivo.length > 0 && corto}
            </FieldDescription>
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!listo || reprogramar.isPending}>
              {reprogramar.isPending && <Spinner data-icon="inline-start" />}
              Reprogramar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Los comentarios de un foco, y la caja para dejar uno. */
export function Comentarios({
  plan,
  foco,
  comentarios,
}: {
  plan: Plan;
  foco?: Foco;
  comentarios: Plan['comentarios'];
}) {
  const [texto, setTexto] = useState('');
  const comentar = usePlanMutation(
    plan.objetivo.id,
    () => planApi.comentar(plan.objetivo.id, texto.trim(), foco?.id),
    'Comentario guardado',
  );
  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (texto.trim()) comentar.mutate(undefined, { onSuccess: () => setTexto('') });
  };
  const id = `comentario-${plan.objetivo.id}-${foco?.id ?? 'plan'}`;

  return (
    <div className="flex flex-col gap-3">
      {comentarios.length > 0 && (
        <ul className="flex flex-col gap-2">
          {comentarios.map((comentario) => (
            <li key={comentario.id} className="rounded-md bg-muted/50 px-3 py-2 text-sm">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{comentario.autorNombre}</span> ·{' '}
                {fechaHora(comentario.fecha)}
              </p>
              <p className="whitespace-pre-line text-pretty">{comentario.texto}</p>
            </li>
          ))}
        </ul>
      )}
      {plan.permisos.comentar && (
        <form onSubmit={enviar} className="flex items-end gap-2">
          <Field className="min-w-0 flex-1">
            <FieldLabel htmlFor={id} className="sr-only">
              Comentario
            </FieldLabel>
            <Textarea
              id={id}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder={foco ? 'Comenta este foco' : 'Comenta el plan'}
            />
          </Field>
          <Button
            type="submit"
            size="icon"
            variant="outline"
            aria-label="Enviar comentario"
            disabled={!texto.trim() || comentar.isPending}
          >
            {comentar.isPending ? <Spinner /> : <SendIcon />}
          </Button>
        </form>
      )}
    </div>
  );
}

/** Un foco del plan: lo que se logra, quién, para cuándo, en qué va y su historia de fechas. */
function TarjetaFoco({ plan, foco, numero }: { plan: Plan; foco: Foco; numero: number }) {
  const [editando, setEditando] = useState(false);
  const [estadoInicial, setEstadoInicial] = useState<EstadoFoco | undefined>();
  const [reprogramando, setReprogramando] = useState(false);
  const [quitando, setQuitando] = useState(false);
  const [conComentarios, setConComentarios] = useState(foco.comentarios.length > 0);
  const edita = plan.permisos.editar;
  const cambiarEstado = usePlanMutation(
    plan.objetivo.id,
    (estado: EstadoFoco) => planApi.editarFoco(foco.id, { estado }),
    'Estado del foco actualizado',
  );
  const quitar = usePlanMutation(
    plan.objetivo.id,
    () => planApi.quitarFoco(foco.id),
    'Foco quitado',
  );
  const final = foco.estado === 'completado' || foco.estado === 'no_realizado';

  if (editando) {
    return (
      <li className="rounded-lg border p-4">
        <FormularioFoco
          plan={plan}
          foco={foco}
          estadoInicial={estadoInicial}
          onListo={() => {
            setEditando(false);
            setEstadoInicial(undefined);
          }}
        />
      </li>
    );
  }

  return (
    <li
      className={cn(
        'flex flex-col gap-3 rounded-lg border p-4',
        foco.vencido && 'border-red-500/40',
        foco.estado === 'completado' && 'bg-emerald-500/5',
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums"
        >
          {numero}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="font-medium text-pretty">
            <span className="sr-only">Foco {numero}: </span>
            {foco.descripcion}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <EstadoFocoBadge estado={foco.estado} />
            {foco.vencido && <Alerta>Vencido</Alerta>}
            <span>{foco.responsableNombre || 'Sin responsable'}</span>
            <span>
              {foco.fecha ? diaLegible(foco.fecha) : 'Sin fecha'}
              {foco.fechaOriginal &&
                foco.fecha &&
                foco.fechaOriginal !== foco.fecha &&
                ` · original: ${diaLegible(foco.fechaOriginal)}`}
            </span>
          </div>
          {foco.motivoNoRealizado && (
            <p className="text-xs text-pretty text-amber-800 dark:text-amber-200">
              <span className="font-medium">No se realizó:</span> {foco.motivoNoRealizado}
            </p>
          )}
          {foco.reprogramaciones.length > 0 && (
            <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
              {foco.reprogramaciones.map((cambio) => (
                <li key={`${cambio.fecha}-${cambio.fechaNueva}`} className="text-pretty">
                  <CalendarClockIcon className="mr-1 inline size-3" aria-hidden />
                  {cambio.fechaAnterior ? diaLegible(cambio.fechaAnterior) : 'Sin fecha'} →{' '}
                  {diaLegible(cambio.fechaNueva)}
                  {cambio.desde && ` (llegó de «${cambio.desde}»)`}: {cambio.motivo} ·{' '}
                  {cambio.autorNombre}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {edita && (
          <div className="w-44">
            <Selector
              id={`foco-estado-rapido-${foco.id}`}
              label="Estado"
              placeholder="Estado"
              value={foco.estado}
              disabled={cambiarEstado.isPending}
              onChange={(valor) => {
                // «No realizado» pide el motivo: se escribe en el formulario.
                if (valor === 'no_realizado') {
                  setEstadoInicial('no_realizado');
                  setEditando(true);
                } else if (valor && valor !== foco.estado)
                  cambiarEstado.mutate(valor as EstadoFoco);
              }}
              opciones={ESTADOS}
            />
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-1 self-end">
          {edita && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setEditando(true)}>
                <PencilIcon data-icon="inline-start" />
                {foco.fecha ? 'Editar' : 'Poner fecha'}
              </Button>
              {!final && foco.fecha && (
                <Button variant="ghost" size="sm" onClick={() => setReprogramando(true)}>
                  <CalendarClockIcon data-icon="inline-start" />
                  Reprogramar
                </Button>
              )}
              {plan.focos.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Quitar el foco ${numero}`}
                  onClick={() => setQuitando(true)}
                >
                  <Trash2Icon />
                </Button>
              )}
            </>
          )}
          {(plan.permisos.comentar || foco.comentarios.length > 0) && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={conComentarios}
              onClick={() => setConComentarios((v) => !v)}
            >
              <MessageSquareIcon data-icon="inline-start" />
              Comentarios{foco.comentarios.length > 0 && ` (${foco.comentarios.length})`}
            </Button>
          )}
        </div>
      </div>

      {conComentarios && <Comentarios plan={plan} foco={foco} comentarios={foco.comentarios} />}

      {reprogramando && (
        <DialogoReprogramar plan={plan} foco={foco} onCerrar={() => setReprogramando(false)} />
      )}

      <AlertDialog open={quitando} onOpenChange={setQuitando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar este foco?</AlertDialogTitle>
            <AlertDialogDescription className="text-pretty">
              «{foco.descripcion}». Queda en el historial del plan que se quitó.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => quitar.mutate(undefined)}>Quitar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

/** La lista de focos, con agregar uno y copiar los del mes anterior. */
export function FocosPlan({ plan }: { plan: Plan }) {
  const [agregando, setAgregando] = useState(false);
  const [desde, setDesde] = useState('');
  const copiar = usePlanMutation(
    plan.objetivo.id,
    () => planApi.copiar(plan.objetivo.id, Number(desde)),
    'Focos copiados: ponles fecha',
  );
  const edita = plan.permisos.editar;
  const cabe = plan.focos.length < plan.maximoFocos;

  return (
    <div className="flex flex-col gap-3">
      {plan.focos.length === 0 && !agregando && (
        <p className="text-sm text-muted-foreground text-pretty">
          {edita
            ? `Todavía no hay focos. Registra hasta ${plan.maximoFocos}: qué se va a lograr, quién responde y para cuándo.`
            : 'Todavía no hay focos registrados.'}
        </p>
      )}
      {plan.focos.length > 0 && (
        <ol className="flex flex-col gap-3">
          {plan.focos.map((foco, indice) => (
            <TarjetaFoco key={foco.id} plan={plan} foco={foco} numero={indice + 1} />
          ))}
        </ol>
      )}

      {edita && agregando && (
        <div className="rounded-lg border border-dashed p-4">
          <FormularioFoco plan={plan} onListo={() => setAgregando(false)} />
        </div>
      )}

      {edita && !agregando && (
        <div className="flex flex-wrap items-end gap-2">
          {cabe ? (
            <Button variant="outline" size="sm" onClick={() => setAgregando(true)}>
              <PlusIcon data-icon="inline-start" />
              Agregar foco
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              El plan ya tiene los {plan.maximoFocos} focos que admite.
            </p>
          )}
          {plan.focos.length === 0 && plan.paraCopiar.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-72 max-w-full">
                <Selector
                  id={`copiar-${plan.objetivo.id}`}
                  label="O copia los focos del mes anterior"
                  placeholder="Elige el plan"
                  value={desde}
                  onChange={setDesde}
                  opciones={plan.paraCopiar.map((p) => ({
                    value: String(p.objetivo),
                    label: `${p.objetivoTexto} (${p.focos.length} foco${p.focos.length === 1 ? '' : 's'})`,
                  }))}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={!desde || copiar.isPending}
                onClick={() => copiar.mutate(undefined)}
              >
                {copiar.isPending && <Spinner data-icon="inline-start" />}
                Copiar focos
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
