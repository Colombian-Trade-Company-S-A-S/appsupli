"""Las hojas «Análisis de información» y «Variaciones» del informe Tmk."""

from datetime import date
from unittest import mock

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.bi_trade.models import (
    MetaComercial,
    MetaComercialHc,
    MetaComercialTmk,
    ProductoTmk,
    Venta,
    VentaFalabella,
    VentaHc,
    VentaTmk,
)
from apps.bi_trade.tests import (  # noqa: F401
    app_bi_trade,
    catalogo,
    catalogo_falabella,
    catalogo_hc,
    catalogo_tmk,
    cliente_de,
    crear_usuario,
    marca,
)

pytestmark = pytest.mark.django_db

ANALISIS = '/api/bi-trade/tmk/analisis'
VARIACIONES = '/api/bi-trade/tmk/variaciones'


@pytest.fixture
def tienda_con_ventas(app_bi_trade, catalogo_tmk):  # noqa: F811
    """
    Audífonos JBL a 250.000 con meta de 25 en marzo de 2026 (6.250.000) y un
    parlante Aiwa a 100.000 sin meta, vendidos en marzo, febrero y un año antes.
    """
    tienda, audifonos = catalogo_tmk
    parlante = ProductoTmk.objects.create(
        id_producto='TMKP-002', nombre_producto='Parlante Aiwa', marca=marca('Aiwa'),
        precio_venta_tmk=120_000, precio_venta_coltrade=100_000,
    )
    MetaComercialTmk.objects.create(
        id_producto=audifonos, id_punto_venta=tienda, fecha_meta=date(2026, 3, 1),
        meta_cantidad=25,
    )
    for producto, fecha, unidades in (
        (audifonos, date(2026, 3, 4), 2),
        (audifonos, date(2026, 3, 20), 1),  # fuera del corte del 1 al 10
        (parlante, date(2026, 3, 5), 1),
        (audifonos, date(2025, 3, 4), 1),  # el año pasado
        (parlante, date(2026, 2, 5), 3),  # el mes anterior
    ):
        VentaTmk.objects.create(
            id_producto=producto, id_punto_venta=tienda, fecha_venta=fecha,
            cantidad_vendida=unidades,
        )
    return cliente_de(crear_usuario('lector@supli.tech', app_bi_trade))


def test_el_corte_contra_la_meta_el_anio_pasado_y_el_mes_anterior(tienda_con_ventas):
    datos = tienda_con_ventas.get(f'{ANALISIS}?anio=2026&mes=3&dia_desde=1&dia_hasta=10').json()

    # Del 1 al 10 de marzo de 2026 hay 8 hábiles (el 1 y el 8 son domingo), de 25.
    assert (datos['periodo']['habilesCorridos'], datos['periodo']['habilesDelMes']) == (8, 25)
    meta = datos['contraMeta']['totales']
    assert (meta['metaDinero'], meta['ventasDinero']) == (6_250_000, 600_000)
    assert (meta['deberiaDinero'], meta['diferenciaDinero']) == (2_000_000, -1_400_000)
    assert meta['cumplimiento'] == 9.6
    [tienda] = datos['contraMeta']['porPuntoVenta']
    assert [(p['label'], p['metaDinero'], p['ventasDinero']) for p in tienda['productos']] == [
        ('Audífonos JBL', 6_250_000, 500_000),
        ('Parlante Aiwa', 0, 100_000),
    ]

    pasado = datos['contraAnioPasado']
    assert pasado['periodo'] == {'desde': '2025-03-01', 'hasta': '2025-03-10'}
    totales = pasado['totales']
    assert (totales['actualDinero'], totales['anteriorDinero']) == (600_000, 250_000)
    assert pasado['totales']['variacionDinero'] == 140.0
    assert (pasado['totales']['productosArriba'], pasado['totales']['productosAbajo']) == (2, 0)
    assert len(pasado['porDia']) == 10
    assert pasado['porDia'][3] == {
        'dia': 4, 'actualDinero': 500_000, 'actualCantidad': 2,
        'anteriorDinero': 250_000, 'anteriorCantidad': 1,
    }

    anterior = datos['contraMesAnterior']
    assert anterior['periodo'] == {'desde': '2026-02-01', 'hasta': '2026-02-10'}
    assert anterior['totales']['anteriorDinero'] == 300_000
    assert anterior['totales']['variacionDinero'] == 100.0
    assert (anterior['totales']['productosArriba'], anterior['totales']['productosAbajo']) == (1, 1)
    assert [(m['label'], m['diferenciaDinero']) for m in anterior['porMarca']] == [
        ('JBL', 500_000),
        ('Aiwa', -200_000),
    ]


def test_los_filtros_recortan_las_tres_comparaciones(tienda_con_ventas):
    datos = tienda_con_ventas.get(
        f'{ANALISIS}?anio=2026&mes=3&dia_desde=1&dia_hasta=10&marca=Aiwa'
    ).json()
    assert datos['contraMeta']['totales']['metaDinero'] == 0
    assert datos['contraMeta']['totales']['ventasDinero'] == 100_000
    assert datos['contraAnioPasado']['totales']['anteriorDinero'] == 0
    assert datos['contraMesAnterior']['totales']['anteriorDinero'] == 300_000


def test_el_mes_en_curso_va_hasta_el_ultimo_dia_con_ventas(tienda_con_ventas):
    VentaTmk.objects.filter(fecha_venta=date(2026, 3, 20)).update(fecha_venta=date(2026, 3, 9))
    with mock.patch('apps.bi_trade.analisis.timezone.localdate', return_value=date(2026, 3, 12)):
        datos = tienda_con_ventas.get(f'{ANALISIS}?anio=2026&mes=3').json()

    assert (datos['periodo']['diaDesde'], datos['periodo']['diaHasta']) == (1, 9)
    # Del 1 al 9: 7 hábiles de 25.
    assert datos['contraMeta']['totales']['deberiaDinero'] == 1_750_000


def test_un_corte_que_no_existe_en_el_mes_anterior_no_se_compara(tienda_con_ventas):
    datos = tienda_con_ventas.get(f'{ANALISIS}?anio=2026&mes=3&dia_desde=30&dia_hasta=31').json()
    assert datos['contraMesAnterior']['periodo'] is None
    assert datos['contraMesAnterior']['totales']['anteriorDinero'] == 0


def test_variaciones_mes_contra_mes(tienda_con_ventas):
    VentaTmk.objects.create(
        id_producto_id='TMKP-001', id_punto_venta_id='TMK-301', fecha_venta=date(2025, 12, 10),
        cantidad_vendida=1,
    )
    datos = tienda_con_ventas.get(f'{VARIACIONES}?desde=2026-01&hasta=2026-03').json()

    assert [m['valor'] for m in datos['meses']] == ['2026-01', '2026-02', '2026-03']
    # Enero sin ventas contra diciembre con 250.000; febrero con el parlante; marzo con todo.
    assert [(s['dinero'], s['variacionDinero']) for s in datos['serie']] == [
        (0, -100.0),
        (300_000, None),
        (850_000, 183.3),
    ]
    assert datos['totales'] == {'dinero': 1_150_000, 'cantidad': 7}
    assert [(f['label'], f['totalDinero']) for f in datos['porMarca']] == [
        ('JBL', 750_000),
        ('Aiwa', 400_000),
    ]
    [tienda] = datos['porPuntoVenta']
    assert tienda['label'] == 'Tmk Call Center Bogotá'
    assert [p['label'] for p in datos['porProducto']] == ['Audífonos JBL', 'Parlante Aiwa']


def test_las_dos_hojas_no_hacen_una_consulta_por_producto(tienda_con_ventas):
    def consultas(ruta):
        with CaptureQueriesContext(connection) as capturadas:
            assert tienda_con_ventas.get(ruta).status_code == 200
        return len(capturadas)

    rutas = (
        f'{ANALISIS}?anio=2026&mes=3&dia_desde=1&dia_hasta=10',
        f'{VARIACIONES}?desde=2026-01&hasta=2026-03',
    )
    # La primera petición carga los permisos del usuario; se mide desde la segunda.
    for ruta in rutas:
        consultas(ruta)
    antes = [consultas(ruta) for ruta in rutas]
    for n in range(3, 9):
        producto = ProductoTmk.objects.create(
            id_producto=f'TMKP-{n:03d}', nombre_producto=f'Producto {n}', marca=marca(f'Marca {n}'),
            precio_venta_tmk=10_000, precio_venta_coltrade=10_000,
        )
        VentaTmk.objects.create(
            id_producto=producto, id_punto_venta_id='TMK-301', fecha_venta=date(2026, 3, 6),
            cantidad_vendida=1,
        )
    assert [consultas(ruta) for ruta in rutas] == antes


# ── Claro, Homecenter y Falabella: las mismas hojas con sus reglas ──────────


def test_claro_cuenta_todas_las_ventas_de_sus_puntos(app_bi_trade, catalogo):  # noqa: F811
    """Como el Power BI: lo vendido es todo lo vendido; la meta solo es contra qué se mide."""
    norte, _sur, iphone, redmi = catalogo
    # Marzo de 2026: el iPhone tiene meta en el norte y el Redmi no. Marzo de 2025, al revés.
    MetaComercial.objects.create(
        id_producto=iphone, id_punto_venta=norte, fecha_meta=date(2026, 3, 1), meta_cantidad=2
    )
    MetaComercial.objects.create(
        id_producto=redmi, id_punto_venta=norte, fecha_meta=date(2025, 3, 1), meta_cantidad=1
    )
    for producto in (iphone, redmi):
        for fecha in (date(2026, 3, 4), date(2025, 3, 4)):
            Venta.objects.create(
                id_producto=producto, id_punto_venta=norte, fecha_venta=fecha, cantidad_vendida=1
            )
    cliente = cliente_de(crear_usuario('lector@supli.tech', app_bi_trade))

    datos = cliente.get('/api/bi-trade/analisis?anio=2026&mes=3').json()
    meta = datos['contraMeta']['totales']
    # El Redmi no tiene meta en marzo de 2026, pero su venta cuenta.
    assert (meta['metaDinero'], meta['ventasDinero']) == (8_000_000, 4_800_000)
    pasado = datos['contraAnioPasado']['totales']
    assert (pasado['actualDinero'], pasado['anteriorDinero']) == (4_800_000, 4_800_000)
    assert [f['label'] for f in datos['contraMeta']['porRegional']] == ['Zona Norte']
    variaciones = cliente.get('/api/bi-trade/variaciones?desde=2025-03&hasta=2025-03').json()
    assert variaciones['totales']['dinero'] == 4_800_000
    avance = cliente.get('/api/bi-trade/avance-mensual?anio=2026&mes=3').json()['totales']
    assert avance['ventasDinero'] == 4_800_000


def test_homecenter_mide_la_tienda_contra_su_meta_en_pesos(app_bi_trade, catalogo_hc):  # noqa: F811
    tienda, _centro, torre, bombillo = catalogo_hc
    MetaComercialHc.objects.create(
        id_punto_venta=tienda, fecha_meta=date(2026, 3, 1), total_meta=5_000_000
    )
    for producto, unidades in ((torre, 2), (bombillo, 10)):
        VentaHc.objects.create(
            id_producto=producto, id_punto_venta=tienda, fecha_venta=date(2026, 3, 4),
            cantidad_vendida=unidades,
        )
    cliente = cliente_de(crear_usuario('lector@supli.tech', app_bi_trade))

    datos = cliente.get('/api/bi-trade/hc/analisis?anio=2026&mes=3').json()
    assert datos['metaPorPunto'] is True
    meta = datos['contraMeta']
    assert (meta['totales']['metaDinero'], meta['totales']['ventasDinero']) == (
        5_000_000,
        2_300_000,
    )
    [fila] = meta['porPuntoVenta']
    assert fila['metaDinero'] == 5_000_000
    # Los productos solo traen lo vendido: la meta es de la tienda.
    assert [(p['label'], p['metaDinero']) for p in fila['productos']] == [
        ('Torre de sonido', 0),
        ('Bombillo inteligente', 0),
    ]
    # Y la marca no la recorta: lo vendido de Aiwa contra la meta de toda la tienda.
    aiwa = cliente.get('/api/bi-trade/hc/analisis?anio=2026&mes=3&marca=Aiwa').json()
    totales = aiwa['contraMeta']['totales']
    assert (totales['metaDinero'], totales['ventasDinero']) == (5_000_000, 2_000_000)
    variaciones = cliente.get('/api/bi-trade/hc/variaciones?desde=2026-03&hasta=2026-03').json()
    assert variaciones['totales']['dinero'] == 2_300_000


def test_falabella_corta_y_filtra_por_regional(app_bi_trade, catalogo_falabella):  # noqa: F811
    tienda, audifonos = catalogo_falabella
    VentaFalabella.objects.create(
        id_producto=audifonos, id_punto_venta=tienda, fecha_venta=date(2026, 3, 4),
        cantidad_vendida=2,
    )
    cliente = cliente_de(crear_usuario('lector@supli.tech', app_bi_trade))

    datos = cliente.get('/api/bi-trade/falabella/analisis?anio=2026&mes=3').json()
    assert datos['contraMeta']['totales']['ventasDinero'] == 500_000
    assert [f['label'] for f in datos['contraMeta']['porRegional']] == ['Zona Norte']
    otra = cliente.get('/api/bi-trade/falabella/analisis?anio=2026&mes=3&regional=Zona Centro')
    assert otra.json()['contraMeta']['totales']['ventasDinero'] == 0
    variaciones = cliente.get('/api/bi-trade/falabella/variaciones?desde=2026-03&hasta=2026-03')
    assert [f['label'] for f in variaciones.json()['porRegional']] == ['Zona Norte']


def test_cada_hoja_pide_el_permiso_de_su_informe(app_bi_trade):  # noqa: F811
    solo_tmk = cliente_de(crear_usuario('tmk@supli.tech', app_bi_trade, informes=['tmk']))
    assert solo_tmk.get('/api/bi-trade/tmk/analisis').status_code == 200
    for ruta in ('analisis', 'hc/analisis', 'falabella/variaciones', 'variaciones'):
        assert solo_tmk.get(f'/api/bi-trade/{ruta}').status_code == 403, ruta
