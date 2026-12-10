import { memo, Suspense, useEffect, useId, useState, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightIcon,
  AtSignIcon,
  BuildingIcon,
  CalendarCheck2Icon,
  HistoryIcon,
  LayoutGridIcon,
  PhoneIcon,
  ShieldCheckIcon,
  UserIcon,
  UserRoundIcon,
  UsersIcon,
} from 'lucide-react';
import { aplanarApps, urlFotoDe, useAuth } from '@/core/auth';
import type { Application, User } from '@/core/auth/types';
import { iconoDeApp } from '@/shared/lib/appIcons';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Separator,
  Skeleton,
} from '@/shared/components/ui';
import { Kpi } from '@/shared/components/layout';
import { cn } from '@/shared/lib/utils';
import { AlDia, FilaPendiente } from '@/app/layouts/Campana';
import { BotonInstalarApp } from '@/app/layouts/InstalarApp';
import { Cuadricula } from '@/app/layouts/Marca';
import { useMiDia } from '@/app/layouts/miDia';
import { useUltimas, type PaginaRecordada } from '@/app/layouts/recuerdos';
import { useShellUi } from '@/app/layouts/shellUi';
import { KPIS_POR_APP, WIDGETS_POR_APP } from './widgets';

const saludo = (hora: number) => {
  if (hora < 12) return 'Buenos días';
  if (hora < 19) return 'Buenas tardes';
  return 'Buenas noches';
};

const TIPOS = { admin: 'Admin', lider: 'Líder', colaborador: 'Colaborador' } as const;

/**
 * El hero cambia de luz con el día, siempre dentro de la paleta: celeste y
 * azul en la mañana, morados en la tarde y el azul noche de siempre al final.
 */
const LUZ_DEL_DIA = {
  manana: { arriba: 'bg-[#83e6ff]/25', abajo: 'bg-[#3b6dff]/40' },
  tarde: { arriba: 'bg-[#a66bff]/30', abajo: 'bg-[#5932d7]/45' },
  noche: { arriba: 'bg-[#3b6dff]/35', abajo: 'bg-[#5932d7]/45' },
} as const;

const momentoDelDia = (hora: number): keyof typeof LUZ_DEL_DIA => {
  if (hora >= 5 && hora < 12) return 'manana';
  if (hora >= 12 && hora < 19) return 'tarde';
  return 'noche';
};

export default function HomePage() {
  const { user } = useAuth();
  const ultimas = useUltimas(user?.id);
  if (!user) return null;

  const aplicaciones = user.applications;
  // Contenedores y sub-módulos: una tarjeta o un indicador puede venir de
  // cualquiera de los dos (la de Valoración vive dentro de Supli Performance).
  const todas = aplanarApps(aplicaciones);
  // Cada módulo aporta su propia tarjeta; el home solo pide las que
  // corresponden a las apps que esta persona tiene asignadas.
  const widgets = todas
    .map((app) => ({ code: app.code, Widget: WIDGETS_POR_APP[app.code] }))
    .filter((entrada): entrada is { code: string; Widget: NonNullable<typeof entrada.Widget> } =>
      Boolean(entrada.Widget),
    );

  const kpis = todas
    .map(({ code }) => ({ code, Kpis: KPIS_POR_APP[code] }))
    .filter((entrada): entrada is { code: string; Kpis: NonNullable<typeof entrada.Kpis> } =>
      Boolean(entrada.Kpis),
    );

  return (
    <div className="flex flex-col gap-6">
      <Bienvenida usuario={user} />

      <section
        aria-label="Tu día e indicadores"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <TuDia />
        {user.teamCount > 0 && (
          <Kpi
            label="A tu cargo"
            value={user.teamCount}
            hint={`Persona${user.teamCount === 1 ? '' : 's'} en tu equipo`}
            extra={<UsersIcon className="size-4 text-muted-foreground" />}
          />
        )}
        {kpis.map(({ code, Kpis }) => (
          <Suspense key={code} fallback={<Skeleton className="h-28 w-full rounded-xl" />}>
            <Kpis />
          </Suspense>
        ))}
      </section>

      {/*
        Dos mitades iguales que ocupan todo el ancho, y las apps debajo. Al ser
        hermanas del mismo grid, las dos tarjetas quedan a la misma altura sin
        tener que forzar nada.
      */}
      <div className="grid gap-6 lg:grid-cols-2">
        {widgets.length > 0 && (
          <div className="grid min-w-0 gap-6 [grid-auto-rows:minmax(min-content,1fr)]">
            {widgets.map(({ code, Widget }) => (
              <Suspense key={code} fallback={<Skeleton className="h-full min-h-56 w-full" />}>
                <Widget />
              </Suspense>
            ))}
          </div>
        )}

        {/* Sin widgets la ficha se quedaría sola en media pantalla: ahí toma
            todo el ancho y reparte sus datos en columnas. */}
        <TuCuenta usuario={user} ancha={widgets.length === 0} />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Tus aplicaciones</h2>

        {aplicaciones.length === 0 ? (
          <Card>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <LayoutGridIcon />
                </EmptyMedia>
                <EmptyTitle>Todavía no hay aplicaciones</EmptyTitle>
                <EmptyDescription>
                  {user.isAdmin
                    ? 'Créalas desde Administración y asígnalas a cada persona.'
                    : 'Cuando te asignen acceso a un área, aparecerá aquí y en el menú lateral.'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </Card>
        ) : (
          // `auto-fit` en vez de un número fijo de columnas: sean dos apps o
          // siete, siempre reparten el ancho completo en partes iguales.
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))]">
            {aplicaciones.map((app, i) => (
              <TarjetaApp
                key={app.code}
                app={app}
                indice={i}
                ultima={ultimas[app.code]?.ruta !== app.basePath ? ultimas[app.code] : undefined}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** Un toque de luz que sigue al mouse dentro de la tarjeta, sin pasar por React. */
const seguirLuz = (event: PointerEvent<HTMLElement>) => {
  if (event.pointerType !== 'mouse') return;
  const el = event.currentTarget;
  const caja = el.getBoundingClientRect();
  el.style.setProperty('--x', `${event.clientX - caja.left}px`);
  el.style.setProperty('--y', `${event.clientY - caja.top}px`);
};

/**
 * La tarjeta de una app. Toda ella abre la app (un enlace estirado sobre la
 * tarjeta) y, si la persona ya había entrado, abajo va «Seguir en…» directo a
 * la última pantalla que abrió.
 */
function TarjetaApp({
  app,
  indice,
  ultima,
}: {
  app: Application;
  indice: number;
  ultima?: PaginaRecordada;
}) {
  const Icono = iconoDeApp(app.icon);
  return (
    <Card
      onPointerMove={seguirLuz}
      style={{ '--i': indice } as React.CSSProperties}
      className="group relative isolate h-full animate-cascada overflow-hidden transition-[translate,box-shadow] duration-300 focus-within:ring-primary/40 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-primary/15 hover:ring-primary/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      {/* Toda la tarjeta abre la app. Va suelto y no dentro del título: el
          encabezado de la tarjeta es un contenedor y lo dejaría a su tamaño. */}
      <Link
        to={app.basePath}
        aria-label={`Abrir ${app.name}`}
        className="absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
      />
      {/* La luz que sigue al mouse, en el violeta de la marca. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-300 group-hover:opacity-100 [background:radial-gradient(260px_circle_at_var(--x,50%)_var(--y,0%),color-mix(in_oklch,var(--primary)_14%,transparent),transparent_70%)]"
      />
      {/* Línea de luz celeste que se enciende al pasar el mouse. */}
      <span
        aria-hidden
        className="absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-[#83e6ff] to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
      />
      <CardHeader>
        <CardTitle className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-gradient text-white shadow-md shadow-[#5932d7]/30 transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none">
            <Icono className="size-5" />
          </span>
          <span className="flex-1">{app.name}</span>
          <ArrowRightIcon className="size-4 shrink-0 -translate-x-1 text-primary opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100" />
        </CardTitle>
        <CardDescription>{app.description}</CardDescription>
      </CardHeader>
      {ultima && (
        <CardContent className="mt-auto">
          <Link
            to={ultima.ruta}
            title={ultima.contexto ? `${ultima.titulo} · ${ultima.contexto}` : ultima.titulo}
            className="relative z-10 inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/10"
          >
            <HistoryIcon className="size-3.5 shrink-0" />
            <span className="truncate">
              Seguir en {ultima.titulo}
              {ultima.contexto && (
                <span className="font-normal text-primary/70"> · {ultima.contexto}</span>
              )}
            </span>
          </Link>
        </CardContent>
      )}
    </Card>
  );
}

/**
 * Lo que le toca hoy a la persona, con su plazo: los dos más urgentes y el
 * resto en la campana. Sin nada pendiente, el chulo de la marca (no verde).
 */
function TuDia() {
  const { data, isLoading } = useMiDia();
  const abrirCampana = useShellUi((estado) => estado.abrirCampana);
  const pendientes = data?.pendientes ?? [];
  const visibles = pendientes.slice(0, 2);
  const resto = pendientes.length - visibles.length;

  return (
    <Card className="gap-2 sm:col-span-2">
      <CardHeader className="items-center gap-2 pb-0">
        <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Tu día
        </CardTitle>
        <CardAction className="row-span-1 self-center">
          <CalendarCheck2Icon className="size-4 text-muted-foreground" />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-1 px-3">
        {isLoading ? (
          <div className="flex flex-col gap-2 px-1">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : visibles.length === 0 ? (
          <div className="px-1">
            <AlDia compacto />
          </div>
        ) : (
          <>
            <ul className="flex flex-col">
              {visibles.map((pendiente, i) => (
                <li
                  key={pendiente.clave}
                  className="animate-cascada"
                  style={{ '--i': i } as React.CSSProperties}
                >
                  <FilaPendiente pendiente={pendiente} className="p-2" />
                </li>
              ))}
            </ul>
            {resto > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="self-start text-primary"
                onClick={() => abrirCampana('pendientes')}
              >
                Ver {resto} más
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Saludo, reloj y quién eres: la primera cosa que se ve al entrar. */
function Bienvenida({ usuario }: { usuario: User }) {
  // El saludo, la fecha y la luz cambian a lo sumo cada minuto; los segundos
  // del reloj viven aparte para no repintar todo el hero cada segundo.
  const ahora = useMinuto();
  const luz = LUZ_DEL_DIA[momentoDelDia(ahora.getHours())];

  const fecha = ahora.toLocaleDateString('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    // El hero va siempre en azul noche, en claro y en oscuro: es la portada
    // de la app y lleva la firma visual del brandbook.
    <section className="relative isolate overflow-hidden rounded-2xl bg-[#0a0818] px-6 py-7 text-white ring-1 ring-white/10 sm:px-8">
      <Cuadricula invertida />
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute -top-24 -right-16 -z-10 size-72 rounded-full blur-3xl transition-colors duration-1000',
          luz.arriba,
        )}
      />
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute -bottom-28 -left-20 -z-10 size-72 rounded-full blur-3xl transition-colors duration-1000',
          luz.abajo,
        )}
      />

      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex min-w-0 items-center gap-4">
          <span className="hidden shrink-0 rounded-full bg-brand-gradient p-0.5 shadow-lg shadow-[#5932d7]/40 sm:inline-flex">
            <Avatar
              className="size-20 shrink-0 ring-[3px] ring-[#0a0818] lg:size-24"
              style={{ viewTransitionName: 'avatar-usuario' }}
            >
              <AvatarImage src={urlFotoDe(usuario)} alt="" />
              <AvatarFallback className="bg-[#14102e] font-heading text-2xl font-bold text-white lg:text-3xl">
                {usuario.firstName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </span>

          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="flex flex-col gap-0.5">
              <h1 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {saludo(ahora.getHours())},{' '}
                <span className="bg-linear-to-r from-[#a66bff] to-[#83e6ff] bg-clip-text text-transparent">
                  {usuario.firstName.split(' ')[0]}
                </span>
              </h1>
              <p className="text-sm text-white/65 first-letter:uppercase">{fecha}</p>
            </div>

            <BotonInstalarApp variante="inicio" className="self-start" />

            <div className="flex flex-wrap items-center gap-2">
              {usuario.position && <Chip>{usuario.position}</Chip>}
              {usuario.area && <Chip>{usuario.area}</Chip>}
              {usuario.isAdmin ? (
                <Chip destacado>
                  <ShieldCheckIcon className="size-3" />
                  Admin
                </Chip>
              ) : (
                <Chip destacado>{TIPOS[usuario.kind]}</Chip>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-5 sm:gap-6">
          <AnilloDiaHabil />
          <Reloj />
        </div>
      </div>
    </section>
  );
}

/** La hora al segundo: es lo único que se repinta cada segundo. */
function Reloj() {
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setAhora(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const horaMinuto = ahora.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const segundos = String(ahora.getSeconds()).padStart(2, '0');

  return (
    <div className="flex flex-col items-end">
      <span className="flex items-baseline gap-1 font-heading font-semibold tabular-nums">
        <span className="text-4xl leading-none sm:text-5xl">{horaMinuto}</span>
        <span className="text-lg leading-none text-[#83e6ff]">:{segundos}</span>
      </span>
      <span className="mt-1 text-xs text-white/55">Hora local</span>
    </div>
  );
}

/** La fecha y hora actuales, renovadas cuando cambia el minuto. */
function useMinuto() {
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    let id = 0;
    const programar = () => {
      const falta = 60_000 - (Date.now() % 60_000);
      id = window.setTimeout(() => {
        setAhora(new Date());
        programar();
      }, falta + 50);
    };
    programar();
    return () => window.clearTimeout(id);
  }, []);

  return ahora;
}

const RADIO = 26;
const CIRCUNFERENCIA = 2 * Math.PI * RADIO;

/**
 * En qué día hábil va el mes (calendario de oficina, sin festivos): ahí se
 * ven de un vistazo los plazos de carga y aprobación de Performance.
 */
const AnilloDiaHabil = memo(function AnilloDiaHabil() {
  const { data } = useMiDia();
  const degradado = useId();
  if (!data || !data.diasHabiles) return null;

  const avance = Math.min(data.diaHabil / data.diasHabiles, 1);
  const titulo = data.esHabil
    ? `Hoy es el día hábil ${data.diaHabil} de ${data.diasHabiles} del mes`
    : `Hoy no es día hábil; van ${data.diaHabil} de ${data.diasHabiles}`;

  return (
    <div className="flex items-center gap-2.5" title={titulo}>
      <svg
        viewBox="0 0 64 64"
        className="size-14 -rotate-90 sm:size-16"
        role="img"
        aria-label={titulo}
      >
        <defs>
          <linearGradient id={degradado} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#a66bff" />
            <stop offset="100%" stopColor="#83e6ff" />
          </linearGradient>
        </defs>
        <circle
          cx="32"
          cy="32"
          r={RADIO}
          fill="none"
          stroke="rgb(255 255 255 / 0.1)"
          strokeWidth="5"
        />
        <circle
          cx="32"
          cy="32"
          r={RADIO}
          fill="none"
          stroke={`url(#${degradado})`}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={CIRCUNFERENCIA}
          strokeDashoffset={CIRCUNFERENCIA * (1 - avance)}
          className="transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none"
        />
        <text
          x="32"
          y="32"
          textAnchor="middle"
          dominantBaseline="central"
          transform="rotate(90 32 32)"
          className="fill-white font-heading text-[17px] font-semibold tabular-nums"
        >
          {data.diaHabil}
        </text>
      </svg>
      <span className="hidden flex-col text-xs leading-tight text-white/60 sm:flex">
        <span className="font-medium text-white/85">Día hábil</span>
        de {data.diasHabiles}
      </span>
    </div>
  );
});

/** Insignia del hero: translúcida sobre el azul noche. */
function Chip({ children, destacado = false }: { children: React.ReactNode; destacado?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        destacado
          ? 'border-[#a66bff]/40 bg-[#a66bff]/15 text-[#d9c2ff]'
          : 'border-white/15 bg-white/5 text-white/85',
      )}
    >
      {children}
    </span>
  );
}

function TuCuenta({ usuario, ancha }: { usuario: User; ancha: boolean }) {
  return (
    <Card className={cn('h-full', ancha && 'lg:col-span-2')}>
      <CardHeader>
        <CardTitle>Tu cuenta</CardTitle>
        <CardDescription>Si algo está desactualizado, avísale al área de People.</CardDescription>
      </CardHeader>
      {/* `justify-between` reparte el sobrante: el enlace baja al pie de la
          tarjeta en vez de dejar un hueco debajo. */}
      <CardContent className="flex flex-1 flex-col justify-between gap-4">
        <div className={cn('grid gap-3 sm:grid-cols-2', ancha && 'lg:grid-cols-3')}>
          <Dato icono={<AtSignIcon />} etiqueta="Correo" valor={usuario.email} />
          <Dato icono={<BuildingIcon />} etiqueta="Área" valor={usuario.area || '—'} />
          <Dato icono={<UserRoundIcon />} etiqueta="Cargo" valor={usuario.position || '—'} />
          <Dato
            icono={<UsersIcon />}
            etiqueta="Jefe directo"
            valor={usuario.managerName || 'Sin jefe asignado'}
          />
          {usuario.teamCount > 0 && (
            <Dato
              icono={<UsersIcon />}
              etiqueta="A tu cargo"
              valor={`${usuario.teamCount} persona${usuario.teamCount === 1 ? '' : 's'}`}
            />
          )}
          {usuario.phone && (
            <Dato icono={<PhoneIcon />} etiqueta="Teléfono" valor={usuario.phone} />
          )}
        </div>

        <div className="flex flex-col gap-3">
          <Separator />
          <Link
            to="/inicio/perfil"
            viewTransition
            className="inline-flex items-center gap-2 text-sm font-medium hover:underline"
          >
            <UserIcon className="size-4" />
            Editar mi perfil y apariencia
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

function Dato({
  icono,
  etiqueta,
  valor,
}: {
  icono: React.ReactNode;
  etiqueta: string;
  valor: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-muted-foreground [&>svg]:size-4">{icono}</span>
      <div className="flex min-w-0 flex-col">
        <span className="text-xs text-muted-foreground">{etiqueta}</span>
        <span className="truncate text-sm">{valor}</span>
      </div>
    </div>
  );
}
