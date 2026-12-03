"""
Las hojas «Análisis de información» y «Variaciones» del informe Tmk, como las
del Power BI de Tmk e Ecommerce.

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
contra el anterior, en total, por punto de venta, por marca y por producto.

Todo va en pesos —al precio Coltrade del día de cada venta, como el resto del
tablero— y en unidades. Cada cálculo hace una consulta por lado (ventas y
metas) más los catálogos, y arma los cortes en Python: da igual cuántos
productos o meses haya.

Es de Tmk: no aplica `solo_con_meta` (Claro) ni la meta por tienda (HC).
"""
from calendar import monthrange
from collections import defaultdict
from datetime import date

from django.db.models import F, IntegerField, Max, Q, Sum, Value
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from .calendario import dias_habiles
from .canales import Canal
from .precios import anotaciones_meta, precio_de_venta

NOMBRES_MES = (
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
)
#: Hasta cuántos meses muestra Variaciones: tres años ya no caben en pantalla.
MESES_MAXIMOS = 36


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
        for campo in ('id_punto_venta', 'marca', 'id_producto')
    }


def _filtrar(consulta, filtros: dict):
    if filtros['id_punto_venta']:
        consulta = consulta.filter(id_punto_venta=filtros['id_punto_venta'])
    if filtros['marca']:
        consulta = consulta.filter(id_producto__marca=filtros['marca'])
    if filtros['id_producto']:
        consulta = consulta.filter(id_producto=filtros['id_producto'])
    return consulta


def _con_dinero(canal: Canal, ventas):
    """Cada venta vale sus unidades por el precio Coltrade de su día."""
    return ventas.annotate(dinero_linea=F('cantidad_vendida') * precio_de_venta(canal))


def _sumas():
    return {
        'dinero': Coalesce(Sum('dinero_linea', output_field=IntegerField()), Value(0)),
        'cantidad': Coalesce(Sum('cantidad_vendida'), Value(0)),
    }


def _catalogos(canal: Canal, ids_producto: set) -> tuple[dict, dict]:
    """Nombre de cada punto, y nombre y marca de cada producto que aparece."""
    puntos = dict(canal.punto.objects.values_list('pk', 'nombre_pdv'))
    productos = {
        pk: (nombre, marca)
        for pk, nombre, marca in canal.producto.objects.filter(pk__in=ids_producto).values_list(
            'pk', 'nombre_producto', 'marca'
        )
    }
    return puntos, productos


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


def _medir_meta(suma: dict, fraccion: float) -> dict:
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


def _sumar(destino: dict, origen: dict) -> None:
    for campo, valor in origen.items():
        destino[campo] += valor


def _contra_la_meta(celdas: dict, puntos: dict, productos: dict, fraccion: float) -> dict:
    """La meta, lo vendido y lo que se debería llevar, por punto y producto."""
    por_punto: dict = defaultdict(dict)
    for (punto, producto), celda in celdas.items():
        por_punto[punto][producto] = celda

    total = _vacia_meta()
    filas = []
    for punto, del_punto in por_punto.items():
        suma = _vacia_meta()
        hijos = []
        for producto, celda in del_punto.items():
            _sumar(suma, celda)
            nombre, marca = productos.get(producto, (producto, None))
            hijos.append(
                {'key': producto, 'label': nombre, 'marca': marca, **_medir_meta(celda, fraccion)}
            )
        hijos.sort(key=lambda h: (-h['ventas_dinero'], -h['meta_dinero'], h['label']))
        _sumar(total, suma)
        filas.append(
            {'key': punto, 'label': puntos.get(punto, punto), **_medir_meta(suma, fraccion),
             'productos': hijos}
        )
    filas.sort(key=lambda f: f['label'])
    return {'totales': _medir_meta(total, fraccion), 'por_punto_venta': filas}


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


def _ordenar(filas: list[dict]) -> list[dict]:
    filas.sort(key=lambda f: (-max(f['actual_dinero'], f['anterior_dinero']), f['label']))
    return filas


def _comparar(
    filas_venta: list[dict],
    actual: tuple[date, date],
    anterior: tuple[date, date] | None,
    puntos: dict,
    productos: dict,
) -> dict:
    """Lo del corte contra lo del otro periodo: total, día a día, por punto, marca y producto."""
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

    total = _vacia_comparacion()
    por_punto: dict = defaultdict(_vacia_comparacion)
    hijos_punto: dict = defaultdict(list)
    por_marca: dict = defaultdict(_vacia_comparacion)
    por_producto: dict = defaultdict(_vacia_comparacion)
    for (punto, producto), celda in celdas.items():
        nombre, marca = productos.get(producto, (producto, None))
        _sumar(total, celda)
        _sumar(por_punto[punto], celda)
        _sumar(por_marca[marca or 'Sin marca'], celda)
        _sumar(por_producto[producto], celda)
        hijos_punto[punto].append(
            {'key': producto, 'label': nombre, 'marca': marca, **_medir_comparacion(celda)}
        )

    filas_producto = [
        {'key': producto, 'label': productos.get(producto, (producto,))[0],
         'marca': productos.get(producto, (None, None))[1], **_medir_comparacion(suma)}
        for producto, suma in por_producto.items()
    ]
    dias = [{'dia': dia, **por_dia[dia]} for dia in range(actual[0].day, actual[1].day + 1)]

    periodo = None
    if anterior:
        periodo = {'desde': anterior[0].isoformat(), 'hasta': anterior[1].isoformat()}
    return {
        'periodo': periodo,
        'totales': {
            **_medir_comparacion(total),
            # Como el Power BI: cuántos productos vendieron menos y cuántos más.
            'productos_abajo': sum(1 for f in filas_producto if f['diferencia_dinero'] < 0),
            'productos_arriba': sum(1 for f in filas_producto if f['diferencia_dinero'] > 0),
        },
        'por_dia': dias,
        'por_punto_venta': sorted(
            (
                {'key': punto, 'label': puntos.get(punto, punto), **_medir_comparacion(suma),
                 'productos': _ordenar(hijos_punto[punto])}
                for punto, suma in por_punto.items()
            ),
            key=lambda f: f['label'],
        ),
        'por_marca': _ordenar(
            [
                {'key': marca, 'label': marca, **_medir_comparacion(suma)}
                for marca, suma in por_marca.items()
            ]
        ),
        'por_producto': _ordenar(filas_producto),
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
        _con_dinero(canal, _filtrar(canal.venta.objects.filter(periodos), filtros))
        .values('fecha_venta', 'id_punto_venta', 'id_producto')
        .annotate(**_sumas())
    )
    filas_meta = list(
        _filtrar(canal.meta.objects.filter(fecha_meta__year=anio, fecha_meta__month=mes), filtros)
        .annotate(**anotaciones_meta(canal, con_puntos=False))
        .values('id_punto_venta', 'id_producto')
        .annotate(
            dinero=Coalesce(Sum('dinero_meta', output_field=IntegerField()), Value(0)),
            unidades=Coalesce(Sum('unidades_meta'), Value(0)),
        )
    )
    puntos, productos = _catalogos(
        canal, {f['id_producto'] for f in filas_venta} | {f['id_producto'] for f in filas_meta}
    )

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
        celda = celdas[(fila['id_punto_venta'], fila['id_producto'])]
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
        'puntos_venta': [
            {'id_punto_venta': pk, 'nombre_pdv': nombre}
            for pk, nombre in sorted(puntos.items(), key=lambda p: p[1])
        ],
        'contra_meta': _contra_la_meta(celdas, puntos, productos, fraccion),
        'contra_anio_pasado': _comparar(filas_venta, actual, anio_pasado, puntos, productos),
        'contra_mes_anterior': _comparar(filas_venta, actual, mes_anterior, puntos, productos),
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

    del_rango = canal.venta.objects.filter(fecha_venta__range=(date(*previo, 1), fin))
    filas = list(
        _con_dinero(canal, _filtrar(del_rango, filtros))
        .annotate(mes=TruncMonth('fecha_venta'))
        .values('mes', 'id_punto_venta', 'id_producto')
        .annotate(**_sumas())
    )
    puntos, productos = _catalogos(canal, {f['id_producto'] for f in filas})

    total: dict = defaultdict(lambda: [0, 0])
    cortes: dict = {nombre: defaultdict(lambda: defaultdict(lambda: [0, 0])) for nombre in
                    ('punto', 'marca', 'producto')}
    for fila in filas:
        clave_mes = (fila['mes'].year, fila['mes'].month)
        nombre, marca = productos.get(fila['id_producto'], (fila['id_producto'], None))
        for suma in (
            total[clave_mes],
            cortes['punto'][fila['id_punto_venta']][clave_mes],
            cortes['marca'][marca or 'Sin marca'][clave_mes],
            cortes['producto'][fila['id_producto']][clave_mes],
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
        'puntos_venta': [
            {'id_punto_venta': pk, 'nombre_pdv': nombre}
            for pk, nombre in sorted(puntos.items(), key=lambda p: p[1])
        ],
        'por_punto_venta': filas_de(
            'punto', lambda clave: {'key': clave, 'label': puntos.get(clave, clave)}
        ),
        'por_marca': filas_de('marca', lambda clave: {'key': clave, 'label': clave}),
        'por_producto': filas_de(
            'producto',
            lambda clave: {
                'key': clave,
                'label': productos.get(clave, (clave, None))[0],
                'marca': productos.get(clave, (clave, None))[1],
            },
        ),
    }
