import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError } from '@/shared/api/http-client';
import { performanceKeys } from './hooks';

/**
 * El plan del objetivo: cómo se va a cumplir cada objetivo del mes.
 *
 * Hasta cinco focos con responsable, fecha y estado, los riesgos, las
 * peticiones de apoyo a otras áreas, los comentarios del líder y el cierre
 * con qué funcionó y qué ajustamos. Las reglas viven en el backend
 * (`apps/performance/plan.py`): cada respuesta trae el plan completo y lo
 * que quien consulta puede hacer con él.
 */

const RUTA = '/performance';

export type EstadoPlan = 'sin_plan' | 'registrado' | 'ejecutado' | 'cerrado';
export type EstadoFoco = 'no_iniciado' | 'en_curso' | 'completado' | 'no_realizado';
export type EstadoApoyo = 'recibido' | 'en_revision' | 'derivado' | 'resuelto';
export type EtapaCiclo = 'registro' | 'seguimiento' | 'revision' | 'cierre';

export const ETIQUETA_PLAN: Record<EstadoPlan, string> = {
  sin_plan: 'Sin plan',
  registrado: 'Registrado',
  ejecutado: 'Ejecutado',
  cerrado: 'Cerrado',
};

export const ETIQUETA_FOCO: Record<EstadoFoco, string> = {
  no_iniciado: 'No iniciado',
  en_curso: 'En curso',
  completado: 'Completado',
  no_realizado: 'No realizado',
};

export const ETIQUETA_APOYO: Record<EstadoApoyo, string> = {
  recibido: 'Recibido',
  en_revision: 'En revisión',
  derivado: 'Derivado al área',
  resuelto: 'Resuelto',
};

/** Lo mínimo que pide cada texto: lo mismo que valida el backend. */
export const MINIMOS = { descripcion: 15, motivo: 10, cierre: 15, necesito: 15, respuesta: 15 };

/** El resumen que trae cada fila de objetivos (`Objetivo.plan`). */
export interface ResumenPlan {
  estado: EstadoPlan;
  /** Si el objetivo ya está aceptado: antes no lleva plan. */
  disponible: boolean;
  focos: number;
  completados: number;
  vencidos: number;
  apoyosAbiertos: number;
  registroVencido: boolean;
  cierreVencido: boolean;
}

export interface Reprogramacion {
  fechaAnterior: string | null;
  fechaNueva: string;
  motivo: string;
  autorNombre: string;
  fecha: string;
  /** Si con este cambio llegó desde el plan de otro mes: «objetivo · mes». */
  desde: string;
}

export interface ComentarioPlan {
  id: number;
  texto: string;
  autor: number | null;
  autorNombre: string;
  fecha: string;
}

export interface Foco {
  id: number;
  descripcion: string;
  responsable: number | null;
  responsableNombre: string;
  /** Vacía en los focos copiados del mes anterior, hasta que se les ponga. */
  fecha: string | null;
  fechaOriginal: string | null;
  estado: EstadoFoco;
  estadoLabel: string;
  motivoNoRealizado: string;
  vencido: boolean;
  reprogramaciones: Reprogramacion[];
  comentarios: ComentarioPlan[];
}

export interface Apoyo {
  id: number;
  necesito: string;
  area: number | null;
  areaNombre: string;
  fechaLimite: string;
  foco: number | null;
  focoDescripcion: string;
  estado: EstadoApoyo;
  estadoLabel: string;
  solicitadoPorNombre: string;
  destinatarioNombre: string;
  escaladoANombre: string;
  fechaEscalamiento: string | null;
  atendidoPorNombre: string;
  respuesta: string;
  fechaRespuesta: string | null;
  fecha: string;
  /** Hasta qué día tiene el líder para atenderla: dos días hábiles. */
  plazoRespuesta: string;
  sinAtenderATiempo: boolean;
  vencida: boolean;
  puedeAtender: boolean;
  /** A qué estados puede pasar desde el actual. */
  siguientes: EstadoApoyo[];
}

/** Una petición en la bandeja: con el objetivo y la persona. */
export interface ApoyoListado extends Apoyo {
  objetivo: number;
  objetivoTexto: string;
  periodo: string;
  colaboradorNombre: string;
}

export interface PasoPlan {
  id: number;
  accion: string;
  accionLabel: string;
  detalle: string;
  autorNombre: string;
  fecha: string;
}

export interface Plan {
  objetivo: {
    id: number;
    objetivo: string;
    kpi: string;
    peso: string;
    fuenteDatos: string;
    periodo: string;
    colaborador: number;
    colaboradorNombre: string;
    estadoAceptacion: string | null;
  };
  /** Quién registra y edita el plan: el dueño; con asesores y promotores, su jefe. */
  editorNombre: string;
  disponible: boolean;
  motivoNoDisponible: string;
  estado: EstadoPlan;
  estadoLabel: string;
  riesgos: string;
  cerrado: boolean;
  funciono: string;
  ajustes: string;
  cerradoPorNombre: string;
  fechaCierre: string | null;
  focos: Foco[];
  /** Los comentarios del plan en general (los de cada foco van en el foco). */
  comentarios: ComentarioPlan[];
  apoyos: Apoyo[];
  /** Del más reciente al más viejo. */
  historial: PasoPlan[];
  ciclo: {
    registro: string;
    revision: string;
    cierre: string;
    etapa: EtapaCiclo;
    registroVencido: boolean;
    cierreVencido: boolean;
  };
  permisos: {
    editar: boolean;
    motivoNoEditar: string;
    cerrar: boolean;
    motivoNoCerrar: string;
    reabrir: boolean;
    comentar: boolean;
    pedirApoyo: boolean;
  };
  maximoFocos: number;
  mesInicio: string;
  mesFin: string;
  siguienteInicio: string;
  siguienteFin: string;
  responsables: { id: number; nombre: string; cargo: string }[];
  areas: { id: number; nombre: string }[];
  paraCopiar: { objetivo: number; objetivoTexto: string; focos: string[] }[];
  destinosSiguienteMes: { id: number; objetivo: string; focos: number; disponible: boolean }[];
}

export interface FocoPayload {
  descripcion?: string;
  responsable?: number | null;
  fecha?: string;
  estado?: EstadoFoco;
  motivoNoRealizado?: string;
}

export interface FilaTableroPlan {
  objetivo: number;
  objetivoTexto: string;
  kpi: string;
  peso: string;
  estadoAceptacion: string | null;
  colaborador: number;
  colaboradorNombre: string;
  cargo: string;
  area: string;
  jefe: string;
  plan: ResumenPlan & { /** Si quien consulta es quien lo registra. */ esEditor: boolean };
}

export interface TableroPlanes {
  periodo: string;
  alcance: 'compania' | 'equipo';
  puedeElegirAlcance: boolean;
  ciclo: { registro: string; revision: string; cierre: string; etapa: EtapaCiclo };
  /** Cuántas personas del alcance tienen el plan habilitado. */
  personas: number;
  /** Las que no lo tienen: no aparecen en el tablero. */
  sinHabilitar: number;
  totales: {
    objetivos: number;
    sinPlan: number;
    conVencidos: number;
    apoyosAbiertos: number;
    cerrados: number;
    porAceptar: number;
  };
  filas: FilaTableroPlan[];
}

export const planApi = {
  plan: (objetivo: number) => api.get<Plan>(`${RUTA}/objetivos/${objetivo}/plan`),
  riesgos: (objetivo: number, riesgos: string) =>
    api.patch<Plan>(`${RUTA}/objetivos/${objetivo}/plan`, { riesgos }),
  agregarFoco: (objetivo: number, foco: FocoPayload) =>
    api.post<Plan>(`${RUTA}/objetivos/${objetivo}/plan/focos`, foco),
  editarFoco: (foco: number, cambios: FocoPayload) =>
    api.patch<Plan>(`${RUTA}/planes/focos/${foco}`, cambios),
  quitarFoco: (foco: number) => api.delete<Plan>(`${RUTA}/planes/focos/${foco}`),
  /** Con una fecha del mes siguiente hay que decir a qué objetivo de ese mes pasa. */
  reprogramar: (foco: number, fecha: string, motivo: string, objetivoDestino?: number) =>
    api.post<Plan>(`${RUTA}/planes/focos/${foco}/reprogramar`, {
      fecha,
      motivo,
      ...(objetivoDestino ? { objetivoDestino } : {}),
    }),
  copiar: (objetivo: number, desde: number) =>
    api.post<Plan>(`${RUTA}/objetivos/${objetivo}/plan/copiar`, { desde }),
  comentar: (objetivo: number, texto: string, foco?: number) =>
    api.post<Plan>(`${RUTA}/objetivos/${objetivo}/plan/comentarios`, {
      texto,
      ...(foco ? { foco } : {}),
    }),
  cerrar: (objetivo: number, funciono: string, ajustes: string) =>
    api.post<Plan>(`${RUTA}/objetivos/${objetivo}/plan/cerrar`, { funciono, ajustes }),
  reabrir: (objetivo: number, motivo: string) =>
    api.post<Plan>(`${RUTA}/objetivos/${objetivo}/plan/reabrir`, { motivo }),
  pedirApoyo: (
    objetivo: number,
    apoyo: { area: number; necesito: string; fechaLimite: string; foco?: number },
  ) => api.post<Plan>(`${RUTA}/objetivos/${objetivo}/plan/apoyos`, apoyo),
  apoyos: () =>
    api.get<{ porAtender: ApoyoListado[]; mias: ApoyoListado[] }>(`${RUTA}/planes/apoyos`),
  atenderApoyo: (apoyo: number, estado: EstadoApoyo, respuesta = '') =>
    api.post<ApoyoListado>(`${RUTA}/planes/apoyos/${apoyo}/atender`, { estado, respuesta }),
  tablero: (periodo: string, alcance?: 'compania' | 'equipo') =>
    api.get<TableroPlanes>(`${RUTA}/planes/equipo`, alcance ? { periodo, alcance } : { periodo }),
};

export const planKeys = {
  plan: (objetivo: number) => ['performance', 'plan', objetivo] as const,
  apoyos: () => ['performance', 'planes', 'apoyos'] as const,
  tablero: (periodo: string, alcance?: string) =>
    ['performance', 'planes', 'equipo', periodo, alcance ?? 'por-defecto'] as const,
};

export const usePlan = (objetivo: number | null) =>
  useQuery({
    queryKey: planKeys.plan(objetivo ?? 0),
    queryFn: () => planApi.plan(objetivo as number),
    enabled: !!objetivo,
  });

export const useApoyos = () =>
  useQuery({ queryKey: planKeys.apoyos(), queryFn: () => planApi.apoyos() });

export const useTableroPlanes = (periodo: string, alcance?: 'compania' | 'equipo') =>
  useQuery({
    queryKey: planKeys.tablero(periodo, alcance),
    queryFn: () => planApi.tablero(periodo, alcance),
    enabled: !!periodo,
  });

export const mensajeDeError = (error: unknown, porDefecto = 'No se pudo guardar.') => {
  if (error instanceof ApiError) {
    const porCampo = error.errors && Object.values(error.errors)[0]?.[0];
    return porCampo ?? error.message;
  }
  return porDefecto;
};

/**
 * Un cambio del plan. La respuesta es el plan completo: se pone directo en su
 * consulta, y se refresca lo demás del módulo (las filas de objetivos traen el
 * resumen, el tablero y la campana cuentan planes y apoyos).
 */
export function usePlanMutation<TVariables>(
  objetivo: number,
  mutationFn: (variables: TVariables) => Promise<Plan>,
  exito: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (plan) => {
      queryClient.setQueryData(planKeys.plan(objetivo), plan);
      queryClient.invalidateQueries({
        queryKey: performanceKeys.todo,
        predicate: (query) => query.queryKey[1] !== 'plan' || query.queryKey[2] !== objetivo,
      });
      queryClient.invalidateQueries({ queryKey: ['auth', 'mi-dia'] });
      toast.success(exito);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
}

/** Tomar, derivar o resolver una petición de apoyo desde la bandeja o desde el plan. */
export const useAtenderApoyo = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      apoyo,
      estado,
      respuesta,
    }: {
      apoyo: number;
      estado: EstadoApoyo;
      respuesta?: string;
    }) => planApi.atenderApoyo(apoyo, estado, respuesta),
    onSuccess: (apoyo) => {
      queryClient.invalidateQueries({ queryKey: performanceKeys.todo });
      queryClient.invalidateQueries({ queryKey: ['auth', 'mi-dia'] });
      toast.success(
        apoyo.estado === 'resuelto'
          ? 'Petición resuelta: quien la pidió verá la respuesta'
          : apoyo.estado === 'derivado'
            ? 'Petición derivada al área'
            : 'Petición en revisión',
      );
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
};

/** `AAAA-MM-DD` de hoy con la fecha local (no UTC: en Colombia de noche ya sería mañana). */
export const hoyLocal = () => {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(
    hoy.getDate(),
  ).padStart(2, '0')}`;
};
