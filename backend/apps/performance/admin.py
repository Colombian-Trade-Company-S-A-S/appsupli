from django.contrib import admin

from .models import (
    ComentarioHito,
    ComentarioPlan,
    Evidencia,
    FocoPlan,
    GranObjetivo,
    HistorialObjetivo,
    HistorialPlan,
    HistorialRoadmap,
    Hito,
    Objetivo,
    Periodo,
    PeticionApoyo,
    PlanObjetivo,
    ReprogramacionHito,
    Resultado,
    SolicitudEdicion,
)


@admin.register(Periodo)
class PeriodoAdmin(admin.ModelAdmin):
    list_display = ('periodo', 'estado', 'abierto_por', 'fecha_apertura')
    list_filter = ('estado',)


class HistorialObjetivoInline(admin.TabularInline):
    model = HistorialObjetivo
    extra = 0
    can_delete = False
    fields = ('created_at', 'accion', 'autor', 'comentario', 'texto_objetivo', 'kpi', 'peso')
    readonly_fields = fields


class SolicitudEdicionInline(admin.TabularInline):
    model = SolicitudEdicion
    extra = 0
    can_delete = False
    fields = (
        'created_at',
        'solicitado_por',
        'motivo',
        'estado',
        'resuelta_por',
        'comentario_resolucion',
        'fecha_edicion',
        'antes',
        'despues',
    )
    readonly_fields = fields


@admin.register(Objetivo)
class ObjetivoAdmin(admin.ModelAdmin):
    list_display = (
        'colaborador',
        'periodo',
        'objetivo',
        'peso',
        'tipo_medicion',
        'estado',
        'estado_aceptacion',
    )
    list_filter = ('periodo', 'estado', 'estado_aceptacion', 'tipo_medicion')
    search_fields = ('objetivo', 'kpi', 'colaborador__first_name', 'colaborador__last_name')
    autocomplete_fields = ('colaborador', 'registrado_por', 'responsable_resultado')
    inlines = (HistorialObjetivoInline, SolicitudEdicionInline)


@admin.register(Resultado)
class ResultadoAdmin(admin.ModelAdmin):
    list_display = (
        'objetivo',
        'resultado_ejecutado',
        'porcentaje_cumplimiento',
        'estado_validacion',
    )
    list_filter = ('estado_validacion',)


@admin.register(Evidencia)
class EvidenciaAdmin(admin.ModelAdmin):
    list_display = ('resultado', 'tipo', 'nombre')
    list_filter = ('tipo',)


class FocoPlanInline(admin.TabularInline):
    model = FocoPlan
    extra = 0
    fields = ('orden', 'descripcion', 'responsable', 'fecha', 'fecha_original', 'estado')
    autocomplete_fields = ('responsable',)


class ComentarioPlanInline(admin.TabularInline):
    model = ComentarioPlan
    extra = 0
    can_delete = False
    fields = ('created_at', 'autor', 'foco', 'texto')
    readonly_fields = fields


class PeticionApoyoInline(admin.TabularInline):
    model = PeticionApoyo
    extra = 0
    can_delete = False
    fields = (
        'created_at',
        'solicitado_por',
        'area',
        'necesito',
        'fecha_limite',
        'estado',
        'destinatario',
        'escalado_a',
        'atendido_por',
        'respuesta',
    )
    readonly_fields = fields


class HistorialPlanInline(admin.TabularInline):
    model = HistorialPlan
    extra = 0
    can_delete = False
    fields = ('created_at', 'accion', 'autor', 'detalle')
    readonly_fields = fields


@admin.register(PlanObjetivo)
class PlanObjetivoAdmin(admin.ModelAdmin):
    list_display = ('objetivo', 'cerrado', 'fecha_cierre')
    list_filter = ('cerrado', 'objetivo__periodo')
    search_fields = ('objetivo__objetivo', 'objetivo__colaborador__first_name')
    raw_id_fields = ('objetivo',)
    inlines = (FocoPlanInline, PeticionApoyoInline, ComentarioPlanInline, HistorialPlanInline)


# ── Roadmap ────────────────────────────────────────────────────────────────


class HitoInline(admin.TabularInline):
    model = Hito
    extra = 0
    fields = ('nombre', 'tipo', 'dueno', 'fecha', 'fecha_original', 'estado', 'avance')
    raw_id_fields = ('dueno',)
    show_change_link = True


class HistorialRoadmapInline(admin.TabularInline):
    model = HistorialRoadmap
    extra = 0
    can_delete = False
    fields = ('created_at', 'accion', 'hito', 'autor', 'detalle')
    readonly_fields = fields


@admin.register(GranObjetivo)
class GranObjetivoAdmin(admin.ModelAdmin):
    list_display = ('nombre', 'horizonte', 'direccion', 'area', 'lider', 'estado')
    list_filter = ('horizonte', 'estado', 'direccion')
    search_fields = ('nombre', 'lider__first_name', 'lider__last_name')
    raw_id_fields = ('lider', 'aporta_a', 'publicado_por', 'creado_por')
    inlines = (HitoInline, HistorialRoadmapInline)


class ReprogramacionHitoInline(admin.TabularInline):
    model = ReprogramacionHito
    fk_name = 'hito'
    extra = 0
    can_delete = False
    fields = ('created_at', 'fecha_anterior', 'fecha_nueva', 'motivo', 'autor', 'origen')
    readonly_fields = fields


class ComentarioHitoInline(admin.TabularInline):
    model = ComentarioHito
    extra = 0
    fields = ('created_at', 'autor', 'texto')
    readonly_fields = ('created_at',)
    raw_id_fields = ('autor',)


@admin.register(Hito)
class HitoAdmin(admin.ModelAdmin):
    list_display = ('__str__', 'objetivo', 'dueno', 'fecha', 'estado', 'avance')
    list_filter = ('estado', 'tipo', 'objetivo__horizonte')
    search_fields = ('nombre', 'objetivo__nombre', 'dueno__first_name')
    raw_id_fields = ('objetivo', 'dueno')
    filter_horizontal = ('depende_de',)
    inlines = (ReprogramacionHitoInline, ComentarioHitoInline)
