"""Serializers de BI Trade Marketing."""
import unicodedata

from django.db.models import Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.validators import UniqueTogetherValidator

from .models import (
    META_MAXIMA_PUNTO,
    PRECIO_MAXIMO,
    Acelerador,
    AsesorApple,
    Campana,
    CategoriaBelkin,
    CategoriaHc,
    EscalaTicket,
    FuenteRegistroBelkin,
    Inventario,
    InventarioFalabella,
    InventarioHc,
    InventarioTmk,
    Marca,
    MarcaPartner,
    Materiales,
    MetaComercial,
    MetaComercialFalabella,
    MetaComercialHc,
    MetaComercialTmk,
    MetaPartner,
    PrecioProducto,
    PrecioProductoFalabella,
    PrecioProductoHc,
    PrecioProductoTmk,
    Producto,
    ProductoBelkin,
    ProductoFalabella,
    ProductoHc,
    ProductoPartner,
    ProductoTmk,
    PuntoVenta,
    PuntoVentaBelkin,
    PuntoVentaFalabella,
    PuntoVentaHc,
    PuntoVentaPartner,
    PuntoVentaTmk,
    Regional,
    RegionalBelkin,
    RegionalFalabella,
    RegionalHc,
    RegionalPartner,
    RegionalTmk,
    RegistroBelkin,
    RegistroPartner,
    Venta,
    VentaFalabella,
    VentaHc,
    VentaTmk,
)

#: Llave del contexto donde la importación deja los catálogos ya cargados.
RELACIONES_PRECARGADAS = 'relaciones_precargadas'
#: Llave del contexto con la que la importación avisa que ya resolvió qué
#: filas existen, así que los serializers no tienen que volver a preguntarlo.
UNICIDAD_RESUELTA = 'unicidad_resuelta'


class RelacionPrecargada(serializers.PrimaryKeyRelatedField):
    """
    El código de un producto o punto de venta, resuelto sin ir a la base.

    Un `PrimaryKeyRelatedField` normal hace un `get()` por fila: al importar
    mil ventas son dos mil consultas solo para validar el producto y el punto.
    La importación carga esos catálogos una vez y los deja en el contexto;
    fuera de la importación no hay nada precargado y se comporta como siempre.
    """

    def to_internal_value(self, data):
        cache = self.context.get(RELACIONES_PRECARGADAS, {}).get(self.field_name)
        if cache is None:
            return super().to_internal_value(data)
        encontrado = cache.get(str(data))
        if encontrado is None:
            self.fail('does_not_exist', pk_value=data)
        return encontrado


class ModeloBiTrade(serializers.ModelSerializer):
    """Base de los serializers de BI: sus llaves foráneas admiten la precarga."""

    serializer_related_field = RelacionPrecargada


def clave_de_marca(nombre: str) -> str:
    """«BELKIN », «Bélkin» → «belkin»: sin tildes, mayúsculas ni espacios de sobra."""
    plano = unicodedata.normalize('NFD', ' '.join(str(nombre).split()))
    return plano.encode('ascii', 'ignore').decode().casefold()


#: Llave del contexto donde queda el catálogo de marcas ya leído.
MARCAS_POR_CLAVE = 'marcas_por_clave'


@extend_schema_field(OpenApiTypes.STR)
class CampoMarca(serializers.RelatedField):
    """
    La marca de un producto: el nombre de una marca del catálogo.

    Se acepta sin importar mayúsculas, tildes ni espacios —«BELKIN» es
    «Belkin»—, así un Excel escrito a mano cruza igual. Lo que no está en la
    lista se rechaza: para eso existe la lista. El catálogo se lee una vez por
    solicitud, no una por fila: al importar mil productos son una consulta.
    """

    default_error_messages = {
        'no_existe': '«{nombre}» no está en la lista de marcas. Créala primero o elige una.',
        'tipo': 'La marca debe ser un texto.',
    }

    def __init__(self, **kwargs):
        kwargs.setdefault('queryset', Marca.objects.all())
        super().__init__(**kwargs)

    def use_pk_only_optimization(self) -> bool:
        # Lo guardado en el producto ya es el nombre: no hace falta leer la marca.
        return True

    def run_validation(self, data=serializers.empty):
        # Solo espacios es lo mismo que vacío: «sin marca», si el canal lo admite.
        if isinstance(data, str) and not data.strip():
            data = ''
        return super().run_validation(data)

    def to_representation(self, value) -> str:
        return value.pk

    def to_internal_value(self, data):
        if not isinstance(data, str):
            self.fail('tipo')
        catalogo = self.context.get(MARCAS_POR_CLAVE)
        if catalogo is None:
            catalogo = {clave_de_marca(m.nombre): m for m in self.get_queryset()}
            self.context[MARCAS_POR_CLAVE] = catalogo
        marca = catalogo.get(clave_de_marca(data))
        if marca is None:
            self.fail('no_existe', nombre=' '.join(data.split()))
        return marca


@extend_schema_field(OpenApiTypes.INT)
class Conteo(serializers.Field):
    """
    Cuántos registros cuelgan de una relación (`ventas_count`).

    El listado anota el número en la misma consulta (`conteo_<relación>`); así
    no se traen todas las ventas a memoria solo para contarlas. Un registro
    recién creado o editado no trae la anotación y se cuenta en la base.
    """

    def __init__(self, relacion: str, **kwargs):
        self.relacion = relacion
        super().__init__(source='*', read_only=True, **kwargs)

    def to_representation(self, instancia) -> int:
        anotado = getattr(instancia, f'conteo_{self.relacion}', None)
        if anotado is not None:
            return anotado
        return getattr(instancia, self.relacion).count()


#: Lo que tiene un punto de venta en cualquier canal.
CAMPOS_PUNTO_VENTA = ('id_punto_venta', 'nombre_pdv', 'regional', 'materiales')


class PuntoVentaSerializer(ModeloBiTrade):
    ventas_count = Conteo('ventas')

    class Meta:
        model = PuntoVenta
        # `asesor_pdv` es solo de Claro: los canales aparte no lo tienen.
        fields = (*CAMPOS_PUNTO_VENTA, 'asesor_pdv', 'ventas_count')

    def validate_id_punto_venta(self, value: str) -> str:
        """La PK la escribe la persona, así que hay que cuidar los duplicados."""
        codigo = value.strip()
        if not codigo:
            raise serializers.ValidationError('El código no puede ir vacío.')
        # `self.Meta.model` y no `PuntoVenta`: el serializer de Homecenter
        # hereda esta validación y tiene que mirar su propia tabla.
        if (
            self.instance is None
            and not self.context.get(UNICIDAD_RESUELTA)
            and self.Meta.model.objects.filter(pk=codigo).exists()
        ):
            raise serializers.ValidationError(
                f'Ya existe un punto de venta con el código {codigo}.'
            )
        return codigo


class ProductoSerializer(ModeloBiTrade):
    marca = CampoMarca()
    ventas_count = Conteo('ventas')
    precios_count = Conteo('precios')
    #: El precio Coltrade de hoy: el del periodo vigente o, si no hay, el del
    #: producto. El listado lo trae anotado.
    precio_hoy = serializers.SerializerMethodField()

    class Meta:
        model = Producto
        fields = (
            'id_producto',
            'nombre_producto',
            'marca',
            'precio_venta_claro',
            'precio_venta_coltrade',
            'puntaje',
            'ventas_count',
            'precios_count',
            'precio_hoy',
        )

    def get_precio_hoy(self, producto) -> int | None:
        if 'precio_hoy' in producto.__dict__:
            return producto.precio_hoy
        return producto.precio_en(timezone.localdate())

    def validate_id_producto(self, value: str) -> str:
        codigo = value.strip()
        if not codigo:
            raise serializers.ValidationError('El código no puede ir vacío.')
        if (
            self.instance is None
            and not self.context.get(UNICIDAD_RESUELTA)
            and self.Meta.model.objects.filter(pk=codigo).exists()
        ):
            raise serializers.ValidationError(f'Ya existe un producto con el código {codigo}.')
        return codigo


class ProductoClaroSerializer(ProductoSerializer):
    """
    El producto de Claro: además, si sus ventas entran al importar.

    Va aparte porque los productos de los otros canales heredan los campos de
    `ProductoSerializer` y no tienen ese check. `del_plan_belkin` dice si el
    producto es del plan Recomiéndame Belkin, cuyas ventas entran siempre.
    """

    del_plan_belkin = serializers.SerializerMethodField()

    class Meta(ProductoSerializer.Meta):
        fields = (*ProductoSerializer.Meta.fields, 'cuenta_ventas', 'del_plan_belkin')

    def get_del_plan_belkin(self, producto) -> bool:
        # El listado lo trae anotado; el registro suelto lo pregunta.
        if 'del_plan_belkin' in producto.__dict__:
            return producto.del_plan_belkin
        return ProductoBelkin.objects.filter(id_producto=producto.pk).exists()


class VentaSerializer(ModeloBiTrade):
    nombre_producto = serializers.CharField(source='id_producto.nombre_producto', read_only=True)
    marca = serializers.CharField(source='id_producto.marca_id', read_only=True, default='')
    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    regional = serializers.CharField(source='id_punto_venta.regional', read_only=True, default='')
    #: El precio del día de la venta, y el total a ese precio.
    precio_venta_coltrade = serializers.IntegerField(source='precio_aplicado', read_only=True)
    total_coltrade = serializers.IntegerField(read_only=True)

    class Meta:
        model = Venta
        fields = (
            'id_venta',
            'id_producto',
            'nombre_producto',
            'marca',
            'id_punto_venta',
            'nombre_pdv',
            'regional',
            'fecha_venta',
            'cantidad_vendida',
            'precio_venta_coltrade',
            'total_coltrade',
        )

    def validate_cantidad_vendida(self, value: int) -> int:
        if value < 1:
            raise serializers.ValidationError('La cantidad vendida debe ser al menos 1.')
        return value


class _ParProductoPunto(ModeloBiTrade):
    """Campos comunes de todo lo que cuelga de un producto y un punto de venta."""

    nombre_producto = serializers.CharField(source='id_producto.nombre_producto', read_only=True)
    marca = serializers.CharField(source='id_producto.marca_id', read_only=True, default='')
    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    regional = serializers.CharField(source='id_punto_venta.regional', read_only=True, default='')


class InventarioSerializer(_ParProductoPunto):
    class Meta:
        model = Inventario
        # DRF genera una validación de unicidad desde el modelo; se declara
        # aquí solo para reemplazar su mensaje en inglés por uno que diga qué
        # hacer.
        validators = [
            UniqueTogetherValidator(
                queryset=Inventario.objects.all(),
                fields=('id_producto', 'id_punto_venta'),
                message=(
                    'Ya hay inventario cargado de ese producto en ese punto de venta. '
                    'Edita el registro que existe en vez de crear otro.'
                ),
            )
        ]
        fields = (
            'id_inventario',
            'id_producto',
            'nombre_producto',
            'marca',
            'id_punto_venta',
            'nombre_pdv',
            'regional',
            'cantidad_inventario',
        )


class MetaSerializer(_ParProductoPunto):
    # Calculados, no guardados: salen de las unidades por el precio del mes y
    # el puntaje del producto, como el total de una venta.
    meta_dinero = serializers.IntegerField(read_only=True)
    meta_puntos = serializers.IntegerField(read_only=True)
    precio_venta_coltrade = serializers.IntegerField(source='precio_de_meta', read_only=True)
    puntaje = serializers.IntegerField(
        source='id_producto.puntaje', read_only=True, default=0
    )

    class Meta:
        model = MetaComercial
        # La fecha entra en la llave: dos periodos distintos no se pisan.
        validators = [
            UniqueTogetherValidator(
                queryset=MetaComercial.objects.all(),
                fields=('id_producto', 'id_punto_venta', 'fecha_meta'),
                message=(
                    'Ya hay una meta de ese producto en ese punto de venta para esa fecha. '
                    'Edita la que existe, o cambia la fecha si es la meta de otro periodo.'
                ),
            )
        ]
        fields = (
            'id_meta',
            'id_producto',
            'nombre_producto',
            'marca',
            'id_punto_venta',
            'nombre_pdv',
            'regional',
            'fecha_meta',
            'meta_cantidad',
            'precio_venta_coltrade',
            'puntaje',
            'meta_dinero',
            'meta_puntos',
        )

    def validate_meta_cantidad(self, value: int) -> int:
        if value < 1:
            raise serializers.ValidationError('La meta de unidades debe ser al menos 1.')
        return value

    #: Lo que guarda una meta del histórico (Claro y Tmk): sus pesos de entonces.
    FIJADOS = ('meta_dinero_fija',)

    def validate(self, attrs):
        """
        La meta del histórico con pesos fijados los pierde si le cambian las
        unidades, el producto o la fecha: eran de la meta anterior. Desde ahí
        vale unidades × precio del mes, como cualquier otra. Las metas de un
        canal sin ese campo (Falabella) no tienen nada que borrar.
        """
        attrs = super().validate(attrs)
        meta = self.instance
        fijados = [c for c in self.FIJADOS if getattr(meta, c, None) is not None]
        if fijados and any(
            campo in attrs and attrs[campo] != getattr(meta, campo)
            for campo in ('meta_cantidad', 'id_producto', 'fecha_meta')
        ):
            for campo in fijados:
                attrs[campo] = None
        return attrs


# Catálogos que el frontend necesita para pintar los formularios.
OPCIONES = {
    'regionales': [{'value': v, 'label': etiqueta} for v, etiqueta in Regional.choices],
    'materiales': [{'value': v, 'label': etiqueta} for v, etiqueta in Materiales.choices],
}


class EscalaTicketSerializer(serializers.ModelSerializer):
    class Meta:
        model = EscalaTicket
        fields = ('id_escala', 'ventas', 'tickets')


class AceleradorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Acelerador
        fields = ('id_acelerador', 'ventas_totales', 'tickets_por_dia')


class CampanaSerializer(serializers.ModelSerializer):
    """
    Una campaña con sus escalas y aceleradores dentro.

    Van anidados y escribibles porque no se editan por separado: una escala
    suelta no significa nada sin su campaña, y guardar el concurso en varias
    llamadas dejaría reglas a medias si una falla.
    """

    escalas = EscalaTicketSerializer(many=True, required=False)
    aceleradores = AceleradorSerializer(many=True, required=False)
    dias = serializers.SerializerMethodField()

    class Meta:
        model = Campana
        fields = (
            'id_campana',
            'nombre',
            'desde',
            'hasta',
            'activa',
            'ventas_minimas',
            'tickets_minimos',
            'productos_foco',
            'foco_minimo',
            'productos_cargador',
            'bono_ventas',
            'bono_cargadores',
            'bono_tickets',
            'escalas',
            'aceleradores',
            'dias',
        )

    def get_dias(self, obj) -> int:
        """Cuántos días dura la vigencia, contando los dos extremos."""
        return (obj.hasta - obj.desde).days + 1

    def validate(self, datos):
        desde = datos.get('desde', getattr(self.instance, 'desde', None))
        hasta = datos.get('hasta', getattr(self.instance, 'hasta', None))
        if desde and hasta and hasta < desde:
            raise serializers.ValidationError(
                {'hasta': 'La fecha final no puede ser anterior a la inicial.'}
            )
        return datos

    def _guardar_reglas(self, campana, escalas, aceleradores):
        """Reemplaza las reglas por las que llegaron, si llegaron."""
        if escalas is not None:
            campana.escalas.all().delete()
            EscalaTicket.objects.bulk_create(
                EscalaTicket(campana=campana, **escala) for escala in escalas
            )
        if aceleradores is not None:
            campana.aceleradores.all().delete()
            Acelerador.objects.bulk_create(
                Acelerador(campana=campana, **acelerador) for acelerador in aceleradores
            )

    def create(self, validated_data):
        escalas = validated_data.pop('escalas', None)
        aceleradores = validated_data.pop('aceleradores', None)
        foco = validated_data.pop('productos_foco', [])
        cargador = validated_data.pop('productos_cargador', [])
        campana = Campana.objects.create(**validated_data)
        campana.productos_foco.set(foco)
        campana.productos_cargador.set(cargador)
        self._guardar_reglas(campana, escalas, aceleradores)
        return campana

    def update(self, instance, validated_data):
        escalas = validated_data.pop('escalas', None)
        aceleradores = validated_data.pop('aceleradores', None)
        foco = validated_data.pop('productos_foco', None)
        cargador = validated_data.pop('productos_cargador', None)
        for campo, valor in validated_data.items():
            setattr(instance, campo, valor)
        instance.save()
        if foco is not None:
            instance.productos_foco.set(foco)
        if cargador is not None:
            instance.productos_cargador.set(cargador)
        self._guardar_reglas(instance, escalas, aceleradores)
        return instance


OPCIONES_HC = {
    'regionales': [{'value': v, 'label': etiqueta} for v, etiqueta in RegionalHc.choices],
    'categorias': [{'value': v, 'label': etiqueta} for v, etiqueta in CategoriaHc.choices],
    'materiales': [{'value': v, 'label': etiqueta} for v, etiqueta in Materiales.choices],
}


# ── Homecenter ─────────────────────────────────────────────────────────────
# Los mismos serializers sobre las tablas `_hc`. El JSON sale con los mismos
# nombres que el de Claro: así las pantallas sirven a los dos canales.


#: Lo que no tienen los canales sin puntos (Homecenter, Falabella, Tmk): ni
#: el puntaje del producto ni la meta en puntos.
CAMPOS_DE_PUNTOS = ('puntaje', 'meta_puntos')


def _sin_puntos(campos: tuple) -> tuple:
    return tuple(campo for campo in campos if campo not in CAMPOS_DE_PUNTOS)


class PuntoVentaHcSerializer(PuntoVentaSerializer):
    class Meta(PuntoVentaSerializer.Meta):
        model = PuntoVentaHc
        fields = (*CAMPOS_PUNTO_VENTA, 'categoria', 'ventas_count')

    def to_internal_value(self, data):
        # La categoría se escribe «a» o «A»: vale la mayúscula. Vacía es «sin dato».
        if isinstance(data, dict) and isinstance(data.get('categoria'), str):
            data = {**data, 'categoria': data['categoria'].strip().upper() or None}
        return super().to_internal_value(data)


class ProductoHcSerializer(ProductoSerializer):
    # En la base es `precio_venta_hc`; en el JSON conserva el nombre de Claro
    # para que la pantalla de productos sea la misma.
    precio_venta_claro = serializers.IntegerField(
        source='precio_venta_hc',
        min_value=0,
        max_value=PRECIO_MAXIMO,
        allow_null=True,
        required=False,
    )

    # El catálogo de Homecenter llega incompleto: la marca puede faltar.
    marca = CampoMarca(required=False, allow_null=True)

    #: Opcionales: un texto vacío se guarda como «sin dato» (NULL), no como "".
    OPCIONALES_TEXTO = ('ean', 'sku_coltrade')

    class Meta(ProductoSerializer.Meta):
        model = ProductoHc
        fields = (
            'id_producto',
            'ean',
            'sku_coltrade',
            *_sin_puntos(ProductoSerializer.Meta.fields[1:]),
        )

    def to_internal_value(self, data):
        datos = super().to_internal_value(data)
        for campo in self.OPCIONALES_TEXTO:
            if campo in datos:
                datos[campo] = (datos[campo] or '').strip() or None
        return datos


class VentaHcSerializer(VentaSerializer):
    class Meta(VentaSerializer.Meta):
        model = VentaHc


class InventarioHcSerializer(InventarioSerializer):
    class Meta(InventarioSerializer.Meta):
        model = InventarioHc
        validators = [
            UniqueTogetherValidator(
                queryset=InventarioHc.objects.all(),
                fields=('id_producto', 'id_punto_venta'),
                message=InventarioSerializer.Meta.validators[0].message,
            )
        ]


class MetaHcSerializer(ModeloBiTrade):
    """
    La meta de una tienda HC en un mes, en pesos: punto, periodo y total.

    No va por producto como en los demás canales (ver `MetaComercialHc`). La
    fecha se guarda como el día 1 de su mes, venga el día que venga: así dos
    filas del mismo mes son la misma meta y no se duplican.
    """

    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    regional = serializers.CharField(source='id_punto_venta.regional', read_only=True, default='')
    total_meta = serializers.IntegerField(min_value=1, max_value=META_MAXIMA_PUNTO)

    class Meta:
        model = MetaComercialHc
        validators = [
            UniqueTogetherValidator(
                queryset=MetaComercialHc.objects.all(),
                fields=('id_punto_venta', 'fecha_meta'),
                message=(
                    'Ya hay una meta de ese punto de venta para ese mes. Edita la que existe, '
                    'o cambia el mes si es la meta de otro periodo.'
                ),
            )
        ]
        fields = ('id_meta', 'id_punto_venta', 'nombre_pdv', 'regional', 'fecha_meta', 'total_meta')

    def validate_fecha_meta(self, value):
        return value.replace(day=1)


OPCIONES_FALABELLA = {
    'regionales': [{'value': v, 'label': etiqueta} for v, etiqueta in RegionalFalabella.choices],
    'materiales': [{'value': v, 'label': etiqueta} for v, etiqueta in Materiales.choices],
}


# ── Falabella ──────────────────────────────────────────────────────────────
# Los mismos serializers sobre las tablas `_falabella`, con el mismo JSON que
# Claro y Homecenter.


class PuntoVentaFalabellaSerializer(PuntoVentaSerializer):
    class Meta(PuntoVentaSerializer.Meta):
        model = PuntoVentaFalabella
        fields = (*CAMPOS_PUNTO_VENTA, 'ventas_count')


class ProductoFalabellaSerializer(ProductoSerializer):
    # En la base es `precio_venta_falabella`; en el JSON conserva el nombre de
    # Claro para que la pantalla de productos sea la misma.
    precio_venta_claro = serializers.IntegerField(
        source='precio_venta_falabella', min_value=0, max_value=PRECIO_MAXIMO
    )

    class Meta(ProductoSerializer.Meta):
        model = ProductoFalabella
        fields = _sin_puntos(ProductoSerializer.Meta.fields)


class VentaFalabellaSerializer(VentaSerializer):
    class Meta(VentaSerializer.Meta):
        model = VentaFalabella


class InventarioFalabellaSerializer(InventarioSerializer):
    class Meta(InventarioSerializer.Meta):
        model = InventarioFalabella
        validators = [
            UniqueTogetherValidator(
                queryset=InventarioFalabella.objects.all(),
                fields=('id_producto', 'id_punto_venta'),
                message=InventarioSerializer.Meta.validators[0].message,
            )
        ]


class MetaFalabellaSerializer(MetaSerializer):
    # Sin puntos: `None` quita los campos que declara el serializer de Claro.
    meta_puntos = None
    puntaje = None

    class Meta(MetaSerializer.Meta):
        model = MetaComercialFalabella
        fields = _sin_puntos(MetaSerializer.Meta.fields)
        validators = [
            UniqueTogetherValidator(
                queryset=MetaComercialFalabella.objects.all(),
                fields=('id_producto', 'id_punto_venta', 'fecha_meta'),
                message=MetaSerializer.Meta.validators[0].message,
            )
        ]


OPCIONES_TMK = {
    'regionales': [{'value': v, 'label': etiqueta} for v, etiqueta in RegionalTmk.choices],
    'materiales': [{'value': v, 'label': etiqueta} for v, etiqueta in Materiales.choices],
}


# ── Tmk Ecommerce Claro ──────────────────────────────────────────────────────────────
# Los mismos serializers sobre las tablas `_tmk`, con el mismo JSON que
# Claro y Homecenter.


class PuntoVentaTmkSerializer(PuntoVentaSerializer):
    class Meta(PuntoVentaSerializer.Meta):
        model = PuntoVentaTmk
        fields = (*CAMPOS_PUNTO_VENTA, 'ventas_count')


class ProductoTmkSerializer(ProductoSerializer):
    # En la base es `precio_venta_tmk`; en el JSON conserva el nombre de
    # Claro para que la pantalla de productos sea la misma.
    precio_venta_claro = serializers.IntegerField(
        source='precio_venta_tmk', min_value=0, max_value=PRECIO_MAXIMO
    )

    class Meta(ProductoSerializer.Meta):
        model = ProductoTmk
        fields = _sin_puntos(ProductoSerializer.Meta.fields)


class VentaTmkSerializer(VentaSerializer):
    class Meta(VentaSerializer.Meta):
        model = VentaTmk


class InventarioTmkSerializer(InventarioSerializer):
    class Meta(InventarioSerializer.Meta):
        model = InventarioTmk
        validators = [
            UniqueTogetherValidator(
                queryset=InventarioTmk.objects.all(),
                fields=('id_producto', 'id_punto_venta'),
                message=InventarioSerializer.Meta.validators[0].message,
            )
        ]


class MetaTmkSerializer(MetaSerializer):
    # Sin puntos: `None` quita los campos que declara el serializer de Claro.
    meta_puntos = None
    puntaje = None

    class Meta(MetaSerializer.Meta):
        model = MetaComercialTmk
        fields = _sin_puntos(MetaSerializer.Meta.fields)
        validators = [
            UniqueTogetherValidator(
                queryset=MetaComercialTmk.objects.all(),
                fields=('id_producto', 'id_punto_venta', 'fecha_meta'),
                message=MetaSerializer.Meta.validators[0].message,
            )
        ]



# ── Precios por periodo ────────────────────────────────────────────────────


def periodo_que_se_cruza(modelo, producto, desde, hasta, excluir=None):
    """El periodo del mismo producto que se pisa con [desde, hasta], si hay uno."""
    cruces = modelo.objects.filter(
        Q(hasta__isnull=True) | Q(hasta__gte=desde), id_producto=producto
    )
    if hasta is not None:
        cruces = cruces.filter(desde__lte=hasta)
    if excluir is not None:
        cruces = cruces.exclude(pk=excluir.pk)
    return cruces.order_by('desde').first()


def describir_periodo(periodo) -> str:
    hasta = periodo.hasta.isoformat() if periodo.hasta else 'en adelante'
    return f'{periodo.desde.isoformat()} a {hasta} ({periodo.precio_venta_coltrade:,})'.replace(
        ',', '.'
    )


class PrecioSerializer(ModeloBiTrade):
    """
    Un precio Coltrade entre dos fechas. Sin `hasta`, sigue vigente.

    Los periodos de un producto no se pueden pisar: un día tendría dos
    precios. Al importar un archivo la revisión se hace una sola vez al final,
    con todas las filas (ver `PrecioViewSet`), no una consulta por fila.
    """

    nombre_producto = serializers.CharField(source='id_producto.nombre_producto', read_only=True)
    precio_venta_coltrade = serializers.IntegerField(min_value=0, max_value=PRECIO_MAXIMO)

    class Meta:
        model = PrecioProducto
        fields = (
            'id_precio',
            'id_producto',
            'nombre_producto',
            'desde',
            'hasta',
            'precio_venta_coltrade',
        )

    def validate(self, attrs: dict) -> dict:
        producto = attrs.get('id_producto') or getattr(self.instance, 'id_producto', None)
        desde = attrs.get('desde') or getattr(self.instance, 'desde', None)
        hasta = attrs['hasta'] if 'hasta' in attrs else getattr(self.instance, 'hasta', None)
        if hasta is not None and desde is not None and hasta < desde:
            raise serializers.ValidationError(
                {'hasta': 'El periodo no puede terminar antes de empezar.'}
            )
        if producto is not None and desde is not None and not self.context.get(UNICIDAD_RESUELTA):
            cruce = periodo_que_se_cruza(
                self.Meta.model, producto, desde, hasta, excluir=self.instance
            )
            if cruce is not None:
                raise serializers.ValidationError(
                    {
                        'desde': (
                            f'Se cruza con el precio de {describir_periodo(cruce)}. '
                            'Ajusta las fechas de uno de los dos: '
                            'un día no puede tener dos precios.'
                        )
                    }
                )
        return attrs


class PrecioHcSerializer(PrecioSerializer):
    class Meta(PrecioSerializer.Meta):
        model = PrecioProductoHc


class PrecioFalabellaSerializer(PrecioSerializer):
    class Meta(PrecioSerializer.Meta):
        model = PrecioProductoFalabella


class PrecioTmkSerializer(PrecioSerializer):
    class Meta(PrecioSerializer.Meta):
        model = PrecioProductoTmk


# ── Marcas ─────────────────────────────────────────────────────────────────


class MarcaSerializer(serializers.ModelSerializer):
    #: Cuántos productos la usan, en los cuatro canales.
    productos_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Marca
        fields = ('id_marca', 'nombre', 'productos_count')

    def validate_nombre(self, value: str) -> str:
        """Sin repetir, ni siquiera con otras mayúsculas o tildes: es lo que se quiere evitar."""
        nombre = ' '.join(value.split())
        if not nombre:
            raise serializers.ValidationError('El nombre no puede ir vacío.')
        clave = clave_de_marca(nombre)
        otras = Marca.objects.exclude(pk=getattr(self.instance, 'pk', None))
        repetida = next((m for m in otras if clave_de_marca(m.nombre) == clave), None)
        if repetida is not None:
            raise serializers.ValidationError(
                f'Ya existe la marca «{repetida.nombre}». Si son la misma, fusiónalas.'
            )
        return nombre


# ── Plan Partners ──────────────────────────────────────────────────────────
# El formulario guarda el código del punto y del producto; `etiqueta` es el
# texto con los dos pegados, que es como los lee quien llena el formulario.


class RegionalPartnerSerializer(serializers.ModelSerializer):
    puntos_count = Conteo('puntos_venta')
    registros_count = Conteo('registros')

    class Meta:
        model = RegionalPartner
        fields = ('id_regional', 'nombre', 'activa', 'puntos_count', 'registros_count')

    def validate_nombre(self, value: str) -> str:
        nombre = value.strip()
        if not nombre:
            raise serializers.ValidationError('El nombre no puede ir vacío.')
        repetida = RegionalPartner.objects.filter(nombre__iexact=nombre)
        if self.instance:
            repetida = repetida.exclude(pk=self.instance.pk)
        if repetida.exists():
            raise serializers.ValidationError(f'Ya existe la regional «{nombre}».')
        return nombre


class PuntoVentaPartnerSerializer(serializers.ModelSerializer):
    etiqueta = serializers.CharField(read_only=True)
    regional = serializers.CharField(source='id_regional.nombre', read_only=True)
    registros_count = Conteo('registros')

    class Meta:
        model = PuntoVentaPartner
        fields = (
            'id_punto_venta',
            'nombre_pdv',
            'id_regional',
            'regional',
            'activo',
            'etiqueta',
            'registros_count',
        )

    def validate_id_punto_venta(self, value: str) -> str:
        """La PK la escribe la persona, así que hay que cuidar los duplicados."""
        codigo = value.strip()
        if not codigo:
            raise serializers.ValidationError('El código no puede ir vacío.')
        if self.instance is None and PuntoVentaPartner.objects.filter(pk=codigo).exists():
            raise serializers.ValidationError(
                f'Ya existe un punto de venta con el código {codigo}.'
            )
        return codigo


class ProductoPartnerSerializer(serializers.ModelSerializer):
    etiqueta = serializers.CharField(read_only=True)
    registros_count = Conteo('registros')

    class Meta:
        model = ProductoPartner
        fields = (
            'id_producto',
            'nombre_producto',
            'precio',
            'activo',
            'etiqueta',
            'registros_count',
        )

    def validate_id_producto(self, value: str) -> str:
        codigo = value.strip()
        if not codigo:
            raise serializers.ValidationError('El código no puede ir vacío.')
        if self.instance is None and ProductoPartner.objects.filter(pk=codigo).exists():
            raise serializers.ValidationError(f'Ya existe un producto con el código {codigo}.')
        return codigo


class RegistroPartnerSerializer(serializers.ModelSerializer):
    regional = serializers.CharField(source='id_regional.nombre', read_only=True)
    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    punto_venta_etiqueta = serializers.CharField(source='id_punto_venta.etiqueta', read_only=True)
    nombre_producto = serializers.CharField(source='id_producto.nombre_producto', read_only=True)
    producto_etiqueta = serializers.CharField(source='id_producto.etiqueta', read_only=True)
    origen = serializers.SerializerMethodField()

    class Meta:
        model = RegistroPartner
        fields = (
            'id_registro',
            'id_regional',
            'regional',
            'marca',
            'id_punto_venta',
            'nombre_pdv',
            'punto_venta_etiqueta',
            'id_producto',
            'nombre_producto',
            'producto_etiqueta',
            'fecha_recomendacion',
            'serial',
            'documento_promotor',
            'factura',
            'origen',
            'created_at',
        )

    def get_origen(self, obj) -> str:
        """Quién lo cargó: la persona con cuenta, o el enlace público."""
        if obj.registrado_por_id:
            return obj.registrado_por.full_name
        if obj.enlace_id:
            return f'Enlace · {obj.enlace.nombre}'
        return ''

    def validate_serial(self, value: str) -> str:
        serial = value.strip()
        if not serial:
            raise serializers.ValidationError('El serial no puede ir vacío.')
        return serial

    def validate_documento_promotor(self, value: str) -> str:
        documento = value.strip()
        if not documento.isdigit():
            raise serializers.ValidationError('El documento va sin puntos ni letras.')
        if not 5 <= len(documento) <= 15:
            raise serializers.ValidationError('El documento debe tener entre 5 y 15 dígitos.')
        return documento

    def validate_factura(self, value: str) -> str:
        factura = value.strip()
        if not factura:
            raise serializers.ValidationError('La factura no puede ir vacía.')
        return factura

    def validate_fecha_recomendacion(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError('La fecha no puede ser futura.')
        return value

    def validate(self, attrs: dict) -> dict:
        """El punto de venta tiene que ser de la regional elegida.

        Si no se cruzan, lo más probable es que se haya cambiado la regional
        después de elegir el punto, y el registro quedaría mal clasificado.
        """
        punto = attrs.get('id_punto_venta') or getattr(self.instance, 'id_punto_venta', None)
        regional = attrs.get('id_regional') or getattr(self.instance, 'id_regional', None)
        if punto and regional and punto.id_regional_id != regional.pk:
            raise serializers.ValidationError(
                {
                    'id_punto_venta': (
                        f'«{punto.nombre_pdv}» es de {punto.id_regional.nombre}, '
                        f'no de {regional.nombre}.'
                    )
                }
            )
        return attrs


class MetaPartnerSerializer(serializers.ModelSerializer):
    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    regional = serializers.CharField(source='id_punto_venta.id_regional.nombre', read_only=True)

    class Meta:
        model = MetaPartner
        fields = (
            'id_meta',
            'anio',
            'mes',
            'id_punto_venta',
            'nombre_pdv',
            'regional',
            'marca',
            'meta_unidades',
        )


MARCAS_PARTNERS = [{'value': v, 'label': etiqueta} for v, etiqueta in MarcaPartner.choices]


# ── Plan Recomiéndame Belkin ───────────────────────────────────────────────
# Como en Partners, el código del punto y del producto va aparte del nombre y
# `etiqueta` los junta para leerlos, aquí con la barra del formulario anterior.


def _texto_requerido(valor: str, campo: str) -> str:
    texto = ' '.join(valor.split())
    if not texto:
        raise serializers.ValidationError(f'{campo} no puede ir vacío.')
    return texto


def _nombre_unico(serializer, modelo, valor: str, que: str) -> str:
    """Un nombre de catálogo sin repetir, sin importar mayúsculas."""
    nombre = _texto_requerido(valor, 'El nombre')
    repetido = modelo.objects.filter(nombre__iexact=nombre)
    if serializer.instance:
        repetido = repetido.exclude(pk=serializer.instance.pk)
    if repetido.exists():
        raise serializers.ValidationError(f'Ya existe {que} «{nombre}».')
    return nombre


def _codigo_nuevo(serializer, modelo, valor: str, que: str) -> str:
    """La PK la escribe la persona: hay que cuidar los duplicados."""
    codigo = _texto_requerido(valor, 'El código')
    if serializer.instance is None and modelo.objects.filter(pk=codigo).exists():
        raise serializers.ValidationError(f'Ya existe {que} con el código {codigo}.')
    return codigo


class RegionalBelkinSerializer(serializers.ModelSerializer):
    puntos_count = Conteo('puntos_venta')

    class Meta:
        model = RegionalBelkin
        fields = ('id_regional', 'nombre', 'activa', 'puntos_count')

    def validate_nombre(self, value: str) -> str:
        return _nombre_unico(self, RegionalBelkin, value, 'la regional')


class PuntoVentaBelkinSerializer(serializers.ModelSerializer):
    etiqueta = serializers.CharField(read_only=True)
    # Vacío si el punto es fuera de Coltrade.
    regional = serializers.CharField(source='id_regional.nombre', read_only=True, default='')
    asesores_count = Conteo('asesores')
    registros_count = Conteo('registros')

    class Meta:
        model = PuntoVentaBelkin
        fields = (
            'id_punto_venta',
            'nombre_pdv',
            'id_regional',
            'regional',
            'categoria',
            'activo',
            'etiqueta',
            'asesores_count',
            'registros_count',
        )

    def validate_id_punto_venta(self, value: str) -> str:
        return _codigo_nuevo(self, PuntoVentaBelkin, value, 'un punto de venta')

    def validate_nombre_pdv(self, value: str) -> str:
        return _texto_requerido(value, 'El nombre')


class AsesorAppleSerializer(serializers.ModelSerializer):
    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    punto_venta_etiqueta = serializers.CharField(source='id_punto_venta.etiqueta', read_only=True)
    regional = serializers.CharField(
        source='id_punto_venta.id_regional.nombre', read_only=True, default=''
    )
    registros_count = Conteo('registros')
    # La cadena: a quién reemplazó y quién lo reemplazó (ver `asesores_belkin`).
    reemplazado_por = serializers.SerializerMethodField()

    class Meta:
        model = AsesorApple
        fields = (
            'id_asesor',
            'nombre',
            'id_punto_venta',
            'nombre_pdv',
            'punto_venta_etiqueta',
            'regional',
            'activo',
            'desde',
            'hasta',
            'reemplaza',
            'reemplazado_por',
            'registros_count',
        )
        # Las fechas se cambian con la acción `vigencia`, que ajusta la cadena;
        # `desde` solo se escribe al crear un asesor.
        read_only_fields = ('hasta', 'reemplaza')

    def get_reemplazado_por(self, asesor) -> int | None:
        siguiente = getattr(asesor, 'reemplazado_por', None)
        return siguiente.pk if siguiente else None

    def update(self, instance, validated_data):
        validated_data.pop('desde', None)
        return super().update(instance, validated_data)

    def validate(self, attrs: dict) -> dict:
        """
        El mismo nombre no se repite en un punto: es justo lo que se quiere evitar.

        A quien ya tiene recomendaciones no se le cambia el nombre sin más: si
        ahora es otra persona, sus recomendaciones pasarían a nombre del nuevo.
        Para eso está «cambiar asesor». Solo se acepta con `corregir_nombre`,
        cuando es la misma persona y se corrige cómo está escrito.
        """
        nombre = attrs.get('nombre', getattr(self.instance, 'nombre', ''))
        punto = attrs.get('id_punto_venta') or getattr(self.instance, 'id_punto_venta', None)
        nombre = _texto_requerido(nombre, 'El nombre')
        desde = attrs.get('desde', getattr(self.instance, 'desde', None))
        hasta = attrs.get('hasta', getattr(self.instance, 'hasta', None))
        if desde and hasta and hasta < desde:
            raise serializers.ValidationError({'hasta': 'La fecha final va después de la inicial.'})
        if (
            self.instance
            and nombre.casefold() != self.instance.nombre.casefold()
            and self.instance.registros.exists()
            and not self.initial_data.get('corregir_nombre')
        ):
            raise serializers.ValidationError(
                {
                    'nombre': (
                        f'{self.instance.nombre} ya tiene recomendaciones. Si ahora es otra '
                        'persona, usa «Cambiar asesor» para que lo de antes quede a su nombre. '
                        'Si solo corriges cómo está escrito, confirma que es la misma persona.'
                    )
                },
                code='corregir_nombre',
            )
        repetido = AsesorApple.objects.filter(nombre__iexact=nombre, id_punto_venta=punto)
        if self.instance:
            repetido = repetido.exclude(pk=self.instance.pk)
        if repetido.exists():
            raise serializers.ValidationError(
                {'nombre': f'«{nombre}» ya es asesor de {punto.nombre_pdv}.'}
            )
        attrs['nombre'] = nombre
        return attrs


class CategoriaBelkinSerializer(serializers.ModelSerializer):
    productos_count = Conteo('productos')

    class Meta:
        model = CategoriaBelkin
        fields = ('id_categoria', 'nombre', 'activa', 'productos_count')

    def validate_nombre(self, value: str) -> str:
        return _nombre_unico(self, CategoriaBelkin, value, 'la categoría')


class ProductoBelkinSerializer(serializers.ModelSerializer):
    etiqueta = serializers.CharField(read_only=True)
    categoria = serializers.CharField(source='id_categoria.nombre', read_only=True)
    registros_count = Conteo('registros')

    class Meta:
        model = ProductoBelkin
        fields = (
            'id_producto',
            'nombre_producto',
            'id_categoria',
            'categoria',
            'activo',
            'etiqueta',
            'registros_count',
        )

    def validate_id_producto(self, value: str) -> str:
        return _codigo_nuevo(self, ProductoBelkin, value, 'un producto')

    def validate_nombre_producto(self, value: str) -> str:
        return _texto_requerido(value, 'El nombre')


class RegistroBelkinSerializer(serializers.ModelSerializer):
    # La regional y la categoría se leen del catálogo de hoy, no de cuando se
    # guardó: si el punto o el producto cambian de grupo, el registro también.
    id_regional = serializers.IntegerField(source='id_punto_venta.id_regional_id', read_only=True)
    regional = serializers.CharField(
        source='id_punto_venta.id_regional.nombre', read_only=True, default=''
    )
    nombre_pdv = serializers.CharField(source='id_punto_venta.nombre_pdv', read_only=True)
    punto_venta_etiqueta = serializers.CharField(source='id_punto_venta.etiqueta', read_only=True)
    asesor = serializers.CharField(source='id_asesor.nombre', read_only=True, default='')
    id_categoria = serializers.IntegerField(source='id_producto.id_categoria_id', read_only=True)
    categoria = serializers.CharField(source='id_producto.id_categoria.nombre', read_only=True)
    nombre_producto = serializers.CharField(source='id_producto.nombre_producto', read_only=True)
    producto_etiqueta = serializers.CharField(source='id_producto.etiqueta', read_only=True)
    origen = serializers.SerializerMethodField()

    class Meta:
        model = RegistroBelkin
        fields = (
            'id_registro',
            'id_regional',
            'regional',
            'id_punto_venta',
            'nombre_pdv',
            'punto_venta_etiqueta',
            'id_asesor',
            'asesor',
            'id_categoria',
            'categoria',
            'id_producto',
            'nombre_producto',
            'producto_etiqueta',
            'fecha_recomendacion',
            'observacion',
            'fuente',
            'origen',
            'created_at',
        )
        read_only_fields = ('fuente',)

    def get_origen(self, obj) -> str:
        """Quién lo cargó: la persona con cuenta, el enlace público o el informe."""
        if obj.fuente == FuenteRegistroBelkin.INFORME:
            return 'Informe de ventas Claro'
        if obj.registrado_por_id:
            return obj.registrado_por.full_name
        if obj.enlace_id:
            return f'Enlace · {obj.enlace.nombre}'
        return ''

    def validate_fecha_recomendacion(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError('La fecha no puede ser futura.')
        return value

    def validate_observacion(self, value: str) -> str:
        return value.strip()

    def validate(self, attrs: dict) -> dict:
        """El punto tiene que ser de Coltrade y el asesor, de ese punto (y de ese día).

        Un punto sin regional es fuera de Coltrade: lo suyo llega del informe
        de ventas y se reemplaza al volver a importarlo, así que el formulario
        no lo carga ni lo corrige. Si el asesor no es del punto, lo más
        probable es que se haya cambiado el punto después de elegirlo.
        """
        punto = attrs.get('id_punto_venta') or getattr(self.instance, 'id_punto_venta', None)
        if punto and punto.id_regional_id is None:
            raise serializers.ValidationError(
                {
                    'id_punto_venta': (
                        f'{punto.nombre_pdv} es fuera de Coltrade: sus registros llegan del '
                        'informe de ventas de Claro, no del formulario.'
                    )
                }
            )
        if 'id_asesor' in attrs:
            asesor = attrs['id_asesor']
        else:
            asesor = getattr(self.instance, 'id_asesor', None)
        if punto and asesor and asesor.id_punto_venta_id != punto.pk:
            raise serializers.ValidationError(
                {'id_asesor': f'«{asesor.nombre}» no es asesor de {punto.nombre_pdv}.'}
            )
        # Y tiene que haber sido el asesor del punto el día de la recomendación:
        # lo de octubre es de quien era el asesor en octubre.
        fecha = attrs.get(
            'fecha_recomendacion', getattr(self.instance, 'fecha_recomendacion', None)
        )
        if asesor and fecha and not asesor.vigente_en(fecha):
            desde = f'del {asesor.desde:%d/%m/%Y}' if asesor.desde else 'desde antes'
            hasta = f' al {asesor.hasta:%d/%m/%Y}' if asesor.hasta else ''
            raise serializers.ValidationError(
                {
                    'id_asesor': (
                        f'«{asesor.nombre}» no era el asesor del punto el {fecha:%d/%m/%Y}: '
                        f'lo fue {desde}{hasta}.'
                    )
                }
            )
        return attrs
