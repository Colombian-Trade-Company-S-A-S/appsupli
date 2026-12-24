"""
Objetivos y KPIs de Supli Performance.

El modelo es el de la especificación técnica INT-TEC-ET-001 §4, traído a las
convenciones de este proyecto: en vez de un esquema aparte con DDL a mano, son
modelos de Django en la misma base, con migraciones y con `TimeStampedModel`
para la auditoría de fechas.

    Periodo    → el mes de medición y su estado (definición → medición → cerrado)
    Objetivo   → lo que se define para una persona en un mes (Fase 1), que ella
                 acepta o rechaza con un motivo (HistorialObjetivo)
    Resultado  → el % de cumplimiento registrado y su validación (Fase 2)
    Evidencia  → el soporte de ese resultado (Fase 2)
    PlanObjetivo → cómo se va a cumplir el objetivo: sus focos, los riesgos,
                 las peticiones de apoyo y el cierre del mes (ver `plan.py`)
    GranObjetivo → el roadmap: grandes objetivos de corto, mediano y largo
                 plazo, con sus hitos en la línea de tiempo (ver `roadmap.py`)

La jerarquía no se reconstruye: quién es jefe de quién sale de `User.manager`,
igual que en el módulo de valoración.
"""
from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from apps.core.models import TimeStampedModel


class EstadoPeriodo(models.TextChoices):
    DEFINICION = 'definicion', 'En definición'
    EN_MEDICION = 'en_medicion', 'En medición'
    CERRADO = 'cerrado', 'Cerrado'


class TipoMedicion(models.TextChoices):
    """
    Cómo se mide el cumplimiento.

    Desde octubre de 2026 hay un único criterio para toda la organización: el
    % de cumplimiento, de 0 a 100, que registra el colaborador con su evidencia
    y aprueba su jefe. Las métricas no son homogéneas entre operaciones, así
    que el sistema ya no lo calcula. Los otros tipos quedan solo para leer los
    objetivos que se definieron con la metodología anterior.
    """

    PORCENTAJE = 'porcentaje', 'Porcentaje de cumplimiento'
    BINARIO = 'binario', 'Cumple o no cumple'
    PROPORCIONAL = 'proporcional', 'Meta a alcanzar'
    PROPORCIONAL_INVERSO = 'proporcional_inverso', 'Meta a reducir'
    CUALITATIVA = 'cualitativa', 'Cualitativa — entregables / hitos (2 criterios)'
    FORMULA = 'formula', 'Cálculo personalizado'


class Semaforo(models.TextChoices):
    """El color del cumplimiento. Cortes definidos por People (A2)."""

    VERDE = 'verde', 'En meta'
    NARANJA = 'naranja', 'En riesgo'
    ROJO = 'rojo', 'Brecha'


class Unidad(models.TextChoices):
    UNIDADES = 'unidades', 'Unidades'
    PESOS = 'peso', '$ (pesos)'
    PORCENTAJE = 'porcentaje', '%'
    DIAS = 'dias', 'Días'
    SI_NO = 'si_no', 'Sí / No'


class EstadoObjetivo(models.TextChoices):
    BORRADOR = 'borrador', 'Borrador'
    ACTIVO = 'activo', 'Activo'
    CONGELADO = 'congelado', 'Congelado'


class EstadoValidacion(models.TextChoices):
    PENDIENTE = 'pendiente', 'Pendiente'
    VALIDADO = 'validado', 'Validado'
    RECHAZADO = 'rechazado', 'Rechazado'


class EstadoAceptacion(models.TextChoices):
    """
    Lo que respondió el colaborador al objetivo que le asignaron.

    Lo acepta o lo rechaza con un motivo; si lo rechaza, el jefe lo corrige y
    vuelve a quedar por aceptar. Cualquier cambio del jefe lo devuelve a
    «por aceptar»: lo que se aceptó ya no es lo que dice la fila.
    """

    PENDIENTE = 'pendiente', 'Por aceptar'
    ACEPTADO = 'aceptado', 'Aceptado'
    RECHAZADO = 'rechazado', 'Rechazado'


class TipoEvidencia(models.TextChoices):
    ARCHIVO = 'archivo', 'Archivo'
    LINK = 'link', 'Enlace'
    ACTA = 'acta', 'Acta'
    REPORTE = 'reporte', 'Reporte'
    PROYECTO = 'proyecto', 'Proyecto'
    BASE_DATOS = 'base_datos', 'Base de datos'
    OTRO = 'otro', 'Otro'


#: Tope de objetivos por persona y mes (regla de negocio 2 de la especificación).
MAXIMO_OBJETIVOS = 6

#: La ponderación de una persona en un mes debe sumar esto para poder medir.
PONDERACION_COMPLETA = 100

#: El % de cumplimiento que se registra va de 0 a esto: no hay sobrecumplimiento.
CUMPLIMIENTO_MAXIMO = 100


class Periodo(TimeStampedModel):
    """
    El mes de medición.

    Controla el abrir y el congelar: mientras está en definición se editan los
    objetivos; al pasar a medición quedan congelados y ya no se tocan.
    """

    periodo = models.DateField('periodo', unique=True, help_text='Primer día del mes.')
    estado = models.CharField(
        'estado', max_length=20, choices=EstadoPeriodo.choices, default=EstadoPeriodo.DEFINICION
    )
    abierto_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='periodos_abiertos',
        verbose_name='abierto por',
    )
    fecha_apertura = models.DateTimeField('fecha de apertura', null=True, blank=True)
    fecha_cierre = models.DateTimeField('fecha de cierre', null=True, blank=True)

    # ── Excepción de edición (A9) ────────────────────────────────────────
    # Los objetivos de un mes se congelan solos cuando el mes empieza. People
    # puede reabrir la edición hasta una fecha (y ampliarla si hace falta), sin
    # autorización del CEO; queda registrado quién la habilitó, cuándo y por qué.
    edicion_habilitada = models.BooleanField('edición habilitada por excepción', default=False)
    edicion_hasta = models.DateField(
        'edición habilitada hasta',
        null=True,
        blank=True,
        help_text='Último día de la excepción, incluido. Después el mes se vuelve a congelar solo.',
    )
    habilitada_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='periodos_habilitados',
        verbose_name='habilitada por',
    )
    fecha_habilitacion = models.DateTimeField('fecha de la habilitación', null=True, blank=True)
    motivo_habilitacion = models.TextField('motivo de la habilitación', blank=True)

    class Meta:
        verbose_name = 'periodo'
        verbose_name_plural = 'periodos'
        ordering = ('-periodo',)

    def __str__(self) -> str:
        return self.periodo.strftime('%Y-%m')

    @property
    def en_definicion(self) -> bool:
        return self.estado == EstadoPeriodo.DEFINICION


class Objetivo(TimeStampedModel):
    """
    Un objetivo con su KPI, para una persona y un mes.

    Objetivo y KPI viven en la misma fila, como en la especificación y en el
    mockup aprobado: un objetivo se mide con un indicador. El peso pondera la
    fila, y la suma de los pesos de una persona en un mes debe dar 100.

    Unidad, meta, umbral, sobrecumplimiento y fórmula son de la metodología
    anterior: los objetivos nuevos se miden en % y los dejan vacíos.
    """

    colaborador = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='objetivos',
        verbose_name='colaborador',
    )
    registrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='objetivos_registrados',
        verbose_name='registrado por',
        help_text='El jefe o People: el colaborador nunca define su objetivo.',
    )
    periodo = models.DateField('periodo', help_text='Primer día del mes.')
    objetivo = models.TextField('objetivo')
    kpi = models.TextField('KPI / indicador')
    peso = models.DecimalField(
        'peso (%)', max_digits=5, decimal_places=2, validators=[MinValueValidator(0.01)]
    )
    tipo_medicion = models.CharField(
        'tipo de medición',
        max_length=30,
        choices=TipoMedicion.choices,
        default=TipoMedicion.PORCENTAJE,
    )
    unidad = models.CharField('unidad', max_length=20, choices=Unidad.choices, blank=True)
    meta_valor = models.DecimalField(
        'meta', max_digits=14, decimal_places=2, null=True, blank=True,
        help_text='Obligatoria salvo en los objetivos binarios.',
    )
    umbral_cumplimiento = models.DecimalField(
        'umbral de cumplimiento', max_digits=14, decimal_places=2, null=True, blank=True,
        help_text='Desde dónde cuenta como cumplido. Alimenta el semáforo.',
    )
    permite_sobrecumplimiento = models.BooleanField('permite superar el 100%', default=False)
    tope_cumplimiento = models.DecimalField(
        'tope de cumplimiento', max_digits=6, decimal_places=2, default=100,
        help_text='Se aplica cuando el objetivo no permite sobrecumplimiento.',
    )
    formula = models.TextField(
        'fórmula', blank=True, help_text='Solo cuando el tipo de medición es «fórmula».'
    )
    fuente_datos = models.TextField('fuente de los datos', blank=True)
    responsable_resultado = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='objetivos_a_cargo',
        verbose_name='responsable del resultado',
        help_text='Siempre el jefe directo del colaborador.',
    )
    estado = models.CharField(
        'estado', max_length=20, choices=EstadoObjetivo.choices, default=EstadoObjetivo.BORRADOR
    )
    # Vacío (`None`) en los objetivos de antes de la aceptación (octubre y
    # noviembre de 2026): nadie los aceptó ni los rechazó, y no se les pide
    # ahora. Es a propósito: `None` dice «no aplica», distinto de cualquiera de
    # los estados. El `db_default` cubre lo que se inserte sin pasar por este
    # modelo (por ejemplo, una versión anterior del backend durante un deploy).
    estado_aceptacion = models.CharField(  # noqa: DJ001
        'aceptación del colaborador',
        max_length=20,
        choices=EstadoAceptacion.choices,
        default=EstadoAceptacion.PENDIENTE,
        db_default=EstadoAceptacion.PENDIENTE,
        null=True,
        blank=True,
    )

    class Meta:
        verbose_name = 'objetivo'
        verbose_name_plural = 'objetivos'
        ordering = ('-periodo', 'colaborador_id', '-peso')
        indexes = [models.Index(fields=('colaborador', 'periodo'), name='ix_obj_colab_periodo')]

    def __str__(self) -> str:
        return f'{self.objetivo[:40]} · {self.periodo:%Y-%m}'

    @property
    def congelado(self) -> bool:
        return self.estado == EstadoObjetivo.CONGELADO


class Resultado(TimeStampedModel):
    """
    El cumplimiento del objetivo en el mes.

    `porcentaje_cumplimiento` lo registra quien carga el resultado, de 0 a 100,
    con la evidencia que lo soporta; el jefe revisa esa evidencia y lo aprueba.
    `resultado_ejecutado` es de la metodología anterior, cuando el sistema
    calculaba el % a partir de lo ejecutado: solo queda en los registros viejos.
    """

    objetivo = models.OneToOneField(
        Objetivo, on_delete=models.CASCADE, related_name='resultado', verbose_name='objetivo'
    )
    resultado_ejecutado = models.DecimalField(
        'resultado ejecutado', max_digits=14, decimal_places=2, null=True, blank=True
    )
    porcentaje_cumplimiento = models.DecimalField(
        '% de cumplimiento', max_digits=8, decimal_places=2, null=True, blank=True
    )
    cargado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='resultados_cargados',
        verbose_name='cargado por',
    )
    fecha_carga = models.DateTimeField('fecha de carga', null=True, blank=True)
    estado_validacion = models.CharField(
        'estado de validación',
        max_length=20,
        choices=EstadoValidacion.choices,
        default=EstadoValidacion.PENDIENTE,
    )
    validado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='resultados_validados',
        verbose_name='validado por',
    )
    fecha_validacion = models.DateTimeField('fecha de validación', null=True, blank=True)
    observacion = models.TextField('observación', blank=True)
    # El comentario del jefe sobre lo cargado, aparte de la observación de quien
    # lo cargó. Se escribe al aprobar, al devolver o solo como feedback.
    feedback = models.TextField('feedback del jefe', blank=True)
    feedback_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='feedbacks_dados',
        verbose_name='feedback de',
    )
    feedback_fecha = models.DateTimeField('fecha del feedback', null=True, blank=True)

    class Meta:
        verbose_name = 'resultado'
        verbose_name_plural = 'resultados'

    def __str__(self) -> str:
        return f'Resultado de {self.objetivo_id}'


class Evidencia(TimeStampedModel):
    """
    El soporte del resultado. **Fase 2**: la tabla queda lista desde ahora.

    Por ahora es un enlace (`link_soporte`), como define la especificación: el
    disco de Render es efímero y los soportes de la compañía ya viven en Drive
    y SharePoint.
    """

    resultado = models.ForeignKey(
        Resultado, on_delete=models.CASCADE, related_name='evidencias', verbose_name='resultado'
    )
    tipo = models.CharField('tipo', max_length=20, choices=TipoEvidencia.choices, blank=True)
    nombre = models.CharField('nombre', max_length=200, blank=True)
    link_soporte = models.URLField('enlace del soporte', max_length=500, blank=True)

    class Meta:
        verbose_name = 'evidencia'
        verbose_name_plural = 'evidencias'
        ordering = ('-created_at',)

    def __str__(self) -> str:
        return self.nombre or self.link_soporte


class AccionObjetivo(models.TextChoices):
    ASIGNADO = 'asignado', 'Objetivo asignado'
    CORREGIDO = 'corregido', 'Objetivo corregido'
    ACEPTADO = 'aceptado', 'Aceptado'
    RECHAZADO = 'rechazado', 'Rechazado'
    # La edición de un mes ya congelado, con el permiso que aprobó People
    # (ver `SolicitudEdicion`).
    EDITADO = 'editado', 'Editado con permiso'


class HistorialObjetivo(TimeStampedModel):
    """
    Cada paso de la aceptación del objetivo: quién lo asignó o lo corrigió, y si
    el colaborador lo aceptó o lo rechazó y por qué.

    Guarda el texto, el KPI y el peso de ese momento: así se ve qué fue lo que
    se rechazó aunque el jefe ya lo haya cambiado.
    """

    objetivo = models.ForeignKey(
        Objetivo, on_delete=models.CASCADE, related_name='historial', verbose_name='objetivo'
    )
    accion = models.CharField('acción', max_length=20, choices=AccionObjetivo.choices)
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='historial_objetivos',
        verbose_name='autor',
    )
    comentario = models.TextField('comentario o motivo', blank=True)
    texto_objetivo = models.TextField('objetivo en ese momento')
    kpi = models.TextField('KPI en ese momento')
    peso = models.DecimalField('peso en ese momento', max_digits=5, decimal_places=2)

    class Meta:
        verbose_name = 'paso de la aceptación'
        verbose_name_plural = 'historial de objetivos'
        ordering = ('created_at', 'id')

    def __str__(self) -> str:
        return f'{self.get_accion_display()} · objetivo {self.objetivo_id}'


class EstadoSolicitudEdicion(models.TextChoices):
    PENDIENTE = 'pendiente', 'Por aprobar'
    APROBADA = 'aprobada', 'Aprobada'
    RECHAZADA = 'rechazada', 'No aceptada'
    USADA = 'usada', 'Editado'


class SolicitudEdicion(TimeStampedModel):
    """
    El pedido de editar un objetivo cuyo mes ya se congeló.

    Lo hace el jefe (o People, o un administrador) con el botón «Editar» de la
    fila; lo aprueba o lo rechaza quien tiene el permiso de aprobar ediciones.
    Aprobado, quien lo pidió puede editar el objetivo una sola vez: al guardar,
    la solicitud queda «usada» con cómo estaba el objetivo antes y cómo quedó.
    Las reglas viven en `edicion.py`.
    """

    objetivo = models.ForeignKey(
        Objetivo,
        on_delete=models.CASCADE,
        related_name='solicitudes_edicion',
        verbose_name='objetivo',
    )
    solicitado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='solicitudes_edicion_hechas',
        verbose_name='solicitado por',
    )
    motivo = models.TextField('motivo', blank=True)
    estado = models.CharField(
        'estado',
        max_length=20,
        choices=EstadoSolicitudEdicion.choices,
        default=EstadoSolicitudEdicion.PENDIENTE,
    )
    resuelta_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='solicitudes_edicion_resueltas',
        verbose_name='aprobada o rechazada por',
    )
    fecha_resolucion = models.DateTimeField('fecha de la respuesta', null=True, blank=True)
    comentario_resolucion = models.TextField('comentario de quien respondió', blank=True)
    fecha_edicion = models.DateTimeField('fecha de la edición', null=True, blank=True)
    # El objetivo, el KPI, el peso y la fuente antes y después de la edición:
    # `{objetivo, kpi, peso, fuente_datos}`. Vacíos hasta que se usa el permiso.
    antes = models.JSONField('antes de la edición', null=True, blank=True)
    despues = models.JSONField('después de la edición', null=True, blank=True)

    class Meta:
        verbose_name = 'solicitud de edición'
        verbose_name_plural = 'solicitudes de edición'
        ordering = ('-created_at', '-id')
        constraints = [
            # Una sola abierta (por aprobar o aprobada sin usar) por objetivo:
            # así dos clics seguidos no dejan dos solicitudes.
            models.UniqueConstraint(
                fields=('objetivo',),
                condition=models.Q(estado__in=('pendiente', 'aprobada')),
                name='uq_solicitud_edicion_abierta',
            ),
        ]

    def __str__(self) -> str:
        return f'Edición {self.get_estado_display().lower()} · objetivo {self.objetivo_id}'


class AccionHistorial(models.TextChoices):
    CARGADO = 'cargado', 'Resultado cargado'
    CORREGIDO = 'corregido', 'Resultado corregido'
    VALIDADO = 'validado', 'Validado'
    RECHAZADO = 'rechazado', 'Rechazado'
    FEEDBACK = 'feedback', 'Feedback'


class HistorialResultado(TimeStampedModel):
    """
    Cada paso del resultado: quién lo cargó o corrigió, quién lo validó o lo
    devolvió y por qué, y los comentarios del jefe.

    El `Resultado` guarda solo el último estado; esto es lo que permite ver,
    por ejemplo, el motivo de un rechazo después de que el colaborador ya
    corrigió. Se guarda el valor y el % de ese momento para que el registro no
    cambie cuando el resultado cambie.
    """

    resultado = models.ForeignKey(
        Resultado, on_delete=models.CASCADE, related_name='historial', verbose_name='resultado'
    )
    accion = models.CharField('acción', max_length=20, choices=AccionHistorial.choices)
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='historial_resultados',
        verbose_name='autor',
    )
    comentario = models.TextField('comentario', blank=True)
    resultado_ejecutado = models.DecimalField(
        'resultado ejecutado', max_digits=14, decimal_places=2, null=True, blank=True
    )
    porcentaje_cumplimiento = models.DecimalField(
        '% de cumplimiento', max_digits=8, decimal_places=2, null=True, blank=True
    )
    # Las evidencias de ese momento ([{nombre, link_soporte}]). `None` en los
    # registros armados antes de que se guardaran: no se sabe cuáles eran.
    evidencias = models.JSONField('evidencias', null=True, blank=True)

    class Meta:
        verbose_name = 'registro del historial'
        verbose_name_plural = 'historial de resultados'
        ordering = ('created_at', 'id')

    def __str__(self) -> str:
        return f'{self.get_accion_display()} · resultado {self.resultado_id}'

    @classmethod
    def registrar(cls, resultado, accion: str, autor, comentario: str = '') -> 'HistorialResultado':
        """
        Deja el paso en el historial, con el % y las evidencias de ese momento.

        Sin autor es el sistema: lo que aprobó porque venció el plazo.
        """
        return cls.objects.create(
            resultado=resultado,
            accion=accion,
            autor=autor,
            comentario=comentario or '',
            porcentaje_cumplimiento=resultado.porcentaje_cumplimiento,
            evidencias=[
                {'nombre': nombre, 'link_soporte': link}
                for nombre, link in resultado.evidencias.values_list('nombre', 'link_soporte')
            ],
        )


# ── Plan del objetivo ──────────────────────────────────────────────────────
#
# Cómo se va a cumplir cada objetivo del mes: hasta cinco focos, los riesgos,
# las peticiones de apoyo a otras áreas y un cierre corto con lo que funcionó
# y lo que se ajusta. Es del framework «Plan del objetivo» de People
# (noviembre de 2026). Las reglas viven en `plan.py`.

#: Cuántos focos puede tener un plan. Un foco es el cómo, no una tarea: las
#: tareas siguen en Planner.
MAXIMO_FOCOS = 5


class EstadoFoco(models.TextChoices):
    NO_INICIADO = 'no_iniciado', 'No iniciado'
    EN_CURSO = 'en_curso', 'En curso'
    COMPLETADO = 'completado', 'Completado'
    NO_REALIZADO = 'no_realizado', 'No realizado'


class PlanObjetivo(TimeStampedModel):
    """
    El plan de un objetivo del mes: uno por objetivo, no por persona.

    Nace con el primer foco o con los riesgos. Su estado sale de los focos
    (`plan.estado_del_plan`): sin focos, «sin plan»; con todos completados,
    «ejecutado»; cerrado, cuando el dueño hizo el cierre del mes.
    """

    objetivo = models.OneToOneField(
        Objetivo, on_delete=models.CASCADE, related_name='plan', verbose_name='objetivo'
    )
    riesgos = models.TextField('riesgos que vemos', blank=True)
    cerrado = models.BooleanField('cerrado', default=False)
    funciono = models.TextField('qué funcionó', blank=True)
    ajustes = models.TextField('qué ajustamos', blank=True)
    cerrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='planes_cerrados',
        verbose_name='cerrado por',
    )
    fecha_cierre = models.DateTimeField('fecha del cierre', null=True, blank=True)

    class Meta:
        verbose_name = 'plan del objetivo'
        verbose_name_plural = 'planes de los objetivos'

    def __str__(self) -> str:
        return f'Plan del objetivo {self.objetivo_id}'


class FocoPlan(TimeStampedModel):
    """
    Uno de los cómo del plan: qué se va a lograr, quién responde y para cuándo.

    `fecha_original` es la primera fecha que tuvo: se conserva aunque se
    reprograme. Los focos copiados del mes anterior llegan sin fecha.
    """

    plan = models.ForeignKey(
        PlanObjetivo, on_delete=models.CASCADE, related_name='focos', verbose_name='plan'
    )
    descripcion = models.TextField('descripción')
    responsable = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='focos_a_cargo',
        verbose_name='responsable',
    )
    fecha = models.DateField('fecha compromiso', null=True, blank=True)
    fecha_original = models.DateField('fecha original', null=True, blank=True)
    estado = models.CharField(
        'estado', max_length=20, choices=EstadoFoco.choices, default=EstadoFoco.NO_INICIADO
    )
    motivo_no_realizado = models.TextField('por qué no se realizó', blank=True)
    orden = models.PositiveSmallIntegerField('orden', default=0)

    class Meta:
        verbose_name = 'foco del plan'
        verbose_name_plural = 'focos de los planes'
        ordering = ('orden', 'id')

    def __str__(self) -> str:
        return self.descripcion[:60]


class ReprogramacionFoco(TimeStampedModel):
    """
    Cada cambio de fecha de un foco, con su motivo.

    Si la fecha nueva cae en el mes siguiente, el foco pasa al plan de un
    objetivo de ese mes: `plan_anterior` dice de cuál venía.
    """

    foco = models.ForeignKey(
        FocoPlan, on_delete=models.CASCADE, related_name='reprogramaciones', verbose_name='foco'
    )
    fecha_anterior = models.DateField('fecha anterior', null=True, blank=True)
    fecha_nueva = models.DateField('fecha nueva')
    motivo = models.TextField('motivo')
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reprogramaciones_de_focos',
        verbose_name='autor',
    )
    plan_anterior = models.ForeignKey(
        PlanObjetivo,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='focos_trasladados',
        verbose_name='plan del que salió',
    )

    class Meta:
        verbose_name = 'reprogramación de un foco'
        verbose_name_plural = 'reprogramaciones de focos'
        ordering = ('created_at', 'id')

    def __str__(self) -> str:
        return f'{self.fecha_anterior} → {self.fecha_nueva} · foco {self.foco_id}'


class ComentarioPlan(TimeStampedModel):
    """Lo que comenta el líder (o el dueño, o People) sobre el plan o sobre un foco."""

    plan = models.ForeignKey(
        PlanObjetivo, on_delete=models.CASCADE, related_name='comentarios', verbose_name='plan'
    )
    foco = models.ForeignKey(
        FocoPlan,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='comentarios',
        verbose_name='foco',
    )
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='comentarios_de_planes',
        verbose_name='autor',
    )
    texto = models.TextField('comentario')

    class Meta:
        verbose_name = 'comentario del plan'
        verbose_name_plural = 'comentarios de los planes'
        ordering = ('created_at', 'id')

    def __str__(self) -> str:
        return self.texto[:60]


class EstadoApoyo(models.TextChoices):
    RECIBIDO = 'recibido', 'Recibido'
    EN_REVISION = 'en_revision', 'En revisión'
    DERIVADO = 'derivado', 'Derivado al área'
    RESUELTO = 'resuelto', 'Resuelto'


class PeticionApoyo(TimeStampedModel):
    """
    Lo que el dueño del plan necesita de otra área para cumplir el objetivo.

    La recibe el líder de quien la pide (`destinatario`). Si en dos días
    hábiles no la atiende, escala a su jefe (`escalado_a`): ver
    `plan.escalar_apoyos`.
    """

    plan = models.ForeignKey(
        PlanObjetivo, on_delete=models.CASCADE, related_name='apoyos', verbose_name='plan'
    )
    foco = models.ForeignKey(
        FocoPlan,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='apoyos',
        verbose_name='foco relacionado',
    )
    solicitado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='apoyos_pedidos',
        verbose_name='solicitado por',
    )
    area = models.ForeignKey(
        'accounts.Area',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='apoyos_pedidos',
        verbose_name='área a la que se le pide apoyo',
    )
    necesito = models.TextField('qué se necesita')
    fecha_limite = models.DateField('para cuándo')
    estado = models.CharField(
        'estado', max_length=20, choices=EstadoApoyo.choices, default=EstadoApoyo.RECIBIDO
    )
    destinatario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='apoyos_recibidos',
        verbose_name='lo recibe',
        help_text='El líder de quien lo pide, cuando lo pidió.',
    )
    escalado_a = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='apoyos_escalados',
        verbose_name='escalado a',
    )
    fecha_escalamiento = models.DateTimeField('fecha del escalamiento', null=True, blank=True)
    atendido_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='apoyos_atendidos',
        verbose_name='atendido por',
    )
    respuesta = models.TextField('respuesta', blank=True)
    fecha_respuesta = models.DateTimeField('fecha de la última respuesta', null=True, blank=True)

    class Meta:
        verbose_name = 'petición de apoyo'
        verbose_name_plural = 'peticiones de apoyo'
        ordering = ('-created_at', '-id')

    def __str__(self) -> str:
        return self.necesito[:60]


class AccionPlan(models.TextChoices):
    FOCO_AGREGADO = 'foco_agregado', 'Agregó un foco'
    FOCO_EDITADO = 'foco_editado', 'Editó un foco'
    FOCO_ESTADO = 'foco_estado', 'Cambió el estado de un foco'
    FOCO_REPROGRAMADO = 'foco_reprogramado', 'Reprogramó un foco'
    FOCO_TRASLADADO = 'foco_trasladado', 'Pasó un foco al mes siguiente'
    FOCO_RECIBIDO = 'foco_recibido', 'Recibió un foco del mes anterior'
    FOCO_QUITADO = 'foco_quitado', 'Quitó un foco'
    COPIADO = 'copiado', 'Copió los focos del mes anterior'
    RIESGOS = 'riesgos', 'Actualizó los riesgos'
    APOYO_PEDIDO = 'apoyo_pedido', 'Pidió apoyo'
    APOYO_ATENDIDO = 'apoyo_atendido', 'Atendió una petición de apoyo'
    APOYO_ESCALADO = 'apoyo_escalado', 'Escaló una petición de apoyo'
    CERRADO = 'cerrado', 'Cerró el plan'
    REABIERTO = 'reabierto', 'Reabrió el plan'


class HistorialPlan(TimeStampedModel):
    """
    Cada cambio del plan: el plan se ajusta durante el mes y queda la huella.

    Sin autor es el sistema (el escalamiento de una petición de apoyo).
    """

    plan = models.ForeignKey(
        PlanObjetivo, on_delete=models.CASCADE, related_name='historial', verbose_name='plan'
    )
    accion = models.CharField('acción', max_length=30, choices=AccionPlan.choices)
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='historial_planes',
        verbose_name='autor',
    )
    detalle = models.TextField('detalle', blank=True)

    class Meta:
        verbose_name = 'cambio del plan'
        verbose_name_plural = 'historial de los planes'
        ordering = ('-created_at', '-id')

    def __str__(self) -> str:
        return f'{self.get_accion_display()} · plan {self.plan_id}'


# ── Roadmap ────────────────────────────────────────────────────────────────
#
# Los hitos, entregas y lanzamientos estratégicos de cada dirección y área, en
# una línea de tiempo y colgados de un gran objetivo de corto, mediano o largo
# plazo. Las reglas viven en `roadmap.py`.


class Horizonte(models.TextChoices):
    CORTO = 'corto', 'Corto plazo'
    MEDIANO = 'mediano', 'Mediano plazo'
    LARGO = 'largo', 'Largo plazo'


class EstadoGranObjetivo(models.TextChoices):
    BORRADOR = 'borrador', 'Borrador'
    PUBLICADO = 'publicado', 'Publicado'


class GranObjetivo(TimeStampedModel):
    """
    Un gran objetivo de la compañía, con su horizonte y a cuál aporta.

    Los de corto plazo aportan a uno de mediano o largo; los de mediano pueden
    aportar a uno de largo. Nace en borrador: solo lo ve quien lo edita. Al
    publicarlo lo ve todo el que tiene el roadmap, sus hitos ya no se borran
    (se cancelan) y cada cambio de fecha pide motivo.
    """

    nombre = models.CharField('nombre', max_length=200)
    descripcion = models.TextField('descripción', blank=True)
    resultado_esperado = models.TextField('resultado esperado', blank=True)
    horizonte = models.CharField('horizonte', max_length=10, choices=Horizonte.choices)
    aporta_a = models.ForeignKey(
        'self',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='aportes',
        verbose_name='aporta a',
    )
    direccion = models.CharField('dirección', max_length=120, blank=True)
    area = models.ForeignKey(
        'accounts.Area',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='grandes_objetivos',
        verbose_name='área',
    )
    lider = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='grandes_objetivos',
        verbose_name='líder',
    )
    estado = models.CharField(
        'estado',
        max_length=10,
        choices=EstadoGranObjetivo.choices,
        default=EstadoGranObjetivo.BORRADOR,
    )
    publicado_en = models.DateTimeField('publicado el', null=True, blank=True)
    publicado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='publicado por',
    )
    creado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='creado por',
    )

    class Meta:
        verbose_name = 'gran objetivo'
        verbose_name_plural = 'grandes objetivos'
        ordering = ('nombre', 'id')

    def __str__(self) -> str:
        return self.nombre

    @property
    def publicado(self) -> bool:
        return self.estado == EstadoGranObjetivo.PUBLICADO


class TipoHito(models.TextChoices):
    HITO = 'hito', 'Hito'
    LANZAMIENTO = 'lanzamiento', 'Lanzamiento'
    ENTREGA = 'entrega', 'Fecha de entrega'


class EstadoHito(models.TextChoices):
    """«Reprogramado» no es un estado: sale de sus reprogramaciones (ver `roadmap.py`)."""

    NO_INICIADO = 'no_iniciado', 'No iniciado'
    EN_CURSO = 'en_curso', 'En curso'
    COMPLETADO = 'completado', 'Completado'
    CANCELADO = 'cancelado', 'Cancelado'


class Hito(TimeStampedModel):
    """
    Un resultado verificable con dueño y fecha compromiso: no una tarea.

    `fecha_original` es la que tenía al publicarse: se conserva aunque se
    reprograme. `actualizado_en` es la última vez que su dueño (o el líder)
    contó cómo va: a los 14 días sin noticias queda «sin actualizar».
    """

    objetivo = models.ForeignKey(
        GranObjetivo, on_delete=models.CASCADE, related_name='hitos', verbose_name='gran objetivo'
    )
    tipo = models.CharField('tipo', max_length=12, choices=TipoHito.choices, default=TipoHito.HITO)
    nombre = models.CharField('nombre', max_length=200)
    descripcion = models.TextField('descripción', blank=True)
    dueno = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='hitos_roadmap',
        verbose_name='dueño',
    )
    fecha = models.DateField('fecha compromiso')
    fecha_original = models.DateField('fecha original')
    estado = models.CharField(
        'estado', max_length=12, choices=EstadoHito.choices, default=EstadoHito.NO_INICIADO
    )
    avance = models.PositiveSmallIntegerField(
        '% de avance', default=0, validators=[MaxValueValidator(100)]
    )
    evidencia = models.URLField('evidencia', max_length=500, blank=True)
    motivo_cancelacion = models.TextField('motivo de la cancelación', blank=True)
    depende_de = models.ManyToManyField(
        'self',
        symmetrical=False,
        blank=True,
        related_name='dependientes',
        verbose_name='depende de',
    )
    actualizado_en = models.DateTimeField('actualizado por última vez', default=timezone.now)
    completado_en = models.DateTimeField('completado el', null=True, blank=True)

    class Meta:
        verbose_name = 'hito'
        verbose_name_plural = 'hitos'
        ordering = ('fecha', 'id')

    def __str__(self) -> str:
        return f'{self.codigo} · {self.nombre}'

    @property
    def codigo(self) -> str:
        """Cómo se nombra en el mapa y en las dependencias: H12."""
        return f'H{self.pk}'


class ReprogramacionHito(TimeStampedModel):
    """
    Cada cambio de fecha de un hito publicado, con su motivo.

    `origen` es el hito que se movió primero cuando este se corrió en cascada
    por depender de él.
    """

    hito = models.ForeignKey(
        Hito, on_delete=models.CASCADE, related_name='reprogramaciones', verbose_name='hito'
    )
    fecha_anterior = models.DateField('fecha anterior')
    fecha_nueva = models.DateField('fecha nueva')
    motivo = models.TextField('motivo')
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='autor',
    )
    origen = models.ForeignKey(
        Hito,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='movido en cascada por',
    )

    class Meta:
        verbose_name = 'reprogramación de un hito'
        verbose_name_plural = 'reprogramaciones de los hitos'
        ordering = ('-created_at', '-id')

    def __str__(self) -> str:
        return f'{self.hito_id}: {self.fecha_anterior} → {self.fecha_nueva}'


class ComentarioHito(TimeStampedModel):
    hito = models.ForeignKey(
        Hito, on_delete=models.CASCADE, related_name='comentarios', verbose_name='hito'
    )
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='comentarios_hitos',
        verbose_name='autor',
    )
    texto = models.TextField('comentario')

    class Meta:
        verbose_name = 'comentario de un hito'
        verbose_name_plural = 'comentarios de los hitos'
        ordering = ('created_at', 'id')

    def __str__(self) -> str:
        return f'Comentario del hito {self.hito_id}'


class AccionRoadmap(models.TextChoices):
    OBJETIVO_CREADO = 'objetivo_creado', 'Creó el gran objetivo'
    OBJETIVO_EDITADO = 'objetivo_editado', 'Editó el gran objetivo'
    PUBLICADO = 'publicado', 'Publicó el gran objetivo'
    HITO_CREADO = 'hito_creado', 'Agregó un hito'
    HITO_EDITADO = 'hito_editado', 'Editó un hito'
    HITO_AVANCE = 'hito_avance', 'Actualizó el avance'
    HITO_COMPLETADO = 'hito_completado', 'Completó un hito'
    HITO_REPROGRAMADO = 'hito_reprogramado', 'Reprogramó un hito'
    HITO_EN_CASCADA = 'hito_en_cascada', 'Se movió en cascada'
    HITO_CANCELADO = 'hito_cancelado', 'Canceló un hito'
    HITO_QUITADO = 'hito_quitado', 'Quitó un hito'
    COMENTARIO = 'comentario', 'Comentó'


class HistorialRoadmap(TimeStampedModel):
    """La huella de cada cambio de un gran objetivo y de sus hitos."""

    objetivo = models.ForeignKey(
        GranObjetivo,
        on_delete=models.CASCADE,
        related_name='historial',
        verbose_name='gran objetivo',
    )
    hito = models.ForeignKey(
        Hito,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='historial',
        verbose_name='hito',
    )
    accion = models.CharField('acción', max_length=20, choices=AccionRoadmap.choices)
    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='historial_roadmap',
        verbose_name='autor',
    )
    detalle = models.TextField('detalle', blank=True)

    class Meta:
        verbose_name = 'cambio del roadmap'
        verbose_name_plural = 'historial del roadmap'
        ordering = ('-created_at', '-id')

    def __str__(self) -> str:
        return f'{self.get_accion_display()} · {self.objetivo_id}'
