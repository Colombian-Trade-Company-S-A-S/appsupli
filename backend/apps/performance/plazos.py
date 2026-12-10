"""
Lo que hace el sistema cuando vence un plazo de Objetivos y KPIs.

    Aceptar · Lo que siga «por aceptar» cuando vence el plazo para responder
              (el día antes de que empiece el mes, o el fin de la edición que
              habilitó People) queda aceptado.
    Aprobar · Lo que siga «por aprobar» cuando vence el plazo de quien aprueba
              (el día hábil 7 del mes siguiente; lo cargado tarde, dos días
              hábiles después de la carga) queda aprobado.

Las fechas salen de `periodos.py`. Nada de esto toca lo rechazado ni lo
devuelto: eso ya tuvo respuesta y espera una corrección.

Lo que hace el sistema queda en el historial sin autor y con el plazo que
venció en el comentario. Se aplica al entrar a Objetivos y KPIs
(`apps.performance.middleware.PlazosMiddleware`), así no depende de una tarea
programada. Cada cambio es condicional —solo si sigue pendiente—, así que dos
peticiones a la vez no lo registran dos veces.
"""
from datetime import date, datetime, time, timedelta

from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

from .aceptacion import registrar
from .models import (
    AccionHistorial,
    AccionObjetivo,
    EstadoAceptacion,
    EstadoPeriodo,
    EstadoValidacion,
    HistorialResultado,
    Objetivo,
    Periodo,
    Resultado,
)
from .periodos import (
    DIA_HABIL_APROBACION,
    DIAS_HABILES_PARA_APROBAR,
    dia_habil,
    etiqueta_dia,
    mes_anterior,
    plazo_aceptacion,
    plazo_aprobacion,
    primer_dia,
)

#: Cómo se nombra al sistema donde va el nombre de una persona.
SISTEMA = 'Sistema'


def dia_de_carga(resultado) -> date:
    """El día en que se cargó o se corrigió por última vez; sin fecha, el día en que se creó."""
    return timezone.localtime(resultado.fecha_carga or resultado.created_at).date()


def plazo_del_resultado(resultado, periodo: date) -> date:
    """Hasta qué día se aprueba este resultado."""
    return plazo_aprobacion(periodo, dia_de_carga(resultado))


# ── Qué venció ─────────────────────────────────────────────────────────────


def objetivos_por_aceptar_vencidos(hoy: date) -> list[tuple[Objetivo, date]]:
    """Los objetivos «por aceptar» cuyo plazo para responder ya pasó, con ese plazo."""
    # El plazo base es el día antes del mes: venció si el mes ya empezó. Una
    # edición de People abierta lo corre, y esa se descarta en la misma
    # consulta: así, casi siempre, no vuelve ninguna fila.
    edicion_abierta = Periodo.objects.filter(
        periodo=OuterRef('periodo'), edicion_habilitada=True
    ).filter(Q(edicion_hasta__isnull=True) | Q(edicion_hasta__gte=hoy))
    candidatos = list(
        Objetivo.objects.filter(
            estado_aceptacion=EstadoAceptacion.PENDIENTE, periodo__lte=hoy
        ).exclude(Exists(edicion_abierta))
    )
    if not candidatos:
        return []
    registros = {
        registro.periodo: registro
        for registro in Periodo.objects.filter(periodo__in={o.periodo for o in candidatos})
    }
    vencidos = []
    for objetivo in candidatos:
        plazo = plazo_aceptacion(objetivo.periodo, registros.get(objetivo.periodo))
        if plazo is not None and plazo < hoy:
            vencidos.append((objetivo, plazo))
    return vencidos


def resultados_por_aprobar_vencidos(hoy: date) -> list[tuple[Resultado, date]]:
    """Los resultados «por aprobar» cuyo plazo para aprobarlos ya pasó, con ese plazo."""
    # El plazo más temprano es el día hábil 7 del mes siguiente al medido:
    # solo pueden haber vencido los meses cuyo día 7 ya pasó.
    mes = primer_dia(hoy)
    tope = (
        mes_anterior(mes)
        if dia_habil(mes, DIA_HABIL_APROBACION) < hoy
        else mes_anterior(mes_anterior(mes))
    )
    # Y lo cargado hace dos días o menos sigue dentro de sus dos días hábiles.
    reciente = timezone.make_aware(
        datetime.combine(hoy - timedelta(days=DIAS_HABILES_PARA_APROBAR), time.min)
    )
    mes_cerrado = Periodo.objects.filter(
        periodo=OuterRef('objetivo__periodo'), estado=EstadoPeriodo.CERRADO
    )
    candidatos = (
        Resultado.objects.filter(
            estado_validacion=EstadoValidacion.PENDIENTE,
            porcentaje_cumplimiento__isnull=False,
            objetivo__periodo__lte=tope,
        )
        .filter(Q(fecha_carga__lt=reciente) | Q(fecha_carga__isnull=True, created_at__lt=reciente))
        # Un mes cerrado ya no se modifica: ni por la mano de alguien ni por el sistema.
        .exclude(Exists(mes_cerrado))
        .select_related('objetivo')
    )
    vencidos = []
    for resultado in candidatos:
        plazo = plazo_del_resultado(resultado, resultado.objetivo.periodo)
        if plazo < hoy:
            vencidos.append((resultado, plazo))
    return vencidos


# ── Lo que hace el sistema ─────────────────────────────────────────────────


def _aceptar(objetivo: Objetivo, plazo: date) -> bool:
    with transaction.atomic():
        cambiado = Objetivo.objects.filter(
            pk=objetivo.pk, estado_aceptacion=EstadoAceptacion.PENDIENTE
        ).update(estado_aceptacion=EstadoAceptacion.ACEPTADO, updated_at=timezone.now())
        if cambiado:
            registrar(
                objetivo,
                AccionObjetivo.ACEPTADO,
                None,
                f'Aceptado por el sistema: el plazo para responder venció el '
                f'{etiqueta_dia(plazo)}.',
            )
    return bool(cambiado)


def _aprobar(resultado: Resultado, plazo: date) -> bool:
    with transaction.atomic():
        ahora = timezone.now()
        cambiado = Resultado.objects.filter(
            pk=resultado.pk, estado_validacion=EstadoValidacion.PENDIENTE
        ).update(
            estado_validacion=EstadoValidacion.VALIDADO,
            validado_por=None,
            fecha_validacion=ahora,
            updated_at=ahora,
        )
        if cambiado:
            HistorialResultado.registrar(
                resultado,
                AccionHistorial.VALIDADO,
                None,
                f'Aprobado por el sistema: el plazo para aprobarlo venció el '
                f'{etiqueta_dia(plazo)}.',
            )
    return bool(cambiado)


def aplicar_plazos(hoy: date | None = None, simular: bool = False) -> dict[str, list]:
    """
    Acepta y aprueba lo que se quedó sin respuesta al vencer su plazo.

    Devuelve `{'aceptados': [(objetivo, plazo)], 'aprobados': [(resultado, plazo)]}`
    con lo que cambió; con `simular`, lo que cambiaría, sin tocar nada.
    """
    hoy = hoy or timezone.localdate()
    aceptados = objetivos_por_aceptar_vencidos(hoy)
    aprobados = resultados_por_aprobar_vencidos(hoy)
    if not simular:
        aceptados = [
            (objetivo, plazo) for objetivo, plazo in aceptados if _aceptar(objetivo, plazo)
        ]
        aprobados = [
            (resultado, plazo) for resultado, plazo in aprobados if _aprobar(resultado, plazo)
        ]
    return {'aceptados': aceptados, 'aprobados': aprobados}
