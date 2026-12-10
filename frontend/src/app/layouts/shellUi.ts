import { create } from 'zustand';

/**
 * Lo que se abre desde varios lugares del shell: la campana (desde su botón,
 * el menú de la foto o el pie del menú) y la ayuda de atajos (desde el menú de
 * la foto o con «?»).
 */
export type PestanaCampana = 'pendientes' | 'novedades';

interface ShellUi {
  campana: boolean;
  pestana: PestanaCampana;
  atajos: boolean;
  abrirCampana: (pestana?: PestanaCampana) => void;
  setCampana: (abierta: boolean) => void;
  setPestana: (pestana: PestanaCampana) => void;
  setAtajos: (abierta: boolean) => void;
}

export const useShellUi = create<ShellUi>((set) => ({
  campana: false,
  pestana: 'pendientes',
  atajos: false,
  abrirCampana: (pestana = 'pendientes') => set({ campana: true, pestana }),
  setCampana: (campana) => set({ campana }),
  setPestana: (pestana) => set({ pestana }),
  setAtajos: (atajos) => set({ atajos }),
}));
