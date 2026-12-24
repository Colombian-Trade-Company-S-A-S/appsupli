import { useState, type FormEvent, type ReactNode } from 'react';
import { HistoryIcon, InfoIcon, LockOpenIcon, TriangleAlertIcon } from 'lucide-react';
import { BarraProporcion } from '@/shared/components/layout';
import {
  Alert,
  AlertDescription,
  AlertTitle,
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
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Spinner,
  Textarea,
} from '@/shared/components/ui';
import { diaLegible, etiquetaMes } from '../../api';
import { fechaHora } from '../../flujo';
import { MINIMOS, planApi, usePlan, usePlanMutation, type Plan } from '../../plan';
import { ApoyosPlan } from './ApoyosPlan';
import { Comentarios, FocosPlan } from './FocosPlan';
import { CicloPlan, EstadoPlanBadge } from './PiezasPlan';

/** Una sección numerada del plan, como en el prototipo aprobado. */
function Seccion({
  numero,
  titulo,
  descripcion,
  children,
}: {
  numero?: number;
  titulo: string;
  descripcion?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="font-heading text-base font-medium">
          {numero !== undefined && <span className="text-muted-foreground">{numero} · </span>}
          {titulo}
        </h3>
        {descripcion && <p className="text-sm text-muted-foreground text-pretty">{descripcion}</p>}
      </div>
      {children}
    </section>
  );
}

/** Los riesgos que se ven: un texto corto que edita quien registra el plan. */
function Riesgos({ plan }: { plan: Plan }) {
  const [texto, setTexto] = useState(plan.riesgos);
  const guardar = usePlanMutation(
    plan.objetivo.id,
    () => planApi.riesgos(plan.objetivo.id, texto.trim()),
    'Riesgos guardados',
  );
  if (!plan.permisos.editar) {
    return (
      <p className="text-sm whitespace-pre-line text-pretty">
        {plan.riesgos || <span className="text-muted-foreground">Sin riesgos registrados.</span>}
      </p>
    );
  }
  const cambio = texto.trim() !== plan.riesgos;
  return (
    <div className="flex flex-col gap-2">
      <Field>
        <FieldLabel htmlFor={`riesgos-${plan.objetivo.id}`}>Riesgos que vemos</FieldLabel>
        <Textarea
          id={`riesgos-${plan.objetivo.id}`}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="Ej.: Si el proveedor no entrega a tiempo, las activaciones se corren"
        />
      </Field>
      {cambio && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setTexto(plan.riesgos)}>
            Descartar
          </Button>
          <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate(undefined)}>
            {guardar.isPending && <Spinner data-icon="inline-start" />}
            Guardar riesgos
          </Button>
        </div>
      )}
    </div>
  );
}

/** El cierre del mes: qué funcionó y qué ajustamos. Cerrado, lo reabre el líder con motivo. */
function Cierre({ plan }: { plan: Plan }) {
  const [funciono, setFunciono] = useState(plan.funciono);
  const [ajustes, setAjustes] = useState(plan.ajustes);
  const [reabriendo, setReabriendo] = useState(false);
  const [motivo, setMotivo] = useState('');
  const cerrar = usePlanMutation(
    plan.objetivo.id,
    () => planApi.cerrar(plan.objetivo.id, funciono.trim(), ajustes.trim()),
    'Plan cerrado',
  );
  const reabrir = usePlanMutation(
    plan.objetivo.id,
    () => planApi.reabrir(plan.objetivo.id, motivo.trim()),
    'Plan reabierto: el dueño ya puede ajustarlo',
  );

  if (plan.cerrado) {
    return (
      <div className="flex flex-col gap-3">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md bg-muted/50 px-3 py-2">
            <dt className="text-xs font-medium text-muted-foreground">Qué funcionó</dt>
            <dd className="text-sm whitespace-pre-line text-pretty">{plan.funciono}</dd>
          </div>
          <div className="rounded-md bg-muted/50 px-3 py-2">
            <dt className="text-xs font-medium text-muted-foreground">Qué ajustamos</dt>
            <dd className="text-sm whitespace-pre-line text-pretty">{plan.ajustes}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          Cerrado por {plan.cerradoPorNombre || 'el dueño'} el {fechaHora(plan.fechaCierre)}.
        </p>
        {plan.permisos.reabrir && (
          <div>
            <Button variant="outline" size="sm" onClick={() => setReabriendo(true)}>
              <LockOpenIcon data-icon="inline-start" />
              Reabrir el plan
            </Button>
          </div>
        )}
        <Dialog open={reabriendo} onOpenChange={setReabriendo}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Reabrir el plan</DialogTitle>
              <DialogDescription className="text-pretty">
                {plan.objetivo.colaboradorNombre} podrá ajustarlo y volver a cerrarlo. El motivo
                queda en el historial.
              </DialogDescription>
            </DialogHeader>
            <form
              className="flex flex-col gap-4"
              onSubmit={(evento: FormEvent) => {
                evento.preventDefault();
                if (motivo.trim().length >= MINIMOS.motivo) {
                  reabrir.mutate(undefined, { onSuccess: () => setReabriendo(false) });
                }
              }}
            >
              <Field>
                <FieldLabel htmlFor={`reabrir-${plan.objetivo.id}`}>Motivo</FieldLabel>
                <Textarea
                  id={`reabrir-${plan.objetivo.id}`}
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  rows={3}
                  maxLength={2000}
                />
                <FieldDescription>Mínimo {MINIMOS.motivo} caracteres.</FieldDescription>
              </Field>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setReabriendo(false)}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={motivo.trim().length < MINIMOS.motivo || reabrir.isPending}
                >
                  {reabrir.isPending && <Spinner data-icon="inline-start" />}
                  Reabrir
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  if (!plan.permisos.editar) {
    return (
      <p className="text-sm text-muted-foreground text-pretty">
        Todavía sin cierre. Lo hace {plan.editorNombre || 'el dueño'} cuando cada foco quede
        completado o no realizado, hasta el {diaLegible(plan.ciclo.cierre)}.
      </p>
    );
  }

  const cortos = funciono.trim().length < MINIMOS.cierre || ajustes.trim().length < MINIMOS.cierre;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(evento: FormEvent) => {
        evento.preventDefault();
        if (plan.permisos.cerrar && !cortos) cerrar.mutate(undefined);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`funciono-${plan.objetivo.id}`}>Qué funcionó</FieldLabel>
          <Textarea
            id={`funciono-${plan.objetivo.id}`}
            value={funciono}
            onChange={(e) => setFunciono(e.target.value)}
            rows={3}
            maxLength={2000}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`ajustes-${plan.objetivo.id}`}>Qué ajustamos</FieldLabel>
          <Textarea
            id={`ajustes-${plan.objetivo.id}`}
            value={ajustes}
            onChange={(e) => setAjustes(e.target.value)}
            rows={3}
            maxLength={2000}
          />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground text-pretty">
        {plan.permisos.cerrar
          ? `Mínimo ${MINIMOS.cierre} caracteres en cada uno. Cerrado, ya no se edita: si hace falta ajustarlo, tu líder lo reabre.`
          : plan.permisos.motivoNoCerrar}
      </p>
      <div className="flex justify-end">
        <Button type="submit" disabled={!plan.permisos.cerrar || cortos || cerrar.isPending}>
          {cerrar.isPending && <Spinner data-icon="inline-start" />}
          Cerrar el plan
        </Button>
      </div>
    </form>
  );
}

function Historial({ plan }: { plan: Plan }) {
  if (plan.historial.length === 0) return null;
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={
          <Button variant="ghost" size="sm" className="self-start">
            <HistoryIcon data-icon="inline-start" />
            Historial de cambios ({plan.historial.length})
          </Button>
        }
      />
      <CollapsibleContent>
        <ol className="mt-2 flex flex-col gap-2 border-l pl-4">
          {plan.historial.map((paso) => (
            <li key={paso.id} className="text-sm">
              <p className="text-xs text-muted-foreground">
                {fechaHora(paso.fecha)} · {paso.autorNombre}
              </p>
              <p className="text-pretty">
                <span className="font-medium">{paso.accionLabel}</span>
                {paso.detalle && `: ${paso.detalle}`}
              </p>
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Contenido({ plan }: { plan: Plan }) {
  const completados = plan.focos.filter((f) => f.estado === 'completado').length;
  const vencidos = plan.focos.filter((f) => f.vencido).length;
  const avisoDeQuienEdita =
    plan.disponible && !plan.permisos.editar && !plan.cerrado && plan.permisos.motivoNoEditar;

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <CicloPlan ciclo={plan.ciclo} />

      {!plan.disponible && (
        <Alert>
          <InfoIcon />
          <AlertTitle>El plan no está disponible</AlertTitle>
          <AlertDescription className="text-pretty">{plan.motivoNoDisponible}</AlertDescription>
        </Alert>
      )}
      {plan.disponible && plan.ciclo.registroVencido && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>El registro venció el {diaLegible(plan.ciclo.registro)}</AlertTitle>
          <AlertDescription className="text-pretty">
            Todo objetivo del mes debe tener su plan. Todavía se puede registrar.
          </AlertDescription>
        </Alert>
      )}
      {plan.disponible && plan.ciclo.cierreVencido && plan.focos.length > 0 && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>El cierre venció el {diaLegible(plan.ciclo.cierre)}</AlertTitle>
          <AlertDescription className="text-pretty">
            Cierra el plan con qué funcionó y qué ajustamos: es lo que lo da por terminado.
          </AlertDescription>
        </Alert>
      )}
      {avisoDeQuienEdita && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <InfoIcon className="mt-0.5 size-4 shrink-0" />
          <span className="text-pretty">{avisoDeQuienEdita}</span>
        </p>
      )}

      {plan.focos.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">
              {completados} de {plan.focos.length} focos completados
            </span>
            {vencidos > 0 && (
              <span className="text-red-700 dark:text-red-300">
                {vencidos} vencido{vencidos === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <BarraProporcion porcentaje={(completados / plan.focos.length) * 100} />
        </div>
      )}

      <Seccion
        numero={1}
        titulo="Focos"
        descripcion={`Hasta ${plan.maximoFocos}: el cómo del objetivo, no las tareas (esas siguen en Planner).`}
      >
        <FocosPlan plan={plan} />
      </Seccion>

      <Separator />

      <Seccion
        numero={2}
        titulo="Riesgos y apoyos"
        descripcion="Lo que puede impedir el objetivo y lo que se necesita de otras áreas."
      >
        <Riesgos key={plan.riesgos} plan={plan} />
        <ApoyosPlan plan={plan} />
      </Seccion>

      <Separator />

      <Seccion
        numero={3}
        titulo="Comentarios"
        descripcion="El líder revisa el plan y deja sus comentarios; el dueño puede responder."
      >
        {plan.comentarios.length === 0 && !plan.permisos.comentar ? (
          <p className="text-sm text-muted-foreground">Sin comentarios.</p>
        ) : (
          <Comentarios plan={plan} comentarios={plan.comentarios} />
        )}
      </Seccion>

      <Separator />

      <Seccion
        numero={4}
        titulo="Cierre del mes"
        descripcion={`Obligatorio para dar el plan por terminado, hasta el ${diaLegible(plan.ciclo.cierre)}.`}
      >
        <Cierre key={`${plan.cerrado}`} plan={plan} />
      </Seccion>

      <Historial plan={plan} />
    </div>
  );
}

/**
 * El plan de un objetivo, al lado de la tabla: la lista y los filtros siguen
 * ahí. Lo mismo para el dueño (que lo edita) y para su líder (que lo comenta);
 * lo que cada quien puede hacer lo dice el backend.
 */
export function PlanDelObjetivo({
  objetivo,
  onCerrar,
}: {
  objetivo: number | null;
  onCerrar: () => void;
}) {
  const { data: plan, isLoading } = usePlan(objetivo);
  return (
    <Sheet open={objetivo !== null} onOpenChange={(abierto) => !abierto && onCerrar()}>
      <SheetContent className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
        <SheetHeader className="border-b px-4 py-4 pr-12 sm:px-6">
          <SheetTitle className="flex flex-wrap items-center gap-2 text-lg">
            Plan del objetivo
            {plan && <EstadoPlanBadge estado={plan.estado} />}
          </SheetTitle>
          <SheetDescription className="text-pretty">
            {plan
              ? `${plan.objetivo.objetivo} · KPI: ${plan.objetivo.kpi} · ${Number(plan.objetivo.peso)}% · ${plan.objetivo.colaboradorNombre} · ${etiquetaMes(plan.objetivo.periodo)}`
              : 'Cargando el plan…'}
          </SheetDescription>
        </SheetHeader>
        {isLoading || !plan ? (
          <div className="flex flex-col gap-3 p-4 sm:p-6">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <Contenido plan={plan} />
        )}
      </SheetContent>
    </Sheet>
  );
}
