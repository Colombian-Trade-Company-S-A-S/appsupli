import { useContext, type ReactNode } from 'react';
import { ContextoFuente } from './contexto-fuente';
import {
  biTradeApi,
  biTradeApiFalabella,
  biTradeApiHc,
  biTradeApiTmk,
  type ApiDeCanal,
  type AvanceMensual,
  type Campana,
  type Canal,
  type Concurso,
  type CorteDia,
  type CumplimientoDiario,
  type FiltrosAvance,
  type FiltrosConcurso,
  type FiltrosDia,
  type HojaAvance,
  type Opciones,
  type Producto,
  type PuntoVenta,
  type ResultadoQuery,
  type RespuestaQueryVentas,
} from './api';

/** Los reportes .xlsx del portal de Homecenter: ventas (con canales) e inventario. */
export interface ImportadorHc {
  leerVentas: typeof biTradeApiHc.leerReporteVentas;
  ventas: typeof biTradeApiHc.importarReporteVentas;
  inventario: typeof biTradeApiHc.importarReporteInventario;
  /** Los productos que quedaron en precio 0, en la plantilla de productos. */
  plantillaSinPrecio: typeof biTradeApiHc.plantillaSinPrecio;
}

/** Los reportes .csv del portal de Falabella: ventas diarias e inventario. */
export interface ImportadorFalabella {
  ventas: typeof biTradeApiFalabella.importarReporteVentas;
  inventario: typeof biTradeApiFalabella.importarReporteInventario;
}

/** Una hoja del tablero. El orden de la lista es el de las pestañas. */
export type HojaTablero = 'mes' | 'dia' | 'tickets' | 'analisis' | 'variaciones' | 'comparativo';

/** Los CRUD de un canal: los mismos recursos, cada canal con sus tablas. */
export type RecursosCanal = Pick<
  typeof biTradeApi,
  'ventas' | 'productos' | 'precios' | 'puntosVenta' | 'inventario' | 'metas'
>;

/**
 * Lo que distingue a un canal en pantalla. Lo usan la app y el enlace
 * público, para que el mismo tablero se llame igual en los dos lados.
 */
export const PERFILES: Record<
  Canal,
  {
    titulo: string;
    nombreCanal: string;
    hojas: HojaTablero[];
    conPuntos: boolean;
    catalogoHc?: boolean;
    metaPorPunto?: boolean;
    exportaPuntosVenta?: boolean;
  }
> = {
  claro: {
    titulo: 'BI Claro punto de venta',
    nombreCanal: 'Claro',
    hojas: ['mes', 'dia', 'tickets'],
    conPuntos: true,
  },
  // Los canales aparte no tienen concurso de tickets ni puntos: solo el mes y
  // el día, en dinero y unidades.
  hc: {
    titulo: 'Informe de Ventas HC',
    nombreCanal: 'Homecenter',
    hojas: ['mes', 'dia'],
    conPuntos: false,
    catalogoHc: true,
    metaPorPunto: true,
    exportaPuntosVenta: true,
  },
  falabella: {
    titulo: 'Informe de Ventas Falabella',
    nombreCanal: 'Falabella',
    hojas: ['mes', 'dia'],
    conPuntos: false,
    exportaPuntosVenta: true,
  },
  tmk: {
    titulo: 'Informe Tmk Ecommerce Claro',
    nombreCanal: 'Tmk Ecommerce Claro',
    hojas: ['mes', 'dia'],
    conPuntos: false,
  },
};

/**
 * De dónde salen los datos del tablero, y qué se puede hacer con ellos.
 *
 * Las hojas y los CRUD son los mismos para Claro, Homecenter, Falabella, Tmk
 * Ecommerce Claro y el enlace público: lo único que cambia es a quién le piden los datos, cómo se
 * llama el canal y si se puede sacar o editar información. Con esto las
 * páginas no se duplican; cada canal solo cambia la fuente.
 */
export interface FuenteDatos {
  /** Identifica la fuente en la caché de consultas. */
  clave: string;
  /** Sin exportar, importar, editar ni ir a los CRUD. */
  soloLectura: boolean;
  /** Ruta de la primera hoja; las otras hojas y los CRUD cuelgan de ella. */
  base: string;
  canal: Canal;
  /** Título de la primera hoja. */
  titulo: string;
  /** Cómo se nombra el canal en pantalla: «Precio Claro», «Precio Homecenter». */
  nombreCanal: string;
  hojas: HojaTablero[];
  /** Si el canal mide en puntos. Solo Claro: los demás van en dinero y unidades. */
  conPuntos: boolean;
  /**
   * Los catálogos de Homecenter: sus productos traen EAN y SKU Coltrade y solo
   * exigen código y nombre; sus puntos de venta tienen categoría (A, B o C).
   */
  catalogoHc?: boolean;
  /**
   * La meta es de la tienda en el mes, en pesos, no de cada producto en
   * unidades. Solo HC: no hay meta de unidades ni por producto que mostrar.
   */
  metaPorPunto?: boolean;
  /** Si la tabla de puntos de venta tiene «Exportar Excel»: HC y Falabella. */
  exportaPuntosVenta?: boolean;
  avanceMensual: (filtros: FiltrosAvance) => Promise<AvanceMensual>;
  cumplimientoDiario: (filtros: FiltrosDia) => Promise<CumplimientoDiario>;
  tickets: (filtros: FiltrosConcurso) => Promise<Concurso>;
  opciones: () => Promise<Opciones>;
  productos: (filtros?: Record<string, unknown>) => Promise<Producto[]>;
  puntosVenta: (filtros?: Record<string, unknown>) => Promise<PuntoVenta[]>;
  campanas: () => Promise<Campana[]>;
  exportarAvance: (filtros: FiltrosAvance, hoja?: HojaAvance) => Promise<unknown>;
  exportarDia: (filtros: FiltrosDia, corte?: CorteDia) => Promise<unknown>;
  /** Los CRUD del canal. Solo en la app: el tablero público no edita. */
  recursos?: RecursosCanal;
  /** El detalle del canal completo, al final del tablero. Solo en la app. */
  detalleCanal?: typeof biTradeApi.detalleCanal;
  /** El detalle de un punto de venta: en la app y en el enlace público. */
  detallePunto?: typeof biTradeApi.detallePunto;
  /** El detalle de una regional: en la app y en el enlace público, salvo en Tmk. */
  detalleRegional?: typeof biTradeApi.detalleRegional;
  /** El importador del informe del ERP. Solo Claro y Tmk Ecommerce Claro. */
  importarInforme?: typeof biTradeApi.importarInforme;
  /** El querie de inventario del portal de Homecenter. Solo HC. */
  importarQuery?: (archivo: File) => Promise<ResultadoQuery>;
  /** El querie de ventas del portal de Homecenter. Solo HC. */
  importarQueryVentas?: (archivo: File, sobrescribir: boolean) => Promise<RespuestaQueryVentas>;
  /** Los reportes .csv del portal de Falabella. Solo Falabella. */
  importarFalabella?: ImportadorFalabella;
  /** Los reportes .xlsx del portal de Homecenter, desde el tablero. Solo HC. */
  importarHc?: ImportadorHc;
  /** La hoja «Análisis de información», como en los Power BI. Solo en la app. */
  analisis?: typeof biTradeApi.analisis;
  /** La hoja «Variaciones», como en los Power BI. Solo en la app. */
  variaciones?: typeof biTradeApi.variaciones;
  /** La hoja «Comparativo Sell Out», como en el Power BI de HC. Solo HC, en la app. */
  comparativo?: typeof biTradeApiHc.comparativo;
}

/**
 * Las dos hojas que vienen de los Power BI. Van en la fuente de la app y no
 * en `PERFILES` para que el enlace público, que no las tiene, no las muestre.
 */
const HOJAS_DE_ANALISIS: HojaTablero[] = ['analisis', 'variaciones'];

/** Claro, con sesión: todo habilitado. */
export const fuenteApp: FuenteDatos = {
  clave: 'app',
  soloLectura: false,
  base: '/inicio/bi-trade/claro',
  canal: 'claro',
  ...PERFILES.claro,
  hojas: [...PERFILES.claro.hojas, ...HOJAS_DE_ANALISIS],
  analisis: biTradeApi.analisis,
  variaciones: biTradeApi.variaciones,
  avanceMensual: biTradeApi.avanceMensual,
  cumplimientoDiario: biTradeApi.cumplimientoDiario,
  tickets: biTradeApi.tickets,
  opciones: biTradeApi.opciones,
  productos: (filtros) => biTradeApi.productos.list(filtros),
  puntosVenta: (filtros) => biTradeApi.puntosVenta.list(filtros),
  campanas: () => biTradeApi.campanas.list(),
  exportarAvance: biTradeApi.avanceMensualExportar,
  exportarDia: biTradeApi.cumplimientoDiarioExportar,
  recursos: biTradeApi,
  detalleCanal: biTradeApi.detalleCanal,
  detallePunto: biTradeApi.detallePunto,
  detalleRegional: biTradeApi.detalleRegional,
  importarInforme: biTradeApi.importarInforme,
};

/**
 * Un canal aparte, con sesión: sus propias tablas, las mismas pantallas. Sin
 * concurso de tickets: la hoja no existe, así que `tickets` nunca se pide.
 */
function fuenteDeCanal(
  canal: Exclude<Canal, 'claro'>,
  base: string,
  recursos: ApiDeCanal,
): FuenteDatos {
  return {
    clave: `app-${canal}`,
    soloLectura: false,
    base,
    canal,
    ...PERFILES[canal],
    hojas: [...PERFILES[canal].hojas, ...HOJAS_DE_ANALISIS],
    analisis: recursos.analisis,
    variaciones: recursos.variaciones,
    avanceMensual: recursos.avanceMensual,
    cumplimientoDiario: recursos.cumplimientoDiario,
    tickets: () => Promise.reject(new Error(`${PERFILES[canal].nombreCanal} no tiene concurso.`)),
    opciones: recursos.opciones,
    productos: (filtros) => recursos.productos.list(filtros),
    puntosVenta: (filtros) => recursos.puntosVenta.list(filtros),
    campanas: () => Promise.resolve([]),
    exportarAvance: recursos.avanceMensualExportar,
    exportarDia: recursos.cumplimientoDiarioExportar,
    recursos,
    detalleCanal: recursos.detalleCanal,
    detallePunto: recursos.detallePunto,
    detalleRegional: recursos.detalleRegional,
  };
}

const baseHc = fuenteDeCanal('hc', '/inicio/bi-trade/ventas-hc', biTradeApiHc);

export const fuenteHc: FuenteDatos = {
  ...baseHc,
  // Al lado de Variaciones, como en su Power BI.
  hojas: [...baseHc.hojas, 'comparativo'],
  comparativo: biTradeApiHc.comparativo,
  importarQuery: biTradeApiHc.importarQuery,
  importarQueryVentas: biTradeApiHc.importarQueryVentas,
  importarHc: {
    leerVentas: biTradeApiHc.leerReporteVentas,
    ventas: biTradeApiHc.importarReporteVentas,
    inventario: biTradeApiHc.importarReporteInventario,
    plantillaSinPrecio: biTradeApiHc.plantillaSinPrecio,
  },
};

export const fuenteFalabella: FuenteDatos = {
  ...fuenteDeCanal('falabella', '/inicio/bi-trade/ventas-falabella', biTradeApiFalabella),
  importarFalabella: {
    ventas: biTradeApiFalabella.importarReporteVentas,
    inventario: biTradeApiFalabella.importarReporteInventario,
  },
};

export const fuenteTmk: FuenteDatos = {
  ...fuenteDeCanal('tmk', '/inicio/bi-trade/ventas-tmk', biTradeApiTmk),
  importarInforme: biTradeApiTmk.importarInforme,
  // En Tmk el detalle es solo por punto de venta: la regional no enlaza.
  detalleRegional: undefined,
};

export function FuenteDatosProvider({
  fuente,
  children,
}: {
  fuente: FuenteDatos;
  children: ReactNode;
}) {
  return <ContextoFuente.Provider value={fuente}>{children}</ContextoFuente.Provider>;
}

/**
 * La fuente del canal en que se está. Fuera de un proveedor es Claro en la
 * app: sus páginas (/bi-trade/claro/…) no van dentro de uno. El contexto vive
 * aparte, en `contexto-fuente`, para no duplicarse (ver allí por qué).
 */
export const useFuente = (): FuenteDatos => useContext(ContextoFuente) ?? fuenteApp;
