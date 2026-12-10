import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui';
import { esMac } from './CommandPalette';
import { useShellUi } from './shellUi';

const MOD = esMac ? '⌘' : 'Ctrl';

/** Lo que se ve en la ayuda. Las secuencias van tecla por tecla: «G» y luego «I». */
const ATAJOS: Array<{ teclas: string[][]; que: string }> = [
  { teclas: [[MOD, 'K']], que: 'Buscar pantallas y acciones' },
  { teclas: [[MOD, 'B']], que: 'Abrir o recoger el menú' },
  { teclas: [['G'], ['I']], que: 'Ir al inicio' },
  { teclas: [['G'], ['P']], que: 'Ir a mi perfil' },
  { teclas: [['G'], ['N']], que: 'Ver pendientes y novedades' },
  { teclas: [['?']], que: 'Ver esta ayuda' },
  { teclas: [['Esc']], que: 'Cerrar una ventana o un menú' },
];

/** Tiempo para la segunda tecla de una secuencia («G» y luego «I»). */
const VENTANA_SECUENCIA_MS = 1200;

/** Si el foco está donde se escribe: ahí las letras son texto, no atajos. */
function escribiendo(objetivo: EventTarget | null): boolean {
  if (!(objetivo instanceof HTMLElement)) return false;
  return (
    objetivo.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(objetivo.tagName) ||
    objetivo.getAttribute('role') === 'combobox'
  );
}

/**
 * Los atajos globales de una sola tecla. Un solo listener para todos; cuesta
 * nada mientras no se presione una tecla.
 */
export function useAtajosGlobales() {
  const navigate = useNavigate();
  const { setAtajos, abrirCampana } = useShellUi();

  useEffect(() => {
    let esperandoSegunda = 0;

    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.metaKey || evento.ctrlKey || evento.altKey || escribiendo(evento.target)) return;
      if (evento.key === '?') {
        evento.preventDefault();
        setAtajos(true);
        return;
      }
      const tecla = evento.key.toLowerCase();
      if (esperandoSegunda && Date.now() - esperandoSegunda < VENTANA_SECUENCIA_MS) {
        esperandoSegunda = 0;
        const destinos: Record<string, () => void> = {
          i: () => navigate('/inicio', { viewTransition: true }),
          p: () => navigate('/inicio/perfil', { viewTransition: true }),
          n: () => abrirCampana(),
        };
        destinos[tecla]?.();
        return;
      }
      esperandoSegunda = tecla === 'g' ? Date.now() : 0;
    };

    document.addEventListener('keydown', alPresionar);
    return () => document.removeEventListener('keydown', alPresionar);
  }, [navigate, setAtajos, abrirCampana]);
}

export function Tecla({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-b-2 bg-muted/50 px-1.5 font-sans text-xs font-medium text-foreground">
      {children}
    </kbd>
  );
}

/** La ayuda de atajos: se abre con «?» o desde el menú de la foto. */
export function AyudaAtajos() {
  const { atajos, setAtajos } = useShellUi();
  return (
    <Dialog open={atajos} onOpenChange={setAtajos}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Atajos de teclado</DialogTitle>
          <DialogDescription>
            Para moverte por appsupli sin soltar el teclado. Las letras solas no funcionan mientras
            escribes en un campo.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y rounded-lg border">
          {ATAJOS.map(({ teclas, que }) => (
            <li key={que} className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm">
              <span>{que}</span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                {teclas.map((grupo, i) => (
                  <span key={grupo.join('+')} className="flex items-center gap-1">
                    {i > 0 && <span className="px-0.5">luego</span>}
                    {grupo.map((tecla) => (
                      <Tecla key={tecla}>{tecla}</Tecla>
                    ))}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
