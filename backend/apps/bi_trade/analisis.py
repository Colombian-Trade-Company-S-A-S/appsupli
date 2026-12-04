"""
Las hojas «Análisis de información» y «Variaciones», como las de los Power BI
de Claro y de Tmk e Ecommerce. Las tienen los cuatro canales: Claro,
Homecenter, Falabella y Tmk.

**Análisis de información** mira un corte del mes —del día X al día Y— de
tres maneras:

  · **Contra la meta.** La meta del mes, lo vendido en el corte y lo que «se
    debería llevar»: la meta repartida entre los días hábiles del mes,
    contando los del corte que ya pasaron (hoy cuenta si ya tiene ventas).
    Un mes cerrado debería llevar la meta entera.
  · **Contra el año pasado.** Los mismos días del mismo mes, un año antes.
  · **Contra el mes anterior.** Los mismos días del mes anterior. Si el corte
    pasa del último día de ese mes (30 y 31 contra febrero), se compara
    contra los días que tenga.

**Variaciones** pone mes contra mes: lo vendido cada mes y cuánto cambió
contra el anterior, en total, por regional, por punto de venta, por marca y
por producto.

Todo va en pesos —al precio Coltrade del día de cada venta, como el resto del
tablero— y en unidades. Cada cálculo hace una consulta por lado (ventas y
metas) más los catálogos, y arma los cortes en Python: da igual cuántos
puntos, productos o meses haya.

Lo que cambia de un canal a otro lo dice el canal, igual que en el tablero:

  · Si un canal solo contara la venta de un producto con meta (`solo_con_meta`),
    cada mes se mediría con sus propias metas: el año pasado y el mes anterior
    con las de entonces, no con las de este mes. Hoy ninguno lo hace; Claro
    lo hacía y pasó a contar todo, como su Power BI.
  · **Homecenter** tiene la meta de la tienda en pesos (`meta_por_punto`): no
    es de ningún producto ni marca, así que esos filtros no la recortan y sus
    productos solo traen lo vendido.
"""
from calendar import monthrange
from collections import defaultdict
from datetime import date

from django.db.models import Exists, F, IntegerField, Max, OuterRef, Q, Sum, Value
from django.db.models.functions import Coalesce, ExtractMonth, ExtractYear, TruncMonth
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from .api_permissions import HasBiTradeApp
from .calendario import dias_habiles
from .canales import Canal
from .precios import anotaciones_meta, precio_de_venta

NOMBRES_MES = (
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
)
#: Hasta cuántos meses muestra Variaciones: tres años ya no caben en pantalla.
MESES_MAXIMOS = 36
#: Cómo se llama lo que no tiene dato, en los cortes por regional y por marca.
SIN_REGIONAL = 'Sin regional'
SIN_MARCA = 'Sin marca'


# ── Lo común ───────────────────────────────────────────────────────────────


def _porcentaje(real: int, meta: int) -> float:
    return round(real * 100.0 / meta, 1) if meta else 0.0


def _variacion(actual: int, antes: int) -> float | None:
    """Cuánto cambió, en %. Sin nada antes no hay contra qué medir: `None`."""
    return round((actual - antes) * 100.0 / antes, 1) if antes else None


def _correr(anio: int, mes: int, pasos: int) -> tuple[int, int]:
    indice = anio * 12 + (mes - 1) + pasos
    return indice // 12, indice % 12 + 1


def _valor_mes(anio: int, mes: int) -> str:
    return f'{anio}-{mes:02d}'


def _mes_de(texto: str | None) -> tuple[int, int] | None:
    """`'2026-03'` → `(2026, 3)`; `None` si no se entiende."""
    try:
        anio, mes = (int(parte) for parte in (texto or '').strip().split('-'))
    except ValueError:
        return None
    return (anio, mes) if 1 <= mes <= 12 and 2000 <= anio <= 2100 else None


def _filtros(request) -> dict:
    parametros = request.query_params
    return {
        campo: (parametros.get(campo) or '').strip()
        for campo in ('regional', 'materiales', 'id_punto_venta', 'marca', 'id_producto')
    }


def _filtrar(consulta, filtros: dict, de_tienda: bool = False):
    """
    Los filtros de la hoja sobre ventas o metas. `de_tienda` es la meta de
    Homecenter: es de la tienda entera, así que la marca y el producto no la
    recortan (igual que en el tablero).
    """
    if filtros['regional']:
        consulta = consulta.filter(id_punto_venta__regional=filtros['regional'])
    if filtros['materiales']:
        consulta = consulta.filter(id_punto_venta__materiales=filtros['materiales'])
    if filtros['id_punto_venta']:
        consulta = consulta.filter(id_punto_venta=filtros['id_punto_venta'])
    if de_tienda:
        return consulta
    if filtros['marca']:
        consulta = consulta.filter(id_producto__marca=filtros['marca'])
    if filtros['id_producto']:
        consulta = consulta.filter(id_producto=filtros['id_producto'])
    return consulta


def _ventas(canal: Canal, periodo: Q, filtros: dict):
    """
    Las ventas que cuentan, con su valor: unidades por el precio Coltrade de
    su día. En Claro, solo las de un producto con meta en su mes en su punto:
    cada mes con sus metas, sirva el rango para uno o para muchos meses.
    """
    ventas = _filtrar(canal.venta.objects.filter(periodo), filtros)
    if canal.solo_con_meta:
        ventas = ventas.filter(
            Exists(
                canal.meta.objects.filter(
                    id_producto=OuterRef('id_producto'),
                    id_punto_venta=OuterRef('id_punto_venta'),
                    fecha_meta__year=ExtractYear(OuterRef('fecha_venta')),
                    fecha_meta__month=ExtractMonth(OuterRef('fecha_venta')),
                )
            )
        )
    return ventas.annotate(dinero_linea=F('cantidad_vendida') * precio_de_venta(canal))


def _sumas():
    return {
        'dinero': Coalesce(Sum('dinero_linea', output_field=IntegerField()), Value(0)),
        'cantidad': Coalesce(Sum('cantidad_vendida'), Value(0)),
    }


def _catalogos(canal: Canal, ids_producto: set) -> tuple[dict, dict]:
    """
    Nombre y regional de cada punto, y nombre y marca de cada producto que
    aparece. Los puntos son pocos (cientos a lo sumo) y se leen todos: también
    llenan el filtro.
    """
    puntos = {
        pk: (nombre, regional)
        for pk, nombre, regional in canal.punto.objects.values_list(
            'pk', 'nombre_pdv', 'regional'
        )
    }
    productos = {
        pk: (nombre, marca)
        for pk, nombre, marca in canal.producto.objects.filter(pk__in=ids_producto).values_list(
            'pk', 'nombre_producto', 'marca'
        )
    }
    return puntos, productos


def _puntos_del_filtro(puntos: dict) -> list[dict]:
    return [
        {'id_punto_venta': pk, 'nombre_pdv': nombre, 'regional': regional}
        for pk, (nombre, regional) in sorted(puntos.items(), key=lambda p: p[1][0])
    ]


class _Nombres:
    """Cómo se llama cada punto, regional, producto y marca en los cortes."""

    def __init__(self, puntos: dict, productos: dict):
        self.puntos = puntos
        self.productos = productos

    def punto(self, pk) -> str:
        return self.puntos.get(pk, (pk, None))[0]

    def regional(self, pk) -> str:
        """La regional para agrupar: la que no tiene dato va junta, en «Sin regional»."""
        return self.regional_del_punto(pk) or SIN_REGIONAL

    def regional_del_punto(self, pk) -> str | None:
        """La regional que acompaña el nombre del punto; sin dato, nada."""
        return self.puntos.get(pk, (None, None))[1]

    def producto(self, pk) -> tuple[str, str | None]:
        return self.productos.get(pk, (pk, None))

    def marca(self, pk) -> str:
        return self.producto(pk)[1] or SIN_MARCA


def _sumar(destino: dict, origen: dict) -> None:
    for campo, valor in origen.items():
        destino[campo] += valor


def _cortes(celdas: dict, nombres: _Nombres, vacia, medir, ordenar) -> dict:
    """
    Las celdas (punto, producto) sumadas por regional, por punto de venta (con
    sus productos adentro), por marca y por producto. Una celda con producto
    `None` es la meta de una tienda de Homecenter: suma en su punto y su
    regional, pero no es de ninguna marca ni producto.
    """
    por_regional: dict = defaultdict(vacia)
    por_punto: dict = defaultdict(vacia)
    hijos: dict = defaultdict(list)
    por_marca: dict = defaultdict(vacia)
    por_producto: dict = defaultdict(vacia)
    total = vacia()
    for (punto, producto), celda in celdas.items():
        _sumar(total, celda)
        _sumar(por_regional[nombres.regional(punto)], celda)
        _sumar(por_punto[punto], celda)
        if producto is None:
            continue
        nombre, marca = nombres.producto(producto)
        hijos[punto].append({'key': producto, 'label': nombre, 'marca': marca, **medir(celda)})
        _sumar(por_marca[nombres.marca(producto)], celda)
        _sumar(por_producto[producto], celda)

    return {
        'totales': medir(total),
        'por_regional': ordenar(
            [{'key': clave, 'label': clave, **medir(s)} for clave, s in por_regional.items()]
        ),
        'por_punto_venta': ordenar(
            [
                {
                    'key': punto,
                    'label': nombres.punto(punto),
                    'regional': nombres.regional_del_punto(punto),
                    **medir(s),
                    'productos': ordenar(hijos[punto]),
                }
                for punto, s in por_punto.items()
            ]
        ),
        'por_marca': ordenar(
            [{'key': clave, 'label': clave, **medir(s)} for clave, s in por_marca.items()]
        ),
        'por_producto': ordenar(
            [
                {'key': pk, 'label': nombres.producto(pk)[0], 'marca': nombres.producto(pk)[1],
                 **medir(s)}
                for pk, s in por_producto.items()
            ]
        ),
    }


# ── Análisis de información ────────────────────────────────────────────────


def _mes_y_corte(request, canal: Canal) -> tuple[int, int, int, int]:
    """
    El mes (`?anio=&mes=`, o el en curso) y el corte (`?dia_desde=&dia_hasta=`).

    Sin `dia_hasta`, un mes pasado va hasta su último día y el mes en curso
    hasta el último día con ventas cargadas: los informes llegan con días de
    atraso, y comparar días sin cargar contra días completos del año pasado
    diría que se vende menos de lo que se vende.
    """
    hoy = timezone.localdate()
    pedido = _mes_de(f"{request.query_params.get('anio')}-{request.query_params.get('mes')}")
    anio, mes = pedido or (hoy.year, hoy.month)
    ultimo = monthrange(anio, mes)[1]

    def leer(nombre: str) -> int:
        try:
            return int(request.query_params.get(nombre) or 0)
        except ValueError:
            return 0

    desde, hasta = leer('dia_desde') or 1, leer('dia_hasta')
    if not hasta:
        hasta = ultimo
        if (anio, mes) == (hoy.year, hoy.month):
            ultima = canal.venta.objects.filter(
                fecha_venta__year=anio, fecha_venta__month=mes, fecha_venta__lte=hoy
            ).aggregate(dia=Max('fecha_venta'))['dia']
            hasta = ultima.day if ultima else hoy.day
    desde, hasta = (min(max(dia, 1), ultimo) for dia in (desde, hasta))
    if desde > hasta:
        desde, hasta = hasta, desde
    return anio, mes, desde, hasta


def _rango(anio: int, mes: int, desde: int, hasta: int) -> tuple[date, date] | None:
    """Los mismos días en otro mes, recortados a los que tenga; `None` si no tiene ninguno."""
    ultimo = monthrange(anio, mes)[1]
    if desde > ultimo:
        return None
    return date(anio, mes, desde), date(anio, mes, min(hasta, ultimo))


def _vacia_meta() -> dict:
    return {'meta_dinero': 0, 'meta_cantidad': 0, 'ventas_dinero': 0, 'ventas_cantidad': 0}


def _medidor_meta(fraccion: float):
    def medir(suma: dict) -> dict:
        deberia_dinero = round(suma['meta_dinero'] * fraccion)
        deberia_cantidad = round(suma['meta_cantidad'] * fraccion)
        return {
            **suma,
            'cumplimiento': _porcentaje(suma['ventas_dinero'], suma['meta_dinero']),
            'cumplimiento_cantidad': _porcentaje(suma['ventas_cantidad'], suma['meta_cantidad']),
            'deberia_dinero': deberia_dinero,
            'deberia_cantidad': deberia_cantidad,
            'diferencia_dinero': suma['ventas_dinero'] - deberia_dinero,
            'diferencia_cantidad': suma['ventas_cantidad'] - deberia_cantidad,
        }

    return medir


def _ordenar_meta(filas: list[dict]) -> list[dict]:
    filas.sort(key=lambda f: (-f['ventas_dinero'], -f['meta_dinero'], f['label']))
    return filas


def _vacia_comparacion() -> dict:
    return {'actual_dinero': 0, 'actual_cantidad': 0, 'anterior_dinero': 0, 'anterior_cantidad': 0}


def _medir_comparacion(suma: dict) -> dict:
    return {
        **suma,
        'diferencia_dinero': suma['actual_dinero'] - suma['anterior_dinero'],
        'diferencia_cantidad': suma['actual_cantidad'] - suma['anterior_cantidad'],
        'variacion_dinero': _variacion(suma['actual_dinero'], suma['anterior_dinero']),
        'variacion_cantidad': _variacion(suma['actual_cantidad'], suma['anterior_cantidad']),
    }


def _ordenar_comparacion(filas: list[dict]) -> list[dict]:
    filas.sort(key=lambda f: (-max(f['actual_dinero'], f['anterior_dinero']), f['label']))
    return filas


def _comparar(
    filas_venta: list[dict],
    actual: tuple[date, date],
    anterior: tuple[date, date] | None,
    nombres: _Nombres,
) -> dict:
    """Lo del corte contra lo del otro periodo: total, día a día y por cada corte."""
    celdas: dict = defaultdict(_vacia_comparacion)
    # Por número de día: el 5 de este mes contra el 5 del otro periodo.
    por_dia: dict = defaultdict(_vacia_comparacion)
    for fila in filas_venta:
        fecha = fila['fecha_venta']
        if actual[0] <= fecha <= actual[1]:
            lado = 'actual'
        elif anterior and anterior[0] <= fecha <= anterior[1]:
            lado = 'anterior'
        else:
            continue
        for destino in (celdas[(fila['id_punto_venta'], fila['id_producto'])], por_dia[fecha.day]):
            destino[f'{lado}_dinero'] += fila['dinero']
            destino[f'{lado}_cantidad'] += fila['cantidad']

    cortes = _cortes(celdas, nombres, _vacia_comparacion, _medir_comparacion, _ordenar_comparacion)
    productos = cortes['por_producto']
    periodo = None
    if anterior:
        periodo = {'desde': anterior[0].isoformat(), 'hasta': anterior[1].isoformat()}
    return {
        'periodo': periodo,
        **cortes,
        'totales': {
            **cortes['totales'],
            # Como el Power BI: cuántos productos vendieron menos y cuántos más.
            'productos_abajo': sum(1 for f in productos if f['diferencia_dinero'] < 0),
            'productos_arriba': sum(1 for f in productos if f['diferencia_dinero'] > 0),
        },
        'por_dia': [
            {'dia': dia, **por_dia[dia]} for dia in range(actual[0].day, actual[1].day + 1)
        ],
    }


def calcular_analisis(request, canal: Canal) -> dict:
    """La hoja «Análisis de información»: el corte contra la meta, el año y el mes anteriores."""
    anio, mes, desde, hasta = _mes_y_corte(request, canal)
    filtros = _filtros(request)
    actual = (date(anio, mes, desde), date(anio, mes, hasta))
    anio_pasado = _rango(anio - 1, mes, desde, hasta)
    mes_anterior = _rango(*_correr(anio, mes, -1), desde, hasta)

    # Una consulta para los tres periodos: ninguno se pisa con otro.
    periodos = Q(fecha_venta__range=actual)
    for rango in (anio_pasado, mes_anterior):
        if rango:
            periodos |= Q(fecha_venta__range=rango)
    filas_venta = list(
        _ventas(canal, periodos, filtros)
        .values('fecha_venta', 'id_punto_venta', 'id_producto')
        .annotate(**_sumas())
    )
    # La meta de una tienda (Homecenter) no es de ningún producto.
    campos_meta = (
        ('id_punto_venta',) if canal.meta_por_punto else ('id_punto_venta', 'id_producto')
    )
    filas_meta = list(
        _filtrar(
            canal.meta.objects.filter(fecha_meta__year=anio, fecha_meta__month=mes),
            filtros,
            de_tienda=canal.meta_por_punto,
        )
        .annotate(**anotaciones_meta(canal, con_puntos=False))
        .values(*campos_meta)
        .annotate(
            dinero=Coalesce(Sum('dinero_meta', output_field=IntegerField()), Value(0)),
            unidades=Coalesce(Sum('unidades_meta'), Value(0)),
        )
    )
    puntos, productos = _catalogos(
        canal,
        ({f['id_producto'] for f in filas_venta} | {f.get('id_producto') for f in filas_meta})
        - {None},
    )
    nombres = _Nombres(puntos, productos)

    # Lo que se debería llevar: la meta por los hábiles del corte que ya pasaron.
    hoy = timezone.localdate()
    vendio_hoy = any(f['fecha_venta'] == hoy for f in filas_venta)
    habiles = dias_habiles(anio, mes)
    corridos = [
        dia for dia in habiles
        if desde <= dia.day <= hasta and (dia < hoy or (dia == hoy and vendio_hoy))
    ]
    fraccion = len(corridos) / len(habiles) if habiles else 0.0

    celdas: dict = defaultdict(_vacia_meta)
    for fila in filas_meta:
        celda = celdas[(fila['id_punto_venta'], fila.get('id_producto'))]
        celda['meta_dinero'] += fila['dinero']
        celda['meta_cantidad'] += fila['unidades']
    for fila in filas_venta:
        if actual[0] <= fila['fecha_venta'] <= actual[1]:
            celda = celdas[(fila['id_punto_venta'], fila['id_producto'])]
            celda['ventas_dinero'] += fila['dinero']
            celda['ventas_cantidad'] += fila['cantidad']

    return {
        'periodo': {
            'anio': anio,
            'mes': mes,
            'valor': _valor_mes(anio, mes),
            'nombre': f'{NOMBRES_MES[mes - 1]} de {anio}',
            'dia_desde': desde,
            'dia_hasta': hasta,
            'dias_del_mes': monthrange(anio, mes)[1],
            'desde': actual[0].isoformat(),
            'hasta': actual[1].isoformat(),
            'habiles_del_mes': len(habiles),
            'habiles_corridos': len(corridos),
        },
        'filtros': filtros,
        # Homecenter: la meta es de la tienda, en pesos; sus productos solo traen lo vendido.
        'meta_por_punto': canal.meta_por_punto,
        'puntos_venta': _puntos_del_filtro(puntos),
        'contra_meta': _cortes(
            celdas, nombres, _vacia_meta, _medidor_meta(fraccion), _ordenar_meta
        ),
        'contra_anio_pasado': _comparar(filas_venta, actual, anio_pasado, nombres),
        'contra_mes_anterior': _comparar(filas_venta, actual, mes_anterior, nombres),
    }


# ── Variaciones ────────────────────────────────────────────────────────────


def _rango_de_meses(request) -> list[tuple[int, int]]:
    """
    Los meses pedidos (`?desde=2026-01&hasta=2026-12`). Sin ellos, los últimos
    doce hasta el mes en curso; nunca más de `MESES_MAXIMOS`.
    """
    hoy = timezone.localdate()
    hasta = _mes_de(request.query_params.get('hasta')) or (hoy.year, hoy.month)
    desde = _mes_de(request.query_params.get('desde')) or _correr(*hasta, -11)
    if desde > hasta:
        desde, hasta = hasta, desde
    total = (hasta[0] - desde[0]) * 12 + hasta[1] - desde[1] + 1
    if total > MESES_MAXIMOS:
        desde = _correr(*hasta, -(MESES_MAXIMOS - 1))
        total = MESES_MAXIMOS
    return [_correr(*desde, paso) for paso in range(total)]


def _celdas_de_meses(por_mes: dict, meses: list, previo: tuple[int, int]) -> list[dict]:
    """Cada mes con su venta y cuánto cambió contra el mes anterior."""
    celdas = []
    antes = por_mes.get(previo, (0, 0))
    for clave in meses:
        dinero, cantidad = por_mes.get(clave, (0, 0))
        celdas.append(
            {
                'dinero': dinero,
                'cantidad': cantidad,
                'variacion_dinero': _variacion(dinero, antes[0]),
                'variacion_cantidad': _variacion(cantidad, antes[1]),
            }
        )
        antes = (dinero, cantidad)
    return celdas


def calcular_variaciones(request, canal: Canal) -> dict:
    """La hoja «Variaciones»: lo vendido cada mes y cuánto cambió contra el anterior."""
    meses = _rango_de_meses(request)
    filtros = _filtros(request)
    # El mes de antes del primero también se trae: sin él, el primero no tendría variación.
    previo = _correr(*meses[0], -1)
    fin = date(*meses[-1], monthrange(*meses[-1])[1])

    filas = list(
        _ventas(canal, Q(fecha_venta__range=(date(*previo, 1), fin)), filtros)
        .annotate(mes=TruncMonth('fecha_venta'))
        .values('mes', 'id_punto_venta', 'id_producto')
        .annotate(**_sumas())
    )
    puntos, productos = _catalogos(canal, {f['id_producto'] for f in filas})
    nombres = _Nombres(puntos, productos)

    total: dict = defaultdict(lambda: [0, 0])
    cortes: dict = {
        nombre: defaultdict(lambda: defaultdict(lambda: [0, 0]))
        for nombre in ('regional', 'punto', 'marca', 'producto')
    }
    for fila in filas:
        clave_mes = (fila['mes'].year, fila['mes'].month)
        punto, producto = fila['id_punto_venta'], fila['id_producto']
        for suma in (
            total[clave_mes],
            cortes['regional'][nombres.regional(punto)][clave_mes],
            cortes['punto'][punto][clave_mes],
            cortes['marca'][nombres.marca(producto)][clave_mes],
            cortes['producto'][producto][clave_mes],
        ):
            suma[0] += fila['dinero']
            suma[1] += fila['cantidad']

    def filas_de(corte: str, etiqueta) -> list[dict]:
        salida = []
        for clave, por_mes in cortes[corte].items():
            celdas = _celdas_de_meses(por_mes, meses, previo)
            dinero = sum(c['dinero'] for c in celdas)
            cantidad = sum(c['cantidad'] for c in celdas)
            # Lo que solo vendió el mes de antes del rango no tiene nada que mostrar.
            if not dinero and not cantidad:
                continue
            salida.append(
                {
                    **etiqueta(clave),
                    'total_dinero': dinero,
                    'total_cantidad': cantidad,
                    'meses': celdas,
                }
            )
        salida.sort(key=lambda f: (-f['total_dinero'], f['label']))
        return salida

    serie = _celdas_de_meses(total, meses, previo)
    return {
        'periodo': {'desde': _valor_mes(*meses[0]), 'hasta': _valor_mes(*meses[-1])},
        'filtros': filtros,
        'meses': [
            {
                'valor': _valor_mes(anio, mes),
                'anio': anio,
                'mes': mes,
                'nombre': NOMBRES_MES[mes - 1],
            }
            for anio, mes in meses
        ],
        'serie': serie,
        'totales': {
            'dinero': sum(c['dinero'] for c in serie),
            'cantidad': sum(c['cantidad'] for c in serie),
        },
        'puntos_venta': _puntos_del_filtro(puntos),
        'por_regional': filas_de('regional', lambda clave: {'key': clave, 'label': clave}),
        'por_punto_venta': filas_de(
            'punto',
            lambda clave: {
                'key': clave,
                'label': nombres.punto(clave),
                'regional': nombres.regional_del_punto(clave),
            },
        ),
        'por_marca': filas_de('marca', lambda clave: {'key': clave, 'label': clave}),
        'por_producto': filas_de(
            'producto',
            lambda clave: {
                'key': clave,
                'label': nombres.producto(clave)[0],
                'marca': nombres.producto(clave)[1],
            },
        ),
    }


# ── Las vistas, una por canal ──────────────────────────────────────────────


def vista_analisis(canal: Canal):
    """La hoja «Análisis de información» de un canal."""

    @api_view(['GET'])
    @permission_classes([HasBiTradeApp])
    def analisis(request):
        return Response(calcular_analisis(request, canal))

    analisis.__name__ = f'analisis_{canal.codigo}'
    return analisis


def vista_variaciones(canal: Canal):
    """La hoja «Variaciones» de un canal."""

    @api_view(['GET'])
    @permission_classes([HasBiTradeApp])
    def variaciones(request):
        return Response(calcular_variaciones(request, canal))

    variaciones.__name__ = f'variaciones_{canal.codigo}'
    return variaciones
