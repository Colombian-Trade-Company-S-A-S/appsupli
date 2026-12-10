"""
El seguimiento de un mes en todos los módulos, en un Excel.

Lo pidió People para hacer «push» a quien está pendiente: en un solo archivo,
quién tiene objetivos y quién no, quién los aceptó, quién cargó y le aprobaron
el cumplimiento, quién participó en los retos del mes, quién tiene
evaluaciones de Valoración por responder y cómo va en Ejecución Planner.

    Resumen     → una fila por persona, con una columna «Pendientes» lista
                  para copiar en el mensaje
    Objetivos   → cada objetivo del mes, con su aceptación y su cumplimiento
    Challenge   → cada persona en cada reto del mes que le aplica
    Valoración  → cada evaluación de los ciclos activos y su estado
    Planner     → quién se mide, si tiene su plan y su última semana

Ve lo mismo que «Pendientes» de Objetivos y KPIs: People y el CEO la
compañía (o solo su equipo, con `?alcance=equipo`); un líder, todo su equipo
hacia abajo.
"""
from datetime import date
from decimal import Decimal

from django.db.models import Prefetch
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated

from apps.challenge.models import EstadoReto, Participacion, Reto
from apps.core.excel import ColumnaExport, construir_export_multihoja
from apps.planner.models import ResultadoSemana
from apps.valoracion.models import Assignment, AssignmentStatus, CycleStatus

from .api_permissions import HasPerformanceApp
from .models import PONDERACION_COMPLETA, EstadoAceptacion, EstadoValidacion, Objetivo
from .pendientes import _a_mes, _personas_a_revisar
from .periodos import mes_terminado

SI, NO = 'Sí', 'No'


def _fin_de_mes(mes: date) -> date:
    siguiente = date(mes.year + (mes.month == 12), mes.month % 12 + 1, 1)
    return date.fromordinal(siguiente.toordinal() - 1)


def retos_del_mes(mes: date) -> list[Reto]:
    """
    Los retos que estuvieron abiertos en algún momento del mes.

    Desde que se publicaron hasta su cierre: el de noviembre que cierra el 1 de
    diciembre cuenta en los dos meses. Los borradores no, porque nadie los ve.
    """
    fin = _fin_de_mes(mes)
    retos = []
    for reto in Reto.objects.exclude(estado=EstadoReto.BORRADOR).order_by('cierra_el', 'pk'):
        inicio = (reto.publicado_en or reto.created_at).date()
        if inicio <= fin and reto.cierra_el >= mes:
            retos.append(reto)
    return retos


def _publico(reto) -> set[int]:
    # El mismo público que ve People en «Pendientes» del reto.
    from apps.challenge.views import _publico_activo

    return set(_publico_activo(reto).values_list('pk', flat=True))


def _pct(valor) -> str:
    """60.00 → «60»; 33.50 → «33.5»."""
    return f'{float(valor):g}'


def _numero(valor) -> float | None:
    return float(valor) if valor is not None else None


def _texto_semana(resultado) -> str:
    if resultado is None:
        return 'Sin medición todavía'
    indice = f'{_pct(resultado.indice)}%' if resultado.indice is not None else 'sin nada que medir'
    return f'Semana {resultado.semana} de {resultado.anio}: {indice}'


@api_view(['GET'])
@permission_classes([IsAuthenticated, HasPerformanceApp])
def exportar_seguimiento(request):
    """`?periodo=2026-12`. El Excel de seguimiento del mes, de las personas que se ven."""
    mes = _a_mes(request.query_params.get('periodo'))
    _, consulta = _personas_a_revisar(request.user, request.query_params.get('alcance'))
    personas = list(
        consulta.select_related('area', 'manager')
        .defer('manager__foto')
        .order_by('first_name', 'last_name')
    )
    ids = [p.pk for p in personas]
    hoy = timezone.localdate()
    medicion_iniciada = mes_terminado(mes, hoy)

    # ── Objetivos y KPIs ─────────────────────────────────────────────────
    objetivos_de: dict[int, list] = {}
    for objetivo in (
        Objetivo.objects.filter(colaborador_id__in=ids, periodo=mes)
        .select_related('resultado')
        .prefetch_related(Prefetch('resultado__evidencias'))
        .order_by('pk')
    ):
        objetivos_de.setdefault(objetivo.colaborador_id, []).append(objetivo)

    # ── Supli Challenge ──────────────────────────────────────────────────
    retos = retos_del_mes(mes)
    publico_de = {reto.pk: _publico(reto) for reto in retos}
    entregas = {
        (p.reto_id, p.participante_id): p
        for p in Participacion.objects.filter(reto__in=retos, participante_id__in=ids)
    }

    # ── Valoración: los ciclos activos ───────────────────────────────────
    asignaciones = list(
        Assignment.objects.filter(
            cycle__status=CycleStatus.ACTIVE, is_active=True, evaluator_id__in=ids
        )
        .select_related('cycle', 'evaluator', 'evaluatee')
        .defer('evaluator__foto', 'evaluatee__foto')
    )
    valoracion_de: dict[int, list] = {}
    for tarea in asignaciones:
        valoracion_de.setdefault(tarea.evaluator_id, []).append(tarea)

    # ── Ejecución Planner: la última semana de cada persona ──────────────
    ultima_semana: dict[int, ResultadoSemana] = {}
    for resultado in ResultadoSemana.objects.filter(colaborador_id__in=ids).order_by(
        '-anio', '-semana'
    ):
        ultima_semana.setdefault(resultado.colaborador_id, resultado)

    resumen, filas_objetivos, filas_retos, filas_valoracion, filas_planner = [], [], [], [], []
    for persona in personas:
        ficha = {
            'nombre': persona.full_name,
            'correo': persona.email or '',
            'cargo': persona.position,
            'area': persona.area.name if persona.area_id else '',
            'jefe': persona.manager.full_name if persona.manager_id else '',
        }
        pendientes = []

        # Objetivos: asignación, aceptación y cumplimiento.
        objetivos = objetivos_de.get(persona.pk, [])
        peso = sum((o.peso for o in objetivos), Decimal('0'))
        completos = abs(peso - PONDERACION_COMPLETA) < Decimal('0.005')
        aceptados = sum(o.estado_aceptacion == EstadoAceptacion.ACEPTADO for o in objetivos)
        por_aceptar = sum(o.estado_aceptacion == EstadoAceptacion.PENDIENTE for o in objetivos)
        rechazados = sum(o.estado_aceptacion == EstadoAceptacion.RECHAZADO for o in objetivos)
        if not objetivos:
            asignacion = 'Sin objetivos'
            pendientes.append('Objetivos: no tiene objetivos asignados')
        elif not completos:
            asignacion = f'Incompletos: suman {_pct(peso)}%'
            pendientes.append(f'Objetivos: suman {_pct(peso)}%, deben sumar 100%')
        else:
            asignacion = 'Completos (100%)'

        if not objetivos:
            aceptacion = '—'
        elif rechazados:
            aceptacion = f'Con {rechazados} rechazado(s)'
            pendientes.append(f'Objetivos: {rechazados} rechazado(s), el jefe debe corregirlos')
        elif por_aceptar:
            aceptacion = f'Faltan {por_aceptar} por aceptar'
            pendientes.append(f'Objetivos: {por_aceptar} por aceptar')
        elif aceptados == len(objetivos):
            aceptacion = 'Todos aceptados'
        else:
            aceptacion = 'No aplica (asignados antes de la aceptación)'

        cargados = aprobados = por_sistema = 0
        for objetivo in objetivos:
            resultado = getattr(objetivo, 'resultado', None)
            cargado = resultado is not None and resultado.porcentaje_cumplimiento is not None
            aprobado = cargado and resultado.estado_validacion == EstadoValidacion.VALIDADO
            # Aprobado sin quien lo aprobara: lo aprobó el sistema al vencer el plazo.
            del_sistema = aprobado and resultado.validado_por_id is None
            cargados += cargado
            aprobados += aprobado
            por_sistema += del_sistema
            filas_objetivos.append(
                {
                    **ficha,
                    'objetivo': objetivo.objetivo,
                    'kpi': objetivo.kpi,
                    'peso': float(objetivo.peso),
                    'aceptacion': (
                        EstadoAceptacion(objetivo.estado_aceptacion).label
                        if objetivo.estado_aceptacion
                        else 'No aplica'
                    ),
                    'cumplimiento': (
                        float(resultado.porcentaje_cumplimiento) if cargado else None
                    ),
                    'validacion': (
                        'Aprobado por el sistema (venció el plazo)'
                        if del_sistema
                        else EstadoValidacion(resultado.estado_validacion).label
                        if cargado
                        else 'Sin cargar'
                    ),
                    'evidencia': (
                        SI
                        if resultado and any(e.link_soporte for e in resultado.evidencias.all())
                        else NO
                    ),
                }
            )
        if not objetivos:
            cumplimiento = '—'
        elif not medicion_iniciada:
            cumplimiento = 'Se carga cuando termine el mes'
        else:
            cumplimiento = f'Cargado {cargados} de {len(objetivos)} · aprobado {aprobados}'
            if por_sistema:
                cumplimiento += f' ({por_sistema} por el sistema)'
            if cargados < len(objetivos):
                pendientes.append(
                    f'Cumplimiento: {len(objetivos) - cargados} objetivo(s) sin cargar'
                )
            elif aprobados < cargados:
                pendientes.append(f'Cumplimiento: {cargados - aprobados} por aprobar')

        # Challenge: cada reto del mes que le aplica.
        columnas_reto = {}
        aplica = participo = 0
        for reto in retos:
            if persona.pk not in publico_de[reto.pk]:
                columnas_reto[f'reto_{reto.pk}'] = 'No aplica'
                continue
            aplica += 1
            entrega = entregas.get((reto.pk, persona.pk))
            participo += entrega is not None
            columnas_reto[f'reto_{reto.pk}'] = 'Participó' if entrega else 'No ha participado'
            if entrega is None and reto.estado == EstadoReto.PUBLICADO:
                pendientes.append(f'Challenge: no ha participado en «{reto.titulo}»')
            filas_retos.append(
                {
                    **ficha,
                    'reto': reto.titulo,
                    'estado_reto': reto.get_estado_display(),
                    'cierra_el': reto.cierra_el,
                    'participo': SI if entrega else NO,
                    'entregado_el': (
                        timezone.localtime(entrega.created_at).date() if entrega else None
                    ),
                    'formato': entrega.get_formato_display() if entrega else '',
                }
            )

        # Valoración: lo que le toca responder como evaluador.
        suyas = valoracion_de.get(persona.pk, [])
        por_responder = sum(a.status != AssignmentStatus.COMPLETED for a in suyas)
        if por_responder:
            pendientes.append(f'Valoración: {por_responder} evaluación(es) por responder')
        for tarea in suyas:
            filas_valoracion.append(
                {
                    **ficha,
                    'evaluado': tarea.evaluatee.full_name,
                    'rol': tarea.get_evaluator_role_display(),
                    'estado': tarea.get_status_display(),
                    'ciclo': tarea.cycle.name,
                    'cierra_el': timezone.localtime(tarea.cycle.end_date).date(),
                    'enviada_el': (
                        timezone.localtime(tarea.completed_at).date()
                        if tarea.completed_at
                        else None
                    ),
                }
            )

        # Ejecución Planner.
        semana = ultima_semana.get(persona.pk)
        if persona.medir_planner and not persona.planner_url:
            pendientes.append('Planner: se mide, pero falta la URL de su plan')
        if persona.medir_planner:
            filas_planner.append(
                {
                    **ficha,
                    'url': persona.planner_url or 'Falta',
                    'ultima_semana': _texto_semana(semana),
                    'pct_weekly': _numero(semana.pct_weekly if semana else None),
                    'pct_daily': _numero(semana.pct_daily if semana else None),
                }
            )

        resumen.append(
            {
                **ficha,
                'tiene_pendientes': SI if pendientes else NO,
                'pendientes': ' · '.join(pendientes),
                'objetivos': len(objetivos),
                'peso': float(peso),
                'asignacion': asignacion,
                'aceptacion': aceptacion,
                'cumplimiento': cumplimiento,
                'retos': f'{participo} de {aplica}' if aplica else 'Ninguno le aplica',
                **columnas_reto,
                'valoracion': (
                    f'{len(suyas) - por_responder} de {len(suyas)} respondidas'
                    if suyas
                    else 'Nada por responder'
                ),
                'planner': (
                    ('Sí' if persona.planner_url else 'Sí, sin URL')
                    if persona.medir_planner
                    else 'No se mide'
                ),
                'planner_semana': _texto_semana(semana) if persona.medir_planner else '—',
            }
        )

    ficha_columnas = [
        ColumnaExport('Nombre', 'nombre', ancho=30),
        ColumnaExport('Correo', 'correo', ancho=32),
        ColumnaExport('Cargo', 'cargo', ancho=34),
        ColumnaExport('Área', 'area', ancho=22),
        ColumnaExport('Jefe', 'jefe', ancho=28),
    ]
    columnas_resumen = [
        *ficha_columnas,
        ColumnaExport('¿Tiene pendientes?', 'tiene_pendientes'),
        ColumnaExport('Pendientes', 'pendientes', ancho=80),
        ColumnaExport('Objetivos del mes', 'objetivos', 'entero'),
        ColumnaExport('Peso asignado (%)', 'peso'),
        ColumnaExport('Asignación', 'asignacion', ancho=24),
        ColumnaExport('Aceptación', 'aceptacion', ancho=26),
        ColumnaExport('Cumplimiento', 'cumplimiento', ancho=30),
        ColumnaExport('Retos: participó', 'retos', ancho=18),
        *[ColumnaExport(f'Reto: {reto.titulo}', f'reto_{reto.pk}', ancho=24) for reto in retos],
        ColumnaExport('Valoración', 'valoracion', ancho=24),
        ColumnaExport('Se mide en Planner', 'planner', ancho=18),
        ColumnaExport('Planner: última semana', 'planner_semana', ancho=28),
    ]
    hojas = [
        ('Resumen', columnas_resumen, resumen),
        (
            'Objetivos',
            [
                *ficha_columnas,
                ColumnaExport('Objetivo', 'objetivo', ancho=50),
                ColumnaExport('KPI', 'kpi', ancho=30),
                ColumnaExport('Peso (%)', 'peso'),
                ColumnaExport('Aceptación', 'aceptacion'),
                ColumnaExport('% cumplimiento', 'cumplimiento'),
                ColumnaExport('Validación', 'validacion'),
                ColumnaExport('Evidencia', 'evidencia'),
            ],
            filas_objetivos,
        ),
        (
            'Challenge',
            [
                *ficha_columnas,
                ColumnaExport('Reto', 'reto', ancho=44),
                ColumnaExport('Estado del reto', 'estado_reto'),
                ColumnaExport('Cierra el', 'cierra_el', 'fecha'),
                ColumnaExport('Participó', 'participo'),
                ColumnaExport('Entregó el', 'entregado_el', 'fecha'),
                ColumnaExport('Formato', 'formato', ancho=24),
            ],
            filas_retos,
        ),
        (
            'Valoración',
            [
                *ficha_columnas,
                ColumnaExport('Evalúa a', 'evaluado', ancho=30),
                ColumnaExport('Rol', 'rol', ancho=20),
                ColumnaExport('Estado', 'estado'),
                ColumnaExport('Ciclo', 'ciclo', ancho=44),
                ColumnaExport('Cierra el', 'cierra_el', 'fecha'),
                ColumnaExport('Enviada el', 'enviada_el', 'fecha'),
            ],
            filas_valoracion,
        ),
        (
            'Planner',
            [
                *ficha_columnas,
                ColumnaExport('URL del plan', 'url', ancho=40),
                ColumnaExport('Última semana', 'ultima_semana', ancho=30),
                ColumnaExport('% Weekly', 'pct_weekly'),
                ColumnaExport('% Daily', 'pct_daily'),
            ],
            filas_planner,
        ),
    ]
    respuesta = HttpResponse(
        construir_export_multihoja(hojas),
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    respuesta['Content-Disposition'] = f'attachment; filename="seguimiento-{mes:%Y-%m}.xlsx"'
    return respuesta
