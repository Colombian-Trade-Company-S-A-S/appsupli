import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeftIcon,
  CalculatorIcon,
  FilterXIcon,
  NetworkIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
  UsersIcon,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/shared/components/ui';
import { ConfirmarBorrado } from '@/shared/components/feedback';
import { EsqueletoPagina } from '@/shared/components/feedback';
import { valoracionApi, type Asignacion, type EstadoAsignacion } from '../api';
import {
  useAsignaciones,
  useCiclo,
  useOpciones,
  usePendientes,
  useValoracionMutation,
} from '../hooks';
import { CampoSelect, type OpcionSelect } from '../components/Filtros';
import { Encabezado, EstadoTabla, formatoFecha } from '../components/Piezas';
import { BarraAvance } from '../components/Semaforo';

const VARIANTE: Record<EstadoAsignacion, 'outline' | 'warning' | 'success'> = {
  pendiente: 'outline',
  en_progreso: 'warning',
  completada: 'success',
};

/** Valor del filtro para quien no tiene área o dirección en Odoo. */
const SIN = '__sin__';

type FiltrosAsignacion = { rol: string; area: string; direccion: string };
const SIN_FILTROS: FiltrosAsignacion = { rol: '', area: '', direccion: '' };

/** Si la asignación pasa los filtros: rol del evaluador, área y dirección del evaluado. */
function coincide(fila: Asignacion, filtros: FiltrosAsignacion) {
  const igual = (filtro: string, valor: string) =>
    !filtro || (filtro === SIN ? !valor : valor === filtro);
  return (
    (!filtros.rol || fila.evaluatorRole === filtros.rol) &&
    igual(filtros.area, fila.evaluateeArea) &&
    igual(filtros.direccion, fila.evaluateeDireccion)
  );
}

/** Las opciones de un filtro: lo que hay en el ciclo, en orden, y «Sin …» al final. */
function opcionesDe(valores: string[], etiquetaSin: string): OpcionSelect[] {
  const unicos = [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const opciones = unicos.map((valor) => ({ value: valor, label: valor }));
  return valores.some((valor) => !valor)
    ? [...opciones, { value: SIN, label: etiquetaSin }]
    : opciones;
}

/** Cargo y área del evaluado, bajo su nombre. */
function detalleEvaluado(fila: Asignacion) {
  return [fila.evaluateePosition || 'Sin cargo', fila.evaluateeArea].filter(Boolean).join(' · ');
}

/** Quién evalúa a quién dentro de un ciclo, y cómo va el seguimiento. */
export default function CicloDetallePage() {
  const { id } = useParams<{ id: string }>();
  const cicloId = Number(id);
  const { data: ciclo, isLoading: cargandoCiclo } = useCiclo(cicloId);
  const { data: asignaciones = [], isLoading } = useAsignaciones(cicloId);
  const { data: pendientes } = usePendientes(cicloId);

  const [dialogoAsignacion, setDialogoAsignacion] = useState(false);
  const [dialogoJerarquia, setDialogoJerarquia] = useState(false);
  const [porBorrar, setPorBorrar] = useState<Asignacion | null>(null);
  const [filtros, setFiltros] = useState<FiltrosAsignacion>(SIN_FILTROS);

  const hayFiltros = Object.values(filtros).some(Boolean);
  const filtradas = asignaciones.filter((fila) => coincide(fila, filtros));
  const pendientesFiltrados = (pendientes?.items ?? []).filter((fila) => coincide(fila, filtros));
  const conteo = (visibles: number, total: number) =>
    hayFiltros ? `${visibles} de ${total}` : String(total);

  const eliminar = useValoracionMutation(
    (idAsignacion: number) => valoracionApi.asignaciones.remove(idAsignacion),
    'Asignación eliminada',
  );
  const reabrir = useValoracionMutation(
    (idAsignacion: number) => valoracionApi.asignaciones.reabrir(idAsignacion),
    (data) => data.message,
  );
  const alternar = useValoracionMutation(
    (idAsignacion: number) => valoracionApi.asignaciones.toggleActiva(idAsignacion),
    'Asignación actualizada',
  );
  const consolidar = useValoracionMutation(
    () => valoracionApi.ciclos.consolidar(cicloId),
    (data) => data.message,
  );

  if (cargandoCiclo || !ciclo)
    return <EsqueletoPagina forma="detalle" label="Cargando el ciclo…" />;

  return (
    <div className="flex flex-col gap-6">
      <Encabezado
        titulo={ciclo.name}
        descripcion={`${ciclo.evaluationTypeLabel} · ${formatoFecha(ciclo.startDate)} → ${formatoFecha(
          ciclo.endDate,
        )} · ${ciclo.effectiveStatusLabel}`}
      >
        <Button variant="outline" render={<Link to="/inicio/valoracion/ciclos" />}>
          <ArrowLeftIcon data-icon="inline-start" />
          Ciclos
        </Button>
        <Button variant="outline" onClick={() => setDialogoJerarquia(true)}>
          <NetworkIcon data-icon="inline-start" />
          Generar por jerarquía
        </Button>
        <Button variant="outline" onClick={() => setDialogoAsignacion(true)}>
          <PlusIcon data-icon="inline-start" />
          Nueva asignación
        </Button>
        <Button disabled={consolidar.isPending} onClick={() => consolidar.mutate(undefined)}>
          {consolidar.isPending && <Spinner data-icon="inline-start" />}
          <CalculatorIcon data-icon="inline-start" />
          Consolidar resultados
        </Button>
      </Encabezado>

      <Card>
        <CardHeader>
          <CardTitle>Avance del ciclo</CardTitle>
          <CardDescription>
            {ciclo.progress.completed} de {ciclo.progress.total} evaluaciones respondidas.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <BarraAvance porcentaje={ciclo.progress.percentage} />
          <span className="text-xs tabular-nums text-muted-foreground">
            {ciclo.progress.percentage}% · faltan {ciclo.progress.pending}
          </span>
        </CardContent>
      </Card>

      {asignaciones.length > 0 && (
        <FiltrosAsignaciones
          asignaciones={asignaciones}
          filtradas={filtradas}
          filtros={filtros}
          onChange={setFiltros}
        />
      )}

      <Tabs defaultValue="asignaciones">
        <TabsList>
          <TabsTrigger value="asignaciones">
            Asignaciones ({conteo(filtradas.length, asignaciones.length)})
          </TabsTrigger>
          <TabsTrigger value="pendientes">
            Pendientes ({conteo(pendientesFiltrados.length, pendientes?.total ?? 0)})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="asignaciones">
          <Card className="py-0">
            <EstadoTabla
              cargando={isLoading}
              vacio={filtradas.length === 0}
              icono={<UsersIcon />}
              titulo={
                asignaciones.length === 0
                  ? 'Sin asignaciones'
                  : 'Ninguna asignación coincide con los filtros'
              }
              descripcion={
                asignaciones.length === 0
                  ? 'Crea los pares evaluador → evaluado, o genéralos desde el organigrama.'
                  : 'Cambia los filtros o límpialos para ver todas las asignaciones del ciclo.'
              }
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Evaluador</TableHead>
                    <TableHead>Evaluado</TableHead>
                    <TableHead>Rol</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Activa</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtradas.map((asignacion) => (
                    <TableRow key={asignacion.id}>
                      <TableCell className="font-medium">{asignacion.evaluatorName}</TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{asignacion.evaluateeName}</span>
                          <span className="text-xs text-muted-foreground">
                            {detalleEvaluado(asignacion)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {asignacion.evaluatorRoleLabel}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{asignacion.evaluationTypeLabel}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={VARIANTE[asignacion.status]}>
                          {asignacion.statusLabel}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Switch
                          checked={asignacion.isActive}
                          aria-label="Asignación activa"
                          onCheckedChange={() => alternar.mutate(asignacion.id)}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Reabrir"
                            title="Borra las respuestas y la deja lista para rehacerse"
                            disabled={asignacion.status === 'pendiente'}
                            onClick={() => reabrir.mutate(asignacion.id)}
                          >
                            <RotateCcwIcon />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Eliminar"
                            onClick={() => setPorBorrar(asignacion)}
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </EstadoTabla>
          </Card>
        </TabsContent>

        <TabsContent value="pendientes">
          <Card className="py-0">
            <EstadoTabla
              cargando={!pendientes}
              vacio={pendientesFiltrados.length === 0}
              icono={<UsersIcon />}
              titulo="Nadie tiene evaluaciones pendientes"
              descripcion={
                hayFiltros && (pendientes?.total ?? 0) > 0
                  ? 'Con estos filtros ya se enviaron todas; los pendientes son de otras personas.'
                  : 'Todas las asignaciones activas de este ciclo ya fueron enviadas.'
              }
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Evaluador</TableHead>
                    <TableHead>Correo</TableHead>
                    <TableHead>Evaluado</TableHead>
                    <TableHead>Rol</TableHead>
                    <TableHead>Respondidas</TableHead>
                    <TableHead>Estado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendientesFiltrados.map((fila) => (
                    <TableRow key={fila.id}>
                      <TableCell className="font-medium">{fila.evaluatorName}</TableCell>
                      <TableCell className="text-muted-foreground">{fila.evaluatorEmail}</TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{fila.evaluateeName}</span>
                          <span className="text-xs text-muted-foreground">
                            {detalleEvaluado(fila)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {fila.evaluatorRoleLabel}
                      </TableCell>
                      <TableCell className="tabular-nums">{fila.answered}</TableCell>
                      <TableCell>
                        <Badge variant={VARIANTE[fila.status]}>{fila.statusLabel}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </EstadoTabla>
          </Card>
        </TabsContent>
      </Tabs>

      <AsignacionDialog
        abierto={dialogoAsignacion}
        onOpenChange={setDialogoAsignacion}
        cicloId={cicloId}
        tipoCiclo={ciclo.evaluationType}
      />
      <JerarquiaDialog
        abierto={dialogoJerarquia}
        onOpenChange={setDialogoJerarquia}
        cicloId={cicloId}
      />

      <ConfirmarBorrado
        abierto={!!porBorrar}
        onOpenChange={(v) => !v && setPorBorrar(null)}
        titulo="¿Eliminar la asignación?"
        descripcion={`Se borrarán las respuestas de ${porBorrar?.evaluatorName} sobre ${porBorrar?.evaluateeName} y se recalculará el consolidado.`}
        onConfirmar={() => {
          if (porBorrar) eliminar.mutate(porBorrar.id);
          setPorBorrar(null);
        }}
      />
    </div>
  );
}

/**
 * Filtros de las dos pestañas: rol del evaluador (jefe inmediato, miembro del
 * equipo…) y área y dirección del evaluado. Las opciones salen de lo que hay en
 * el ciclo, y las áreas se acotan a la dirección elegida.
 */
function FiltrosAsignaciones({
  asignaciones,
  filtradas,
  filtros,
  onChange,
}: {
  asignaciones: Asignacion[];
  filtradas: Asignacion[];
  filtros: FiltrosAsignacion;
  onChange: (filtros: FiltrosAsignacion) => void;
}) {
  const roles = [...new Map(asignaciones.map((a) => [a.evaluatorRole, a.evaluatorRoleLabel]))]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));
  const direcciones = opcionesDe(
    asignaciones.map((a) => a.evaluateeDireccion),
    'Sin dirección',
  );
  const areas = opcionesDe(
    asignaciones
      .filter((a) => coincide(a, { ...SIN_FILTROS, direccion: filtros.direccion }))
      .map((a) => a.evaluateeArea),
    'Sin área',
  );

  const cambiarDireccion = (direccion: string) => {
    // Si el área elegida no está en la nueva dirección, se suelta.
    const sigue = asignaciones.some((a) =>
      coincide(a, { ...SIN_FILTROS, direccion, area: filtros.area }),
    );
    onChange({ ...filtros, direccion, area: sigue ? filtros.area : '' });
  };

  const hayFiltros = Object.values(filtros).some(Boolean);
  const activas = filtradas.filter((a) => a.isActive);
  const respondidas = activas.filter((a) => a.status === 'completada').length;

  return (
    <Card className="py-4">
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <CampoSelect
            id="asig-filtro-rol"
            label="Rol del evaluador"
            placeholder="Todos los roles"
            value={filtros.rol}
            onChange={(rol) => onChange({ ...filtros, rol })}
            opciones={roles}
          />
          <CampoSelect
            id="asig-filtro-direccion"
            label="Dirección"
            placeholder="Todas las direcciones"
            value={filtros.direccion}
            onChange={cambiarDireccion}
            opciones={direcciones}
          />
          <CampoSelect
            id="asig-filtro-area"
            label="Área"
            placeholder="Todas las áreas"
            value={filtros.area}
            onChange={(area) => onChange({ ...filtros, area })}
            opciones={areas}
          />
          <Button variant="ghost" onClick={() => onChange(SIN_FILTROS)} disabled={!hayFiltros}>
            <FilterXIcon data-icon="inline-start" />
            Limpiar
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Área y dirección son las del evaluado.
          {hayFiltros &&
            ` Con estos filtros: ${respondidas} de ${activas.length} evaluaciones respondidas${
              activas.length ? ` (${Math.round((respondidas * 100) / activas.length)}%)` : ''
            }.`}
        </p>
      </CardContent>
    </Card>
  );
}

function AsignacionDialog({
  abierto,
  onOpenChange,
  cicloId,
  tipoCiclo,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  cicloId: number;
  tipoCiclo: string;
}) {
  const { data: opciones } = useOpciones();
  const [datos, setDatos] = useState({
    evaluator: '',
    evaluatee: '',
    evaluatorRole: 'jefe',
    evaluationType: tipoCiclo === 'mixta' ? 'operativo' : tipoCiclo,
  });

  const crear = useValoracionMutation(
    () =>
      valoracionApi.asignaciones.create({
        cycle: cicloId,
        evaluator: Number(datos.evaluator),
        evaluatee: Number(datos.evaluatee),
        evaluatorRole: datos.evaluatorRole as Asignacion['evaluatorRole'],
        evaluationType: datos.evaluationType as Asignacion['evaluationType'],
      }),
    'Asignación creada',
  );

  const personas = (opciones?.people ?? []).map((p) => ({
    value: String(p.id),
    label: `${p.fullName}${p.position ? ` · ${p.position}` : ''}`,
  }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    crear.mutate(undefined, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nueva asignación</DialogTitle>
          <DialogDescription>
            Un par evaluador → evaluado. Nadie se evalúa a sí mismo salvo con rol Autoevaluación.
          </DialogDescription>
        </DialogHeader>

        <form id="asignacion-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <SelectorCampo
            id="asig-evaluador"
            label="Evaluador"
            value={datos.evaluator}
            onChange={(v) => setDatos({ ...datos, evaluator: v })}
            opciones={personas}
            placeholder="Elige quién califica"
          />
          <SelectorCampo
            id="asig-evaluado"
            label="Evaluado"
            value={datos.evaluatee}
            onChange={(v) => setDatos({ ...datos, evaluatee: v })}
            opciones={personas}
            placeholder="Elige a quién califican"
          />
          <SelectorCampo
            id="asig-rol"
            label="Rol del evaluador"
            value={datos.evaluatorRole}
            onChange={(v) => setDatos({ ...datos, evaluatorRole: v })}
            opciones={opciones?.evaluatorRoles ?? []}
            placeholder="Rol"
          />
          <SelectorCampo
            id="asig-tipo"
            label="Tipo de evaluación"
            value={datos.evaluationType}
            onChange={(v) => setDatos({ ...datos, evaluationType: v })}
            opciones={opciones?.evaluationTypes ?? []}
            placeholder="Tipo"
          />
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="asignacion-form"
            disabled={crear.isPending || !datos.evaluator || !datos.evaluatee}
          >
            {crear.isPending && <Spinner data-icon="inline-start" />}
            Crear
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function JerarquiaDialog({
  abierto,
  onOpenChange,
  cicloId,
}: {
  abierto: boolean;
  onOpenChange: (v: boolean) => void;
  cicloId: number;
}) {
  const { data: opciones } = useOpciones();
  const [areas, setAreas] = useState<number[]>([]);
  const [autoevaluacion, setAutoevaluacion] = useState(false);

  const generar = useValoracionMutation(
    () =>
      valoracionApi.ciclos.generarAsignaciones(cicloId, { areas, selfEvaluation: autoevaluacion }),
    (data) => data.message,
  );

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Generar asignaciones desde el organigrama</DialogTitle>
          <DialogDescription>
            Se leen los jefes directos: en un ciclo de liderazgo cada persona evalúa a su jefe; en
            uno operativo cada jefe evalúa a su gente; en uno mixto, ambas. No duplica lo que ya
            exista.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel>Áreas (si no eliges ninguna, se toman todas)</FieldLabel>
            <div className="grid max-h-64 gap-2 overflow-y-auto rounded-lg border border-border p-3 sm:grid-cols-2">
              {(opciones?.areas ?? []).map((area) => (
                <label key={area.value} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={areas.includes(area.value)}
                    onCheckedChange={(marcado) =>
                      setAreas((actual) =>
                        marcado ? [...actual, area.value] : actual.filter((a) => a !== area.value),
                      )
                    }
                  />
                  {area.label}
                </label>
              ))}
            </div>
          </Field>

          <Field orientation="horizontal">
            <Switch id="jer-auto" checked={autoevaluacion} onCheckedChange={setAutoevaluacion} />
            <FieldLabel htmlFor="jer-auto">Incluir autoevaluación</FieldLabel>
          </Field>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={generar.isPending}
            onClick={() => generar.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
          >
            {generar.isPending && <Spinner data-icon="inline-start" />}
            Generar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SelectorCampo({
  id,
  label,
  value,
  onChange,
  opciones,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  opciones: Array<{ value: string | number; label: string }>;
  placeholder: string;
}) {
  const items = opciones.map((o) => ({ value: String(o.value), label: o.label }));
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select items={items} value={value} onValueChange={(v) => onChange((v as string) ?? '')}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((opcion) => (
              <SelectItem key={opcion.value} value={opcion.value}>
                {opcion.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}
