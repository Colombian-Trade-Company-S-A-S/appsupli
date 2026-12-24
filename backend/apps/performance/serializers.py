"""
Serializadores de Objetivos y KPIs.

Acá viven las reglas que dependen de los datos —el % de 0 a 100, el tope de
seis objetivos, la ponderación que no puede pasar de 100—; los permisos viven
en las vistas. El JSON sale en camelCase, como el resto de la API.
"""
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import User

from .aceptacion import puede_responder
from .api_permissions import (
    aprobador_de,
    es_asesor_o_promotor,
    plan_habilitado,
    puede_cargar_resultado,
    puede_validar_resultado,
)
from .cumplimiento import semaforo
from .edicion import (
    por_que_no_resuelve,
    por_que_no_solicita,
    puede_editar_con_permiso,
    ultima_solicitud,
)
from .models import (
    CUMPLIMIENTO_MAXIMO,
    MAXIMO_OBJETIVOS,
    PONDERACION_COMPLETA,
    EstadoAceptacion,
    EstadoObjetivo,
    EstadoValidacion,
    Evidencia,
    HistorialObjetivo,
    HistorialResultado,
    Objetivo,
    Periodo,
    Resultado,
    SolicitudEdicion,
    TipoMedicion,
    Unidad,
)
from .periodos import plazo_aceptacion, primer_dia, puede_editarse
from .plan import editor_id
from .plan import resumen as resumen_del_plan
from .plazos import SISTEMA, plazo_del_resultado


class PersonaSerializer(serializers.ModelSerializer):
    """
    La ficha mínima de alguien, para los desplegables y las tablas.

    Quien la pida debe traer `manager__manager` con `select_related`: el
    aprobador de un asesor es el jefe de su jefe.
    """

    nombre = serializers.CharField(source='full_name', read_only=True)
    cargo = serializers.CharField(source='position', read_only=True)
    area = serializers.CharField(source='area.name', default='', read_only=True)
    jefe = serializers.CharField(source='manager.full_name', default='', read_only=True)
    jefe_id = serializers.IntegerField(source='manager_id', read_only=True)
    asesor_o_promotor = serializers.SerializerMethodField()
    aprobador = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            'id',
            'nombre',
            'cargo',
            'area',
            'jefe',
            'jefe_id',
            'asesor_o_promotor',
            'aprobador',
            'direccion',
            'organizacion',
            'regional',
            'punto_venta',
        )

    def get_asesor_o_promotor(self, obj) -> bool:
        return es_asesor_o_promotor(obj)

    def get_aprobador(self, obj) -> str:
        """Quién aprueba su resultado: el jefe, o el jefe del jefe en asesores y promotores."""
        aprobador = aprobador_de(obj)
        return aprobador.full_name if aprobador else ''


class HistorialSerializer(serializers.ModelSerializer):
    """Un paso del resultado: qué pasó, quién, cuándo y con qué comentario."""

    accion_label = serializers.CharField(source='get_accion_display', read_only=True)
    autor_nombre = serializers.SerializerMethodField()

    class Meta:
        model = HistorialResultado
        fields = (
            'id',
            'accion',
            'accion_label',
            'autor',
            'autor_nombre',
            'comentario',
            'porcentaje_cumplimiento',
            'evidencias',
            'created_at',
        )
        read_only_fields = fields

    def get_autor_nombre(self, obj) -> str:
        return _nombre_del_autor(obj)


def _nombre_del_autor(paso) -> str:
    """Quién dio el paso; sin autor es el sistema, que acepta o aprueba al vencer el plazo."""
    return paso.autor.full_name if paso.autor_id else SISTEMA


class HistorialObjetivoSerializer(serializers.ModelSerializer):
    """Un paso de la aceptación: asignado, corregido, aceptado o rechazado (con su motivo)."""

    accion_label = serializers.CharField(source='get_accion_display', read_only=True)
    autor_nombre = serializers.SerializerMethodField()

    class Meta:
        model = HistorialObjetivo
        fields = (
            'id',
            'accion',
            'accion_label',
            'autor',
            'autor_nombre',
            'comentario',
            'texto_objetivo',
            'kpi',
            'peso',
            'created_at',
        )
        read_only_fields = fields

    def get_autor_nombre(self, obj) -> str:
        return _nombre_del_autor(obj)


class SolicitudEdicionSerializer(serializers.ModelSerializer):
    """
    Un pedido de editar el objetivo con su mes congelado: quién lo pidió y por
    qué, quién lo aprobó o lo rechazó, y, si ya se usó, cómo estaba y cómo quedó.
    """

    estado_label = serializers.CharField(source='get_estado_display', read_only=True)
    solicitado_por_nombre = serializers.CharField(
        source='solicitado_por.full_name', default='', read_only=True
    )
    resuelta_por_nombre = serializers.CharField(
        source='resuelta_por.full_name', default='', read_only=True
    )

    class Meta:
        model = SolicitudEdicion
        fields = (
            'id',
            'objetivo',
            'estado',
            'estado_label',
            'motivo',
            'solicitado_por',
            'solicitado_por_nombre',
            'created_at',
            'resuelta_por',
            'resuelta_por_nombre',
            'fecha_resolucion',
            'comentario_resolucion',
            'fecha_edicion',
            'antes',
            'despues',
        )
        read_only_fields = fields


class SolicitudEdicionListadoSerializer(SolicitudEdicionSerializer):
    """La solicitud con lo necesario para ubicar el objetivo: de quién es, de qué mes y qué dice."""

    objetivo_texto = serializers.CharField(source='objetivo.objetivo', read_only=True)
    kpi = serializers.CharField(source='objetivo.kpi', read_only=True)
    peso = serializers.DecimalField(
        source='objetivo.peso', max_digits=5, decimal_places=2, read_only=True
    )
    periodo = serializers.DateField(source='objetivo.periodo', read_only=True)
    colaborador = serializers.IntegerField(source='objetivo.colaborador_id', read_only=True)
    colaborador_nombre = serializers.CharField(
        source='objetivo.colaborador.full_name', read_only=True
    )

    class Meta(SolicitudEdicionSerializer.Meta):
        fields = (
            *SolicitudEdicionSerializer.Meta.fields,
            'objetivo_texto',
            'kpi',
            'peso',
            'periodo',
            'colaborador',
            'colaborador_nombre',
        )
        read_only_fields = fields


class EvidenciaSerializer(serializers.ModelSerializer):
    """El soporte del resultado: siempre un enlace (A5), nunca un archivo subido."""

    class Meta:
        model = Evidencia
        fields = ('id', 'nombre', 'link_soporte', 'created_at')
        read_only_fields = ('id', 'created_at')

    def validate_link_soporte(self, valor):
        if not valor.strip():
            raise serializers.ValidationError(
                'Pega el enlace del soporte en SharePoint o OneDrive.'
            )
        return valor.strip()


class ResultadoSerializer(serializers.ModelSerializer):
    """
    El % de cumplimiento de un objetivo, con sus evidencias.

    El porcentaje lo registra quien carga el resultado, de 0 a 100; el color
    sale de los cortes del semáforo.
    """

    evidencias = EvidenciaSerializer(many=True, required=False)
    cargado_por_nombre = serializers.CharField(
        source='cargado_por.full_name', default='', read_only=True
    )
    validado_por_nombre = serializers.SerializerMethodField()
    plazo_aprobacion = serializers.SerializerMethodField()
    estado_validacion_label = serializers.CharField(
        source='get_estado_validacion_display', read_only=True
    )
    feedback_por_nombre = serializers.CharField(
        source='feedback_por.full_name', default='', read_only=True
    )
    historial = HistorialSerializer(many=True, read_only=True)
    semaforo = serializers.SerializerMethodField()

    class Meta:
        model = Resultado
        fields = (
            'id',
            'objetivo',
            'porcentaje_cumplimiento',
            'semaforo',
            'cargado_por',
            'cargado_por_nombre',
            'fecha_carga',
            'estado_validacion',
            'estado_validacion_label',
            'validado_por',
            'validado_por_nombre',
            'fecha_validacion',
            'plazo_aprobacion',
            'observacion',
            'feedback',
            'feedback_por',
            'feedback_por_nombre',
            'feedback_fecha',
            'evidencias',
            'historial',
        )
        read_only_fields = (
            'id',
            'objetivo',
            'cargado_por',
            'fecha_carga',
            'estado_validacion',
            'validado_por',
            'fecha_validacion',
            'feedback',
            'feedback_por',
            'feedback_fecha',
        )

    def get_semaforo(self, obj) -> str | None:
        return semaforo(obj.porcentaje_cumplimiento)

    def get_validado_por_nombre(self, obj) -> str:
        """Quién lo aprobó: sin persona, lo aprobó el sistema al vencer el plazo."""
        if obj.validado_por_id:
            return obj.validado_por.full_name
        return SISTEMA if obj.estado_validacion == EstadoValidacion.VALIDADO else ''

    def get_plazo_aprobacion(self, obj):
        """Hasta qué día se aprueba, mientras espera aprobación; después lo aprueba el sistema."""
        if obj.estado_validacion != EstadoValidacion.PENDIENTE:
            return None
        return plazo_del_resultado(obj, obj.objetivo.periodo)

    def validate_porcentaje_cumplimiento(self, valor):
        if valor is None:
            return valor
        if valor < 0 or valor > CUMPLIMIENTO_MAXIMO:
            raise serializers.ValidationError(
                f'El % de cumplimiento va de 0 a {CUMPLIMIENTO_MAXIMO}.'
            )
        return valor

    def validate(self, datos):
        """Sin porcentaje no hay resultado: un PATCH puede omitirlo solo si ya existía."""
        anterior = getattr(self.instance, 'porcentaje_cumplimiento', None)
        if datos.get('porcentaje_cumplimiento', anterior) is None:
            raise serializers.ValidationError(
                {
                    'porcentajeCumplimiento': 'Escribe el % de cumplimiento, '
                    f'de 0 a {CUMPLIMIENTO_MAXIMO}.'
                }
            )
        return datos


class ObjetivoSerializer(serializers.ModelSerializer):
    """
    Un objetivo con su KPI y su peso. Se mide siempre en % de cumplimiento.

    `puede_cargar`, `puede_validar` y `puede_responder` dicen qué puede hacer
    con él quien pregunta (necesitan el `request` en el contexto): así el
    frontend no repite las reglas de asesores y promotores ni las de aceptación.

    `historial` es el de la aceptación del objetivo (el del resultado va dentro
    de `resultado`). `comentario` solo se escribe: es lo que el jefe le dice al
    colaborador al asignar o corregir, y queda en ese historial.

    `solicitudes_edicion` son los pedidos de editarlo con el mes congelado, de
    la más reciente a la más vieja (ver `edicion.py`); `puede_solicitar_edicion`,
    `puede_resolver_edicion` y `puede_editar_con_permiso` dicen qué puede hacer
    con ellos quien pregunta. Para guardar con el permiso, la vista pone la
    solicitud aprobada en el contexto (`edicion_aprobada`).

    `plan` es el resumen del plan del objetivo (ver `plan.py`): su estado y
    cuántos focos tiene, completados y vencidos. `None` si el dueño no tiene
    el plan habilitado.
    """

    colaborador_nombre = serializers.CharField(source='colaborador.full_name', read_only=True)
    colaborador_cargo = serializers.CharField(source='colaborador.position', read_only=True)
    registrado_por_nombre = serializers.CharField(
        source='registrado_por.full_name', read_only=True
    )
    responsable_nombre = serializers.CharField(
        source='responsable_resultado.full_name', default='', read_only=True
    )
    aprobador_nombre = serializers.SerializerMethodField()
    editable = serializers.SerializerMethodField()
    puede_cargar = serializers.SerializerMethodField()
    puede_validar = serializers.SerializerMethodField()
    puede_responder = serializers.SerializerMethodField()
    plazo_respuesta = serializers.SerializerMethodField()
    historial = HistorialObjetivoSerializer(many=True, read_only=True)
    solicitudes_edicion = SolicitudEdicionSerializer(many=True, read_only=True)
    puede_solicitar_edicion = serializers.SerializerMethodField()
    puede_resolver_edicion = serializers.SerializerMethodField()
    puede_editar_con_permiso = serializers.SerializerMethodField()
    comentario = serializers.CharField(
        write_only=True, required=False, allow_blank=True, max_length=2000
    )
    resultado = ResultadoSerializer(read_only=True)
    cumplimiento = serializers.SerializerMethodField()
    semaforo = serializers.SerializerMethodField()
    plan = serializers.SerializerMethodField()

    class Meta:
        model = Objetivo
        fields = (
            'id',
            'colaborador',
            'colaborador_nombre',
            'colaborador_cargo',
            'registrado_por',
            'registrado_por_nombre',
            'periodo',
            'objetivo',
            'kpi',
            'peso',
            'fuente_datos',
            'responsable_resultado',
            'responsable_nombre',
            'aprobador_nombre',
            'estado',
            'estado_aceptacion',
            'editable',
            'puede_cargar',
            'puede_validar',
            'puede_responder',
            'plazo_respuesta',
            'historial',
            'solicitudes_edicion',
            'puede_solicitar_edicion',
            'puede_resolver_edicion',
            'puede_editar_con_permiso',
            'comentario',
            'resultado',
            'cumplimiento',
            'semaforo',
            'plan',
            'created_at',
        )
        read_only_fields = ('registrado_por', 'estado', 'estado_aceptacion')

    def create(self, validated_data):
        # El comentario va al historial (lo guarda la vista), no al objetivo.
        validated_data.pop('comentario', None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop('comentario', None)
        return super().update(instance, validated_data)

    def _usuario(self):
        request = self.context.get('request')
        return getattr(request, 'user', None)

    def get_aprobador_nombre(self, obj) -> str:
        aprobador = aprobador_de(obj.colaborador)
        return aprobador.full_name if aprobador else ''

    def get_puede_cargar(self, obj) -> bool:
        usuario = self._usuario()
        return bool(usuario and puede_cargar_resultado(usuario, obj))

    def get_puede_validar(self, obj) -> bool:
        usuario = self._usuario()
        return bool(usuario and puede_validar_resultado(usuario, obj))

    def _registro(self, obj):
        """El `Periodo` del mes del objetivo, o `None` si nadie lo ha abierto."""
        registros = self.context.get('periodos')
        if registros is None:
            # Una sola consulta para toda la lista: el contexto es el mismo para
            # todas las filas, así que queda guardado para las siguientes. La
            # tabla tiene una fila por mes, así que traerla entera es barato.
            registros = {registro.periodo: registro for registro in Periodo.objects.all()}
            self.context['periodos'] = registros
        return registros.get(obj.periodo)

    def get_puede_responder(self, obj) -> bool:
        """Si quien pregunta puede aceptar o rechazar este objetivo ahora."""
        usuario = self._usuario()
        return bool(
            usuario
            and puede_responder(usuario, obj, timezone.localdate(), self._registro(obj))
        )

    def get_puede_solicitar_edicion(self, obj) -> bool:
        """Si quien pregunta puede pedir editarlo: su mes está congelado y no hay otra abierta."""
        usuario = self._usuario()
        return bool(
            usuario
            and not por_que_no_solicita(
                usuario, obj, timezone.localdate(), self._registro(obj)
            )
        )

    def get_puede_resolver_edicion(self, obj) -> bool:
        """Si quien pregunta puede aprobar o rechazar la solicitud que está por aprobar."""
        usuario = self._usuario()
        solicitud = ultima_solicitud(obj)
        return bool(
            usuario
            and solicitud is not None
            and not por_que_no_resuelve(usuario, solicitud, self._registro(obj))
        )

    def get_puede_editar_con_permiso(self, obj) -> bool:
        """Si quien pregunta tiene una edición aprobada sin usar sobre este objetivo congelado."""
        usuario = self._usuario()
        return bool(
            usuario
            and puede_editar_con_permiso(
                usuario, obj, timezone.localdate(), self._registro(obj)
            )
        )

    def get_plazo_respuesta(self, obj):
        """
        Hasta qué día se acepta o se rechaza, mientras está por aceptar.

        Después de esa fecha lo acepta el sistema. `None` si ya tuvo respuesta,
        si es de antes de la aceptación o si People abrió la edición sin fecha.
        """
        if obj.estado_aceptacion != EstadoAceptacion.PENDIENTE:
            return None
        return plazo_aceptacion(obj.periodo, self._registro(obj))

    def get_editable(self, obj) -> bool:
        """
        Si el objetivo todavía se puede tocar.

        El mes se congela solo cuando empieza (A9); antes de eso se edita, y
        después solo si People habilitó la excepción.
        """
        puede, _motivo = puede_editarse(obj.periodo, self._registro(obj), timezone.localdate())
        return puede

    def get_cumplimiento(self, obj) -> float | None:
        """El % del objetivo, si ya tiene resultado cargado."""
        resultado = getattr(obj, 'resultado', None)
        if resultado is None or resultado.porcentaje_cumplimiento is None:
            return None
        return float(resultado.porcentaje_cumplimiento)

    def get_semaforo(self, obj) -> str | None:
        return semaforo(self.get_cumplimiento(obj))

    def get_plan(self, obj) -> dict | None:
        """El resumen del plan; `None` si el dueño del objetivo no lo tiene habilitado."""
        # Una vez por persona en toda la lista: el contexto es el mismo para todas las filas.
        habilitados = self.context.setdefault('plan_habilitado', {})
        if obj.colaborador_id not in habilitados:
            habilitados[obj.colaborador_id] = plan_habilitado(obj.colaborador)
        if not habilitados[obj.colaborador_id]:
            return None
        usuario = self._usuario()
        return {
            **resumen_del_plan(obj, timezone.localdate()),
            # Si quien consulta es quien lo registra: el dueño, o el jefe del asesor.
            'es_editor': bool(usuario and usuario.pk == editor_id(obj)),
        }

    def validate_periodo(self, valor):
        return primer_dia(valor)

    def validate_peso(self, valor):
        if valor <= 0:
            raise serializers.ValidationError('El peso debe ser mayor que cero.')
        if valor > PONDERACION_COMPLETA:
            raise serializers.ValidationError('El peso de un objetivo no puede pasar de 100%.')
        return valor

    def validate(self, datos):
        instancia = self.instance
        colaborador = datos.get('colaborador') or getattr(instancia, 'colaborador', None)
        periodo = datos.get('periodo') or getattr(instancia, 'periodo', None)

        # El mes se congela solo cuando empieza (A9), y People puede reabrirlo.
        # Con una edición aprobada se cambia el objetivo una vez, pero no se
        # lleva a otra persona ni a otro mes: lo aprobado fue esta fila.
        if self.context.get('edicion_aprobada') is not None and instancia is not None:
            if colaborador.pk != instancia.colaborador_id or periodo != instancia.periodo:
                raise serializers.ValidationError(
                    'Con la edición aprobada se cambia el objetivo, el KPI, el peso o la '
                    'fuente; no la persona ni el mes.'
                )
        elif periodo:
            registro = Periodo.objects.filter(periodo=periodo).first()
            puede, motivo = puede_editarse(periodo, registro, timezone.localdate())
            if not puede:
                raise serializers.ValidationError(motivo)

        # Un único criterio para todos: el % de cumplimiento. Un objetivo de la
        # metodología anterior que se edite queda medido igual que los nuevos.
        datos.update(
            tipo_medicion=TipoMedicion.PORCENTAJE,
            unidad=Unidad.PORCENTAJE,
            meta_valor=None,
            umbral_cumplimiento=None,
            permite_sobrecumplimiento=False,
            tope_cumplimiento=Decimal(CUMPLIMIENTO_MAXIMO),
            formula='',
        )

        # Tope de seis objetivos y ponderación que no se pasa de 100 (reglas 1 y 2).
        if colaborador and periodo:
            hermanos = Objetivo.objects.filter(colaborador=colaborador, periodo=periodo)
            if instancia:
                hermanos = hermanos.exclude(pk=instancia.pk)
            if not instancia and hermanos.count() >= MAXIMO_OBJETIVOS:
                raise serializers.ValidationError(
                    f'{colaborador.full_name} ya tiene {MAXIMO_OBJETIVOS} objetivos este mes, '
                    'que es el máximo.'
                )
            peso = datos.get('peso') or getattr(instancia, 'peso', Decimal('0'))
            acumulado = hermanos.aggregate(total=Sum('peso'))['total'] or Decimal('0')
            if acumulado + peso > PONDERACION_COMPLETA:
                disponible = PONDERACION_COMPLETA - acumulado
                raise serializers.ValidationError(
                    {
                        'peso': f'Solo queda {disponible:g}% por asignar en el mes '
                        f'de {colaborador.full_name}.'
                    }
                )
        return datos


class ResumenPonderacionSerializer(serializers.Serializer):
    """Lo que alimenta el banner del 100% del formulario."""

    colaborador = serializers.IntegerField()
    colaborador_nombre = serializers.CharField()
    objetivos = serializers.IntegerField()
    peso_asignado = serializers.DecimalField(max_digits=6, decimal_places=2)
    peso_disponible = serializers.DecimalField(max_digits=6, decimal_places=2)
    completo = serializers.BooleanField()


class PeriodoSerializer(serializers.ModelSerializer):
    estado_label = serializers.CharField(source='get_estado_display', read_only=True)
    abierto_por_nombre = serializers.CharField(
        source='abierto_por.full_name', default='', read_only=True
    )
    habilitada_por_nombre = serializers.CharField(
        source='habilitada_por.full_name', default='', read_only=True
    )

    class Meta:
        model = Periodo
        fields = (
            'id',
            'periodo',
            'estado',
            'estado_label',
            'abierto_por',
            'abierto_por_nombre',
            'fecha_apertura',
            'fecha_cierre',
            'edicion_habilitada',
            'edicion_hasta',
            'habilitada_por',
            'habilitada_por_nombre',
            'fecha_habilitacion',
            'motivo_habilitacion',
        )
        read_only_fields = fields


def estado_inicial_objetivo() -> str:
    """El estado con el que nace un objetivo mientras el mes está en definición."""
    return EstadoObjetivo.BORRADOR
