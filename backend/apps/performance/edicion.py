"""
Editar un objetivo cuando su mes ya se congeló, con permiso.

Los objetivos de un mes se congelan solos cuando el mes empieza (A9). Para
cambiar uno después:

    · Lo pide quien lo define —el jefe directo, People o un administrador—
      con el botón «Editar» de la fila. El motivo es opcional.
    · Lo aprueba o lo rechaza quien tiene el permiso «Aprobar ediciones de
      objetivos» (`APROBAR_EDICION`), o un administrador. Nadie aprueba lo que
      pidió él mismo.
    · Aprobada, quien la pidió puede editar el objetivo una sola vez: el
      objetivo, el KPI, el peso o la fuente; no la persona ni el mes. Al
      guardar, la solicitud queda «usada» con cómo estaba antes y cómo quedó.
      Guardar sin cambiar nada no gasta el permiso.
    · Rechazada, quien la pidió lo ve en la fila, con el comentario, y puede
      volver a pedirla.
    · Hay una sola solicitud abierta (por aprobar o aprobada sin usar) por
      objetivo.
    · La edición con permiso no reabre la aceptación: el plazo para responder
      ya pasó. El cambio queda en el historial, que el colaborador también ve.
    · Mientras el mes se puede editar no hace falta pedir nada, y un mes
      cerrado ya no se toca, ni con permiso.

Para cambiar muchos objetivos de un mes, People sigue teniendo la excepción
del A9: habilitar la edición del mes entero hasta una fecha.
"""
from datetime import date
from decimal import Decimal

from apps.accounts.consultas import sin_fotos

from .api_permissions import puede_aprobar_ediciones, puede_definir
from .models import EstadoPeriodo, EstadoSolicitudEdicion, SolicitudEdicion
from .periodos import etiqueta_mes, puede_editarse

#: Lo que se puede cambiar con la edición aprobada, y lo que se guarda antes y después.
CAMPOS_EDITABLES = ('objetivo', 'kpi', 'peso', 'fuente_datos')

#: Los estados de una solicitud que sigue abierta.
ABIERTAS = (EstadoSolicitudEdicion.PENDIENTE, EstadoSolicitudEdicion.APROBADA)


def _peso_texto(peso) -> str:
    """`Decimal('30.00')` → `'30'`: igual se lea de la base o del formulario."""
    return format(Decimal(peso).normalize(), 'f')


def campos(objetivo) -> dict:
    """El objetivo tal como está: lo que se guarda en `antes` y `despues`."""
    return {
        'objetivo': objetivo.objetivo,
        'kpi': objetivo.kpi,
        'peso': _peso_texto(objetivo.peso),
        'fuente_datos': objetivo.fuente_datos,
    }


def _cerrado(registro) -> bool:
    return registro is not None and registro.estado == EstadoPeriodo.CERRADO


def ultima_solicitud(objetivo):
    """La solicitud más reciente del objetivo, o `None`. Usa lo que traiga el prefetch."""
    solicitudes = list(objetivo.solicitudes_edicion.all())
    return solicitudes[0] if solicitudes else None


def solicitud_abierta(objetivo):
    solicitud = ultima_solicitud(objetivo)
    return solicitud if solicitud is not None and solicitud.estado in ABIERTAS else None


def por_que_no_solicita(user, objetivo, hoy: date, registro) -> str:
    """
    Por qué esta persona no puede pedir editar el objetivo; vacío si puede.

    `registro` es el `Periodo` del mes (o `None`). El texto es el que ve la
    persona: dice qué pasa y qué hacer.
    """
    if not puede_definir(user, objetivo.colaborador):
        return 'Piden editar un objetivo su jefe directo, People o un administrador.'
    if _cerrado(registro):
        return f'{etiqueta_mes(objetivo.periodo)} está cerrado: sus objetivos ya no se modifican.'
    editable, _motivo = puede_editarse(objetivo.periodo, registro, hoy)
    if editable:
        return 'Este mes todavía se puede editar: cambia el objetivo directamente.'
    abierta = solicitud_abierta(objetivo)
    if abierta is not None and abierta.estado == EstadoSolicitudEdicion.PENDIENTE:
        nombre = abierta.solicitado_por.full_name if abierta.solicitado_por_id else 'alguien'
        return f'Ya hay una solicitud por aprobar: la hizo {nombre}.'
    if abierta is not None:
        return 'La edición ya está aprobada: falta que quien la pidió guarde el cambio.'
    return ''


def por_que_no_resuelve(user, solicitud, registro) -> str:
    """Por qué esta persona no puede aprobar ni rechazar la solicitud; vacío si puede."""
    if not puede_aprobar_ediciones(user):
        return (
            'Las solicitudes de edición las aprueba quien tiene el permiso «Aprobar ediciones '
            'de objetivos», o un administrador.'
        )
    if solicitud.solicitado_por_id == user.pk:
        return 'No puedes aprobar una solicitud tuya: la aprueba otra persona con el permiso.'
    if solicitud.estado != EstadoSolicitudEdicion.PENDIENTE:
        return f'Esta solicitud ya no está por aprobar: quedó «{solicitud.get_estado_display()}».'
    if _cerrado(registro):
        periodo = solicitud.objetivo.periodo
        return f'{etiqueta_mes(periodo)} está cerrado: sus objetivos ya no se modifican.'
    return ''


def puede_editar_con_permiso(user, objetivo, hoy: date, registro) -> bool:
    """
    Si quien pregunta tiene, sobre este objetivo congelado, una edición aprobada sin usar.

    Solo quien la pidió, y mientras siga pudiendo definir los objetivos de esa
    persona: si dejó de ser su jefe, el permiso ya no le sirve.
    """
    abierta = solicitud_abierta(objetivo)
    if abierta is None or abierta.estado != EstadoSolicitudEdicion.APROBADA:
        return False
    if abierta.solicitado_por_id != user.pk or _cerrado(registro):
        return False
    editable, _motivo = puede_editarse(objetivo.periodo, registro, hoy)
    return not editable and puede_definir(user, objetivo.colaborador)


def aprobada_para_guardar(user, objetivo_id: int, registro):
    """
    La solicitud aprobada que `user` va a usar al guardar el objetivo, bloqueada
    hasta que termine la transacción; `None` si no tiene.

    El bloqueo evita que dos pestañas usen el mismo permiso a la vez.
    """
    if _cerrado(registro):
        return None
    # `of=('self',)`: en PostgreSQL el bloqueo no se puede aplicar al lado
    # opcional del JOIN de `resuelta_por`; basta con bloquear la solicitud.
    return (
        sin_fotos(SolicitudEdicion.objects.select_related('resuelta_por'))
        .select_for_update(of=('self',))
        .filter(
            objetivo_id=objetivo_id,
            estado=EstadoSolicitudEdicion.APROBADA,
            solicitado_por=user,
        )
        .first()
    )
