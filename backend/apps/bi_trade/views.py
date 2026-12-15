"""
BI Trade Marketing: CRUD de puntos de venta, productos y ventas, más el
tablero que resume todo.

Leer exige tener la aplicación; escribir exige `bi-trade:data:manage`, que se
reparte con roles desde Administración.
"""
from datetime import date, datetime

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, F, IntegerField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce, TruncMonth
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, parser_classes, permission_classes
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.serializers import ModelSerializer
from rest_framework.validators import UniqueTogetherValidator, UniqueValidator

from apps.core.excel import (
    Columna,
    ColumnaExport,
    ErrorDeFila,
    construir_export,
    construir_export_multihoja,
    construir_plantilla,
    leer_archivo,
)
from apps.core.pagination import StandardPagination

from .api_permissions import (
    CanManageData,
    HasBiTradeApp,
    PuedeEditar,
    ReadOnlyOrCanManage,
    informe_de_la_ruta,
    puede_editar,
)
from .belkin import registros_del_informe
from .calendario import dias_del_mes, dias_habiles, es_habil, festivos
from .canales import CLARO, Canal
from .catalogo_reporte import CREAR, OMITIR, decision_de
from .correo import ErrorDeCorreo, buscar_informe, descargar_informe
from .filters import (
    FILTROS_DE_LISTADO,
    ORDEN_PRODUCTO_Y_PUNTO,
    InventarioFilter,
    MetaFilter,
    VentaFilter,
)
from .informe import ErrorDeInforme, leer_informe
from .models import (
    Campana,
    Inventario,
    Materiales,
    MetaComercial,
    Producto,
    ProductoBelkin,
    PuntoVenta,
    Regional,
    Venta,
)
from .precios import (
    anotaciones_meta,
    precio_de_hoy,
    precio_de_venta,
    precio_vigente,
)
from .productos_informe import NADA_CREADO, ErrorDeEleccion, ProductosDelInforme
from .serializers import (
    RELACIONES_PRECARGADAS,
    UNICIDAD_RESUELTA,
    CampanaSerializer,
    InventarioSerializer,
    MetaSerializer,
    ProductoClaroSerializer,
    PuntoVentaSerializer,
    RelacionPrecargada,
    VentaSerializer,
)
from .tickets import calcular_tickets, participa


class PaginacionListado(StandardPagination):
    """
    Quince filas por página.

    Los listados de BI se leen en pantalla, no se recorren de arriba a abajo:
    con quince filas la tabla entra completa sin desplazarse, y los totales de
    verdad están en las tarjetas de arriba, que suman todo lo filtrado.
    """

    page_size = 15


class _AbortarImportacion(Exception):
    """Corta la transacción de importación para que no quede nada a medias."""


def _lista_en_espanol(partes: list[str]) -> str:
    """['a', 'b', 'c'] → 'a, b y c'."""
    if len(partes) == 1:
        return partes[0]
    return ', '.join(partes[:-1]) + ' y ' + partes[-1]


class BiTradeViewSet(viewsets.ModelViewSet):
    """Base: cualquiera con la app consulta; solo quien tiene el permiso edita."""

    pagination_class = None
    permission_classes = [HasBiTradeApp, ReadOnlyOrCanManage]
    filter_backends = FILTROS_DE_LISTADO

    #: Cómo se nombra el conjunto en los mensajes ("los productos").
    nombre_plural = 'los registros'

    def dependencias(self) -> list[tuple[str, int]]:
        """Qué cuelga de esta tabla e impide vaciarla: (etiqueta, cantidad)."""
        return []

    def avisos_de_importacion(self) -> list[str]:
        """Lo que la importación dejó afuera a propósito, para decirlo al terminar."""
        return []

    # ── Totales y exportación ──────────────────────────────────────────────

    def anotaciones(self) -> dict:
        """Columnas calculadas que necesitan el resumen o la exportación."""
        return {}

    def agregados(self) -> dict:
        """Qué suma el resumen. Las llaves son las del JSON que se devuelve."""
        return {}

    @action(detail=False, methods=['get'], url_path='resumen')
    def resumen(self, request):
        """
        Los totales de lo filtrado, no de la página.

        Existe aparte del listado justamente por eso: la tabla trae 15 filas,
        pero las tarjetas de arriba tienen que sumar los mil registros que
        cumplen el filtro. Se resuelve con un `aggregate` en la base, así que
        da igual cuántos registros haya.
        """
        consulta = self.filter_queryset(self.get_queryset())
        anotaciones = self.anotaciones()
        if anotaciones:
            consulta = consulta.annotate(**anotaciones)

        totales = consulta.aggregate(registros=Count('pk'), **self.agregados())
        return Response({clave: valor or 0 for clave, valor in totales.items()})

    #: Columnas del .xlsx que se descarga. Vacío = el recurso no se exporta.
    columnas_exportacion: list[ColumnaExport] = []
    #: Nombre del archivo exportado, sin extensión ni fecha.
    archivo_exportacion = 'export'

    @action(detail=False, methods=['get'], url_path='exportar')
    def exportar(self, request):
        """
        Descarga en .xlsx lo que hay bajo el filtro actual, completo.

        No es la página que se está viendo: si el filtro deja 3.000 registros,
        el archivo trae los 3.000. Es un volcado de datos, no la plantilla de
        importación.
        """
        if not self.columnas_exportacion:
            return Response(
                {'code': 'invalid', 'message': 'Este listado no se puede exportar.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        consulta = self.filter_queryset(self.get_queryset())
        anotaciones = self.anotaciones()
        if anotaciones:
            consulta = consulta.annotate(**anotaciones)

        campos = [columna.campo for columna in self.columnas_exportacion]
        # `values()` en vez de instanciar modelos: una sola consulta plana, sin
        # una vuelta a la base por cada relación de cada fila.
        filas = list(consulta.values(*campos))

        contenido = construir_export(
            f'{self.nombre_plural}'.replace('los ', '').replace('las ', '').title(),
            self.columnas_exportacion,
            filas,
        )
        marca = timezone.localtime().strftime('%Y%m%d-%H%M')
        respuesta = HttpResponse(
            contenido,
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        respuesta['Content-Disposition'] = (
            f'attachment; filename="{self.archivo_exportacion}-{marca}.xlsx"'
        )
        return respuesta

    @action(
        detail=False,
        methods=['delete'],
        url_path='eliminar-todos',
        permission_classes=[HasBiTradeApp, CanManageData],
    )
    def eliminar_todos(self, request):
        """Vacía la tabla completa, si nada depende de ella.

        La ruta es `eliminar-todos` y no `todos` para que nunca se confunda con
        el detalle de un registro cuyo código fuera justamente ese.
        """
        bloqueos = [(etiqueta, n) for etiqueta, n in self.dependencias() if n]
        if bloqueos:
            detalle = _lista_en_espanol([f'{n} {etiqueta}' for etiqueta, n in bloqueos])
            return Response(
                {
                    'code': 'protected',
                    'message': (
                        f'No es posible eliminar {self.nombre_plural} porque hay '
                        f'{detalle} asociadas. Elimina primero esos registros.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        modelo = self.get_queryset().model
        borrados = modelo.objects.count()
        modelo.objects.all().delete()
        return Response(
            {
                'deleted': borrados,
                'message': (
                    f'Se eliminaron {borrados} registro(s).'
                    if borrados
                    else 'No había registros que eliminar.'
                ),
            }
        )

    # ── Excel ──────────────────────────────────────────────────────────────

    #: Columnas de la plantilla. De aquí sale también el lector del importador.
    columnas_excel: list[Columna] = []
    #: Nombre del archivo de plantilla, sin extensión.
    archivo_plantilla = 'plantilla'
    #: Aviso extra que se imprime en la hoja de instrucciones.
    nota_plantilla = ''

    #: Campos que identifican un registro (clave natural), con los nombres del
    #: serializer. Si una fila trae una clave que ya existe, la importación la
    #: actualiza en vez de duplicarla. Vacío = cada fila es un registro nuevo.
    campos_clave: tuple[str, ...] = ()

    def fila_a_payload(self, fila: dict) -> dict:
        """Traduce los encabezados de la plantilla a campos del serializer."""
        return {clave: valor for clave, valor in fila.items() if clave != '_fila'}

    @action(
        detail=False,
        methods=['get'],
        url_path='plantilla',
        permission_classes=[HasBiTradeApp, CanManageData],
    )
    def plantilla(self, request):
        """Descarga el .xlsx en blanco con los encabezados y las instrucciones."""
        contenido = construir_plantilla(
            f'Plantilla de {self.nombre_plural}',
            self.columnas_excel,
            self.nota_plantilla,
        )
        marca = timezone.localtime().strftime('%Y%m%d')
        respuesta = HttpResponse(
            contenido,
            content_type=(
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            ),
        )
        respuesta['Content-Disposition'] = (
            f'attachment; filename="{self.archivo_plantilla}-{marca}.xlsx"'
        )
        return respuesta

    @action(
        detail=False,
        methods=['post'],
        url_path='importar',
        permission_classes=[HasBiTradeApp, CanManageData],
    )
    def importar(self, request):
        """
        Carga un .xlsx armado con la plantilla.

        Es todo o nada: si una sola fila falla no se guarda ninguna, y se
        devuelven todos los errores con su número de fila. Así se corrige el
        archivo de una vez y no queda media importación a medio camino.
        """
        archivo = request.FILES.get('archivo')
        if archivo is None:
            return Response(
                {'code': 'invalid', 'message': 'No llegó ningún archivo.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not archivo.name.lower().endswith('.xlsx'):
            return Response(
                {
                    'code': 'invalid',
                    'message': 'El archivo debe ser un Excel .xlsx. Descarga la plantilla.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            filas, errores = leer_archivo(archivo, self.columnas_excel)
        except ErrorDeFila as exc:
            return Response(
                {'code': 'invalid', 'message': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        creados = actualizados = 0
        if not errores and filas:
            try:
                creados, actualizados = self._importar_filas(filas, errores)
            except IntegrityError:
                # Solo pasa si otra persona cargó la misma clave mientras se
                # importaba: la transacción ya se deshizo entera.
                return Response(
                    {
                        'code': 'conflict',
                        'message': (
                            'Otra carga cambió estos datos mientras se importaba el archivo. '
                            'No se importó nada: vuelve a subirlo.'
                        ),
                    },
                    status=status.HTTP_409_CONFLICT,
                )

        if errores:
            return Response(
                {
                    'code': 'invalid',
                    'message': (
                        f'{len(errores)} fila(s) con problemas. No se importó nada: '
                        'corrige el archivo y vuelve a subirlo.'
                    ),
                    'filas': errores[:50],
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not filas:
            return Response(
                {
                    'code': 'invalid',
                    'message': 'El archivo no tiene filas con datos.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        partes = []
        if creados:
            partes.append(f'{creados} creado(s)')
        if actualizados:
            partes.append(f'{actualizados} actualizado(s)')
        mensaje = (
            'Importación lista: ' + ' y '.join(partes) + '.'
            if partes
            else 'No se cargó ningún registro.'
        )
        return Response(
            {
                'created': creados,
                'updated': actualizados,
                'message': ' '.join([mensaje, *self.avisos_de_importacion()]),
            }
        )

    def _importar_filas(self, filas: list[dict], errores: list[dict]) -> tuple[int, int]:
        """
        Valida y guarda las filas con un número fijo de consultas.

        Antes cada fila iba sola a la base: buscar si existía, validar el
        producto, validar el punto, revisar duplicados y guardar. Con la base
        lejos (el backend local contra Render) eran ~0,6 s por fila, y un
        archivo de metas tardaba minutos. Ahora se lee de una vez lo que ya
        existe y los catálogos que se referencian, se valida todo en memoria y
        se escribe en bloque: da igual si el archivo trae 10 filas o 10.000.

        Devuelve (creados, actualizados). Si alguna fila falla, agrega su error
        a `errores` y no guarda nada.
        """
        modelo = self.get_queryset().model
        clase = self.get_serializer_class()
        payloads = [(fila['_fila'], self.fila_a_payload(fila)) for fila in filas]
        solo_datos = [payload for _numero, payload in payloads]

        contexto = self.get_serializer_context()
        contexto[RELACIONES_PRECARGADAS] = _relaciones_precargadas(clase, solo_datos, contexto)
        contexto[UNICIDAD_RESUELTA] = bool(self.campos_clave)
        existentes = _existentes_por_clave(modelo, self.campos_clave, solo_datos)
        masivo = _admite_guardado_masivo(clase, modelo)

        # Filas del mismo archivo con la misma clave: la segunda actualiza a la
        # primera, igual que si se hubieran subido en dos archivos.
        del_archivo: dict[tuple, object] = {}
        nuevos: list = []
        modificados: dict = {}
        campos_modificados: set[str] = set()
        creados = actualizados = 0

        # En el guardado masivo un solo serializer valida todas las filas. DRF
        # arma los campos y los validadores de cero en cada instancia, y eso
        # era más de la mitad del tiempo de un archivo grande.
        reutilizable = None
        if masivo:
            reutilizable = clase(context=contexto)
            if self.campos_clave:
                _sin_validar_unicidad(reutilizable, self.campos_clave)

        try:
            with transaction.atomic():
                for numero, payload in payloads:
                    clave = _clave_de(payload, self.campos_clave)
                    instancia = None
                    if clave is not None:
                        instancia = del_archivo.get(clave) or existentes.get(clave)

                    if reutilizable is not None:
                        serializer = _preparar(reutilizable, instancia, payload)
                    else:
                        serializer = clase(
                            instancia, data=payload, partial=instancia is not None,
                            context=contexto,
                        )
                        if self.campos_clave:
                            _sin_validar_unicidad(serializer, self.campos_clave)
                    if not serializer.is_valid():
                        errores.append({'fila': numero, 'errores': _mensajes(serializer.errors)})
                        continue

                    if instancia is None:
                        creados += 1
                    else:
                        actualizados += 1

                    if not masivo:
                        # Un serializer con lógica propia al guardar (las
                        # campañas crean sus escalas) se guarda como siempre.
                        serializer.save()
                        if clave is not None:
                            del_archivo[clave] = serializer.instance
                        continue

                    datos = serializer.validated_data
                    if instancia is None:
                        nuevo = modelo(**datos)
                        nuevos.append(nuevo)
                        if clave is not None:
                            del_archivo[clave] = nuevo
                        continue
                    for campo, valor in datos.items():
                        setattr(instancia, campo, valor)
                    if not instancia._state.adding:
                        modificados[instancia.pk] = instancia
                        campos_modificados.update(datos)

                if errores:
                    raise _AbortarImportacion

                if nuevos:
                    modelo.objects.bulk_create(nuevos, batch_size=TAMANO_LOTE)
                if modificados:
                    _actualizar_en_bloque(modelo, list(modificados.values()), campos_modificados)
        except _AbortarImportacion:
            return 0, 0

        return creados, actualizados


#: Filas por sentencia en los guardados en bloque.
TAMANO_LOTE = 500


def _normalizar(valor):
    """Un valor de la clave, comparable venga del Excel o de la base."""
    if valor is None or isinstance(valor, date):
        return valor
    return str(valor).strip()


def _clave_de(payload: dict, campos: tuple[str, ...]) -> tuple | None:
    """La clave natural de una fila, o `None` si no tiene (o le falta un campo)."""
    if not campos:
        return None
    clave = tuple(_normalizar(payload.get(campo)) for campo in campos)
    if any(valor in (None, '') for valor in clave):
        return None
    return clave


def _existentes_por_clave(modelo, campos: tuple[str, ...], payloads: list[dict]) -> dict:
    """Los registros que ya están en la base para las claves del archivo, en una consulta."""
    if not campos:
        return {}
    filtros = {}
    for campo in campos:
        valores = {payload.get(campo) for payload in payloads} - {None, ''}
        if not valores:
            return {}
        filtros[f'{campo}__in'] = valores
    # `attname` lee `id_producto_id` en vez de `id_producto`: el código sin
    # tener que cargar el producto.
    columnas = [modelo._meta.get_field(campo).attname for campo in campos]
    return {
        tuple(_normalizar(getattr(registro, columna)) for columna in columnas): registro
        for registro in modelo.objects.filter(**filtros)
    }


def _relaciones_precargadas(clase, payloads: list[dict], contexto: dict) -> dict:
    """
    Por cada llave foránea del serializer, los registros que el archivo nombra.

    Una consulta por relación (productos, puntos de venta) en vez de una por
    fila. Lo que no aparece aquí es un código que no existe, y el campo lo
    rechaza con el mismo mensaje de siempre.
    """
    precargadas = {}
    for nombre, campo in clase(context=contexto).fields.items():
        if not isinstance(campo, RelacionPrecargada) or campo.read_only:
            continue
        codigos = {str(payload[nombre]) for payload in payloads if payload.get(nombre)}
        registros = campo.get_queryset().filter(pk__in=codigos) if codigos else []
        precargadas[nombre] = {str(registro.pk): registro for registro in registros}
    return precargadas


def _preparar(serializer, instancia, payload: dict):
    """
    Deja el serializer listo para validar otra fila, como si fuera nuevo.

    Los campos y los validadores ya construidos se conservan; lo que es de la
    fila (instancia, datos, resultado de la validación anterior) se reemplaza.
    """
    serializer.instance = instancia
    serializer.partial = instancia is not None
    serializer.initial_data = payload
    for atributo in ('_validated_data', '_errors', '_data'):
        serializer.__dict__.pop(atributo, None)
    return serializer


def _sin_validar_unicidad(serializer, campos: tuple[str, ...]) -> None:
    """
    Quita al serializer las validaciones de duplicado sobre la clave natural.

    Cada una es una consulta por fila, y la importación ya sabe la respuesta:
    si la clave existe, la fila actualiza ese registro; si no, es nuevo.
    """
    clave = set(campos)
    serializer.validators = [
        validador
        for validador in serializer.validators
        if not (isinstance(validador, UniqueTogetherValidator) and set(validador.fields) == clave)
    ]
    if len(campos) == 1:
        campo = serializer.fields.get(campos[0])
        if campo is not None:
            campo.validators = [
                validador
                for validador in campo.validators
                if not isinstance(validador, UniqueValidator)
            ]


def _admite_guardado_masivo(clase, modelo) -> bool:
    """Si el serializer guarda como un ModelSerializer cualquiera, sin lógica propia."""
    return (
        clase.create is ModelSerializer.create
        and clase.update is ModelSerializer.update
        and not modelo._meta.many_to_many
    )


def _actualizar_en_bloque(modelo, registros: list, campos: set[str]) -> None:
    """
    Guarda lo que cambió con un upsert por la PK. No toca la PK, y sí la fecha de edición.

    `bulk_update` arma un `CASE WHEN pk=… THEN …` por cada fila y cada columna:
    con miles de filas armar esa sentencia tardaba más que ejecutarla. El
    `INSERT … ON CONFLICT (pk) DO UPDATE` manda las filas tal cual y la base
    las cruza sola. Todas existen, así que ninguna se inserta.
    """
    nombre_pk = modelo._meta.pk.name
    columnas = sorted(campos - {nombre_pk})
    if any(field.name == 'updated_at' for field in modelo._meta.concrete_fields):
        ahora = timezone.now()
        for registro in registros:
            registro.updated_at = ahora
        columnas.append('updated_at')
    if columnas:
        modelo.objects.bulk_create(
            registros,
            batch_size=TAMANO_LOTE,
            update_conflicts=True,
            unique_fields=[nombre_pk],
            update_fields=columnas,
        )


def _mensajes(errores: dict) -> list[str]:
    """Los errores de un serializer como `campo: mensaje`, uno por campo."""
    return [
        f'{campo}: {mensajes[0]}' if isinstance(mensajes, list) else f'{campo}: {mensajes}'
        for campo, mensajes in errores.items()
    ]


class VentasConMeta:
    """
    Qué ventas de Claro se cargan al importar.

    Entra la venta de un producto que tiene meta ese mes en ese punto de venta:
    lo que no tiene meta no se está midiendo, y sumarlo inflaría el
    cumplimiento. Se mira mes por mes: sin meta en octubre no entra en octubre,
    aunque en noviembre sí la tenga. La excepción son los productos del plan
    Recomiéndame Belkin, que entran siempre: su tablero compara lo recomendado
    contra todo lo que Claro vendió de ellos, haya meta o no.

    Lee las metas de los meses del archivo y la lista del plan una sola vez.
    """

    def __init__(self, meses: set[tuple[int, int]], canal: Canal = CLARO):
        meses_q = Q(pk__in=[])
        for anio, mes in meses:
            meses_q |= Q(fecha_meta__year=anio, fecha_meta__month=mes)
        self.con_meta = {
            (producto, punto, fecha.year, fecha.month)
            for producto, punto, fecha in canal.meta.objects.filter(meses_q).values_list(
                'id_producto_id', 'id_punto_venta_id', 'fecha_meta'
            )
        }
        # El plan Belkin es de Claro: en otro canal no hay excepción.
        self.del_plan_belkin = (
            set(ProductoBelkin.objects.values_list('id_producto', flat=True))
            if canal is CLARO
            else set()
        )

    def admite(self, producto: str, punto: str, fecha: date) -> bool:
        return (
            producto in self.del_plan_belkin
            or (producto, punto, fecha.year, fecha.month) in self.con_meta
        )


class ProductosQueCuentan:
    """
    Qué productos dejan entrar sus ventas al importar.

    En Claro cada producto tiene «Cuenta ventas»: apagado, el importador deja
    por fuera sus ventas nuevas. Es un filtro al cargar y no al mostrar: lo que
    ya entró se queda, así que el histórico de cada mes conserva los productos
    que contaban entonces aunque hoy estén apagados. Los productos del plan
    Recomiéndame Belkin entran siempre, tengan el check o no: su tablero mide
    lo que Claro vendió de ellos.

    Los canales sin ese check (los demás) dejan entrar todo. Lee los productos
    y el plan una sola vez.
    """

    def __init__(self, canal: Canal):
        self.filtra = hasattr(canal.producto, 'cuenta_ventas')
        self.cuentan: set[str] = set()
        if self.filtra:
            self.cuentan = set(
                canal.producto.objects.filter(cuenta_ventas=True).values_list('pk', flat=True)
            ) | set(ProductoBelkin.objects.values_list('id_producto', flat=True))

    def admite(self, producto: str) -> bool:
        return not self.filtra or producto in self.cuentan


def aviso_no_cuentan(omitidas: int) -> str:
    return (
        f'{omitidas} venta(s) no entraron porque su producto tiene apagado «Cuenta ventas». '
        'Lo que ya estaba cargado no cambia.'
    )


def solo_lo_que_tiene_meta(consulta, canal: Canal, anio: int, mes: int):
    """
    Las ventas o el stock que cuentan en el tablero de un mes.

    En un canal que solo cuenta lo que tiene meta (Claro), queda lo de un
    producto con meta ese mes en ese punto de venta: lo demás no se está
    midiendo. Así tampoco aparecen en el tablero los puntos sin meta. Las
    ventas Belkin que el informe carga sin meta son para el tablero del plan,
    no para este.
    """
    if not canal.solo_con_meta:
        return consulta
    return consulta.filter(
        Exists(
            canal.meta.objects.filter(
                id_producto=OuterRef('id_producto'),
                id_punto_venta=OuterRef('id_punto_venta'),
                fecha_meta__year=anio,
                fecha_meta__month=mes,
            )
        )
    )


def puntos_del_tablero(canal: Canal, anio: int, mes: int) -> list[dict]:
    """Los puntos que ofrece el filtro del tablero: con meta ese mes si el canal lo pide."""
    puntos = canal.punto.objects.all()
    if canal.solo_con_meta:
        puntos = puntos.filter(
            metas__fecha_meta__year=anio, metas__fecha_meta__month=mes
        ).distinct()
    return list(puntos.order_by('nombre_pdv').values('id_punto_venta', 'nombre_pdv'))


def aviso_sin_meta(omitidas: int) -> str:
    return (
        f'{omitidas} venta(s) no entraron porque su producto no tiene meta ese mes '
        'en ese punto de venta.'
    )


class PuntoVentaViewSet(BiTradeViewSet):
    modulo_edicion = 'puntos-venta'
    queryset = PuntoVenta.objects.annotate(conteo_ventas=Count('ventas')).order_by('nombre_pdv')
    serializer_class = PuntoVentaSerializer
    search_fields = ('id_punto_venta', 'nombre_pdv')
    filterset_fields = ('regional', 'materiales')
    nombre_plural = 'los puntos de venta'
    archivo_plantilla = 'plantilla-puntos-venta'
    nota_plantilla = (
        'Si el código ya existe, la fila actualiza ese punto de venta en vez de duplicarlo.'
    )
    columnas_excel = [
        Columna('id_punto_venta', ayuda='Código del punto de venta. Máximo 60 caracteres.',
                ejemplo='PDV-001'),
        Columna('nombre_pdv', ayuda='Máximo 100 caracteres.', ejemplo='Claro Centro Mayor'),
        Columna('regional', tipo='opcion', obligatoria=False, opciones=list(Regional.values),
                ejemplo=Regional.ZONA_NORTE.value),
        Columna('materiales', tipo='opcion', obligatoria=False, opciones=list(Materiales.values),
                ejemplo=Materiales.TODOS.value),
        Columna('asesor_pdv', tipo='si_no', obligatoria=False,
                ayuda='Sí si el punto tiene asesor, No si no tiene. Vacío: Sí.', ejemplo='Sí'),
    ]

    campos_clave = ('id_punto_venta',)

    def fila_a_payload(self, fila: dict) -> dict:
        payload = super().fila_a_payload(fila)
        # Vacío no es «no»: el punto nuevo queda con asesor y el que existe no cambia.
        if payload.get('asesor_pdv') is None:
            payload.pop('asesor_pdv', None)
        return payload

    def dependencias(self):
        return [
            ('ventas', Venta.objects.count()),
            ('registros de inventario', Inventario.objects.count()),
            ('metas', MetaComercial.objects.count()),
        ]

    def destroy(self, request, *args, **kwargs):
        punto = self.get_object()
        if punto.ventas.exists():
            return Response(
                {
                    'code': 'protected',
                    'message': (
                        f'«{punto.nombre_pdv}» tiene {punto.ventas.count()} venta(s) registradas. '
                        'Borra primero esas ventas si de verdad quieres eliminarlo.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)


class ProductoViewSet(BiTradeViewSet):
    modulo_edicion = 'productos'
    canal = CLARO
    queryset = Producto.objects.annotate(conteo_ventas=Count('ventas')).order_by('nombre_producto')
    serializer_class = ProductoClaroSerializer
    search_fields = ('id_producto', 'nombre_producto', 'marca__nombre')
    filterset_fields = ('marca',)
    nombre_plural = 'los productos'
    archivo_plantilla = 'plantilla-productos'
    nota_plantilla = (
        'Si el código ya existe, la fila actualiza ese producto en vez de duplicarlo. '
        'Los precios van en pesos, sin decimales ni puntos de miles.'
    )
    columnas_excel = [
        Columna('id_producto', ayuda='Código del producto. Máximo 60 caracteres.',
                ejemplo='SKU-1001'),
        Columna('nombre_producto', ayuda='Máximo 60 caracteres.', ejemplo='Samsung Galaxy A55'),
        Columna('marca', ayuda='Una marca de la lista de marcas. Da igual mayúsculas o tildes.',
                ejemplo='Samsung'),
        Columna('precio_venta_claro', tipo='entero', ayuda='Hasta 100.000.000.',
                ejemplo='1299900'),
        Columna('precio_venta_coltrade', tipo='entero',
                ayuda='Hasta 100.000.000. Con este precio se calculan los ingresos.',
                ejemplo='1189900'),
        Columna('puntaje', tipo='entero', obligatoria=False,
                ayuda='Opcional. Se usa para la meta de puntos.', ejemplo='90'),
        Columna('cuenta_ventas', tipo='si_no', obligatoria=False,
                ayuda='Sí si sus ventas entran al importar, No si se omiten. Vacío: Sí. '
                      'Lo ya cargado no cambia.', ejemplo='Sí'),
    ]

    campos_clave = ('id_producto',)

    def fila_a_payload(self, fila: dict) -> dict:
        payload = super().fila_a_payload(fila)
        # Vacío no es «no»: el producto nuevo cuenta ventas y el que existe no cambia.
        if payload.get('cuenta_ventas') is None:
            payload.pop('cuenta_ventas', None)
        return payload

    def get_queryset(self):
        # En cada consulta y no en el atributo de clase: «hoy» cambia.
        precios = self.canal.precio.objects.filter(id_producto=OuterRef('pk'))
        consulta = super().get_queryset().annotate(
            precio_hoy=precio_vigente(self.canal, timezone.localdate(), 'precio_venta_coltrade'),
            conteo_precios=Coalesce(
                Subquery(
                    precios.values('id_producto').annotate(n=Count('pk')).values('n')[:1]
                ),
                Value(0),
            ),
        )
        if self.canal is CLARO:
            # Los del plan Belkin entran siempre: el listado lo dice sin preguntar fila por fila.
            consulta = consulta.annotate(
                del_plan_belkin=Exists(ProductoBelkin.objects.filter(id_producto=OuterRef('pk')))
            )
        return consulta

    def dependencias(self):
        return [
            ('ventas', Venta.objects.count()),
            ('registros de inventario', Inventario.objects.count()),
            ('metas', MetaComercial.objects.count()),
        ]

    def destroy(self, request, *args, **kwargs):
        producto = self.get_object()
        if producto.ventas.exists():
            return Response(
                {
                    'code': 'protected',
                    'message': (
                        f'«{producto.nombre_producto}» tiene {producto.ventas.count()} venta(s) '
                        'registradas. Borra primero esas ventas si de verdad quieres eliminarlo.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)


class VentaViewSet(BiTradeViewSet):
    modulo_edicion = 'ventas'
    canal = CLARO
    queryset = Venta.objects.select_related('id_producto', 'id_punto_venta').order_by(
        '-fecha_venta', '-id_venta'
    )
    serializer_class = VentaSerializer
    pagination_class = PaginacionListado
    search_fields = (
        'id_producto__id_producto',
        'id_producto__nombre_producto',
        'id_producto__marca__nombre',
        'id_punto_venta__id_punto_venta',
        'id_punto_venta__nombre_pdv',
    )
    filterset_class = VentaFilter
    ordering_fields = ('fecha_venta', 'cantidad_vendida', 'total_linea', *ORDEN_PRODUCTO_Y_PUNTO)
    nombre_plural = 'las ventas'
    archivo_plantilla = 'plantilla-ventas'
    archivo_exportacion = 'ventas'
    #: Los canales sin puntos lo apagan: ni suman puntos ni los exportan.
    con_puntos = True
    columnas_exportacion = [
        ColumnaExport('Fecha', 'fecha_venta', 'fecha'),
        ColumnaExport('Código producto', 'id_producto'),
        ColumnaExport('Producto', 'id_producto__nombre_producto'),
        ColumnaExport('Marca', 'id_producto__marca'),
        ColumnaExport('Código punto de venta', 'id_punto_venta'),
        ColumnaExport('Punto de venta', 'id_punto_venta__nombre_pdv'),
        ColumnaExport('Regional', 'id_punto_venta__regional'),
        ColumnaExport('Cantidad vendida', 'cantidad_vendida', 'entero'),
        ColumnaExport('Precio Coltrade', 'precio_dia', 'dinero'),
        ColumnaExport('Total', 'total', 'dinero'),
    ]

    def get_queryset(self):
        # El precio del día de cada venta, para la tabla, el total y el archivo.
        # `total_linea` es para ordenar la tabla por el total: el de la fila
        # sale de la propiedad del modelo, y el del resumen, de `anotaciones`.
        return (
            super()
            .get_queryset()
            .annotate(precio_dia=precio_de_venta(self.canal))
            .annotate(total_linea=F('cantidad_vendida') * F('precio_dia'))
        )

    def anotaciones(self):
        # El sufijo `_linea` evita que un alias del aggregate se llame igual
        # que su anotación: Django lo resolvería contra sí mismo y devolvería
        # cero sin avisar.
        anotaciones = {
            'total': F('cantidad_vendida') * F('precio_dia'),
        }
        if self.con_puntos:
            anotaciones['puntos_linea'] = F('cantidad_vendida') * Coalesce(
                'id_producto__puntaje', Value(0)
            )
        return anotaciones

    def agregados(self):
        agregados = {
            'unidades': Coalesce(Sum('cantidad_vendida'), Value(0)),
            'ingresos': Coalesce(Sum('total', output_field=IntegerField()), Value(0)),
            'productos': Count('id_producto', distinct=True),
            'puntos_venta': Count('id_punto_venta', distinct=True),
        }
        if self.con_puntos:
            agregados['puntos'] = Coalesce(
                Sum('puntos_linea', output_field=IntegerField()), Value(0)
            )
        return agregados
    nota_base = (
        'Cada fila es una venta nueva: una venta no tiene código propio, así que volver a '
        'subir el mismo archivo duplica los registros. El producto y el punto de venta '
        'deben existir antes de importar.'
    )

    @property
    def solo_con_meta(self) -> bool:
        """Claro solo carga ventas de productos con meta (ver `VentasConMeta`)."""
        return self.canal.solo_con_meta

    @property
    def nota_plantilla(self) -> str:
        if self.canal is CLARO:
            return (
                f'{self.nota_base} Solo entran las ventas de los productos con «Cuenta ventas» '
                'activo y las de los productos del plan Recomiéndame Belkin; las demás se omiten.'
            )
        if not self.solo_con_meta:
            return self.nota_base
        # El plan Belkin es solo de Claro: en Tmk no hay excepción.
        belkin = (
            ', y las de los productos del plan Recomiéndame Belkin' if self.canal is CLARO else ''
        )
        return (
            f'{self.nota_base} Solo entran las ventas de un producto con meta ese mes en '
            f'ese punto de venta{belkin}; las demás se omiten. Sube primero las metas del mes.'
        )

    def _importar_filas(self, filas: list[dict], errores: list[dict]) -> tuple[int, int]:
        self.omitidas_sin_meta = 0
        self.omitidas_no_cuentan = 0
        cuentan = ProductosQueCuentan(self.canal)
        if cuentan.filtra:
            admitidas = [
                fila
                for fila in filas
                if cuentan.admite(str(self.fila_a_payload(fila).get('id_producto') or '').strip())
            ]
            self.omitidas_no_cuentan = len(filas) - len(admitidas)
            if not admitidas:
                return 0, 0
            filas = admitidas
        if self.solo_con_meta:
            payloads = [self.fila_a_payload(fila) for fila in filas]
            filtro = VentasConMeta(
                {
                    (p['fecha_venta'].year, p['fecha_venta'].month)
                    for p in payloads
                    if isinstance(p.get('fecha_venta'), date)
                },
                self.canal,
            )
            admitidas = [
                fila
                for fila, p in zip(filas, payloads, strict=True)
                if isinstance(p.get('fecha_venta'), date)
                and filtro.admite(
                    str(p.get('id_producto') or '').strip(),
                    str(p.get('id_punto_venta') or '').strip(),
                    p['fecha_venta'],
                )
            ]
            self.omitidas_sin_meta = len(filas) - len(admitidas)
            if not admitidas:
                return 0, 0
            filas = admitidas
        return super()._importar_filas(filas, errores)

    def avisos_de_importacion(self) -> list[str]:
        avisos = []
        if getattr(self, 'omitidas_no_cuentan', 0):
            avisos.append(aviso_no_cuentan(self.omitidas_no_cuentan))
        if getattr(self, 'omitidas_sin_meta', 0):
            avisos.append(aviso_sin_meta(self.omitidas_sin_meta))
        return avisos
    columnas_excel = [
        Columna('id_producto', ayuda='Código de un producto que ya exista.', ejemplo='SKU-1001'),
        Columna('id_punto_venta', ayuda='Código de un punto de venta que ya exista.',
                ejemplo='PDV-001'),
        Columna('fecha_venta', tipo='fecha', ayuda='Formato AAAA-MM-DD.', ejemplo='2026-03-15'),
        Columna('cantidad_vendida', tipo='entero', ayuda='Unidades vendidas. Mínimo 1.',
                ejemplo='3'),
    ]


class InventarioViewSet(BiTradeViewSet):
    modulo_edicion = 'inventario'
    canal = CLARO
    queryset = Inventario.objects.select_related('id_producto', 'id_punto_venta').order_by(
        'id_punto_venta__nombre_pdv', 'id_producto__nombre_producto'
    )
    serializer_class = InventarioSerializer
    pagination_class = PaginacionListado
    search_fields = (
        'id_producto__id_producto',
        'id_producto__nombre_producto',
        'id_producto__marca__nombre',
        'id_punto_venta__id_punto_venta',
        'id_punto_venta__nombre_pdv',
    )
    filterset_class = InventarioFilter
    ordering_fields = ('cantidad_inventario', *ORDEN_PRODUCTO_Y_PUNTO)
    nombre_plural = 'los registros de inventario'
    archivo_plantilla = 'plantilla-inventario'
    archivo_exportacion = 'inventario'
    columnas_exportacion = [
        ColumnaExport('Código producto', 'id_producto'),
        ColumnaExport('Producto', 'id_producto__nombre_producto'),
        ColumnaExport('Marca', 'id_producto__marca'),
        ColumnaExport('Código punto de venta', 'id_punto_venta'),
        ColumnaExport('Punto de venta', 'id_punto_venta__nombre_pdv'),
        ColumnaExport('Regional', 'id_punto_venta__regional'),
        ColumnaExport('Cantidad en inventario', 'cantidad_inventario', 'entero'),
        ColumnaExport('Precio Coltrade', 'precio_hoy', 'dinero'),
        ColumnaExport('Valorizado', 'valorizado', 'dinero'),
    ]

    def get_queryset(self):
        # El stock es de hoy, así que se valoriza al precio de hoy.
        return super().get_queryset().annotate(precio_hoy=precio_de_hoy(self.canal))

    def anotaciones(self):
        return {'valorizado': F('cantidad_inventario') * F('precio_hoy')}

    def agregados(self):
        return {
            'unidades': Coalesce(Sum('cantidad_inventario'), Value(0)),
            'valorizado_total': Coalesce(
                Sum('valorizado', output_field=IntegerField()), Value(0)
            ),
            'agotados': Count('pk', filter=Q(cantidad_inventario=0)),
            'productos': Count('id_producto', distinct=True),
            'puntos_venta': Count('id_punto_venta', distinct=True),
        }
    nota_plantilla = (
        'Hay un solo registro por producto y punto de venta: si ya existe, la fila '
        'actualiza la cantidad en vez de duplicarla.'
    )
    columnas_excel = [
        Columna('id_producto', ayuda='Código de un producto que ya exista.', ejemplo='SKU-1001'),
        Columna('id_punto_venta', ayuda='Código de un punto de venta que ya exista.',
                ejemplo='PDV-001'),
        Columna('cantidad_inventario', tipo='entero', ayuda='Existencias actuales. Cero = agotado.',
                ejemplo='24'),
    ]

    campos_clave = ('id_producto', 'id_punto_venta')


class MetaViewSet(BiTradeViewSet):
    modulo_edicion = 'metas'
    canal = CLARO
    queryset = MetaComercial.objects.select_related('id_producto', 'id_punto_venta').order_by(
        'id_punto_venta__nombre_pdv', 'id_producto__nombre_producto'
    )
    serializer_class = MetaSerializer
    pagination_class = PaginacionListado
    search_fields = (
        'id_producto__id_producto',
        'id_producto__nombre_producto',
        'id_producto__marca__nombre',
        'id_punto_venta__id_punto_venta',
        'id_punto_venta__nombre_pdv',
    )
    filterset_class = MetaFilter
    ordering_fields = (
        'fecha_meta',
        'meta_cantidad',
        'dinero_meta',
        'puntos_meta',
        *ORDEN_PRODUCTO_Y_PUNTO,
    )
    nombre_plural = 'las metas'
    archivo_plantilla = 'plantilla-metas'
    archivo_exportacion = 'metas'
    #: Los canales sin puntos lo apagan: ni suman puntos ni los exportan.
    con_puntos = True
    columnas_exportacion = [
        ColumnaExport('Periodo', 'fecha_meta', 'fecha'),
        ColumnaExport('Código producto', 'id_producto'),
        ColumnaExport('Producto', 'id_producto__nombre_producto'),
        ColumnaExport('Marca', 'id_producto__marca'),
        ColumnaExport('Código punto de venta', 'id_punto_venta'),
        ColumnaExport('Punto de venta', 'id_punto_venta__nombre_pdv'),
        ColumnaExport('Regional', 'id_punto_venta__regional'),
        ColumnaExport('Meta unidades', 'meta_cantidad', 'entero'),
        ColumnaExport('Precio Coltrade', 'precio_mes', 'dinero'),
        ColumnaExport('Meta dinero', 'dinero_meta', 'dinero'),
        ColumnaExport('Meta puntos', 'puntos_meta', 'entero'),
    ]

    def get_queryset(self):
        # En cada consulta: los meses partidos salen de los precios de hoy, y
        # en un atributo de clase quedarían congelados desde que arrancó el
        # servidor.
        return super().get_queryset().annotate(
            **anotaciones_meta(self.canal, self.con_puntos)
        )

    def perform_update(self, serializer):
        super().perform_update(serializer)
        # El precio anotado era el de la meta antes del cambio (otro mes, otros
        # pesos fijados): la respuesta lo vuelve a calcular.
        serializer.instance.__dict__.pop('precio_mes', None)

    def agregados(self):
        agregados = {
            'meta_cantidad': Coalesce(Sum('meta_cantidad'), Value(0)),
            'meta_dinero': Coalesce(Sum('dinero_meta', output_field=IntegerField()), Value(0)),
            'productos': Count('id_producto', distinct=True),
            'puntos_venta': Count('id_punto_venta', distinct=True),
        }
        if self.con_puntos:
            agregados['meta_puntos'] = Coalesce(
                Sum('puntos_meta', output_field=IntegerField()), Value(0)
            )
        return agregados
    nota_plantilla = (
        'La meta se identifica por producto, punto de venta y fecha: si esa combinación '
        'ya existe la fila la actualiza, y si cambias la fecha se carga la meta de otro '
        'periodo sin pisar la anterior. Solo se carga la meta en unidades: el dinero y '
        'los puntos se calculan con el precio y el puntaje del producto.'
    )
    columnas_excel = [
        Columna('id_producto', ayuda='Código de un producto que ya exista.', ejemplo='SKU-1001'),
        Columna('id_punto_venta', ayuda='Código de un punto de venta que ya exista.',
                ejemplo='PDV-001'),
        Columna('fecha_meta', tipo='fecha',
                ayuda='Periodo de la meta, formato AAAA-MM-DD.', ejemplo='2026-03-01'),
        Columna('meta_cantidad', tipo='entero', ayuda='Unidades objetivo.', ejemplo='25'),

    ]

    campos_clave = ('id_producto', 'id_punto_venta', 'fecha_meta')


def opciones_de(canal: Canal) -> dict:
    """Catálogos para los formularios y los filtros de un canal."""
    marcas = list(
        canal.producto.objects.exclude(marca__isnull=True).exclude(marca='')
        .values_list('marca', flat=True)
        .distinct()
        .order_by('marca')
    )
    return {**canal.opciones, 'marcas': marcas}


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def opciones(request):
    """Catálogos para los formularios y los filtros."""
    return Response(opciones_de(CLARO))


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def dashboard(request):
    """
    El tablero de BI Claro punto de venta.

    Todo se calcula con agregaciones en la base, no trayendo las ventas a
    Python: la tabla de ventas es la que va a crecer.
    """
    ventas = Venta.objects.select_related('id_producto', 'id_punto_venta')

    regional = (request.query_params.get('regional') or '').strip()
    marca = (request.query_params.get('marca') or '').strip()
    if regional:
        ventas = ventas.filter(id_punto_venta__regional=regional)
    if marca:
        ventas = ventas.filter(id_producto__marca=marca)

    # Ingreso de cada línea: unidades × precio Coltrade de su día.
    ingreso = F('cantidad_vendida') * precio_de_venta(CLARO)
    con_ingreso = ventas.annotate(ingreso=ingreso)

    totales = con_ingreso.aggregate(
        unidades=Sum('cantidad_vendida'),
        ingresos=Sum('ingreso', output_field=IntegerField()),
        operaciones=Count('id_venta'),
    )
    unidades = totales['unidades'] or 0
    ingresos = totales['ingresos'] or 0

    def agrupar(campo: str, etiqueta: str, limite: int | None = None):
        filas = (
            con_ingreso.values(campo)
            .annotate(
                unidades=Sum('cantidad_vendida'),
                ingresos=Sum('ingreso', output_field=IntegerField()),
                operaciones=Count('id_venta'),
            )
            .order_by('-ingresos')
        )
        if limite:
            filas = filas[:limite]
        return [
            {
                'key': fila[campo] or 'Sin dato',
                'label': fila[campo] or 'Sin dato',
                'unidades': fila['unidades'] or 0,
                'ingresos': fila['ingresos'] or 0,
                'operaciones': fila['operaciones'],
                'participacion': round((fila['ingresos'] or 0) * 100.0 / ingresos, 1)
                if ingresos
                else 0.0,
            }
            for fila in filas
        ]

    evolucion = [
        {
            'mes': fila['mes'].isoformat() if fila['mes'] else None,
            'unidades': fila['unidades'] or 0,
            'ingresos': fila['ingresos'] or 0,
        }
        for fila in con_ingreso.annotate(mes=TruncMonth('fecha_venta'))
        .values('mes')
        .annotate(
            unidades=Sum('cantidad_vendida'),
            ingresos=Sum('ingreso', output_field=IntegerField()),
        )
        .order_by('mes')
    ]

    return Response(
        {
            'filtros': {'regional': regional, 'marca': marca},
            'totales': {
                'unidades': unidades,
                'ingresos': ingresos,
                'operaciones': totales['operaciones'],
                'ticket_promedio': round(ingresos / totales['operaciones'])
                if totales['operaciones']
                else 0,
                'puntos_venta': PuntoVenta.objects.count(),
                'productos': Producto.objects.count(),
            },
            'por_regional': agrupar('id_punto_venta__regional', 'regional'),
            'por_marca': agrupar('id_producto__marca', 'marca'),
            'top_productos': agrupar('id_producto__nombre_producto', 'producto', limite=8),
            'top_puntos_venta': agrupar('id_punto_venta__nombre_pdv', 'punto de venta', limite=8),
            'evolucion': evolucion,
            'materiales': agrupar('id_punto_venta__materiales', 'materiales'),
        }
    )


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def portada(request):
    """
    Las tres cifras de la tarjeta de Claro en la portada de BI Trade.

    Antes las sacaba de `dashboard`, que recorre todo el histórico de ventas
    con su precio fila por fila y arma siete cortes: nueve consultas pesadas
    para tres conteos. Contar no necesita precio ni cortes.
    """
    return Response(
        {
            'puntos_venta': PuntoVenta.objects.count(),
            'productos': Producto.objects.count(),
            'operaciones': Venta.objects.count(),
        }
    )


def _fecha(valor: str | None):
    """Lee un `?desde=AAAA-MM-DD` de la query string; None si no se entiende."""
    if not valor:
        return None
    try:
        return datetime.strptime(valor.strip(), '%Y-%m-%d').date()
    except ValueError:
        return None


def _porcentaje(real: int, meta: int) -> float:
    """Cumplimiento en %, sin dividir por cero cuando no hay meta cargada."""
    return round(real * 100.0 / meta, 1) if meta else 0.0


def _sin_puntos(datos):
    """
    La respuesta sin las medidas en puntos (`real_puntos`, `meta_puntos`…).

    Es para los canales que no miden en puntos: sus productos no tienen
    puntaje, así que esas llaves no deben salir.
    """
    if isinstance(datos, dict):
        return {
            clave: _sin_puntos(valor)
            for clave, valor in datos.items()
            if not clave.endswith('_puntos')
        }
    if isinstance(datos, list):
        return [_sin_puntos(valor) for valor in datos]
    return datos


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def cumplimiento(request):
    """
    Qué tanto de la meta se cumplió, y con cuánto inventario se cuenta.

    Cada medida se compara contra su propia meta:
      · unidades → meta_cantidad
      · dinero   → meta_dinero  (unidades x precio Coltrade)
      · puntos   → meta_puntos  (unidades x puntaje del producto)

    El inventario no tiene meta: se reporta como stock disponible y como
    cobertura sobre lo que ya se vendió.
    """
    ventas = Venta.objects.all()
    metas = MetaComercial.objects.annotate(**anotaciones_meta(CLARO))
    inventarios = Inventario.objects.all()

    regional = (request.query_params.get('regional') or '').strip()
    marca = (request.query_params.get('marca') or '').strip()
    desde = _fecha(request.query_params.get('desde'))
    hasta = _fecha(request.query_params.get('hasta'))

    if regional:
        ventas = ventas.filter(id_punto_venta__regional=regional)
        metas = metas.filter(id_punto_venta__regional=regional)
        inventarios = inventarios.filter(id_punto_venta__regional=regional)
    if marca:
        ventas = ventas.filter(id_producto__marca=marca)
        metas = metas.filter(id_producto__marca=marca)
        inventarios = inventarios.filter(id_producto__marca=marca)

    # El periodo recorta cada lado por su propia fecha: las ventas por la fecha
    # en que ocurrieron y las metas por la fecha del periodo que representan.
    # El inventario es stock de hoy, así que no se filtra por fecha.
    if desde:
        ventas = ventas.filter(fecha_venta__gte=desde)
        metas = metas.filter(fecha_meta__gte=desde)
    if hasta:
        ventas = ventas.filter(fecha_venta__lte=hasta)
        metas = metas.filter(fecha_meta__lte=hasta)

    # El puntaje es nulable: sin Coalesce, un producto sin puntaje anularía
    # toda la suma de puntos.
    puntaje = Coalesce('id_producto__puntaje', Value(0))
    # Las anotaciones por línea NO pueden llamarse igual que los alias del
    # aggregate: Django resuelve el alias contra sí mismo y devuelve 0 sin
    # avisar. De ahí el sufijo.
    reales = ventas.annotate(
        dinero_linea=F('cantidad_vendida') * precio_de_venta(CLARO),
        puntos_linea=F('cantidad_vendida') * puntaje,
    )

    real = reales.aggregate(
        cantidad=Coalesce(Sum('cantidad_vendida'), Value(0)),
        dinero=Coalesce(Sum('dinero_linea', output_field=IntegerField()), Value(0)),
        puntos=Coalesce(Sum('puntos_linea', output_field=IntegerField()), Value(0)),
    )
    objetivo = metas.aggregate(
        cantidad=Coalesce(Sum('meta_cantidad'), Value(0)),
        dinero=Coalesce(Sum('dinero_meta', output_field=IntegerField()), Value(0)),
        puntos=Coalesce(Sum('puntos_meta', output_field=IntegerField()), Value(0)),
    )
    stock = inventarios.aggregate(
        unidades=Coalesce(Sum('cantidad_inventario'), Value(0)),
        registros=Count('id_inventario'),
    )

    def agrupar(campo: str, limite: int | None = None):
        """Cruza ventas, metas e inventario por una misma dimensión."""
        reales_por = {
            fila[campo]: fila
            for fila in reales.values(campo).annotate(
                cantidad=Coalesce(Sum('cantidad_vendida'), Value(0)),
                dinero=Coalesce(Sum('dinero_linea', output_field=IntegerField()), Value(0)),
                puntos=Coalesce(Sum('puntos_linea', output_field=IntegerField()), Value(0)),
            )
        }
        metas_por = {
            fila[campo]: fila
            for fila in metas.values(campo).annotate(
                cantidad=Coalesce(Sum('meta_cantidad'), Value(0)),
                dinero=Coalesce(Sum('dinero_meta', output_field=IntegerField()), Value(0)),
                puntos=Coalesce(Sum('puntos_meta', output_field=IntegerField()), Value(0)),
            )
        }
        stock_por = {
            fila[campo]: fila['unidades']
            for fila in inventarios.values(campo).annotate(
                unidades=Coalesce(Sum('cantidad_inventario'), Value(0))
            )
        }

        filas = []
        for clave in set(reales_por) | set(metas_por) | set(stock_por):
            r = reales_por.get(clave, {})
            m = metas_por.get(clave, {})
            filas.append(
                {
                    'key': clave or 'Sin dato',
                    'label': clave or 'Sin dato',
                    'real_cantidad': r.get('cantidad', 0),
                    'real_dinero': r.get('dinero', 0),
                    'real_puntos': r.get('puntos', 0),
                    'meta_cantidad': m.get('cantidad', 0),
                    'meta_dinero': m.get('dinero', 0),
                    'meta_puntos': m.get('puntos', 0),
                    'cumplimiento_cantidad': _porcentaje(
                        r.get('cantidad', 0), m.get('cantidad', 0)
                    ),
                    'cumplimiento_dinero': _porcentaje(r.get('dinero', 0), m.get('dinero', 0)),
                    'cumplimiento_puntos': _porcentaje(r.get('puntos', 0), m.get('puntos', 0)),
                    'inventario': stock_por.get(clave, 0),
                }
            )
        filas.sort(key=lambda f: f['cumplimiento_dinero'], reverse=True)
        return filas[:limite] if limite else filas

    return Response(
        {
            'filtros': {
                'regional': regional,
                'marca': marca,
                'desde': desde.isoformat() if desde else '',
                'hasta': hasta.isoformat() if hasta else '',
            },
            'totales': {
                'real_cantidad': real['cantidad'],
                'real_dinero': real['dinero'],
                'real_puntos': real['puntos'],
                'meta_cantidad': objetivo['cantidad'],
                'meta_dinero': objetivo['dinero'],
                'meta_puntos': objetivo['puntos'],
                'cumplimiento_cantidad': _porcentaje(real['cantidad'], objetivo['cantidad']),
                'cumplimiento_dinero': _porcentaje(real['dinero'], objetivo['dinero']),
                'cumplimiento_puntos': _porcentaje(real['puntos'], objetivo['puntos']),
                'inventario_unidades': stock['unidades'],
                'inventario_registros': stock['registros'],
                # Cuántas veces alcanza el stock para repetir lo ya vendido.
                'cobertura': round(stock['unidades'] / real['cantidad'], 2)
                if real['cantidad']
                else 0.0,
            },
            'por_punto_venta': agrupar('id_punto_venta__nombre_pdv'),
            'por_marca': agrupar('id_producto__marca'),
            'por_producto': agrupar('id_producto__nombre_producto', limite=10),
        }
    )


def _mes_pedido(request) -> tuple[int, int]:
    """
    El mes del tablero: `?anio=2026&mes=3`, o el mes en curso.

    Se piden año y mes por separado, y no un rango de fechas, porque la meta
    es mensual: un corte de «15 de marzo a 20 de abril» no tendría meta
    contra la cual medirse.
    """
    hoy = timezone.localdate()
    try:
        anio = int(request.query_params.get('anio') or hoy.year)
        mes = int(request.query_params.get('mes') or hoy.month)
    except ValueError:
        return hoy.year, hoy.month
    if not 1 <= mes <= 12 or not 2000 <= anio <= 2100:
        return hoy.year, hoy.month
    return anio, mes


def _calcular_avance(
    request,
    canal: Canal = CLARO,
    punto_fijo: str | None = None,
    detalle: bool = False,
    regional_fija: str | None = None,
) -> dict:
    """
    Avance del mes: la venta de cada día contra la meta diaria.

    La meta se carga con fecha, pero esa fecha solo dice de qué mes es: tres
    metas con 01/03, 14/03 y 15/03 son, todas, meta de marzo. Así que aquí se
    suma la meta de todo el mes y se reparte en partes iguales entre los días
    hábiles —de lunes a sábado, sin domingos ni festivos—, y esa cuota diaria
    es la línea contra la que se mide cada día.

    Va aparte de la vista porque el mismo cálculo alimenta el JSON del tablero
    y el .xlsx que se descarga: si se duplicara, el archivo y la pantalla
    podrían dejar de coincidir.

    `canal` dice de qué tablas sale todo —Claro u Homecenter—: el cálculo es
    uno solo para los dos.

    `punto_fijo` y `regional_fija` los usan los detalles de un punto y de una
    regional, y `detalle` agrega el corte por marca y por producto, que el
    tablero general no necesita.
    """
    anio, mes = _mes_pedido(request)
    regional = regional_fija or (request.query_params.get('regional') or '').strip()
    marca = (request.query_params.get('marca') or '').strip()
    punto = punto_fijo or (request.query_params.get('id_punto_venta') or '').strip()

    ventas = solo_lo_que_tiene_meta(
        canal.venta.objects.filter(fecha_venta__year=anio, fecha_venta__month=mes),
        canal,
        anio,
        mes,
    )
    # La meta entra por el mes de su fecha, no por el día: el día que traiga
    # el registro es irrelevante.
    metas = canal.meta.objects.filter(
        fecha_meta__year=anio, fecha_meta__month=mes
    ).annotate(**anotaciones_meta(canal, canal.con_puntos))
    inventarios = solo_lo_que_tiene_meta(canal.inventario.objects.all(), canal, anio, mes)

    if regional:
        ventas = ventas.filter(id_punto_venta__regional=regional)
        metas = metas.filter(id_punto_venta__regional=regional)
        inventarios = inventarios.filter(id_punto_venta__regional=regional)
    if marca:
        ventas = ventas.filter(id_producto__marca=marca)
        inventarios = inventarios.filter(id_producto__marca=marca)
        # La meta de una tienda (HC) no es de ninguna marca: se queda entera.
        if not canal.meta_por_punto:
            metas = metas.filter(id_producto__marca=marca)

    # El punto de venta recorta los tres lados, igual que la regional: lo
    # vendido, la meta y el stock de ese punto.
    if punto:
        ventas = ventas.filter(id_punto_venta=punto)
        metas = metas.filter(id_punto_venta=punto)
        inventarios = inventarios.filter(id_punto_venta=punto)

    ventas = ventas.annotate(
        dinero_linea=F('cantidad_vendida') * precio_de_venta(canal)
    )
    # El stock vale lo que valdría venderlo hoy: unidades por el precio Coltrade de hoy.
    inventarios = inventarios.annotate(
        valor_linea=F('cantidad_inventario') * precio_de_hoy(canal)
    )

    dias = dias_del_mes(anio, mes)
    habiles = set(dias_habiles(anio, mes))
    festivos_mes = [dia for dia in dias if dia in festivos(anio) and dia.weekday() != 6]

    # Una consulta por lado —venta, meta y stock—, agrupada al detalle más fino
    # que se usa: de ahí salen en Python los totales, el día por día y cada
    # corte (regional, punto, marca, producto). Antes eran tres consultas por
    # corte; así son tres en total, sin importar cuántos cortes se pidan, y
    # las sumas son las mismas porque se suman las mismas filas.
    filas_venta = list(
        ventas.values('fecha_venta', 'id_punto_venta', 'id_producto').annotate(
            dinero=Coalesce(Sum('dinero_linea', output_field=IntegerField()), Value(0)),
            cantidad=Coalesce(Sum('cantidad_vendida'), Value(0)),
        )
    )
    # La meta de una tienda (HC) no es de ningún producto.
    campos_meta = (
        ('id_punto_venta',) if canal.meta_por_punto else ('id_punto_venta', 'id_producto')
    )
    filas_meta = list(
        metas.values(*campos_meta).annotate(
            dinero=Coalesce(Sum('dinero_meta', output_field=IntegerField()), Value(0)),
            unidades=Coalesce(Sum('unidades_meta'), Value(0)),
        )
    )
    filas_stock = list(
        inventarios.values('id_punto_venta', 'id_producto').annotate(
            unidades=Coalesce(Sum('cantidad_inventario'), Value(0)),
            valor=Coalesce(Sum('valor_linea', output_field=IntegerField()), Value(0)),
        )
    )

    objetivo = {
        'dinero': sum(fila['dinero'] for fila in filas_meta),
        'cantidad': sum(fila['unidades'] for fila in filas_meta),
    }
    # Se reparte en partes iguales: la fuente no trae meta por día, así que
    # cualquier otro reparto sería inventado.
    meta_diaria = round(objetivo['dinero'] / len(habiles)) if habiles else 0

    por_dia: dict = {}
    for fila in filas_venta:
        dia = por_dia.setdefault(fila['fecha_venta'], {'dinero': 0, 'cantidad': 0})
        dia['dinero'] += fila['dinero']
        dia['cantidad'] += fila['cantidad']

    serie = []
    acumulado = 0
    for indice, dia in enumerate(dias, start=1):
        fila = por_dia.get(dia, {})
        vendido = fila.get('dinero', 0)
        acumulado += vendido
        serie.append(
            {
                'dia': dia.day,
                'fecha': dia.isoformat(),
                'habil': dia in habiles,
                'meta_diaria': meta_diaria,
                'ventas': vendido,
                'cantidad': fila.get('cantidad', 0),
                'cumplimiento': _porcentaje(vendido, meta_diaria),
                # El acumulado deja ver si el mes va al día aunque un día
                # suelto se haya quedado corto.
                'ventas_acumuladas': acumulado,
                'meta_acumulada': meta_diaria * indice,
            }
        )

    real = {
        'dinero': sum(fila['dinero'] for fila in filas_venta),
        'cantidad': sum(fila['cantidad'] for fila in filas_venta),
    }
    stock = {
        'unidades': sum(fila['unidades'] for fila in filas_stock),
        'valor': sum(fila['valor'] for fila in filas_stock),
    }

    # Los puntos y (en el detalle) los productos, una vez: de ahí sale la
    # regional de cada punto, la marca de cada producto y sus nombres.
    puntos = {
        fila['id_punto_venta']: fila
        for fila in canal.punto.objects.values('id_punto_venta', 'nombre_pdv', 'regional')
    }
    # Solo los productos que aparecen en lo vendido, la meta o el stock.
    con_producto = {
        fila['id_producto'] for fila in (*filas_venta, *filas_meta, *filas_stock)
        if 'id_producto' in fila
    }
    productos = (
        {
            fila['id_producto']: fila
            for fila in canal.producto.objects.filter(pk__in=con_producto).values(
                'id_producto', 'nombre_producto', 'marca'
            )
        }
        if detalle
        else {}
    )

    def regional_de(fila):
        return (puntos.get(fila['id_punto_venta']) or {}).get('regional')

    def punto_de(fila):
        return fila['id_punto_venta']

    def marca_de(fila):
        return (productos.get(fila['id_producto']) or {}).get('marca')

    def producto_de(fila):
        return fila['id_producto']

    def sumar(filas, clave_de, campos) -> dict:
        total: dict = {}
        for fila in filas:
            destino = total.setdefault(clave_de(fila), dict.fromkeys(campos, 0))
            for campo in campos:
                destino[campo] += fila[campo]
        return total

    def agrupar(clave_de, etiquetas: dict | None = None, por_producto: bool = False):
        """
        Meta mensual, venta e inventario cruzados por una misma dimensión.

        `cumplimiento_alcanzable` es hasta dónde llegaría el cumplimiento si se
        vendiera todo el stock: lo vendido más el inventario valorizado, contra
        la meta. En Claro el stock ya es solo el de productos con meta.

        Con `etiquetas`, la clave es el código (el del punto o el producto) y
        lo que se muestra es su nombre: así se puede enlazar a su detalle.

        `por_producto` es un corte de producto o marca: la meta de una tienda
        (HC) no se reparte por ninguno de los dos.
        """
        reales_por = sumar(filas_venta, clave_de, ('dinero', 'cantidad'))
        metas_por = (
            {}
            if por_producto and canal.meta_por_punto
            else sumar(filas_meta, clave_de, ('dinero', 'unidades'))
        )
        stock_por = sumar(filas_stock, clave_de, ('unidades', 'valor'))

        filas = []
        for clave in set(reales_por) | set(metas_por) | set(stock_por):
            r = reales_por.get(clave, {})
            s = stock_por.get(clave, {})
            meta_fila = metas_por.get(clave, {}).get('dinero', 0)
            etiqueta = (etiquetas or {}).get(clave) or clave
            filas.append(
                {
                    'key': clave or 'Sin dato',
                    'label': etiqueta or 'Sin dato',
                    'meta_mensual': meta_fila,
                    'meta_cantidad': metas_por.get(clave, {}).get('unidades', 0),
                    'importe': r.get('dinero', 0),
                    'cantidad': r.get('cantidad', 0),
                    'inventario': s.get('unidades', 0),
                    'inventario_valor': s.get('valor', 0),
                    'cumplimiento': _porcentaje(r.get('dinero', 0), meta_fila),
                    'cumplimiento_alcanzable': _porcentaje(
                        r.get('dinero', 0) + s.get('valor', 0), meta_fila
                    ),
                }
            )
        filas.sort(key=lambda f: f['cumplimiento'], reverse=True)
        return filas

    # El punto va por su código, con el nombre como etiqueta: la fila enlaza
    # al detalle del punto. Dos puntos con el mismo nombre ya no se suman.
    nombres_punto = {clave: fila['nombre_pdv'] for clave, fila in puntos.items()}
    extra = {}
    if detalle:
        por_producto = agrupar(
            producto_de,
            {clave: fila['nombre_producto'] for clave, fila in productos.items()},
            por_producto=True,
        )
        for fila in por_producto:
            fila['marca'] = (productos.get(fila['key']) or {}).get('marca') or ''
        extra = {
            'por_marca': agrupar(marca_de, por_producto=True),
            'por_producto': por_producto,
        }

    return {
        **extra,
        'periodo': {
            'anio': anio,
            'mes': mes,
            # `AAAA-MM`: el mismo formato que consume un <input type="month">.
            'valor': f'{anio:04d}-{mes:02d}',
            'dias_del_mes': len(dias),
            'dias_habiles': len(habiles),
            'domingos': sum(1 for dia in dias if dia.weekday() == 6),
            'festivos': [dia.isoformat() for dia in festivos_mes],
        },
        'filtros': {'regional': regional, 'marca': marca, 'id_punto_venta': punto},
        'totales': {
            'meta_dinero': objetivo['dinero'],
            'meta_cantidad': objetivo['cantidad'],
            'meta_diaria': meta_diaria,
            'ventas_dinero': real['dinero'],
            'ventas_cantidad': real['cantidad'],
            'cumplimiento': _porcentaje(real['dinero'], objetivo['dinero']),
            'inventario_unidades': stock['unidades'],
            'inventario_valor': stock['valor'],
            'cumplimiento_alcanzable': _porcentaje(
                real['dinero'] + stock['valor'], objetivo['dinero']
            ),
        },
        'serie': serie,
        'por_regional': agrupar(regional_de),
        'por_punto_venta': agrupar(punto_de, nombres_punto),
        'puntos_venta': puntos_del_tablero(canal, anio, mes),
    }


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def avance_mensual(request):
    """El avance del mes, para el tablero."""
    return Response(_calcular_avance(request))


#: Cuántas ventas del mes se listan en un detalle (las más nuevas).
VENTAS_EN_DETALLE = 500


def _ritmo_del_mes(datos: dict, todos_los_dias: bool) -> tuple[dict, list[dict]]:
    """
    Lo que le falta para cumplir y a qué ritmo va: lo comparten el detalle del
    punto y el de la regional. Devuelve `(ritmo, productos a reforzar)`.

    `todos_los_dias` cuenta el mes completo y no solo los hábiles: en una
    regional siempre hay algún punto abierto, así que no hay día de descanso.
    En un punto el asesor descansa el domingo y se cuentan los hábiles (lunes
    a sábado sin festivos). Hoy cuenta como día por venir mientras no tenga
    ventas cargadas.
    """
    totales, serie = datos['totales'], datos['serie']
    hoy = timezone.localdate()
    dias = [date.fromisoformat(dia['fecha']) for dia in serie if todos_los_dias or dia['habil']]
    vendido_hoy = any(dia['fecha'] == hoy.isoformat() and dia['ventas'] for dia in serie)
    corridos = [d for d in dias if d < hoy or (d == hoy and vendido_hoy)]
    restantes = [d for d in dias if d not in corridos and d >= hoy]

    vendido, vendido_unidades = totales['ventas_dinero'], totales['ventas_cantidad']
    meta, meta_unidades = totales['meta_dinero'], totales['meta_cantidad']
    falta = max(meta - vendido, 0)
    falta_unidades = max(meta_unidades - vendido_unidades, 0)
    promedio = round(vendido / len(corridos)) if corridos else 0
    promedio_unidades = round(vendido_unidades / len(corridos), 1) if corridos else 0
    necesario = -(-falta // len(restantes)) if restantes and falta else 0
    necesario_unidades = (
        -(-falta_unidades // len(restantes)) if restantes and falta_unidades else 0
    )
    proyectado = vendido + promedio * len(restantes)
    esperado = round(len(corridos) * 100 / len(dias), 1) if dias else 0.0
    corridos_set = set(corridos)

    # Por debajo de lo esperado a esta altura del mes, con meta: se refuerzan.
    a_reforzar = []
    for fila in datos['por_producto']:
        if not fila['meta_mensual'] or fila['cumplimiento'] >= esperado:
            continue
        faltan = max(fila['meta_cantidad'] - fila['cantidad'], 0)
        a_reforzar.append(
            {
                'key': fila['key'],
                'label': fila['label'],
                'marca': fila['marca'],
                'cumplimiento': fila['cumplimiento'],
                'meta_cantidad': fila['meta_cantidad'],
                'cantidad': fila['cantidad'],
                'faltan_unidades': faltan,
                'unidades_por_dia': round(faltan / len(restantes), 1) if restantes else faltan,
                'inventario': fila['inventario'],
                'sin_stock': fila['inventario'] == 0,
            }
        )
    a_reforzar.sort(key=lambda f: (f['cumplimiento'], -f['faltan_unidades']))

    ritmo = {
        'todos_los_dias': todos_los_dias,
        'habiles_totales': len(dias),
        'habiles_corridos': len(corridos),
        'habiles_restantes': len(restantes),
        'esperado': esperado,
        'promedio_diario': promedio,
        'promedio_diario_unidades': promedio_unidades,
        'falta': falta,
        'falta_unidades': falta_unidades,
        'necesario_diario': necesario,
        'necesario_diario_unidades': necesario_unidades,
        'proyectado': proyectado,
        'cumplimiento_proyectado': _porcentaje(proyectado, meta),
        # Días que ya pasaron sin ninguna venta cargada.
        'dias_sin_venta': sum(
            1
            for dia in serie
            if not dia['ventas'] and date.fromisoformat(dia['fecha']) in corridos_set
        ),
    }
    return ritmo, a_reforzar


def _ventas_del_detalle(canal: Canal, anio: int, mes: int, **filtro) -> list[dict]:
    """Las ventas del mes que cuentan, de la más nueva a la más vieja, con su punto."""
    ventas = (
        solo_lo_que_tiene_meta(
            canal.venta.objects.filter(fecha_venta__year=anio, fecha_venta__month=mes, **filtro),
            canal,
            anio,
            mes,
        )
        .annotate(importe=F('cantidad_vendida') * precio_de_venta(canal))
        .order_by('-fecha_venta', 'id_producto__nombre_producto')
        .values(
            'fecha_venta',
            'id_producto',
            'id_producto__nombre_producto',
            'id_producto__marca',
            'id_punto_venta',
            'id_punto_venta__nombre_pdv',
            'cantidad_vendida',
            'importe',
        )[:VENTAS_EN_DETALLE]
    )
    return [
        {
            'fecha': fila['fecha_venta'],
            'id_producto': fila['id_producto'],
            'producto': fila['id_producto__nombre_producto'],
            'marca': fila['id_producto__marca'] or '',
            'id_punto_venta': fila['id_punto_venta'],
            'punto': fila['id_punto_venta__nombre_pdv'],
            'cantidad': fila['cantidad_vendida'],
            'importe': fila['importe'] or 0,
        }
        for fila in ventas
    ]


def detalle_punto_de(request, canal: Canal = CLARO) -> Response:
    """
    Todo el mes de un punto de venta: `?id_punto_venta=…&anio=…&mes=…`.

    Es el mismo cálculo del tablero recortado a ese punto (día por día, meta,
    vendido, inventario), más el corte por marca y por producto, la lista de
    ventas y lo que le falta para cumplir (ver `_ritmo_del_mes`): cuenta los
    días hábiles, porque el asesor descansa el domingo.
    """
    id_punto = (request.query_params.get('id_punto_venta') or '').strip()
    punto = canal.punto.objects.filter(id_punto_venta=id_punto).first()
    if punto is None:
        return Response(
            {'code': 'not_found', 'message': 'Ese punto de venta no existe.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    datos = _calcular_avance(request, canal, punto_fijo=id_punto, detalle=True)
    ritmo, a_reforzar = _ritmo_del_mes(datos, todos_los_dias=False)
    anio, mes = datos['periodo']['anio'], datos['periodo']['mes']
    return Response(
        {
            **datos,
            'punto': {
                'id_punto_venta': punto.id_punto_venta,
                'nombre': punto.nombre_pdv,
                'regional': getattr(punto, 'regional', '') or '',
            },
            'ritmo': ritmo,
            'a_reforzar': a_reforzar,
            'ventas': _ventas_del_detalle(canal, anio, mes, id_punto_venta=id_punto),
        }
    )


def detalle_regional_de(request, canal: Canal = CLARO) -> Response:
    """
    Todo el mes de una regional: `?regional=…&anio=…&mes=…`.

    Lo mismo que el detalle de un punto, sumando todos los de la regional, más
    el avance de cada uno de sus puntos (que enlaza a su propio detalle). El
    ritmo cuenta todos los días del mes: en una regional siempre hay algún
    punto vendiendo, así que no aplica el día de descanso.
    """
    regional = (request.query_params.get('regional') or '').strip()
    puntos = canal.punto.objects.filter(regional=regional) if regional else None
    if not puntos or not puntos.exists():
        return Response(
            {'code': 'not_found', 'message': 'Esa regional no existe o no tiene puntos de venta.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    datos = _calcular_avance(request, canal, regional_fija=regional, detalle=True)
    ritmo, a_reforzar = _ritmo_del_mes(datos, todos_los_dias=True)
    anio, mes = datos['periodo']['anio'], datos['periodo']['mes']
    con_meta = [fila for fila in datos['por_punto_venta'] if fila['meta_mensual']]
    return Response(
        {
            **datos,
            'regional': {
                'nombre': regional,
                'puntos': puntos.count(),
                'puntos_con_meta': len(con_meta),
                'puntos_que_cumplen': sum(1 for fila in con_meta if fila['cumplimiento'] >= 100),
            },
            'ritmo': ritmo,
            'a_reforzar': a_reforzar,
            'ventas': _ventas_del_detalle(canal, anio, mes, id_punto_venta__regional=regional),
        }
    )


def detalle_canal_de(request, canal: Canal = CLARO) -> Response:
    """
    El detalle del canal completo, para el final del tablero: `?anio=…&mes=…`.

    Es lo mismo que el detalle de un punto —corte por marca y por producto, lo
    que hay que reforzar, el inventario, las ventas y lo que falta para
    cumplir—, pero de todo el canal. Respeta los filtros del tablero
    (`regional`, `marca`, `id_punto_venta`): con una regional elegida es el
    detalle de esa regional; con un punto, el de ese punto.

    El ritmo cuenta los días hábiles, como las cifras de arriba del tablero:
    si contara todos los días, la misma página diría dos «debería ir en».
    """
    datos = _calcular_avance(request, canal, detalle=True)
    ritmo, a_reforzar = _ritmo_del_mes(datos, todos_los_dias=False)
    anio, mes = datos['periodo']['anio'], datos['periodo']['mes']
    filtros = datos['filtros']
    filtro_ventas = {}
    if filtros['regional']:
        filtro_ventas['id_punto_venta__regional'] = filtros['regional']
    if filtros['marca']:
        filtro_ventas['id_producto__marca'] = filtros['marca']
    if filtros['id_punto_venta']:
        filtro_ventas['id_punto_venta'] = filtros['id_punto_venta']
    ventas = _ventas_del_detalle(canal, anio, mes, **filtro_ventas)
    # Se listan las más nuevas (`VENTAS_EN_DETALLE`); el total dice cuántas hay.
    total = (
        len(ventas)
        if len(ventas) < VENTAS_EN_DETALLE
        else solo_lo_que_tiene_meta(
            canal.venta.objects.filter(
                fecha_venta__year=anio, fecha_venta__month=mes, **filtro_ventas
            ),
            canal,
            anio,
            mes,
        ).count()
    )
    return Response(
        {
            **datos,
            'ritmo': ritmo,
            'a_reforzar': a_reforzar,
            'ventas': ventas,
            'ventas_total': total,
        }
    )


def vista_detalle_canal(canal: Canal):
    """La vista del detalle del canal completo, para el final del tablero."""

    @api_view(['GET'])
    @permission_classes([HasBiTradeApp])
    def detalle_canal(request):
        return detalle_canal_de(request, canal)

    detalle_canal.__name__ = f'detalle_canal_{canal.codigo}'
    return detalle_canal


def vista_detalle_punto(canal: Canal):
    """La vista del detalle de un punto para un canal: todos usan el mismo cálculo."""

    @api_view(['GET'])
    @permission_classes([HasBiTradeApp])
    def detalle_punto(request):
        return detalle_punto_de(request, canal)

    detalle_punto.__name__ = f'detalle_punto_{canal.codigo}'
    return detalle_punto


def vista_detalle_regional(canal: Canal):
    """La vista del detalle de una regional para un canal."""

    @api_view(['GET'])
    @permission_classes([HasBiTradeApp])
    def detalle_regional(request):
        return detalle_regional_de(request, canal)

    detalle_regional.__name__ = f'detalle_regional_{canal.codigo}'
    return detalle_regional


#: Las hojas del .xlsx del tablero. La clave es lo que llega en `?hoja=`.
HOJAS_AVANCE = {
    'serie': (
        'Día por día',
        'serie',
        [
            ColumnaExport('Día', 'dia', 'entero'),
            ColumnaExport('Fecha', 'fecha'),
            ColumnaExport('¿Hábil?', 'habil_texto'),
            ColumnaExport('Meta diaria', 'meta_diaria', 'dinero'),
            ColumnaExport('Ventas del día', 'ventas', 'dinero'),
            ColumnaExport('Unidades', 'cantidad', 'entero'),
            ColumnaExport('Cumplimiento %', 'cumplimiento'),
            ColumnaExport('Ventas acumuladas', 'ventas_acumuladas', 'dinero'),
            ColumnaExport('Meta acumulada', 'meta_acumulada', 'dinero'),
        ],
    ),
    'regional': (
        'Por regional',
        'por_regional',
        [
            ColumnaExport('Regional', 'label'),
            ColumnaExport('Meta mensual', 'meta_mensual', 'dinero'),
            ColumnaExport('Importe', 'importe', 'dinero'),
            ColumnaExport('Cantidad', 'cantidad', 'entero'),
            ColumnaExport('Cumplimiento %', 'cumplimiento'),
        ],
    ),
    'puntos': (
        'Por punto de venta',
        'por_punto_venta',
        [
            ColumnaExport('Punto de venta', 'label'),
            ColumnaExport('Inventario', 'inventario', 'entero'),
            ColumnaExport('Inventario valorizado', 'inventario_valor', 'dinero'),
            ColumnaExport('Meta mensual', 'meta_mensual', 'dinero'),
            ColumnaExport('Importe', 'importe', 'dinero'),
            ColumnaExport('Cantidad', 'cantidad', 'entero'),
            ColumnaExport('Cumplimiento %', 'cumplimiento'),
            ColumnaExport('Alcanzable con inventario %', 'cumplimiento_alcanzable'),
        ],
    ),
}


def exportar_avance(request, canal: Canal = CLARO) -> HttpResponse:
    """
    El tablero del mes en .xlsx, con los mismos filtros que hay en pantalla.

    `?hoja=serie|regional|puntos` baja solo ese bloque —es lo que pide el
    botón de cada tarjeta— y sin el parámetro baja el mes completo en tres
    hojas. Los archivos de Homecenter llevan el prefijo `hc-` para que no se
    confundan con los de Claro en la carpeta de descargas.
    """
    pedidas = [h for h in request.query_params.getlist('hoja') if h in HOJAS_AVANCE]
    datos = _calcular_avance(request, canal)

    hojas = []
    for clave in pedidas or HOJAS_AVANCE:
        titulo, campo, columnas = HOJAS_AVANCE[clave]
        filas = datos[campo]
        if clave == 'serie':
            # «Sí/No» en vez de TRUE/FALSE: el archivo lo lee una persona.
            filas = [{**fila, 'habil_texto': 'Sí' if fila['habil'] else 'No'} for fila in filas]
        hojas.append((titulo, columnas, filas))

    periodo = datos['periodo']['valor']
    contenido = construir_export_multihoja(hojas)
    respuesta = HttpResponse(
        contenido,
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    sufijo = f'-{pedidas[0]}' if len(pedidas) == 1 else ''
    respuesta['Content-Disposition'] = (
        f'attachment; filename="{canal.prefijo_archivo}avance-{periodo}{sufijo}.xlsx"'
    )
    return respuesta


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def avance_mensual_exportar(request):
    """Descarga el tablero del mes de Claro en .xlsx."""
    return exportar_avance(request)


#: Qué hacer con las ventas del mes que ya están cargadas.
MODO_COMPLETAR = 'completar'
MODO_SOBRESCRIBIR = 'sobrescribir'
MODOS = (MODO_COMPLETAR, MODO_SOBRESCRIBIR)


@api_view(['POST'])
@permission_classes([HasBiTradeApp, PuedeEditar('ventas', 'inventario')])
@parser_classes([MultiPartParser])
def importar_informe(request):
    """Carga el informe del ERP en las tablas de Claro."""
    return importar_informe_de(request, CLARO)


@api_view(['GET'])
@permission_classes([HasBiTradeApp, PuedeEditar('ventas', 'inventario')])
def informe_del_correo(request):
    """
    El último informe del ERP que llegó al buzón compartido, sin bajarlo.

    Es lo que se muestra antes de importar: de qué correo es y de qué fecha.
    La importación lo baja después, con `mensaje` y `adjunto`. Sirve igual a
    Claro y a Tmk Ecommerce Claro: es el mismo archivo.
    """
    try:
        informe = buscar_informe()
    except ErrorDeCorreo as exc:
        return Response(
            {'code': 'invalid', 'message': str(exc)}, status=status.HTTP_400_BAD_REQUEST
        )
    return Response(
        {
            'mensaje': informe.mensaje,
            'adjunto': informe.adjunto,
            'nombre': informe.nombre,
            'tamano': informe.tamano,
            'recibido': informe.recibido,
            'asunto': informe.asunto,
            'remitente': informe.remitente,
            'fecha_archivo': informe.fecha_archivo,
            'buzon': settings.INFORME_CLARO_BUZON,
        }
    )


def importar_informe_de(request, canal: Canal = CLARO) -> Response:
    """
    Carga el informe del ERP: ventas e inventario de una sola pasada.

    Lo tienen Claro y Tmk Ecommerce Claro, cada uno sobre sus propias tablas;
    Homecenter y Falabella no. El producto y el punto de venta se cruzan con
    los del canal: una fila que no existe en ese canal no entra.

    Recibe `archivo` (el .xlsx), `anio`, `mes` y `modo`. El mes se elige a mano
    y no se deduce del archivo, porque el mismo informe puede subirse tarde:
    estando en abril se puede querer cargar marzo.

    **Ventas.** Solo entran las filas del mes elegido. Con `modo=completar` se
    respetan los días que ya tienen ventas cargadas y se llenan los vacíos —es
    el caso de todos los días: se sube el informe cada tanto y se agrega lo que
    falta—. Con `modo=sobrescribir` se borran las ventas de ese mes y queda
    exactamente lo que trae el archivo.

    El corte es por día y no por fila porque una venta no tiene código propio:
    si se comparara fila por fila no habría forma de distinguir «esta venta ya
    está» de «se vendieron dos unidades iguales el mismo día».

    **Inventario.** Siempre se reemplaza completo: el informe es la foto del
    stock de hoy, no un movimiento que se acumule.

    **Plan Belkin.** Solo en Claro: las ventas de productos del plan en los
    puntos fuera de Coltrade pasan a ser registros del plan, con el mismo mes y
    el mismo modo. Esos puntos no están en el catálogo de Claro, así que se
    toman del archivo y no de las ventas ya filtradas.

    **Meta.** Entran todas las ventas de un producto que exista en un punto
    del canal, tenga meta o no, como en los Power BI. Un canal con
    `solo_con_meta` solo cargaría las que tienen meta ese mes en ese punto
    (ver `VentasConMeta`); hoy ninguno lo tiene.

    **Productos nuevos.** Solo en Tmk: si el archivo vende productos que no
    existen, antes de tocar nada se pregunta cuáles crear (409
    `productos_por_crear`); se responde con `productos=crear` y `crear`, o
    con `productos=omitir` (ver `productos_informe`).

    Lo demás que no cruza con la base se cuenta y se reporta, no se inventa:
    si el punto de venta o el producto no existen en la app, esa fila no entra.
    """
    archivo = request.FILES.get('archivo')
    # O, en vez del archivo, el correo del buzón compartido de donde bajarlo.
    mensaje, adjunto = request.data.get('mensaje'), request.data.get('adjunto')
    if archivo is None and mensaje and adjunto:
        try:
            archivo = descargar_informe(str(mensaje), str(adjunto))
        except ErrorDeCorreo as exc:
            return Response(
                {'code': 'invalid', 'message': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
    if archivo is None:
        return Response(
            {'code': 'invalid', 'message': 'No llegó ningún archivo.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not archivo.name.lower().endswith('.xlsx'):
        return Response(
            {'code': 'invalid', 'message': 'El archivo debe ser un Excel .xlsx.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    modo = (request.data.get('modo') or MODO_COMPLETAR).strip()
    if modo not in MODOS:
        return Response(
            {
                'code': 'invalid',
                'message': f'El modo debe ser «{MODO_COMPLETAR}» o «{MODO_SOBRESCRIBIR}».',
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        anio = int(request.data.get('anio'))
        mes = int(request.data.get('mes'))
        if not 1 <= mes <= 12 or not 2000 <= anio <= 2100:
            raise ValueError
    except (TypeError, ValueError):
        return Response(
            {'code': 'invalid', 'message': 'Elige el mes y el año al que van las ventas.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        lectura = leer_informe(archivo)
    except ErrorDeInforme as exc:
        return Response(
            {'code': 'invalid', 'message': str(exc)},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not lectura.ventas and not lectura.inventario:
        return Response(
            {
                'code': 'invalid',
                'message': (
                    'El archivo no trae ventas (CMv 601) ni inventario (CMv 1). '
                    f'Se leyeron {lectura.filas_ignoradas} filas de otras clases de movimiento.'
                ),
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    productos = set(canal.producto.objects.values_list('id_producto', flat=True))
    puntos = set(canal.punto.objects.values_list('id_punto_venta', flat=True))

    # Tmk: los productos que vende el archivo y no existen se ofrecen para
    # crear, y se crean solo los que se elijan (ver `productos_informe`).
    eleccion = None
    if canal.crea_productos_del_informe:
        faltantes = ProductosDelInforme(
            lectura, anio, mes, modo == MODO_SOBRESCRIBIR, productos, puntos, canal
        )
        decision = decision_de(request)
        if faltantes and decision not in (CREAR, OMITIR):
            return faltantes.pregunta()
        if faltantes and decision == CREAR:
            try:
                eleccion = faltantes.elegidos(request.data.get('crear'))
            except ErrorDeEleccion as exc:
                return Response(
                    {'code': 'invalid', 'message': str(exc)},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if eleccion and not puede_editar(
                request.user, 'productos', informe_de_la_ruta(request.path)
            ):
                return Response(
                    {
                        'code': 'permission_denied',
                        'message': 'No tienes permiso para crear productos. Importa sin '
                        'crearlos, o pide el permiso.',
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            # Lo que se va a crear cuenta como existente al cruzar.
            productos |= eleccion.codigos

    with transaction.atomic():
        creado = eleccion.crear() if eleccion else dict(NADA_CREADO)
        resumen_ventas = _importar_ventas(lectura, anio, mes, modo, productos, puntos, canal)
        resumen_inventario = _importar_inventario(lectura, productos, puntos, canal)
        resumen_belkin = (
            registros_del_informe(
                lectura, anio, mes, reemplazar=modo == MODO_SOBRESCRIBIR, usuario=request.user
            )
            if canal is CLARO
            else None
        )

    partes = []
    if creado['productos_creados']:
        partes.append(f'{creado["productos_creados"]} producto(s) nuevo(s)')
    if resumen_ventas['creadas']:
        partes.append(f'{resumen_ventas["creadas"]} venta(s)')
    if resumen_inventario['creados']:
        partes.append(f'{resumen_inventario["creados"]} registro(s) de inventario')
    if resumen_belkin and resumen_belkin['creados']:
        partes.append(f'{resumen_belkin["creados"]} registro(s) del plan Belkin')
    mensaje = (
        'Importación lista: ' + _lista_en_espanol(partes) + '.'
        if partes
        else 'No había nada nuevo que cargar del archivo.'
    )
    if resumen_ventas['no_cuentan']:
        mensaje = f'{mensaje} {aviso_no_cuentan(resumen_ventas["no_cuentan"])}'
    if resumen_ventas['sin_meta']:
        mensaje = f'{mensaje} {aviso_sin_meta(resumen_ventas["sin_meta"])}'
    if creado['productos_sin_precio']:
        mensaje = (
            f'{mensaje} {creado["productos_sin_precio"]} producto(s) nuevo(s) quedaron en $0: '
            'ponles precio en Productos para que sus ventas sumen en dinero.'
        )

    return Response(
        {
            'periodo': f'{anio:04d}-{mes:02d}',
            'modo': modo,
            'ventas': resumen_ventas,
            'inventario': resumen_inventario,
            'belkin': resumen_belkin,
            **creado,
            'message': mensaje,
        }
    )


def _importar_ventas(lectura, anio, mes, modo, productos, puntos, canal: Canal) -> dict:
    """
    Aplica las ventas del archivo al mes elegido, según el modo.

    Entran todas las de un producto y un punto que existan. Un canal con
    `solo_con_meta` solo cargaría las que tienen meta ese mes en ese punto, más
    las del plan Belkin (ver `VentasConMeta`).
    """
    filtro = VentasConMeta({(anio, mes)}, canal) if canal.solo_con_meta else None
    cuentan = ProductosQueCuentan(canal)
    del_mes = {
        (producto, centro, fecha): unidades
        for (producto, centro, fecha), unidades in lectura.ventas.items()
        if fecha.year == anio and fecha.month == mes
    }
    fuera_del_mes = len(lectura.ventas) - len(del_mes)

    existentes = canal.venta.objects.filter(fecha_venta__year=anio, fecha_venta__month=mes)
    eliminadas = 0
    if modo == MODO_SOBRESCRIBIR:
        eliminadas = existentes.count()
        existentes.delete()
        dias_ocupados: set = set()
    else:
        # Un día que ya tiene ventas cargadas se deja como está.
        dias_ocupados = set(existentes.values_list('fecha_venta', flat=True).distinct())

    sin_producto = sin_punto = sin_meta = no_cuentan = 0
    omitidas_por_dia = 0
    nuevas = []
    for (producto, centro, fecha), unidades in sorted(del_mes.items()):
        if fecha in dias_ocupados:
            omitidas_por_dia += 1
            continue
        if producto not in productos:
            sin_producto += 1
            continue
        if centro not in puntos:
            sin_punto += 1
            continue
        if not cuentan.admite(producto):
            no_cuentan += 1
            continue
        if filtro is not None and not filtro.admite(producto, centro, fecha):
            sin_meta += 1
            continue
        nuevas.append(
            canal.venta(
                id_producto_id=producto,
                id_punto_venta_id=centro,
                fecha_venta=fecha,
                cantidad_vendida=unidades,
            )
        )

    canal.venta.objects.bulk_create(nuevas, batch_size=500)
    cargados = sorted({venta.fecha_venta for venta in nuevas})
    return {
        'creadas': len(nuevas),
        'unidades': sum(venta.cantidad_vendida for venta in nuevas),
        'eliminadas': eliminadas,
        'filas_leidas': lectura.filas_venta,
        'fuera_del_mes': fuera_del_mes,
        'sin_producto': sin_producto,
        'sin_punto_venta': sin_punto,
        # Lo que no entró porque el producto no tiene meta ese mes en ese punto.
        'sin_meta': sin_meta,
        # Lo que no entró porque el producto tiene apagado «Cuenta ventas» (Claro).
        'no_cuentan': no_cuentan,
        # Lo que no entró porque su día ya tenía ventas cargadas. En modo
        # sobrescribir siempre es cero: ahí no queda nada que respetar.
        'omitidas_por_dia': omitidas_por_dia,
        'dias_cargados': [dia.isoformat() for dia in cargados],
        'dias_respetados': sorted(dia.isoformat() for dia in dias_ocupados),
    }


def _importar_inventario(lectura, productos, puntos, canal: Canal) -> dict:
    """
    Reemplaza el inventario con la foto del archivo.

    Si el archivo no trae inventario no se borra nada: vaciar la tabla sin algo
    con qué reemplazarla sería destruir el dato en lugar de actualizarlo.
    """
    if not lectura.inventario:
        return {
            'creados': 0,
            'unidades': 0,
            'eliminados': 0,
            'filas_leidas': 0,
            'sin_producto': 0,
            'sin_punto_venta': 0,
            'reemplazado': False,
        }

    sin_producto = sin_punto = 0
    nuevos = []
    for (producto, centro), unidades in sorted(lectura.inventario.items()):
        if producto not in productos:
            sin_producto += 1
            continue
        if centro not in puntos:
            sin_punto += 1
            continue
        nuevos.append(
            canal.inventario(
                id_producto_id=producto,
                id_punto_venta_id=centro,
                cantidad_inventario=unidades,
            )
        )

    eliminados = canal.inventario.objects.count()
    canal.inventario.objects.all().delete()
    canal.inventario.objects.bulk_create(nuevos, batch_size=500)
    return {
        'creados': len(nuevos),
        'unidades': sum(fila.cantidad_inventario for fila in nuevos),
        'eliminados': eliminados,
        'filas_leidas': lectura.filas_inventario,
        'sin_producto': sin_producto,
        'sin_punto_venta': sin_punto,
        'reemplazado': True,
    }


class CampanaViewSet(BiTradeViewSet):
    """CRUD de las campañas de tickets. Las reglas se editan aquí, no en código."""

    modulo_edicion = 'metas'
    queryset = Campana.objects.prefetch_related(
        'escalas', 'aceleradores', 'productos_foco', 'productos_cargador'
    ).order_by('-desde', 'nombre')
    serializer_class = CampanaSerializer
    search_fields = ('nombre',)
    filterset_fields = ('activa',)
    nombre_plural = 'las campañas'


def _calcular_concurso(request) -> dict:
    """
    El tablero del concurso: tickets por punto de venta y quién participa.

    Sin `?campana=` se toma la última campaña activa, que es la que se quiere
    ver el 99% de las veces. `regional` y `marca` acotan qué ventas se miran,
    igual que en el resto del BI.

    Va aparte de la vista porque el mismo cálculo alimenta el JSON y el .xlsx:
    si se duplicara, el archivo y la pantalla podrían dejar de coincidir.
    """
    campanas = Campana.objects.prefetch_related('escalas', 'aceleradores')
    pedida = request.query_params.get('campana')
    if pedida:
        campana = campanas.filter(pk=pedida).first()
    else:
        campana = campanas.filter(activa=True).order_by('-desde').first()

    if campana is None:
        return {
            'campana': None,
            'totales': {},
            'filas': [],
            'message': 'No hay campañas creadas. Crea una para empezar a medir el concurso.',
        }

    regional = (request.query_params.get('regional') or '').strip()
    marca = (request.query_params.get('marca') or '').strip()
    punto = (request.query_params.get('id_punto_venta') or '').strip()
    filas = calcular_tickets(campana, regional=regional, marca=marca, punto=punto)

    armadas = [
        {
            'key': fila.key,
            'label': fila.label,
            'regional': fila.regional,
            'unidades': fila.unidades,
            'unidades_foco': fila.unidades_foco,
            'unidades_cargador': fila.unidades_cargador,
            'dias_con_venta': len(fila.dias),
            'dias_cumplidos': fila.dias_cumplidos,
            'dias_duplicados': fila.dias_duplicados,
            'tickets_escala': fila.tickets_escala,
            'tickets_bono': fila.tickets_bono,
            'tickets_acelerador': fila.tickets_acelerador,
            'acelerador_alcanzado': fila.acelerador_alcanzado,
            'tickets': fila.tickets,
            'cumple_ventas': fila.unidades >= campana.ventas_minimas,
            'cumple_tickets': fila.tickets >= campana.tickets_minimos,
            'participa': participa(campana, fila),
            # Cuántas unidades le faltan para entrar. Cero si ya entró.
            'faltan_ventas': max(0, campana.ventas_minimas - fila.unidades),
            'dias': [
                {
                    'fecha': dia.fecha.isoformat(),
                    'unidades': dia.unidades,
                    'foco': dia.foco,
                    'cargador': dia.cargador,
                    'tickets_escala': dia.tickets_escala,
                    'tickets_bono': dia.tickets_bono,
                    'duplicado': dia.duplicado,
                    'cumplido': dia.cumplido,
                }
                for dia in fila.dias
            ],
        }
        for fila in filas
    ]

    participantes = [fila for fila in armadas if fila['participa']]
    hoy = timezone.localdate()
    return {
        'campana': CampanaSerializer(campana).data,
        'vigente': campana.desde <= hoy <= campana.hasta,
        'totales': {
            'puntos_venta': len(armadas),
            'participantes': len(participantes),
            'tickets': sum(fila['tickets'] for fila in armadas),
            'tickets_participantes': sum(fila['tickets'] for fila in participantes),
            'unidades': sum(fila['unidades'] for fila in armadas),
            'dias_cumplidos': sum(fila['dias_cumplidos'] for fila in armadas),
        },
        'filas': armadas,
    }


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def tickets(request):
    """El tablero del concurso de tickets."""
    return Response(_calcular_concurso(request))


#: Columnas del .xlsx del concurso.
COLUMNAS_TICKETS = [
    ColumnaExport('Punto de venta', 'label'),
    ColumnaExport('Regional', 'regional'),
    ColumnaExport('Unidades vendidas', 'unidades', 'entero'),
    ColumnaExport('Unidades foco', 'unidades_foco', 'entero'),
    ColumnaExport('Cargadores', 'unidades_cargador', 'entero'),
    ColumnaExport('Días cumplidos', 'dias_cumplidos', 'entero'),
    ColumnaExport('Días con doble', 'dias_duplicados', 'entero'),
    ColumnaExport('Tickets de escala', 'tickets_escala', 'entero'),
    ColumnaExport('Tickets de bono', 'tickets_bono', 'entero'),
    ColumnaExport('Tickets del acelerador', 'tickets_acelerador', 'entero'),
    ColumnaExport('Tickets totales', 'tickets', 'entero'),
    ColumnaExport('¿Participa?', 'participa_texto'),
]

COLUMNAS_TICKETS_DIA = [
    ColumnaExport('Punto de venta', 'label'),
    ColumnaExport('Fecha', 'fecha'),
    ColumnaExport('Unidades', 'unidades', 'entero'),
    ColumnaExport('Foco', 'foco', 'entero'),
    ColumnaExport('Cargadores', 'cargador', 'entero'),
    ColumnaExport('Tickets de escala', 'tickets_escala', 'entero'),
    ColumnaExport('Tickets de bono', 'tickets_bono', 'entero'),
    ColumnaExport('¿Doble?', 'duplicado_texto'),
]


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def tickets_exportar(request):
    """Descarga el concurso en .xlsx: el acumulado y el detalle día por día."""
    cuerpo = _calcular_concurso(request)
    if cuerpo.get('campana') is None:
        return Response(
            {'code': 'invalid', 'message': 'No hay campañas que exportar.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    acumulado = [
        {**fila, 'participa_texto': 'Sí' if fila['participa'] else 'No'}
        for fila in cuerpo['filas']
    ]
    detalle = [
        {
            **dia,
            'label': fila['label'],
            'duplicado_texto': 'Sí' if dia['duplicado'] else 'No',
        }
        for fila in cuerpo['filas']
        for dia in fila['dias']
    ]

    contenido = construir_export_multihoja(
        [
            ('Tickets por punto', COLUMNAS_TICKETS, acumulado),
            ('Día por día', COLUMNAS_TICKETS_DIA, detalle),
        ]
    )
    nombre = cuerpo['campana']['nombre'][:40].replace(' ', '-').lower()
    respuesta = HttpResponse(
        contenido,
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    respuesta['Content-Disposition'] = f'attachment; filename="tickets-{nombre}.xlsx"'
    return respuesta


#: Los cortes del cumplimiento diario: por dónde se puede desglosar el día.
CORTES_DIA = {
    'regional': ('Por regional', 'id_punto_venta__regional'),
    'puntos': ('Por punto de venta', 'id_punto_venta__nombre_pdv'),
    'marcas': ('Por marca', 'id_producto__marca'),
    'productos': ('Por producto', 'id_producto__nombre_producto'),
}

#: Los nombres de los meses, para el título del día.
MESES_ES = (
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
)
DIAS_ES = ('lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo')


def _dia_pedido(request):
    """El día del tablero: `?fecha=AAAA-MM-DD`, o hoy."""
    return _fecha(request.query_params.get('fecha')) or timezone.localdate()


def _calcular_dia(request, canal: Canal = CLARO) -> dict:
    """
    Cumplimiento de un solo día.

    La cuota del día sale igual que en el tablero del mes: la meta del mes
    —que se carga con fecha pero representa el periodo completo— repartida
    entre los días hábiles, sin domingos ni festivos y contando el sábado.

    Se reparte la meta ya agrupada y no meta por meta: dividir cada fila y
    después sumar arrastraría el redondeo de cada una.

    Un domingo o un festivo se muestra con su misma cuota y marcado como no
    hábil, igual que en la gráfica del mes: el día se puede analizar, pero
    quien lo mire sabe que no era un día de venta.
    """
    fecha = _dia_pedido(request)
    anio, mes = fecha.year, fecha.month
    habiles = dias_habiles(anio, mes)
    cuantos_habiles = len(habiles)

    regional = (request.query_params.get('regional') or '').strip()
    marca = (request.query_params.get('marca') or '').strip()
    producto = (request.query_params.get('id_producto') or '').strip()
    punto = (request.query_params.get('id_punto_venta') or '').strip()

    ventas = solo_lo_que_tiene_meta(
        canal.venta.objects.filter(fecha_venta=fecha), canal, anio, mes
    )
    metas = canal.meta.objects.filter(fecha_meta__year=anio, fecha_meta__month=mes)

    if regional:
        ventas = ventas.filter(id_punto_venta__regional=regional)
        metas = metas.filter(id_punto_venta__regional=regional)
    # La meta de una tienda (HC) no es de ninguna marca ni producto: se queda entera.
    por_producto = not canal.meta_por_punto
    if marca:
        ventas = ventas.filter(id_producto__marca=marca)
        if por_producto:
            metas = metas.filter(id_producto__marca=marca)
    if producto:
        ventas = ventas.filter(id_producto=producto)
        if por_producto:
            metas = metas.filter(id_producto=producto)
    if punto:
        ventas = ventas.filter(id_punto_venta=punto)
        metas = metas.filter(id_punto_venta=punto)

    # Los canales sin puntos no tienen puntaje: nada de la consulta lo toca, y
    # las llaves de puntos se quitan de la respuesta al final.
    puntaje = Coalesce('id_producto__puntaje', Value(0)) if canal.con_puntos else Value(0)
    ventas = ventas.annotate(
        dinero_linea=F('cantidad_vendida') * precio_de_venta(canal),
        puntos_linea=F('cantidad_vendida') * puntaje,
    )
    medidas = anotaciones_meta(canal, canal.con_puntos)
    metas = metas.annotate(
        dinero_meta_linea=medidas['dinero_meta'],
        unidades_meta_linea=medidas['unidades_meta'],
        puntos_meta_linea=medidas.get('puntos_meta', Value(0, output_field=IntegerField())),
    )

    def diaria(mensual: int) -> int:
        """La cuota del día: la meta del mes entre los días hábiles."""
        return round(mensual / cuantos_habiles) if cuantos_habiles else 0

    # Una consulta por lado, por punto y producto: los totales y los cuatro
    # cortes salen de ahí en Python, sin volver a la base por cada corte.
    filas_venta = list(
        ventas.values('id_punto_venta', 'id_producto').annotate(
            cantidad=Coalesce(Sum('cantidad_vendida'), Value(0)),
            dinero=Coalesce(Sum('dinero_linea', output_field=IntegerField()), Value(0)),
            puntos=Coalesce(Sum('puntos_linea', output_field=IntegerField()), Value(0)),
            operaciones=Count('pk'),
        )
    )
    filas_meta = list(
        metas.values(
            *(('id_punto_venta', 'id_producto') if por_producto else ('id_punto_venta',))
        ).annotate(
            cantidad=Coalesce(Sum('unidades_meta_linea'), Value(0)),
            dinero=Coalesce(Sum('dinero_meta_linea', output_field=IntegerField()), Value(0)),
            puntos=Coalesce(Sum('puntos_meta_linea', output_field=IntegerField()), Value(0)),
        )
    )
    puntos_de = {
        fila['id_punto_venta']: fila
        for fila in canal.punto.objects.values('id_punto_venta', 'nombre_pdv', 'regional')
    }
    con_producto = {fila['id_producto'] for fila in filas_venta} | {
        fila['id_producto'] for fila in filas_meta if 'id_producto' in fila
    }
    productos_de = {
        fila['id_producto']: fila
        for fila in canal.producto.objects.filter(pk__in=con_producto).values(
            'id_producto', 'nombre_producto', 'marca'
        )
    }

    def del_punto(campo: str):
        return lambda fila: (puntos_de.get(fila['id_punto_venta']) or {}).get(campo)

    def del_producto(campo: str):
        return lambda fila: (productos_de.get(fila['id_producto']) or {}).get(campo)

    #: corte → cómo se saca su clave de una fila. Los puntos y los productos van
    #: por nombre, como siempre en esta hoja.
    clave_del_corte = {
        'regional': del_punto('regional'),
        'puntos': del_punto('nombre_pdv'),
        'marcas': del_producto('marca'),
        'productos': del_producto('nombre_producto'),
    }

    def sumar(filas, clave_de) -> dict:
        total: dict = {}
        for fila in filas:
            destino = total.setdefault(
                clave_de(fila), {'cantidad': 0, 'dinero': 0, 'puntos': 0}
            )
            for campo in ('cantidad', 'dinero', 'puntos'):
                destino[campo] += fila[campo]
        return total

    def agrupar(corte: str):
        """Cruza la venta del día con la cuota del día por una misma dimensión."""
        clave_de = clave_del_corte[corte]
        reales = sumar(filas_venta, clave_de)
        objetivos = (
            {}
            # La meta de una tienda no se reparte por producto ni por marca.
            if not por_producto and corte in ('marcas', 'productos')
            else sumar(filas_meta, clave_de)
        )

        filas = []
        for clave in set(reales) | set(objetivos):
            r = reales.get(clave, {})
            m = objetivos.get(clave, {})
            meta_dinero = diaria(m.get('dinero', 0))
            meta_cantidad = diaria(m.get('cantidad', 0))
            meta_puntos = diaria(m.get('puntos', 0))
            filas.append(
                {
                    'key': clave or 'Sin dato',
                    'label': clave or 'Sin dato',
                    'real_dinero': r.get('dinero', 0),
                    'real_cantidad': r.get('cantidad', 0),
                    'real_puntos': r.get('puntos', 0),
                    'meta_dinero': meta_dinero,
                    'meta_cantidad': meta_cantidad,
                    'meta_puntos': meta_puntos,
                    # La meta del mes se lleva para poder ver de dónde salió la
                    # cuota sin volver al tablero del mes.
                    'meta_mensual_dinero': m.get('dinero', 0),
                    'cumplimiento_dinero': _porcentaje(r.get('dinero', 0), meta_dinero),
                    'cumplimiento_cantidad': _porcentaje(r.get('cantidad', 0), meta_cantidad),
                    'cumplimiento_puntos': _porcentaje(r.get('puntos', 0), meta_puntos),
                }
            )
        filas.sort(key=lambda f: f['cumplimiento_dinero'], reverse=True)
        return filas

    real = {
        campo: sum(fila[campo] for fila in filas_venta)
        for campo in ('cantidad', 'dinero', 'puntos', 'operaciones')
    }
    objetivo = {
        campo: sum(fila[campo] for fila in filas_meta) for campo in ('cantidad', 'dinero', 'puntos')
    }
    meta_dinero = diaria(objetivo['dinero'])
    meta_cantidad = diaria(objetivo['cantidad'])
    meta_puntos = diaria(objetivo['puntos'])

    festivos_del_anio = festivos(anio)
    datos = {
        'dia': {
            'fecha': fecha.isoformat(),
            'anio': anio,
            'mes': mes,
            'dia': fecha.day,
            'nombre': (
                f'{DIAS_ES[fecha.weekday()]} {fecha.day} de {MESES_ES[mes - 1]} de {anio}'
            ),
            'habil': es_habil(fecha),
            'es_domingo': fecha.weekday() == 6,
            'es_festivo': fecha in festivos_del_anio,
            'dias_del_mes': len(dias_del_mes(anio, mes)),
            'dias_habiles': cuantos_habiles,
            # Qué días del mes no son hábiles, para que el selector los marque
            # sin tener que preguntar por cada uno.
            'dias_no_habiles': [
                dia.day for dia in dias_del_mes(anio, mes) if not es_habil(dia)
            ],
        },
        'filtros': {
            'regional': regional,
            'marca': marca,
            'id_producto': producto,
            'id_punto_venta': punto,
        },
        'totales': {
            'real_dinero': real['dinero'],
            'real_cantidad': real['cantidad'],
            'real_puntos': real['puntos'],
            'operaciones': real['operaciones'],
            'meta_dinero': meta_dinero,
            'meta_cantidad': meta_cantidad,
            'meta_puntos': meta_puntos,
            'meta_mensual_dinero': objetivo['dinero'],
            'meta_mensual_cantidad': objetivo['cantidad'],
            'meta_mensual_puntos': objetivo['puntos'],
            'cumplimiento_dinero': _porcentaje(real['dinero'], meta_dinero),
            'cumplimiento_cantidad': _porcentaje(real['cantidad'], meta_cantidad),
            'cumplimiento_puntos': _porcentaje(real['puntos'], meta_puntos),
        },
        'por_regional': agrupar('regional'),
        'por_punto_venta': agrupar('puntos'),
        'por_marca': agrupar('marcas'),
        'por_producto': agrupar('productos'),
        'puntos_venta': puntos_del_tablero(canal, anio, mes),
    }
    return datos if canal.con_puntos else _sin_puntos(datos)


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def cumplimiento_diario(request):
    """El cumplimiento de un solo día, desglosado por cada dimensión."""
    return Response(_calcular_dia(request))


#: Columnas de cada hoja del .xlsx del día. Son las mismas para los cuatro
#: cortes; solo cambia el encabezado de la primera.
def _columnas_dia(encabezado: str, con_puntos: bool = True) -> list[ColumnaExport]:
    columnas = [
        ColumnaExport(encabezado, 'label'),
        ColumnaExport('Meta del día ($)', 'meta_dinero', 'dinero'),
        ColumnaExport('Vendido ($)', 'real_dinero', 'dinero'),
        ColumnaExport('Cumplimiento $ (%)', 'cumplimiento_dinero'),
        ColumnaExport('Meta del día (u.)', 'meta_cantidad', 'entero'),
        ColumnaExport('Vendido (u.)', 'real_cantidad', 'entero'),
        ColumnaExport('Cumplimiento u. (%)', 'cumplimiento_cantidad'),
        ColumnaExport('Meta del día (pts)', 'meta_puntos', 'entero'),
        ColumnaExport('Vendido (pts)', 'real_puntos', 'entero'),
        ColumnaExport('Cumplimiento pts (%)', 'cumplimiento_puntos'),
        ColumnaExport('Meta del mes ($)', 'meta_mensual_dinero', 'dinero'),
    ]
    if con_puntos:
        return columnas
    return [columna for columna in columnas if not columna.campo.endswith('_puntos')]


#: De qué llave del JSON sale cada hoja.
CAMPO_CORTE = {
    'regional': 'por_regional',
    'puntos': 'por_punto_venta',
    'marcas': 'por_marca',
    'productos': 'por_producto',
}


def exportar_dia(request, canal: Canal = CLARO) -> HttpResponse:
    """
    El día en .xlsx, con los mismos filtros de la pantalla.

    `?corte=regional|puntos|marcas|productos` baja solo ese desglose —es lo que
    pide el botón de cada tarjeta— y sin el parámetro bajan los cuatro.
    """
    pedidos = [c for c in request.query_params.getlist('corte') if c in CORTES_DIA]
    datos = _calcular_dia(request, canal)

    hojas = [
        (
            titulo,
            _columnas_dia(titulo.replace('Por ', '').capitalize(), canal.con_puntos),
            datos[CAMPO_CORTE[clave]],
        )
        for clave, (titulo, _campo) in CORTES_DIA.items()
        if not pedidos or clave in pedidos
    ]

    contenido = construir_export_multihoja(hojas)
    sufijo = f'-{pedidos[0]}' if len(pedidos) == 1 else ''
    respuesta = HttpResponse(
        contenido,
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    respuesta['Content-Disposition'] = (
        f'attachment; filename="{canal.prefijo_archivo}cumplimiento-'
        f'{datos["dia"]["fecha"]}{sufijo}.xlsx"'
    )
    return respuesta


@api_view(['GET'])
@permission_classes([HasBiTradeApp])
def cumplimiento_diario_exportar(request):
    """Descarga el cumplimiento de un día de Claro en .xlsx."""
    return exportar_dia(request)
