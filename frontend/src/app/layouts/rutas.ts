import type { Application } from '@/core/auth/types';

/**
 * El nombre de cada tramo de una ruta, para la ruta de navegación de arriba,
 * los fijados y «Seguir donde quedaste». Las apps se nombran solas con su
 * `basePath`; aquí van los tramos de adentro.
 */
const TRAMOS: Record<string, string> = {
  perfil: 'Mi perfil',
  admin: 'Administración',
  usuarios: 'Usuarios',
  aplicaciones: 'Aplicaciones',
  editar: 'Editar',
  // BI Trade
  claro: 'BI Claro',
  'ventas-hc': 'Ventas HC',
  'ventas-falabella': 'Ventas Falabella',
  'ventas-tmk': 'Tmk Ecommerce Claro',
  'plan-partners': 'Plan Partners',
  'plan-recomiendame-belkin': 'Plan Recomiéndame Belkin',
  dia: 'Cumplimiento diario',
  ventas: 'Ventas',
  productos: 'Productos',
  precios: 'Precios',
  'puntos-venta': 'Puntos de venta',
  inventario: 'Inventario',
  metas: 'Metas',
  analisis: 'Análisis de información',
  variaciones: 'Variaciones',
  comparativo: 'Comparativo Sell Out',
  tickets: 'Concurso de tickets',
  punto: 'Punto de venta',
  regional: 'Regional',
  formulario: 'Formulario',
  listas: 'Listas',
  puntos: 'Puntos',
  // Supli Performance
  'mis-objetivos': 'Mis objetivos',
  equipo: 'Equipo',
  dashboard: 'Dashboard',
  pendientes: 'Pendientes',
  top: 'Top Performance',
  'mi-cumplimiento': 'Mi cumplimiento',
  conexion: 'Conexión',
  parametros: 'Parámetros',
  'como-funciona': 'Cómo funciona',
  // Challenge
  retos: 'Retos',
  detalles: 'Detalles',
  'mis-retos': 'Mis retos',
  // Valoración
  'mis-evaluaciones': 'Mis evaluaciones',
  'mis-resultados': 'Mis resultados',
  resultados: 'Resultados',
  persona: 'Persona',
  consolidado: 'Consolidado',
  planes: 'Planes de acción',
  ciclos: 'Ciclos',
  preguntas: 'Preguntas',
  competencias: 'Competencias',
  jerarquia: 'Jerarquía',
};

/**
 * Tramos que agrupan pero no son una pantalla (`/admin/usuarios` sin el id):
 * en la ruta de navegación van como texto, no como enlace.
 */
const SOLO_AGRUPAN = new Set([
  'usuarios',
  'aplicaciones',
  'punto',
  'regional',
  'listas',
  'puntos',
  'retos',
  'persona',
  'resultados',
]);

export interface Miga {
  ruta: string;
  titulo: string;
  /** Si se puede abrir: los tramos que solo agrupan no. */
  enlace: boolean;
}

/** Un código o un id (`161`, `C105`, un token largo): es el detalle de algo. */
const esIdentificador = (tramo: string) => /^\d+$/.test(tramo) || /^[A-Za-z]?\d[\w-]*$/.test(tramo);

const capitalizar = (tramo: string) => {
  const texto = decodeURIComponent(tramo).replace(/-/g, ' ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

/** Las apps y sub-módulos de la persona, por su ruta. */
export function appsPorRuta(apps: Application[]): Map<string, Application> {
  const mapa = new Map<string, Application>();
  const recorrer = (lista: Application[]) => {
    for (const app of lista) {
      mapa.set(app.basePath, app);
      recorrer(app.children ?? []);
    }
  };
  recorrer(apps);
  return mapa;
}

/** La ruta de navegación de una pantalla: «Inicio › BI Trade › Ventas Falabella › Metas». */
export function migasDe(pathname: string, apps: Map<string, Application>): Miga[] {
  const tramos = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  if (tramos[0] !== 'inicio') return [];
  const migas: Miga[] = [{ ruta: '/inicio', titulo: 'Inicio', enlace: true }];
  for (let i = 1; i < tramos.length; i += 1) {
    const ruta = `/${tramos.slice(0, i + 1).join('/')}`;
    const tramo = tramos[i];
    const app = apps.get(ruta);
    const anterior = tramos[i - 1];
    let titulo: string;
    if (app) titulo = app.name;
    else if (TRAMOS[tramo]) titulo = TRAMOS[tramo];
    else if (esIdentificador(tramo)) titulo = anterior === 'usuarios' ? 'Usuario' : 'Detalle';
    else titulo = capitalizar(tramo);
    migas.push({ ruta, titulo, enlace: !!app || !SOLO_AGRUPAN.has(tramo) });
  }
  return migas;
}

/**
 * El nombre corto de una pantalla, con su contexto: «Metas · Ventas Falabella».
 * Es lo que se muestra en los fijados y en «Seguir donde quedaste».
 */
export function tituloDe(migas: Miga[]): { titulo: string; contexto: string } {
  const ultima = migas.at(-1);
  if (!ultima) return { titulo: '', contexto: '' };
  // El contexto es la miga anterior que no sea solo un agrupador ni el inicio.
  const contexto = [...migas.slice(1, -1)].reverse().find((m) => m.enlace)?.titulo ?? '';
  return { titulo: ultima.titulo, contexto };
}

/** La app de primer nivel (la de la tarjeta del inicio) a la que pertenece una app o sub-módulo. */
export function raizDe(app: Application, apps: Application[]): Application | null {
  const contiene = (padre: Application): boolean =>
    padre.code === app.code || (padre.children ?? []).some(contiene);
  return apps.find(contiene) ?? null;
}

/** La app (o sub-módulo) donde está una ruta: la de `basePath` más largo que la contenga. */
export function appDeRuta(pathname: string, apps: Map<string, Application>): Application | null {
  let mejor: Application | null = null;
  for (const [ruta, app] of apps) {
    if (
      (pathname === ruta || pathname.startsWith(`${ruta}/`)) &&
      ruta.length > (mejor?.basePath.length ?? 0)
    ) {
      mejor = app;
    }
  }
  return mejor;
}
