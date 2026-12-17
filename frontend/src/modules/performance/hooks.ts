import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from '@/shared/api/http-client';
import {
  mesDe,
  performanceApi,
  type AlcancePendientes,
  type EstadoAceptacion,
  type EstadoSolicitudEdicion,
  type EstadoValidacion,
  type ObjetivoPayload,
  type ResultadoPayload,
  type TipoCorte,
} from './api';

export const performanceKeys = {
  todo: ['performance'] as const,
  opciones: () => ['performance', 'opciones'] as const,
  resumen: (periodo?: string) => ['performance', 'resumen', periodo ?? 'actual'] as const,
  objetivos: (filtros: Record<string, unknown>) => ['performance', 'objetivos', filtros] as const,
  misObjetivos: (periodo?: string) => ['performance', 'mis-objetivos', periodo ?? ''] as const,
  periodo: (periodo: string, colaborador?: number) =>
    ['performance', 'periodo', periodo, colaborador ?? 'equipo'] as const,
  acumulado: (corte: Record<string, unknown>) => ['performance', 'acumulado', corte] as const,
  pendientes: (periodo: string, alcance?: string) =>
    ['performance', 'pendientes', periodo, alcance ?? 'por-defecto'] as const,
  solicitudesEdicion: () => ['performance', 'solicitudes-edicion'] as const,
};

export const useOpcionesPerformance = () =>
  useQuery({
    queryKey: performanceKeys.opciones(),
    queryFn: () => performanceApi.opciones(),
    staleTime: 5 * 60 * 1000,
  });

export const useResumenPerformance = (periodo?: string) =>
  useQuery({
    queryKey: performanceKeys.resumen(periodo),
    queryFn: () => performanceApi.resumen(periodo),
  });

export const useObjetivos = (filtros: { colaborador?: number; periodo?: string }) =>
  useQuery({
    queryKey: performanceKeys.objetivos(filtros),
    queryFn: () => performanceApi.objetivos(filtros),
    enabled: !!filtros.colaborador,
  });

export const useMisObjetivos = (periodo?: string) =>
  useQuery({
    queryKey: performanceKeys.misObjetivos(periodo),
    queryFn: () => performanceApi.misObjetivos(periodo),
  });

export const useResumenPeriodo = (periodo: string, colaborador?: number) =>
  useQuery({
    queryKey: performanceKeys.periodo(periodo, colaborador),
    queryFn: () => performanceApi.resumenPeriodo(mesDe(periodo), colaborador),
    enabled: !!periodo,
  });

const mensajeDeError = (error: unknown, porDefecto: string) => {
  if (error instanceof ApiError) {
    const porCampo = error.errors && Object.values(error.errors)[0]?.[0];
    return porCampo ?? error.message;
  }
  return porDefecto;
};

/**
 * Mutación del módulo: refresca todo lo que dependa de los objetivos.
 *
 * Guardar un objetivo cambia también el banner del 100% y la portada, así que
 * se invalida el módulo entero en vez de ir llave por llave.
 */
export function usePerformanceMutation<TDatos, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TDatos>,
  exito: string | ((datos: TDatos) => string),
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (datos) => {
      queryClient.invalidateQueries({ queryKey: performanceKeys.todo });
      // La campana cuenta los pendientes del módulo (ver `app/layouts/miDia.ts`).
      queryClient.invalidateQueries({ queryKey: ['auth', 'mi-dia'] });
      toast.success(typeof exito === 'function' ? exito(datos) : exito);
    },
    onError: (error) => toast.error(mensajeDeError(error, 'No se pudo guardar.')),
  });
}

/** Baja el Excel de seguimiento del mes. No cambia nada, así que no refresca nada. */
export const useDescargarSeguimiento = () =>
  useMutation({
    mutationFn: ({ periodo, alcance }: { periodo: string; alcance?: AlcancePendientes }) =>
      performanceApi.descargarSeguimiento(periodo, alcance),
    onSuccess: () => toast.success('Seguimiento descargado en Excel'),
    onError: (error) => toast.error(mensajeDeError(error, 'No se pudo descargar el seguimiento.')),
  });

export const useCrearObjetivo = () =>
  usePerformanceMutation(
    (payload: ObjetivoPayload) => performanceApi.crear(payload),
    'Objetivo guardado',
  );

export const useEditarObjetivo = () =>
  usePerformanceMutation(
    ({ id, ...payload }: Partial<ObjetivoPayload> & { id: number }) =>
      performanceApi.editar(id, payload),
    'Objetivo actualizado',
  );

export const useEliminarObjetivo = () =>
  usePerformanceMutation((id: number) => performanceApi.eliminar(id), 'Objetivo eliminado');

/**
 * El cumplimiento en un corte: mes, Q, semestre o año (A8). Por defecto, lo que
 * a cada quien le toca ver; con `top`, el ranking de toda la compañía.
 */
export const useAcumulado = (
  corte: { tipo: TipoCorte; anio?: number; indice?: number },
  top = false,
) =>
  useQuery({
    queryKey: performanceKeys.acumulado({ ...corte, top }),
    queryFn: () => performanceApi.acumulado(corte, top),
  });

/** Quién tiene algo pendiente en el mes: asignar objetivos, cargar o aprobar. */
export const usePendientes = (periodo: string, alcance?: AlcancePendientes) =>
  useQuery({
    queryKey: performanceKeys.pendientes(periodo, alcance),
    queryFn: () => performanceApi.pendientes(periodo, alcance),
    enabled: !!periodo,
  });

export const useCargarResultado = () =>
  usePerformanceMutation(
    ({ objetivo, ...payload }: ResultadoPayload & { objetivo: number }) =>
      performanceApi.cargarResultado(objetivo, payload),
    'Resultado cargado',
  );

export const useValidarResultado = () =>
  usePerformanceMutation(
    ({
      objetivo,
      estado,
      observacion,
    }: {
      objetivo: number;
      estado: EstadoValidacion;
      observacion?: string;
    }) => performanceApi.validarResultado(objetivo, estado, observacion),
    (resultado) =>
      resultado.estadoValidacion === 'validado'
        ? 'Resultado aprobado'
        : 'Resultado devuelto al colaborador',
  );

/** El colaborador acepta o rechaza (con el motivo) un objetivo que le asignaron. */
export const useResponderObjetivo = () =>
  usePerformanceMutation(
    ({
      objetivo,
      estado,
      motivo,
    }: {
      objetivo: number;
      estado: Exclude<EstadoAceptacion, 'pendiente'>;
      motivo?: string;
    }) => performanceApi.responderObjetivo(objetivo, estado, motivo),
    (objetivo) =>
      objetivo.estadoAceptacion === 'aceptado'
        ? 'Objetivo aceptado'
        : 'Objetivo rechazado: tu jefe verá el motivo',
  );

/** Las solicitudes de edición que le tocan a quien consulta: por aprobar y las suyas. */
export const useSolicitudesEdicion = () =>
  useQuery({
    queryKey: performanceKeys.solicitudesEdicion(),
    queryFn: () => performanceApi.solicitudesEdicion(),
  });

/** Pide editar un objetivo con el mes congelado: lo aprueba quien tiene el permiso. */
export const useSolicitarEdicion = () =>
  usePerformanceMutation(
    ({ objetivo, motivo }: { objetivo: number; motivo?: string }) =>
      performanceApi.solicitarEdicion(objetivo, motivo),
    'Solicitud de edición enviada',
  );

/** Aprueba o rechaza una solicitud de edición. */
export const useResolverEdicion = () =>
  usePerformanceMutation(
    ({
      solicitud,
      estado,
      comentario,
    }: {
      solicitud: number;
      estado: Extract<EstadoSolicitudEdicion, 'aprobada' | 'rechazada'>;
      comentario?: string;
    }) => performanceApi.resolverEdicion(solicitud, estado, comentario),
    (objetivo) =>
      objetivo.solicitudesEdicion[0]?.estado === 'aprobada'
        ? 'Edición aprobada: quien la pidió ya puede editar el objetivo'
        : 'Solicitud no aceptada: quien la pidió lo verá en el objetivo',
  );

/** La excepción del A9: solo People, y siempre hasta un día. */
export const useHabilitarEdicion = () =>
  usePerformanceMutation(
    ({
      periodo,
      habilitada,
      hasta,
      motivo,
    }: {
      periodo: string;
      habilitada: boolean;
      hasta?: string;
      motivo?: string;
    }) => performanceApi.habilitarEdicion(mesDe(periodo), habilitada, hasta, motivo),
    (datos) => datos.mensaje,
  );

export const useDescargarPlantilla = () =>
  usePerformanceMutation(() => performanceApi.descargarPlantilla(), 'Plantilla descargada');

export const useImportarObjetivos = () =>
  usePerformanceMutation(
    ({
      archivo,
      colaborador,
      periodo,
      modo,
    }: {
      archivo: File;
      colaborador: number;
      periodo: string;
      modo: 'agregar' | 'reemplazar';
    }) => performanceApi.importarObjetivos(archivo, colaborador, periodo, modo),
    (datos) => datos.message,
  );
