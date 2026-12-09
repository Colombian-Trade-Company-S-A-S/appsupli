import { ApiError, api, httpClient } from '@/shared/api/http-client';
import type { Informe } from './permisos';

export type RegionalPdv = 'Zona Sur' | 'Zona Norte' | 'Plaza Claro' | 'Nacional';
export type MaterialesPdv = 'Todos los materiales' | 'Sin todos los materiales';
export type CategoriaHc = 'A' | 'B' | 'C';

export interface PuntoVenta {
  idPuntoVenta: string;
  nombrePdv: string;
  regional: RegionalPdv | null;
  materiales: MaterialesPdv | null;
  /** Solo Homecenter. */
  categoria?: CategoriaHc | null;
  /** Solo Claro: si el punto tiene asesor. */
  asesorPdv?: boolean;
  ventasCount: number;
}

export interface Producto {
  idProducto: string;
  /** Solo Homecenter: su catálogo trae EAN y SKU Coltrade. */
  ean?: string | null;
  skuColtrade?: string | null;
  nombreProducto: string;
  /** El nombre de una marca del catálogo. En Homecenter puede faltar. */
  marca: string | null;
  precioVentaClaro: number | null;
  /**
   * El precio Coltrade base: el que vale los días que ningún precio por
   * periodo cubre. En Homecenter puede faltar.
   */
  precioVentaColtrade: number | null;
  puntaje: number | null;
  ventasCount: number;
  /** El precio Coltrade de hoy: el del periodo vigente o, si no hay, el base. */
  precioHoy: number | null;
  /** Cuántos precios por periodo tiene registrados. */
  preciosCount: number;
  /**
   * Solo Claro: si sus ventas entran al importar. Apagado, el importador las
   * omite; lo ya cargado se queda.
   */
  cuentaVentas?: boolean;
  /** Solo Claro: si es del plan Recomiéndame Belkin, cuyas ventas entran siempre. */
  delPlanBelkin?: boolean;
}

/**
 * El precio Coltrade de un producto entre dos fechas. Sin `hasta`, sigue
 * vigente. Las ventas valen el precio de su día; las metas, el promedio del
 * mes por días hábiles.
 */
export interface PrecioPeriodo {
  idPrecio: number;
  idProducto: string;
  nombreProducto: string;
  desde: string;
  hasta: string | null;
  precioVentaColtrade: number;
}

export type PrecioPeriodoPayload = Pick<
  PrecioPeriodo,
  'idProducto' | 'desde' | 'hasta' | 'precioVentaColtrade'
>;

/** Una marca del catálogo: una sola lista para los cuatro canales. */
export interface Marca {
  idMarca: number;
  nombre: string;
  /** Cuántos productos la usan, en todos los canales. */
  productosCount: number;
}

export interface Venta {
  idVenta: number;
  idProducto: string;
  nombreProducto: string;
  marca: string | null;
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string;
  fechaVenta: string;
  cantidadVendida: number;
  precioVentaColtrade: number | null;
  totalColtrade: number | null;
}

export interface Inventario {
  idInventario: number;
  idProducto: string;
  nombreProducto: string;
  marca: string | null;
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string;
  cantidadInventario: number;
}

export interface MetaComercial {
  idMeta: number;
  idProducto: string;
  nombreProducto: string;
  marca: string | null;
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string;
  fechaMeta: string;
  metaCantidad: number;
  /** Del producto. Se manda de vuelta para poder mostrar el cálculo. */
  precioVentaColtrade: number | null;
  puntaje: number;
  /** Calculados en el backend: unidades × precio y unidades × puntaje. */
  metaDinero: number | null;
  metaPuntos: number;
}

/** Una fila del cumplimiento: lo real, la meta y el % de cada medida. */
export interface FilaCumplimiento {
  key: string;
  label: string;
  realCantidad: number;
  realDinero: number;
  realPuntos: number;
  metaCantidad: number;
  metaDinero: number;
  metaPuntos: number;
  cumplimientoCantidad: number;
  cumplimientoDinero: number;
  cumplimientoPuntos: number;
  inventario: number;
}

export interface Cumplimiento {
  filtros: { regional: string; marca: string; desde: string; hasta: string };
  totales: {
    realCantidad: number;
    realDinero: number;
    realPuntos: number;
    metaCantidad: number;
    metaDinero: number;
    metaPuntos: number;
    cumplimientoCantidad: number;
    cumplimientoDinero: number;
    cumplimientoPuntos: number;
    inventarioUnidades: number;
    inventarioRegistros: number;
    cobertura: number;
  };
  porPuntoVenta: FilaCumplimiento[];
  porMarca: FilaCumplimiento[];
  porProducto: FilaCumplimiento[];
}

/** Un día del mes en la serie del avance. */
export interface DiaAvance {
  dia: number;
  fecha: string;
  /** Falso en domingos y festivos: esos días no entran en el reparto. */
  habil: boolean;
  metaDiaria: number;
  ventas: number;
  cantidad: number;
  cumplimiento: number;
  ventasAcumuladas: number;
  metaAcumulada: number;
}

/** Una fila de las tablas de avance: la meta del mes contra lo vendido. */
export interface FilaAvance {
  key: string;
  label: string;
  metaMensual: number;
  importe: number;
  cantidad: number;
  inventario: number;
  /** El stock a precio Coltrade de hoy. */
  inventarioValor: number;
  cumplimiento: number;
  /** Hasta dónde llegaría el cumplimiento si vendiera todo el stock. */
  cumplimientoAlcanzable: number;
}

/** Una fila del corte por producto del detalle de un punto. */
export interface FilaProductoPunto extends FilaAvance {
  marca: string;
  /** Meta del mes en unidades. */
  metaCantidad: number;
}

/** Un producto con meta que va por debajo de lo esperado a esta altura del mes. */
export interface ProductoAReforzar {
  key: string;
  label: string;
  marca: string;
  cumplimiento: number;
  metaCantidad: number;
  cantidad: number;
  faltanUnidades: number;
  unidadesPorDia: number;
  inventario: number;
  sinStock: boolean;
}

/** Lo común del detalle de un punto y de una regional: el tablero recortado y más. */
export interface DetalleAvance extends AvanceMensual {
  porMarca: FilaAvance[];
  porProducto: FilaProductoPunto[];
  ritmo: {
    /** En una regional se cuentan todos los días del mes (no hay descanso); en un punto, los hábiles. */
    todosLosDias: boolean;
    habilesTotales: number;
    habilesCorridos: number;
    habilesRestantes: number;
    /** El % del mes que debería llevar vendido a esta altura. */
    esperado: number;
    promedioDiario: number;
    promedioDiarioUnidades: number;
    falta: number;
    faltaUnidades: number;
    /** Lo que tiene que vender cada día hábil que queda para cumplir. */
    necesarioDiario: number;
    necesarioDiarioUnidades: number;
    /** En cuánto cierra el mes si sigue a su promedio. */
    proyectado: number;
    cumplimientoProyectado: number;
    diasSinVenta: number;
  };
  aReforzar: ProductoAReforzar[];
  ventas: Array<{
    fecha: string;
    idProducto: string;
    producto: string;
    marca: string;
    idPuntoVenta: string;
    punto: string;
    cantidad: number;
    importe: number;
  }>;
}

/**
 * El detalle del canal completo, para el final del tablero: con los mismos
 * filtros que el tablero (regional, punto, marca).
 */
export interface DetalleCanal extends DetalleAvance {
  /** Cuántas ventas tiene el mes: `ventas` trae solo las más recientes. */
  ventasTotal: number;
}

/** Todo el mes de un punto de venta. */
export interface DetallePunto extends DetalleAvance {
  punto: { idPuntoVenta: string; nombre: string; regional: string };
}

/** Todo el mes de una regional, con el avance de cada uno de sus puntos. */
export interface DetalleRegional extends DetalleAvance {
  regional: { nombre: string; puntos: number; puntosConMeta: number; puntosQueCumplen: number };
}

export interface AvanceMensual {
  periodo: {
    anio: number;
    mes: number;
    /** `AAAA-MM`, el mismo formato de un `<input type="month">`. */
    valor: string;
    diasDelMes: number;
    diasHabiles: number;
    domingos: number;
    festivos: string[];
  };
  filtros: { regional: string; marca: string };
  totales: {
    metaDinero: number;
    metaCantidad: number;
    metaDiaria: number;
    ventasDinero: number;
    ventasCantidad: number;
    cumplimiento: number;
    inventarioUnidades: number;
  };
  serie: DiaAvance[];
  porRegional: FilaAvance[];
  porPuntoVenta: FilaAvance[];
  /** Los puntos que ofrece el filtro: todos los del canal. */
  puntosVenta: PuntoDelTablero[];
}

/** Un punto de venta del filtro de los tableros. */
export interface PuntoDelTablero {
  idPuntoVenta: string;
  nombrePdv: string;
}

/** Una fila de cualquiera de los cortes del tablero. */
export interface Corte {
  key: string;
  label: string;
  unidades: number;
  ingresos: number;
  operaciones: number;
  participacion: number;
}

export interface Dashboard {
  filtros: { regional: string; marca: string };
  totales: {
    unidades: number;
    ingresos: number;
    operaciones: number;
    ticketPromedio: number;
    puntosVenta: number;
    productos: number;
  };
  porRegional: Corte[];
  porMarca: Corte[];
  topProductos: Corte[];
  topPuntosVenta: Corte[];
  materiales: Corte[];
  evolucion: Array<{ mes: string | null; unidades: number; ingresos: number }>;
}

export interface Opciones {
  regionales: Array<{ value: RegionalPdv; label: string }>;
  materiales: Array<{ value: MaterialesPdv; label: string }>;
  marcas: string[];
  /** Solo Homecenter. */
  categorias?: Array<{ value: CategoriaHc; label: string }>;
}

export interface FiltrosDashboard {
  regional?: string;
  marca?: string;
  /** En snake_case: es un parámetro de la query, no un campo del JSON. */
  id_punto_venta?: string;
}

/** El cumplimiento además se puede acotar a un periodo. */
export interface FiltrosCumplimiento extends FiltrosDashboard {
  desde?: string;
  hasta?: string;
}

/**
 * El avance se mide sobre un mes entero, no sobre un rango.
 *
 * La meta es mensual: un corte de «15 de marzo a 20 de abril» no tendría
 * contra qué medirse, así que aquí se pide año y mes.
 */
export interface FiltrosAvance extends FiltrosDashboard {
  anio: number;
  mes: number;
}

/** Qué bloque del tablero baja en el .xlsx. Sin `hoja`, bajan los tres. */
export type HojaAvance = 'serie' | 'regional' | 'puntos';

/**
 * Qué hacer con las ventas del mes que ya están cargadas.
 *
 * `completar` respeta los días que ya tienen ventas y llena los vacíos;
 * `sobrescribir` borra el mes y deja lo que traiga el archivo.
 */
export type ModoImportacion = 'completar' | 'sobrescribir';

/** Un día del querie de ventas que ya tenía ventas cargadas. */
export interface DiaConVentas {
  fecha: string;
  registros: number;
}

/** Lo que devuelve el querie de ventas de Homecenter cuando carga. */
export interface ResultadoQueryVentas {
  dias: string[];
  filasLeidas: number;
  sinUnidades: number;
  sinTienda: number;
  sinProducto: number;
  sinPuntoVenta: number;
  productosFaltantes: string[];
  puntosFaltantes: string[];
  creadas: number;
  unidades: number;
  eliminadas: number;
  message: string;
}

/**
 * El querie de ventas carga, o se detiene porque algún día ya tenía ventas.
 * Lo segundo no es un error: es la pregunta de si sobrescribir esos días.
 */
export type RespuestaQueryVentas =
  | { conflicto: false; resultado: ResultadoQueryVentas }
  | { conflicto: true; diasConVentas: DiaConVentas[]; message: string };

/** Lo que devuelve el querie de inventario de Homecenter. */
export interface ResultadoQuery {
  /** El día que se cargó: el más reciente del archivo. */
  fecha: string;
  fechasEnArchivo: string[];
  filasDelDia: number;
  deOtrosDias: number;
  sinUnidades: number;
  sinTienda: number;
  sinProducto: number;
  sinPuntoVenta: number;
  productosFaltantes: string[];
  puntosFaltantes: string[];
  creados: number;
  unidades: number;
  eliminados: number;
  message: string;
}

/** Lo que no cruzó de un reporte de Falabella: los códigos a crear en la app. */
interface FaltantesReporte {
  filasLeidas: number;
  /** Filas con 0 unidades o negativas: no entran. */
  sinUnidades: number;
  sinProducto: number;
  sinPuntoVenta: number;
  productosFaltantes: string[];
  puntosFaltantes: string[];
}

/** Los productos que se crearon con los datos del mismo reporte. */
interface CreadosReporte {
  productosCreados: number;
  puntosCreados: number;
  marcasCreadas: string[];
  /** Filas de Falabella.com: no entran. */
  deFalabellaCom: number;
}

/** Lo que devuelve el reporte «Ventas diarias» de Falabella cuando carga. */
export interface ResultadoReporteVentas extends FaltantesReporte, CreadosReporte {
  dias: string[];
  /** Ventas de un producto sin meta: en Falabella siempre 0, porque entra todo. */
  sinMeta: number;
  creadas: number;
  unidades: number;
  eliminadas: number;
  message: string;
}

/** Lo que devuelve el reporte «Análisis semanal» (inventario) de Falabella. */
export interface ResultadoReporteInventario extends FaltantesReporte, CreadosReporte {
  creados: number;
  unidades: number;
  eliminados: number;
  message: string;
}

/** Un producto del reporte que no existe en el canal, como quedaría al crearlo. */
export interface ProductoPorCrear {
  idProducto: string;
  nombreProducto: string;
  marca: string | null;
  /** La marca no está en el catálogo: se crea con el producto. */
  marcaNueva: boolean;
  /** Valor de una unidad: precio del canal y precio Coltrade. `null` si el reporte no lo trae. */
  precio: number | null;
  /** Solo HC. */
  ean?: string | null;
  /** Solo HC. */
  skuColtrade?: string | null;
}

/** Una tienda del reporte que no existe en el canal, como quedaría al crearla. Solo HC. */
export interface PuntoPorCrear {
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string | null;
  materiales: string | null;
  categoria: string | null;
}

/** El reporte trae productos (o tiendas) que no existen: la pregunta de si crearlos. */
export interface PreguntaProductos {
  productos: ProductoPorCrear[];
  /** En HC las tiendas también se crean; en Falabella siempre va vacía. */
  puntos: PuntoPorCrear[];
  marcasNuevas: string[];
  /** Tiendas que no existen y no se crean (Falabella): sus filas se omiten. */
  puntosFaltantes: string[];
  message: string;
}

/** Un canal de venta del reporte de HC, con lo que trae para cargar. */
export interface CanalReporte {
  canal: string;
  /** Filas de 1 unidad o más. */
  ventas: number;
  unidades: number;
}

/** Lo que trae el reporte de ventas de HC, antes de cargar: para elegir canales. */
export interface LecturaReporteHc {
  canales: CanalReporte[];
  /** Lo que trae de Venta Distancia (tienda 7703670900993 o sin EAN de tienda). */
  ventaDistancia: { ventas: number; unidades: number };
  dias: string[];
  filasLeidas: number;
}

interface CatalogoCreado {
  productosCreados: number;
  /** De los creados, los que quedaron en precio 0 (el inventario no trae valor). */
  productosSinPrecio: number;
  puntosCreados: number;
  marcasCreadas: string[];
}

interface CruceReporteHc {
  sinUnidades: number;
  sinTienda: number;
  sinProducto: number;
  sinPuntoVenta: number;
  productosFaltantes: string[];
  puntosFaltantes: string[];
}

/** Lo que devuelve el reporte de ventas de HC cuando carga. */
export interface ResultadoReporteVentasHc extends CruceReporteHc, CatalogoCreado {
  dias: string[];
  canales: string[];
  filasLeidas: number;
  fueraDeCanal: number;
  incluyeVentaDistancia: boolean;
  /** Filas de Venta Distancia que no entraron porque no se pidió cargarlas. */
  deVentaDistancia: number;
  creadas: number;
  unidades: number;
  eliminadas: number;
  message: string;
}

/** Lo que devuelve el reporte de inventario de HC cuando carga. */
export interface ResultadoReporteInventarioHc extends CruceReporteHc, CatalogoCreado {
  /** El día que se cargó: el más reciente del archivo. */
  fecha: string;
  fechasEnArchivo: string[];
  filasDelDia: number;
  deOtrosDias: number;
  creados: number;
  unidades: number;
  eliminados: number;
  message: string;
}

/** Qué hacer con los productos que no existen, una vez preguntado. */
export type DecisionProductos = 'crear' | 'omitir';

export interface OpcionesReporte {
  sobrescribir?: boolean;
  productos?: DecisionProductos;
  /** Solo ventas HC: los canales que entran. Vacío, todos. */
  canales?: string[];
  /** Solo ventas HC: cargar también Venta Distancia, que por defecto no entra. */
  incluirVentaDistancia?: boolean;
}

/**
 * Un reporte carga, o se detiene a preguntar antes de escribir nada: si crear
 * los productos que faltan, o (solo ventas) si sobrescribir días con ventas.
 * Las preguntas no son errores: se responden volviendo a subir con la decisión.
 */
export type RespuestaReporte<T> =
  | { tipo: 'listo'; resultado: T }
  | { tipo: 'productos'; pregunta: PreguntaProductos }
  | { tipo: 'dias'; diasConVentas: DiaConVentas[]; message: string };

/** Lo que responde la importación del informe del ERP. */
export interface ResultadoInforme {
  periodo: string;
  modo: ModoImportacion;
  ventas: {
    creadas: number;
    unidades: number;
    eliminadas: number;
    filasLeidas: number;
    fueraDelMes: number;
    sinProducto: number;
    sinPuntoVenta: number;
    /** Ventas de un producto sin meta ese mes en ese punto: hoy ningún canal las omite. */
    sinMeta: number;
    /** Solo Claro: ventas de un producto con «Cuenta ventas» apagado (y que no es del plan Belkin). */
    noCuentan?: number;
    omitidasPorDia: number;
    diasCargados: string[];
    diasRespetados: string[];
  };
  inventario: {
    creados: number;
    unidades: number;
    eliminados: number;
    filasLeidas: number;
    sinProducto: number;
    sinPuntoVenta: number;
    reemplazado: boolean;
  };
  /**
   * Solo en Claro: las ventas de los puntos fuera de Coltrade que pasaron al
   * plan Recomiéndame Belkin.
   */
  belkin?: {
    creados: number;
    eliminados: number;
    omitidosPorDia: number;
    puntos: string[];
  } | null;
  /** Solo Tmk: los productos que se eligió crear desde el informe. */
  productosCreados?: number;
  /** De los creados, los que quedaron en $0 porque no se les puso precio. */
  productosSinPrecio?: number;
  marcasCreadas?: string[];
  message: string;
}

/** Un producto que el informe vende en Tmk y no existe en la app, como quedaría al crearlo. */
export interface ProductoDelInforme {
  idProducto: string;
  /** Propuesto desde el «Texto breve de material» del ERP. Se puede cambiar. */
  nombreProducto: string;
  /** Ya resuelta al catálogo («AIWA» → «Aiwa»). `null` si el archivo no la trae. */
  marca: string | null;
  /** La marca no está en el catálogo: se crea con el producto. */
  marcaNueva: boolean;
  /** Las unidades del mes que entran con él si se crea. */
  unidades: number;
}

/** El informe trae productos que no existen: la lista para elegir cuáles crear. */
export interface PreguntaInforme {
  productos: ProductoDelInforme[];
  marcasNuevas: string[];
  message: string;
}

/** Un producto elegido para crear, con lo que la persona escribió. */
export interface ProductoElegido {
  codigo: string;
  nombre: string;
  /** Precio Coltrade, que también va como precio Tmk. `null`: queda en $0. */
  precio: number | null;
}

/** La respuesta a la pregunta de los productos: crear los elegidos o importar sin ellos. */
export type DecisionInforme =
  { productos: 'omitir' } | { productos: 'crear'; crear: ProductoElegido[] };

/**
 * El informe carga, o (solo Tmk) se detiene a preguntar qué productos crear
 * antes de escribir nada. La pregunta no es un error: se responde volviendo a
 * subir con la decisión.
 */
export type RespuestaInforme =
  { tipo: 'listo'; resultado: ResultadoInforme } | { tipo: 'productos'; pregunta: PreguntaInforme };

/**
 * Totales de un listado.
 *
 * Salen de un endpoint aparte, no de sumar la página en el navegador: la tabla
 * muestra 15 filas y estas cifras tienen que cubrir los miles de registros que
 * pasan el filtro.
 */
export interface ResumenVentas {
  registros: number;
  unidades: number;
  ingresos: number;
  puntos: number;
  productos: number;
  puntosVenta: number;
}

export interface ResumenInventario {
  registros: number;
  unidades: number;
  valorizadoTotal: number;
  agotados: number;
  productos: number;
  puntosVenta: number;
}

/** La meta de una tienda HC en un mes, en pesos: no va por producto. */
export interface MetaPunto {
  idMeta: number;
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string | null;
  /** El día 1 del mes de la meta. */
  fechaMeta: string;
  totalMeta: number;
}

export interface MetaPuntoPayload {
  idPuntoVenta: string;
  fechaMeta: string;
  totalMeta: number;
}

export interface ResumenMetasPunto {
  registros: number;
  metaDinero: number;
  puntosVenta: number;
}

export interface ResumenMetas {
  registros: number;
  metaCantidad: number;
  metaDinero: number;
  metaPuntos: number;
  productos: number;
  puntosVenta: number;
}

/** Una fila del cumplimiento de un día: lo real contra la cuota del día. */
export interface FilaDia {
  key: string;
  label: string;
  realDinero: number;
  realCantidad: number;
  realPuntos: number;
  metaDinero: number;
  metaCantidad: number;
  metaPuntos: number;
  /** La meta del mes de donde salió la cuota, para poder rastrearla. */
  metaMensualDinero: number;
  cumplimientoDinero: number;
  cumplimientoCantidad: number;
  cumplimientoPuntos: number;
}

export interface CumplimientoDiario {
  dia: {
    fecha: string;
    anio: number;
    mes: number;
    dia: number;
    /** «martes 8 de septiembre de 2026». */
    nombre: string;
    habil: boolean;
    esDomingo: boolean;
    esFestivo: boolean;
    diasDelMes: number;
    diasHabiles: number;
    /** Los días del mes que no son hábiles, para marcarlos en el selector. */
    diasNoHabiles: number[];
  };
  filtros: { regional: string; marca: string; idProducto: string; idPuntoVenta: string };
  totales: {
    realDinero: number;
    realCantidad: number;
    realPuntos: number;
    operaciones: number;
    metaDinero: number;
    metaCantidad: number;
    metaPuntos: number;
    metaMensualDinero: number;
    metaMensualCantidad: number;
    metaMensualPuntos: number;
    cumplimientoDinero: number;
    cumplimientoCantidad: number;
    cumplimientoPuntos: number;
  };
  porRegional: FilaDia[];
  porPuntoVenta: FilaDia[];
  porMarca: FilaDia[];
  porProducto: FilaDia[];
  /** Los puntos que ofrece el filtro: todos los del canal. */
  puntosVenta: PuntoDelTablero[];
}

/** Los cortes por los que se puede desglosar el día. */
export type CorteDia = 'regional' | 'puntos' | 'marcas' | 'productos';

/**
 * El cumplimiento diario se mira sobre un día, no sobre un rango.
 *
 * La cuota con la que se compara es la del día, así que un corte de varios
 * días no tendría contra qué medirse.
 */
export interface FiltrosDia {
  fecha: string;
  regional?: string;
  marca?: string;
  id_producto?: string;
  id_punto_venta?: string;
}

// ── Análisis de información y Variaciones (los cuatro canales) ─────────────

/** Los cortes de las dos hojas que vienen de los Power BI. */
export interface CortesAnalisis {
  regional?: string;
  materiales?: string;
  id_punto_venta?: string;
  marca?: string;
  id_producto?: string;
}

/** Un punto de venta para el filtro, con su regional para acotarlo. */
export interface PuntoDelAnalisis {
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string | null;
}

/** Un mes y un tramo de sus días: del `dia_desde` al `dia_hasta`. */
export interface FiltrosAnalisis extends CortesAnalisis {
  anio: number;
  mes: number;
  /** Sin él, del 1. */
  dia_desde?: number;
  /** Sin él, hasta el último día del mes, o hasta el último con ventas si es el mes en curso. */
  dia_hasta?: number;
}

/** Contra la meta: la meta del mes, lo vendido en el corte y lo que se debería llevar. */
export interface MedidaMeta {
  metaDinero: number;
  metaCantidad: number;
  ventasDinero: number;
  ventasCantidad: number;
  cumplimiento: number;
  cumplimientoCantidad: number;
  deberiaDinero: number;
  deberiaCantidad: number;
  diferenciaDinero: number;
  diferenciaCantidad: number;
}

export interface FilaMeta extends MedidaMeta {
  key: string;
  label: string;
  marca?: string | null;
  /** La regional del punto, en el corte por punto de venta. */
  regional?: string | null;
}

/** Cada corte de una vista: por regional, por punto (con sus productos), por marca y por producto. */
export interface CortesDe<F> {
  porRegional: F[];
  porPuntoVenta: (F & { productos: F[] })[];
  porMarca: F[];
  porProducto: F[];
}

/** Un periodo contra otro: el año pasado o el mes anterior. Variación en %, o null sin nada antes. */
export interface MedidaComparacion {
  actualDinero: number;
  actualCantidad: number;
  anteriorDinero: number;
  anteriorCantidad: number;
  diferenciaDinero: number;
  diferenciaCantidad: number;
  variacionDinero: number | null;
  variacionCantidad: number | null;
}

export interface FilaComparacion extends MedidaComparacion {
  key: string;
  label: string;
  marca?: string | null;
  regional?: string | null;
}

export interface Comparacion extends CortesDe<FilaComparacion> {
  /** Los días con que se compara; null si el otro mes no tiene esos días. */
  periodo: { desde: string; hasta: string } | null;
  totales: MedidaComparacion & { productosAbajo: number; productosArriba: number };
  porDia: ({ dia: number } & Pick<
    MedidaComparacion,
    'actualDinero' | 'actualCantidad' | 'anteriorDinero' | 'anteriorCantidad'
  >)[];
}

export interface AnalisisInformacion {
  periodo: {
    anio: number;
    mes: number;
    valor: string;
    nombre: string;
    diaDesde: number;
    diaHasta: number;
    diasDelMes: number;
    desde: string;
    hasta: string;
    habilesDelMes: number;
    habilesCorridos: number;
  };
  /** Homecenter: la meta es de la tienda, en pesos; sus productos solo traen lo vendido. */
  metaPorPunto: boolean;
  puntosVenta: PuntoDelAnalisis[];
  contraMeta: CortesDe<FilaMeta> & { totales: MedidaMeta };
  contraAnioPasado: Comparacion;
  contraMesAnterior: Comparacion;
}

/** Un rango de meses: `'2026-01'` a `'2026-12'`. Sin ellos, los últimos doce. */
export interface FiltrosVariaciones extends CortesAnalisis {
  desde?: string;
  hasta?: string;
}

/** Un mes de una fila de Variaciones, con lo que cambió contra el mes anterior. */
export interface CeldaVariacion {
  dinero: number;
  cantidad: number;
  variacionDinero: number | null;
  variacionCantidad: number | null;
}

export interface FilaVariacion {
  key: string;
  label: string;
  marca?: string | null;
  regional?: string | null;
  totalDinero: number;
  totalCantidad: number;
  /** Un elemento por mes, en el orden de `meses`. */
  meses: CeldaVariacion[];
}

export interface Variaciones {
  periodo: { desde: string; hasta: string };
  meses: { valor: string; anio: number; mes: number; nombre: string }[];
  serie: CeldaVariacion[];
  totales: { dinero: number; cantidad: number };
  puntosVenta: PuntoDelAnalisis[];
  porRegional: FilaVariacion[];
  porPuntoVenta: FilaVariacion[];
  porMarca: FilaVariacion[];
  porProducto: FilaVariacion[];
}

// ── Comparativo Sell Out (Homecenter) ──────────────────────────────────────

/** Unos meses (`'1,2,3'`; sin ellos, el año entero) y el año de la participación. */
export interface FiltrosComparativo extends CortesAnalisis {
  meses?: string;
  anio?: number;
}

/**
 * Un año de una fila, con lo de antes con que se compara: el año anterior
 * entero o, si el año va en curso, el anterior hasta el mismo día.
 */
export interface CeldaComparativo extends CeldaVariacion {
  anteriorDinero: number;
  anteriorCantidad: number;
}

export interface FilaComparativo {
  key: string;
  label: string;
  regional?: string | null;
  /** Un elemento por año, en el orden de `anios`. */
  anios: CeldaComparativo[];
}

export interface MesComparativo {
  mes: number;
  nombre: string;
  anios: CeldaComparativo[];
  /** Las semanas del mes que tienen ventas: arrancan el lunes, como en el Power BI. */
  semanas: { semana: number; anios: CeldaComparativo[] }[];
}

/** Lo de una marca o un producto en el año de la participación. */
export interface FilaParticipacion {
  key: string;
  label: string;
  marca?: string | null;
  dinero: number;
  cantidad: number;
}

export interface Comparativo {
  periodo: {
    /** El último día con ventas cargadas. */
    corte: string | null;
    /** El año que todavía no cierra: se compara contra el anterior hasta el mismo día. */
    anioEnCurso: number | null;
    meses: number[];
  };
  anios: number[];
  puntosVenta: PuntoDelAnalisis[];
  totales: CeldaComparativo[];
  porPuntoVenta: FilaComparativo[];
  porMes: MesComparativo[];
  participacion: {
    anio: number | null;
    dinero: number;
    cantidad: number;
    porMarca: FilaParticipacion[];
    porProducto: FilaParticipacion[];
  };
}

/** Un tramo de la escala diaria: tantas ventas, tantos tickets. */
export interface EscalaTicket {
  idEscala?: number;
  ventas: number;
  tickets: number;
}

/** Un tramo del acelerador: al pasar el total, tantos tickets por día cumplido. */
export interface Acelerador {
  idAcelerador?: number;
  ventasTotales: number;
  ticketsPorDia: number;
}

/**
 * Las reglas del concurso.
 *
 * Son datos y no código porque cambian en cada campaña: fechas, escalas,
 * umbrales y qué productos dan premio.
 */
export interface Campana {
  idCampana: number;
  nombre: string;
  desde: string;
  hasta: string;
  activa: boolean;
  ventasMinimas: number;
  ticketsMinimos: number;
  /** Códigos de los productos que dan doble ticket (Bluelight, Privacy…). */
  productosFoco: string[];
  focoMinimo: number;
  productosCargador: string[];
  bonoVentas: number;
  bonoCargadores: number;
  bonoTickets: number;
  escalas: EscalaTicket[];
  aceleradores: Acelerador[];
  /** Días de vigencia, contando los dos extremos. */
  dias: number;
}

export type CampanaPayload = Omit<Campana, 'idCampana' | 'dias'>;

/** Un día de un punto de venta dentro del concurso. */
export interface DiaTicket {
  fecha: string;
  unidades: number;
  foco: number;
  cargador: number;
  ticketsEscala: number;
  ticketsBono: number;
  duplicado: boolean;
  cumplido: boolean;
}

/** El acumulado de un punto de venta en el concurso. */
export interface FilaTicket {
  key: string;
  label: string;
  regional: string;
  unidades: number;
  unidadesFoco: number;
  unidadesCargador: number;
  diasConVenta: number;
  diasCumplidos: number;
  diasDuplicados: number;
  ticketsEscala: number;
  ticketsBono: number;
  ticketsAcelerador: number;
  aceleradorAlcanzado: number;
  tickets: number;
  cumpleVentas: boolean;
  cumpleTickets: boolean;
  participa: boolean;
  faltanVentas: number;
  dias: DiaTicket[];
}

export interface Concurso {
  campana: Campana | null;
  vigente?: boolean;
  totales: {
    puntosVenta?: number;
    participantes?: number;
    tickets?: number;
    ticketsParticipantes?: number;
    unidades?: number;
    diasCumplidos?: number;
  };
  filas: FilaTicket[];
  message?: string;
}

/** El concurso se mira por campaña, con los mismos cortes del resto del BI. */
export interface FiltrosConcurso extends FiltrosDashboard {
  campana?: number;
}

const RUTA = '/bi-trade';

/** Lo que responde el importador cuando todo salió bien. */
export interface ResultadoImportacion {
  created: number;
  updated: number;
  message: string;
}

/**
 * Dispara la descarga de un archivo que devuelve la API.
 *
 * Va por el cliente HTTP y no por un enlace directo: la descarga necesita la
 * cabecera `Authorization`, que un `<a href>` no lleva.
 */
async function descargarArchivo(
  url: string,
  nombrePorDefecto: string,
  params?: Record<string, unknown>,
) {
  const respuesta = await httpClient.get(url, { responseType: 'blob', params });
  const cabecera = String(respuesta.headers['content-disposition'] ?? '');
  // `filename*` trae el nombre con tildes («Guía…»); `filename`, la versión sin ellas.
  const conTildes = /filename\*=UTF-8''([^;]+)/i.exec(cabecera)?.[1];
  const nombre =
    (conTildes ? decodeURIComponent(conTildes) : undefined) ??
    /filename="?([^";]+)"?/.exec(cabecera)?.[1] ??
    nombrePorDefecto;

  const objeto = URL.createObjectURL(respuesta.data as Blob);
  const enlace = document.createElement('a');
  enlace.href = objeto;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(objeto);
}

/**
 * La guía de uso en PDF de un informe: qué es, cómo se lee y cómo se mantiene
 * al día. La arma el servidor con el texto del código desplegado, así que
 * siempre corresponde a la versión del informe que se está usando.
 */
export const descargarGuia = (informe: Informe, nombre: string) =>
  descargarArchivo(
    informe === 'claro' ? `${RUTA}/guia` : `${RUTA}/${informe}/guia`,
    `Guía de uso - ${nombre}.pdf`,
  );

const recurso = <T, P>(ruta: string) => ({
  list: (params?: Record<string, unknown>) => api.getList<T>(`${RUTA}${ruta}`, params),
  create: (payload: P) => api.post<T>(`${RUTA}${ruta}`, payload),
  update: (id: string | number, payload: P) => api.patch<T>(`${RUTA}${ruta}/${id}`, payload),
  remove: (id: string | number) => api.delete<void>(`${RUTA}${ruta}/${id}`),
  /** Vacía la tabla. El backend la bloquea si algo depende de ella. */
  removeAll: () =>
    api.delete<{ deleted: number; message: string }>(`${RUTA}${ruta}/eliminar-todos`),
  /** Descarga el .xlsx en blanco con los encabezados e instrucciones. */
  descargarPlantilla: () => descargarArchivo(`${RUTA}${ruta}/plantilla`, `plantilla${ruta}.xlsx`),
  /**
   * Página del listado, con el total de lo filtrado.
   *
   * Los parámetros de rango van en snake_case (`cantidad_min`) porque la
   * traducción a camelCase del backend solo aplica al cuerpo JSON, no a la
   * query string.
   */
  listPagina: (params?: Record<string, unknown>) => api.getPage<T>(`${RUTA}${ruta}`, params),
  /** Totales de todo lo filtrado, sin importar la paginación. */
  resumen: <R>(params?: Record<string, unknown>) => api.get<R>(`${RUTA}${ruta}/resumen`, params),
  /** Descarga en .xlsx lo filtrado completo, no solo la página visible. */
  exportar: (params?: Record<string, unknown>) =>
    descargarArchivo(`${RUTA}${ruta}/exportar`, `${ruta.slice(1)}.xlsx`, params),
  /** Sube un .xlsx armado con la plantilla. */
  importar: (archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    // Sin `Content-Type`: el navegador lo pone con el boundary del multipart.
    // Si se fija a mano, el backend no puede separar las partes.
    return httpClient
      .post<ResultadoImportacion>(`${RUTA}${ruta}/importar`, cuerpo, {
        headers: { 'Content-Type': undefined },
        // El mismo margen que el informe y que gunicorn: un archivo grande
        // puede pasar de los 30 s normales.
        timeout: 120_000,
      })
      .then((r) => r.data);
  },
});

export type PuntoVentaPayload = Omit<PuntoVenta, 'ventasCount'>;
export type ProductoPayload = Omit<
  Producto,
  'ventasCount' | 'precioHoy' | 'preciosCount' | 'delPlanBelkin'
>;

/**
 * Los precios por periodo de un canal: su CRUD y Excel, más la pregunta de
 * qué precio se aplicaría (`vigente`), para mostrar el total antes de guardar.
 */
const recursoPrecios = (ruta: string) => ({
  ...recurso<PrecioPeriodo, Partial<PrecioPeriodoPayload>>(ruta),
  /** Con `mes`, el precio del mes de esa fecha (el de una meta); sin él, el del día. */
  vigente: (params: { producto: string; fecha: string; mes?: 1 }) =>
    api.get<{ precio: number | null; precioBase: number | null }>(`${RUTA}${ruta}/vigente`, params),
});

/** El catálogo de marcas. Renombrar o fusionar cambia todos los productos que la usan. */
export const marcasApi = {
  ...recurso<Marca, { nombre: string }>('/marcas'),
  fusionar: (id: number, destino: string) =>
    api.post<{ movidos: number; message: string }>(`${RUTA}/marcas/${id}/fusionar`, {
      destino,
    }),
};
export type VentaPayload = Pick<
  Venta,
  'idProducto' | 'idPuntoVenta' | 'fechaVenta' | 'cantidadVendida'
>;
export type InventarioPayload = Pick<
  Inventario,
  'idProducto' | 'idPuntoVenta' | 'cantidadInventario'
>;
/**
 * Lo que se guarda de una meta: solo las unidades.
 *
 * El dinero y los puntos no se envían porque no se guardan; el backend los
 * calcula con el precio y el puntaje del producto, igual que el total de una
 * venta.
 */
export type MetaPayload = Pick<
  MetaComercial,
  'idProducto' | 'idPuntoVenta' | 'fechaMeta' | 'metaCantidad'
>;

/**
 * Sube el informe del ERP a un canal: ventas del mes elegido e inventario
 * completo. Lo tienen Claro y Tmk Ecommerce Claro; Homecenter y Falabella no.
 *
 * `origen` es el archivo elegido en el equipo o el correo del buzón
 * compartido; en ese caso el backend baja el adjunto él mismo.
 */
export type OrigenInforme = File | { mensaje: string; adjunto: string };

const importarInformeEn =
  (ruta: string) =>
  async (
    origen: OrigenInforme,
    mes: { anio: number; mes: number },
    modo: ModoImportacion,
    decision?: DecisionInforme,
  ): Promise<RespuestaInforme> => {
    const cuerpo = new FormData();
    if (origen instanceof File) {
      cuerpo.append('archivo', origen);
    } else {
      cuerpo.append('mensaje', origen.mensaje);
      cuerpo.append('adjunto', origen.adjunto);
    }
    cuerpo.append('anio', String(mes.anio));
    cuerpo.append('mes', String(mes.mes));
    cuerpo.append('modo', modo);
    if (decision) {
      cuerpo.append('productos', decision.productos);
      if (decision.productos === 'crear') cuerpo.append('crear', JSON.stringify(decision.crear));
    }
    try {
      const { data } = await httpClient.post<ResultadoInforme>(`${RUTA}${ruta}`, cuerpo, {
        headers: { 'Content-Type': undefined },
        // El archivo trae once mil filas: el timeout normal no alcanza.
        timeout: 120_000,
      });
      return { tipo: 'listo', resultado: data };
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === 'productos_por_crear'
      ) {
        const cuerpoError = error.body as {
          productosPorCrear: ProductoDelInforme[];
          marcasNuevas: string[];
        };
        return {
          tipo: 'productos',
          pregunta: {
            productos: cuerpoError.productosPorCrear,
            marcasNuevas: cuerpoError.marcasNuevas,
            message: error.message,
          },
        };
      }
      throw error;
    }
  };

/**
 * Las hojas «Análisis de información» y «Variaciones» de un canal: `tramo`
 * vacío es Claro (`/analisis`); los demás, `/hc/analisis` y así.
 */
const hojasDeAnalisis = (tramo: string) => ({
  /** El corte del mes contra la meta, el año pasado y el mes anterior. */
  analisis: (filtros: FiltrosAnalisis) =>
    api.get<AnalisisInformacion>(
      `${RUTA}${tramo}/analisis`,
      filtros as unknown as Record<string, unknown>,
    ),
  /** Lo vendido cada mes contra el mes anterior. */
  variaciones: (filtros: FiltrosVariaciones) =>
    api.get<Variaciones>(
      `${RUTA}${tramo}/variaciones`,
      filtros as unknown as Record<string, unknown>,
    ),
});

export const biTradeApi = {
  ...hojasDeAnalisis(''),
  detalleRegional: (regional: string, mes: { anio: number; mes: number }) =>
    api.get<DetalleRegional>(`${RUTA}/regional-detalle`, { regional, ...mes }),
  detallePunto: (idPunto: string, mes: { anio: number; mes: number }) =>
    api.get<DetallePunto>(`${RUTA}/punto-venta-detalle`, { id_punto_venta: idPunto, ...mes }),
  detalleCanal: (filtros: FiltrosAvance) =>
    api.get<DetalleCanal>(`${RUTA}/detalle`, filtros as unknown as Record<string, unknown>),
  opciones: () => api.get<Opciones>(`${RUTA}/opciones`),
  dashboard: (filtros: FiltrosDashboard) =>
    api.get<Dashboard>(`${RUTA}/dashboard`, filtros as Record<string, unknown>),
  /** Las tres cifras de la tarjeta de Claro en la portada de BI Trade. */
  portada: () =>
    api.get<{ puntosVenta: number; productos: number; operaciones: number }>(`${RUTA}/portada`),
  cumplimiento: (filtros: FiltrosCumplimiento) =>
    api.get<Cumplimiento>(`${RUTA}/cumplimiento`, filtros as Record<string, unknown>),
  avanceMensual: (filtros: FiltrosAvance) =>
    api.get<AvanceMensual>(`${RUTA}/avance-mensual`, filtros as unknown as Record<string, unknown>),
  /**
   * Descarga el tablero en .xlsx con los filtros que hay en pantalla.
   *
   * Sin `hoja` baja las tres vistas del mes en un solo archivo; con `hoja`,
   * solo ese bloque, que es lo que pide el botón de cada tarjeta.
   */
  /**
   * Sube el informe del ERP: ventas del mes elegido e inventario completo.
   *
   * Va por `httpClient` y no por `api.post` para poder mandar el archivo como
   * multipart sin fijar el `Content-Type`, que lo pone el navegador con su
   * boundary.
   */
  importarInforme: importarInformeEn('/importar-informe'),
  avanceMensualExportar: (filtros: FiltrosAvance, hoja?: HojaAvance) =>
    descargarArchivo(`${RUTA}/avance-mensual/exportar`, 'avance.xlsx', {
      ...filtros,
      ...(hoja ? { hoja } : {}),
    }),

  cumplimientoDiario: (filtros: FiltrosDia) =>
    api.get<CumplimientoDiario>(
      `${RUTA}/cumplimiento-diario`,
      filtros as unknown as Record<string, unknown>,
    ),
  cumplimientoDiarioExportar: (filtros: FiltrosDia, corte?: CorteDia) =>
    descargarArchivo(`${RUTA}/cumplimiento-diario/exportar`, 'cumplimiento.xlsx', {
      ...filtros,
      ...(corte ? { corte } : {}),
    }),
  tickets: (filtros: FiltrosConcurso) =>
    api.get<Concurso>(`${RUTA}/tickets`, filtros as Record<string, unknown>),
  ticketsExportar: (filtros: FiltrosConcurso) =>
    descargarArchivo(
      `${RUTA}/tickets/exportar`,
      'tickets.xlsx',
      filtros as Record<string, unknown>,
    ),

  campanas: recurso<Campana, Partial<CampanaPayload>>('/campanas'),
  puntosVenta: recurso<PuntoVenta, Partial<PuntoVentaPayload>>('/puntos-venta'),
  productos: recurso<Producto, Partial<ProductoPayload>>('/productos'),
  precios: recursoPrecios('/precios'),
  ventas: recurso<Venta, Partial<VentaPayload>>('/ventas'),
  inventario: recurso<Inventario, Partial<InventarioPayload>>('/inventario'),
  metas: recurso<MetaComercial, Partial<MetaPayload>>('/metas'),
};

/** Un enlace público del tablero, como lo ve quien lo administra. */
export interface EnlacePublico {
  idEnlace: number;
  /** Qué abre: uno de los tableros, o el formulario del plan Partners. */
  canal: CanalEnlace;
  nombre: string;
  /** Va en la URL. Sin la contraseña no abre nada. */
  token: string;
  activo: boolean;
  expira: string | null;
  /** Activo y sin vencer: si hoy abre o no. */
  vigente: boolean;
  accesos: number;
  ultimoAcceso: string | null;
  createdAt: string;
  creadoPor: string;
}

/**
 * Lo que devuelve crear o regenerar un enlace: la única vez que viaja la
 * contraseña. El backend la guarda como hash y no la puede volver a leer.
 */
export interface EnlaceConClave extends EnlacePublico {
  clave: string;
}

export const enlacesApi = {
  list: (canal: CanalEnlace) => api.getList<EnlacePublico>(`${RUTA}/enlaces`, { canal }),
  create: (payload: { nombre: string; expira: string | null; canal: CanalEnlace }) =>
    api.post<EnlaceConClave>(`${RUTA}/enlaces`, payload),
  update: (id: number, payload: Partial<Pick<EnlacePublico, 'nombre' | 'activo' | 'expira'>>) =>
    api.patch<EnlacePublico>(`${RUTA}/enlaces/${id}`, payload),
  remove: (id: number) => api.delete<void>(`${RUTA}/enlaces/${id}`),
  /** Contraseña nueva, misma URL. Los accesos abiertos dejan de valer. */
  regenerarClave: (id: number) => api.post<EnlaceConClave>(`${RUTA}/enlaces/${id}/regenerar-clave`),
};

/** La URL pública de un enlace, tal como se comparte. */
export const urlDelEnlace = (token: string) =>
  `${window.location.origin}/tablero/${encodeURIComponent(token)}`;

/** La URL del formulario público del plan Partners. */
export const urlDelFormulario = (token: string) =>
  `${window.location.origin}/formulario/${encodeURIComponent(token)}`;

/** La URL del formulario público del plan Recomiéndame Belkin. */
export const urlDelFormularioBelkin = (token: string) =>
  `${window.location.origin}/formulario/belkin/${encodeURIComponent(token)}`;

/** Los canales del BI. Cada uno tiene sus propias tablas. */
export type Canal = 'claro' | 'hc' | 'falabella' | 'tmk';

/** Los planes con formulario abierto por enlace: los únicos enlaces que escriben. */
export type CanalFormulario = 'partners' | 'belkin';

/** El tablero de un plan compartido por enlace. No es un canal: no tiene sus hojas. */
export type CanalTableroPlan = 'belkin_bi';

/**
 * Qué abre un enlace público: el tablero de un canal o de un plan, de solo
 * lectura, o el formulario de un plan.
 */
export type CanalEnlace = Canal | CanalFormulario | CanalTableroPlan;

export const esTableroBelkin = (canal: CanalEnlace | undefined): canal is 'belkin_bi' =>
  canal === 'belkin_bi';

export const esCanalFormulario = (canal: CanalEnlace | undefined): canal is CanalFormulario =>
  canal === 'partners' || canal === 'belkin';

/**
 * La API de un canal aparte —Homecenter, Falabella o Tmk Ecommerce Claro—: los mismos recursos y
 * cálculos que Claro, sobre sus propias tablas (`_hc`, `_falabella`, `_tmk`). Las
 * respuestas tienen la misma forma que las de Claro, así que las pantallas son
 * las mismas. No hay concurso de tickets ni importación del informe del ERP:
 * eso es de Claro.
 */
const apiDeCanal = (tramo: Exclude<Canal, 'claro'>) => ({
  ...hojasDeAnalisis(`/${tramo}`),
  detalleCanal: (filtros: FiltrosAvance) =>
    api.get<DetalleCanal>(
      `${RUTA}/${tramo}/detalle`,
      filtros as unknown as Record<string, unknown>,
    ),
  detalleRegional: (regional: string, mes: { anio: number; mes: number }) =>
    api.get<DetalleRegional>(`${RUTA}/${tramo}/regional-detalle`, { regional, ...mes }),
  detallePunto: (idPunto: string, mes: { anio: number; mes: number }) =>
    api.get<DetallePunto>(`${RUTA}/${tramo}/punto-venta-detalle`, {
      id_punto_venta: idPunto,
      ...mes,
    }),
  opciones: () => api.get<Opciones>(`${RUTA}/${tramo}/opciones`),
  avanceMensual: (filtros: FiltrosAvance) =>
    api.get<AvanceMensual>(
      `${RUTA}/${tramo}/avance-mensual`,
      filtros as unknown as Record<string, unknown>,
    ),
  avanceMensualExportar: (filtros: FiltrosAvance, hoja?: HojaAvance) =>
    descargarArchivo(`${RUTA}/${tramo}/avance-mensual/exportar`, `${tramo}-avance.xlsx`, {
      ...filtros,
      ...(hoja ? { hoja } : {}),
    }),
  cumplimientoDiario: (filtros: FiltrosDia) =>
    api.get<CumplimientoDiario>(
      `${RUTA}/${tramo}/cumplimiento-diario`,
      filtros as unknown as Record<string, unknown>,
    ),
  cumplimientoDiarioExportar: (filtros: FiltrosDia, corte?: CorteDia) =>
    descargarArchivo(
      `${RUTA}/${tramo}/cumplimiento-diario/exportar`,
      `${tramo}-cumplimiento.xlsx`,
      { ...filtros, ...(corte ? { corte } : {}) },
    ),
  puntosVenta: recurso<PuntoVenta, Partial<PuntoVentaPayload>>(`/${tramo}/puntos-venta`),
  productos: recurso<Producto, Partial<ProductoPayload>>(`/${tramo}/productos`),
  precios: recursoPrecios(`/${tramo}/precios`),
  ventas: recurso<Venta, Partial<VentaPayload>>(`/${tramo}/ventas`),
  inventario: recurso<Inventario, Partial<InventarioPayload>>(`/${tramo}/inventario`),
  metas: recurso<MetaComercial, Partial<MetaPayload>>(`/${tramo}/metas`),
});

/** Lo que tiene cualquier canal aparte: sus CRUD y sus tableros. */
export type ApiDeCanal = ReturnType<typeof apiDeCanal>;

export const biTradeApiHc = {
  ...apiDeCanal('hc'),
  /** La hoja «Comparativo Sell Out»: cada año contra el anterior. */
  comparativo: (filtros: FiltrosComparativo) =>
    api.get<Comparativo>(`${RUTA}/hc/comparativo`, filtros as unknown as Record<string, unknown>),
  /** Las metas de HC: una por tienda y mes, en pesos (la misma ruta, otra forma). */
  metasPunto: recurso<MetaPunto, Partial<MetaPuntoPayload>>('/hc/metas'),
  /** Lee el reporte de ventas sin cargar nada: qué canales trae, para elegir. */
  leerReporteVentas: (archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    cuerpo.append('previsualizar', '1');
    return httpClient
      .post<LecturaReporteHc>(`${RUTA}/hc/ventas/importar-reporte`, cuerpo, {
        headers: { 'Content-Type': undefined },
        timeout: 120_000,
      })
      .then((r) => r.data);
  },
  /**
   * Carga las ventas del reporte del portal de los canales elegidos. Antes de
   * guardar pregunta si crear los productos y tiendas que falten, y si
   * sobrescribir los días que ya tenían ventas.
   */
  importarReporteVentas: (archivo: File, opciones?: OpcionesReporte) =>
    subirReporte<ResultadoReporteVentasHc>('/hc/ventas/importar-reporte', archivo, opciones),
  /** Reemplaza el inventario con el reporte del portal. Antes pregunta si crear lo que falte. */
  importarReporteInventario: (archivo: File, opciones?: OpcionesReporte) =>
    subirReporte<ResultadoReporteInventarioHc>(
      '/hc/inventario/importar-reporte',
      archivo,
      opciones,
    ),
  /**
   * La plantilla de productos ya llena con los que no tienen precio, para
   * ponérselo y subirla por el «Importar Excel» de productos.
   */
  plantillaSinPrecio: () =>
    descargarArchivo(`${RUTA}/hc/productos/plantilla-sin-precio`, 'productos-hc-sin-precio.xlsx'),
  /** Reemplaza el inventario con el querie del portal de Homecenter. */
  importarQuery: (archivo: File) => {
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    return httpClient
      .post<ResultadoQuery>(`${RUTA}/hc/inventario/importar-query`, cuerpo, {
        headers: { 'Content-Type': undefined },
        timeout: 120_000,
      })
      .then((r) => r.data);
  },
  /**
   * Carga las ventas del querie del portal de Homecenter. Sin `sobrescribir`,
   * si algún día del archivo ya tiene ventas no se guarda nada y vuelve la
   * lista de esos días.
   */
  importarQueryVentas: async (
    archivo: File,
    sobrescribir: boolean,
  ): Promise<RespuestaQueryVentas> => {
    const cuerpo = new FormData();
    cuerpo.append('archivo', archivo);
    if (sobrescribir) cuerpo.append('modo', 'sobrescribir');
    try {
      const { data } = await httpClient.post<ResultadoQueryVentas>(
        `${RUTA}/hc/ventas/importar-query`,
        cuerpo,
        { headers: { 'Content-Type': undefined }, timeout: 120_000 },
      );
      return { conflicto: false, resultado: data };
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && error.code === 'dias_con_ventas') {
        const cuerpoError = error.body as { diasConVentas: DiaConVentas[] };
        return {
          conflicto: true,
          diasConVentas: cuerpoError.diasConVentas,
          message: error.message,
        };
      }
      throw error;
    }
  },
};
/**
 * Sube un reporte de un portal (Falabella, HC) con las decisiones ya tomadas.
 * Si falta alguna, el backend no guarda nada y responde la pregunta (409), que
 * aquí se devuelve como un resultado más, no como error.
 */
async function subirReporte<T>(
  ruta: string,
  archivo: File,
  { sobrescribir, productos, canales, incluirVentaDistancia }: OpcionesReporte = {},
): Promise<RespuestaReporte<T>> {
  const cuerpo = new FormData();
  cuerpo.append('archivo', archivo);
  if (sobrescribir) cuerpo.append('modo', 'sobrescribir');
  if (productos) cuerpo.append('productos', productos);
  for (const canal of canales ?? []) cuerpo.append('canales', canal);
  if (incluirVentaDistancia) cuerpo.append('incluir_venta_distancia', '1');
  try {
    const { data } = await httpClient.post<T>(`${RUTA}${ruta}`, cuerpo, {
      headers: { 'Content-Type': undefined },
      timeout: 120_000,
    });
    return { tipo: 'listo', resultado: data };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      if (error.code === 'productos_por_crear') {
        const cuerpoError = error.body as {
          productosPorCrear: ProductoPorCrear[];
          puntosPorCrear?: PuntoPorCrear[];
          marcasNuevas: string[];
          puntosFaltantes: string[];
        };
        return {
          tipo: 'productos',
          pregunta: {
            productos: cuerpoError.productosPorCrear,
            puntos: cuerpoError.puntosPorCrear ?? [],
            marcasNuevas: cuerpoError.marcasNuevas,
            puntosFaltantes: cuerpoError.puntosFaltantes,
            message: error.message,
          },
        };
      }
      if (error.code === 'dias_con_ventas') {
        const cuerpoError = error.body as { diasConVentas: DiaConVentas[] };
        return { tipo: 'dias', diasConVentas: cuerpoError.diasConVentas, message: error.message };
      }
    }
    throw error;
  }
}

export const biTradeApiFalabella = {
  ...apiDeCanal('falabella'),
  /**
   * Carga las ventas del reporte «Ventas diarias» del portal de Falabella
   * (.csv), tengan meta o no. Antes de guardar pregunta si crear los productos
   * que falten y si sobrescribir los días que ya tenían ventas.
   */
  importarReporteVentas: (archivo: File, opciones?: OpcionesReporte) =>
    subirReporte<ResultadoReporteVentas>('/falabella/ventas/importar-reporte', archivo, opciones),
  /**
   * Reemplaza el inventario con el reporte «Análisis semanal» del portal
   * (.csv). Antes pregunta si crear los productos que falten.
   */
  importarReporteInventario: (archivo: File, opciones?: OpcionesReporte) =>
    subirReporte<ResultadoReporteInventario>(
      '/falabella/inventario/importar-reporte',
      archivo,
      opciones,
    ),
};
export const biTradeApiTmk = {
  ...apiDeCanal('tmk'),
  /**
   * Tmk es el único canal aparte con el importador del ERP, igual que Claro,
   * pero entra toda venta de un producto que exista, tenga meta o no, y si el
   * archivo vende productos que no existen pregunta cuáles crear.
   */
  importarInforme: importarInformeEn('/tmk/importar-informe'),
};

// ── Plan Partners ──────────────────────────────────────────────────────────

/** Una regional del plan. Es catálogo: se administra desde la portada del plan. */
export interface RegionalPartner {
  idRegional: number;
  nombre: string;
  activa: boolean;
  puntosCount: number;
  registrosCount: number;
}

/** Un punto de venta del plan: el código va aparte del nombre. */
export interface PuntoVentaPartner {
  idPuntoVenta: string;
  nombrePdv: string;
  idRegional: number;
  /** Nombre de la regional, para mostrar. */
  regional: string;
  activo: boolean;
  /** Nombre y código juntos, como se leen en el formulario. */
  etiqueta: string;
  registrosCount: number;
}

export interface ProductoPartner {
  idProducto: string;
  nombreProducto: string;
  /** Con este precio se valora lo recomendado en el tablero. */
  precio: number;
  activo: boolean;
  etiqueta: string;
  registrosCount: number;
}

/** Una recomendación registrada por un promotor de marca. */
export interface RegistroPartner {
  idRegistro: number;
  idRegional: number;
  regional: string;
  marca: string;
  idPuntoVenta: string;
  nombrePdv: string;
  puntoVentaEtiqueta: string;
  idProducto: string;
  nombreProducto: string;
  productoEtiqueta: string;
  fechaRecomendacion: string;
  serial: string;
  documentoPromotor: string;
  factura: string;
  /** Quién lo cargó: la persona con cuenta, o el enlace público. */
  origen: string;
  createdAt: string;
  /** Solo al guardar: avisa si el serial ya tenía registros. */
  message?: string;
}

export type RegistroPartnerPayload = Pick<
  RegistroPartner,
  | 'idRegional'
  | 'marca'
  | 'idPuntoVenta'
  | 'idProducto'
  | 'fechaRecomendacion'
  | 'serial'
  | 'documentoPromotor'
  | 'factura'
>;

/** Lo que se guarda de cada lista del formulario. */
export type RegionalPartnerPayload = Pick<RegionalPartner, 'nombre' | 'activa'>;
export type PuntoVentaPartnerPayload = Pick<
  PuntoVentaPartner,
  'idPuntoVenta' | 'nombrePdv' | 'idRegional' | 'activo'
>;
export type ProductoPartnerPayload = Pick<
  ProductoPartner,
  'idProducto' | 'nombreProducto' | 'precio' | 'activo'
>;

/** Los desplegables del formulario. Cada punto trae su regional para filtrarlos. */
export interface OpcionesPartners {
  regionales: Array<{ value: number; label: string }>;
  marcas: Array<{ value: string; label: string }>;
  puntosVenta: Array<{ value: string; label: string; nombre: string; idRegional: number }>;
  productos: Array<{ value: string; label: string; nombre: string; precio: number }>;
}

export const partnersApi = {
  opciones: () => api.get<OpcionesPartners>(`${RUTA}/partners/opciones`),
  registros: recurso<RegistroPartner, Partial<RegistroPartnerPayload>>('/partners/registros'),
  regionales: recurso<RegionalPartner, Partial<RegionalPartnerPayload>>('/partners/regionales'),
  puntosVenta: recurso<PuntoVentaPartner, Partial<PuntoVentaPartnerPayload>>(
    '/partners/puntos-venta',
  ),
  productos: recurso<ProductoPartner, Partial<ProductoPartnerPayload>>('/partners/productos'),
};

// ── Plan Recomiéndame Belkin ───────────────────────────────────────────────
// Los catálogos se administran desde el panel del plan. El registro no guarda
// la regional ni la categoría: las lee del punto y del producto, así que si
// alguien mueve un punto de zona, lo ya cargado se mueve con él.

export interface RegionalBelkin {
  idRegional: number;
  nombre: string;
  activa: boolean;
  puntosCount: number;
}

/** La categoría del punto para el bono: la 1 es la que más recomendaciones pide. */
export type CategoriaPdvBelkin = 1 | 2 | 3;

/**
 * Un punto de venta: el código es el centro de costos («C159»).
 *
 * Sin regional, el punto es fuera de Coltrade: no usa el formulario y sus
 * registros llegan del informe de ventas de Claro.
 */
export interface PuntoVentaBelkin {
  idPuntoVenta: string;
  nombrePdv: string;
  idRegional: number | null;
  /** Vacío si el punto es fuera de Coltrade. */
  regional: string;
  categoria: CategoriaPdvBelkin | null;
  activo: boolean;
  /** «Cav Andino \ C159», como se leía en el formulario anterior. */
  etiqueta: string;
  asesoresCount: number;
  registrosCount: number;
}

export interface AsesorApple {
  idAsesor: number;
  nombre: string;
  idPuntoVenta: string;
  nombrePdv: string;
  puntoVentaEtiqueta: string;
  regional: string;
  activo: boolean;
  /** Desde cuándo es asesor del punto (AAAA-MM-DD); null = desde antes de llevar fechas. */
  desde: string | null;
  /** Hasta cuándo lo fue; null = sigue siéndolo. */
  hasta: string | null;
  /** A quién reemplazó en el punto (la cadena de asesores). */
  reemplaza: number | null;
  /** Quién lo reemplazó; null si sigue siendo el asesor (es el último de su cadena). */
  reemplazadoPor: number | null;
  registrosCount: number;
}

export interface CategoriaBelkin {
  idCategoria: number;
  nombre: string;
  activa: boolean;
  productosCount: number;
}

export interface ProductoBelkin {
  idProducto: string;
  nombreProducto: string;
  idCategoria: number;
  categoria: string;
  activo: boolean;
  /** «7020178 \ Spigen Iphone 12 / 12 Pro Case Crystal Flex». */
  etiqueta: string;
  registrosCount: number;
}

export interface RegistroBelkin {
  idRegistro: number;
  idRegional: number | null;
  regional: string;
  idPuntoVenta: string;
  nombrePdv: string;
  puntoVentaEtiqueta: string;
  idAsesor: number | null;
  asesor: string;
  idCategoria: number;
  categoria: string;
  idProducto: string;
  nombreProducto: string;
  productoEtiqueta: string;
  fechaRecomendacion: string;
  observacion: string;
  fuente: 'formulario' | 'informe';
  origen: string;
  createdAt: string;
}

export type RegistroBelkinPayload = Pick<
  RegistroBelkin,
  'idPuntoVenta' | 'idAsesor' | 'idProducto' | 'fechaRecomendacion' | 'observacion'
>;
export type RegionalBelkinPayload = Pick<RegionalBelkin, 'nombre' | 'activa'>;
export type PuntoVentaBelkinPayload = Pick<
  PuntoVentaBelkin,
  'idPuntoVenta' | 'nombrePdv' | 'idRegional' | 'categoria' | 'activo'
>;
export type AsesorApplePayload = Pick<AsesorApple, 'nombre' | 'idPuntoVenta' | 'activo'> & {
  /** Solo al crear: las fechas de un asesor que ya existe se cambian con `vigencia`. */
  desde?: string | null;
  /** Es la misma persona: solo se corrige cómo está escrito su nombre. */
  corregirNombre?: boolean;
};
export type CategoriaBelkinPayload = Pick<CategoriaBelkin, 'nombre' | 'activa'>;
export type ProductoBelkinPayload = Pick<
  ProductoBelkin,
  'idProducto' | 'nombreProducto' | 'idCategoria' | 'activo'
>;

/** Los desplegables del formulario: cada uno trae con qué se filtra. */
export interface OpcionesBelkin {
  regionales: Array<{ value: number; label: string }>;
  puntosVenta: Array<{ value: string; label: string; idRegional: number }>;
  asesores: Array<{
    value: number;
    label: string;
    idPuntoVenta: string;
    desde: string | null;
    hasta: string | null;
    activo: boolean;
  }>;
  categorias: Array<{ value: number; label: string }>;
  productos: Array<{ value: string; label: string; idCategoria: number }>;
}

/** Un promotor del mes: lo que registró en su punto y el bono que le da. */
export interface PromotorBelkin {
  codigo: string;
  punto: string;
  regional: string;
  categoria: CategoriaPdvBelkin | null;
  /** `null`: registros que llegaron sin asesor. */
  idAsesor: number | null;
  asesor: string;
  formulario: number;
  informe: number;
  recomendaciones: number;
  bono: number;
  /** Cuántas más suben el bono, y a cuánto. `null` en el tope o sin categoría. */
  siguiente: { faltan: number; bono: number } | null;
}

export interface PuntoTableroBelkin {
  codigo: string;
  punto: string;
  regional: string;
  fueraDeColtrade: boolean;
  categoria: CategoriaPdvBelkin | null;
  formulario: number;
  informe: number;
  recomendaciones: number;
  /** De Claro en los puntos de Coltrade; del informe en los de fuera. */
  ventas: number;
  bono: number;
  promotores: number;
}

export interface DashboardBelkin {
  filtros: { anio: number; mes: number; regional: string; punto: string; periodo: string };
  periodos: Array<{ anio: number; mes: number; label: string }>;
  /** Lo que piden los filtros. `regional` del punto es el id, o `fuera`. */
  opciones: {
    regionales: Array<{ value: string; label: string }>;
    puntos: Array<{ value: string; label: string; regional: string }>;
  };
  totales: {
    recomendaciones: number;
    formulario: number;
    informe: number;
    ventas: number;
    bono: number;
    promotores: number;
    promotoresConBono: number;
    puntos: number;
    ventasHasta: string | null;
    ultimoRegistro: string | null;
  };
  promotores: PromotorBelkin[];
  porPunto: PuntoTableroBelkin[];
  porDia: Array<{ fecha: string; recomendaciones: number; ventas: number }>;
  porCategoria: Array<{ categoria: string; recomendaciones: number }>;
  escalones: Array<{
    categoria: CategoriaPdvBelkin;
    escalones: Array<{ valor: number; recomendaciones: number }>;
  }>;
  topeBono: number;
}

/** Sin `anio` ni `mes`, el tablero abre en el último mes con registros. */
export interface FiltrosBelkin {
  anio?: number;
  mes?: number;
  /** El id de la regional, o `fuera` para los puntos sin regional. */
  regional?: string;
  punto?: string;
}

export const belkinApi = {
  opciones: () => api.get<OpcionesBelkin>(`${RUTA}/belkin/opciones`),
  dashboard: (filtros: FiltrosBelkin) =>
    api.get<DashboardBelkin>(
      `${RUTA}/belkin/dashboard`,
      filtros as unknown as Record<string, unknown>,
    ),
  /** «Recomendado contra vendido, por punto» en .xlsx, con todos los puntos del filtro. */
  exportarPuntos: (filtros: FiltrosBelkin) =>
    descargarArchivo(
      `${RUTA}/belkin/dashboard/puntos/exportar`,
      'belkin-puntos.xlsx',
      filtros as unknown as Record<string, unknown>,
    ),
  registros: recurso<RegistroBelkin, Partial<RegistroBelkinPayload>>('/belkin/registros'),
  regionales: recurso<RegionalBelkin, Partial<RegionalBelkinPayload>>('/belkin/regionales'),
  puntosVenta: recurso<PuntoVentaBelkin, Partial<PuntoVentaBelkinPayload>>('/belkin/puntos-venta'),
  asesores: {
    ...recurso<AsesorApple, Partial<AsesorApplePayload>>('/belkin/asesores'),
    /** Cambia el asesor del punto desde una fecha: lo de antes queda a nombre del anterior. */
    cambiar: (id: number, datos: { nombre: string; desde: string }) =>
      api.post<{ anterior: AsesorApple; nuevo: AsesorApple; movidos: number; message: string }>(
        `${RUTA}/belkin/asesores/${id}/cambiar`,
        datos,
      ),
    /** Desde y hasta cuándo fue asesor: el anterior y el siguiente se ajustan solos. */
    vigencia: (id: number, datos: { desde: string | null; hasta: string | null }) =>
      api.post<{ asesor: AsesorApple; movidos: number; message: string }>(
        `${RUTA}/belkin/asesores/${id}/vigencia`,
        datos,
      ),
  },
  categorias: recurso<CategoriaBelkin, Partial<CategoriaBelkinPayload>>('/belkin/categorias'),
  productos: recurso<ProductoBelkin, Partial<ProductoBelkinPayload>>('/belkin/productos'),
};

/**
 * De dónde saca el tablero Belkin sus datos. La app y el enlace público ven
 * el mismo tablero; el enlace no trae `exportarPuntos`, así que no ofrece el
 * Excel.
 */
export interface FuenteTableroBelkin {
  /** Separa la caché de la app de la de cada enlace. */
  clave: string;
  consultar: (filtros: FiltrosBelkin) => Promise<DashboardBelkin>;
  exportarPuntos?: (filtros: FiltrosBelkin) => Promise<unknown>;
}

export const fuenteBelkinApp: FuenteTableroBelkin = {
  clave: 'app',
  consultar: belkinApi.dashboard,
  exportarPuntos: belkinApi.exportarPuntos,
};

// ── Plan Partners · metas y tablero ────────────────────────────────────────

/** La meta mensual de una marca en un punto de venta. */
export interface MetaPartner {
  idMeta: number;
  anio: number;
  mes: number;
  idPuntoVenta: string;
  nombrePdv: string;
  regional: string;
  marca: string;
  metaUnidades: string;
}

/** Un mes que ya tiene metas cargadas. */
export interface PeriodoMetas {
  anio: number;
  mes: number;
  label: string;
  metas: number;
  unidades: number;
}

/** Lo que responde la carga del Excel de metas. */
export interface ResultadoMetas {
  created: number;
  updated: number;
  skipped: number;
  periodos: Array<{ anio: number; mes: number; label: string }>;
  /** Códigos del archivo que no están en el catálogo del formulario. */
  puntosDesconocidos: string[];
  marcasDesconocidas: string[];
  message: string;
}

/** Lo hecho contra lo prometido: el corte que repite todo el tablero. */
export interface CortePartner {
  unidades: number;
  meta: number;
  cumplimiento: number;
  faltante: number;
  sobrecumplimiento: number;
}

export interface DashboardPartners {
  filtros: {
    anio: number;
    mes: number;
    regional: string;
    punto: string;
    marca: string;
    promotor: string;
    periodo: string;
  };
  totales: CortePartner & { valor: number; promotores: number; puntos: number };
  porMarca: Array<CortePartner & { marca: string }>;
  porDia: Array<{ fecha: string; unidades: number }>;
  porRegional: Array<CortePartner & { regional: string }>;
  porPunto: Array<CortePartner & { codigo: string; punto: string }>;
  porPromotor: Array<{ documento: string; unidades: number; puntos: number; marcas: number }>;
  detalle: Array<CortePartner & { codigo: string; punto: string; marca: string }>;
}

/** Los cortes del tablero. `mes: 0` mira el año entero. */
export interface FiltrosPartners {
  anio?: number;
  mes?: number;
  regional?: string;
  punto?: string;
  marca?: string;
  promotor?: string;
}

export const partnersTableroApi = {
  dashboard: (filtros: FiltrosPartners) =>
    api.get<DashboardPartners>(
      `${RUTA}/partners/dashboard`,
      filtros as unknown as Record<string, unknown>,
    ),
  metas: {
    list: (params?: Record<string, unknown>) =>
      api.getPage<MetaPartner>(`${RUTA}/partners/metas`, params),
    periodos: () => api.get<PeriodoMetas[]>(`${RUTA}/partners/metas/periodos`),
    descargarPlantilla: () =>
      descargarArchivo(`${RUTA}/partners/metas/plantilla`, 'plantilla-metas-partners.xlsx'),
    /** Sube el Excel mensual de Trade, con sus mismos encabezados. */
    importar: (archivo: File) => {
      const cuerpo = new FormData();
      cuerpo.append('archivo', archivo);
      return httpClient
        .post<ResultadoMetas>(`${RUTA}/partners/metas/importar`, cuerpo, {
          headers: { 'Content-Type': undefined },
          timeout: 120_000,
        })
        .then((r) => r.data);
    },
  },
};
