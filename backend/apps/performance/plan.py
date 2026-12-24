"""
El plan del objetivo: cómo se va a cumplir cada objetivo del mes.

Es el framework «Plan del objetivo» de People (noviembre de 2026), con lo que
respondió Johana Vásquez el 4 de diciembre:

    · Un plan por objetivo del mes, con máximo cinco focos. Un foco es el cómo,
      no una tarea (las tareas siguen en Planner): descripción, responsable,
      fecha compromiso y estado.
    · Solo para objetivos aceptados, y solo si el dueño tiene el plan
      habilitado: el piloto se activa persona por persona.
    · Lo registra y lo edita el dueño del objetivo. Con asesores y promotores,
      su jefe inmediato, igual que el resultado. El líder comenta.
    · El responsable de un foco es alguien del equipo del dueño: él, su jefe,
      sus compañeros (los que tienen el mismo jefe) o las personas a su cargo.
    · Un foco se reprograma con motivo y conserva la fecha original. Si la
      fecha nueva cae en el mes siguiente, el foco pasa al plan de un objetivo
      de ese mes.
    · «No realizado» pide motivo y no impide cerrar.
    · El plan queda «ejecutado» cuando todos sus focos están completados.
    · Cerrarlo pide que cada foco quede completado o no realizado, y escribir
      qué funcionó y qué se ajusta. Solo el líder lo reabre, con motivo.
    · Una petición de apoyo la recibe el líder de quien la pide. Si en dos
      días hábiles no la atiende, escala al jefe de ese líder.
    · Ciclo: registro hasta el día 3 del mes, revisión con el líder el día 15
      y cierre hasta el día 5 del mes siguiente. No bloquea: lo que pasa del
      plazo queda marcado como vencido y en la campana.
    · Lo ven el dueño, sus líderes hacia arriba y quien ve toda la
      organización (CEO y People). Comenta cualquiera de ellos.

El vínculo con hitos del Roadmap queda para cuando exista ese módulo: el
framework dice que el plan funciona sin él.
"""

from datetime import date, datetime, time, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User

from .api_permissions import (
    con_plan_habilitado,
    es_aprobador_de,
    es_asesor_o_promotor,
    es_jefe_de,
    es_lider,
    plan_habilitado,
    puede_definir_a_cualquiera,
    puede_ver,
    puede_ver_todo,
)
from .models import (
    AccionPlan,
    EstadoAceptacion,
    EstadoApoyo,
    EstadoFoco,
    EstadoPeriodo,
    HistorialPlan,
    Objetivo,
    PeticionApoyo,
)
from .periodos import etiqueta_dia, etiqueta_mes, mes_siguiente, primer_dia, sumar_dias_habiles

#: Lo mínimo que pide cada texto, como en el prototipo aprobado.
MINIMO_DESCRIPCION = 15
MINIMO_MOTIVO = 10
MINIMO_CIERRE = 15
MINIMO_NECESITO = 15
MINIMO_RESPUESTA = 15
MAXIMO_TEXTO = 2000

#: El ciclo del plan, en días del calendario.
DIA_REGISTRO = 3
DIA_REVISION = 15
DIA_CIERRE = 5
#: Cuántos días hábiles tiene el líder para atender una petición de apoyo.
DIAS_HABILES_APOYO = 2

SIN_PLAN = 'sin_plan'
REGISTRADO = 'registrado'
EJECUTADO = 'ejecutado'
CERRADO = 'cerrado'
ETIQUETA_ESTADO = {
    SIN_PLAN: 'Sin plan',
    REGISTRADO: 'Registrado',
    EJECUTADO: 'Ejecutado',
    CERRADO: 'Cerrado',
}

#: Los estados con los que un foco ya no está pendiente.
FINALES = (EstadoFoco.COMPLETADO, EstadoFoco.NO_REALIZADO)
#: Las peticiones de apoyo que siguen esperando algo.
APOYOS_ABIERTOS = (EstadoApoyo.RECIBIDO, EstadoApoyo.EN_REVISION, EstadoApoyo.DERIVADO)
#: A qué estado puede pasar una petición desde cada uno.
TRANSICIONES_APOYO = {
    EstadoApoyo.RECIBIDO: (EstadoApoyo.EN_REVISION, EstadoApoyo.DERIVADO, EstadoApoyo.RESUELTO),
    EstadoApoyo.EN_REVISION: (EstadoApoyo.DERIVADO, EstadoApoyo.RESUELTO),
    EstadoApoyo.DERIVADO: (EstadoApoyo.RESUELTO,),
    EstadoApoyo.RESUELTO: (),
}

#: Los objetivos que todavía esperan respuesta del colaborador: sin plan aún.
SIN_ACEPTAR = (EstadoAceptacion.PENDIENTE, EstadoAceptacion.RECHAZADO)


# ── Estado ─────────────────────────────────────────────────────────────────


def estado_del_plan(plan, focos) -> str:
    """`sin_plan`, `registrado`, `ejecutado` o `cerrado`. `plan` puede ser `None`."""
    if plan is not None and plan.cerrado:
        return CERRADO
    if not focos:
        return SIN_PLAN
    if all(foco.estado == EstadoFoco.COMPLETADO for foco in focos):
        return EJECUTADO
    return REGISTRADO


def foco_vencido(foco, hoy: date) -> bool:
    """Pasó su fecha y no está completado ni marcado como no realizado."""
    return foco.estado not in FINALES and foco.fecha is not None and foco.fecha < hoy


def plan_de(objetivo):
    """El plan del objetivo, o `None` si no tiene; sin otra consulta si viene precargado."""
    try:
        return objetivo.plan
    except Objetivo.plan.RelatedObjectDoesNotExist:
        return None


def resumen(objetivo, hoy: date) -> dict:
    """Lo que muestran la fila del objetivo y el tablero del líder, sin abrir el plan."""
    plan = plan_de(objetivo)
    focos = list(plan.focos.all()) if plan else []
    apoyos = list(plan.apoyos.all()) if plan else []
    return {
        'estado': estado_del_plan(plan, focos),
        'disponible': objetivo.estado_aceptacion not in SIN_ACEPTAR,
        'focos': len(focos),
        'completados': sum(foco.estado == EstadoFoco.COMPLETADO for foco in focos),
        'vencidos': sum(foco_vencido(foco, hoy) for foco in focos),
        'apoyos_abiertos': sum(apoyo.estado in APOYOS_ABIERTOS for apoyo in apoyos),
        'registro_vencido': not focos and hoy > plazo_registro(objetivo.periodo),
        'cierre_vencido': not (plan and plan.cerrado) and hoy > plazo_cierre(objetivo.periodo),
    }


# ── Ciclo ──────────────────────────────────────────────────────────────────


def fin_de_mes(periodo: date) -> date:
    return mes_siguiente(periodo) - timedelta(days=1)


def plazo_registro(periodo: date) -> date:
    return primer_dia(periodo).replace(day=DIA_REGISTRO)


def dia_revision(periodo: date) -> date:
    return primer_dia(periodo).replace(day=DIA_REVISION)


def plazo_cierre(periodo: date) -> date:
    return mes_siguiente(periodo).replace(day=DIA_CIERRE)


def ciclo(periodo: date, hoy: date) -> dict:
    """
    Las fechas del ciclo y en qué etapa va: registro, seguimiento, revisión o cierre.

    El registro va hasta el día 3; el seguimiento, hasta la revisión con el
    líder el día 15; desde ahí hasta que termina el mes, la revisión; y cuando
    el mes termina, el cierre (hasta el día 5 del siguiente).
    """
    registro, revision, cierre = (
        plazo_registro(periodo),
        dia_revision(periodo),
        plazo_cierre(periodo),
    )
    if hoy <= registro:
        etapa = 'registro'
    elif hoy < revision:
        etapa = 'seguimiento'
    elif hoy <= fin_de_mes(periodo):
        etapa = 'revision'
    else:
        etapa = 'cierre'
    return {'registro': registro, 'revision': revision, 'cierre': cierre, 'etapa': etapa}


def plazo_respuesta_apoyo(apoyo) -> date:
    """Hasta qué día tiene el líder para atender la petición: dos días hábiles."""
    pedida = timezone.localtime(apoyo.created_at).date()
    return sumar_dias_habiles(pedida, DIAS_HABILES_APOYO)


# ── Quién ──────────────────────────────────────────────────────────────────


def editor_id(objetivo) -> int:
    """Quién registra y edita el plan: el dueño; con asesores y promotores, su jefe."""
    colaborador = objetivo.colaborador
    if es_asesor_o_promotor(colaborador) and colaborador.manager_id:
        return colaborador.manager_id
    return colaborador.pk


def editor_de(objetivo):
    colaborador = objetivo.colaborador
    if editor_id(objetivo) == colaborador.pk:
        return colaborador
    return colaborador.manager


def lideres_de(colaborador) -> set[int]:
    """Los ids de toda la línea de jefes de alguien, hacia arriba."""
    ids, actual = set(), colaborador.manager_id
    while actual and actual not in ids and actual != colaborador.pk:
        ids.add(actual)
        actual = User.objects.filter(pk=actual).values_list('manager_id', flat=True).first()
    return ids


def puede_ver_plan(user, objetivo) -> bool:
    """El dueño, quien edita su plan, sus líderes hacia arriba, y CEO y People."""
    colaborador = objetivo.colaborador
    if puede_ver(user, colaborador) or user.pk == editor_id(objetivo):
        return True
    return user.pk in lideres_de(colaborador)


def ve_planes(user) -> bool:
    """
    Si se le ofrece el tablero de planes del equipo.

    CEO y People siempre; el líder, si alguien de su equipo hacia abajo tiene
    el plan habilitado. Así, durante el piloto, no le aparece vacío a todos.
    """
    if puede_ver_todo(user):
        return True
    if not es_lider(user):
        return False
    from .pendientes import equipo_completo  # noqa: PLC0415 (pendientes importa las vistas)

    return bool(con_plan_habilitado(equipo_completo(user)))


def responsables_posibles(objetivo):
    """El equipo del dueño: él, su jefe, sus compañeros y las personas a su cargo."""
    colaborador = objetivo.colaborador
    filtro = Q(pk=colaborador.pk) | Q(manager_id=colaborador.pk)
    if colaborador.manager_id:
        filtro |= Q(pk=colaborador.manager_id) | Q(manager_id=colaborador.manager_id)
    return User.objects.filter(filtro, is_active=True).order_by('first_name', 'last_name')


def mes_cerrado(registro) -> bool:
    return registro is not None and registro.estado == EstadoPeriodo.CERRADO


def por_que_sin_plan(objetivo) -> str:
    """Por qué este objetivo no lleva plan; vacío si lo lleva (aunque el mes esté cerrado)."""
    if not plan_habilitado(objetivo.colaborador):
        return f'El plan del objetivo no está habilitado para {objetivo.colaborador.full_name}.'
    if objetivo.estado_aceptacion in SIN_ACEPTAR:
        return 'El plan se registra cuando el objetivo está aceptado.'
    return ''


def por_que_no_disponible(objetivo, registro) -> str:
    """Por qué el plan de este objetivo no se puede tocar (para nadie); vacío si se puede."""
    motivo = por_que_sin_plan(objetivo)
    if motivo:
        return motivo
    if mes_cerrado(registro):
        return f'{etiqueta_mes(objetivo.periodo)} está cerrado: su plan ya no se modifica.'
    return ''


def por_que_no_edita(user, objetivo, plan, registro) -> str:
    """Por qué esta persona no puede tocar el plan; vacío si puede."""
    motivo = por_que_no_disponible(objetivo, registro)
    if motivo:
        return motivo
    if user.pk != editor_id(objetivo):
        editor = editor_de(objetivo)
        nombre = editor.full_name if editor else 'el dueño del objetivo'
        return f'El plan lo registra y lo edita {nombre}. Tú puedes dejarle comentarios.'
    if plan is not None and plan.cerrado:
        return 'El plan ya está cerrado. Si hay que ajustarlo, tu líder puede reabrirlo.'
    return ''


def por_que_no_cierra(user, objetivo, plan, focos, registro) -> str:
    motivo = por_que_no_edita(user, objetivo, plan, registro)
    if motivo:
        return motivo
    if not focos:
        return 'Agrega al menos un foco antes de cerrar el plan.'
    if not all(foco.estado in FINALES for foco in focos):
        return 'Para cerrar, cada foco debe quedar «Completado» o «No realizado».'
    return ''


def es_lider_del_plan(user, objetivo) -> bool:
    """
    Quien reabre un plan cerrado: el jefe del dueño o quien aprueba su resultado.

    Quien lo editó no se lo reabre (con asesores, su jefe: lo reabre el Trade
    Marketing Manager), salvo que no tenga a nadie arriba: el CEO.
    """
    colaborador = objetivo.colaborador
    if not (es_jefe_de(user, colaborador) or es_aprobador_de(user, colaborador)):
        return False
    return user.pk != editor_id(objetivo) or colaborador.manager_id is None


def por_que_no_reabre(user, objetivo, plan, registro) -> str:
    """Solo el líder reabre un plan cerrado, y con motivo."""
    if plan is None or not plan.cerrado:
        return 'El plan no está cerrado.'
    if not es_lider_del_plan(user, objetivo):
        return 'Solo el líder del dueño del objetivo puede reabrir el plan.'
    if mes_cerrado(registro):
        return f'{etiqueta_mes(objetivo.periodo)} está cerrado: su plan ya no se modifica.'
    return ''


def puede_atender_apoyo(user, apoyo) -> bool:
    """El líder que la recibió, a quien se escaló, o People. Nadie atiende la suya."""
    if apoyo.solicitado_por_id == user.pk:
        return False
    if user.pk in (apoyo.destinatario_id, apoyo.escalado_a_id):
        return True
    return puede_definir_a_cualquiera(user)


# ── Validaciones de los textos y las fechas ───────────────────────────────


def texto(datos: dict, campo: str, minimo: int, mensaje: str) -> str:
    """El texto del campo, recortado; si es corto o largo, un error con ese campo."""
    valor = str(datos.get(campo) or '').strip()
    if len(valor) < minimo:
        raise ValidationError({campo: mensaje})
    if len(valor) > MAXIMO_TEXTO:
        raise ValidationError({campo: f'Máximo {MAXIMO_TEXTO} caracteres.'})
    return valor


def fecha(datos: dict, campo: str, mensaje: str) -> date:
    try:
        return date.fromisoformat(str(datos.get(campo) or ''))
    except ValueError as exc:
        raise ValidationError({campo: mensaje}) from exc


def en_el_mes(dia: date, periodo: date) -> bool:
    return primer_dia(dia) == primer_dia(periodo)


def motivo_fuera_del_mes(periodo: date) -> str:
    return (
        f'La fecha debe estar dentro de {etiqueta_mes(periodo).lower()}: del '
        f'{etiqueta_dia(primer_dia(periodo))} al {etiqueta_dia(fin_de_mes(periodo))}.'
    )


# ── Historial ──────────────────────────────────────────────────────────────


def registrar(plan, accion: str, autor, detalle: str = '') -> HistorialPlan:
    return HistorialPlan.objects.create(plan=plan, accion=accion, autor=autor, detalle=detalle)


def corto(valor: str, largo: int = 80) -> str:
    valor = ' '.join((valor or '').split())
    return valor if len(valor) <= largo else f'{valor[: largo - 1]}…'


# ── Lo que hace el sistema: escalar lo que el líder no atendió ─────────────


def apoyos_por_escalar(hoy: date) -> list[tuple[PeticionApoyo, date]]:
    """Las peticiones «recibidas» cuyo líder no atendió en dos días hábiles, con ese plazo."""
    # Dos días hábiles son al menos dos del calendario: lo más reciente ni se mira.
    reciente = timezone.make_aware(
        datetime.combine(hoy - timedelta(days=DIAS_HABILES_APOYO), time.min)
    )
    candidatos = PeticionApoyo.objects.filter(
        estado=EstadoApoyo.RECIBIDO,
        escalado_a__isnull=True,
        destinatario__manager__isnull=False,
        created_at__lt=reciente,
    ).select_related('destinatario')
    vencidas = []
    for apoyo in candidatos.defer('destinatario__foto'):
        plazo = plazo_respuesta_apoyo(apoyo)
        if plazo < hoy:
            vencidas.append((apoyo, plazo))
    return vencidas


def _escalar(apoyo: PeticionApoyo, plazo: date) -> bool:
    jefe = User.objects.filter(pk=apoyo.destinatario.manager_id).first()
    if jefe is None:
        return False
    with transaction.atomic():
        ahora = timezone.now()
        cambiado = PeticionApoyo.objects.filter(
            pk=apoyo.pk, estado=EstadoApoyo.RECIBIDO, escalado_a__isnull=True
        ).update(escalado_a=jefe, fecha_escalamiento=ahora, updated_at=ahora)
        if cambiado:
            registrar(
                apoyo.plan,
                AccionPlan.APOYO_ESCALADO,
                None,
                f'«{corto(apoyo.necesito)}» pasó a {jefe.full_name}: '
                f'{apoyo.destinatario.full_name} no la atendió en dos días hábiles '
                f'(plazo: {etiqueta_dia(plazo)}).',
            )
    return bool(cambiado)


def escalar_apoyos(hoy: date | None = None, simular: bool = False) -> list:
    """Escala al jefe del líder lo que sigue sin atender. Devuelve `[(apoyo, plazo)]`."""
    hoy = hoy or timezone.localdate()
    vencidas = apoyos_por_escalar(hoy)
    if simular:
        return vencidas
    return [(apoyo, plazo) for apoyo, plazo in vencidas if _escalar(apoyo, plazo)]
