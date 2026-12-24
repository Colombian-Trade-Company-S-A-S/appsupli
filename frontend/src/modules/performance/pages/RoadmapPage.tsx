import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarRangeIcon,
  FilterXIcon,
  ListIcon,
  MapIcon,
  PlusIcon,
  SearchIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  Field,
  FieldLabel,
  Input,
  Skeleton,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from '@/shared/components/ui';
import { Encabezado, Kpi } from '@/shared/components/layout';
import { useOpcionesPerformance } from '../hooks';
import { Selector } from '../components/Piezas';
import {
  ETIQUETA_HORIZONTE,
  ETIQUETA_SEMAFORO,
  cascadaDe,
  estaAbierto,
  fechaCorta,
  mesDe,
  mismoDiaEn,
  useOpcionesRoadmap,
  useRoadmap,
  type DetalleHito as Detalle,
  type GranObjetivo,
  type Hito,
  type Horizonte,
  type Semaforo,
} from '../roadmap';
import { DetalleHito, DialogoReprogramar } from '../components/roadmap/DetalleHito';
import { FormularioHito, FormularioObjetivo } from '../components/roadmap/FormulariosRoadmap';
import { LineaDeTiempo, type FilaLinea } from '../components/roadmap/LineaDeTiempo';
import { TarjetaObjetivo, lugarDe } from '../components/roadmap/ListaRoadmap';
import {
  Avance,
  HorizonteBadge,
  LeyendaSemaforo,
  ORDEN_SEMAFORO,
} from '../components/roadmap/PiezasRoadmap';

type Vista = 'lista' | 'linea';
type Agrupar = 'objetivo' | 'lugar';
type Foco = 'todos' | 'rojo' | 'amarillo' | 'bloqueados' | 'sin_actualizar' | 'reprogramados';

const TODOS = 'todos';

const FOCOS: Record<Foco, (hito: Hito) => boolean> = {
  todos: () => true,
  rojo: (h) => h.semaforo === 'rojo',
  amarillo: (h) => h.semaforo === 'amarillo',
  bloqueados: (h) => h.bloqueadoPor.length > 0,
  sin_actualizar: (h) => h.sinActualizar,
  reprogramados: (h) => h.reprogramaciones > 0,
};

const ORDEN_HORIZONTE: Record<Horizonte, number> = { largo: 0, mediano: 1, corto: 2 };

/**
 * Los grandes objetivos en el orden en que se leen: cada uno de largo plazo y
 * debajo los que le aportan, y así hacia abajo. Los que aportan a uno que no
 * se ve (o a ninguno) arrancan su propia rama.
 */
function enArbol(objetivos: GranObjetivo[]): GranObjetivo[] {
  const ids = new Set(objetivos.map((o) => o.id));
  const hijos = new Map<number, GranObjetivo[]>();
  const raices: GranObjetivo[] = [];
  for (const objetivo of objetivos) {
    if (objetivo.aportaA && ids.has(objetivo.aportaA)) {
      hijos.set(objetivo.aportaA, [...(hijos.get(objetivo.aportaA) ?? []), objetivo]);
    } else raices.push(objetivo);
  }
  const ordenar = (lista: GranObjetivo[]) =>
    [...lista].sort(
      (a, b) =>
        ORDEN_HORIZONTE[a.horizonte] - ORDEN_HORIZONTE[b.horizonte] ||
        a.nombre.localeCompare(b.nombre, 'es'),
    );
  const orden: GranObjetivo[] = [];
  const visitar = (objetivo: GranObjetivo) => {
    orden.push(objetivo);
    ordenar(hijos.get(objetivo.id) ?? []).forEach(visitar);
  };
  ordenar(raices).forEach(visitar);
  return orden;
}

/**
 * Roadmap: hacia dónde va la compañía. Los grandes objetivos de corto, mediano
 * y largo plazo de cada dirección y área, con los hitos que los sostienen, en
 * lista (para leer y actualizar) o en la línea de tiempo (para ver el año).
 *
 * El semáforo de hitos lo calcula el sistema. El líder crea, publica,
 * reprograma (también arrastrando en la línea de tiempo) y cancela; el dueño
 * de cada hito cuenta cómo va.
 */
export default function RoadmapPage() {
  const [params, setParams] = useSearchParams();
  const { data: capacidades } = useOpcionesPerformance();
  const habilitado = !!capacidades?.capacidades.veRoadmap;
  const { data, isLoading } = useRoadmap(habilitado);
  const { data: opciones } = useOpcionesRoadmap(habilitado);

  const [vista, setVista] = useState<Vista>('lista');
  const [agrupar, setAgrupar] = useState<Agrupar>('objetivo');
  const [foco, setFoco] = useState<Foco>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [horizonte, setHorizonte] = useState(TODOS);
  const [lugar, setLugar] = useState(TODOS);
  const [dueno, setDueno] = useState(TODOS);
  const [semaforo, setSemaforo] = useState(TODOS);
  const mios = params.get('mios') === '1';
  const abierto = Number(params.get('hito')) || null;

  const [formularioObjetivo, setFormularioObjetivo] = useState<GranObjetivo | 'nuevo' | null>(null);
  const [formularioHito, setFormularioHito] = useState<{
    objetivo: GranObjetivo;
    hito: Hito | null;
  } | null>(null);
  const [soltado, setSoltado] = useState<{ hito: Hito; fecha: string } | null>(null);

  const cambiarParam = (clave: string, valor: string | null) =>
    setParams(
      (actual) => {
        const siguiente = new URLSearchParams(actual);
        if (valor) siguiente.set(clave, valor);
        else siguiente.delete(clave);
        return siguiente;
      },
      { replace: true },
    );
  const abrir = (id: number | null) => cambiarParam('hito', id ? String(id) : null);

  const objetivos = useMemo(() => enArbol(data?.objetivos ?? []), [data]);
  const todos = useMemo(
    () => objetivos.flatMap((o) => o.hitos.map((h) => ({ ...h, objetivoNombre: o.nombre }))),
    [objetivos],
  );
  const porId = useMemo(() => new Map(todos.map((h) => [h.id, h])), [todos]);

  const lugares = useMemo(
    () =>
      [...new Set(objetivos.map(lugarDe).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [objetivos],
  );
  const duenos = useMemo(
    () =>
      [...new Map(todos.map((h) => [h.dueno, h.duenoNombre]))]
        .sort((a, b) => a[1].localeCompare(b[1], 'es'))
        .map(([value, label]) => ({ value: String(value), label })),
    [todos],
  );

  const filtraHitos =
    foco !== 'todos' || !!busqueda.trim() || dueno !== TODOS || semaforo !== TODOS || mios;
  const texto = busqueda.trim().toLowerCase();
  const pasa = (hito: Hito, objetivo: GranObjetivo) =>
    FOCOS[foco](hito) &&
    (dueno === TODOS || String(hito.dueno) === dueno) &&
    (semaforo === TODOS || hito.semaforo === semaforo) &&
    (!mios || hito.esDueno) &&
    (!texto ||
      `${hito.codigo} ${hito.nombre} ${hito.duenoNombre} ${objetivo.nombre}`
        .toLowerCase()
        .includes(texto));

  const visibles = objetivos
    .filter(
      (o) =>
        (horizonte === TODOS || o.horizonte === horizonte) &&
        (lugar === TODOS || lugarDe(o) === lugar),
    )
    .map((objetivo) => ({ objetivo, hitos: objetivo.hitos.filter((h) => pasa(h, objetivo)) }))
    .filter(({ hitos }) => !filtraHitos || hitos.length > 0);

  // Las cifras de arriba miran todo el roadmap que se ve, no solo lo filtrado.
  const vigentes = todos.filter((h) => h.estado !== 'cancelado');
  const avanceMedio = vigentes.length
    ? Math.round(vigentes.reduce((suma, h) => suma + h.avance, 0) / vigentes.length)
    : 0;
  const cuenta = (filtro: (h: Hito) => boolean) => todos.filter(filtro).length;
  const enTiempo = vigentes.length
    ? Math.round(
        (vigentes.filter((h) => h.semaforo === 'verde' || h.semaforo === 'morado').length * 100) /
          vigentes.length,
      )
    : 0;
  const proximo = todos
    .filter((h) => estaAbierto(h) && h.diasParaVencer >= 0)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
  const vencidos = todos.filter((h) => h.semaforo === 'rojo');
  const frenados = todos.filter((h) => h.bloqueadoPor.length > 0);

  const tarjetas: Array<{ clave: Foco; label: string; valor: number | string; hint: string }> = [
    {
      clave: 'rojo',
      label: 'Vencidos',
      valor: vencidos.length,
      hint: 'pasó la fecha sin completarse',
    },
    {
      clave: 'amarillo',
      label: 'En riesgo',
      valor: cuenta(FOCOS.amarillo),
      hint: `vencen en ${data?.diasEnRiesgo ?? 7} días o se reprogramaron`,
    },
    {
      clave: 'bloqueados',
      label: 'Bloqueados',
      valor: frenados.length,
      hint: 'esperan a uno vencido',
    },
    {
      clave: 'sin_actualizar',
      label: 'Sin actualizar',
      valor: cuenta(FOCOS.sin_actualizar),
      hint: `más de ${data?.diasSinActualizar ?? 14} días sin noticias`,
    },
    {
      clave: 'reprogramados',
      label: 'Reprogramados',
      valor: cuenta(FOCOS.reprogramados),
      hint: 'cambiaron su fecha compromiso',
    },
  ];

  const limpiar = () => {
    setFoco('todos');
    setBusqueda('');
    setHorizonte(TODOS);
    setLugar(TODOS);
    setDueno(TODOS);
    setSemaforo(TODOS);
    cambiarParam('mios', null);
  };
  const hayFiltros = filtraHitos || horizonte !== TODOS || lugar !== TODOS;

  const editarDesdeFicha = (detalle: Detalle) => {
    const objetivo = objetivos.find((o) => o.id === detalle.objetivo);
    const hito = porId.get(detalle.id);
    if (objetivo && hito) setFormularioHito({ objetivo, hito });
  };

  const soltar = (id: number, mes: string) => {
    const hito = porId.get(id);
    if (!hito || !hito.puedeEditar || !estaAbierto(hito) || mesDe(hito.fecha) === mes) return;
    setSoltado({ hito, fecha: mismoDiaEn(hito.fecha, mes) });
  };

  const cabezaObjetivo = (objetivo: GranObjetivo) => (
    <div className="flex flex-col gap-1.5">
      <span className="line-clamp-3 text-sm font-medium text-pretty">{objetivo.nombre}</span>
      <span className="flex flex-wrap items-center gap-1.5">
        <HorizonteBadge horizonte={objetivo.horizonte} />
        {objetivo.estado === 'borrador' && (
          <span className="text-xs text-muted-foreground">Borrador</span>
        )}
      </span>
      <span className="truncate text-xs text-muted-foreground">{lugarDe(objetivo)}</span>
      <Avance porcentaje={objetivo.avance} />
    </div>
  );

  const filasLinea: FilaLinea[] =
    agrupar === 'objetivo'
      ? visibles.map(({ objetivo, hitos }) => ({
          clave: `o-${objetivo.id}`,
          cabeza: cabezaObjetivo(objetivo),
          hitos,
        }))
      : [...new Set(visibles.map(({ objetivo }) => lugarDe(objetivo) || 'Sin dirección ni área'))]
          .sort((a, b) => a.localeCompare(b, 'es'))
          .map((nombre) => {
            const delLugar = visibles.filter(
              ({ objetivo }) => (lugarDe(objetivo) || 'Sin dirección ni área') === nombre,
            );
            const hitos = delLugar.flatMap(({ hitos: h }) => h);
            const vivos = hitos.filter((h) => h.estado !== 'cancelado');
            return {
              clave: `l-${nombre}`,
              cabeza: (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-pretty">{nombre}</span>
                  <span className="text-xs text-muted-foreground">
                    {delLugar.length === 1
                      ? 'Un gran objetivo'
                      : `${delLugar.length} grandes objetivos`}
                  </span>
                  <Avance
                    porcentaje={
                      vivos.length
                        ? Math.round(vivos.reduce((s, h) => s + h.avance, 0) / vivos.length)
                        : 0
                    }
                  />
                </div>
              ),
              hitos,
            };
          });

  // Lo que se detiene si un vencido no se mueve: el primer aviso del roadmap.
  const afectados = [
    ...new Set(
      frenados.map((h) => objetivos.find((o) => o.id === h.objetivo)?.nombre).filter(Boolean),
    ),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Encabezado
        titulo="Roadmap"
        descripcion="Hacia dónde vamos: los grandes objetivos de corto, mediano y largo plazo y los hitos, entregas y lanzamientos que los sostienen, con dueño y fecha."
      >
        {data?.puedeCrear && opciones && (
          <Button onClick={() => setFormularioObjetivo('nuevo')}>
            <PlusIcon data-icon="inline-start" />
            Nuevo gran objetivo
          </Button>
        )}
      </Encabezado>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          label="Avance medio"
          value={`${avanceMedio}%`}
          hint={`${enTiempo}% de los hitos en tiempo o completados`}
          cargando={isLoading}
        />
        {tarjetas.map((tarjeta) => (
          <button
            key={tarjeta.clave}
            type="button"
            className="text-left"
            onClick={() => setFoco(foco === tarjeta.clave ? 'todos' : tarjeta.clave)}
            aria-pressed={foco === tarjeta.clave}
          >
            <Kpi
              label={tarjeta.label}
              value={tarjeta.valor}
              hint={tarjeta.hint}
              cargando={isLoading}
              className={foco === tarjeta.clave ? 'ring-2 ring-primary' : undefined}
            />
          </button>
        ))}
      </div>

      {vencidos.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-900 dark:text-red-100">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <div className="flex flex-col gap-1 text-pretty">
            <span className="font-medium">
              {vencidos.map((h) => h.codigo).join(', ')}{' '}
              {vencidos.length === 1 ? 'está vencido' : 'están vencidos'}
              {frenados.length > 0 &&
                `: ${frenados.length === 1 ? 'bloquea un hito' : `bloquean ${frenados.length} hitos`} que dependen de ${vencidos.length === 1 ? 'él' : 'ellos'}`}
              .
            </span>
            {frenados.length > 0 && (
              <span>
                Esperan: {frenados.map((h) => h.codigo).join(', ')}. Afecta a:{' '}
                {afectados.join('; ')}.
              </span>
            )}
          </div>
        </div>
      )}

      <Card className="py-4">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToggleGroup
              value={[vista]}
              onValueChange={(v) => v[0] && setVista(v[0] as Vista)}
              variant="outline"
              aria-label="Cómo ver el roadmap"
            >
              <ToggleGroupItem value="lista">
                <ListIcon />
                Lista
              </ToggleGroupItem>
              <ToggleGroupItem value="linea">
                <CalendarRangeIcon />
                Línea de tiempo
              </ToggleGroupItem>
            </ToggleGroup>
            {vista === 'linea' && (
              <ToggleGroup
                value={[agrupar]}
                onValueChange={(v) => v[0] && setAgrupar(v[0] as Agrupar)}
                variant="outline"
                aria-label="Agrupar la línea de tiempo"
              >
                <ToggleGroupItem value="objetivo">Por gran objetivo</ToggleGroupItem>
                <ToggleGroupItem value="lugar">Por dirección y área</ToggleGroupItem>
              </ToggleGroup>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field className="min-w-52 flex-[2]">
              <FieldLabel htmlFor="roadmap-buscar">Buscar</FieldLabel>
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="roadmap-buscar"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Hito, código, dueño o gran objetivo"
                  className="pl-8"
                />
              </div>
            </Field>
            <Selector
              id="roadmap-horizonte"
              label="Horizonte"
              placeholder="Todos"
              className="min-w-36 flex-1"
              value={horizonte}
              onChange={setHorizonte}
              opciones={[
                { value: TODOS, label: 'Todos' },
                ...(['largo', 'mediano', 'corto'] as Horizonte[]).map((h) => ({
                  value: h,
                  label: ETIQUETA_HORIZONTE[h],
                })),
              ]}
            />
            <Selector
              id="roadmap-lugar"
              label="Dirección y área"
              placeholder="Todas"
              className="min-w-44 flex-1"
              value={lugar}
              onChange={setLugar}
              opciones={[
                { value: TODOS, label: 'Todas' },
                ...lugares.map((l) => ({ value: l, label: l })),
              ]}
            />
            <Selector
              id="roadmap-dueno"
              label="Dueño"
              placeholder="Todos"
              className="min-w-44 flex-1"
              value={dueno}
              onChange={setDueno}
              opciones={[{ value: TODOS, label: 'Todos' }, ...duenos]}
            />
            <Selector
              id="roadmap-semaforo"
              label="Semáforo de hitos"
              placeholder="Todos"
              className="min-w-36 flex-1"
              value={semaforo}
              onChange={setSemaforo}
              opciones={[
                { value: TODOS, label: 'Todos' },
                ...ORDEN_SEMAFORO.map((s: Semaforo) => ({ value: s, label: ETIQUETA_SEMAFORO[s] })),
              ]}
            />
            <Field orientation="horizontal" className="w-auto pb-2">
              <Switch
                id="roadmap-mios"
                checked={mios}
                onCheckedChange={(valor) => cambiarParam('mios', valor ? '1' : null)}
              />
              <FieldLabel htmlFor="roadmap-mios">Mis hitos</FieldLabel>
            </Field>
            <Button variant="ghost" onClick={limpiar} disabled={!hayFiltros}>
              <FilterXIcon data-icon="inline-start" />
              Limpiar
            </Button>
          </div>
          <LeyendaSemaforo />
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : visibles.length === 0 ? (
        <Card className="items-center gap-2 px-6 py-12 text-center">
          <MapIcon className="size-8 text-muted-foreground" />
          <p className="font-medium">
            {objetivos.length === 0 ? 'Todavía no hay grandes objetivos' : 'Nada pasa los filtros'}
          </p>
          <p className="max-w-md text-sm text-pretty text-muted-foreground">
            {objetivos.length === 0
              ? data?.puedeCrear
                ? 'Crea el primero: dale un horizonte, agrégale los hitos con dueño y fecha, y publícalo para que lo vea el equipo.'
                : 'Cuando los líderes publiquen su roadmap, aparecerá aquí.'
              : 'Cambia los filtros o límpialos para ver todo el roadmap.'}
          </p>
        </Card>
      ) : vista === 'lista' ? (
        <div className="flex flex-col gap-4">
          {visibles.map(({ objetivo, hitos }) => (
            <TarjetaObjetivo
              key={objetivo.id}
              objetivo={objetivo}
              hitos={hitos}
              onAbrir={abrir}
              onAgregarHito={() => setFormularioHito({ objetivo, hito: null })}
              onEditar={() => setFormularioObjetivo(objetivo)}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <LineaDeTiempo
            filas={filasLinea}
            hoy={data?.hoy ?? ''}
            onAbrir={abrir}
            onSoltar={soltar}
          />
          <p className="text-xs text-muted-foreground text-pretty">
            Cada hito está en el mes de su fecha compromiso, con el color del semáforo en el borde.
            {data?.objetivos.some((o) => o.puedeEditar) &&
              ' Arrastra uno de los tuyos a otro mes para reprogramarlo (o usa «Reprogramar» en su ficha).'}
            {proximo && ` Próximo vencimiento: ${proximo.codigo} · ${fechaCorta(proximo.fecha)}.`}
          </p>
        </div>
      )}

      <DetalleHito
        id={abierto}
        onCerrar={() => abrir(null)}
        onAbrir={abrir}
        onEditar={editarDesdeFicha}
      />

      {formularioObjetivo && opciones && data && (
        <FormularioObjetivo
          objetivo={formularioObjetivo === 'nuevo' ? null : formularioObjetivo}
          objetivos={objetivos}
          opciones={opciones}
          yo={data.yo}
          onCerrar={() => setFormularioObjetivo(null)}
        />
      )}
      {formularioHito && opciones && (
        <FormularioHito
          objetivo={formularioHito.objetivo}
          hito={formularioHito.hito}
          hitos={todos}
          opciones={opciones}
          onCerrar={() => setFormularioHito(null)}
        />
      )}
      {soltado && (
        <DialogoReprogramar
          hito={soltado.hito}
          publicado={objetivos.find((o) => o.id === soltado.hito.objetivo)?.estado === 'publicado'}
          cascada={cascadaDe(soltado.hito.id, porId)}
          fechaInicial={soltado.fecha}
          onCerrar={() => setSoltado(null)}
        />
      )}
    </div>
  );
}
