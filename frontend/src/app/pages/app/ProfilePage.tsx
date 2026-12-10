import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightIcon,
  AtSignIcon,
  BriefcaseIcon,
  BuildingIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  IdCardIcon,
  KeyRoundIcon,
  LayoutGridIcon,
  LogInIcon,
  PhoneIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  UserRoundIcon,
  UsersIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { BotonInstalarApp } from '@/app/layouts/InstalarApp';
import { Cuadricula } from '@/app/layouts/Marca';
import { authApi, urlFotoDe, useAuth } from '@/core/auth';
import type { Application, MiembroEquipo, User } from '@/core/auth/types';
import { PARA_VER_USUARIOS } from '@/modules/admin/permisos';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
} from '@/shared/components/ui';
import { iconoDeApp } from '@/shared/lib/appIcons';
import { cn } from '@/shared/lib/utils';
import { AppearanceCard } from './AppearanceCard';
import { CambiarFoto } from './CambiarFoto';
import { ChangePasswordForm } from './ChangePasswordForm';

const TarjetaDigital = lazy(() => import('./TarjetaDigital'));

const TIPOS = { admin: 'Administrador', lider: 'Líder', colaborador: 'Colaborador' } as const;

/** El equipo a cargo: una sola consulta para la fila de fotos y la ventana. */
const consultaEquipo = { queryKey: ['auth', 'mi-equipo'], queryFn: authApi.miEquipo };

/**
 * Mi perfil: quién eres, tus datos, a qué apps entras y cómo se ve la
 * plataforma. Todo va a lo ancho, en retículas parejas: nada de columnas de
 * alto distinto. Los permisos técnicos no se muestran: son de la plataforma,
 * no de la persona.
 */
export default function ProfilePage() {
  const { user } = useAuth();
  const [equipoAbierto, setEquipoAbierto] = useState(false);
  if (!user) return null;

  // Seis datos: una retícula de 3 × 2 en escritorio y 2 × 3 en tableta.
  const datos: Array<{ icon: LucideIcon; label: string; valor: string; accion?: ReactNode }> = [
    {
      icon: AtSignIcon,
      label: 'Correo',
      valor: user.email,
      accion: <BotonCopiar valor={user.email} que="Correo" />,
    },
    {
      icon: PhoneIcon,
      label: 'Teléfono',
      valor: user.phone,
      accion: user.phone ? <BotonCopiar valor={user.phone} que="Teléfono" /> : undefined,
    },
    { icon: BuildingIcon, label: 'Área', valor: user.area },
    { icon: BriefcaseIcon, label: 'Cargo', valor: user.position },
    { icon: UserRoundIcon, label: 'Jefe directo', valor: user.managerName },
    {
      icon: KeyRoundIcon,
      label: 'Inicio de sesión',
      valor: user.usaContrasena ? 'Correo y contraseña' : 'Cuenta Microsoft de Supli',
      // Solo quien entra con contraseña puede cambiarla; el resto entra con Microsoft.
      accion: user.usaContrasena ? <CambiarContrasena /> : undefined,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* Quién eres: una portada en azul noche y la foto montada encima. */}
      <Card className="gap-0 overflow-hidden py-0">
        <div className="relative isolate h-24 overflow-hidden bg-[#0a0818] sm:h-32">
          <Cuadricula invertida />
          <div
            aria-hidden
            className="pointer-events-none absolute -top-20 right-1/4 -z-10 size-64 rounded-full bg-[#3b6dff]/40 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-24 -left-10 -z-10 size-64 rounded-full bg-[#a66bff]/40 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -top-16 -right-16 -z-10 size-48 rounded-full bg-[#83e6ff]/20 blur-3xl"
          />
        </div>
        <CardContent className="relative flex flex-col items-center gap-4 pb-6 text-center sm:flex-row sm:items-end sm:gap-5 sm:text-left">
          <CambiarFoto className="-mt-14 sm:-mt-16" />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 sm:items-start">
            <h1 className="font-heading text-2xl font-semibold tracking-tight text-balance">
              {user.fullName}
            </h1>
            <p className="text-sm text-muted-foreground">
              {[user.position, user.area].filter(Boolean).join(' · ') || 'Sin cargo asignado'}
            </p>
            <div className="mt-1 flex flex-wrap justify-center gap-2 sm:justify-start">
              <Badge variant={user.isAdmin ? 'default' : 'secondary'}>
                {user.isAdmin && <ShieldCheckIcon data-icon="inline-start" />}
                {user.isAdmin ? TIPOS.admin : TIPOS[user.kind]}
              </Badge>
              {user.teamCount > 0 && (
                <BotonEquipo cantidad={user.teamCount} onClick={() => setEquipoAbierto(true)} />
              )}
            </div>
            <Actividad usuario={user} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
            <MiTarjeta />
            <BotonInstalarApp variante="perfil" className="shrink-0" />
          </div>
        </CardContent>
      </Card>

      {(user.manager || user.teamCount > 0) && (
        <TuLugar usuario={user} onVerEquipo={() => setEquipoAbierto(true)} />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Tu información</CardTitle>
          <CardDescription>
            Viene de Odoo. Si algo no está bien, pídele a People que lo corrija.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Celdas iguales separadas por líneas finas. */}
          <dl className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {datos.map((dato) => (
              <Dato key={dato.label} {...dato} />
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tus aplicaciones</CardTitle>
          <CardDescription>
            {user.isAdmin
              ? 'Eres administrador: entras a todas. Toca una para abrirla.'
              : 'A las que te dieron acceso. Toca una para abrirla.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user.applications.length === 0 ? (
            <Empty className="rounded-lg border border-dashed p-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <LayoutGridIcon />
                </EmptyMedia>
                <EmptyTitle className="text-sm">Todavía no tienes aplicaciones</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Cuando te den acceso, aparecen aquí y en el menú lateral.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            // `auto-fit`: sean dos apps o seis, reparten el ancho en partes iguales.
            <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(13rem,1fr))]">
              {user.applications.map((app) => (
                <TarjetaApp key={app.code} app={app} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AppearanceCard />

      {user.teamCount > 0 && (
        <DialogoEquipo
          cantidad={user.teamCount}
          abierto={equipoAbierto}
          onOpenChange={setEquipoAbierto}
        />
      )}
    </div>
  );
}

const relativo = new Intl.RelativeTimeFormat('es-CO', { numeric: 'auto' });
const UNIDADES: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

/** «hace 2 horas», «ayer», «hace 3 semanas»… */
function haceCuanto(iso: string, ahora: number) {
  const segundos = (new Date(iso).getTime() - ahora) / 1000;
  for (const [unidad, tamano] of UNIDADES) {
    if (Math.abs(segundos) >= tamano) return relativo.format(Math.round(segundos / tamano), unidad);
  }
  return 'hace un momento';
}

const fechaExacta = (iso: string) =>
  new Date(iso).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' });

/** Cuándo entraste y cuándo llegaron tus datos de Odoo; la fecha exacta, al pasar el mouse. */
function Actividad({ usuario }: { usuario: User }) {
  const [ahora] = useState(() => Date.now());
  const piezas = [
    usuario.lastLoginAt && {
      icono: LogInIcon,
      texto: `Iniciaste sesión ${haceCuanto(usuario.lastLoginAt, ahora)}`,
      exacta: fechaExacta(usuario.lastLoginAt),
      fecha: usuario.lastLoginAt,
    },
    usuario.sincronizadoOdooAt && {
      icono: RefreshCwIcon,
      texto: `Datos de Odoo ${haceCuanto(usuario.sincronizadoOdooAt, ahora)}`,
      exacta: fechaExacta(usuario.sincronizadoOdooAt),
      fecha: usuario.sincronizadoOdooAt,
    },
  ].filter((pieza) => !!pieza);
  if (piezas.length === 0) return null;

  return (
    <p className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:justify-start">
      {piezas.map(({ icono: Icono, texto, exacta, fecha }) => (
        <span key={texto} className="inline-flex items-center gap-1">
          <Icono className="size-3.5" />
          <time dateTime={fecha} title={exacta} className="cursor-help">
            {texto}
          </time>
        </span>
      ))}
    </p>
  );
}

/**
 * Copia el dato y lo confirma ahí mismo con el chulo en el color de la marca
 * (no verde), sin ventanas ni avisos que tapen.
 */
function BotonCopiar({ valor, que }: { valor: string; que: string }) {
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!copiado) return;
    const id = window.setTimeout(() => setCopiado(false), 1800);
    return () => window.clearTimeout(id);
  }, [copiado]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
    } catch {
      toast.error('No se pudo copiar. Selecciónalo y cópialo a mano.');
    }
  };

  return (
    <Button
      variant="ghost"
      size={copiado ? 'sm' : 'icon-sm'}
      className={cn('shrink-0', copiado && 'gap-1 px-2 text-primary hover:text-primary')}
      onClick={() => void copiar()}
      aria-label={copiado ? `${que} copiado` : `Copiar ${que.toLowerCase()}`}
      title={copiado ? undefined : `Copiar ${que.toLowerCase()}`}
    >
      {copiado ? (
        <CheckIcon className="animate-in zoom-in-50 duration-200" strokeWidth={2.75} />
      ) : (
        <CopyIcon />
      )}
      {copiado && <span className="text-xs font-medium">Copiado</span>}
      <span className="sr-only" aria-live="polite">
        {copiado ? `${que} copiado` : ''}
      </span>
    </Button>
  );
}

/**
 * «Tu lugar en el equipo»: tu jefe, tú y la gente a tu cargo, en una línea
 * (en celular, una columna). Sale del organigrama de Odoo.
 */
function TuLugar({ usuario, onVerEquipo }: { usuario: User; onVerEquipo: () => void }) {
  const jefe = usuario.manager;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tu lugar en el equipo</CardTitle>
        <CardDescription>Según el organigrama de Odoo.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:gap-2">
          {jefe && (
            <>
              <li className="min-w-0 sm:flex-1">
                <Nodo
                  rotulo="Tu jefe"
                  nombre={jefe.fullName}
                  detalle={jefe.position}
                  foto={urlFotoDe(jefe)}
                  inicial={jefe.firstName || jefe.fullName}
                />
              </li>
              <Conector />
            </>
          )}
          <li className="min-w-0 sm:flex-1">
            <Nodo
              rotulo="Tú"
              nombre={usuario.fullName}
              detalle={usuario.position}
              foto={urlFotoDe(usuario)}
              inicial={usuario.firstName}
              destacado
            />
          </li>
          {usuario.teamCount > 0 && (
            <>
              <Conector />
              <li className="min-w-0 sm:flex-1">
                <NodoEquipo cantidad={usuario.teamCount} onClick={onVerEquipo} />
              </li>
            </>
          )}
        </ol>
      </CardContent>
    </Card>
  );
}

/** La flecha entre dos personas: hacia abajo en celular, a la derecha en pantalla ancha. */
function Conector() {
  return (
    <li aria-hidden className="flex shrink-0 items-center justify-center text-primary/60">
      <ChevronDownIcon className="size-4 sm:hidden" />
      <ChevronRightIcon className="hidden size-4 sm:block" />
    </li>
  );
}

function Nodo({
  rotulo,
  nombre,
  detalle,
  foto,
  inicial,
  destacado = false,
}: {
  rotulo: string;
  nombre: string;
  detalle: string;
  foto?: string;
  inicial: string;
  destacado?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex h-full items-center gap-3 rounded-xl border p-3',
        destacado && 'border-primary/40 bg-primary/5',
      )}
    >
      <span
        className={cn(
          'shrink-0 rounded-full',
          destacado && 'bg-linear-to-br from-[#a66bff] via-[#5932d7] to-[#3b6dff] p-0.5',
        )}
      >
        <Avatar className={cn('size-10', destacado && 'ring-2 ring-card')}>
          <AvatarImage src={foto} alt="" />
          <AvatarFallback>{inicial.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
      </span>
      <span className="flex min-w-0 flex-col">
        <span
          className={cn(
            'text-[11px] font-medium tracking-wide uppercase',
            destacado ? 'text-primary' : 'text-muted-foreground',
          )}
        >
          {rotulo}
        </span>
        <span className="truncate text-sm font-medium" title={nombre}>
          {nombre}
        </span>
        <span className="truncate text-xs text-muted-foreground" title={detalle || undefined}>
          {detalle || 'Sin cargo registrado'}
        </span>
      </span>
    </div>
  );
}

const FOTOS_EN_FILA = 4;

/** Las fotos del equipo encimadas, con «+N»; abre la lista completa. */
function NodoEquipo({ cantidad, onClick }: { cantidad: number; onClick: () => void }) {
  const { data: equipo, isLoading } = useQuery({ ...consultaEquipo, staleTime: 5 * 60_000 });
  const visibles = (equipo ?? []).slice(0, FOTOS_EN_FILA);
  const resto = cantidad - visibles.length;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors outline-none hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="flex shrink-0 -space-x-2.5">
        {isLoading
          ? Array.from({ length: Math.min(cantidad, 3) }).map((_, i) => (
              <Skeleton key={i} className="size-10 rounded-full ring-2 ring-card" />
            ))
          : visibles.map((persona) => (
              <Avatar key={persona.id} className="size-10 ring-2 ring-card">
                <AvatarImage src={urlFotoDe(persona)} alt="" />
                <AvatarFallback>{persona.firstName.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
            ))}
        {!isLoading && resto > 0 && (
          <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary ring-2 ring-card">
            +{resto}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Tu equipo
        </span>
        <span className="truncate text-sm font-medium">
          {cantidad} persona{cantidad === 1 ? '' : 's'} a cargo
        </span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
    </button>
  );
}

/**
 * Una celda de la retícula: ícono, rótulo y valor, y a la derecha una acción
 * si la tiene. Lo vacío se dice, no se esconde.
 */
function Dato({
  icon: Icon,
  label,
  valor,
  accion,
}: {
  icon: LucideIcon;
  label: string;
  valor: string;
  accion?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 bg-card p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd
          className={valor ? 'truncate text-sm font-medium' : 'text-sm text-muted-foreground'}
          title={valor || undefined}
        >
          {valor || 'Sin registrar'}
        </dd>
      </div>
      {accion}
    </div>
  );
}

/** «Cambiar» la contraseña: el formulario va en una ventana, no ocupa la página. */
function CambiarContrasena() {
  const [abierto, setAbierto] = useState(false);
  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <Button variant="outline" size="sm" className="shrink-0" onClick={() => setAbierto(true)}>
        Cambiar
      </Button>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cambiar contraseña</DialogTitle>
          <DialogDescription>
            Por seguridad, primero validamos tu contraseña actual.
          </DialogDescription>
        </DialogHeader>
        <ChangePasswordForm onTerminar={() => setAbierto(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** «Mi tarjeta»: el contacto para descargar o compartir. Se carga al abrirla. */
function MiTarjeta() {
  const [abierta, setAbierta] = useState(false);
  // Al acercar el mouse ya se va pidiendo: al hacer clic aparece sin espera.
  const precargar = () => void import('./TarjetaDigital');
  return (
    <Dialog open={abierta} onOpenChange={setAbierta}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setAbierta(true)}
        onPointerEnter={precargar}
        onFocus={precargar}
      >
        <IdCardIcon data-icon="inline-start" />
        Mi tarjeta
      </Button>
      <DialogContent className="sm:max-w-md">
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
          <TarjetaDigital />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}

/**
 * «N personas a cargo»: se ve como botón (borde, flecha que se mueve al pasar
 * el cursor y «Ver») y abre la lista del equipo.
 */
function BotonEquipo({ cantidad, onClick }: { cantidad: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/5 py-0.5 pr-1.5 pl-2.5 text-xs font-medium text-primary transition-colors outline-none hover:border-primary hover:bg-primary/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <UsersIcon className="size-3.5" />
      {cantidad} persona{cantidad === 1 ? '' : 's'} a cargo
      <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 text-[0.7rem]">
        Ver
        <ChevronRightIcon className="size-3 transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}

/**
 * La lista del equipo. Quien puede ver usuarios en Administración entra desde
 * ahí al detalle de cada persona; los demás ven su cargo y cómo contactarla.
 */
function DialogoEquipo({
  cantidad,
  abierto,
  onOpenChange,
}: {
  cantidad: number;
  abierto: boolean;
  onOpenChange: (abierto: boolean) => void;
}) {
  const { can } = useAuth();
  const puedeVerDetalle = PARA_VER_USUARIOS.some(can);
  const { data: equipo = [], isLoading } = useQuery({
    ...consultaEquipo,
    staleTime: 5 * 60_000,
    enabled: abierto,
  });

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tu equipo</DialogTitle>
          <DialogDescription>
            Las personas que tienes a cargo directo, según Odoo.
            {puedeVerDetalle && ' Toca una para ver su detalle.'}
          </DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: Math.min(cantidad, 4) }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : (
          <ul className="-mx-1 flex max-h-[60vh] flex-col gap-1 overflow-y-auto px-1">
            {equipo.map((persona) => (
              <li key={persona.id}>
                <FilaEquipo persona={persona} enlace={puedeVerDetalle} />
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FilaEquipo({ persona, enlace }: { persona: MiembroEquipo; enlace: boolean }) {
  const contenido = (
    <>
      <Avatar className={cn('size-10 shrink-0', persona.destacado && 'hilo-socio')}>
        <AvatarImage src={urlFotoDe(persona)} alt="" />
        <AvatarFallback>{persona.firstName.charAt(0).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{persona.fullName}</span>
        <span className="truncate text-xs text-muted-foreground">
          {[persona.position, persona.areaName].filter(Boolean).join(' · ') || 'Sin cargo'}
        </span>
      </span>
    </>
  );

  if (enlace) {
    return (
      <Link
        to={`/inicio/admin/usuarios/${persona.id}`}
        className="group flex items-center gap-3 rounded-lg border p-2.5 transition-colors outline-none hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {contenido}
        <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground group-hover:text-primary">
          Ver detalle
          <ChevronRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      </Link>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-lg border p-2.5">
      {contenido}
      <span className="flex shrink-0 gap-1">
        {persona.email && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Escribirle a ${persona.fullName}`}
            render={<a href={`mailto:${persona.email}`} />}
          >
            <AtSignIcon />
          </Button>
        )}
        {persona.phone && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Llamar a ${persona.fullName}`}
            render={<a href={`tel:${persona.phone}`} />}
          >
            <PhoneIcon />
          </Button>
        )}
      </span>
    </div>
  );
}

/**
 * Una app, todas del mismo alto: ícono, nombre y una sola línea debajo (sus
 * módulos, o su descripción si no tiene). Los módulos se abren desde el menú.
 */
function TarjetaApp({ app }: { app: Application }) {
  const Icono = iconoDeApp(app.icon);
  const hijas = app.children ?? [];
  const detalle = hijas.length ? hijas.map((h) => h.name).join(' · ') : app.description;
  return (
    <li>
      <Link
        to={app.basePath}
        className="group flex h-full items-center gap-3 rounded-lg border p-3 transition-colors outline-none hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-gradient text-white shadow-sm">
          <Icono className="size-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{app.name}</span>
          <span className="truncate text-xs text-muted-foreground" title={detalle || undefined}>
            {detalle || 'Abrir'}
          </span>
        </span>
        <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
      </Link>
    </li>
  );
}
