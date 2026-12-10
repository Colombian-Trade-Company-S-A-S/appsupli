import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  DownloadIcon,
  KeyboardIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SparklesIcon,
  SunIcon,
  UserIcon,
} from 'lucide-react';
import { authApi, urlFotoDe, useAuth } from '@/core/auth';
import { useAppearanceEffect, useAppearanceStore, type Theme } from '@/shared/hooks';
import { instalar, useInstalacion } from '@/shared/lib/instalar';
import { ErrorBoundary } from '@/shared/components/feedback';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Separator,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/shared/components/ui';
import { AppSidebar } from './AppSidebar';
import { AyudaAtajos, useAtajosGlobales } from './AtajosTeclado';
import { BarraCarga } from './BarraCarga';
import { Campana } from './Campana';
import { BotonPaleta, CommandPalette, usePaletaDeComandos } from './CommandPalette';
import { AvisoInstalarApp } from './InstalarApp';
import { MigasDePan } from './MigasDePan';
import { NavegacionMovil } from './NavegacionMovil';
import { useNovedadesSinVer } from './novedades';
import { useRecuerdos } from './recuerdos';
import { appDeRuta, appsPorRuta, migasDe, raizDe, tituloDe } from './rutas';
import { useShellUi } from './shellUi';

/** Layout privado: sidebar + barra superior. Aquí sí se puede cambiar el tema. */
export function AppLayout() {
  useAppearanceEffect();
  useAtajosGlobales();
  useRecordarUltimaPantalla();
  const { abierta, setAbierta } = usePaletaDeComandos();
  const { pathname } = useLocation();
  // La entrada se anima al cambiar de app o de pantalla principal, no en cada
  // pestaña: la clave llega hasta el tercer tramo (/inicio/<app>/<sección>).
  const seccion = pathname.split('/').slice(0, 4).join('/');

  return (
    <SidebarProvider>
      <BarraCarga />
      <AppSidebar />
      <CommandPalette abierta={abierta} onOpenChange={setAbierta} />
      <AyudaAtajos />
      {/* `min-w-0`: sin él, el inset es un flex item que no se deja encoger y
          cualquier contenido ancho (una tabla, una barra de pestañas) estira
          la página entera y la mete por debajo del sidebar fijo. */}
      <SidebarInset className="min-w-0">
        <AppHeader onBuscar={() => setAbierta(true)} />
        {/* En celular deja aire abajo para la barra de navegación. */}
        <main className="min-w-0 flex-1 p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6">
          <ErrorBoundary resetKey={pathname}>
            <div key={seccion} className="animate-entrada-pagina">
              <Outlet />
            </div>
          </ErrorBoundary>
        </main>
      </SidebarInset>
      <NavegacionMovil onBuscar={() => setAbierta(true)} />
      <AvisoInstalarApp />
    </SidebarProvider>
  );
}

/**
 * Recuerda la última pantalla que la persona abrió en cada app, para el
 * «Seguir en…» de las tarjetas del inicio. Solo escribe cuando cambia.
 */
function useRecordarUltimaPantalla() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const recordar = useRecuerdos((estado) => estado.recordarUltima);
  const apps = useMemo(() => appsPorRuta(user?.applications ?? []), [user?.applications]);

  useEffect(() => {
    if (!user) return;
    const app = appDeRuta(pathname, apps);
    const raiz = app && raizDe(app, user.applications);
    if (!raiz) return;
    // También la portada de la app: así, si volvió a ella, el inicio no ofrece
    // «Seguir en…» una pantalla que ya dejó (ahí la tarjeta basta).
    recordar(user.id, raiz.code, { ruta: pathname, ...tituloDe(migasDe(pathname, apps)) });
  }, [pathname, apps, user, recordar]);
}

/** Administración y todo lo que cuelga de ella (detalle de usuarios, de apps…). */
const EN_ADMINISTRACION = /^\/inicio\/admin(\/|$)/;
const DURACION_AVISO_MS = 5000;

/**
 * Administración necesita ancho (tablas, el reparto de accesos): al entrar, el
 * menú se colapsa y, por unos segundos, se señala el botón que lo abre y lo
 * cierra. Al salir vuelve como estaba. En celular el menú ya va cerrado.
 */
function useMenuEnAdministracion() {
  const { pathname } = useLocation();
  const { open, setOpen, isMobile } = useSidebar();
  const [aviso, setAviso] = useState(false);
  // Cómo estaba el menú al entrar; null: fuera de Administración.
  const antesDeEntrar = useRef<boolean | null>(null);
  const enAdmin = EN_ADMINISTRACION.test(pathname);

  const alCambiarDeSeccion = useEffectEvent((dentro: boolean) => {
    if (isMobile) return;
    if (dentro && antesDeEntrar.current === null) {
      antesDeEntrar.current = open;
      if (open) {
        setOpen(false);
        setAviso(true);
      }
    } else if (!dentro && antesDeEntrar.current !== null) {
      if (antesDeEntrar.current) setOpen(true);
      antesDeEntrar.current = null;
      setAviso(false);
    }
  });

  // Solo al entrar o salir de Administración, no al moverse dentro de ella.
  // Un `useEffectEvent` no va en las dependencias; el plugin de lint instalado
  // todavía no lo reconoce.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => alCambiarDeSeccion(enAdmin), [enAdmin]);

  useEffect(() => {
    if (!aviso) return;
    const temporizador = window.setTimeout(() => setAviso(false), DURACION_AVISO_MS);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  return { aviso, cerrarAviso: () => setAviso(false) };
}

/**
 * La barra de arriba: transparente en el tope y con fondo al bajar (ver
 * `.cabecera-dinamica`), con la ruta de navegación a la izquierda y, a la
 * derecha, la búsqueda, la campana y el menú de la persona.
 */
function AppHeader({ onBuscar }: { onBuscar: () => void }) {
  const { aviso, cerrarAviso } = useMenuEnAdministracion();

  return (
    <header className="cabecera-dinamica sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 px-4">
      <span className="relative flex">
        <SidebarTrigger onClick={cerrarAviso} />
        {aviso && (
          <>
            {/* Un aro que late sobre el botón… */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 animate-ping rounded-md ring-2 ring-primary motion-reduce:animate-none"
            />
            {/* …y un globo que dice para qué sirve. */}
            <span
              role="status"
              className="absolute top-1/2 left-full z-20 ml-3 flex -translate-y-1/2 animate-in items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium whitespace-nowrap text-primary-foreground shadow-lg duration-300 fade-in-0 slide-in-from-left-2"
            >
              <span
                aria-hidden
                className="absolute top-1/2 -left-1 size-2 -translate-y-1/2 rotate-45 bg-primary"
              />
              <ArrowLeftIcon className="size-3.5 motion-safe:animate-pulse" />
              Con este botón abres y cierras el menú
            </span>
          </>
        )}
      </span>
      <Separator orientation="vertical" className="mr-1 h-4" />
      <div className="min-w-0 flex-1">
        <MigasDePan />
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <BotonPaleta onClick={onBuscar} />
        <Campana />
        <MenuPersona />
      </div>
    </header>
  );
}

const TEMAS: Array<{ value: Theme; label: string; icono: typeof SunIcon }> = [
  { value: 'light', label: 'Claro', icono: SunIcon },
  { value: 'dark', label: 'Oscuro', icono: MoonIcon },
  { value: 'system', label: 'Como el sistema', icono: MonitorIcon },
];

/** El menú de la foto: el perfil, el tema, la ayuda y salir. */
function MenuPersona() {
  const { user, logout, setUser } = useAuth();
  const navigate = useNavigate();
  const { theme, set } = useAppearanceStore();
  const { abrirCampana, setAtajos } = useShellUi();
  const novedadesSinVer = useNovedadesSinVer();
  const { instalada, puede } = useInstalacion();

  const salir = async () => {
    await logout();
    navigate('/login', { replace: true, viewTransition: true });
  };

  // Igual que en Apariencia: se ve al instante y se guarda en la cuenta.
  const cambiarTema = async (tema: Theme) => {
    const anterior = theme;
    set({ theme: tema });
    try {
      setUser(await authApi.updatePreferences({ theme: tema }));
    } catch {
      set({ theme: anterior });
    }
  };

  const instalarApp = async () => {
    if ((await instalar()) !== 'accepted') return;
    try {
      setUser(await authApi.decidirInstalacion('instalada'));
    } catch {
      // Sin guardar, el aviso de instalar seguirá saliendo: no rompe nada.
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" className="h-auto gap-2 px-1.5 py-1.5 sm:px-2.5">
            <Avatar className="size-7">
              <AvatarImage src={urlFotoDe(user)} alt="" />
              <AvatarFallback>{user?.fullName.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 text-left leading-tight lg:grid">
              <span className="truncate text-sm font-medium">{user?.fullName}</span>
              <span className="truncate text-xs text-muted-foreground">{user?.position}</span>
            </span>
            <ChevronDownIcon data-icon="inline-end" className="hidden sm:block" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-64">
        {/* Base UI exige que el label viva dentro de su propio grupo. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-3 py-2">
            <Avatar className="size-9">
              <AvatarImage src={urlFotoDe(user)} alt="" />
              <AvatarFallback>{user?.fullName.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 leading-tight">
              <span className="truncate text-sm font-medium text-foreground">{user?.fullName}</span>
              <span className="truncate text-xs font-normal">{user?.email}</span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => navigate('/inicio/perfil', { viewTransition: true })}>
            <UserIcon />
            Mi perfil
            <DropdownMenuShortcut>G P</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => abrirCampana('novedades')}>
            <SparklesIcon />
            Novedades
            {novedadesSinVer > 0 && (
              <span className="ml-auto rounded-full bg-[#83e6ff]/15 px-1.5 text-[10px] font-semibold text-[#3b6dff] tabular-nums dark:text-[#83e6ff]">
                {novedadesSinVer} nueva{novedadesSinVer === 1 ? '' : 's'}
              </span>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setAtajos(true)}>
            <KeyboardIcon />
            Atajos de teclado
            <DropdownMenuShortcut>?</DropdownMenuShortcut>
          </DropdownMenuItem>
          {!instalada && puede && (
            <DropdownMenuItem onClick={() => void instalarApp()}>
              <DownloadIcon />
              Instalar app
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs">Tema</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={theme}
            onValueChange={(valor) => void cambiarTema(valor as Theme)}
          >
            {TEMAS.map(({ value, label, icono: Icono }) => (
              <DropdownMenuRadioItem key={value} value={value}>
                <Icono />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem variant="destructive" onClick={() => void salir()}>
            <LogOutIcon />
            Cerrar sesión
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
