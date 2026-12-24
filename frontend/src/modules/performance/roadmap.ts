import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/shared/api/http-client';
import { mensajeDeError } from './plan';

/**
 * El roadmap: los grandes objetivos de corto, mediano y largo plazo de cada
 * dirección y área, y los hitos, entregas y lanzamientos que los sostienen.
 *
 * Las reglas viven en el backend (`apps/performance/roadmap.py`): cada
 * respuesta trae el semáforo de hitos, las dependencias que se ven y lo que
 * quien consulta puede hacer con cada cosa.
 */

const RUTA = '/performance/roadmap';

export type Horizonte = 'corto' | 'mediano' | 'largo';
export type EstadoGranObjetivo = 'borrador' | 'publicado';
export type TipoHito = 'hito' | 'lanzamiento' | 'entrega';
export type EstadoHito = 'no_iniciado' | 'en_curso' | 'completado' | 'cancelado';
export type Semaforo = 'verde' | 'amarillo' | 'rojo' | 'morado' | 'gris';

export const ETIQUETA_HORIZONTE: Record<Horizonte, string> = {
  corto: 'Corto plazo',
  mediano: 'Mediano plazo',
  largo: 'Largo plazo',
};

export const ETIQUETA_ESTADO_HITO: Record<EstadoHito, string> = {
  no_iniciado: 'No iniciado',
  en_curso: 'En curso',
  completado: 'Completado',
  cancelado: 'Cancelado',
};

export const ETIQUETA_SEMAFORO: Record<Semaforo, string> = {
  verde: 'En tiempo',
  amarillo: 'En riesgo',
  rojo: 'Vencido',
  morado: 'Completado',
  gris: 'Cancelado',
};

/** Un hito como lo trae el roadmap. */
export interface Hito {
  id: number;
  /** H12: así se nombra en el mapa y en las dependencias. */
  codigo: string;
  objetivo: number;
  tipo: TipoHito;
  tipoLabel: string;
  nombre: string;
  descripcion: string;
  dueno: number;
  duenoNombre: string;
  duenoArea: string;
  fecha: string;
  fechaOriginal: string;
  estado: EstadoHito;
  estadoLabel: string;
  avance: number;
  evidencia: string;
  motivoCancelacion: string;
  reprogramaciones: number;
  semaforo: Semaforo;
  semaforoLabel: string;
  diasParaVencer: number;
  sinActualizar: boolean;
  actualizadoEn: string;
  limiteActualizacion: string;
  dependeDe: number[];
  dependientes: number[];
  /** Los vencidos que lo frenan, en toda la cadena hacia atrás. */
  bloqueadoPor: number[];
  esDueno: boolean;
  puedeActualizar: boolean;
  puedeEditar: boolean;
}

export interface GranObjetivo {
  id: number;
  nombre: string;
  descripcion: string;
  resultadoEsperado: string;
  horizonte: Horizonte;
  horizonteLabel: string;
  aportaA: number | null;
  aportaANombre: string;
  direccion: string;
  area: number | null;
  areaNombre: string;
  lider: number;
  liderNombre: string;
  estado: EstadoGranObjetivo;
  estadoLabel: string;
  publicadoEn: string | null;
  publicadoPorNombre: string;
  /** El promedio del avance de sus hitos, sin los cancelados. */
  avance: number;
  puedeEditar: boolean;
  porQueNoPublica: string | null;
  porQueNoBorra: string | null;
  hitos: Hito[];
}

export interface Roadmap {
  hoy: string;
  yo: number;
  puedeCrear: boolean;
  administra: boolean;
  diasEnRiesgo: number;
  diasSinActualizar: number;
  objetivos: GranObjetivo[];
}

export interface PersonaRoadmap {
  id: number;
  nombre: string;
  cargo: string;
  area: string;
  direccion: string;
  /** Si quien consulta la puede poner de líder de un gran objetivo. */
  puedeLiderar: boolean;
}

export interface OpcionesRoadmap {
  personas: PersonaRoadmap[];
  direcciones: string[];
  areas: Array<{ id: number; nombre: string }>;
  horizontes: Array<{ value: Horizonte; label: string }>;
  tipos: Array<{ value: TipoHito; label: string }>;
  /** A qué horizontes puede aportar uno de cada horizonte. */
  aportaA: Record<Horizonte, Horizonte[]>;
  minimoNombre: number;
  minimoMotivo: number;
}

export interface HitoResumen {
  id: number;
  codigo: string;
  nombre: string;
  fecha: string;
  estado: EstadoHito;
  semaforo: Semaforo;
  duenoNombre: string;
}

export interface DetalleHito extends Hito {
  objetivoNombre: string;
  objetivoHorizonteLabel: string;
  objetivoPublicado: boolean;
  /** Toda la cadena de la que depende, y toda la que depende de él. */
  antes: HitoResumen[];
  despues: HitoResumen[];
  bloqueadoPorDetalle: HitoResumen[];
  porQueNoReprograma: string | null;
  reprogramacionesDetalle: Array<{
    id: number;
    fechaAnterior: string;
    fechaNueva: string;
    motivo: string;
    autorNombre: string;
    /** Si se movió en cascada: el hito que se corrió primero. */
    origenCodigo: string;
    creado: string;
  }>;
  comentarios: Array<{
    id: number;
    autor: number | null;
    autorNombre: string;
    texto: string;
    creado: string;
  }>;
  historial: Array<{
    id: number;
    accion: string;
    accionLabel: string;
    autorNombre: string;
    detalle: string;
    creado: string;
  }>;
  /** Solo al reprogramar: los que se corrieron en cascada. */
  movidos?: Array<{ id: number; codigo: string; nombre: string; fecha: string }>;
}

export interface ObjetivoPayload {
  nombre: string;
  descripcion: string;
  resultadoEsperado: string;
  horizonte: Horizonte;
  aportaA: number | null;
  direccion: string;
  area: number | null;
  lider: number;
}

export interface HitoPayload {
  nombre: string;
  tipo: TipoHito;
  descripcion: string;
  dueno: number;
  fecha?: string;
  dependeDe: number[];
}

export interface AvancePayload {
  estado: Exclude<EstadoHito, 'cancelado'>;
  avance: number;
  evidencia: string;
  comentario?: string;
}

export const roadmapApi = {
  roadmap: () => api.get<Roadmap>(RUTA),
  opciones: () => api.get<OpcionesRoadmap>(`${RUTA}/opciones`),
  crearObjetivo: (datos: ObjetivoPayload) => api.post<GranObjetivo>(`${RUTA}/objetivos`, datos),
  editarObjetivo: (id: number, datos: Partial<ObjetivoPayload>) =>
    api.patch<GranObjetivo>(`${RUTA}/objetivos/${id}`, datos),
  borrarObjetivo: (id: number) => api.delete<void>(`${RUTA}/objetivos/${id}`),
  publicar: (id: number) => api.post<GranObjetivo>(`${RUTA}/objetivos/${id}/publicar`),
  agregarHito: (objetivo: number, datos: HitoPayload) =>
    api.post<DetalleHito>(`${RUTA}/objetivos/${objetivo}/hitos`, datos),
  hito: (id: number) => api.get<DetalleHito>(`${RUTA}/hitos/${id}`),
  editarHito: (id: number, datos: Partial<HitoPayload>) =>
    api.patch<DetalleHito>(`${RUTA}/hitos/${id}`, datos),
  quitarHito: (id: number) => api.delete<void>(`${RUTA}/hitos/${id}`),
  avance: (id: number, datos: AvancePayload) =>
    api.post<DetalleHito>(`${RUTA}/hitos/${id}/avance`, datos),
  reprogramar: (id: number, fecha: string, motivo: string) =>
    api.post<DetalleHito>(`${RUTA}/hitos/${id}/reprogramar`, { fecha, motivo }),
  cancelar: (id: number, motivo: string) =>
    api.post<DetalleHito>(`${RUTA}/hitos/${id}/cancelar`, { motivo }),
  comentar: (id: number, texto: string) =>
    api.post<DetalleHito>(`${RUTA}/hitos/${id}/comentarios`, { texto }),
};

export const roadmapKeys = {
  todo: ['performance', 'roadmap'] as const,
  roadmap: () => ['performance', 'roadmap', 'mapa'] as const,
  opciones: () => ['performance', 'roadmap', 'opciones'] as const,
  hito: (id: number) => ['performance', 'roadmap', 'hito', id] as const,
};

export const useRoadmap = (habilitado = true) =>
  useQuery({
    queryKey: roadmapKeys.roadmap(),
    queryFn: roadmapApi.roadmap,
    enabled: habilitado,
  });

export const useOpcionesRoadmap = (habilitado = true) =>
  useQuery({
    queryKey: roadmapKeys.opciones(),
    queryFn: roadmapApi.opciones,
    staleTime: 5 * 60 * 1000,
    enabled: habilitado,
  });

export const useHito = (id: number | null) =>
  useQuery({
    queryKey: roadmapKeys.hito(id ?? 0),
    queryFn: () => roadmapApi.hito(id as number),
    enabled: !!id,
  });

/**
 * Un cambio del roadmap. Si responde un hito, se pone directo en su consulta;
 * el mapa y la campana se vuelven a pedir (el semáforo, la cascada y los
 * avisos salen de ahí).
 */
export function useRoadmapMutation<TVariables, TRespuesta>(
  mutationFn: (variables: TVariables) => Promise<TRespuesta>,
  exito: string | ((respuesta: TRespuesta) => string),
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (respuesta) => {
      const hito = respuesta as unknown as DetalleHito | undefined;
      if (hito && typeof hito === 'object' && 'codigo' in hito && 'comentarios' in hito) {
        queryClient.setQueryData(roadmapKeys.hito(hito.id), hito);
      }
      queryClient.invalidateQueries({ queryKey: roadmapKeys.roadmap() });
      queryClient.invalidateQueries({
        queryKey: roadmapKeys.todo,
        predicate: (query) => query.queryKey[2] === 'hito' && query.queryKey[3] !== hito?.id,
      });
      queryClient.invalidateQueries({ queryKey: ['auth', 'mi-dia'] });
      toast.success(typeof exito === 'function' ? exito(respuesta) : exito);
    },
    onError: (error) => toast.error(mensajeDeError(error)),
  });
}

/** `2027-03-31` → `31 mar 2027`. */
export const fechaCorta = (dia: string) => {
  const [anio, mes, numero] = dia.split('-');
  const meses = [
    'ene',
    'feb',
    'mar',
    'abr',
    'may',
    'jun',
    'jul',
    'ago',
    'sep',
    'oct',
    'nov',
    'dic',
  ];
  return `${Number(numero)} ${meses[Number(mes) - 1] ?? mes} ${anio}`;
};

/** `2027-03` del día. */
export const mesDe = (dia: string) => dia.slice(0, 7);

/** El mismo día del mes destino, sin pasarse de su último día (31 de enero → 28 de febrero). */
export const mismoDiaEn = (dia: string, mes: string) => {
  const [anio, numeroMes] = mes.split('-').map(Number);
  const ultimo = new Date(anio, numeroMes, 0).getDate();
  const numero = Math.min(Number(dia.slice(8, 10)), ultimo);
  return `${mes}-${String(numero).padStart(2, '0')}`;
};

/** Los meses de `desde` a `hasta` (los dos `AAAA-MM`), incluidos. */
export const mesesEntre = (desde: string, hasta: string) => {
  const meses: string[] = [];
  let [anio, mes] = desde.split('-').map(Number);
  const [anioFin, mesFin] = hasta.split('-').map(Number);
  while (anio < anioFin || (anio === anioFin && mes <= mesFin)) {
    meses.push(`${anio}-${String(mes).padStart(2, '0')}`);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      anio += 1;
    }
  }
  return meses;
};

/** Suma meses a un `AAAA-MM`. */
export const sumarMeses = (mes: string, cuantos: number) => {
  const [anio, numero] = mes.split('-').map(Number);
  const total = anio * 12 + (numero - 1) + cuantos;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
};

const ABIERTOS: EstadoHito[] = ['no_iniciado', 'en_curso'];

export const estaAbierto = (hito: { estado: EstadoHito }) => ABIERTOS.includes(hito.estado);

/**
 * Los que se correrían en cascada si este se corre hacia adelante: los
 * abiertos que dependen de él, siguiendo la cadena solo por los que se mueven
 * (lo mismo que hace el backend).
 */
export function cascadaDe(id: number, porId: Map<number, Hito>): Hito[] {
  const movidos: Hito[] = [];
  const vistos = new Set([id]);
  const cola = [id];
  while (cola.length) {
    const actual = porId.get(cola.shift() as number);
    for (const siguiente of actual?.dependientes ?? []) {
      const otro = porId.get(siguiente);
      if (vistos.has(siguiente) || !otro || !estaAbierto(otro)) continue;
      vistos.add(siguiente);
      cola.push(siguiente);
      movidos.push(otro);
    }
  }
  return movidos;
}
