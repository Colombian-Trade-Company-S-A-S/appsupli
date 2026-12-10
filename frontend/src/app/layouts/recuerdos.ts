import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Lo que la plataforma recuerda de cada persona en este equipo: las páginas
 * que fijó en el menú y la última pantalla que abrió en cada app. Va en el
 * navegador, por persona, y no se le pide nada al backend.
 */
export interface PaginaRecordada {
  ruta: string;
  titulo: string;
  /** De dónde es: «Ventas Falabella» para «Metas». */
  contexto: string;
}

/** Más fijados no caben en el menú sin empujar las apps hacia abajo. */
export const MAXIMO_FIJADOS = 6;

interface Recuerdos {
  fijados: Record<number, PaginaRecordada[]>;
  /** Persona → código de app → la última pantalla que abrió en ella. */
  ultimas: Record<number, Record<string, PaginaRecordada>>;
  alternarFijado: (usuario: number, pagina: PaginaRecordada) => void;
  quitarFijado: (usuario: number, ruta: string) => void;
  recordarUltima: (usuario: number, app: string, pagina: PaginaRecordada) => void;
}

export const useRecuerdos = create<Recuerdos>()(
  persist(
    (set) => ({
      fijados: {},
      ultimas: {},
      alternarFijado: (usuario, pagina) =>
        set((estado) => {
          const propios = estado.fijados[usuario] ?? [];
          const yaEsta = propios.some((p) => p.ruta === pagina.ruta);
          const siguientes = yaEsta
            ? propios.filter((p) => p.ruta !== pagina.ruta)
            : [...propios, pagina].slice(-MAXIMO_FIJADOS);
          return { fijados: { ...estado.fijados, [usuario]: siguientes } };
        }),
      quitarFijado: (usuario, ruta) =>
        set((estado) => ({
          fijados: {
            ...estado.fijados,
            [usuario]: (estado.fijados[usuario] ?? []).filter((p) => p.ruta !== ruta),
          },
        })),
      recordarUltima: (usuario, app, pagina) =>
        set((estado) => {
          if (estado.ultimas[usuario]?.[app]?.ruta === pagina.ruta) return estado;
          return {
            ultimas: {
              ...estado.ultimas,
              [usuario]: { ...estado.ultimas[usuario], [app]: pagina },
            },
          };
        }),
    }),
    { name: 'supli.recuerdos' },
  ),
);

const SIN_FIJADOS: PaginaRecordada[] = [];
const SIN_ULTIMAS: Record<string, PaginaRecordada> = {};

export const useFijados = (usuario: number | undefined) =>
  useRecuerdos((estado) => (usuario ? (estado.fijados[usuario] ?? SIN_FIJADOS) : SIN_FIJADOS));

export const useUltimas = (usuario: number | undefined) =>
  useRecuerdos((estado) => (usuario ? (estado.ultimas[usuario] ?? SIN_ULTIMAS) : SIN_ULTIMAS));
