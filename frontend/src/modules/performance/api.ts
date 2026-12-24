import { api, httpClient } from '@/shared/api/http-client';
import type { ResumenPlan } from './plan';

const RUTA = '/performance';

export type EstadoPeriodo = 'definicion' | 'en_medicion' | 'cerrado';
export type EstadoObjetivo = 'borrador' | 'activo' | 'congelado';
/** El color del cumplimiento: verde ≥ 100, naranja 85–99.9, rojo < 85. */
export type Semaforo = 'verde' | 'naranja' | 'rojo';
export type EstadoValidacion = 'pendiente' | 'validado' | 'rechazado';
/** Lo que respondió el colaborador al objetivo que le asignaron. */
export type EstadoAceptacion = 'pendiente' | 'aceptado' | 'rechazado';
export type AccionObjetivo = 'asignado' | 'corregido' | 'aceptado' | 'rechazado' | 'editado';
/**
 * Un pedido de editar un objetivo con el mes congelado: por aprobar, aprobado
 * (quien lo pidió puede editar una vez), no aceptado, o ya usado.
 */
export type EstadoSolicitudEdicion = 'pendiente' | 'aprobada' | 'rechazada' | 'usada';
/** Los cortes de acumulación: el Q es trimestral. */
export type TipoCorte = 'mes' | 'trimestre' | 'semestre' | 'anio';

/** Una persona del equipo, con lo que hace falta para ubicarla. */
export interface Persona {
  id: number;
  nombre: string;
  cargo: string;
  area: string;
  jefe: string;
  jefeId: number | null;
  /** Asesores y promotores: su % lo registra el jefe y lo aprueba el jefe de su jefe. */
  asesorOPromotor: boolean;
  /** Quién aprueba su resultado. */
  aprobador: string;
  direccion: string;
  organizacion: string;
  regional: string;
  puntoVenta: string;
}

/** Un objetivo con su KPI: la fila que se define y se pondera. Se mide en % de cumplimiento. */
export interface Objetivo {
  id: number;
  colaborador: number;
  colaboradorNombre: string;
  colaboradorCargo: string;
  registradoPor: number;
  registradoPorNombre: string;
  periodo: string;
  objetivo: string;
  kpi: string;
  peso: string;
  fuenteDatos: string;
  responsableResultado: number | null;
  responsableNombre: string;
  /** Quién aprueba el resultado: el jefe, o el Trade Marketing Manager con asesores y promotores. */
  aprobadorNombre: string;
  estado: EstadoObjetivo;
  editable: boolean;
  /** Si quien consulta puede registrar el % de este objetivo. */
  puedeCargar: boolean;
  /** Si quien consulta puede aprobarlo o devolverlo. */
  puedeValidar: boolean;
  /**
   * Si el colaborador lo aceptó o lo rechazó. `null` en los objetivos que se
   * definieron antes de que existiera la aceptación: no aplica.
   */
  estadoAceptacion: EstadoAceptacion | null;
  /** Si quien consulta puede aceptarlo o rechazarlo ahora (solo el colaborador). */
  puedeResponder: boolean;
  /**
   * Último día para aceptarlo o rechazarlo (`AAAA-MM-DD`), mientras está por
   * aceptar: el día antes del mes, o el fin de la edición que habilitó People.
   * Después lo acepta el sistema.
   */
  plazoRespuesta: string | null;
  /** Cada paso de la aceptación, del más viejo al más nuevo. */
  historial: PasoObjetivo[];
  /** Los pedidos de editarlo con el mes congelado, del más reciente al más viejo. */
  solicitudesEdicion: SolicitudEdicion[];
  /** Si quien consulta puede pedir editarlo: el mes está congelado y no hay otra abierta. */
  puedeSolicitarEdicion: boolean;
  /** Si quien consulta puede aprobar o rechazar la solicitud que está por aprobar. */
  puedeResolverEdicion: boolean;
  /** Si quien consulta tiene una edición aprobada sin usar: puede editarlo una vez. */
  puedeEditarConPermiso: boolean;
  resultado: Resultado | null;
  cumplimiento: number | null;
  semaforo: Semaforo | null;
  /**
   * El resumen del plan del objetivo (ver `plan.ts`). `null` si el dueño no
   * tiene el plan habilitado: el piloto se activa persona por persona.
   */
  plan: (ResumenPlan & { /** Si quien consulta es quien lo registra. */ esEditor: boolean }) | null;
  createdAt: string;
}

/** Un paso de la aceptación, con el objetivo tal como estaba en ese momento. */
export interface PasoObjetivo {
  id: number;
  accion: AccionObjetivo;
  accionLabel: string;
  autor: number | null;
  autorNombre: string;
  /** El motivo del rechazo, o lo que dijo el jefe al asignar o corregir. */
  comentario: string;
  textoObjetivo: string;
  kpi: string;
  peso: string;
  createdAt: string;
}

/** Lo que cambia una edición con permiso, como estaba antes y como quedó. */
export interface CamposEditables {
  objetivo: string;
  kpi: string;
  peso: string;
  fuenteDatos: string;
}

/** Un pedido de editar el objetivo con el mes congelado (ver `edicion.py`). */
export interface SolicitudEdicion {
  id: number;
  objetivo: number;
  estado: EstadoSolicitudEdicion;
  estadoLabel: string;
  motivo: string;
  solicitadoPor: number | null;
  solicitadoPorNombre: string;
  createdAt: string;
  resueltaPor: number | null;
  resueltaPorNombre: string;
  fechaResolucion: string | null;
  comentarioResolucion: string;
  fechaEdicion: string | null;
  /** Vacíos hasta que quien la pidió guarda la edición. */
  antes: CamposEditables | null;
  despues: CamposEditables | null;
}

/** La solicitud con lo necesario para ubicar el objetivo, para la tarjeta de solicitudes. */
export interface SolicitudEdicionListado extends SolicitudEdicion {
  objetivoTexto: string;
  kpi: string;
  peso: string;
  periodo: string;
  colaborador: number;
  colaboradorNombre: string;
}

export interface SolicitudesEdicion {
  /** Las que esperan respuesta, si tiene el permiso de aprobarlas (nunca las suyas). */
  porAprobar: SolicitudEdicionListado[];
  /** Las suyas: por aprobar, aprobadas sin usar y las no aceptadas de los últimos 30 días. */
  mias: SolicitudEdicionListado[];
}

/** El soporte de un resultado: siempre un enlace a SharePoint u OneDrive. */
export interface Evidencia {
  id?: number;
  nombre: string;
  linkSoporte: string;
  createdAt?: string;
}

/** El % de cumplimiento de un objetivo (0 a 100), registrado con su evidencia. */
export interface Resultado {
  id: number;
  objetivo: number;
  porcentajeCumplimiento: string | null;
  semaforo: Semaforo | null;
  cargadoPor: number | null;
  cargadoPorNombre: string;
  fechaCarga: string | null;
  estadoValidacion: EstadoValidacion;
  estadoValidacionLabel: string;
  validadoPor: number | null;
  /** «Sistema» si lo aprobó el sistema porque venció el plazo. */
  validadoPorNombre: string;
  fechaValidacion: string | null;
  /**
   * Último día para aprobarlo (`AAAA-MM-DD`), mientras espera aprobación: el
   * día hábil 7 del mes siguiente (lo cargado tarde, dos días hábiles después).
   * Después lo aprueba el sistema.
   */
  plazoAprobacion: string | null;
  observacion: string;
  /** El comentario del jefe sobre lo cargado (aparte de la observación del colaborador). */
  feedback: string;
  feedbackPor: number | null;
  feedbackPorNombre: string;
  feedbackFecha: string | null;
  evidencias: Evidencia[];
  /** Cada paso del resultado, del más viejo al más nuevo. */
  historial: PasoHistorial[];
}

export type AccionHistorial = 'cargado' | 'corregido' | 'validado' | 'rechazado' | 'feedback';

/** Un paso del resultado: qué pasó, quién, cuándo y con qué comentario o motivo. */
export interface PasoHistorial {
  id: number;
  accion: AccionHistorial;
  accionLabel: string;
  autor: number | null;
  autorNombre: string;
  comentario: string;
  porcentajeCumplimiento: string | null;
  /** Las evidencias de ese momento; `null` en registros viejos, donde no se sabe. */
  evidencias: Array<{ nombre: string; linkSoporte: string }> | null;
  createdAt: string;
}

export interface ResultadoPayload {
  /** De 0 a 100. */
  porcentajeCumplimiento: string;
  observacion?: string;
  evidencias?: Array<{ nombre?: string; linkSoporte: string }>;
}

/** El responsable no va: el backend pone siempre al jefe directo. */
export interface ObjetivoPayload {
  colaborador: number;
  periodo: string;
  objetivo: string;
  kpi: string;
  peso: string;
  fuenteDatos: string;
  /** Lo que el jefe le dice al colaborador al asignar o corregir: queda en el historial. */
  comentario?: string;
}

export interface PeriodoDisponible {
  periodo: string;
  estado: EstadoPeriodo;
  estadoLabel: string;
  /** Los objetivos se editan hasta el último día del mes anterior (A9). */
  editable: boolean;
  motivo: string;
  /** Si la edición que habilitó People sigue abierta hoy. */
  edicionHabilitada: boolean;
  /** Último día de esa edición, incluido; `null` si no tiene fecha. */
  edicionHasta: string | null;
  motivoHabilitacion: string;
  ultimoDiaParaEditar: string;
}

/** Un corte de tiempo del selector: mes, Q, semestre o año. */
export interface Corte {
  tipo: TipoCorte;
  tipoLabel: string;
  indice: number;
  anio: number;
  label: string;
  desde: string;
  hasta: string;
}

/** Los cortes del semáforo, para pintar la leyenda con los mismos números. */
export interface CortesSemaforo {
  verdeDesde: number;
  naranjaDesde: number;
  etiquetas: Opcion[];
}

/** El cumplimiento de una persona en un corte de tiempo. */
export interface CumplimientoPersona {
  colaborador: number;
  colaboradorNombre: string;
  cargo: string;
  objetivos: number;
  medidos: number;
  cumplimiento: number | null;
  semaforo: Semaforo | null;
}

export interface Acumulado {
  tipo: TipoCorte;
  tipoLabel: string;
  anio: number;
  indice: number;
  label: string;
  desde: string;
  hasta: string;
  meses: string[];
  promedio: number | null;
  semaforoPromedio: Semaforo | null;
  top: CumplimientoPersona | null;
  brechas: number;
  cortes: CortesSemaforo;
  colaboradores: CumplimientoPersona[];
  /** De quién son los resultados: la compañía (People/admin) o el equipo a cargo. */
  alcance: 'compania' | 'equipo';
  capacidades: Capacidades;
}

export interface Opcion {
  value: string;
  label: string;
}

export interface OpcionesPerformance {
  periodos: PeriodoDisponible[];
  /** Las personas a cargo directo: con quienes se trabaja uno por uno. */
  equipo: Persona[];
  /** Toda la compañía: la trae quien la ve (People y el CEO); solo People le define a todos. */
  compania: Persona[];
  /**
   * A quiénes les aprueba el resultado sin ser su jefe: el Trade Marketing
   * Manager con los asesores y promotores de sus líderes. No les define objetivos.
   */
  apruebaResultados: Persona[];
  maximoObjetivos: number;
  ponderacionCompleta: number;
  /** El % de cumplimiento va de 0 a este valor. */
  cumplimientoMaximo: number;
  cortes: Corte[];
  semaforo: CortesSemaforo;
  capacidades: Capacidades;
}

export interface Capacidades {
  puedeDefinirACualquiera: boolean;
  puedeVerTodo: boolean;
  puedeGestionarPeriodos: boolean;
  /** El CEO: define sus propios objetivos y su resultado queda aprobado al cargarlo. */
  puedeAutogestionar: boolean;
  /** Aprueba o rechaza las ediciones de objetivos con el mes congelado (o es administrador). */
  puedeAprobarEdiciones: boolean;
  esLider: boolean;
  /** Sus objetivos llevan plan: está en el piloto del plan del objetivo. */
  usaPlan: boolean;
  /**
   * Si se le ofrece el tablero de planes del equipo: CEO y People siempre; el
   * líder, si alguien de su equipo hacia abajo tiene el plan. Solo en `opciones`.
   */
  vePlanes?: boolean;
  /** Si se le ofrece el roadmap: con permiso, o por ser dueño de un hito publicado. */
  veRoadmap: boolean;
  /** El líder: crea grandes objetivos y edita los suyos y los de su equipo hacia abajo. */
  gestionaRoadmap: boolean;
  /** People y el CEO: todo el roadmap, también los borradores. */
  administraRoadmap: boolean;
}

/** Cuánto lleva asignado una persona en el mes: el banner del 100%. */
export interface Ponderacion {
  colaborador: number;
  colaboradorNombre: string;
  cargo: string;
  objetivos: number;
  pesoAsignado: number;
  pesoDisponible: number;
  completo: boolean;
  maximoObjetivos: number;
}

export interface ResumenPeriodo {
  periodo: string;
  estado: EstadoPeriodo;
  estadoLabel: string;
  editable: boolean;
  motivo: string;
  edicionHabilitada: boolean;
  edicionHasta: string | null;
  ponderacionCompleta: number;
  colaboradores: Ponderacion[];
}

export interface ResumenModulo {
  periodo: string;
  estado: EstadoPeriodo;
  estadoLabel: string;
  editable: boolean;
  motivo: string;
  edicionHabilitada: boolean;
  edicionHasta: string | null;
  misObjetivos: number;
  miPonderacion: number;
  equipo: number;
  equipoCompleto: number;
  equipoSinObjetivos: number;
  /** Mis objetivos que esperan que los acepte o los rechace, por mes, con su último día. */
  porAceptar: Array<ConteoMes & { plazo: string | null }>;
  /** Los que mis directos rechazaron y esperan que yo los corrija, por mes. */
  rechazadosEquipo: ConteoMes[];
  capacidades: Capacidades;
}

export interface ConteoMes {
  periodo: string;
  cantidad: number;
}

export interface ResultadoActivacion {
  periodo: string;
  estado: EstadoPeriodo;
  congelados: number;
  colaboradores: number;
  mensaje: string;
}

/** Lo que responde el 422 cuando alguien no suma 100%. */
export interface PesoIncompleto {
  error: 'PESO_INCOMPLETO';
  mensaje: string;
  pendientes: Array<Ponderacion & { mensaje: string }>;
}

/** Lo que responde la carga de objetivos por Excel. */
export interface ResultadoCarga {
  created: number;
  deleted: number;
  pesoAsignado: number;
  pesoDisponible: number;
  completo: boolean;
  message: string;
}

/**
 * Descarga un archivo del backend respetando el nombre que él propone.
 *
 * El `blob` no se puede pedir con `api.get`, que asume JSON, y el nombre sale
 * de la cabecera `Content-Disposition` para que la plantilla llegue fechada.
 */
async function descargarArchivo(url: string, nombrePorDefecto: string) {
  const respuesta = await httpClient.get(url, { responseType: 'blob' });
  const cabecera = String(respuesta.headers['content-disposition'] ?? '');
  const nombre = /filename="?([^"]+)"?/.exec(cabecera)?.[1] ?? nombrePorDefecto;

  const objeto = URL.createObjectURL(respuesta.data as Blob);
  const enlace = document.createElement('a');
  enlace.href = objeto;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(objeto);
}

/** Una persona con algo pendiente en el mes y quién tiene que actuar. */
export interface FilaPendiente {
  colaborador: number;
  nombre: string;
  cargo: string;
  area: string;
  jefe: string;
  /** Quien tiene que actuar: el jefe, el colaborador o quien aprueba. */
  responsable: string;
  objetivos: number;
  detalle: string;
  /** En «por aprobar»: el último día para aprobar; después lo aprueba el sistema. */
  plazo?: string;
}

/** El primer paso que le falta a una persona del equipo; `al_dia` si no le falta nada. */
export type EtapaEquipo = 'por_asignar' | 'por_aceptar' | 'por_cargar' | 'por_aprobar' | 'al_dia';

/** Una persona del equipo con su avance en el mes, esté al día o no. */
export interface FilaEquipo {
  colaborador: number;
  nombre: string;
  cargo: string;
  area: string;
  jefe: string;
  etapa: EtapaEquipo;
  objetivos: number;
  pesoAsignado: number;
  /** Si sus objetivos suman 100%. */
  completo: boolean;
  aceptados: number;
  porAceptar: number;
  rechazados: number;
  /** Los asignados antes de que existiera la aceptación: no se responden. */
  sinAceptacion: number;
  /** Con % de cumplimiento registrado (0 hasta que el mes termina). */
  cargados: number;
  sinEvidencia: number;
  devueltos: number;
  aprobados: number;
  /** De los aprobados, los que aprobó el sistema porque venció el plazo. */
  aprobadosPorSistema: number;
  porAprobar: number;
  /** Quién registra su cumplimiento: él, o su jefe con asesores y promotores. */
  carga: string;
  /** Quién aprueba su resultado. */
  aprobador: string;
}

/** Hasta qué día va cada paso del mes, incluido (`AAAA-MM-DD`). */
export interface PlazosMes {
  /** Aceptar los objetivos; `null` si People abrió la edición sin fecha. */
  aceptacion: string | null;
  /** Si ese plazo lo corrió la edición que habilitó People (si no, es el día antes del mes). */
  aceptacionPorEdicion: boolean;
  /** Cargar el cumplimiento: día hábil 5 del mes siguiente. */
  carga: string;
  /** Aprobarlo: día hábil 7 del mes siguiente. */
  aprobacion: string;
}

export type AlcancePendientes = 'compania' | 'equipo';

export interface Pendientes {
  periodo: string;
  periodoLabel: string;
  alcance: AlcancePendientes;
  /** Quien ve la compañía y además tiene equipo puede mirar solo el suyo. */
  puedeElegirAlcance: boolean;
  personas: number;
  /** Hasta que el mes termina no hay resultados que cargar ni aprobar. */
  medicionIniciada: boolean;
  plazos: PlazosMes;
  porAsignar: FilaPendiente[];
  porCargar: FilaPendiente[];
  porAprobar: FilaPendiente[];
  /** Todas las personas, estén al día o no. */
  equipo: FilaEquipo[];
}

export const performanceApi = {
  opciones: () => api.get<OpcionesPerformance>(`${RUTA}/opciones`),
  resumen: (periodo?: string) =>
    api.get<ResumenModulo>(`${RUTA}/resumen`, periodo ? { periodo } : undefined),
  objetivos: (filtros: { colaborador?: number; periodo?: string }) =>
    api.get<Objetivo[]>(`${RUTA}/objetivos`, filtros),
  misObjetivos: (periodo?: string) =>
    api.get<Objetivo[]>(`${RUTA}/mis-objetivos`, periodo ? { periodo } : undefined),
  crear: (payload: ObjetivoPayload) => api.post<Objetivo>(`${RUTA}/objetivos`, payload),
  editar: (id: number, payload: Partial<ObjetivoPayload>) =>
    api.patch<Objetivo>(`${RUTA}/objetivos/${id}`, payload),
  eliminar: (id: number) => api.delete<void>(`${RUTA}/objetivos/${id}`),
  resumenPeriodo: (periodo: string, colaborador?: number) =>
    api.get<ResumenPeriodo>(
      `${RUTA}/periodos/${periodo}/resumen`,
      colaborador ? { colaborador } : undefined,
    ),
  activarPeriodo: (periodo: string) =>
    api.post<ResultadoActivacion>(`${RUTA}/periodos/${periodo}/activar`),
  /** La excepción del A9: People reabre un mes ya congelado hasta un día (`AAAA-MM-DD`). */
  habilitarEdicion: (periodo: string, habilitada: boolean, hasta = '', motivo = '') =>
    api.post<PeriodoDisponible & { mensaje: string }>(`${RUTA}/periodos/${periodo}/edicion`, {
      habilitada,
      hasta,
      motivo,
    }),
  cargarResultado: (objetivo: number, payload: ResultadoPayload) =>
    api.put<Resultado>(`${RUTA}/objetivos/${objetivo}/resultado`, payload),
  validarResultado: (objetivo: number, estado: EstadoValidacion, observacion = '') =>
    api.post<Resultado>(`${RUTA}/objetivos/${objetivo}/validar`, { estado, observacion }),
  /** El colaborador acepta o rechaza el objetivo que le asignaron; rechazar exige el motivo. */
  responderObjetivo: (
    objetivo: number,
    estado: Exclude<EstadoAceptacion, 'pendiente'>,
    motivo = '',
  ) => api.post<Objetivo>(`${RUTA}/objetivos/${objetivo}/responder`, { estado, motivo }),
  /** Pide permiso para editar un objetivo cuyo mes ya se congeló; el motivo es opcional. */
  solicitarEdicion: (objetivo: number, motivo = '') =>
    api.post<Objetivo>(`${RUTA}/objetivos/${objetivo}/solicitar-edicion`, { motivo }),
  /** Quien tiene el permiso aprueba o rechaza la solicitud, con un comentario opcional. */
  resolverEdicion: (
    solicitud: number,
    estado: Extract<EstadoSolicitudEdicion, 'aprobada' | 'rechazada'>,
    comentario = '',
  ) =>
    api.post<Objetivo>(`${RUTA}/solicitudes-edicion/${solicitud}/resolver`, {
      estado,
      comentario,
    }),
  solicitudesEdicion: () => api.get<SolicitudesEdicion>(`${RUTA}/solicitudes-edicion`),
  /** Sin `alcance` responde con lo que la persona ve por defecto (People y el CEO, la compañía). */
  pendientes: (periodo: string, alcance?: AlcancePendientes) =>
    api.get<Pendientes>(`${RUTA}/pendientes`, alcance ? { periodo, alcance } : { periodo }),
  /**
   * El Excel de seguimiento del mes en todos los módulos: objetivos y su
   * aceptación, cumplimiento, retos de Challenge, Valoración y Planner. Con
   * las mismas personas que se ven en Pendientes.
   */
  descargarSeguimiento: (periodo: string, alcance?: AlcancePendientes) =>
    descargarArchivo(
      `${RUTA}/seguimiento/exportar?periodo=${encodeURIComponent(periodo)}${
        alcance ? `&alcance=${alcance}` : ''
      }`,
      `seguimiento-${periodo}.xlsx`,
    ),
  acumulado: (corte: { tipo: TipoCorte; anio?: number; indice?: number }, top = false) =>
    api.get<Acumulado>(`${RUTA}/acumulado`, {
      ...corte,
      ...(top ? { alcance: 'top' } : {}),
    } as Record<string, unknown>),
  descargarPlantilla: () =>
    descargarArchivo(`${RUTA}/objetivos/plantilla`, 'plantilla-objetivos.xlsx'),
  /** Sube el .xlsx de la plantilla con los objetivos de una persona. */
  importarObjetivos: (
    archivo: File,
    colaborador: number,
    periodo: string,
    modo: 'agregar' | 'reemplazar',
  ) => {
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    cuerpo.append('colaborador', String(colaborador));
    cuerpo.append('periodo', periodo);
    cuerpo.append('modo', modo);
    return httpClient
      .post<ResultadoCarga>(`${RUTA}/objetivos/importar`, cuerpo, {
        // Sin `Content-Type`: el navegador lo pone con el boundary del
        // multipart. Si se fija a mano, el backend no separa las partes.
        headers: { 'Content-Type': undefined },
        timeout: 120_000,
      })
      .then((r) => r.data);
  },
};

/** `2026-10-01` → `2026-10`: lo que esperan las rutas de periodo. */
export const mesDe = (periodo: string) => periodo.slice(0, 7);

/**
 * El mes en curso como «AAAA-MM», con la fecha local: `toISOString` está en
 * UTC y en Colombia, de noche el último día del mes, ya daría el siguiente.
 */
export const mesEnCurso = () => {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * El periodo que se abre por defecto: el mes en curso. La lista viene del más
 * nuevo al más viejo, así que sin esto se abriría un mes que todavía no llega.
 */
export const periodoPorDefecto = (periodos: PeriodoDisponible[]) =>
  (periodos.find((p) => mesDe(p.periodo) === mesEnCurso()) ?? periodos[0])?.periodo ?? '';

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/**
 * `2026-10-01` → `Octubre 2026`.
 *
 * Se parte el texto en vez de usar `new Date`: un `2026-10-01` se lee como
 * medianoche UTC y en Colombia se vería como septiembre, que es justo el mes
 * equivocado.
 */
export const etiquetaMes = (periodo: string) => {
  const [anio, mes] = periodo.split('-');
  return `${MESES[Number(mes) - 1] ?? mes} ${anio}`;
};

/** `2026-11-05` → `5 de noviembre`, partiendo el texto por la misma razón. */
export const diaLegible = (dia: string) => {
  const [, mes, numero] = dia.split('-');
  return `${Number(numero)} de ${(MESES[Number(mes) - 1] ?? mes).toLowerCase()}`;
};

/** La fecha más cercana de una lista de `AAAA-MM-DD` (se ordenan como texto); sin fechas, nada. */
export const fechaMasCercana = (fechas: Array<string | null | undefined>) =>
  fechas.filter((fecha): fecha is string => !!fecha).sort()[0];

/**
 * Si ya se puede cargar y aprobar el cumplimiento de ese mes: cuando terminó.
 * Los de noviembre, desde el 1 de diciembre. El backend aplica la misma regla.
 */
export const mesTerminado = (periodo: string) => mesDe(periodo) < mesEnCurso();

/** `2026-11-01` → `1 de diciembre`: desde cuándo se carga el cumplimiento de ese mes. */
export const inicioDeMedicion = (periodo: string) => {
  const [anio, mes] = periodo.split('-').map(Number);
  const siguiente =
    mes === 12 ? `${anio + 1}-01-01` : `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
  return diaLegible(siguiente);
};
