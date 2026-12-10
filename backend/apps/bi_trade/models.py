"""
BI Trade Marketing: puntos de venta, productos y ventas.

Los nombres de campo van tal como los definió el negocio (`id_punto_venta`,
`nombre_pdv`, …) porque son los mismos de la fuente de datos de trade; no se
traducen para que un archivo del BI se pueda cargar sin renombrar columnas.
"""
from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q

from apps.core.models import TimeStampedModel

from .precios import precio_del_dia, precio_promedio_del_mes

# Tope de los precios: cien millones, sin decimales.
PRECIO_MAXIMO = 100_000_000


class Regional(models.TextChoices):
    ZONA_SUR = 'Zona Sur', 'Zona Sur'
    ZONA_NORTE = 'Zona Norte', 'Zona Norte'
    PLAZA_CLARO = 'Plaza Claro', 'Plaza Claro'
    NACIONAL = 'Nacional', 'Nacional'


class CategoriaHc(models.TextChoices):
    """La categoría de una tienda Homecenter."""

    A = 'A', 'A'
    B = 'B', 'B'
    C = 'C', 'C'


class RegionalHc(models.TextChoices):
    """Las regionales de Homecenter. Sin «Plaza Claro», que es un canal de Claro."""

    ZONA_NORTE = 'Zona Norte', 'Zona Norte'
    ZONA_CENTRO = 'Zona Centro', 'Zona Centro'
    ZONA_SUR = 'Zona Sur', 'Zona Sur'
    NACIONAL = 'Nacional', 'Nacional'


class RegionalFalabella(models.TextChoices):
    """Las regionales de Falabella. Sin «Plaza Claro», que es un canal de Claro."""

    ZONA_NORTE = 'Zona Norte', 'Zona Norte'
    ZONA_CENTRO = 'Zona Centro', 'Zona Centro'
    ZONA_SUR = 'Zona Sur', 'Zona Sur'
    NACIONAL = 'Nacional', 'Nacional'


class RegionalTmk(models.TextChoices):
    """Las regionales de Tmk Ecommerce Claro. Sin «Plaza Claro», que es de tiendas físicas."""

    ZONA_NORTE = 'Zona Norte', 'Zona Norte'
    ZONA_CENTRO = 'Zona Centro', 'Zona Centro'
    ZONA_SUR = 'Zona Sur', 'Zona Sur'
    NACIONAL = 'Nacional', 'Nacional'


class Materiales(models.TextChoices):
    TODOS = 'Todos los materiales', 'Todos los materiales'
    INCOMPLETOS = 'Sin todos los materiales', 'Sin todos los materiales'


# ── Marcas y precios, comunes a los cuatro canales ─────────────────────────


class Marca(TimeStampedModel):
    """
    Una marca del catálogo: Samsung, Belkin, JBL…

    Es una sola lista para Claro, Homecenter, Falabella y Tmk: una marca es la
    misma en todos los canales. Antes se escribía a mano en cada producto y la
    misma llegaba de varias formas («Generica», «Generico»); ahora se elige.
    """

    id_marca = models.AutoField('id de la marca', primary_key=True)
    nombre = models.CharField('nombre', max_length=60, unique=True)

    class Meta:
        db_table = 'bi_trade_marcas'
        verbose_name = 'marca'
        verbose_name_plural = 'marcas'
        ordering = ('nombre',)

    def __str__(self) -> str:
        return self.nombre


def campo_marca(related_name: str) -> models.ForeignKey:
    """
    La marca de un producto, elegida del catálogo.

    La llave es el nombre y la columna se sigue llamando `marca`: lo que ya
    filtraba, agrupaba o exportaba por marca sigue recibiendo el nombre, igual
    que cuando era texto. Renombrar una marca arrastra sus productos en la
    misma transacción: la base revisa la llave al cerrarla, no fila por fila.
    """
    return models.ForeignKey(
        Marca,
        to_field='nombre',
        db_column='marca',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name=related_name,
        verbose_name='marca',
    )


class ConPreciosPorPeriodo:
    """
    Lo que comparten los productos de los cuatro canales: su precio Coltrade
    en el tiempo. La regla está en `precios`; esto la aplica a un producto
    suelto, para el registro que se acaba de guardar. Los listados y los
    tableros la calculan en la base.
    """

    def _rangos(self) -> list:
        return list(self.precios.values_list('desde', 'hasta', 'precio_venta_coltrade'))

    def precio_en(self, dia) -> int | None:
        """El precio Coltrade de un día."""
        return precio_del_dia(self._rangos(), self.precio_venta_coltrade, dia)

    def precio_del_mes(self, anio: int, mes: int) -> int | None:
        """El precio con que se valora la meta del mes: el promedio de sus días hábiles."""
        return precio_promedio_del_mes(self._rangos(), self.precio_venta_coltrade, anio, mes)


class ValorizadaAlPrecioDelDia:
    """Una venta de cualquier canal vale el precio Coltrade del día en que se hizo."""

    @property
    def precio_aplicado(self) -> int | None:
        # El listado lo trae anotado (`precio_dia`); el registro suelto lo busca.
        if 'precio_dia' in self.__dict__:
            return self.precio_dia
        return self.id_producto.precio_en(self.fecha_venta)

    @property
    def total_coltrade(self) -> int | None:
        """Lo que factura la venta. Sin precio, no hay total."""
        precio = self.precio_aplicado
        return None if precio is None else self.cantidad_vendida * precio


class ValorizadaAlPrecioDelMes:
    """
    Una meta de cualquier canal vale el precio del mes: el promedio de sus
    días hábiles, por si el precio cambió a mitad de mes.

    Solo se guardan las unidades: si se guardara el dinero, un cambio de precio
    dejaría la meta desactualizada y el cumplimiento se mediría contra un valor
    que ya no existe.
    """

    @property
    def precio_de_meta(self) -> int | None:
        # El listado lo trae anotado (`precio_mes`); el registro suelto lo calcula.
        if 'precio_mes' in self.__dict__:
            return self.precio_mes
        fija = getattr(self, 'meta_dinero_fija', None)
        if fija is not None and self.meta_cantidad:
            return round(fija / self.meta_cantidad)
        return self.id_producto.precio_del_mes(self.fecha_meta.year, self.fecha_meta.month)

    @property
    def meta_dinero(self) -> int | None:
        """La meta en pesos: la fijada si la tiene; si no, unidades × precio del mes."""
        fija = getattr(self, 'meta_dinero_fija', None)
        if fija is not None:
            return fija
        precio = self.precio_de_meta
        return None if precio is None else self.meta_cantidad * precio


class PrecioPorPeriodo(TimeStampedModel):
    """
    El precio Coltrade de un producto entre dos fechas.

    Sin `hasta`, sigue vigente. Los periodos de un mismo producto no se pisan;
    los días que ninguno cubre valen el precio del producto. Cada canal tiene
    su tabla, como sus productos.
    """

    id_precio = models.AutoField('id del precio', primary_key=True)
    desde = models.DateField('vigente desde')
    hasta = models.DateField(
        'vigente hasta', null=True, blank=True, help_text='Vacío: sigue vigente.'
    )
    precio_venta_coltrade = models.PositiveIntegerField(
        'precio de venta Coltrade', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )

    class Meta:
        abstract = True
        ordering = ('id_producto', '-desde')

    def __str__(self) -> str:
        hasta = self.hasta or 'en adelante'
        return f'{self.id_producto_id} · {self.desde} a {hasta} → {self.precio_venta_coltrade}'


def indice_de_precio(canal: str) -> models.Index:
    """El precio de un día se busca por producto y fecha."""
    return models.Index(fields=['id_producto', 'desde'], name=f'precio_{canal}_prod_desde')


def periodo_valido(canal: str) -> models.CheckConstraint:
    """Un periodo no termina antes de empezar."""
    return models.CheckConstraint(
        condition=Q(hasta__isnull=True) | Q(hasta__gte=F('desde')),
        name=f'precio_{canal}_hasta_desde',
    )


class PuntoVenta(TimeStampedModel):
    """Punto de venta. Su código viene del negocio, no lo genera la base."""

    id_punto_venta = models.CharField('código del punto de venta', max_length=60, primary_key=True)
    nombre_pdv = models.CharField('nombre del punto de venta', max_length=100)
    regional = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'regional', max_length=100, choices=Regional.choices, null=True, blank=True
    )
    materiales = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'materiales', max_length=100, choices=Materiales.choices, null=True, blank=True
    )
    # `db_default` además de `default`: la base pone «sí» aunque quien inserte
    # sea una versión de la app que todavía no conoce la columna.
    asesor_pdv = models.BooleanField(
        'tiene asesor',
        default=True,
        db_default=True,
        help_text='Si el punto de venta tiene asesor. Falso: no tiene.',
    )

    class Meta:
        db_table = 'bi_trade_puntos_venta'
        verbose_name = 'punto de venta'
        verbose_name_plural = 'puntos de venta'
        ordering = ('nombre_pdv',)

    def __str__(self) -> str:
        return f'{self.id_punto_venta} · {self.nombre_pdv}'


class Producto(ConPreciosPorPeriodo, TimeStampedModel):
    """Producto del catálogo, con su precio en Claro y en Coltrade."""

    id_producto = models.CharField('código del producto', max_length=60, primary_key=True)
    nombre_producto = models.CharField('nombre del producto', max_length=60)
    marca = campo_marca('productos_claro')
    precio_venta_claro = models.PositiveIntegerField(
        'precio de venta Claro', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )
    precio_venta_coltrade = models.PositiveIntegerField(
        'precio de venta Coltrade', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )
    puntaje = models.IntegerField('puntaje', null=True, blank=True)
    # Un filtro al importar, no al mostrar: apagarlo no borra ni esconde lo que
    # ya se cargó, solo deja por fuera sus ventas nuevas. Así el histórico de
    # cada mes queda con los productos que contaban entonces. Los del plan
    # Recomiéndame Belkin entran siempre (ver `ProductosQueCuentan`).
    # `db_default` como en `asesor_pdv`: la base pone «sí» aunque inserte una
    # versión de la app que todavía no conoce la columna.
    cuenta_ventas = models.BooleanField(
        'cuenta sus ventas',
        default=True,
        db_default=True,
        help_text='Si sus ventas entran al importar. Falso: se omiten; lo ya cargado se queda.',
    )

    class Meta:
        db_table = 'bi_trade_productos'
        verbose_name = 'producto'
        verbose_name_plural = 'productos'
        ordering = ('nombre_producto',)

    def __str__(self) -> str:
        return f'{self.id_producto} · {self.nombre_producto}'


class PrecioProducto(PrecioPorPeriodo):
    """El precio Coltrade de un producto entre dos fechas."""

    id_producto = models.ForeignKey(
        Producto,
        on_delete=models.CASCADE,
        db_column='id_producto',
        related_name='precios',
        verbose_name='producto',
    )

    class Meta(PrecioPorPeriodo.Meta):
        db_table = 'bi_trade_precios'
        verbose_name = 'precio por periodo'
        verbose_name_plural = 'precios por periodo'
        indexes = [indice_de_precio('claro')]
        constraints = [periodo_valido('claro')]


class Venta(ValorizadaAlPrecioDelDia, TimeStampedModel):
    """Una venta: qué producto, en qué punto, cuándo y cuántas unidades."""

    id_venta = models.AutoField('id de la venta', primary_key=True)
    # `db_column` mantiene el nombre del negocio en la tabla: sin él Django
    # crearía la columna como `id_producto_id`.
    id_producto = models.ForeignKey(
        Producto,
        on_delete=models.PROTECT,
        db_column='id_producto',
        related_name='ventas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVenta,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='ventas',
        verbose_name='punto de venta',
    )
    fecha_venta = models.DateField('fecha de la venta')
    cantidad_vendida = models.PositiveIntegerField('cantidad vendida')

    class Meta:
        db_table = 'bi_trade_ventas'
        verbose_name = 'venta'
        verbose_name_plural = 'ventas'
        ordering = ('-fecha_venta', '-id_venta')

    def __str__(self) -> str:
        return f'{self.fecha_venta} · {self.id_producto_id} × {self.cantidad_vendida}'


class Inventario(TimeStampedModel):
    """Existencias de un producto en un punto de venta.

    Es el stock actual, no un histórico: por eso hay una sola fila por
    producto y punto de venta.
    """

    id_inventario = models.AutoField('id de inventario', primary_key=True)
    id_producto = models.ForeignKey(
        Producto,
        on_delete=models.PROTECT,
        db_column='id_producto',
        related_name='inventarios',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVenta,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='inventarios',
        verbose_name='punto de venta',
    )
    cantidad_inventario = models.PositiveIntegerField('cantidad en inventario')

    class Meta:
        db_table = 'bi_trade_inventario'
        verbose_name = 'inventario'
        verbose_name_plural = 'inventarios'
        unique_together = ('id_producto', 'id_punto_venta')
        ordering = ('id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return f'{self.id_punto_venta_id} · {self.id_producto_id} = {self.cantidad_inventario}'


class MetaComercial(ValorizadaAlPrecioDelMes, TimeStampedModel):
    """Meta de un producto en un punto de venta, en unidades.

    Solo se guardan las unidades: el dinero y los puntos se calculan con el
    precio y el puntaje del producto, igual que el total de una venta. Si se
    guardaran, un cambio de precio dejaría la meta en dinero desactualizada y
    el cumplimiento se mediría contra un valor que ya no existe.

    Se llama `MetaComercial` y no `Meta` porque Django reserva ese nombre para
    la configuración interna de cada modelo. La tabla sí se llama `metas`.

    La excepción es el histórico que venía del Power BI (2025 y 2026 hasta
    octubre): allá la meta se fijó en pesos, con unidades partidas (361,39) y
    a veces con un precio distinto al de la venta. Esa meta guarda sus pesos
    en `meta_dinero_fija` y vale eso, para que el mes cuadre con lo que se
    midió entonces. Cambiarle las unidades, el producto o la fecha la borra:
    desde ahí vale unidades × precio del mes, como cualquier otra.
    """

    id_meta = models.AutoField('id de la meta', primary_key=True)
    id_producto = models.ForeignKey(
        Producto,
        on_delete=models.PROTECT,
        db_column='id_producto',
        related_name='metas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVenta,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='metas',
        verbose_name='punto de venta',
    )
    fecha_meta = models.DateField('fecha de la meta')
    meta_cantidad = models.PositiveIntegerField('meta de unidades')
    meta_dinero_fija = models.PositiveBigIntegerField(
        'meta en dinero fijada',
        null=True,
        blank=True,
        help_text='Vacío: unidades × precio Coltrade del mes.',
    )

    class Meta:
        db_table = 'bi_trade_metas'
        verbose_name = 'meta'
        verbose_name_plural = 'metas'
        # La fecha entra en la llave: sin ella solo cabría una meta por
        # producto y punto, y no se podría medir un periodo contra otro.
        unique_together = ('id_producto', 'id_punto_venta', 'fecha_meta')
        ordering = ('-fecha_meta', 'id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return (
            f'{self.id_punto_venta_id} · {self.id_producto_id} · {self.fecha_meta} '
            f'→ {self.meta_cantidad} u.'
        )

    @property
    def meta_puntos(self) -> int:
        """La meta en puntos. El puntaje es nulable: sin él, no hay puntos."""
        return self.meta_cantidad * (self.id_producto.puntaje or 0)


class Campana(TimeStampedModel):
    """
    Una campaña de tickets: el concurso que premia cumplir la meta diaria.

    Las reglas son datos y no código porque cambian en cada campaña: las
    fechas, cuántas ventas vale un ticket, qué productos dan doble y cuántas
    ventas totales hay que hacer para entrar al sorteo. Dejarlas fijas en el
    programa obligaría a un despliegue cada mes.

    Los productos que dan premio tampoco se deducen del nombre ni de la marca:
    se eligen a mano, porque «Bluelight» o «cargador» son categorías del
    concurso, no del catálogo.
    """

    id_campana = models.AutoField('id de la campaña', primary_key=True)
    nombre = models.CharField('nombre', max_length=120)
    desde = models.DateField('vigente desde')
    hasta = models.DateField('vigente hasta')
    activa = models.BooleanField('activa', default=True)

    # ── Condición para participar ──────────────────────────────────────────
    ventas_minimas = models.PositiveIntegerField(
        'ventas totales mínimas', default=120,
        help_text='Unidades vendidas en toda la campaña para poder participar.',
    )
    tickets_minimos = models.PositiveIntegerField(
        'tickets mínimos', default=3,
        help_text='Tickets acumulados para entrar al sorteo.',
    )

    # ── Doble ticket por productos foco ────────────────────────────────────
    productos_foco = models.ManyToManyField(
        Producto, related_name='campanas_foco', blank=True,
        verbose_name='productos que dan doble ticket',
    )
    foco_minimo = models.PositiveIntegerField(
        'mínimo de productos foco al día', default=5,
        help_text='Unidades de producto foco en un día para duplicar los tickets. 0 lo apaga.',
    )

    # ── Bono por venta alta con cargadores ─────────────────────────────────
    productos_cargador = models.ManyToManyField(
        Producto, related_name='campanas_cargador', blank=True,
        verbose_name='productos que cuentan como cargador',
    )
    bono_ventas = models.PositiveIntegerField('ventas del día para el bono', default=20)
    bono_cargadores = models.PositiveIntegerField('cargadores del día para el bono', default=5)
    bono_tickets = models.PositiveIntegerField(
        'tickets del bono', default=3,
        help_text='Se suman a los de la escala, no la reemplazan. 0 lo apaga.',
    )

    class Meta:
        db_table = 'bi_trade_campanas'
        verbose_name = 'campaña'
        verbose_name_plural = 'campañas'
        ordering = ('-desde', 'nombre')

    def __str__(self) -> str:
        return f'{self.nombre} ({self.desde} a {self.hasta})'

    def clean(self):
        from django.core.exceptions import ValidationError

        if self.desde and self.hasta and self.hasta < self.desde:
            raise ValidationError({'hasta': 'La fecha final no puede ser anterior a la inicial.'})


class EscalaTicket(models.Model):
    """
    Cuántos tickets da un día según las unidades vendidas.

    Se aplica la escala más alta que alcance: con 13 ventas y escalas de
    10, 12 y 15, se ganan los tickets de la de 12.
    """

    id_escala = models.AutoField('id de la escala', primary_key=True)
    campana = models.ForeignKey(
        Campana, on_delete=models.CASCADE, related_name='escalas', verbose_name='campaña'
    )
    ventas = models.PositiveIntegerField('ventas del día')
    tickets = models.PositiveIntegerField('tickets que otorga')

    class Meta:
        db_table = 'bi_trade_escalas_ticket'
        verbose_name = 'escala de tickets'
        verbose_name_plural = 'escalas de tickets'
        unique_together = ('campana', 'ventas')
        ordering = ('campana', 'ventas')

    def __str__(self) -> str:
        return f'{self.ventas} ventas = {self.tickets} ticket(s)'


class Acelerador(models.Model):
    """
    Tickets extra por día cumplido cuando el total de la campaña es alto.

    No premia el día sino el acumulado: al pasar el umbral de ventas totales,
    cada día que ya había ganado tickets suma los del acelerador.
    """

    id_acelerador = models.AutoField('id del acelerador', primary_key=True)
    campana = models.ForeignKey(
        Campana, on_delete=models.CASCADE, related_name='aceleradores', verbose_name='campaña'
    )
    ventas_totales = models.PositiveIntegerField('ventas totales de la campaña')
    tickets_por_dia = models.PositiveIntegerField('tickets extra por día cumplido')

    class Meta:
        db_table = 'bi_trade_aceleradores'
        verbose_name = 'acelerador'
        verbose_name_plural = 'aceleradores'
        unique_together = ('campana', 'ventas_totales')
        ordering = ('campana', 'ventas_totales')

    def __str__(self) -> str:
        return f'{self.ventas_totales} ventas = +{self.tickets_por_dia} por día'


class CanalEnlace(models.TextChoices):
    """Qué abre un enlace público: un tablero, o el formulario del plan."""

    CLARO = 'claro', 'Claro'
    HC = 'hc', 'Homecenter'
    FALABELLA = 'falabella', 'Falabella'
    TMK = 'tmk', 'Tmk Ecommerce Claro'
    #: El tablero del plan Belkin. Con contraseña y de solo lectura, como los de
    #: arriba; no confundir con `BELKIN`, que es su formulario.
    BELKIN_TABLERO = 'belkin_bi', 'Plan Recomiéndame Belkin (tablero)'
    #: Los que escriben: quien los abre diligencia el formulario de un plan.
    PARTNERS = 'partners', 'Plan Partners (formulario)'
    BELKIN = 'belkin', 'Plan Recomiéndame Belkin (formulario)'


#: Los enlaces que abren un formulario: van sin contraseña, solo reciben datos
#: y nunca entran por la puerta del tablero.
CANALES_FORMULARIO = (CanalEnlace.PARTNERS, CanalEnlace.BELKIN)


class EnlacePublico(TimeStampedModel):
    """
    Un enlace para ver el tablero sin cuenta, protegido con contraseña.

    Son dos secretos que no viajan juntos: el `token` va en la URL y dice qué
    enlace es; la contraseña se entrega aparte y prueba que quien lo abre tiene
    permiso. La contraseña se guarda solo como hash —como la de una cuenta—,
    así que se muestra una vez al crear el enlace y nunca más.

    `version` sube cada vez que se regenera la contraseña: los accesos ya
    emitidos llevan la versión con la que se firmaron y dejan de valer.
    """

    id_enlace = models.AutoField('id del enlace', primary_key=True)
    nombre = models.CharField(
        'nombre', max_length=120,
        help_text='Para quién es: «Gerencia Claro», «Regional Norte».',
    )
    token = models.CharField('token de la URL', max_length=64, unique=True)
    #: Vacío en los enlaces del formulario: ese no pide contraseña, porque no
    #: muestra datos, solo recibe lo que la persona diligencia.
    clave_hash = models.CharField('hash de la contraseña', max_length=128, blank=True)
    version = models.PositiveIntegerField('versión de la contraseña', default=1)
    activo = models.BooleanField('activo', default=True)
    expira = models.DateTimeField('expira', null=True, blank=True)
    creado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='enlaces_bi_trade',
        verbose_name='creado por',
    )
    accesos = models.PositiveIntegerField('accesos', default=0)
    ultimo_acceso = models.DateTimeField('último acceso', null=True, blank=True)
    #: Qué tablero abre: Claro, Homecenter, Falabella o Tmk Ecommerce Claro.
    canal = models.CharField(
        'canal', max_length=10, choices=CanalEnlace.choices, default=CanalEnlace.CLARO
    )

    class Meta:
        db_table = 'bi_trade_enlaces_publicos'
        verbose_name = 'enlace público'
        verbose_name_plural = 'enlaces públicos'
        ordering = ('-created_at',)

    def __str__(self) -> str:
        return f'{self.nombre} ({"activo" if self.activo else "revocado"})'

    @property
    def vigente(self) -> bool:
        """Si todavía abre: activo y sin vencer."""
        from django.utils import timezone

        return self.activo and (self.expira is None or self.expira > timezone.now())


# ── Homecenter ─────────────────────────────────────────────────────────────
#
# Homecenter es un canal aparte: sus propias tablas, sin nada compartido con
# Claro. En la base todo lo suyo termina en `_hc`: las tablas y las columnas
# de llave (`id_punto_venta_hc`, `id_producto_hc`, `id_venta_hc`…).
#
# En Python los atributos de llave se llaman igual que en Claro —`id_producto`,
# `id_punto_venta`— y el nombre `_hc` lo pone `db_column`. No es un descuido:
# así el mismo cálculo del tablero, los mismos filtros y las mismas pantallas
# sirven a los dos canales, y lo que se corrija en uno queda corregido en el
# otro. Copiar ese código con otros nombres sería tener dos tableros que con
# el tiempo dejan de dar lo mismo.


class PuntoVentaHc(TimeStampedModel):
    """Una tienda Homecenter. Su código viene del negocio, no lo genera la base."""

    id_punto_venta = models.CharField(
        'código del punto de venta',
        max_length=60,
        primary_key=True,
        db_column='id_punto_venta_hc',
    )
    nombre_pdv = models.CharField('nombre del punto de venta', max_length=100)
    regional = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'regional', max_length=100, choices=RegionalHc.choices, null=True, blank=True
    )
    materiales = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'materiales', max_length=100, choices=Materiales.choices, null=True, blank=True
    )
    categoria = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'categoría', max_length=1, choices=CategoriaHc.choices, null=True, blank=True
    )

    class Meta:
        db_table = 'bi_trade_puntos_venta_hc'
        verbose_name = 'punto de venta Homecenter'
        verbose_name_plural = 'puntos de venta Homecenter'
        ordering = ('nombre_pdv',)

    def __str__(self) -> str:
        return f'{self.id_punto_venta} · {self.nombre_pdv}'


class ProductoHc(ConPreciosPorPeriodo, TimeStampedModel):
    """Producto del catálogo Homecenter, con su precio en Homecenter y en Coltrade.

    Solo el código y el nombre son obligatorios: el catálogo de Homecenter
    llega incompleto y un producto sin marca o sin precio igual se vende. Sin
    precio Coltrade, sus ventas cuentan en unidades pero no suman dinero.
    """

    id_producto = models.CharField(
        'código del producto', max_length=60, primary_key=True, db_column='id_producto_hc'
    )
    ean = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'EAN', max_length=60, null=True, blank=True
    )
    sku_coltrade = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'SKU Coltrade', max_length=60, null=True, blank=True
    )
    nombre_producto = models.CharField('nombre del producto', max_length=60)
    marca = campo_marca('productos_hc')
    precio_venta_coltrade = models.PositiveIntegerField(
        'precio de venta Coltrade',
        null=True,
        blank=True,
        validators=[MaxValueValidator(PRECIO_MAXIMO)],
    )
    precio_venta_hc = models.PositiveIntegerField(
        'precio de venta Homecenter',
        null=True,
        blank=True,
        validators=[MaxValueValidator(PRECIO_MAXIMO)],
    )

    class Meta:
        db_table = 'bi_trade_productos_hc'
        verbose_name = 'producto Homecenter'
        verbose_name_plural = 'productos Homecenter'
        ordering = ('nombre_producto',)

    def __str__(self) -> str:
        return f'{self.id_producto} · {self.nombre_producto}'


class PrecioProductoHc(PrecioPorPeriodo):
    """El precio Coltrade de un producto Homecenter entre dos fechas."""

    id_producto = models.ForeignKey(
        ProductoHc,
        on_delete=models.CASCADE,
        db_column='id_producto_hc',
        related_name='precios',
        verbose_name='producto',
    )

    class Meta(PrecioPorPeriodo.Meta):
        db_table = 'bi_trade_precios_hc'
        verbose_name = 'precio por periodo Homecenter'
        verbose_name_plural = 'precios por periodo Homecenter'
        indexes = [indice_de_precio('hc')]
        constraints = [periodo_valido('hc')]


class VentaHc(ValorizadaAlPrecioDelDia, TimeStampedModel):
    """Una venta en una tienda Homecenter."""

    id_venta = models.AutoField('id de la venta', primary_key=True, db_column='id_venta_hc')
    id_producto = models.ForeignKey(
        ProductoHc,
        on_delete=models.PROTECT,
        db_column='id_producto_hc',
        related_name='ventas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaHc,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_hc',
        related_name='ventas',
        verbose_name='punto de venta',
    )
    fecha_venta = models.DateField('fecha de la venta')
    cantidad_vendida = models.PositiveIntegerField('cantidad vendida')

    class Meta:
        db_table = 'bi_trade_ventas_hc'
        verbose_name = 'venta Homecenter'
        verbose_name_plural = 'ventas Homecenter'
        ordering = ('-fecha_venta', '-id_venta')

    def __str__(self) -> str:
        return f'{self.fecha_venta} · {self.id_producto_id} × {self.cantidad_vendida}'


class InventarioHc(TimeStampedModel):
    """Existencias de un producto en una tienda Homecenter: el stock de hoy."""

    id_inventario = models.AutoField(
        'id de inventario', primary_key=True, db_column='id_inventario_hc'
    )
    id_producto = models.ForeignKey(
        ProductoHc,
        on_delete=models.PROTECT,
        db_column='id_producto_hc',
        related_name='inventarios',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaHc,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_hc',
        related_name='inventarios',
        verbose_name='punto de venta',
    )
    cantidad_inventario = models.PositiveIntegerField('cantidad en inventario')

    class Meta:
        db_table = 'bi_trade_inventario_hc'
        verbose_name = 'inventario Homecenter'
        verbose_name_plural = 'inventarios Homecenter'
        unique_together = ('id_producto', 'id_punto_venta')
        ordering = ('id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return f'{self.id_punto_venta_id} · {self.id_producto_id} = {self.cantidad_inventario}'


#: Tope de la meta de una tienda en un mes: frena un número mal escrito.
META_MAXIMA_PUNTO = 100_000_000_000


class MetaComercialHc(TimeStampedModel):
    """Meta de una tienda Homecenter en un mes, en pesos.

    A diferencia de Claro y los demás canales, en HC la meta no va por
    producto: es lo que debe vender la tienda en el mes, en dinero, de todo lo
    de Coltrade. Así llega de Homecenter (un valor por EAN de tienda y mes), y
    el tablero la mide contra lo vendido en pesos. No tiene unidades ni
    puntos (ver `Canal.meta_por_punto`).

    La fecha solo dice de qué mes es: se guarda el día 1.

    En la base quedan, vacías, las columnas de cuando la meta era por
    producto (`id_producto_hc`, `meta_cantidad`): se dejaron para que el
    backend publicado siguiera andando mientras se desplegaba el cambio.
    """

    id_meta = models.AutoField('id de la meta', primary_key=True, db_column='id_meta_hc')
    id_punto_venta = models.ForeignKey(
        PuntoVentaHc,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_hc',
        related_name='metas',
        verbose_name='punto de venta',
    )
    fecha_meta = models.DateField('fecha de la meta')
    # `db_default`: el backend de antes no conoce la columna y crea metas sin ella.
    total_meta = models.PositiveBigIntegerField(
        'meta en dinero', db_default=0, validators=[MaxValueValidator(META_MAXIMA_PUNTO)]
    )

    class Meta:
        db_table = 'bi_trade_metas_hc'
        verbose_name = 'meta Homecenter'
        verbose_name_plural = 'metas Homecenter'
        unique_together = ('id_punto_venta', 'fecha_meta')
        ordering = ('-fecha_meta', 'id_punto_venta__nombre_pdv')

    def __str__(self) -> str:
        return f'{self.id_punto_venta_id} · {self.fecha_meta:%Y-%m} → $ {self.total_meta}'


# ── Falabella ──────────────────────────────────────────────────────────────
#
# Otro canal aparte, igual que Homecenter: sus propias tablas, sin nada
# compartido con los demás. En la base todo lo suyo termina en `_falabella`:
# las tablas y las columnas de llave (`id_punto_venta_falabella`,
# `id_producto_falabella`, `id_venta_falabella`…).
#
# Los atributos de Python se llaman igual que en Claro por la misma razón que
# en Homecenter: un solo cálculo, unos solos filtros y unas solas pantallas.


class PuntoVentaFalabella(TimeStampedModel):
    """Una tienda Falabella. Su código viene del negocio, no lo genera la base."""

    id_punto_venta = models.CharField(
        'código del punto de venta',
        max_length=60,
        primary_key=True,
        db_column='id_punto_venta_falabella',
    )
    nombre_pdv = models.CharField('nombre del punto de venta', max_length=100)
    regional = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'regional', max_length=100, choices=RegionalFalabella.choices, null=True, blank=True
    )
    materiales = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'materiales', max_length=100, choices=Materiales.choices, null=True, blank=True
    )

    class Meta:
        db_table = 'bi_trade_puntos_venta_falabella'
        verbose_name = 'punto de venta Falabella'
        verbose_name_plural = 'puntos de venta Falabella'
        ordering = ('nombre_pdv',)

    def __str__(self) -> str:
        return f'{self.id_punto_venta} · {self.nombre_pdv}'


class ProductoFalabella(ConPreciosPorPeriodo, TimeStampedModel):
    """Producto del catálogo Falabella, con su precio en Falabella y en Coltrade."""

    id_producto = models.CharField(
        'código del producto', max_length=60, primary_key=True, db_column='id_producto_falabella'
    )
    nombre_producto = models.CharField('nombre del producto', max_length=60)
    marca = campo_marca('productos_falabella')
    precio_venta_falabella = models.PositiveIntegerField(
        'precio de venta Falabella', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )
    precio_venta_coltrade = models.PositiveIntegerField(
        'precio de venta Coltrade', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )

    class Meta:
        db_table = 'bi_trade_productos_falabella'
        verbose_name = 'producto Falabella'
        verbose_name_plural = 'productos Falabella'
        ordering = ('nombre_producto',)

    def __str__(self) -> str:
        return f'{self.id_producto} · {self.nombre_producto}'


class PrecioProductoFalabella(PrecioPorPeriodo):
    """El precio Coltrade de un producto Falabella entre dos fechas."""

    id_producto = models.ForeignKey(
        ProductoFalabella,
        on_delete=models.CASCADE,
        db_column='id_producto_falabella',
        related_name='precios',
        verbose_name='producto',
    )

    class Meta(PrecioPorPeriodo.Meta):
        db_table = 'bi_trade_precios_falabella'
        verbose_name = 'precio por periodo Falabella'
        verbose_name_plural = 'precios por periodo Falabella'
        indexes = [indice_de_precio('falabella')]
        constraints = [periodo_valido('falabella')]


class VentaFalabella(ValorizadaAlPrecioDelDia, TimeStampedModel):
    """Una venta en una tienda Falabella."""

    id_venta = models.AutoField(
        'id de la venta', primary_key=True, db_column='id_venta_falabella'
    )
    id_producto = models.ForeignKey(
        ProductoFalabella,
        on_delete=models.PROTECT,
        db_column='id_producto_falabella',
        related_name='ventas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaFalabella,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_falabella',
        related_name='ventas',
        verbose_name='punto de venta',
    )
    fecha_venta = models.DateField('fecha de la venta')
    cantidad_vendida = models.PositiveIntegerField('cantidad vendida')

    class Meta:
        db_table = 'bi_trade_ventas_falabella'
        verbose_name = 'venta Falabella'
        verbose_name_plural = 'ventas Falabella'
        ordering = ('-fecha_venta', '-id_venta')

    def __str__(self) -> str:
        return f'{self.fecha_venta} · {self.id_producto_id} × {self.cantidad_vendida}'


class InventarioFalabella(TimeStampedModel):
    """Existencias de un producto en una tienda Falabella: el stock de hoy."""

    id_inventario = models.AutoField(
        'id de inventario', primary_key=True, db_column='id_inventario_falabella'
    )
    id_producto = models.ForeignKey(
        ProductoFalabella,
        on_delete=models.PROTECT,
        db_column='id_producto_falabella',
        related_name='inventarios',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaFalabella,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_falabella',
        related_name='inventarios',
        verbose_name='punto de venta',
    )
    cantidad_inventario = models.PositiveIntegerField('cantidad en inventario')

    class Meta:
        db_table = 'bi_trade_inventario_falabella'
        verbose_name = 'inventario Falabella'
        verbose_name_plural = 'inventarios Falabella'
        unique_together = ('id_producto', 'id_punto_venta')
        ordering = ('id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return f'{self.id_punto_venta_id} · {self.id_producto_id} = {self.cantidad_inventario}'


class MetaComercialFalabella(ValorizadaAlPrecioDelMes, TimeStampedModel):
    """Meta de un producto en una tienda Falabella, en unidades.

    Igual que en Claro, solo se guardan las unidades: el dinero sale del precio
    Coltrade del producto. Este canal no mide en puntos.

    La excepción es el histórico que venía del Power BI (2025 y 2026 hasta
    octubre), igual que en Claro y Tmk: allá la meta se fijó en pesos, con
    unidades partidas (0,65) y con un precio de meta distinto al de la venta
    (el Echo Dot a 195.000 cuando se vendía a 128.255). Esa meta guarda sus
    pesos en `meta_dinero_fija` y vale eso, para que el mes cuadre con lo que
    se midió entonces. Cambiarle las unidades, el producto o la fecha la borra:
    desde ahí vale unidades × precio del mes, como cualquier otra.
    """

    id_meta = models.AutoField('id de la meta', primary_key=True, db_column='id_meta_falabella')
    id_producto = models.ForeignKey(
        ProductoFalabella,
        on_delete=models.PROTECT,
        db_column='id_producto_falabella',
        related_name='metas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaFalabella,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_falabella',
        related_name='metas',
        verbose_name='punto de venta',
    )
    fecha_meta = models.DateField('fecha de la meta')
    meta_cantidad = models.PositiveIntegerField('meta de unidades')
    meta_dinero_fija = models.PositiveBigIntegerField(
        'meta en dinero fijada',
        null=True,
        blank=True,
        help_text='Vacío: unidades × precio Coltrade del mes.',
    )

    class Meta:
        db_table = 'bi_trade_metas_falabella'
        verbose_name = 'meta Falabella'
        verbose_name_plural = 'metas Falabella'
        unique_together = ('id_producto', 'id_punto_venta', 'fecha_meta')
        ordering = ('-fecha_meta', 'id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return (
            f'{self.id_punto_venta_id} · {self.id_producto_id} · {self.fecha_meta} '
            f'→ {self.meta_cantidad} u.'
        )


# ── Tmk Ecommerce Claro ──────────────────────────────────────────────────────────────
#
# Otro canal aparte, igual que Homecenter: sus propias tablas, sin nada
# compartido con los demás. En la base todo lo suyo termina en `_tmk`:
# las tablas y las columnas de llave (`id_punto_venta_tmk`,
# `id_producto_tmk`, `id_venta_tmk`…).
#
# Los atributos de Python se llaman igual que en Claro por la misma razón que
# en Homecenter: un solo cálculo, unos solos filtros y unas solas pantallas.


class PuntoVentaTmk(TimeStampedModel):
    """Una tienda Tmk Ecommerce Claro. Su código viene del negocio, no lo genera la base."""

    id_punto_venta = models.CharField(
        'código del punto de venta',
        max_length=60,
        primary_key=True,
        db_column='id_punto_venta_tmk',
    )
    nombre_pdv = models.CharField('nombre del punto de venta', max_length=100)
    regional = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'regional', max_length=100, choices=RegionalTmk.choices, null=True, blank=True
    )
    materiales = models.CharField(  # noqa: DJ001 — nulable a propósito: "sin dato" ≠ ""
        'materiales', max_length=100, choices=Materiales.choices, null=True, blank=True
    )

    class Meta:
        db_table = 'bi_trade_puntos_venta_tmk'
        verbose_name = 'punto de venta Tmk Ecommerce Claro'
        verbose_name_plural = 'puntos de venta Tmk Ecommerce Claro'
        ordering = ('nombre_pdv',)

    def __str__(self) -> str:
        return f'{self.id_punto_venta} · {self.nombre_pdv}'


class ProductoTmk(ConPreciosPorPeriodo, TimeStampedModel):
    """Producto del catálogo Tmk Ecommerce Claro, con su precio en Tmk y en Coltrade."""

    id_producto = models.CharField(
        'código del producto', max_length=60, primary_key=True, db_column='id_producto_tmk'
    )
    nombre_producto = models.CharField('nombre del producto', max_length=60)
    marca = campo_marca('productos_tmk')
    precio_venta_tmk = models.PositiveIntegerField(
        'precio de venta Tmk Ecommerce Claro', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )
    precio_venta_coltrade = models.PositiveIntegerField(
        'precio de venta Coltrade', validators=[MaxValueValidator(PRECIO_MAXIMO)]
    )

    class Meta:
        db_table = 'bi_trade_productos_tmk'
        verbose_name = 'producto Tmk Ecommerce Claro'
        verbose_name_plural = 'productos Tmk Ecommerce Claro'
        ordering = ('nombre_producto',)

    def __str__(self) -> str:
        return f'{self.id_producto} · {self.nombre_producto}'


class PrecioProductoTmk(PrecioPorPeriodo):
    """El precio Coltrade de un producto Tmk entre dos fechas."""

    id_producto = models.ForeignKey(
        ProductoTmk,
        on_delete=models.CASCADE,
        db_column='id_producto_tmk',
        related_name='precios',
        verbose_name='producto',
    )

    class Meta(PrecioPorPeriodo.Meta):
        db_table = 'bi_trade_precios_tmk'
        verbose_name = 'precio por periodo Tmk'
        verbose_name_plural = 'precios por periodo Tmk'
        indexes = [indice_de_precio('tmk')]
        constraints = [periodo_valido('tmk')]


class VentaTmk(ValorizadaAlPrecioDelDia, TimeStampedModel):
    """Una venta en una tienda Tmk Ecommerce Claro."""

    id_venta = models.AutoField(
        'id de la venta', primary_key=True, db_column='id_venta_tmk'
    )
    id_producto = models.ForeignKey(
        ProductoTmk,
        on_delete=models.PROTECT,
        db_column='id_producto_tmk',
        related_name='ventas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaTmk,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_tmk',
        related_name='ventas',
        verbose_name='punto de venta',
    )
    fecha_venta = models.DateField('fecha de la venta')
    cantidad_vendida = models.PositiveIntegerField('cantidad vendida')

    class Meta:
        db_table = 'bi_trade_ventas_tmk'
        verbose_name = 'venta Tmk Ecommerce Claro'
        verbose_name_plural = 'ventas Tmk Ecommerce Claro'
        ordering = ('-fecha_venta', '-id_venta')

    def __str__(self) -> str:
        return f'{self.fecha_venta} · {self.id_producto_id} × {self.cantidad_vendida}'


class InventarioTmk(TimeStampedModel):
    """Existencias de un producto en una tienda Tmk Ecommerce Claro: el stock de hoy."""

    id_inventario = models.AutoField(
        'id de inventario', primary_key=True, db_column='id_inventario_tmk'
    )
    id_producto = models.ForeignKey(
        ProductoTmk,
        on_delete=models.PROTECT,
        db_column='id_producto_tmk',
        related_name='inventarios',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaTmk,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_tmk',
        related_name='inventarios',
        verbose_name='punto de venta',
    )
    cantidad_inventario = models.PositiveIntegerField('cantidad en inventario')

    class Meta:
        db_table = 'bi_trade_inventario_tmk'
        verbose_name = 'inventario Tmk Ecommerce Claro'
        verbose_name_plural = 'inventarios Tmk Ecommerce Claro'
        unique_together = ('id_producto', 'id_punto_venta')
        ordering = ('id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return f'{self.id_punto_venta_id} · {self.id_producto_id} = {self.cantidad_inventario}'


class MetaComercialTmk(ValorizadaAlPrecioDelMes, TimeStampedModel):
    """Meta de un producto en una tienda Tmk Ecommerce Claro, en unidades.

    Igual que en Claro, el dinero sale de las unidades por el precio Coltrade
    del producto. Este canal no mide en puntos.

    La excepción es el histórico que venía del Power BI: allá la meta se fijó
    en pesos, a veces con un precio distinto al de la venta (el Echo Dot a
    207.290 cuando se vendía a 220.525) o con unidades partidas (41,8). Esa
    meta guarda sus pesos en `meta_dinero_fija` y vale eso, para que el mes
    cuadre con lo que se midió entonces. Cambiarle las unidades, el producto o
    la fecha la borra: desde ahí vale unidades × precio, como cualquier otra.
    """

    id_meta = models.AutoField('id de la meta', primary_key=True, db_column='id_meta_tmk')
    id_producto = models.ForeignKey(
        ProductoTmk,
        on_delete=models.PROTECT,
        db_column='id_producto_tmk',
        related_name='metas',
        verbose_name='producto',
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaTmk,
        on_delete=models.PROTECT,
        db_column='id_punto_venta_tmk',
        related_name='metas',
        verbose_name='punto de venta',
    )
    fecha_meta = models.DateField('fecha de la meta')
    meta_cantidad = models.PositiveIntegerField('meta de unidades')
    meta_dinero_fija = models.PositiveBigIntegerField(
        'meta en dinero fijada',
        null=True,
        blank=True,
        help_text='Vacío: unidades × precio Coltrade del mes.',
    )

    class Meta:
        db_table = 'bi_trade_metas_tmk'
        verbose_name = 'meta Tmk Ecommerce Claro'
        verbose_name_plural = 'metas Tmk Ecommerce Claro'
        unique_together = ('id_producto', 'id_punto_venta', 'fecha_meta')
        ordering = ('-fecha_meta', 'id_punto_venta__nombre_pdv', 'id_producto__nombre_producto')

    def __str__(self) -> str:
        return (
            f'{self.id_punto_venta_id} · {self.id_producto_id} · {self.fecha_meta} '
            f'→ {self.meta_cantidad} u.'
        )


# ── Plan Partners ──────────────────────────────────────────────────────────
# El formulario de recomendaciones que antes se llenaba en Microsoft Forms.
# Allá el punto de venta y el producto llegaban pegados en un solo texto
# («Cav Cucuta Centro Av Quinta - C192»); aquí el código es la llave y el
# nombre va aparte, para poder cruzarlos y contarlos sin adivinar.


class RegionalPartner(TimeStampedModel):
    """Regional del plan.

    Es una tabla y no una lista fija en el código porque Trade abre y cierra
    zonas sin esperar un despliegue. En el formulario anterior eran tres
    preguntas distintas («zona sur», «zona norte», «zona costa») que solo
    servían para mostrar los puntos de esa zona.
    """

    id_regional = models.AutoField('id de la regional', primary_key=True)
    nombre = models.CharField('nombre', max_length=80, unique=True)
    activa = models.BooleanField(
        'activa', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )

    class Meta:
        db_table = 'bi_trade_regionales_partners'
        verbose_name = 'regional del plan Partners'
        verbose_name_plural = 'regionales del plan Partners'
        ordering = ('nombre',)

    def __str__(self) -> str:
        return self.nombre


class MarcaPartner(models.TextChoices):
    APPLE = 'Apple', 'Apple'
    HONOR = 'Honor', 'Honor'
    HUAWEI = 'Huawei', 'Huawei'
    MOTOROLA = 'Motorola', 'Motorola'
    OPPO = 'Oppo', 'Oppo'
    REDMI = 'Redmi', 'Redmi'
    SAMSUNG = 'Samsung', 'Samsung'
    TCL = 'TCL', 'TCL'
    TECNO = 'Tecno', 'Tecno'
    VIVO = 'Vivo', 'Vivo'
    ZTE = 'ZTE', 'ZTE'


class PuntoVentaPartner(TimeStampedModel):
    """Punto de venta del plan. Su código viene del negocio («C192»)."""

    id_punto_venta = models.CharField('código del punto de venta', max_length=60, primary_key=True)
    nombre_pdv = models.CharField('nombre del punto de venta', max_length=100)
    id_regional = models.ForeignKey(
        RegionalPartner,
        on_delete=models.PROTECT,
        db_column='id_regional',
        related_name='puntos_venta',
        verbose_name='regional',
    )
    activo = models.BooleanField(
        'activo', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )

    class Meta:
        db_table = 'bi_trade_puntos_venta_partners'
        verbose_name = 'punto de venta del plan Partners'
        verbose_name_plural = 'puntos de venta del plan Partners'
        ordering = ('nombre_pdv',)

    def __str__(self) -> str:
        return f'{self.id_punto_venta} · {self.nombre_pdv}'

    @property
    def etiqueta(self) -> str:
        """Nombre y código juntos, como se ven pegados en el formulario."""
        return f'{self.nombre_pdv} - {self.id_punto_venta}'


class ProductoPartner(TimeStampedModel):
    """Producto que se puede recomendar. El código es el del negocio."""

    id_producto = models.CharField('código del producto', max_length=60, primary_key=True)
    nombre_producto = models.CharField('nombre del producto', max_length=60)
    precio = models.PositiveIntegerField(
        'precio',
        default=0,
        validators=[MaxValueValidator(PRECIO_MAXIMO)],
        help_text='Con este precio se valora lo recomendado en el tablero.',
    )
    activo = models.BooleanField(
        'activo', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )

    class Meta:
        db_table = 'bi_trade_productos_partners'
        verbose_name = 'producto del plan Partners'
        verbose_name_plural = 'productos del plan Partners'
        ordering = ('nombre_producto',)

    def __str__(self) -> str:
        return f'{self.id_producto} · {self.nombre_producto}'

    @property
    def etiqueta(self) -> str:
        """Nombre y código juntos, como se ven pegados en el formulario."""
        return f'{self.nombre_producto} - {self.id_producto}'


class RegistroPartner(TimeStampedModel):
    """Una recomendación registrada por un promotor de marca."""

    id_registro = models.AutoField('id del registro', primary_key=True)
    id_regional = models.ForeignKey(
        RegionalPartner,
        on_delete=models.PROTECT,
        db_column='id_regional',
        related_name='registros',
        verbose_name='regional',
    )
    marca = models.CharField('marca', max_length=60, choices=MarcaPartner.choices)
    # `db_column` mantiene el nombre del negocio en la tabla: sin él Django
    # crearía la columna como `id_punto_venta_id`.
    id_punto_venta = models.ForeignKey(
        PuntoVentaPartner,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='registros',
        verbose_name='punto de venta',
    )
    id_producto = models.ForeignKey(
        ProductoPartner,
        on_delete=models.PROTECT,
        db_column='id_producto',
        related_name='registros',
        verbose_name='producto recomendado',
    )
    fecha_recomendacion = models.DateField('fecha de la recomendación')
    serial = models.CharField('número de serial', max_length=40)
    documento_promotor = models.CharField('documento del promotor de marca', max_length=20)
    factura = models.CharField('factura', max_length=40)
    registrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='registros_partners',
        verbose_name='registrado por',
    )
    #: Por cuál enlace público entró, si no lo cargó alguien con cuenta. Sin
    #: esto, todo lo que llega de afuera queda sin rastro de dónde salió.
    enlace = models.ForeignKey(
        'EnlacePublico',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column='id_enlace',
        related_name='registros_partners',
        verbose_name='enlace público',
    )

    class Meta:
        db_table = 'bi_trade_registros_partners'
        verbose_name = 'registro del plan Partners'
        verbose_name_plural = 'registros del plan Partners'
        ordering = ('-fecha_recomendacion', '-id_registro')
        # El serial no es único —un mismo equipo puede volver a pasar por el
        # plan— pero se busca por él todo el tiempo para revisar repetidos.
        indexes = [models.Index(fields=('serial',), name='bi_trade_partners_serial')]

    def __str__(self) -> str:
        return f'{self.fecha_recomendacion} · {self.serial} · {self.id_producto_id}'


class MetaPartner(TimeStampedModel):
    """
    Meta de unidades de una marca en un punto de venta, mes a mes.

    Sale del Excel que Trade arma cada mes —una fila por CAV y marca— y es
    contra lo que el tablero mide lo que entra por el formulario. Se guarda con
    decimales porque así vienen las metas repartidas del archivo.
    """

    id_meta = models.AutoField('id de la meta', primary_key=True)
    anio = models.PositiveSmallIntegerField('año')
    mes = models.PositiveSmallIntegerField(
        'mes', validators=[MinValueValidator(1), MaxValueValidator(12)]
    )
    id_punto_venta = models.ForeignKey(
        PuntoVentaPartner,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='metas',
        verbose_name='punto de venta',
    )
    marca = models.CharField('marca', max_length=60, choices=MarcaPartner.choices)
    meta_unidades = models.DecimalField('meta de unidades', max_digits=10, decimal_places=2)

    class Meta:
        db_table = 'bi_trade_metas_partners'
        verbose_name = 'meta del plan Partners'
        verbose_name_plural = 'metas del plan Partners'
        unique_together = ('anio', 'mes', 'id_punto_venta', 'marca')
        ordering = ('-anio', '-mes', 'id_punto_venta__nombre_pdv', 'marca')

    def __str__(self) -> str:
        return f'{self.anio}-{self.mes:02d} · {self.id_punto_venta_id} · {self.marca}'


# ── Plan Recomiéndame Belkin ───────────────────────────────────────────────
# El formulario que antes vivía en Microsoft Forms. Allá el punto y el producto
# llegaban pegados con una barra invertida («Cav Andino \ C159», «7020178 \
# Spigen…»); aquí el código es la llave y el nombre va aparte.
#
# El registro no guarda ni la regional ni la categoría: las toma del punto y
# del producto. Si en el catálogo un punto pasa de Zona Norte a Zona Sur, o un
# producto de Case Apple a Lámina, todo lo ya cargado se mueve con él.
#
# Hay dos clases de punto. Los que tienen regional son de Coltrade: su asesor
# recomienda y lo registra en el formulario. Los que no tienen regional son
# «fuera de Coltrade»: no usan el formulario, y lo que cuenta para ellos son las
# ventas de productos Belkin que trae el informe de Claro al importarlo.


class CategoriaPdvBelkin(models.IntegerChoices):
    """
    Categoría del punto para el bono: fija cuántas recomendaciones pide cada
    escalón. La 1 es la que más pide; la 3, la que menos.
    """

    UNO = 1, 'Categoría 1'
    DOS = 2, 'Categoría 2'
    TRES = 3, 'Categoría 3'


class FuenteRegistroBelkin(models.TextChoices):
    """De dónde salió un registro del plan."""

    FORMULARIO = 'formulario', 'Formulario'
    INFORME = 'informe', 'Informe de ventas Claro'


class RegionalBelkin(TimeStampedModel):
    """Regional del plan Belkin: agrupa los puntos de venta en el formulario."""

    id_regional = models.AutoField('id de la regional', primary_key=True)
    nombre = models.CharField('nombre', max_length=80, unique=True)
    activa = models.BooleanField(
        'activa', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )

    class Meta:
        db_table = 'bi_trade_regionales_belkin'
        verbose_name = 'regional del plan Belkin'
        verbose_name_plural = 'regionales del plan Belkin'
        ordering = ('nombre',)

    def __str__(self) -> str:
        return self.nombre


class PuntoVentaBelkin(TimeStampedModel):
    """Punto de venta del plan. Su código es el centro de costos («C159»)."""

    id_punto_venta = models.CharField('centro de costos', max_length=60, primary_key=True)
    nombre_pdv = models.CharField('nombre del punto de venta', max_length=100)
    #: Sin regional, el punto es fuera de Coltrade: sus registros llegan del
    #: informe de ventas, no del formulario.
    id_regional = models.ForeignKey(
        RegionalBelkin,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        db_column='id_regional',
        related_name='puntos_venta',
        verbose_name='regional',
    )
    categoria = models.PositiveSmallIntegerField(
        'categoría',
        choices=CategoriaPdvBelkin.choices,
        null=True,
        blank=True,
        help_text='Fija cuántas recomendaciones pide cada bono. Sin categoría no gana bono.',
    )
    activo = models.BooleanField(
        'activo',
        default=True,
        help_text=(
            'Si se desactiva, deja de aparecer en el formulario y, si es fuera de '
            'Coltrade, deja de tomar ventas del informe.'
        ),
    )

    class Meta:
        db_table = 'bi_trade_puntos_venta_belkin'
        verbose_name = 'punto de venta del plan Belkin'
        verbose_name_plural = 'puntos de venta del plan Belkin'
        ordering = ('nombre_pdv',)

    def __str__(self) -> str:
        return self.etiqueta

    @property
    def etiqueta(self) -> str:
        """Como se leía en el formulario anterior: «Cav Andino \\ C159»."""
        return f'{self.nombre_pdv} \\ {self.id_punto_venta}'


class AsesorApple(TimeStampedModel):
    """
    Asesor Apple de un punto de venta.

    En el formulario anterior el nombre se escribía a mano y el mismo asesor
    llegaba de cinco maneras («Duvan riaño», «DUVAN RIAÑO», «duban riaño»…).
    Con la tabla se elige de una lista: un punto puede tener varios.
    """

    id_asesor = models.AutoField('id del asesor', primary_key=True)
    nombre = models.CharField('nombre y apellido', max_length=120)
    id_punto_venta = models.ForeignKey(
        PuntoVentaBelkin,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='asesores',
        verbose_name='punto de venta',
    )
    activo = models.BooleanField(
        'activo', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )
    # La vigencia en el punto: cuándo empezó y cuándo dejó de ser su asesor.
    # Cuando cambian el asesor de un punto no se le cambia el nombre (eso
    # reescribiría su historial): se cierra el anterior y se abre otro desde
    # esa fecha. Así lo de octubre queda de quien lo hizo en octubre.
    desde = models.DateField(
        'asesor desde', null=True, blank=True, help_text='Vacío: desde antes de llevar fechas.'
    )
    hasta = models.DateField(
        'asesor hasta', null=True, blank=True, help_text='Vacío: sigue siendo asesor del punto.'
    )
    # A quién reemplazó: los asesores que se suceden en un punto forman una
    # cadena sin huecos (uno termina el día antes de que empiece el otro). Un
    # punto con dos asesores a la vez tiene dos cadenas.
    reemplaza = models.OneToOneField(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column='id_asesor_reemplazado',
        related_name='reemplazado_por',
        verbose_name='reemplaza a',
    )

    class Meta:
        db_table = 'asesor_apple'
        verbose_name = 'asesor Apple'
        verbose_name_plural = 'asesores Apple'
        ordering = ('nombre',)

    def __str__(self) -> str:
        return self.nombre

    def vigente_en(self, fecha) -> bool:
        """
        Si era asesor del punto ese día.

        Con `hasta` manda la fecha, aunque ya esté inactivo: el de octubre
        sigue siendo el de octubre. Sin `hasta`, cuenta si sigue activo: los
        asesores de antes de llevar fechas no dicen cuándo se fueron.
        """
        if self.desde and fecha < self.desde:
            return False
        return fecha <= self.hasta if self.hasta else self.activo


class CategoriaBelkin(TimeStampedModel):
    """Categoría de producto: Case Apple, Lámina, Cable, Cargador…"""

    id_categoria = models.AutoField('id de la categoría', primary_key=True)
    nombre = models.CharField('nombre', max_length=60, unique=True)
    activa = models.BooleanField(
        'activa', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )

    class Meta:
        db_table = 'bi_trade_categorias_belkin'
        verbose_name = 'categoría del plan Belkin'
        verbose_name_plural = 'categorías del plan Belkin'
        ordering = ('nombre',)

    def __str__(self) -> str:
        return self.nombre


class ProductoBelkin(TimeStampedModel):
    """Producto Belkin que se puede recomendar. El código es el del negocio."""

    id_producto = models.CharField('código del producto', max_length=60, primary_key=True)
    nombre_producto = models.CharField('nombre del producto', max_length=120)
    id_categoria = models.ForeignKey(
        CategoriaBelkin,
        on_delete=models.PROTECT,
        db_column='id_categoria',
        related_name='productos',
        verbose_name='categoría',
    )
    activo = models.BooleanField(
        'activo', default=True, help_text='Si se desactiva, deja de aparecer en el formulario.'
    )

    class Meta:
        db_table = 'bi_trade_productos_belkin'
        verbose_name = 'producto del plan Belkin'
        verbose_name_plural = 'productos del plan Belkin'
        ordering = ('nombre_producto',)

    def __str__(self) -> str:
        return self.etiqueta

    @property
    def etiqueta(self) -> str:
        """Como se leía en el formulario anterior: «7020178 \\ Spigen…»."""
        return f'{self.id_producto} \\ {self.nombre_producto}'


class RegistroBelkin(TimeStampedModel):
    """
    Una recomendación de producto Belkin hecha por un asesor Apple.

    Cada registro es una unidad. Los del formulario los carga el asesor; los
    del informe son las ventas de un punto fuera de Coltrade, una fila por
    unidad vendida, y se reemplazan cada vez que se vuelve a importar el mes.
    """

    id_registro = models.AutoField('id del registro', primary_key=True)
    id_punto_venta = models.ForeignKey(
        PuntoVentaBelkin,
        on_delete=models.PROTECT,
        db_column='id_punto_venta',
        related_name='registros',
        verbose_name='punto de venta',
    )
    #: Opcional: el punto puede no tener asesores cargados todavía.
    id_asesor = models.ForeignKey(
        AsesorApple,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        db_column='id_asesor',
        related_name='registros',
        verbose_name='asesor Apple',
    )
    id_producto = models.ForeignKey(
        ProductoBelkin,
        on_delete=models.PROTECT,
        db_column='id_producto',
        related_name='registros',
        verbose_name='producto recomendado',
    )
    fecha_recomendacion = models.DateField('fecha de la recomendación')
    observacion = models.TextField('observación', blank=True, default='')
    # `db_default` además de `default`: la base pone «formulario» aunque quien
    # inserte sea una versión de la app que todavía no conoce la columna.
    fuente = models.CharField(
        'fuente',
        max_length=20,
        choices=FuenteRegistroBelkin.choices,
        default=FuenteRegistroBelkin.FORMULARIO,
        db_default=FuenteRegistroBelkin.FORMULARIO,
    )
    registrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='registros_belkin',
        verbose_name='registrado por',
    )
    #: Por cuál enlace público entró, si no lo cargó alguien con cuenta.
    enlace = models.ForeignKey(
        'EnlacePublico',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column='id_enlace',
        related_name='registros_belkin',
        verbose_name='enlace público',
    )

    class Meta:
        db_table = 'bi_trade_registros_belkin'
        verbose_name = 'registro del plan Belkin'
        verbose_name_plural = 'registros del plan Belkin'
        ordering = ('-fecha_recomendacion', '-id_registro')

    def __str__(self) -> str:
        return f'{self.fecha_recomendacion} · {self.id_punto_venta_id} · {self.id_producto_id}'
