"""
Filtros de los listados de BI Trade.

Cada tabla se puede acotar por todos sus campos, no solo por los propios del
modelo: la marca vive en el producto y la regional en el punto de venta, pero
son las dos columnas por las que más se filtra, así que se exponen como si
fueran campos del listado.

Los rangos van como dos parámetros con nombre (`desde`/`hasta`,
`cantidadMin`/`cantidadMax`) en lugar de un `RangeFilter`, porque así el
frontend manda solo el extremo que la persona llenó.
"""
from django.db.models import F
from django_filters import rest_framework as filtros
from rest_framework.filters import OrderingFilter, SearchFilter

from .models import (
    Inventario,
    InventarioFalabella,
    InventarioHc,
    InventarioTmk,
    MetaComercial,
    MetaComercialFalabella,
    MetaComercialHc,
    MetaComercialTmk,
    Venta,
    VentaFalabella,
    VentaHc,
    VentaTmk,
)


class _PorProductoYPunto(filtros.FilterSet):
    """Lo común a los tres listados: todos cuelgan de un producto y un punto."""

    marca = filtros.CharFilter(field_name='id_producto__marca')
    regional = filtros.CharFilter(field_name='id_punto_venta__regional')
    materiales = filtros.CharFilter(field_name='id_punto_venta__materiales')
    # `Sin dato` no es un valor de la columna, es la ausencia de valor, así que
    # necesita su propio filtro: `regional=` vacío no filtraría nada.
    sin_regional = filtros.BooleanFilter(
        field_name='id_punto_venta__regional', lookup_expr='isnull'
    )


class VentaFilter(_PorProductoYPunto):
    desde = filtros.DateFilter(field_name='fecha_venta', lookup_expr='gte')
    hasta = filtros.DateFilter(field_name='fecha_venta', lookup_expr='lte')
    anio = filtros.NumberFilter(field_name='fecha_venta', lookup_expr='year')
    mes = filtros.NumberFilter(field_name='fecha_venta', lookup_expr='month')
    cantidad_min = filtros.NumberFilter(field_name='cantidad_vendida', lookup_expr='gte')
    cantidad_max = filtros.NumberFilter(field_name='cantidad_vendida', lookup_expr='lte')

    class Meta:
        model = Venta
        fields = ('id_producto', 'id_punto_venta', 'fecha_venta')


class InventarioFilter(_PorProductoYPunto):
    cantidad_min = filtros.NumberFilter(field_name='cantidad_inventario', lookup_expr='gte')
    cantidad_max = filtros.NumberFilter(field_name='cantidad_inventario', lookup_expr='lte')
    #: `?agotado=true` deja solo lo que está en cero; `false`, lo que tiene stock.
    agotado = filtros.BooleanFilter(method='filtrar_agotado')

    class Meta:
        model = Inventario
        fields = ('id_producto', 'id_punto_venta')

    def filtrar_agotado(self, queryset, nombre, valor):
        if valor:
            return queryset.filter(cantidad_inventario=0)
        return queryset.exclude(cantidad_inventario=0)


class MetaFilter(_PorProductoYPunto):
    desde = filtros.DateFilter(field_name='fecha_meta', lookup_expr='gte')
    hasta = filtros.DateFilter(field_name='fecha_meta', lookup_expr='lte')
    # El año y el mes son el corte natural de una meta: la fecha exacta del
    # registro solo indica a qué periodo pertenece.
    anio = filtros.NumberFilter(field_name='fecha_meta', lookup_expr='year')
    mes = filtros.NumberFilter(field_name='fecha_meta', lookup_expr='month')
    # `dinero_meta` es la anotación del viewset: la meta en pesos no se
    # guarda, se calcula con el precio del producto.
    dinero_min = filtros.NumberFilter(field_name='dinero_meta', lookup_expr='gte')
    dinero_max = filtros.NumberFilter(field_name='dinero_meta', lookup_expr='lte')
    cantidad_min = filtros.NumberFilter(field_name='meta_cantidad', lookup_expr='gte')
    cantidad_max = filtros.NumberFilter(field_name='meta_cantidad', lookup_expr='lte')

    class Meta:
        model = MetaComercial
        fields = ('id_producto', 'id_punto_venta', 'fecha_meta')


# ── Homecenter: los mismos filtros sobre las tablas `_hc` ──────────────────


class VentaHcFilter(VentaFilter):
    class Meta(VentaFilter.Meta):
        model = VentaHc


class InventarioHcFilter(InventarioFilter):
    class Meta(InventarioFilter.Meta):
        model = InventarioHc


class MetaHcFilter(filtros.FilterSet):
    """Las metas de HC son por tienda y mes: sin producto ni marca, y en pesos."""

    regional = filtros.CharFilter(field_name='id_punto_venta__regional')
    sin_regional = filtros.BooleanFilter(
        field_name='id_punto_venta__regional', lookup_expr='isnull'
    )
    desde = filtros.DateFilter(field_name='fecha_meta', lookup_expr='gte')
    hasta = filtros.DateFilter(field_name='fecha_meta', lookup_expr='lte')
    anio = filtros.NumberFilter(field_name='fecha_meta', lookup_expr='year')
    mes = filtros.NumberFilter(field_name='fecha_meta', lookup_expr='month')
    dinero_min = filtros.NumberFilter(field_name='total_meta', lookup_expr='gte')
    dinero_max = filtros.NumberFilter(field_name='total_meta', lookup_expr='lte')

    class Meta:
        model = MetaComercialHc
        fields = ('id_punto_venta', 'fecha_meta')


# ── Falabella: los mismos filtros sobre las tablas `_falabella` ────────────


class VentaFalabellaFilter(VentaFilter):
    class Meta(VentaFilter.Meta):
        model = VentaFalabella


class InventarioFalabellaFilter(InventarioFilter):
    class Meta(InventarioFilter.Meta):
        model = InventarioFalabella


class MetaFalabellaFilter(MetaFilter):
    class Meta(MetaFilter.Meta):
        model = MetaComercialFalabella


# ── Tmk Ecommerce Claro: los mismos filtros sobre las tablas `_tmk` ────────────


class VentaTmkFilter(VentaFilter):
    class Meta(VentaFilter.Meta):
        model = VentaTmk


class InventarioTmkFilter(InventarioFilter):
    class Meta(InventarioFilter.Meta):
        model = InventarioTmk


class MetaTmkFilter(MetaFilter):
    class Meta(MetaFilter.Meta):
        model = MetaComercialTmk


class OrdenDeTabla(OrderingFilter):
    """
    El orden que pide una tabla al tocar un encabezado (`?ordering=-campo`).

    Dos arreglos sobre el de DRF, para que se vea igual que las tablas que
    ordenan en el navegador:

    - Los vacíos van siempre al final, de mayor a menor o de menor a mayor:
      una fila sin regional no debe tapar a las que sí la tienen.
    - Los empates se desempatan por la llave. Ordenando por cantidad, cien
      ventas de 1 unidad empatan, y sin desempate la base puede devolverlas en
      otro orden en cada consulta: una fila saltaría de la página 2 a la 3.

    Sin `ordering` no toca nada: queda el orden propio de cada listado.
    """

    def filter_queryset(self, request, queryset, view):
        orden = self.get_ordering(request, queryset, view)
        if not orden:
            return queryset
        expresiones = [
            F(termino[1:]).desc(nulls_last=True)
            if termino.startswith('-')
            else F(termino).asc(nulls_last=True)
            for termino in orden
        ]
        if not any(termino.lstrip('-') == 'pk' for termino in orden):
            llave = F('pk')
            expresiones.append(llave.desc() if orden[0].startswith('-') else llave.asc())
        return queryset.order_by(*expresiones)


#: Los filtros de los listados: por campo, la búsqueda y el orden de la tabla.
FILTROS_DE_LISTADO = (filtros.DjangoFilterBackend, SearchFilter, OrdenDeTabla)

#: Las columnas del producto y el punto por las que ordenan las tablas de
#: ventas, inventario y metas.
ORDEN_PRODUCTO_Y_PUNTO = (
    'id_producto__nombre_producto',
    # La marca apunta a `Marca.nombre`: la columna ya es el nombre, sin unir tablas.
    'id_producto__marca_id',
    'id_punto_venta__nombre_pdv',
    'id_punto_venta__regional',
)
