import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, useLocation, type RouteObject } from 'react-router-dom';
import { AppLayout } from '@/app/layouts/AppLayout';
import { AuthLayout } from '@/app/layouts/AuthLayout';
import { PublicLayout } from '@/app/layouts/PublicLayout';
import {
  PARA_VER_APPS,
  PARA_VER_USUARIOS,
  PERMISOS_ADMIN,
  TODOS_LOS_PERMISOS_ADMIN,
} from '@/modules/admin/permisos';
import { EsqueletoPagina, FullPageLoader } from '@/shared/components/feedback';
import { PublicOnly } from './PublicOnly';
import { RequireApp } from './RequireApp';
import { RequireAuth } from './RequireAuth';
import { RequirePermiso } from './RequirePermiso';

const LandingPage = lazy(() => import('@/app/pages/LandingPage'));
const LoginPage = lazy(() => import('@/app/pages/LoginPage'));
const MicrosoftCallbackPage = lazy(() => import('@/app/pages/MicrosoftCallbackPage'));
const HomePage = lazy(() => import('@/app/pages/app/HomePage'));
const ProfilePage = lazy(() => import('@/app/pages/app/ProfilePage'));
const AdminPage = lazy(() => import('@/modules/admin/pages/AdminPage'));
const AplicacionDetallePage = lazy(() => import('@/modules/admin/pages/AplicacionDetallePage'));
const PuntoVentaDetallePage = lazy(() => import('@/modules/bi-trade/pages/PuntoVentaDetallePage'));
const RegionalDetallePage = lazy(() => import('@/modules/bi-trade/pages/RegionalDetallePage'));
const UsuarioDetallePage = lazy(() => import('@/modules/admin/pages/UsuarioDetallePage'));
const UsuarioEditarPage = lazy(() => import('@/modules/admin/pages/UsuarioEditarPage'));

// ── BI Trade Marketing ────────────────────────────────────────────────────
const BiTradeHomePage = lazy(() => import('@/modules/bi-trade/pages/BiTradeHomePage'));
const ClaroDashboardPage = lazy(() => import('@/modules/bi-trade/pages/ClaroDashboardPage'));
const VentasPage = lazy(() => import('@/modules/bi-trade/pages/VentasPage'));
const ProductosPage = lazy(() => import('@/modules/bi-trade/pages/ProductosPage'));
const PreciosPage = lazy(() => import('@/modules/bi-trade/pages/PreciosPage'));
const PuntosVentaPage = lazy(() => import('@/modules/bi-trade/pages/PuntosVentaPage'));
const InventarioPage = lazy(() => import('@/modules/bi-trade/pages/InventarioPage'));
const MetasPage = lazy(() => import('@/modules/bi-trade/pages/MetasPage'));
const MetasHcPage = lazy(() => import('@/modules/bi-trade/pages/MetasHcPage'));
const TicketsPage = lazy(() => import('@/modules/bi-trade/pages/TicketsPage'));
const CanalLayout = lazy(() => import('@/modules/bi-trade/pages/CanalLayout'));
const PlanPartnersPage = lazy(() => import('@/modules/bi-trade/pages/PlanPartnersPage'));
const PlanPartnersFormularioPage = lazy(
  () => import('@/modules/bi-trade/pages/PlanPartnersFormularioPage'),
);
const PlanPartnersListaPage = lazy(() => import('@/modules/bi-trade/pages/PlanPartnersListaPage'));
const PlanBelkinPage = lazy(() => import('@/modules/bi-trade/pages/PlanBelkinPage'));
const PlanBelkinFormularioPage = lazy(
  () => import('@/modules/bi-trade/pages/PlanBelkinFormularioPage'),
);
const PlanBelkinListaPage = lazy(() => import('@/modules/bi-trade/pages/PlanBelkinListaPage'));
const PlanBelkinPuntoPage = lazy(() => import('@/modules/bi-trade/pages/PlanBelkinPuntoPage'));
const TableroPublicoLayout = lazy(() => import('@/modules/bi-trade/publico/TableroPublico'));
const FormularioPublico = lazy(() => import('@/modules/bi-trade/publico/FormularioPublico'));
const FormularioPublicoBelkin = lazy(
  () => import('@/modules/bi-trade/publico/FormularioPublicoBelkin'),
);
const CumplimientoDiarioPage = lazy(
  () => import('@/modules/bi-trade/pages/CumplimientoDiarioPage'),
);
const AnalisisPage = lazy(() => import('@/modules/bi-trade/pages/AnalisisPage'));
const VariacionesPage = lazy(() => import('@/modules/bi-trade/pages/VariacionesPage'));
const ComparativoPage = lazy(() => import('@/modules/bi-trade/pages/ComparativoPage'));

// ── Supli Performance · Objetivos y KPIs ──────────────────────────────────
const PerformanceInicioPage = lazy(
  () => import('@/modules/performance/pages/PerformanceInicioPage'),
);
const PerformanceLayout = lazy(() => import('@/modules/performance/pages/PerformanceLayout'));
const PerformanceHomePage = lazy(() => import('@/modules/performance/pages/PerformanceHomePage'));
const MisObjetivosPage = lazy(() => import('@/modules/performance/pages/MisObjetivosPage'));
const ObjetivosEquipoPage = lazy(() => import('@/modules/performance/pages/ObjetivosEquipoPage'));
const PerformanceDashboardPage = lazy(() => import('@/modules/performance/pages/DashboardPage'));
const TopPerformancePage = lazy(() => import('@/modules/performance/pages/TopPerformancePage'));
const PendientesPerformancePage = lazy(() => import('@/modules/performance/pages/PendientesPage'));
const PlanesEquipoPage = lazy(() => import('@/modules/performance/pages/PlanesEquipoPage'));
const RoadmapPage = lazy(() => import('@/modules/performance/pages/RoadmapPage'));

// ── Supli Performance · Ejecución Planner ─────────────────────────────────
const PlannerLayout = lazy(() => import('@/modules/planner/pages/PlannerLayout'));
const ComoFuncionaPage = lazy(() => import('@/modules/planner/pages/ComoFuncionaPage'));
const MiCumplimientoPage = lazy(() => import('@/modules/planner/pages/MiCumplimientoPage'));
const DashboardPlannerPage = lazy(() => import('@/modules/planner/pages/DashboardPlannerPage'));
const ConexionPlannerPage = lazy(() => import('@/modules/planner/pages/ConexionPage'));
const ParametrosPlannerPage = lazy(() => import('@/modules/planner/pages/ParametrosPage'));
const ChallengeLayout = lazy(() => import('@/modules/challenge/pages/ChallengeLayout'));
const RetosPage = lazy(() => import('@/modules/challenge/pages/RetosPage'));
const RetoDetallePage = lazy(() => import('@/modules/challenge/pages/RetoDetallePage'));
const RetoGestionPage = lazy(() => import('@/modules/challenge/pages/RetoGestionPage'));
const MisRetosChallengePage = lazy(() => import('@/modules/challenge/pages/MisRetosPage'));
const TopChallengePage = lazy(() => import('@/modules/challenge/pages/TopChallengePage'));

// ── Supli Performance · Valoración ────────────────────────────────────────
const ValoracionLayout = lazy(() => import('@/modules/valoracion/pages/ValoracionLayout'));
const ValoracionHomePage = lazy(() => import('@/modules/valoracion/pages/ValoracionHomePage'));
const MisEvaluacionesPage = lazy(() => import('@/modules/valoracion/pages/MisEvaluacionesPage'));
const ResponderPage = lazy(() => import('@/modules/valoracion/pages/ResponderPage'));
const MisResultadosPage = lazy(() => import('@/modules/valoracion/pages/MisResultadosPage'));
const ResultadoDetallePage = lazy(() => import('@/modules/valoracion/pages/ResultadoDetallePage'));
const ResultadosEquipoPage = lazy(() => import('@/modules/valoracion/pages/ResultadosEquipoPage'));
const DashboardPage = lazy(() => import('@/modules/valoracion/pages/DashboardPage'));
const PersonaPage = lazy(() => import('@/modules/valoracion/pages/PersonaPage'));
const ConsolidadoPage = lazy(() => import('@/modules/valoracion/pages/ConsolidadoPage'));
const PlanesAccionPage = lazy(() => import('@/modules/valoracion/pages/PlanesAccionPage'));
const CiclosPage = lazy(() => import('@/modules/valoracion/pages/CiclosPage'));
const CicloDetallePage = lazy(() => import('@/modules/valoracion/pages/CicloDetallePage'));
const PreguntasPage = lazy(() => import('@/modules/valoracion/pages/PreguntasPage'));
const CompetenciasPage = lazy(() => import('@/modules/valoracion/pages/CompetenciasPage'));
const JerarquiaPage = lazy(() => import('@/modules/valoracion/pages/JerarquiaPage'));

/** Dentro de la app la página «aparece» en su sitio; afuera, la pantalla de marca. */
function CargandoRuta() {
  const { pathname } = useLocation();
  return pathname.startsWith('/inicio') ? <EsqueletoPagina /> : <FullPageLoader />;
}

const withSuspense = (node: ReactNode) => <Suspense fallback={<CargandoRuta />}>{node}</Suspense>;

/**
 * Las rutas de un informe de BI Trade: sin su permiso —ni el de administrador
 * de BI Trade, que los ve todos— de vuelta a la portada.
 */
const informe = (nombre: string, children: RouteObject[]): RouteObject => ({
  element: (
    <RequirePermiso
      permiso={[`bi-trade:informe:${nombre}`, 'bi-trade:data:manage']}
      volverA="/inicio/bi-trade"
    />
  ),
  children,
});

/**
 * Homecenter, Falabella y Tmk: el tablero y sus CRUD, con la fuente del canal.
 * `propias` son las hojas que solo tiene ese canal.
 */
const rutasDeCanal = (
  canal: 'hc' | 'falabella' | 'tmk',
  metas: ReactNode,
  propias: RouteObject[] = [],
): RouteObject => ({
  path: `bi-trade/ventas-${canal}`,
  element: withSuspense(<CanalLayout canal={canal} />),
  children: [
    { index: true, element: withSuspense(<ClaroDashboardPage />) },
    { path: 'dia', element: withSuspense(<CumplimientoDiarioPage />) },
    { path: 'ventas', element: withSuspense(<VentasPage />) },
    { path: 'productos', element: withSuspense(<ProductosPage />) },
    { path: 'precios', element: withSuspense(<PreciosPage />) },
    { path: 'puntos-venta', element: withSuspense(<PuntosVentaPage />) },
    { path: 'inventario', element: withSuspense(<InventarioPage />) },
    { path: 'punto/:id', element: withSuspense(<PuntoVentaDetallePage />) },
    { path: 'regional/:nombre', element: withSuspense(<RegionalDetallePage />) },
    { path: 'metas', element: withSuspense(metas) },
    { path: 'analisis', element: withSuspense(<AnalisisPage />) },
    { path: 'variaciones', element: withSuspense(<VariacionesPage />) },
    ...propias,
  ],
});

const routes: RouteObject[] = [
  // ── Público: siempre en tema claro ───────────────────────────────────────
  {
    element: <PublicLayout />,
    children: [{ index: true, element: withSuspense(<LandingPage />) }],
  },
  {
    element: <PublicOnly />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: 'login', element: withSuspense(<LoginPage />) },
          // La URL de retorno registrada en Microsoft Entra.
          { path: 'auth/microsoft', element: withSuspense(<MicrosoftCallbackPage />) },
        ],
      },
    ],
  },

  // ── Plataforma: requiere sesión ─────────────────────────────────────────
  {
    element: <RequireAuth />,
    children: [
      {
        path: 'inicio',
        element: <AppLayout />,
        children: [
          { index: true, element: withSuspense(<HomePage />) },
          { path: 'perfil', element: withSuspense(<ProfilePage />) },
          {
            // Con cualquier permiso de Administración se entra, a las pestañas
            // que le tocan (el administrador los tiene todos).
            element: <RequirePermiso permiso={TODOS_LOS_PERMISOS_ADMIN} volverA="/inicio" />,
            children: [
              { path: 'admin', element: withSuspense(<AdminPage />) },
              {
                element: <RequirePermiso permiso={PARA_VER_APPS} volverA="/inicio/admin" />,
                children: [
                  {
                    path: 'admin/aplicaciones/:id',
                    element: withSuspense(<AplicacionDetallePage />),
                  },
                ],
              },
              {
                element: <RequirePermiso permiso={PARA_VER_USUARIOS} volverA="/inicio/admin" />,
                children: [
                  { path: 'admin/usuarios/:id', element: withSuspense(<UsuarioDetallePage />) },
                  {
                    element: (
                      <RequirePermiso
                        permiso={PERMISOS_ADMIN.editarUsuarios}
                        volverA="/inicio/admin"
                      />
                    ),
                    children: [
                      {
                        path: 'admin/usuarios/:id/editar',
                        element: withSuspense(<UsuarioEditarPage />),
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            element: <RequireApp code="bi-trade" />,
            children: [
              // La portada muestra solo los informes que la persona ve.
              { path: 'bi-trade', element: withSuspense(<BiTradeHomePage />) },
              // Cada informe pide su permiso; sin él, vuelve a la portada.
              informe('claro', [
                { path: 'bi-trade/claro', element: withSuspense(<ClaroDashboardPage />) },
                { path: 'bi-trade/claro/dia', element: withSuspense(<CumplimientoDiarioPage />) },
                { path: 'bi-trade/claro/ventas', element: withSuspense(<VentasPage />) },
                { path: 'bi-trade/claro/productos', element: withSuspense(<ProductosPage />) },
                { path: 'bi-trade/claro/precios', element: withSuspense(<PreciosPage />) },
                {
                  path: 'bi-trade/claro/puntos-venta',
                  element: withSuspense(<PuntosVentaPage />),
                },
                { path: 'bi-trade/claro/inventario', element: withSuspense(<InventarioPage />) },
                {
                  path: 'bi-trade/claro/punto/:id',
                  element: withSuspense(<PuntoVentaDetallePage />),
                },
                {
                  path: 'bi-trade/claro/regional/:nombre',
                  element: withSuspense(<RegionalDetallePage />),
                },
                { path: 'bi-trade/claro/metas', element: withSuspense(<MetasPage />) },
                { path: 'bi-trade/claro/tickets', element: withSuspense(<TicketsPage />) },
                { path: 'bi-trade/claro/analisis', element: withSuspense(<AnalisisPage />) },
                {
                  path: 'bi-trade/claro/variaciones',
                  element: withSuspense(<VariacionesPage />),
                },
              ]),
              // Homecenter, Falabella y Tmk: las mismas páginas de Claro con la fuente
              // de cada canal. El layout pone la fuente, el acento y la franja.
              // La meta de HC es por tienda y mes, en pesos: su propia página.
              informe('hc', [
                rutasDeCanal('hc', <MetasHcPage />, [
                  { path: 'comparativo', element: withSuspense(<ComparativoPage />) },
                ]),
              ]),
              informe('falabella', [rutasDeCanal('falabella', <MetasPage />)]),
              informe('tmk', [rutasDeCanal('tmk', <MetasPage />)]),
              informe('belkin', [
                {
                  path: 'bi-trade/plan-recomiendame-belkin',
                  element: withSuspense(<PlanBelkinPage />),
                },
                {
                  path: 'bi-trade/plan-recomiendame-belkin/formulario',
                  element: withSuspense(<PlanBelkinFormularioPage />),
                },
                {
                  path: 'bi-trade/plan-recomiendame-belkin/listas/:lista',
                  element: withSuspense(<PlanBelkinListaPage />),
                },
                {
                  path: 'bi-trade/plan-recomiendame-belkin/puntos/:id',
                  element: withSuspense(<PlanBelkinPuntoPage />),
                },
              ]),
              informe('partners', [
                { path: 'bi-trade/plan-partners', element: withSuspense(<PlanPartnersPage />) },
                {
                  path: 'bi-trade/plan-partners/formulario',
                  element: withSuspense(<PlanPartnersFormularioPage />),
                },
                {
                  path: 'bi-trade/plan-partners/listas/:lista',
                  element: withSuspense(<PlanPartnersListaPage />),
                },
              ]),
            ],
          },
          // Supli Performance es el contenedor: su página muestra los
          // sub-módulos que la persona tenga. Cada sub-módulo pide su propio
          // acceso, así que quien solo tiene valoración no llega a objetivos.
          {
            element: <RequireApp code="supli-performance" />,
            children: [{ path: 'performance', element: withSuspense(<PerformanceInicioPage />) }],
          },
          {
            element: <RequireApp code="objetivos-kpis" />,
            children: [
              {
                path: 'performance/objetivos',
                element: withSuspense(<PerformanceLayout />),
                children: [
                  { index: true, element: withSuspense(<PerformanceHomePage />) },
                  { path: 'mis-objetivos', element: withSuspense(<MisObjetivosPage />) },
                  { path: 'equipo', element: withSuspense(<ObjetivosEquipoPage />) },
                  {
                    path: 'dashboard',
                    element: withSuspense(<PerformanceDashboardPage />),
                  },
                  { path: 'pendientes', element: withSuspense(<PendientesPerformancePage />) },
                  { path: 'planes', element: withSuspense(<PlanesEquipoPage />) },
                  { path: 'roadmap', element: withSuspense(<RoadmapPage />) },
                  { path: 'top', element: withSuspense(<TopPerformancePage />) },
                ],
              },
            ],
          },
          {
            element: <RequireApp code="ejecucion-planner" />,
            children: [
              {
                path: 'performance/planner',
                element: withSuspense(<PlannerLayout />),
                children: [
                  { index: true, element: withSuspense(<ComoFuncionaPage />) },
                  { path: 'mi-cumplimiento', element: withSuspense(<MiCumplimientoPage />) },
                  { path: 'dashboard', element: withSuspense(<DashboardPlannerPage />) },
                  { path: 'conexion', element: withSuspense(<ConexionPlannerPage />) },
                  { path: 'parametros', element: withSuspense(<ParametrosPlannerPage />) },
                ],
              },
            ],
          },
          {
            element: <RequireApp code="supli-challenge" />,
            children: [
              {
                path: 'challenge',
                element: withSuspense(<ChallengeLayout />),
                children: [
                  { index: true, element: withSuspense(<RetosPage />) },
                  { path: 'retos/:id', element: withSuspense(<RetoDetallePage />) },
                  // Solo People: la calificación de toda la empresa, con filtros.
                  { path: 'retos/:id/detalles', element: withSuspense(<RetoGestionPage />) },
                  { path: 'mis-retos', element: withSuspense(<MisRetosChallengePage />) },
                  { path: 'top', element: withSuspense(<TopChallengePage />) },
                ],
              },
            ],
          },
          {
            element: <RequireApp code="valoracion" />,
            children: [
              {
                path: 'valoracion',
                element: withSuspense(<ValoracionLayout />),
                children: [
                  { index: true, element: withSuspense(<ValoracionHomePage />) },
                  { path: 'mis-evaluaciones', element: withSuspense(<MisEvaluacionesPage />) },
                  { path: 'mis-evaluaciones/:id', element: withSuspense(<ResponderPage />) },
                  { path: 'mis-resultados', element: withSuspense(<MisResultadosPage />) },
                  { path: 'resultados/:id', element: withSuspense(<ResultadoDetallePage />) },
                  { path: 'equipo', element: withSuspense(<ResultadosEquipoPage />) },
                  { path: 'dashboard', element: withSuspense(<DashboardPage />) },
                  { path: 'dashboard/persona/:id', element: withSuspense(<PersonaPage />) },
                  { path: 'consolidado', element: withSuspense(<ConsolidadoPage />) },
                  { path: 'planes', element: withSuspense(<PlanesAccionPage />) },
                  { path: 'ciclos', element: withSuspense(<CiclosPage />) },
                  { path: 'ciclos/:id', element: withSuspense(<CicloDetallePage />) },
                  { path: 'preguntas', element: withSuspense(<PreguntasPage />) },
                  { path: 'competencias', element: withSuspense(<CompetenciasPage />) },
                  { path: 'jerarquia', element: withSuspense(<JerarquiaPage />) },
                ],
              },
            ],
          },
        ],
      },
    ],
  },

  // ── Tablero compartido por enlace ───────────────────────────────────────
  // Fuera de `RequireAuth` y sin `AppLayout`: no pide sesión ni muestra la
  // navegación de la app. Las hojas son las mismas páginas del tablero; el
  // layout les da una fuente de datos pública y de solo lectura.
  {
    path: 'tablero/:token',
    element: withSuspense(<TableroPublicoLayout />),
    children: [
      { index: true, element: <ClaroDashboardPage /> },
      { path: 'dia', element: <CumplimientoDiarioPage /> },
      { path: 'tickets', element: <TicketsPage /> },
      // El detalle de un punto y de una regional, igual que en la app.
      { path: 'punto/:id', element: <PuntoVentaDetallePage /> },
      { path: 'regional/:nombre', element: <RegionalDetallePage /> },
    ],
  },

  // ── Formulario compartido por enlace ────────────────────────────────────
  // Los únicos enlaces públicos que escriben: quien los abre diligencia el
  // formulario de un plan sin cuenta. No ve los registros cargados ni los tableros.
  {
    path: 'formulario/:token',
    element: withSuspense(<FormularioPublico />),
  },
  {
    path: 'formulario/belkin/:token',
    element: withSuspense(<FormularioPublicoBelkin />),
  },

  { path: '*', element: <Navigate to="/" replace /> },
];

export const router = createBrowserRouter(routes);
