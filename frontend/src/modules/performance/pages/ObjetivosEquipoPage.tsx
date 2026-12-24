import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangleIcon,
  LockIcon,
  PlayIcon,
  PlusIcon,
  TargetIcon,
  UnlockIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Switch,
  Textarea,
  InputFecha,
} from '@/shared/components/ui';
import { Encabezado, EstadoTabla } from '@/shared/components/layout';
import { ConfirmarBorrado, EsqueletoPagina } from '@/shared/components/feedback';
import { ApiError } from '@/shared/api/http-client';
import {
  etiquetaMes,
  inicioDeMedicion,
  mesDe,
  mesTerminado,
  performanceApi,
  periodoPorDefecto,
  type Objetivo,
  type PesoIncompleto,
  type SolicitudEdicionListado,
} from '../api';
import {
  performanceKeys,
  useEliminarObjetivo,
  useHabilitarEdicion,
  useObjetivos,
  useOpcionesPerformance,
  useResumenPeriodo,
} from '../hooks';
import {
  AvisoCongelado,
  BannerPonderacion,
  EstadoDelMes,
  LeyendaSemaforo,
  Selector,
} from '../components/Piezas';
import { CargaExcel } from '../components/CargaExcel';
import { TarjetaSolicitudesEdicion } from '../components/EdicionConPermiso';
import { FormularioObjetivo } from '../components/FormularioObjetivo';
import { FormularioResultado } from '../components/FormularioResultado';
import { RevisionResultado } from '../components/RevisionResultado';
import { TablaObjetivos } from '../components/TablaObjetivos';
import { PlanDelObjetivo } from '../components/plan/PlanDelObjetivo';

/**
 * «Objetivos del equipo»: la pantalla del mockup aprobado.
 *
 * Se trabaja sobre una persona y un mes a la vez —así se define en la vida
 * real, persona por persona— y el banner del 100% manda: mientras no cierre,
 * el mes no se puede poner en medición.
 */
export default function ObjetivosEquipoPage() {
  const { data: opciones, isLoading: cargandoOpciones } = useOpcionesPerformance();
  const [colaboradorId, setColaboradorId] = useState('');
  const [verCompania, setVerCompania] = useState(false);
  const [periodo, setPeriodo] = useState('');
  const [editando, setEditando] = useState<Objetivo | undefined>();
  // Desde la tarjeta de solicitudes, la edición aprobada se abre cuando llegan
  // los objetivos de esa persona y ese mes.
  const [abrirEdicionDe, setAbrirEdicionDe] = useState<number | null>(null);
  const [porBorrar, setPorBorrar] = useState<Objetivo | null>(null);
  const [pendientes, setPendientes] = useState<PesoIncompleto | null>(null);
  const [cargando, setCargando] = useState<Objetivo | null>(null);
  const [revisandoId, setRevisandoId] = useState<number | null>(null);
  // El plan del objetivo que se está viendo: el líder lo revisa y lo comenta.
  const [planDe, setPlanDe] = useState<number | null>(null);
  const [excepcion, setExcepcion] = useState(false);
  const [hasta, setHasta] = useState('');
  const [motivo, setMotivo] = useState('');

  const periodos = opciones?.periodos ?? [];
  // Por defecto, solo las personas a cargo directo (y el CEO a sí mismo). Quien
  // ve toda la organización —People, el CEO— puede ampliar a la compañía; si
  // no tiene a nadie a cargo, arranca ahí.
  const aCargo = opciones?.equipo ?? [];
  const compania = opciones?.compania ?? [];
  const puedeVerCompania = compania.length > 0;
  const mostrarCompania = puedeVerCompania && (verCompania || aCargo.length === 0);
  const base = mostrarCompania ? compania : aCargo;
  // Asesores y promotores de sus líderes: el Trade Marketing Manager no les
  // define objetivos, pero aprueba su resultado, así que también los ve.
  const soloAprueba = (opciones?.apruebaResultados ?? []).filter(
    (persona) => !base.some((otra) => otra.id === persona.id),
  );
  const equipo = [...base, ...soloAprueba];
  const periodoElegido = periodo || periodoPorDefecto(periodos);
  // Sin el seleccionado explícito se trabaja sobre el primero del equipo.
  const colaborador = equipo.find((persona) => String(persona.id) === colaboradorId) ?? equipo[0];
  const apruebaSuResultado = soloAprueba.some((persona) => persona.id === colaborador?.id);
  // A quien no le define objetivos (el asesor de otro líder, o cualquiera de
  // la compañía si no es People) solo se le consulta y se le revisa.
  const soloRevision =
    !!colaborador &&
    !opciones?.capacidades.puedeDefinirACualquiera &&
    !aCargo.some((persona) => persona.id === colaborador.id);

  const { data: objetivos = [], isLoading } = useObjetivos({
    colaborador: colaborador?.id,
    periodo: periodoElegido ? mesDe(periodoElegido) : undefined,
  });
  const { data: resumen } = useResumenPeriodo(periodoElegido, colaborador?.id);
  const enRevision = objetivos.find((objetivo) => objetivo.id === revisandoId);
  const editandoActual =
    editando ??
    objetivos.find((objetivo) => objetivo.id === abrirEdicionDe && objetivo.puedeEditarConPermiso);
  // Con el mes congelado solo se edita con una edición aprobada, una vez.
  const conPermiso =
    !!editandoActual && !editandoActual.editable && editandoActual.puedeEditarConPermiso;
  const terminarEdicion = () => {
    setEditando(undefined);
    setAbrirEdicionDe(null);
  };
  // Al empezar a editar, el formulario queda a la vista: está arriba de la tabla.
  const idEditando = editandoActual?.id;
  useEffect(() => {
    if (idEditando) irA('formulario-objetivo');
  }, [idEditando]);
  const eliminar = useEliminarObjetivo();
  const habilitarEdicion = useHabilitarEdicion();
  const queryClient = useQueryClient();

  const activar = useMutation({
    mutationFn: () => performanceApi.activarPeriodo(mesDe(periodoElegido)),
    onSuccess: (datos) => {
      setPendientes(null);
      queryClient.invalidateQueries({ queryKey: performanceKeys.todo });
      toast.success(datos.mensaje);
    },
    onError: (error) => {
      const cuerpo = error instanceof ApiError ? (error.body as PesoIncompleto) : null;
      if (cuerpo?.error === 'PESO_INCOMPLETO') {
        setPendientes(cuerpo);
        return;
      }
      toast.error(error instanceof ApiError ? error.message : 'No se pudo activar el mes.');
    },
  });

  // A quién puede elegir en el selector: sus directos, la compañía si la ve y
  // los asesores que aprueba. Una solicitud de otra persona se responde igual
  // desde la tarjeta, solo que sin «Ver».
  const puedeVerSolicitud = (solicitud: SolicitudEdicionListado) =>
    [...aCargo, ...compania, ...(opciones?.apruebaResultados ?? [])].some(
      (persona) => persona.id === solicitud.colaborador,
    );
  const verSolicitud = (solicitud: SolicitudEdicionListado) => {
    const directo = aCargo.some((persona) => persona.id === solicitud.colaborador);
    const enCompania = compania.some((persona) => persona.id === solicitud.colaborador);
    if (!directo && enCompania) setVerCompania(true);
    setColaboradorId(String(solicitud.colaborador));
    setPeriodo(solicitud.periodo);
    setEditando(undefined);
    // Aprobada y suya: el formulario se abre apenas lleguen sus objetivos, y
    // la página sube a él. Mientras tanto, a la tabla, donde está la fila.
    setAbrirEdicionDe(solicitud.estado === 'aprobada' ? solicitud.objetivo : null);
    irA('tabla-objetivos');
  };

  if (cargandoOpciones || !opciones)
    return <EsqueletoPagina forma="lista" label="Abriendo Objetivos y KPIs…" />;

  if (equipo.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No tienes personas a cargo</CardTitle>
          <CardDescription>
            Los objetivos los define el jefe directo de cada persona. Si esto no es correcto, People
            puede ajustar la jerarquía desde el módulo de Valoración.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const ponderacion = resumen?.colaboradores.find((fila) => fila.colaborador === colaborador?.id);
  const estadoPeriodo = resumen?.estado ?? 'definicion';
  const enDefinicion = estadoPeriodo === 'definicion';
  const disponible = ponderacion?.pesoDisponible ?? 100;
  const completos = ponderacion?.objetivos ?? 0;
  // El mes se congela solo cuando empieza (A9). Lo dice el backend, que es
  // quien conoce la fecha y la excepción que haya autorizado People.
  // Al asesor de otro líder solo se le revisa el resultado: sus objetivos los
  // define su jefe directo.
  const editable = (resumen?.editable ?? true) && !soloRevision;
  // El cumplimiento se carga y se aprueba cuando el mes termina: los de
  // noviembre, desde el 1 de diciembre.
  const terminado = mesTerminado(periodoElegido);

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo="Registrar objetivos y KPIs"
        descripcion="Los objetivos los define el jefe. Cuando el mes termina, el colaborador registra su % de cumplimiento (0 a 100) con la evidencia y el jefe lo aprueba."
      >
        <EstadoDelMes estado={estadoPeriodo} label={resumen?.estadoLabel ?? 'En definición'} />
        {opciones.capacidades.puedeGestionarPeriodos && enDefinicion && (
          <Button onClick={() => activar.mutate()} disabled={activar.isPending}>
            <PlayIcon data-icon="inline-start" />
            Poner el mes en medición
          </Button>
        )}
      </Encabezado>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,20rem)_minmax(0,16rem)_1fr] lg:items-end">
        <div className="flex min-w-0 flex-col gap-2">
          <Selector
            id="eq-colaborador"
            label="Colaborador"
            placeholder="Selecciona a la persona"
            value={String(colaborador?.id ?? '')}
            onChange={(valor) => {
              setColaboradorId(valor);
              terminarEdicion();
            }}
            opciones={equipo.map((persona) => {
              const nombre = persona.cargo
                ? `${persona.nombre} — ${persona.cargo}`
                : persona.nombre;
              return {
                value: String(persona.id),
                label: soloAprueba.includes(persona) ? `${nombre} · apruebas su resultado` : nombre,
              };
            })}
          />
          {puedeVerCompania && aCargo.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Switch
                checked={verCompania}
                onCheckedChange={(valor) => {
                  setVerCompania(Boolean(valor));
                  setColaboradorId('');
                  terminarEdicion();
                }}
              />
              Ver toda la compañía
            </label>
          )}
        </div>
        <Selector
          id="eq-periodo"
          label="Periodo"
          placeholder="Selecciona el mes"
          value={periodoElegido}
          onChange={(valor) => {
            setPeriodo(valor);
            terminarEdicion();
          }}
          opciones={periodos.map((p) => ({
            value: p.periodo,
            label: `${etiquetaMes(p.periodo)} · ${p.estadoLabel}`,
          }))}
        />
        <p className="text-xs text-muted-foreground">
          {colaborador?.area && <>Área: {colaborador.area} · </>}
          {colaborador?.direccion && <>Dirección: {colaborador.direccion} · </>}
          Jefe: {colaborador?.jefe || '—'}
          {colaborador?.asesorOPromotor && colaborador.aprobador && (
            <> · Aprueba: {colaborador.aprobador}</>
          )}
          <br />
          {apruebaSuResultado
            ? 'Sus objetivos los define su jefe directo; tú apruebas el % que él registra.'
            : soloRevision
              ? 'Solo consulta: sus objetivos los define y aprueba su jefe directo.'
              : 'Al iniciar la medición, los objetivos del mes se congelan.'}
        </p>
      </div>

      <TarjetaSolicitudesEdicion puedeVer={puedeVerSolicitud} onVer={verSolicitud} />

      {pendientes && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>{pendientes.mensaje}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {pendientes.pendientes.map((fila) => (
                <li key={fila.colaborador}>{fila.mensaje}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <BannerPonderacion ponderacion={ponderacion} />

      <AvisoCongelado
        motivo={soloRevision ? '' : (resumen?.motivo ?? '')}
        edicionHabilitada={!soloRevision && !!resumen?.edicionHabilitada}
        edicionHasta={resumen?.edicionHasta}
      >
        {/* Solo People abre la edición, hasta un día; si hace falta, la amplía. */}
        {opciones.capacidades.puedeGestionarPeriodos && (
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setHasta(resumen?.edicionHasta ?? '');
                setMotivo('');
                setExcepcion(true);
              }}
            >
              <UnlockIcon />
              {resumen?.edicionHabilitada ? 'Ampliar plazo' : 'Habilitar edición'}
            </Button>
            {resumen?.edicionHabilitada && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  habilitarEdicion.mutate({ periodo: periodoElegido, habilitada: false })
                }
              >
                <LockIcon />
                Volver a congelar
              </Button>
            )}
          </div>
        )}
      </AvisoCongelado>

      {editable || conPermiso ? (
        <Card id="formulario-objetivo" className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PlusIcon className="size-4 text-muted-foreground" />
              {conPermiso
                ? 'Editar objetivo · edición aprobada'
                : editandoActual
                  ? 'Editar objetivo'
                  : 'Nuevo objetivo'}
            </CardTitle>
            <CardDescription>
              Todos los objetivos se miden igual: con el % de cumplimiento, de 0 a 100, que se
              registra con su evidencia y aprueba el jefe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {colaborador && (
              <FormularioObjetivo
                colaborador={colaborador}
                periodo={periodoElegido}
                disponible={disponible}
                objetivo={editandoActual}
                onListo={terminarEdicion}
                onCancelar={editandoActual ? terminarEdicion : undefined}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      {editable && (
        <CargaExcel colaborador={colaborador} periodo={periodoElegido} deshabilitado={!editable} />
      )}

      <Card id="tabla-objetivos" className="scroll-mt-20 py-0">
        <CardHeader className="pt-6">
          <CardTitle>Objetivos del mes — {colaborador?.nombre}</CardTitle>
          <CardDescription>
            {etiquetaMes(periodoElegido)} · {completos} de {opciones.maximoObjetivos} objetivos · El
            colaborador ve esta tabla en solo lectura.
            {periodoElegido && !terminado && (
              <> El cumplimiento se registra desde el {inicioDeMedicion(periodoElegido)}.</>
            )}
          </CardDescription>
        </CardHeader>
        <EstadoTabla
          cargando={isLoading}
          vacio={objetivos.length === 0}
          icono={<TargetIcon />}
          titulo="Esta persona no tiene objetivos este mes"
          descripcion="Agrega el primero con el formulario de arriba. Entre todos deben sumar 100%."
        >
          <TablaObjetivos
            objetivos={objetivos}
            soloLectura={soloRevision}
            onEditar={(objetivo) => {
              setAbrirEdicionDe(null);
              setEditando(objetivo);
            }}
            // Con el mes congelado: pedir editar, aprobar o rechazar y editar una vez.
            conEdicionConPermiso
            onEliminar={setPorBorrar}
            onCargar={setCargando}
            // El colaborador registra su %; el jefe lo revisa acá (ve lo
            // cargado, deja feedback, aprueba o devuelve) y también puede
            // registrarlo por él. Con asesores y promotores lo registra el
            // jefe y lo aprueba el Trade Marketing Manager: el backend dice
            // quién puede qué. Hasta que el mes termine no hay qué cargar.
            onRevisar={(objetivo) => setRevisandoId(objetivo.id)}
            puedeCargar={(objetivo) => terminado && objetivo.puedeCargar}
            onPlan={(objetivo) => setPlanDe(objetivo.id)}
          />
        </EstadoTabla>
        <div className="px-6 pb-6">
          <LeyendaSemaforo cortes={opciones.semaforo} />
        </div>
      </Card>

      <Dialog open={!!cargando} onOpenChange={(abierto) => !abierto && setCargando(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Registrar cumplimiento</DialogTitle>
            <DialogDescription>
              El % de cumplimiento del mes, de 0 a 100, con los soportes que lo respaldan.
            </DialogDescription>
          </DialogHeader>
          {cargando && (
            <FormularioResultado objetivo={cargando} onListo={() => setCargando(null)} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!enRevision} onOpenChange={(abierto) => !abierto && setRevisandoId(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Revisar resultado — {colaborador?.nombre}</DialogTitle>
            <DialogDescription>
              El % registrado y sus evidencias; si es una corrección, qué cambió desde que se
              devolvió. Verifica que la evidencia respalde el % antes de aprobarlo.
            </DialogDescription>
          </DialogHeader>
          {enRevision && (
            <RevisionResultado
              key={enRevision.id}
              objetivo={enRevision}
              onListo={() => setRevisandoId(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={excepcion} onOpenChange={setExcepcion}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Habilitar la edición de {etiquetaMes(periodoElegido)}</DialogTitle>
            <DialogDescription>
              Los objetivos de un mes se editan hasta el último día del mes anterior. People puede
              abrir la edición unos días más; al pasar la fecha se vuelve a congelar sola. Queda
              registrado quién la habilitó y cuándo.
            </DialogDescription>
          </DialogHeader>
          <Field className="min-w-0">
            <FieldLabel htmlFor="excepcion-hasta">Abierta hasta el</FieldLabel>
            <InputFecha
              id="excepcion-hasta"
              min={hoyLocal()}
              value={hasta}
              onChange={(valor) => setHasta(valor)}
            />
            <FieldDescription>
              Ese día incluido. Si hace falta más, se amplía después.
            </FieldDescription>
          </Field>
          <Field className="min-w-0">
            <FieldLabel htmlFor="excepcion-motivo">Motivo (opcional)</FieldLabel>
            <Textarea
              id="excepcion-motivo"
              rows={2}
              placeholder="Ampliación del plazo para cargar objetivos."
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setExcepcion(false)}>
              Cancelar
            </Button>
            <Button
              disabled={!hasta || hasta < hoyLocal() || habilitarEdicion.isPending}
              onClick={() =>
                habilitarEdicion.mutate(
                  { periodo: periodoElegido, habilitada: true, hasta, motivo },
                  { onSuccess: () => setExcepcion(false) },
                )
              }
            >
              Habilitar edición
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PlanDelObjetivo objetivo={planDe} onCerrar={() => setPlanDe(null)} />

      <ConfirmarBorrado
        abierto={!!porBorrar}
        onOpenChange={(abierto) => !abierto && setPorBorrar(null)}
        titulo="¿Eliminar este objetivo?"
        descripcion={`«${porBorrar?.objetivo}» dejará de contar en la ponderación de ${colaborador?.nombre}.`}
        onConfirmar={() => {
          if (porBorrar) eliminar.mutate(porBorrar.id);
          setPorBorrar(null);
        }}
      />
    </div>
  );
}

/** Lleva la página hasta una sección, sin animar si la persona pidió menos movimiento. */
function irA(id: string) {
  const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' });
}

/** Hoy como `AAAA-MM-DD`, con la fecha local (no UTC), para el campo de fecha. */
function hoyLocal() {
  const hoy = new Date();
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}`;
}
