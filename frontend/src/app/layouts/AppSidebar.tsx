import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronRightIcon,
  HomeIcon,
  PinIcon,
  PinOffIcon,
  SparklesIcon,
  UserIcon,
} from 'lucide-react';
import { useAuth } from '@/core/auth';
import type { Application } from '@/core/auth/types';
import { iconoDeApp } from '@/shared/lib/appIcons';
import { cn } from '@/shared/lib/utils';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from '@/shared/components/ui';
import { BotonInstalar } from './BotonInstalar';
import { IconoMarca, Logo } from './Marca';
import { pendientesPorApp, useMiDia } from './miDia';
import { useNovedadesSinVer } from './novedades';
import { useFijados, useRecuerdos, type PaginaRecordada } from './recuerdos';
import { appDeRuta, appsPorRuta } from './rutas';
import { useShellUi } from './shellUi';

const GENERAL = [
  { label: 'Inicio', to: '/inicio', icon: HomeIcon },
  { label: 'Mi perfil', to: '/inicio/perfil', icon: UserIcon },
];

/**
 * En qué grupo del menú va cada app, por su código y en este orden. Lo que no
 * esté aquí cae en «Aplicaciones», así una app nueva aparece sin tocar esto.
 */
const APPS_GENERALES = ['admin'];
const TRAMITES = ['supli-performance', 'supli-challenge'];

const ordenarPor = (codigos: string[]) => (a: Application, b: Application) =>
  codigos.indexOf(a.code) - codigos.indexOf(b.code);

/** Si la ruta está en esa pantalla o en algo que cuelga de ella. */
const estaEn = (pathname: string, ruta: string) =>
  pathname === ruta || pathname.startsWith(`${ruta}/`);

export function AppSidebar() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  const { data: dia } = useMiDia();
  const pendientes = useMemo(() => pendientesPorApp(dia?.pendientes), [dia?.pendientes]);
  // Un nodo en estado (no un ref) para que el indicador se entere cuando el
  // contenido aparece: en celular solo existe con el menú abierto.
  const [contenido, setContenido] = useState<HTMLDivElement | null>(null);

  const close = () => isMobile && setOpenMobile(false);

  // Un sub-módulo va dentro de su app: si además llegara suelto, no se repite.
  const todas = user?.applications ?? [];
  const hijos = new Set(todas.flatMap((app) => (app.children ?? []).map((hijo) => hijo.code)));
  const apps = todas.filter((app) => !hijos.has(app.code));

  const generales = apps
    .filter((app) => APPS_GENERALES.includes(app.code))
    .sort(ordenarPor(APPS_GENERALES));
  const tramites = apps.filter((app) => TRAMITES.includes(app.code)).sort(ordenarPor(TRAMITES));
  const aplicaciones = apps.filter(
    (app) => !APPS_GENERALES.includes(app.code) && !TRAMITES.includes(app.code),
  );
  const props = { pathname, onNavegar: close, pendientes };

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link to="/inicio" />}>
              <IconoMarca />
              <Logo className="text-lg" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent ref={setContenido} className="relative">
        <IndicadorActivo contenedor={contenido} />
        <SidebarGroup>
          <SidebarGroupLabel>General</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {GENERAL.map(({ label, to, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    isActive={pathname === to}
                    tooltip={label}
                    onClick={close}
                    render={<Link to={to} />}
                  >
                    <Icon />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
              {generales.map((app) => (
                <ItemApp key={app.code} app={app} {...props} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <Fijados apps={todas} onNavegar={close} pathname={pathname} />
        <GrupoApps titulo="Cultura y desempeño" apps={tramites} {...props} />
        <GrupoApps titulo="Aplicaciones" apps={aplicaciones} {...props} />
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <BotonNovedades onAbrir={close} />
          <BotonInstalar />
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/**
 * Una sola rayita con el degradado de la marca que se desliza hasta la opción
 * activa (la del sub-módulo si está a la vista, si no la de su app). Se mueve
 * con `transform` y se mide solo cuando algo cambia: la ruta, el tamaño de las
 * listas (al desplegar una app) o el modo del menú.
 */
function IndicadorActivo({ contenedor }: { contenedor: HTMLDivElement | null }) {
  const barra = useRef<HTMLSpanElement>(null);
  const { pathname } = useLocation();
  const { state } = useSidebar();

  useLayoutEffect(() => {
    const el = barra.current;
    if (!contenedor || !el) return;
    let cuadro = 0;
    let colocada = false;

    const visible = (nodo: HTMLElement) =>
      nodo.getClientRects().length > 0 && nodo.offsetHeight > 0;
    const colocar = () => {
      const activos = [
        ...contenedor.querySelectorAll<HTMLElement>(
          '[data-sidebar="menu-sub-button"][data-active]',
        ),
        ...contenedor.querySelectorAll<HTMLElement>('[data-sidebar="menu-button"][data-active]'),
      ].filter(visible);
      const activo = activos[0];
      if (!activo) {
        el.style.opacity = '0';
        return;
      }
      const caja = contenedor.getBoundingClientRect();
      const suya = activo.getBoundingClientRect();
      const arriba = suya.top - caja.top + contenedor.scrollTop;
      // La primera vez aparece en su sitio, sin viajar desde arriba.
      if (!colocada) el.style.transition = 'none';
      el.style.transform = `translateY(${arriba + 6}px)`;
      el.style.height = `${Math.max(suya.height - 12, 12)}px`;
      el.style.opacity = '1';
      if (!colocada) {
        void el.offsetHeight;
        el.style.transition = '';
        colocada = true;
      }
    };
    const medir = () => {
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(colocar);
    };

    medir();
    const observador = new ResizeObserver(medir);
    contenedor
      .querySelectorAll('[data-sidebar="menu"]')
      .forEach((lista) => observador.observe(lista));
    return () => {
      cancelAnimationFrame(cuadro);
      observador.disconnect();
    };
  }, [contenedor, pathname, state]);

  return (
    <span
      ref={barra}
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 z-10 w-[3px] rounded-r-full bg-linear-to-b from-[#a66bff] to-[#3b6dff] opacity-0 shadow-[0_0_10px_#a66bff99] transition-[transform,height,opacity] duration-300 ease-out motion-reduce:transition-none"
    />
  );
}

interface PropsItem {
  pathname: string;
  onNavegar: () => void;
  /** Cuántos pendientes hay en cada app, por su código. */
  pendientes: Record<string, number>;
}

function GrupoApps({
  titulo,
  apps,
  ...props
}: PropsItem & { titulo: string; apps: Application[] }) {
  if (apps.length === 0) return null;
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{titulo}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {apps.map((app) => (
            <ItemApp key={app.code} app={app} {...props} />
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** El número de pendientes al lado de la app; con el menú recogido, un punto. */
function Contador({ cantidad }: { cantidad: number }) {
  if (cantidad <= 0) return null;
  return (
    <>
      <span
        aria-label={`${cantidad} pendiente${cantidad === 1 ? '' : 's'}`}
        className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-gradient px-1.5 text-[10px] font-semibold text-white tabular-nums group-data-[collapsible=icon]:hidden"
      >
        {cantidad > 99 ? '99+' : cantidad}
      </span>
      <span
        aria-hidden
        className="absolute top-1 right-1 hidden size-2 rounded-full bg-[#a66bff] ring-2 ring-sidebar group-data-[collapsible=icon]:block"
      />
    </>
  );
}

/**
 * Una app del menú. Si tiene sub-módulos —Supli Performance— toda la fila es
 * el botón que despliega y recoge, con la flecha a la derecha: no hay que
 * atinarle a un ícono pequeño. Arranca abierta cuando se está dentro de ella.
 *
 * Con el sidebar recogido en íconos no hay dónde desplegar: ahí los
 * sub-módulos salen en un menú flotante a la derecha al pasar el mouse.
 */
function ItemApp({ app, pathname, onNavegar, pendientes }: PropsItem & { app: Application }) {
  const { state, isMobile } = useSidebar();
  const Icon = iconoDeApp(app.icon);
  const hijos = app.children ?? [];
  // Un sub-módulo puede vivir fuera de la ruta de su app (Valoración).
  const dentro = [app, ...hijos].some((a) => estaEn(pathname, a.basePath));
  const soloIconos = state === 'collapsed' && !isMobile;
  const cantidad = [app, ...hijos].reduce((total, a) => total + (pendientes[a.code] ?? 0), 0);

  if (hijos.length === 0) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={dentro}
          tooltip={
            cantidad > 0
              ? `${app.name} · ${cantidad} pendiente${cantidad === 1 ? '' : 's'}`
              : app.name
          }
          onClick={onNavegar}
          render={<Link to={app.basePath} />}
        >
          <Icon />
          <span className="truncate">{app.name}</span>
          <Contador cantidad={cantidad} />
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  if (soloIconos)
    return (
      <ItemFlotante
        app={app}
        hijos={hijos}
        dentro={dentro}
        cantidad={cantidad}
        pendientes={pendientes}
        pathname={pathname}
      />
    );

  return (
    <Collapsible defaultOpen={dentro} render={<SidebarMenuItem />}>
      <CollapsibleTrigger
        render={<SidebarMenuButton tooltip={app.name} className="group/despliegue" />}
      >
        <Icon />
        <span className="truncate">{app.name}</span>
        <Contador cantidad={cantidad} />
        <ChevronRightIcon
          className={cn(
            'transition-transform duration-200 group-data-[panel-open]/despliegue:rotate-90 motion-reduce:transition-none',
            cantidad === 0 && 'ml-auto',
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub>
          {hijos.map((hijo) => (
            <SidebarMenuSubItem key={hijo.code}>
              <SidebarMenuSubButton
                isActive={estaEn(pathname, hijo.basePath)}
                onClick={onNavegar}
                render={<Link to={hijo.basePath} />}
              >
                <span className="truncate">{hijo.name}</span>
                {(pendientes[hijo.code] ?? 0) > 0 && (
                  <span className="ml-auto text-[10px] font-semibold text-primary tabular-nums">
                    {pendientes[hijo.code]}
                  </span>
                )}
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Con el menú en íconos, los sub-módulos salen flotando a la derecha. */
function ItemFlotante({
  app,
  hijos,
  dentro,
  cantidad,
  pendientes,
  pathname,
}: {
  app: Application;
  hijos: Application[];
  dentro: boolean;
  cantidad: number;
  pendientes: Record<string, number>;
  pathname: string;
}) {
  const navigate = useNavigate();
  const Icon = iconoDeApp(app.icon);
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger
          openOnHover
          delay={80}
          render={<SidebarMenuButton isActive={dentro} aria-label={app.name} />}
        >
          <Icon />
          <span className="truncate">{app.name}</span>
          <Contador cantidad={cantidad} />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={10} className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{app.name}</DropdownMenuLabel>
            {hijos.map((hijo) => (
              <DropdownMenuItem
                key={hijo.code}
                onClick={() => navigate(hijo.basePath)}
                className={cn(
                  estaEn(pathname, hijo.basePath) && 'bg-accent font-medium text-accent-foreground',
                )}
              >
                {hijo.name}
                {(pendientes[hijo.code] ?? 0) > 0 && (
                  <span className="ml-auto text-[10px] font-semibold text-primary tabular-nums">
                    {pendientes[hijo.code]}
                  </span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

/**
 * Las pantallas que la persona fijó con el pin de la ruta de navegación. Van
 * con el ícono de su app y se quitan con el pin tachado al pasar el mouse.
 */
function Fijados({
  apps,
  pathname,
  onNavegar,
}: {
  apps: Application[];
  pathname: string;
  onNavegar: () => void;
}) {
  const { user } = useAuth();
  const fijados = useFijados(user?.id);
  const quitar = useRecuerdos((estado) => estado.quitarFijado);
  const porRuta = useMemo(() => appsPorRuta(apps), [apps]);
  if (!user || fijados.length === 0) return null;

  const iconoDe = (pagina: PaginaRecordada) => {
    if (estaEn(pagina.ruta, '/inicio/perfil')) return UserIcon;
    const app = appDeRuta(pagina.ruta, porRuta);
    return app ? iconoDeApp(app.icon) : PinIcon;
  };

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Fijados</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {fijados.map((pagina) => {
            const Icono = iconoDe(pagina);
            return (
              <SidebarMenuItem key={pagina.ruta}>
                <SidebarMenuButton
                  isActive={pathname === pagina.ruta}
                  tooltip={
                    pagina.contexto ? `${pagina.titulo} · ${pagina.contexto}` : pagina.titulo
                  }
                  onClick={onNavegar}
                  render={<Link to={pagina.ruta} />}
                >
                  <Icono />
                  <span className="truncate">
                    {pagina.titulo}
                    {pagina.contexto && (
                      <span className="ml-1 text-xs text-sidebar-foreground/55">
                        · {pagina.contexto}
                      </span>
                    )}
                  </span>
                </SidebarMenuButton>
                <SidebarMenuAction
                  showOnHover
                  aria-label={`Quitar ${pagina.titulo} de fijados`}
                  title="Quitar de fijados"
                  onClick={() => quitar(user.id, pagina.ruta)}
                >
                  <PinOffIcon />
                </SidebarMenuAction>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** «Novedades» al pie, con un punto cian si hay alguna sin ver. */
function BotonNovedades({ onAbrir }: { onAbrir: () => void }) {
  const sinVer = useNovedadesSinVer();
  const abrirCampana = useShellUi((estado) => estado.abrirCampana);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={sinVer > 0 ? `Novedades · ${sinVer} sin ver` : 'Novedades'}
        onClick={() => {
          onAbrir();
          abrirCampana('novedades');
        }}
      >
        <span className="relative flex">
          <SparklesIcon />
          {sinVer > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-[#83e6ff] shadow-[0_0_6px_#83e6ff] ring-2 ring-sidebar"
            />
          )}
        </span>
        <span>Novedades</span>
        {sinVer > 0 && (
          <span className="ml-auto rounded-full bg-[#83e6ff]/15 px-1.5 text-[10px] font-semibold text-[#3b6dff] tabular-nums group-data-[collapsible=icon]:hidden dark:text-[#83e6ff]">
            {sinVer} nueva{sinVer === 1 ? '' : 's'}
          </span>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
