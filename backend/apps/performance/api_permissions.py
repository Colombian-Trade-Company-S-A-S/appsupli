"""
Quién puede hacer qué en Objetivos y KPIs.

Es el mapa de roles del §7 de la especificación, escrito con el modelo de
accesos que ya tiene la plataforma: cada capacidad es un `Permission` que se
reparte con roles desde Administración.

    People Manager  → define objetivos de cualquiera, abre y cierra el mes
    Dirección       → ve toda la organización, en solo lectura
    CEO             → además define los suyos y su resultado queda aprobado
                      al cargarlo (no tiene jefe); People lo audita después
    Líder / Jefe    → define y ve los de su equipo; no necesita permiso, sale
                      de `User.manager`, igual que en valoración
    Miembro         → ve los propios

Editar un objetivo de un mes ya congelado pide permiso: el jefe (o People, o
un administrador) lo solicita y lo aprueba quien tenga «Aprobar ediciones de
objetivos». No viene con el rol de People: se da persona por persona. Los
administradores lo tienen siempre (ver `edicion.py`).

El plan del objetivo se habilita persona por persona, para el piloto: lo
tiene quien tenga «Usar el plan del objetivo» (suelto o en un rol). Mira al
dueño del objetivo, no a quien lo consulta: el líder ve el plan de los suyos
que lo tienen habilitado.

El roadmap también va por persona mientras dura el piloto:

    Ver el roadmap        → consulta los grandes objetivos y los hitos publicados
    Gestionar el roadmap  → el líder: crea grandes objetivos, los publica y
                            edita, reprograma o cancela sus hitos. Los de él y
                            los de quien está debajo en el organigrama
    Administrar el roadmap→ People y el CEO: todo, también los borradores

Ser dueño de un hito publicado basta para entrar: lo ve y le actualiza el
estado, el avance y la evidencia (ver `roadmap.py`).

Consultar los objetivos propios no necesita permiso: basta con tener el
sub-módulo asignado.

El resultado lo registra el colaborador y lo aprueba su jefe inmediato. Con
asesores y promotores cambia: lo registra su jefe inmediato y lo aprueba el
Trade Marketing Manager, que en el organigrama es el jefe de su jefe.
"""
from django.db.models import Q
from rest_framework.permissions import BasePermission

#: El sub-módulo dentro del contenedor «Supli Performance».
APP_CODE = 'objetivos-kpis'

MANAGE_ALL = 'performance:objetivos:manage_all'
VIEW_ALL = 'performance:objetivos:view_all'
PERIODOS = 'performance:periodos:manage'
AUTOGESTION = 'performance:objetivos:autogestion'
APROBAR_EDICION = 'performance:objetivos:aprobar_edicion'
PLAN = 'performance:plan:usar'
ROADMAP_VER = 'performance:roadmap:ver'
ROADMAP_GESTIONAR = 'performance:roadmap:gestionar'
ROADMAP_ADMINISTRAR = 'performance:roadmap:administrar'

#: Cómo empieza el cargo (de Odoo) de los asesores y promotores de punto de
#: venta: «Asesor Comercial - CAV …», «Asesora Comercial …», «Promotor …».
CARGOS_DE_PUNTO_DE_VENTA = ('asesor', 'promotor')


def _codes(user) -> set[str]:
    """Permisos efectivos del usuario, cacheados durante la petición."""
    cache = getattr(user, '_performance_perms', None)
    if cache is None:
        cache = set(user.get_effective_permissions())
        user._performance_perms = cache
    return cache


def has_perm(user, code: str) -> bool:
    if user is None or not user.is_authenticated:
        return False
    if user.is_admin:
        return True
    return code in _codes(user)


def puede_definir_a_cualquiera(user) -> bool:
    """People: registra objetivos de cualquier persona de la compañía."""
    return has_perm(user, MANAGE_ALL)


def puede_ver_todo(user) -> bool:
    """CEO y People: visibilidad de toda la organización."""
    return has_perm(user, VIEW_ALL) or puede_definir_a_cualquiera(user)


def puede_gestionar_periodos(user) -> bool:
    """People: abrir el mes, habilitar su edición por unos días, activarlo y cerrarlo."""
    return has_perm(user, PERIODOS)


def puede_aprobar_ediciones(user) -> bool:
    """Aprueba o rechaza que alguien edite un objetivo de un mes ya congelado."""
    return has_perm(user, APROBAR_EDICION)


def plan_habilitado(user) -> bool:
    """Si los objetivos de esta persona llevan plan: el piloto se activa por colaborador."""
    return has_perm(user, PLAN)


def con_plan_habilitado(ids) -> set[int]:
    """Lo mismo que `plan_habilitado`, para muchas personas en una consulta."""
    from apps.accounts.models import User  # noqa: PLC0415

    ids = {pk for pk in ids if pk}
    if not ids:
        return set()
    return set(
        User.objects.filter(pk__in=ids)
        .filter(
            Q(is_superuser=True)
            | Q(kind=User.Kind.ADMIN)
            | Q(roles__permissions__code=PLAN)
            | Q(extra_permissions__code=PLAN)
        )
        .values_list('pk', flat=True)
        .distinct()
    )


def administra_roadmap(user) -> bool:
    """People y el CEO: ven y editan todo el roadmap, también lo que sigue en borrador."""
    return has_perm(user, ROADMAP_ADMINISTRAR)


def gestiona_roadmap(user) -> bool:
    """El líder: crea grandes objetivos y edita los suyos y los de su equipo hacia abajo."""
    return has_perm(user, ROADMAP_GESTIONAR) or administra_roadmap(user)


def ve_roadmap(user) -> bool:
    """Si se le ofrece el roadmap: con permiso, o por ser dueño de un hito publicado."""
    if user is None or not user.is_authenticated:
        return False
    if has_perm(user, ROADMAP_VER) or gestiona_roadmap(user):
        return True
    cache = getattr(user, '_performance_dueno_hito', None)
    if cache is None:
        from .models import EstadoGranObjetivo, Hito  # noqa: PLC0415

        cache = Hito.objects.filter(
            dueno=user, objetivo__estado=EstadoGranObjetivo.PUBLICADO
        ).exists()
        user._performance_dueno_hito = cache
    return cache


def puede_autogestionar(user) -> bool:
    """
    El CEO: define sus propios objetivos y su resultado queda aprobado al cargarlo.

    Lo segundo, solo si no tiene jefe (ver `aprobador_id`): quien tenga este
    rol y también un jefe —por ejemplo People— lo aprueba su jefe.

    A diferencia del resto, no lo hereda el admin: tiene que estar asignado en
    un rol (o como permiso extra). Si no, cada administrador se aprobaría sus
    propios resultados sin que nadie los mire.
    """
    if user is None or not user.is_authenticated:
        return False
    cache = getattr(user, '_performance_autogestion', None)
    if cache is None:
        cache = (
            user.roles.filter(permissions__code=AUTOGESTION).exists()
            or user.extra_permissions.filter(code=AUTOGESTION).exists()
        )
        user._performance_autogestion = cache
    return cache


def es_jefe_de(user, colaborador) -> bool:
    """Jefe inmediato, tal como lo resuelve la jerarquía del módulo anterior."""
    return bool(colaborador and colaborador.manager_id == user.id)


def es_asesor_o_promotor(colaborador) -> bool:
    """Si es fuerza de ventas en punto: su resultado lo registra el jefe, no él."""
    return (colaborador.position or '').strip().lower().startswith(CARGOS_DE_PUNTO_DE_VENTA)


def asesores_y_promotores(prefijo: str = '') -> Q:
    """El mismo filtro que `es_asesor_o_promotor`, para una consulta."""
    filtro = Q()
    for cargo in CARGOS_DE_PUNTO_DE_VENTA:
        filtro |= Q(**{f'{prefijo}position__istartswith': cargo})
    return filtro


def aprobador_id(colaborador) -> int | None:
    """
    Quién aprueba el resultado de alguien: su jefe inmediato.

    Para asesores y promotores es el jefe de su jefe —el Trade Marketing
    Manager—, porque el jefe inmediato es quien registra el resultado y no se
    aprueba a sí mismo. Si ese jefe no tiene a nadie arriba, aprueba él. El CEO
    no tiene jefe: es su propio aprobador.
    """
    if colaborador.manager_id is None:
        return colaborador.pk if puede_autogestionar(colaborador) else None
    if es_asesor_o_promotor(colaborador):
        return colaborador.manager.manager_id or colaborador.manager_id
    return colaborador.manager_id


def aprobador_de(colaborador):
    """La persona de `aprobador_id`, para mostrar su nombre."""
    jefe = colaborador.manager
    if jefe is None:
        return colaborador if puede_autogestionar(colaborador) else None
    if es_asesor_o_promotor(colaborador) and jefe.manager_id:
        return jefe.manager
    return jefe


def es_aprobador_de(user, colaborador) -> bool:
    return bool(colaborador and aprobador_id(colaborador) == user.id)


def es_lider(user) -> bool:
    """Tiene personas a cargo (o está marcado como líder en su cuenta)."""
    if user is None or not user.is_authenticated:
        return False
    if user.kind == user.Kind.LEADER or user.is_admin:
        return True
    return user.team.exists()


def puede_definir(user, colaborador) -> bool:
    """
    Quién puede crear o editar el objetivo de alguien.

    Regla 3 de la especificación: el objetivo lo define el jefe o People. El
    colaborador nunca edita el suyo, salvo el CEO, que no tiene jefe.
    """
    if puede_definir_a_cualquiera(user):
        return True
    if colaborador is not None and colaborador.id == user.id:
        return puede_autogestionar(user)
    return es_jefe_de(user, colaborador)


def puede_ver(user, colaborador) -> bool:
    """
    Los propios siempre; los del equipo si es su jefe; todos si tiene el permiso.

    Quien aprueba el resultado de alguien también lo ve: el Trade Marketing
    Manager no es jefe directo de los asesores, pero aprueba lo de ellos.
    """
    if colaborador is None:
        return False
    if colaborador.id == user.id or puede_ver_todo(user):
        return True
    return es_jefe_de(user, colaborador) or es_aprobador_de(user, colaborador)


def puede_cargar_resultado(user, objetivo) -> bool:
    """
    Quién registra el % de cumplimiento: el colaborador, su jefe o People.

    Lo normal es que el colaborador registre su % y su evidencia, y que el jefe
    los apruebe. El jefe también puede registrarlos por él (si está
    incapacitado, por ejemplo). Con asesores y promotores lo registra siempre
    su jefe inmediato, no ellos.
    """
    if puede_definir_a_cualquiera(user):
        return True
    colaborador = objetivo.colaborador
    if user.id == objetivo.responsable_resultado_id or es_jefe_de(user, colaborador):
        return True
    return user.id == colaborador.id and not es_asesor_o_promotor(colaborador)


def puede_validar_resultado(user, objetivo) -> bool:
    """
    Quién aprueba el resultado: quien aprueba al colaborador, o People.

    Es el jefe inmediato, salvo con asesores y promotores (el Trade Marketing
    Manager). Nadie valida lo que él mismo cargó, salvo ese aprobador: el jefe
    puede registrar el % por un colaborador incapacitado y darlo por bueno.
    People, si lo cargó, no se lo valida a sí mismo. Y nadie valida su propio
    resultado, aunque sea People, salvo que sea su propio aprobador (el CEO).
    """
    aprueba = es_aprobador_de(user, objetivo.colaborador)
    if objetivo.colaborador_id == user.id and not aprueba:
        return False
    resultado = getattr(objetivo, 'resultado', None)
    if resultado and resultado.cargado_por_id == user.id and not aprueba:
        return False
    return puede_definir_a_cualquiera(user) or aprueba


def puede_dar_feedback(user, objetivo) -> bool:
    """El jefe del colaborador, quien lo aprueba o People pueden comentar lo cargado."""
    colaborador = objetivo.colaborador
    return (
        puede_definir_a_cualquiera(user)
        or es_jefe_de(user, colaborador)
        or es_aprobador_de(user, colaborador)
    )


def capacidades(user) -> dict:
    """Lo que el frontend necesita para decidir qué pinta y qué esconde."""
    return {
        'puede_definir_a_cualquiera': puede_definir_a_cualquiera(user),
        'puede_ver_todo': puede_ver_todo(user),
        'puede_gestionar_periodos': puede_gestionar_periodos(user),
        'puede_autogestionar': puede_autogestionar(user),
        'puede_aprobar_ediciones': puede_aprobar_ediciones(user),
        'usa_plan': plan_habilitado(user),
        've_roadmap': ve_roadmap(user),
        'gestiona_roadmap': gestiona_roadmap(user),
        'administra_roadmap': administra_roadmap(user),
        'es_lider': es_lider(user),
    }


# ── Clases de permiso para los viewsets ────────────────────────────────────


class HasPerformanceApp(BasePermission):
    """Puerta de entrada: hay que tener el sub-módulo asignado."""

    message = 'No tienes acceso a Objetivos y KPIs.'

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if user.is_admin:
            return True
        cache = getattr(user, '_performance_app_access', None)
        if cache is None:
            cache = user.has_app_access(APP_CODE)
            user._performance_app_access = cache
        return cache


class CanManagePeriodos(BasePermission):
    """Abrir y activar el mes es de People, no de cada líder."""

    message = 'Solo quien administra el módulo puede abrir o activar el periodo.'

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and puede_gestionar_periodos(user))
