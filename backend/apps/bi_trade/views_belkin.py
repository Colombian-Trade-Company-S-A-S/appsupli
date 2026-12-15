"""
Plan Recomiéndame Belkin: el formulario de recomendaciones y sus catálogos.

Registrar una recomendación solo pide tener la aplicación. Mantener los
catálogos —regionales, puntos de venta, asesores Apple, categorías y
productos— y corregir o borrar un registro pide `bi-trade:data:manage`.

Lo que se cambia en un catálogo cambia el formulario y también lo ya cargado:
el registro no copia la regional ni la categoría, las lee del punto y del
producto cada vez.
"""
from calendar import monthrange
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Count, Max, Q, Sum
from django.db.models.functions import TruncMonth
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.consultas import sin_fotos
from apps.core.excel import ColumnaExport, construir_export

from .api_permissions import HasBiTradeApp, ReadOnlyOrCanManage
from .asesores_belkin import ajustar_vigencia, cambiar_asesor, siguiente_de
from .belkin import TOPE_BONO, calcular_bono, escalones_por_categoria, siguiente_bono
from .filters import FILTROS_DE_LISTADO
from .models import (
    AsesorApple,
    CategoriaBelkin,
    FuenteRegistroBelkin,
    ProductoBelkin,
    PuntoVentaBelkin,
    RegionalBelkin,
    RegistroBelkin,
    Venta,
)
from .serializers import (
    AsesorAppleSerializer,
    CategoriaBelkinSerializer,
    ProductoBelkinSerializer,
    PuntoVentaBelkinSerializer,
    RegionalBelkinSerializer,
    RegistroBelkinSerializer,
)
from .views import PaginacionListado
from .views_partners import NOMBRE_DEL_MES, PuedeRegistrar, _en_uso

#: Cómo se nombra en el tablero un punto sin regional.
FUERA_DE_COLTRADE = 'Fuera de Coltrade'
#: El valor del filtro de regional que pide esos puntos.
FILTRO_FUERA = 'fuera'


class RegionalBelkinViewSet(viewsets.ModelViewSet):
    modulo_edicion = 'plan'
    queryset = RegionalBelkin.objects.annotate(
        conteo_puntos_venta=Count('puntos_venta')
    ).order_by('nombre')
    serializer_class = RegionalBelkinSerializer
    permission_classes = [HasBiTradeApp, ReadOnlyOrCanManage]
    search_fields = ('nombre',)
    filterset_fields = ('activa',)
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        regional = self.get_object()
        bloqueo = _en_uso(
            regional.nombre, [('punto(s) de venta', regional.puntos_venta.count())]
        )
        return bloqueo or super().destroy(request, *args, **kwargs)


class PuntoVentaBelkinViewSet(viewsets.ModelViewSet):
    modulo_edicion = 'plan'
    queryset = (
        PuntoVentaBelkin.objects.select_related('id_regional')
        .annotate(
            conteo_asesores=Count('asesores', distinct=True),
            conteo_registros=Count('registros', distinct=True),
        )
        .order_by('nombre_pdv')
    )
    serializer_class = PuntoVentaBelkinSerializer
    permission_classes = [HasBiTradeApp, ReadOnlyOrCanManage]
    search_fields = ('id_punto_venta', 'nombre_pdv')
    filterset_fields = ('id_regional', 'categoria', 'activo')
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        punto = self.get_object()
        bloqueo = _en_uso(
            punto.nombre_pdv,
            [
                ('asesor(es)', punto.asesores.count()),
                ('registro(s)', punto.registros.count()),
            ],
        )
        return bloqueo or super().destroy(request, *args, **kwargs)


class AsesorAppleViewSet(viewsets.ModelViewSet):
    modulo_edicion = 'plan'
    queryset = (
        AsesorApple.objects.select_related(
            'id_punto_venta', 'id_punto_venta__id_regional', 'reemplazado_por'
        )
        .annotate(conteo_registros=Count('registros'))
        .order_by('nombre')
    )
    serializer_class = AsesorAppleSerializer
    permission_classes = [HasBiTradeApp, ReadOnlyOrCanManage]
    search_fields = ('nombre', 'id_punto_venta__id_punto_venta', 'id_punto_venta__nombre_pdv')
    filterset_fields = ('id_punto_venta', 'activo')
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        """
        Borra un asesor que no tiene recomendaciones.

        Si es el último de su cadena y reemplazó a alguien, es deshacer el
        cambio: el anterior vuelve a ser el asesor actual (sin fecha de fin).
        Del medio de una cadena no se borra: dejaría un hueco en las fechas.
        """
        asesor = self.get_object()
        bloqueo = _en_uso(asesor.nombre, [('registro(s)', asesor.registros.count())])
        if bloqueo:
            return bloqueo
        siguiente = siguiente_de(asesor)
        if siguiente:
            return Response(
                {
                    'code': 'protected',
                    'message': (
                        f'A {asesor.nombre} lo reemplazó {siguiente.nombre}: se borra primero '
                        'el último asesor de la cadena.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            anterior = asesor.reemplaza
            asesor.delete()
            if anterior:
                anterior.hasta = None
                anterior.activo = True
                anterior.save(update_fields=['hasta', 'activo', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def cambiar(self, request, pk=None):
        """
        Cambia el asesor del punto desde una fecha: `{nombre, desde}`.

        No se toca el nombre del anterior —sus recomendaciones siguen a su
        nombre—: termina el día antes de `desde` y el nuevo, que lo reemplaza,
        empieza ese día. Lo del anterior desde esa fecha pasa al nuevo.
        """
        anterior = self.get_object()
        desde = _fecha(request.data.get('desde'), 'desde', obligatoria=True)
        nuevo, movidos = cambiar_asesor(anterior, request.data.get('nombre'), desde)
        anterior.refresh_from_db()
        cola = (
            f'; {movidos} registro(s) desde esa fecha pasaron a {nuevo.nombre}.' if movidos else '.'
        )
        return Response(
            {
                'anterior': AsesorAppleSerializer(anterior).data,
                'nuevo': AsesorAppleSerializer(nuevo).data,
                'movidos': movidos,
                'message': (
                    f'Desde el {desde:%d/%m/%Y} el asesor de {nuevo.id_punto_venta.nombre_pdv} '
                    f'es {nuevo.nombre}. Lo de antes queda a nombre de {anterior.nombre}{cola}'
                ),
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'])
    def vigencia(self, request, pk=None):
        """
        Cambia desde y hasta cuándo fue asesor del punto: `{desde, hasta}`.

        Los vecinos en la cadena se ajustan solos (el anterior termina el día
        antes; el siguiente empieza el día después) y las recomendaciones se
        reacomodan según su fecha. Vacío es «sin fecha».
        """
        asesor = self.get_object()
        desde = _fecha(request.data.get('desde'), 'desde')
        hasta = _fecha(request.data.get('hasta'), 'hasta')
        movidos = ajustar_vigencia(asesor, desde, hasta)
        asesor.refresh_from_db()
        return Response(
            {
                'asesor': AsesorAppleSerializer(asesor).data,
                'movidos': movidos,
                'message': 'Fechas guardadas'
                + (f': {movidos} recomendación(es) cambiaron de asesor.' if movidos else '.'),
            }
        )


def _fecha(valor, campo: str, obligatoria: bool = False) -> date | None:
    """Una fecha AAAA-MM-DD del cuerpo; vacío es `None` (salvo si es obligatoria)."""
    if valor in (None, ''):
        if obligatoria:
            raise ValidationError({campo: 'Elige la fecha.'})
        return None
    try:
        return date.fromisoformat(str(valor))
    except ValueError as exc:
        raise ValidationError({campo: 'La fecha no es válida.'}) from exc


class CategoriaBelkinViewSet(viewsets.ModelViewSet):
    modulo_edicion = 'plan'
    queryset = CategoriaBelkin.objects.annotate(conteo_productos=Count('productos')).order_by(
        'nombre'
    )
    serializer_class = CategoriaBelkinSerializer
    permission_classes = [HasBiTradeApp, ReadOnlyOrCanManage]
    search_fields = ('nombre',)
    filterset_fields = ('activa',)
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        categoria = self.get_object()
        bloqueo = _en_uso(categoria.nombre, [('producto(s)', categoria.productos.count())])
        return bloqueo or super().destroy(request, *args, **kwargs)


class ProductoBelkinViewSet(viewsets.ModelViewSet):
    modulo_edicion = 'plan'
    queryset = (
        ProductoBelkin.objects.select_related('id_categoria')
        .annotate(conteo_registros=Count('registros'))
        .order_by('nombre_producto')
    )
    serializer_class = ProductoBelkinSerializer
    permission_classes = [HasBiTradeApp, ReadOnlyOrCanManage]
    search_fields = ('id_producto', 'nombre_producto')
    filterset_fields = ('id_categoria', 'activo')
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        producto = self.get_object()
        bloqueo = _en_uso(producto.nombre_producto, [('registro(s)', producto.registros.count())])
        return bloqueo or super().destroy(request, *args, **kwargs)


class RegistroBelkinViewSet(viewsets.ModelViewSet):
    modulo_edicion = 'plan'
    queryset = sin_fotos(
        RegistroBelkin.objects.select_related(
            'id_punto_venta',
            'id_punto_venta__id_regional',
            'id_asesor',
            'id_producto',
            'id_producto__id_categoria',
            'registrado_por',
            'enlace',
        )
    ).order_by('-fecha_recomendacion', '-id_registro')
    serializer_class = RegistroBelkinSerializer
    permission_classes = [HasBiTradeApp, PuedeRegistrar]
    pagination_class = PaginacionListado
    filter_backends = FILTROS_DE_LISTADO
    filterset_fields = ('id_punto_venta', 'id_asesor', 'id_producto', 'fuente')
    ordering_fields = (
        'fecha_recomendacion',
        'id_punto_venta__id_regional__nombre',
        'id_punto_venta__nombre_pdv',
        'id_asesor__nombre',
        'id_producto__id_categoria__nombre',
        'id_producto__nombre_producto',
    )
    search_fields = (
        'id_punto_venta__id_punto_venta',
        'id_punto_venta__nombre_pdv',
        'id_punto_venta__id_regional__nombre',
        'id_asesor__nombre',
        'id_producto__id_producto',
        'id_producto__nombre_producto',
        'id_producto__id_categoria__nombre',
        'observacion',
    )

    def perform_create(self, serializer):
        serializer.save(registrado_por=self.request.user)


def catalogos_belkin() -> dict:
    """Los desplegables del formulario, solo con lo activo.

    Cada punto viaja con su regional, cada asesor con su punto y cada producto
    con su categoría: el formulario va filtrando uno con el otro, como hacían
    las columnas «Zona Norte / Zona Sur» y «Case Apple / Lámina / …» del
    formulario anterior.

    Vive aparte de la vista porque el enlace público sirve exactamente lo
    mismo: el formulario es el mismo, con cuenta o sin ella.
    """
    regionales = RegionalBelkin.objects.filter(activa=True)
    puntos = PuntoVentaBelkin.objects.filter(activo=True, id_regional__activa=True)
    # Los activos, y los que dejaron el punto hace poco: una recomendación de
    # octubre que se carga tarde todavía es de quien era el asesor en octubre.
    # El formulario los filtra por la fecha elegida con su vigencia.
    reciente = timezone.localdate() - timedelta(days=92)
    asesores = AsesorApple.objects.filter(Q(activo=True) | Q(hasta__gte=reciente))
    categorias = CategoriaBelkin.objects.filter(activa=True)
    productos = ProductoBelkin.objects.filter(activo=True, id_categoria__activa=True)
    return {
        'regionales': [{'value': r.pk, 'label': r.nombre} for r in regionales],
        'puntos_venta': [
            {'value': p.pk, 'label': p.etiqueta, 'id_regional': p.id_regional_id}
            for p in puntos
        ],
        'asesores': [
            {
                'value': a.pk,
                'label': a.nombre,
                'id_punto_venta': a.id_punto_venta_id,
                'desde': a.desde,
                'hasta': a.hasta,
                'activo': a.activo,
            }
            for a in asesores
        ],
        'categorias': [{'value': c.pk, 'label': c.nombre} for c in categorias],
        'productos': [
            {'value': p.pk, 'label': p.etiqueta, 'id_categoria': p.id_categoria_id}
            for p in productos
        ],
    }


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def opciones_belkin(request):
    """Los desplegables del formulario, para quien entra con su cuenta."""
    return Response(catalogos_belkin())


# ── Tablero del plan ───────────────────────────────────────────────────────


def _periodo(params) -> tuple[int, int]:
    """
    El mes que se pidió. Sin `anio` y `mes`, el último con registros: el bono
    se liquida a mes vencido y abrir el tablero vacío en el mes que empieza no
    le sirve a nadie.
    """
    anio = (params.get('anio') or '').strip()
    mes = (params.get('mes') or '').strip()
    if anio.isdigit() and mes.isdigit() and 1 <= int(mes) <= 12:
        return int(anio), int(mes)
    ultimo = RegistroBelkin.objects.aggregate(f=Max('fecha_recomendacion'))['f']
    referencia = ultimo or timezone.localdate()
    return referencia.year, referencia.month


def _periodos_disponibles(anio: int, mes: int) -> list[dict]:
    """Los meses con registros, más el elegido y el que corre, del más nuevo al más viejo."""
    hoy = timezone.localdate()
    meses = {
        (f.year, f.month)
        for f in RegistroBelkin.objects.annotate(m=TruncMonth('fecha_recomendacion'))
        .values_list('m', flat=True)
        .distinct()
        if f
    }
    meses |= {(anio, mes), (hoy.year, hoy.month)}
    return [
        {'anio': a, 'mes': m, 'label': f'{NOMBRE_DEL_MES[m]} {a}'}
        for a, m in sorted(meses, reverse=True)
    ]


def _opciones_de_filtro() -> dict:
    """
    Lo que piden los filtros del tablero, y nada más: regionales y puntos con
    su código y nombre. Va dentro del tablero para que el enlace público no
    tenga que abrir las listas del plan.
    """
    return {
        'regionales': [
            {'value': str(r.pk), 'label': r.nombre}
            for r in RegionalBelkin.objects.filter(activa=True)
        ]
        + [{'value': FILTRO_FUERA, 'label': FUERA_DE_COLTRADE}],
        'puntos': [
            {
                'value': p.pk,
                'label': p.etiqueta,
                'regional': str(p.id_regional_id) if p.id_regional_id else FILTRO_FUERA,
            }
            for p in PuntoVentaBelkin.objects.filter(activo=True)
        ],
    }


def _regional(punto: PuntoVentaBelkin) -> str:
    return punto.id_regional.nombre if punto.id_regional_id else FUERA_DE_COLTRADE


def _vacio() -> dict:
    return {'formulario': 0, 'informe': 0, 'bono': 0, 'promotores': 0}


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def dashboard_belkin(request):
    """
    El tablero del plan: recomendaciones del mes, el bono de cada promotor y
    lo que Claro vendió de los mismos productos.

    Recibe `anio`, `mes`, `regional` (su id, o `fuera` para los puntos sin
    regional) y `punto`. El bono es por promotor dentro de su punto, con la
    categoría del punto, sobre todo lo que registró en el mes; así lo liquidaba
    el Power BI. Un registro sin asesor cuenta como un promotor aparte.

    Las ventas de Claro solo se cruzan para los puntos de Coltrade. Los de
    fuera no están en el catálogo de Claro, y lo que venden ya son sus
    registros del informe: ahí lo vendido y lo recomendado es lo mismo.
    """
    return Response(_calcular_tablero(request.query_params))


#: Las columnas del Excel de «Recomendado contra vendido, por punto».
COLUMNAS_PUNTOS = [
    ColumnaExport('Centro de costos', 'codigo'),
    ColumnaExport('Punto de venta', 'punto'),
    ColumnaExport('Regional', 'regional'),
    ColumnaExport('Categoría', 'categoria', 'entero'),
    ColumnaExport('Asesores', 'asesores'),
    ColumnaExport('Recomendaciones del formulario', 'formulario', 'entero'),
    ColumnaExport('Recomendaciones del informe', 'informe', 'entero'),
    ColumnaExport('Total recomendaciones', 'recomendaciones', 'entero'),
    ColumnaExport('Ventas Claro', 'ventas', 'entero'),
    ColumnaExport('Bono', 'bono', 'dinero'),
]


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def exportar_puntos_belkin(request):
    """
    «Recomendado contra vendido, por punto» en .xlsx, con los filtros de la
    pantalla.

    A diferencia del tablero, que solo muestra los puntos que movieron algo en
    el mes, el archivo trae todos los puntos activos del filtro —y los
    inactivos que sí tuvieron datos—, en cero si no registraron ni vendieron:
    es la lista con la que se revisa quién falta.
    """
    datos = _calcular_tablero(request.query_params, todos_los_puntos=True)
    filtros = datos['filtros']
    respuesta = HttpResponse(
        construir_export('Por punto de venta', COLUMNAS_PUNTOS, datos['por_punto']),
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    respuesta['Content-Disposition'] = (
        f'attachment; filename="belkin-puntos-{filtros["anio"]}-{filtros["mes"]:02d}.xlsx"'
    )
    return respuesta


def _calcular_tablero(params, todos_los_puntos: bool = False) -> dict:
    """
    Lo que muestra el tablero. Con `todos_los_puntos`, el corte por punto trae
    también los que no tuvieron nada en el mes, con sus asesores: es lo que
    baja el Excel.
    """
    anio, mes = _periodo(params)
    regional = (params.get('regional') or '').strip()
    punto = (params.get('punto') or '').strip()

    puntos_qs = PuntoVentaBelkin.objects.select_related('id_regional')
    if regional == FILTRO_FUERA:
        puntos_qs = puntos_qs.filter(id_regional__isnull=True)
    elif regional.isdigit():
        puntos_qs = puntos_qs.filter(id_regional_id=int(regional))
    if punto:
        puntos_qs = puntos_qs.filter(pk=punto)
    puntos = {p.pk: p for p in puntos_qs}

    registros = RegistroBelkin.objects.filter(
        fecha_recomendacion__year=anio,
        fecha_recomendacion__month=mes,
        id_punto_venta_id__in=list(puntos),
    )
    ventas = Venta.objects.filter(
        fecha_venta__year=anio,
        fecha_venta__month=mes,
        id_punto_venta_id__in=[c for c, p in puntos.items() if p.id_regional_id is not None],
        id_producto_id__in=ProductoBelkin.objects.values('id_producto'),
    )

    # Una consulta por lado: los registros por punto, asesor, fuente, día y
    # categoría, y las ventas por punto y día. Los promotores, el día a día, las
    # categorías y hasta qué día hay datos se suman en Python sobre esas filas,
    # en vez de una consulta por cada cosa.
    filas_registro = list(
        registros.values(
            'id_punto_venta_id',
            'id_asesor_id',
            'id_asesor__nombre',
            'fuente',
            'fecha_recomendacion',
            'id_producto__id_categoria__nombre',
        ).annotate(n=Count('pk'))
    )
    filas_venta = list(
        ventas.values('id_punto_venta_id', 'fecha_venta').annotate(n=Sum('cantidad_vendida'))
    )

    # ── Promotores y su bono ───────────────────────────────────────────────
    acumulado: dict[tuple, dict] = {}
    for fila in filas_registro:
        clave = (fila['id_punto_venta_id'], fila['id_asesor_id'])
        datos = acumulado.setdefault(
            clave, {'asesor': fila['id_asesor__nombre'] or '', 'formulario': 0, 'informe': 0}
        )
        datos[fila['fuente']] += fila['n']

    promotores = []
    for (codigo, id_asesor), datos in acumulado.items():
        pdv = puntos[codigo]
        total = datos['formulario'] + datos['informe']
        promotores.append(
            {
                'codigo': codigo,
                'punto': pdv.nombre_pdv,
                'regional': _regional(pdv),
                'categoria': pdv.categoria,
                'id_asesor': id_asesor,
                'asesor': datos['asesor'],
                'formulario': datos['formulario'],
                'informe': datos['informe'],
                'recomendaciones': total,
                'bono': calcular_bono(total, pdv.categoria),
                'siguiente': siguiente_bono(total, pdv.categoria),
            }
        )
    promotores.sort(key=lambda f: (-f['bono'], -f['recomendaciones'], f['punto'], f['asesor']))

    # ── Recomendado contra vendido, por punto ──────────────────────────────
    ventas_punto: dict[str, int] = {}
    for fila in filas_venta:
        codigo = fila['id_punto_venta_id']
        ventas_punto[codigo] = ventas_punto.get(codigo, 0) + (fila['n'] or 0)
    acumulado_punto: dict[str, dict] = {}
    for fila in promotores:
        datos = acumulado_punto.setdefault(fila['codigo'], _vacio())
        datos['formulario'] += fila['formulario']
        datos['informe'] += fila['informe']
        datos['bono'] += fila['bono']
        datos['promotores'] += 1
    codigos = set(acumulado_punto) | set(ventas_punto)
    asesores_del_punto: dict[str, list[str]] = {}
    if todos_los_puntos:
        codigos |= {codigo for codigo, pdv in puntos.items() if pdv.activo}
        # Los que fueron asesores del punto en algún día del mes, no los de hoy.
        inicio_mes = date(anio, mes, 1)
        fin_mes = date(anio, mes, monthrange(anio, mes)[1])
        for codigo, nombre in (
            AsesorApple.objects.filter(id_punto_venta__in=codigos)
            .filter(Q(desde__isnull=True) | Q(desde__lte=fin_mes))
            .filter(Q(hasta__gte=inicio_mes) | Q(hasta__isnull=True, activo=True))
            .values_list('id_punto_venta', 'nombre')
        ):
            asesores_del_punto.setdefault(codigo, []).append(nombre)
    por_punto = []
    for codigo in codigos:
        pdv = puntos[codigo]
        datos = acumulado_punto.get(codigo, _vacio())
        fuera = pdv.id_regional_id is None
        fila = {
            'codigo': codigo,
            'punto': pdv.nombre_pdv,
            'regional': _regional(pdv),
            'fuera_de_coltrade': fuera,
            'categoria': pdv.categoria,
            **datos,
            'recomendaciones': datos['formulario'] + datos['informe'],
            'ventas': datos['informe'] if fuera else ventas_punto.get(codigo, 0),
        }
        if todos_los_puntos:
            fila['asesores'] = ', '.join(sorted(asesores_del_punto.get(codigo, [])))
        por_punto.append(fila)
    por_punto.sort(key=lambda f: (-f['recomendaciones'], -f['ventas'], f['punto']))

    # ── Día a día ──────────────────────────────────────────────────────────
    hoy = timezone.localdate()
    ultimo_dia = monthrange(anio, mes)[1]
    if (anio, mes) == (hoy.year, hoy.month):
        ultimo_dia = hoy.day
    elif date(anio, mes, 1) > hoy:
        ultimo_dia = 0
    recomendaciones_dia: dict[date, int] = {}
    informe_dia: dict[date, int] = {}
    for fila in filas_registro:
        fecha = fila['fecha_recomendacion']
        recomendaciones_dia[fecha] = recomendaciones_dia.get(fecha, 0) + fila['n']
        if fila['fuente'] == FuenteRegistroBelkin.INFORME:
            informe_dia[fecha] = informe_dia.get(fecha, 0) + fila['n']
    ventas_dia: dict[date, int] = {}
    for fila in filas_venta:
        fecha = fila['fecha_venta']
        ventas_dia[fecha] = ventas_dia.get(fecha, 0) + (fila['n'] or 0)
    por_dia = []
    for dia in range(1, ultimo_dia + 1):
        fecha = date(anio, mes, dia)
        por_dia.append(
            {
                'fecha': fecha,
                'recomendaciones': recomendaciones_dia.get(fecha, 0),
                'ventas': ventas_dia.get(fecha, 0) + informe_dia.get(fecha, 0),
            }
        )

    # ── Qué se recomienda ──────────────────────────────────────────────────
    categorias: dict[str | None, int] = {}
    for fila in filas_registro:
        nombre = fila['id_producto__id_categoria__nombre']
        categorias[nombre] = categorias.get(nombre, 0) + fila['n']
    por_categoria = [
        {'categoria': nombre, 'recomendaciones': n}
        for nombre, n in sorted(categorias.items(), key=lambda par: -par[1])
    ]

    formulario = sum(f['formulario'] for f in promotores)
    informe = sum(f['informe'] for f in promotores)
    fechas_de_venta = [max(ventas_dia, default=None), max(informe_dia, default=None)]

    return {
        'filtros': {
            'anio': anio,
            'mes': mes,
            'regional': regional,
            'punto': punto,
            'periodo': f'{NOMBRE_DEL_MES[mes]} {anio}',
        },
        'periodos': _periodos_disponibles(anio, mes),
        'opciones': _opciones_de_filtro(),
        'totales': {
            'recomendaciones': formulario + informe,
            'formulario': formulario,
            'informe': informe,
            'ventas': sum(f['ventas'] for f in por_punto),
            'bono': sum(f['bono'] for f in promotores),
            'promotores': len(promotores),
            'promotores_con_bono': sum(1 for f in promotores if f['bono']),
            'puntos': len(acumulado_punto),
            # Hasta qué día hay ventas cargadas: el informe se sube cada tanto.
            'ventas_hasta': max(filter(None, fechas_de_venta), default=None),
            'ultimo_registro': RegistroBelkin.objects.aggregate(f=Max('created_at'))['f'],
        },
        'promotores': promotores,
        'por_punto': por_punto,
        'por_dia': por_dia,
        'por_categoria': por_categoria,
        'escalones': escalones_por_categoria(),
        'tope_bono': TOPE_BONO,
    }
