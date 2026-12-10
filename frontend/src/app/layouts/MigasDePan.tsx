import { Fragment, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRightIcon, PinIcon, PinOffIcon } from 'lucide-react';
import { useAuth } from '@/core/auth';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui';
import { cn } from '@/shared/lib/utils';
import { MAXIMO_FIJADOS, useFijados, useRecuerdos } from './recuerdos';
import { appsPorRuta, migasDe, tituloDe } from './rutas';

/** Las migas de la pantalla actual, con los nombres de las apps de la persona. */
export function useMigas() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const apps = useMemo(() => appsPorRuta(user?.applications ?? []), [user?.applications]);
  return useMemo(() => migasDe(pathname, apps), [pathname, apps]);
}

/**
 * La ruta de navegación: «Inicio › BI Trade › Ventas Falabella › Metas», con
 * cada tramo que es una pantalla como enlace. En el celular solo caben las dos
 * últimas; lo de antes se resume en «…».
 */
export function MigasDePan() {
  const migas = useMigas();
  if (migas.length <= 1) return null;
  const ocultas = migas.length - 2;

  return (
    <nav aria-label="Ruta de navegación" className="flex min-w-0 items-center gap-1">
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        {ocultas > 0 && (
          <li className="flex items-center gap-1 text-muted-foreground sm:hidden" aria-hidden>
            …
            <ChevronRightIcon className="size-3.5 shrink-0 opacity-60" />
          </li>
        )}
        {migas.map((miga, i) => {
          const ultima = i === migas.length - 1;
          return (
            <Fragment key={miga.ruta}>
              <li
                className={cn(
                  'flex min-w-0 items-center',
                  // En el celular, solo las dos últimas.
                  i < ocultas && 'hidden sm:flex',
                  // Las de en medio ceden primero cuando no hay espacio.
                  !ultima && 'shrink',
                )}
              >
                {ultima ? (
                  <span aria-current="page" className="truncate font-medium text-foreground">
                    {miga.titulo}
                  </span>
                ) : miga.enlace ? (
                  <Link
                    to={miga.ruta}
                    className="truncate rounded-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {miga.titulo}
                  </Link>
                ) : (
                  <span className="truncate text-muted-foreground">{miga.titulo}</span>
                )}
              </li>
              {!ultima && (
                <li
                  aria-hidden
                  className={cn('flex shrink-0 items-center', i < ocultas && 'hidden sm:flex')}
                >
                  <ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
      <BotonFijar />
    </nav>
  );
}

/** Fija la pantalla actual en el menú, o la quita. */
function BotonFijar() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const migas = useMigas();
  const fijados = useFijados(user?.id);
  const alternar = useRecuerdos((estado) => estado.alternarFijado);
  if (!user) return null;

  const fijada = fijados.some((p) => p.ruta === pathname);
  const lleno = !fijada && fijados.length >= MAXIMO_FIJADOS;
  const texto = fijada
    ? 'Quitar de fijados'
    : lleno
      ? `Fijar (reemplaza la más antigua de ${MAXIMO_FIJADOS})`
      : 'Fijar en el menú';

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-pressed={fijada}
            aria-label={texto}
            onClick={() => alternar(user.id, { ruta: pathname, ...tituloDe(migas) })}
            className={cn(
              'ml-1 hidden size-7 shrink-0 items-center justify-center rounded-md transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 sm:inline-flex',
              fijada ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
            )}
          />
        }
      >
        {fijada ? <PinOffIcon className="size-3.5" /> : <PinIcon className="size-3.5" />}
      </TooltipTrigger>
      <TooltipContent>{texto}</TooltipContent>
    </Tooltip>
  );
}
