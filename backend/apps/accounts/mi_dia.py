"""
«Tu día»: lo que le toca hoy a la persona, en una sola respuesta.

Lo usan la campana de la barra de arriba, los contadores del menú y el inicio.
Es una sola consulta para los tres: cada uno lee lo suyo de la misma caché.

    · El día hábil del mes, con el calendario de oficina (lunes a viernes sin
      festivos), que es el mismo de los plazos de Objetivos y KPIs.
    · Los pendientes de cada app a la que entra, con su plazo:
        Objetivos y KPIs → objetivos por aceptar, rechazos de su equipo por
                           corregir, resultados por cargar y por aprobar,
                           solicitudes de edición por aprobar, ediciones
                           aprobadas por hacer, planes del objetivo por
                           registrar y por cerrar, peticiones de apoyo por
                           atender y, del roadmap, los hitos propios vencidos,
                           por vencer, sin actualizar o movidos en cascada, y
                           los grandes objetivos sin publicar.
        Valoración       → evaluaciones por responder en un ciclo abierto.

Solo cuenta lo que sigue a tiempo: lo vencido ya lo acepta o lo aprueba el
sistema (`apps.performance.plazos`), así que no se le pide a nadie. El plan del
objetivo es la excepción: lo que se escribe en él no lo puede hacer el sistema,
así que lo vencido se sigue pidiendo, marcado como vencido.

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
RUTA_PLANES = '/inicio/performance/objetivos/planes'
RUTA_ROADMAP = '/inicio/performance/objetivos/roadmap'
#: El roadmap con el filtro «Mis hitos» puesto.
RUTA_MIS_HITOS = f'{RUTA_ROADMAP}?mios=1'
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
    pendientes += _pendientes_plan(user, hoy, cerrados)
    pendientes += _pendientes_roadmap(user, hoy)
    return pendientes


def _pendientes_plan(user, hoy: date, cerrados: list[date]) -> list[dict]:
    """
    Lo del plan del objetivo (ver `apps.performance.plan`).

    Quien edita los planes: los objetivos aceptados de este mes y del siguiente
    que siguen sin focos, y los planes del mes pasado sin cerrar. El líder (o a
    quien se escaló, o People): las peticiones de apoyo abiertas que le llegaron.
    """
    from apps.performance.api_permissions import (  # noqa: PLC0415
        asesores_y_promotores,
        con_plan_habilitado,
        puede_definir_a_cualquiera,
    )
    from apps.performance.models import EstadoApoyo, Objetivo, PeticionApoyo  # noqa: PLC0415
    from apps.performance.periodos import (  # noqa: PLC0415
        etiqueta_mes,
        mes_anterior,
        mes_siguiente,
        primer_dia,
    )
    from apps.performance.plan import (  # noqa: PLC0415
        SIN_ACEPTAR,
        plan_de,
        plazo_cierre,
        plazo_registro,
        plazo_respuesta_apoyo,
    )

    pendientes = []
    mes = primer_dia(hoy)
    # Los planes que edita: los suyos y, con asesores y promotores, los de su equipo.
    suyos = Q(colaborador=user) & ~asesores_y_promotores('colaborador__')
    de_su_equipo = Q(colaborador__manager=user) & asesores_y_promotores('colaborador__')
    meses = (mes_anterior(mes), mes, mes_siguiente(mes))
    objetivos = list(
        Objetivo.objects.filter(suyos | de_su_equipo, periodo__in=meses)
        .exclude(periodo__in=cerrados)
        .exclude(estado_aceptacion__in=SIN_ACEPTAR)
        .select_related('plan')
        .prefetch_related('plan__focos')
    )
    habilitados = con_plan_habilitado({o.colaborador_id for o in objetivos})
    objetivos = [o for o in objetivos if o.colaborador_id in habilitados]
    propios = all(o.colaborador_id == user.pk for o in objetivos)
    ruta = RUTA_MIS_OBJETIVOS if propios else RUTA_PLANES
    sin_focos = [
        o for o in objetivos if o.periodo >= mes and not (plan_de(o) and plan_de(o).focos.all())
    ]
    if sin_focos:
        cantidad = len(sin_focos)
        pendientes.append(
            _pendiente(
                'planes-por-registrar',
                'objetivos-kpis',
                'Planes por registrar',
                f'{_plural(cantidad, "objetivo sigue", "objetivos siguen")} sin plan: '
                'hasta 5 focos con responsable y fecha',
                cantidad,
                ruta,
                min(plazo_registro(o.periodo) for o in sin_focos),
            )
        )
    por_cerrar = [
        o for o in objetivos if o.periodo < mes and not (plan_de(o) and plan_de(o).cerrado)
    ]
    if por_cerrar:
        cantidad = len(por_cerrar)
        pendientes.append(
            _pendiente(
                'planes-por-cerrar',
                'objetivos-kpis',
                'Planes por cerrar',
                f'{_plural(cantidad, "plan", "planes")} de {etiqueta_mes(mes_anterior(mes))} '
                'sin el cierre: qué funcionó y qué ajustamos',
                cantidad,
                ruta,
                plazo_cierre(mes_anterior(mes)),
            )
        )

    filtro = Q(destinatario=user) | Q(escalado_a=user)
    if puede_definir_a_cualquiera(user):
        filtro |= Q(destinatario__isnull=True)
    abiertas = list(
        PeticionApoyo.objects.filter(
            filtro, estado__in=(EstadoApoyo.RECIBIDO, EstadoApoyo.EN_REVISION)
        )
        .exclude(solicitado_por=user)
        .only('pk', 'estado', 'created_at', 'fecha_limite')
    )
    if abiertas:
        cantidad = len(abiertas)
        pendientes.append(
            _pendiente(
                'apoyos-por-atender',
                'objetivos-kpis',
                'Peticiones de apoyo',
                f'{_plural(cantidad, "petición espera", "peticiones esperan")} que la atiendas',
                cantidad,
                RUTA_PLANES,
                min(
                    plazo_respuesta_apoyo(a) if a.estado == EstadoApoyo.RECIBIDO else a.fecha_limite
                    for a in abiertas
                ),
            )
        )
    return pendientes


def _pendientes_roadmap(user, hoy: date) -> list[dict]:
    """
    Lo del roadmap (ver `apps.performance.roadmap`).

    Al dueño: sus hitos publicados vencidos, los que vencen en 7 días, los que
    lleva 14 días sin actualizar y los que se corrieron en cascada esta
    semana. Al líder: sus grandes objetivos que siguen en borrador.
    """
    from apps.performance.models import (  # noqa: PLC0415
        EstadoGranObjetivo,
        GranObjetivo,
        Hito,
        ReprogramacionHito,
    )
    from apps.performance.roadmap import (  # noqa: PLC0415
        ABIERTOS,
        DIAS_EN_RIESGO,
        limite_actualizacion,
    )

    pendientes = []
    abiertos = list(
        Hito.objects.filter(
            dueno=user, estado__in=ABIERTOS, objetivo__estado=EstadoGranObjetivo.PUBLICADO
        ).only('pk', 'fecha', 'actualizado_en')
    )
    vencidos = [h for h in abiertos if h.fecha < hoy]
    if vencidos:
        cantidad = len(vencidos)
        pendientes.append(
            _pendiente(
                'hitos-vencidos',
                'objetivos-kpis',
                'Hitos vencidos',
                f'{_plural(cantidad, "hito pasó", "hitos pasaron")} su fecha compromiso: '
                'complétalos con la evidencia o pide reprogramarlos',
                cantidad,
                RUTA_MIS_HITOS,
                min(h.fecha for h in vencidos),
            )
        )
    por_vencer = [h for h in abiertos if 0 <= (h.fecha - hoy).days <= DIAS_EN_RIESGO]
    if por_vencer:
        cantidad = len(por_vencer)
        pendientes.append(
            _pendiente(
                'hitos-por-vencer',
                'objetivos-kpis',
                'Hitos por vencer',
                f'{_plural(cantidad, "hito vence", "hitos vencen")} en los próximos '
                f'{DIAS_EN_RIESGO} días',
                cantidad,
                RUTA_MIS_HITOS,
                min(h.fecha for h in por_vencer),
            )
        )
    # Lo vencido ya se pide arriba: no se cobra dos veces.
    sin_noticias = [h for h in abiertos if h.fecha >= hoy and limite_actualizacion(h) < hoy]
    if sin_noticias:
        cantidad = len(sin_noticias)
        pendientes.append(
            _pendiente(
                'hitos-sin-actualizar',
                'objetivos-kpis',
                'Hitos sin actualizar',
                f'{_plural(cantidad, "hito lleva", "hitos llevan")} más de dos semanas sin '
                'contar cómo va: actualiza el estado y el avance',
                cantidad,
                RUTA_MIS_HITOS,
                min(limite_actualizacion(h) for h in sin_noticias),
            )
        )
    hace_una_semana = timezone.now() - timedelta(days=7)
    movidos = (
        ReprogramacionHito.objects.filter(
            hito__dueno=user,
            hito__estado__in=ABIERTOS,
            origen__isnull=False,
            created_at__gte=hace_una_semana,
        )
        .exclude(autor=user)
        .values('hito')
        .distinct()
        .count()
    )
    if movidos:
        pendientes.append(
            _pendiente(
                'hitos-en-cascada',
                'objetivos-kpis',
                'Hitos movidos en cascada',
                f'{_plural(movidos, "hito tuyo cambió", "hitos tuyos cambiaron")} de fecha porque '
                'se corrió uno del que dependen',
                movidos,
                RUTA_MIS_HITOS,
                None,
            )
        )
    borradores = GranObjetivo.objects.filter(lider=user, estado=EstadoGranObjetivo.BORRADOR).count()
    if borradores:
        pendientes.append(
            _pendiente(
                'roadmap-sin-publicar',
                'objetivos-kpis',
                'Roadmap sin publicar',
                f'{_plural(borradores, "gran objetivo sigue", "grandes objetivos siguen")} en '
                'borrador: publícalos para que el equipo los vea',
                borradores,
                RUTA_ROADMAP,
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
