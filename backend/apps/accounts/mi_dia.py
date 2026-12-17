"""
«Tu día»: lo que le toca hoy a la persona, en una sola respuesta.

Lo usan la campana de la barra de arriba, los contadores del menú y el inicio.
Es una sola consulta para los tres: cada uno lee lo suyo de la misma caché.

    · El día hábil del mes, con el calendario de oficina (lunes a viernes sin
      festivos), que es el mismo de los plazos de Objetivos y KPIs.
    · Los pendientes de cada app a la que entra, con su plazo:
        Objetivos y KPIs → objetivos por aceptar, rechazos de su equipo por
                           corregir, resultados por cargar y por aprobar,
                           solicitudes de edición por aprobar y ediciones
                           aprobadas por hacer.
        Valoración       → evaluaciones por responder en un ciclo abierto.

Solo cuenta lo que sigue a tiempo: lo vencido ya lo acepta o lo aprueba el
sistema (`apps.performance.plazos`), así que no se le pide a nadie.

Los módulos se importan adentro de cada función: este archivo vive en
`accounts`, que ellos importan, y así no se arma un ciclo.
"""
from datetime import date, timedelta

from django.db.models import Q
from django.utils import timezone

#: Las rutas del frontend a las que lleva cada pendiente.
RUTA_MIS_OBJETIVOS = '/inicio/performance/objetivos/mis-objetivos'
RUTA_EQUIPO = '/inicio/performance/objetivos/equipo'
RUTA_PENDIENTES = '/inicio/performance/objetivos/pendientes'
RUTA_EVALUACIONES = '/inicio/valoracion/mis-evaluaciones'


def _plural(cantidad: int, singular: str, plural: str) -> str:
    return f'{cantidad} {singular if cantidad == 1 else plural}'


def _pendiente(clave, app, titulo, detalle, cantidad, ruta, vence: date | None) -> dict:
    return {
        'clave': clave,
        'app': app,
        'titulo': titulo,
        'detalle': detalle,
        'cantidad': cantidad,
        'ruta': ruta,
        'vence': vence,
    }


# ── El mes en días hábiles ─────────────────────────────────────────────────


def dia_habil_del_mes(hoy: date) -> dict:
    """En qué día hábil va el mes: «día 8 de 21», con el calendario de oficina."""
    from apps.performance.periodos import es_dia_habil, primer_dia  # noqa: PLC0415

    inicio = primer_dia(hoy)
    siguiente = primer_dia(inicio + timedelta(days=32))
    dias = [inicio + timedelta(days=n) for n in range((siguiente - inicio).days)]
    habiles = [dia for dia in dias if es_dia_habil(dia)]
    return {
        'hoy': hoy,
        'dia_habil': sum(1 for dia in habiles if dia <= hoy),
        'dias_habiles': len(habiles),
        'es_habil': es_dia_habil(hoy),
    }


# ── Objetivos y KPIs ───────────────────────────────────────────────────────


def _pendientes_performance(user, hoy: date) -> list[dict]:
    # noqa: PLC0415 en los imports: ver la nota del módulo.
    from apps.performance.api_permissions import (  # noqa: PLC0415
        aprobador_id,
        asesores_y_promotores,
        es_asesor_o_promotor,
        puede_aprobar_ediciones,
    )
    from apps.performance.models import (  # noqa: PLC0415
        EstadoAceptacion,
        EstadoPeriodo,
        EstadoSolicitudEdicion,
        EstadoValidacion,
        Objetivo,
        Periodo,
        Resultado,
        SolicitudEdicion,
    )
    from apps.performance.periodos import (  # noqa: PLC0415
        excepcion_vigente,
        mes_anterior,
        mes_siguiente,
        plazo_aceptacion,
        plazo_aprobacion,
        plazo_carga,
        primer_dia,
    )
    from apps.performance.plazos import dia_de_carga  # noqa: PLC0415

    pendientes = []
    registros = {r.periodo: r for r in Periodo.objects.all()}

    # Mis objetivos por aceptar, con el último día para responder.
    por_aceptar = {}
    for periodo in Objetivo.objects.filter(
        colaborador=user, estado_aceptacion=EstadoAceptacion.PENDIENTE
    ).values_list('periodo', flat=True):
        por_aceptar[periodo] = por_aceptar.get(periodo, 0) + 1
    a_tiempo = {
        periodo: (cantidad, plazo_aceptacion(periodo, registros.get(periodo)))
        for periodo, cantidad in por_aceptar.items()
    }
    a_tiempo = {p: (c, v) for p, (c, v) in a_tiempo.items() if v is None or v >= hoy}
    if a_tiempo:
        cantidad = sum(c for c, _ in a_tiempo.values())
        plazos = [v for _, v in a_tiempo.values() if v is not None]
        pendientes.append(
            _pendiente(
                'objetivos-por-aceptar',
                'objetivos-kpis',
                'Objetivos por aceptar',
                f'{_plural(cantidad, "objetivo espera", "objetivos esperan")} tu respuesta',
                cantidad,
                RUTA_MIS_OBJETIVOS,
                min(plazos) if plazos else None,
            )
        )

    # Lo que mi equipo rechazó y espera que yo corrija (mismo filtro que el resumen).
    reabiertos = [p for p, r in registros.items() if excepcion_vigente(r, hoy)]
    rechazados = Objetivo.objects.filter(
        Q(periodo__gte=mes_siguiente(hoy)) | Q(periodo__in=reabiertos),
        colaborador__manager=user,
        colaborador__is_active=True,
        estado_aceptacion=EstadoAceptacion.RECHAZADO,
    ).count()
    if rechazados:
        pendientes.append(
            _pendiente(
                'objetivos-rechazados',
                'objetivos-kpis',
                'Objetivos rechazados por tu equipo',
                f'{_plural(rechazados, "objetivo para corregir", "objetivos para corregir")}',
                rechazados,
                RUTA_EQUIPO,
                None,
            )
        )

    # Resultados del mes que terminó, por cargar hasta el día hábil 5. Los míos
    # (si no soy asesor ni promotor) y los de mis asesores y promotores.
    mes = mes_anterior(primer_dia(hoy))
    vence_carga = plazo_carga(mes)
    if vence_carga >= hoy:
        mios = Q() if es_asesor_o_promotor(user) else Q(colaborador=user)
        de_mi_gente = Q(colaborador__manager=user, colaborador__is_active=True) & (
            asesores_y_promotores('colaborador__')
        )
        filtro = de_mi_gente | mios if mios else de_mi_gente
        por_cargar = (
            Objetivo.objects.filter(filtro, periodo=mes)
            .exclude(estado_aceptacion=EstadoAceptacion.RECHAZADO)
            .filter(Q(resultado__isnull=True) | Q(resultado__porcentaje_cumplimiento__isnull=True))
            .count()
        )
        if por_cargar:
            pendientes.append(
                _pendiente(
                    'resultados-por-cargar',
                    'objetivos-kpis',
                    'Cumplimiento por cargar',
                    f'{_plural(por_cargar, "resultado", "resultados")} del mes pasado sin cargar',
                    por_cargar,
                    RUTA_MIS_OBJETIVOS,
                    vence_carga,
                )
            )

    # Resultados que esperan que yo los apruebe: los de mis directos, los de
    # los asesores y promotores de mis directos y, si soy el CEO, los míos.
    candidatos = (
        Resultado.objects.filter(
            Q(objetivo__colaborador__manager=user)
            | Q(objetivo__colaborador__manager__manager=user)
            | Q(objetivo__colaborador=user),
            estado_validacion=EstadoValidacion.PENDIENTE,
            porcentaje_cumplimiento__isnull=False,
            objetivo__colaborador__is_active=True,
        )
        .select_related('objetivo__colaborador__manager')
        # Las fotos no hacen falta para saber quién aprueba: no viajan.
        .defer('objetivo__colaborador__foto', 'objetivo__colaborador__manager__foto')
    )
    plazos_aprobar = []
    for resultado in candidatos:
        colaborador = resultado.objetivo.colaborador
        if aprobador_id(colaborador) != user.pk:
            continue
        plazo = plazo_aprobacion(resultado.objetivo.periodo, dia_de_carga(resultado))
        if plazo >= hoy:
            plazos_aprobar.append(plazo)
    if plazos_aprobar:
        cantidad = len(plazos_aprobar)
        pendientes.append(
            _pendiente(
                'resultados-por-aprobar',
                'objetivos-kpis',
                'Resultados por aprobar',
                f'{_plural(cantidad, "resultado espera", "resultados esperan")} tu aprobación',
                cantidad,
                RUTA_PENDIENTES,
                min(plazos_aprobar),
            )
        )

    # Editar objetivos con el mes congelado (ver `apps.performance.edicion`).
    # Un mes cerrado ya no se toca: lo de esos meses no se le pide a nadie.
    cerrados = [p for p, r in registros.items() if r.estado == EstadoPeriodo.CERRADO]
    solicitudes = SolicitudEdicion.objects.exclude(objetivo__periodo__in=cerrados)
    if puede_aprobar_ediciones(user):
        por_aprobar = (
            solicitudes.filter(estado=EstadoSolicitudEdicion.PENDIENTE)
            .exclude(solicitado_por=user)
            .count()
        )
        if por_aprobar:
            pendientes.append(
                _pendiente(
                    'ediciones-por-aprobar',
                    'objetivos-kpis',
                    'Solicitudes de edición',
                    f'{_plural(por_aprobar, "objetivo espera", "objetivos esperan")} tu '
                    'aprobación para editarse',
                    por_aprobar,
                    RUTA_EQUIPO,
                    None,
                )
            )
    aprobadas = solicitudes.filter(
        estado=EstadoSolicitudEdicion.APROBADA, solicitado_por=user
    ).count()
    if aprobadas:
        pendientes.append(
            _pendiente(
                'ediciones-aprobadas',
                'objetivos-kpis',
                'Ediciones aprobadas',
                f'{_plural(aprobadas, "objetivo que puedes", "objetivos que puedes")} editar '
                'una vez',
                aprobadas,
                RUTA_EQUIPO,
                None,
            )
        )
    return pendientes


# ── Valoración ─────────────────────────────────────────────────────────────


def _pendientes_valoracion(user) -> list[dict]:
    from apps.valoracion.models import Assignment, AssignmentStatus, Cycle  # noqa: PLC0415

    abiertas = Assignment.objects.filter(
        Cycle.open_filter('cycle__'), evaluator=user, status=AssignmentStatus.PENDING
    ).values_list('cycle__end_date', flat=True)
    cierres = list(abiertas)
    if not cierres:
        return []
    cantidad = len(cierres)
    return [
        _pendiente(
            'evaluaciones-por-responder',
            'valoracion',
            'Evaluaciones por responder',
            f'{_plural(cantidad, "evaluación pendiente", "evaluaciones pendientes")}',
            cantidad,
            RUTA_EVALUACIONES,
            timezone.localtime(min(cierres)).date(),
        )
    ]


# ── Todo junto ─────────────────────────────────────────────────────────────


def mi_dia(user) -> dict:
    hoy = timezone.localdate()
    apps = set(user.get_accessible_applications().values_list('code', flat=True))
    pendientes = []
    if 'objetivos-kpis' in apps:
        pendientes += _pendientes_performance(user, hoy)
    if 'valoracion' in apps:
        pendientes += _pendientes_valoracion(user)
    # Lo que vence primero, arriba; lo que no tiene plazo, al final.
    pendientes.sort(key=lambda p: (p['vence'] is None, p['vence'] or hoy))
    return {**dia_habil_del_mes(hoy), 'pendientes': pendientes}
