import { useRef, type PointerEvent } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, BarChart3Icon, LayoutGridIcon, TrophyIcon } from 'lucide-react';
import { authApi } from '@/core/auth/auth.api';
import { useForceTheme } from '@/shared/hooks';
import { cn } from '@/shared/lib/utils';
import { Cuadricula, Marca } from './Marca';

/**
 * Si el servidor ya contestó, discreto en la esquina: un punto y dos
 * palabras. En Render el plan gratis lo duerme; así la persona sabe si la
 * espera es de él y no de su clave. Es la misma consulta del login.
 */
function EstadoServidor() {
  const { isPending, isError } = useQuery({
    queryKey: ['auth', 'ingreso'],
    queryFn: authApi.ingreso,
    staleTime: Infinity,
  });
  const texto = isPending ? 'Conectando…' : isError ? 'Sin conexión' : 'Servidor listo';

  return (
    <span
      role="status"
      className="flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground"
    >
      <span className="relative flex size-2">
        {isPending && (
          <span className="absolute inset-0 animate-ping rounded-full bg-[#a66bff]/60 motion-reduce:animate-none" />
        )}
        <span
          className={cn(
            'relative size-2 rounded-full transition-colors duration-500',
            isPending && 'bg-[#a66bff]',
            !isPending && !isError && 'bg-[#83e6ff] shadow-[0_0_8px_#83e6ff]',
            isError && 'bg-destructive',
          )}
        />
      </span>
      {texto}
    </span>
  );
}

const HERRAMIENTAS = [
  {
    icono: BarChart3Icon,
    titulo: 'Supli Performance',
    corto: 'Define, consulta y realiza seguimiento a tus objetivos y resultados.',
  },
  {
    icono: TrophyIcon,
    titulo: 'Supli Challenge',
    corto: 'Participa en retos que fortalecen la colaboración y la cultura Supli.',
  },
  {
    icono: LayoutGridIcon,
    titulo: 'Herramientas para toda la compañía',
    corto:
      'Consulta y utiliza las soluciones que apoyan el trabajo, la colaboración y el crecimiento de Supli.',
  },
];

/**
 * Layout del login. Siempre en oscuro, igual que el resto del sitio público.
 *
 * El formulario va a la izquierda; a la derecha, en pantallas grandes, un
 * panel con el degradado de marca que cuenta qué hay detrás. En celular el panel
 * se oculta: ahí lo único que importa es entrar.
 *
 * Ocupa exactamente la pantalla (`h-dvh`): nada de scroll para entrar. Solo en
 * una pantalla muy baja la columna del formulario se desplaza por dentro.
 */
export function AuthLayout() {
  useForceTheme('dark');
  const panel = useRef<HTMLElement>(null);
  const cuadro = useRef(0);

  // El paralaje escribe dos variables CSS en el panel, una vez por cuadro y
  // sin pasar por React: mover el mouse no vuelve a pintar el formulario.
  const seguirPuntero = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse') return;
    const { clientX, clientY } = event;
    cancelAnimationFrame(cuadro.current);
    cuadro.current = requestAnimationFrame(() => {
      const el = panel.current;
      if (!el) return;
      const caja = el.getBoundingClientRect();
      el.style.setProperty('--px', (((clientX - caja.left) / caja.width) * 2 - 1).toFixed(3));
      el.style.setProperty('--py', (((clientY - caja.top) / caja.height) * 2 - 1).toFixed(3));
    });
  };
  const soltarPuntero = () => {
    cancelAnimationFrame(cuadro.current);
    panel.current?.style.setProperty('--px', '0');
    panel.current?.style.setProperty('--py', '0');
  };

  return (
    <div className="grid h-dvh overflow-hidden lg:grid-cols-[1fr_1.1fr]">
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-5 md:px-10 md:py-7">
        <div className="flex items-center justify-between gap-4">
          <Link to="/" aria-label="Ir al inicio">
            <Marca />
          </Link>
          <EstadoServidor />
        </div>

        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">
            <Outlet />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <Link
            to="/"
            className="flex items-center gap-1.5 transition-colors hover:text-foreground"
          >
            <ArrowLeftIcon className="size-3.5" />
            Volver al inicio
          </Link>
          <span>© {new Date().getFullYear()} Supli. Uso interno.</span>
        </div>
      </div>

      <aside
        ref={panel}
        onPointerMove={seguirPuntero}
        onPointerLeave={soltarPuntero}
        className="relative isolate hidden min-h-0 flex-col justify-between gap-6 overflow-hidden bg-brand-gradient p-10 text-white lg:flex"
      >
        <Cuadricula invertida />
        {/* Aurora: tres manchas de luz de la paleta que derivan despacio y se
            corren un poco con el mouse (al revés del contenido: da fondo). */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 transition-transform duration-700 ease-out will-change-transform motion-reduce:transform-none!"
          style={{
            transform: 'translate3d(calc(var(--px, 0) * -28px), calc(var(--py, 0) * -28px), 0)',
          }}
        >
          <div className="absolute -top-32 -left-24 size-[28rem] animate-aurora-a rounded-full bg-[#83e6ff]/25 blur-3xl" />
          <div className="absolute top-1/3 -right-32 size-[30rem] animate-aurora-b rounded-full bg-[#3b6dff]/35 blur-3xl" />
          <div className="absolute -bottom-40 left-1/4 size-[26rem] animate-aurora-a rounded-full bg-[#0a0818]/40 blur-3xl [animation-delay:-9s]" />
        </div>

        <span className="self-start rounded-full border border-white/20 px-3 py-1 text-xs text-white/80 backdrop-blur-sm">
          El ecosistema digital de Supli OS
        </span>

        <div
          className="flex max-w-lg flex-col gap-6 transition-transform duration-700 ease-out motion-reduce:transform-none!"
          style={{
            transform: 'translate3d(calc(var(--px, 0) * 10px), calc(var(--py, 0) * 10px), 0)',
          }}
        >
          <div className="flex flex-col gap-3">
            <h2 className="text-3xl font-semibold tracking-tight text-balance">
              Un ecosistema digital
              <br />
              que crece contigo.
            </h2>
            <p className="text-white/75 text-pretty">
              Accede a herramientas que impulsan tu desarrollo y fortalecen la colaboración en
              Supli.
            </p>
          </div>

          <ul className="flex flex-col gap-3">
            {HERRAMIENTAS.map(({ icono: Icono, titulo, corto }) => (
              <li key={titulo} className="flex items-center gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Icono className="size-5" />
                </span>
                <div className="flex flex-col">
                  <span className="font-medium">{titulo}</span>
                  <span className="text-sm text-white/70">{corto}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
