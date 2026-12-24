"""
Reglas del roadmap: los grandes objetivos de la compañía y sus hitos.

Sale del framework «Módulo Roadmap» de People (noviembre de 2026) y del
prototipo de Plan del objetivo y Roadmap:

    · Todo hito cuelga de un gran objetivo: no hay hitos sueltos.
    · Los grandes objetivos de corto plazo aportan a uno de mediano o largo; los
      de mediano, si aportan, a uno de largo.
    · Cada hito tiene un único dueño y una fecha compromiso. Es un resultado
      verificable, no una tarea: las tareas siguen en Planner.
    · El líder crea, edita, reprograma y cancela; el dueño actualiza el estado,
      el avance, la evidencia y los comentarios.
    · Completar pide evidencia (un enlace al soporte) y deja el avance en 100 %.
    · Un gran objetivo nace en borrador y solo lo ve quien lo edita. Al
      publicarlo lo ve todo el que tiene el roadmap y empieza la trazabilidad:
      cambiar la fecha de un hito pide motivo y se conserva la original, y un
      hito ya no se borra, se cancela con motivo.
    · Si un hito se corre hacia adelante, los que dependen de él se corren los
      mismos días, en cascada, y su dueño lo ve en la campana.
    · Si su dueño no lo actualiza en 14 días, queda «sin actualizar».

Semáforo de hitos:

    morado    completado
    gris      cancelado
    rojo      pasó la fecha compromiso sin completarse
    amarillo  faltan 7 días o menos, o fue reprogramado
    verde     en curso y dentro de fecha

Un hito abierto que depende (directa o indirectamente) de uno vencido queda
«bloqueado»: es lo que se detiene si ese se atrasa.
"""

from collections import defaultdict, deque
from datetime import date, timedelta
from urllib.parse import urlparse

from django.db.models import Q
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User

from .api_permissions import administra_roadmap, gestiona_roadmap, ve_roadmap
from .models import (
    AccionRoadmap,
    EstadoGranObjetivo,
    EstadoHito,
    GranObjetivo,
    HistorialRoadmap,
    Hito,
    Horizonte,
    ReprogramacionHito,
)
from .periodos import etiqueta_dia

DIAS_EN_RIESGO = 7
DIAS_SIN_ACTUALIZAR = 14

MINIMO_NOMBRE = 5
MINIMO_MOTIVO = 10
MAXIMO_TEXTO = 2000

#: A qué horizontes puede aportar un gran objetivo de cada horizonte.
APORTA_A = {
    Horizonte.CORTO: (Horizonte.MEDIANO, Horizonte.LARGO),
    Horizonte.MEDIANO: (Horizonte.LARGO,),
    Horizonte.LARGO: (),
}

#: Los hitos que siguen andando: los únicos que se vencen, se corren o se actualizan.
ABIERTOS = (EstadoHito.NO_INICIADO, EstadoHito.EN_CURSO)

VERDE, AMARILLO, ROJO, MORADO, GRIS = 'verde', 'amarillo', 'rojo', 'morado', 'gris'

ETIQUETA_SEMAFORO = {
    VERDE: 'En tiempo',
    AMARILLO: 'En riesgo',
    ROJO: 'Vencido',
    MORADO: 'Completado',
    GRIS: 'Cancelado',
}


# ── Semáforo ───────────────────────────────────────────────────────────────


def semaforo(hito: Hito, hoy: date, reprogramado: bool) -> str:
    if hito.estado == EstadoHito.COMPLETADO:
        return MORADO
    if hito.estado == EstadoHito.CANCELADO:
        return GRIS
    dias = (hito.fecha - hoy).days
    if dias < 0:
        return ROJO
    if dias <= DIAS_EN_RIESGO or reprogramado:
        return AMARILLO
    return VERDE


def limite_actualizacion(hito: Hito) -> date:
    """Hasta cuándo su dueño puede seguir sin contar cómo va."""
    return hito.actualizado_en.date() + timedelta(days=DIAS_SIN_ACTUALIZAR)


def sin_actualizar(hito: Hito, hoy: date, publicado: bool) -> bool:
    return publicado and hito.estado in ABIERTOS and limite_actualizacion(hito) < hoy


# ── Quién puede qué ────────────────────────────────────────────────────────


def subordinados(user) -> set[int]:
    """Todos los que están debajo de `user` en el organigrama, cacheado en la petición."""
    cache = getattr(user, '_roadmap_subordinados', None)
    if cache is None:
        from .pendientes import equipo_completo  # noqa: PLC0415 (pendientes importa las vistas)

        cache = equipo_completo(user)
        user._roadmap_subordinados = cache
    return cache


def puede_editar(user, objetivo: GranObjetivo) -> bool:
    """
    Quién crea, edita, publica, reprograma y cancela.

    People y el CEO, todo. El líder, los grandes objetivos que lidera él o
    alguien de su equipo hacia abajo: el director edita los de sus áreas.
    """
    if administra_roadmap(user):
        return True
    if not gestiona_roadmap(user):
        return False
    return objetivo.lider_id == user.pk or objetivo.lider_id in subordinados(user)


def puede_ver(user, objetivo: GranObjetivo) -> bool:
    """Publicado, quien tiene el roadmap. En borrador, solo quien lo edita."""
    if objetivo.publicado:
        return ve_roadmap(user)
    return puede_editar(user, objetivo)


def puede_actualizar(user, hito: Hito) -> bool:
    """Estado, avance y evidencia: el dueño del hito publicado, o quien lo edita."""
    if hito.estado == EstadoHito.CANCELADO:
        return False
    if puede_editar(user, hito.objetivo):
        return True
    return hito.objetivo.publicado and hito.dueno_id == user.pk


def objetivos_visibles(user):
    """Los grandes objetivos que puede ver: los publicados y los borradores que edita."""
    consulta = GranObjetivo.objects.all()
    if administra_roadmap(user):
        return consulta
    filtro = Q(estado=EstadoGranObjetivo.PUBLICADO) if ve_roadmap(user) else Q(pk__in=[])
    if gestiona_roadmap(user):
        filtro |= Q(lider_id__in={user.pk} | subordinados(user))
    return consulta.filter(filtro)


def lideres_posibles(user):
    """A quién puede poner de líder: People y el CEO, a cualquiera; el líder, a él o a su equipo."""
    consulta = User.objects.filter(is_active=True)
    if not administra_roadmap(user):
        consulta = consulta.filter(pk__in={user.pk} | subordinados(user))
    return consulta


def direcciones_conocidas() -> list[str]:
    """Las direcciones que trae Odoo en las personas: Comercial, Financiera, Operativa…"""
    return sorted(
        set(User.objects.exclude(direccion='').values_list('direccion', flat=True).distinct()),
        key=str.casefold,
    )


# ── Por qué no ─────────────────────────────────────────────────────────────


def por_que_no_publica(objetivo: GranObjetivo, hitos: int) -> str | None:
    if objetivo.publicado:
        return 'Ya está publicado.'
    if not hitos:
        return 'Agrega al menos un hito antes de publicarlo: no hay grandes objetivos sin hitos.'
    if objetivo.horizonte == Horizonte.CORTO and not objetivo.aporta_a_id:
        return 'Un gran objetivo de corto plazo tiene que aportar a uno de mediano o largo plazo.'
    return None


def por_que_no_borra(objetivo: GranObjetivo) -> str | None:
    if objetivo.publicado:
        return 'Un gran objetivo publicado no se borra.'
    if objetivo.aportes.exists():
        return 'Otros grandes objetivos aportan a este: cámbialos primero.'
    return None


def por_que_no_reprograma(hito: Hito) -> str | None:
    if hito.estado not in ABIERTOS:
        return f'El hito está {hito.get_estado_display().lower()}: ya no cambia de fecha.'
    return None


# ── Lectura y validación de lo que llega ───────────────────────────────────


def texto(datos: dict, campo: str, minimo: int, mensaje: str) -> str:
    """El texto del campo, recortado; si es corto o largo, un error con ese campo."""
    valor = str(datos.get(campo) or '').strip()
    if len(valor) < minimo:
        raise ValidationError({campo: mensaje})
    if len(valor) > MAXIMO_TEXTO:
        raise ValidationError({campo: f'Máximo {MAXIMO_TEXTO} caracteres.'})
    return valor


def nombre(datos: dict, campo: str = 'nombre') -> str:
    valor = texto(
        datos, campo, MINIMO_NOMBRE, f'Escribe el nombre (al menos {MINIMO_NOMBRE} letras).'
    )
    if len(valor) > 200:
        raise ValidationError({campo: 'Máximo 200 caracteres.'})
    return valor


def motivo(datos: dict, campo: str = 'motivo') -> str:
    return texto(
        datos, campo, MINIMO_MOTIVO, f'Cuenta el motivo (al menos {MINIMO_MOTIVO} letras).'
    )


def fecha(datos: dict, campo: str = 'fecha') -> date:
    try:
        return date.fromisoformat(str(datos.get(campo) or ''))
    except ValueError as exc:
        raise ValidationError({campo: 'Elige la fecha compromiso.'}) from exc


def evidencia(valor) -> str:
    """Un enlace al soporte: http o https."""
    valor = str(valor or '').strip()
    if not valor:
        return ''
    partes = urlparse(valor)
    if partes.scheme not in ('http', 'https') or not partes.netloc:
        raise ValidationError(
            {'evidencia': 'Pega el enlace completo al soporte, empezando por https://'}
        )
    if len(valor) > 500:
        raise ValidationError({'evidencia': 'El enlace es muy largo: máximo 500 caracteres.'})
    return valor


def validar_aporte(horizonte: str, padre: GranObjetivo | None, objetivo: GranObjetivo | None):
    """Corto aporta a mediano o largo (obligatorio); mediano, si aporta, a largo; largo, a nada."""
    permitidos = APORTA_A[horizonte]
    if padre is None:
        if horizonte == Horizonte.CORTO:
            raise ValidationError(
                {'aporta_a': 'Elige el gran objetivo de mediano o largo plazo al que aporta.'}
            )
        return
    if objetivo is not None and padre.pk == objetivo.pk:
        raise ValidationError({'aporta_a': 'Un gran objetivo no aporta a sí mismo.'})
    if padre.horizonte not in permitidos:
        if not permitidos:
            raise ValidationError(
                {
                    'aporta_a': 'Un gran objetivo de largo plazo no aporta a otro: es el de '
                    'más arriba.'
                }
            )
        nombres = ' o '.join(Horizonte(h).label.lower() for h in permitidos)
        raise ValidationError({'aporta_a': f'Solo puede aportar a uno de {nombres}.'})


def validar_horizonte_con_aportes(horizonte: str, objetivo: GranObjetivo):
    """Al cambiar el horizonte, los que aportan a este tienen que seguir pudiendo."""
    for hijo in objetivo.aportes.all():
        if horizonte not in APORTA_A[hijo.horizonte]:
            raise ValidationError(
                {
                    'horizonte': f'«{hijo.nombre}» aporta a este gran objetivo y es de '
                    f'{hijo.get_horizonte_display().lower()}: con ese horizonte no podría.'
                }
            )


# ── Dependencias ───────────────────────────────────────────────────────────


def grafo() -> tuple[dict[int, set[int]], dict[int, set[int]]]:
    """
    Todas las dependencias: de qué depende cada hito y quién depende de él.

    Son pocas (decenas o cientos), así que se leen todas de una vez.
    """
    depende, dependientes = defaultdict(set), defaultdict(set)
    for hito_id, previo_id in Hito.depende_de.through.objects.values_list(
        'from_hito_id', 'to_hito_id'
    ):
        depende[hito_id].add(previo_id)
        dependientes[previo_id].add(hito_id)
    return depende, dependientes


def alcanzables(inicio: int, vecinos: dict[int, set[int]]) -> set[int]:
    """Los que se alcanzan desde `inicio` siguiendo `vecinos`, sin contarlo a él."""
    vistos, cola = set(), deque([inicio])
    while cola:
        actual = cola.popleft()
        for siguiente in vecinos.get(actual, ()):
            if siguiente not in vistos and siguiente != inicio:
                vistos.add(siguiente)
                cola.append(siguiente)
    return vistos


def validar_dependencias(hito: Hito | None, previos: list[Hito]):
    """Que no dependa de sí mismo ni arme un círculo (A espera a B y B espera a A)."""
    if hito is None or hito.pk is None:
        return
    _, dependientes = grafo()
    despues = alcanzables(hito.pk, dependientes)
    for previo in previos:
        if previo.pk == hito.pk:
            raise ValidationError({'depende_de': 'Un hito no depende de sí mismo.'})
        if previo.pk in despues:
            raise ValidationError(
                {
                    'depende_de': f'{previo.codigo} ya depende de {hito.codigo}: no puede ser al '
                    'revés, quedarían esperándose el uno al otro.'
                }
            )


def bloqueados(hitos: list[Hito], hoy: date, depende: dict[int, set[int]]) -> dict[int, list[int]]:
    """
    Los hitos abiertos que esperan a uno vencido, con los vencidos que los frenan.

    Se mira toda la cadena hacia atrás: si H3 depende de H2, y H2 de H1, que
    está vencido, H3 también queda bloqueado.
    """
    por_id = {h.pk: h for h in hitos}
    vencidos = {h.pk for h in hitos if h.estado in ABIERTOS and h.fecha < hoy}
    resultado = {}
    for hito in hitos:
        if hito.estado not in ABIERTOS:
            continue
        frenan = sorted(p for p in alcanzables(hito.pk, depende) if p in vencidos and p in por_id)
        if frenan:
            resultado[hito.pk] = frenan
    return resultado


# ── Cambios ────────────────────────────────────────────────────────────────


def dia(valor: date) -> str:
    """`2027-03-31` → `31 de marzo de 2027`: el roadmap cruza años."""
    return f'{etiqueta_dia(valor)} de {valor.year}'


def registrar(objetivo, accion: str, autor, hito=None, detalle: str = '') -> HistorialRoadmap:
    return HistorialRoadmap.objects.create(
        objetivo=objetivo, hito=hito, accion=accion, autor=autor, detalle=detalle
    )


def corto(valor: str, largo: int = 80) -> str:
    valor = ' '.join((valor or '').split())
    return valor if len(valor) <= largo else f'{valor[: largo - 1]}…'


def reprogramar(hito: Hito, nueva: date, razon: str, autor) -> list[Hito]:
    """
    Cambia la fecha del hito y corre en cascada a los abiertos que dependen de él.

    Publicado, cada cambio queda con su motivo y la fecha original no se toca.
    En borrador todavía no hay trazabilidad: la fecha original se mueve con
    la nueva. Solo correrlo hacia adelante empuja a los que dependen de él;
    adelantarlo no los obliga a nada. Devuelve los que se movieron en cascada.
    """
    objetivo = hito.objetivo
    anterior = hito.fecha
    hito.fecha = nueva
    if not objetivo.publicado:
        hito.fecha_original = nueva
    hito.save(update_fields=['fecha', 'fecha_original', 'updated_at'])
    if objetivo.publicado:
        ReprogramacionHito.objects.create(
            hito=hito, fecha_anterior=anterior, fecha_nueva=nueva, motivo=razon, autor=autor
        )
        registrar(
            objetivo,
            AccionRoadmap.HITO_REPROGRAMADO,
            autor,
            hito,
            f'{hito.codigo} pasó del {dia(anterior)} al {dia(nueva)}: {razon}',
        )

    dias = (nueva - anterior).days
    if dias <= 0:
        return []
    _, dependientes = grafo()
    candidatos = {
        h.pk: h
        for h in Hito.objects.filter(pk__in=alcanzables(hito.pk, dependientes)).select_related(
            'objetivo'
        )
    }
    # Solo se sigue la cadena por los que se mueven: uno ya completado o
    # cancelado no cambia de fecha, así que tampoco empuja a los de después.
    movidos, vistos, cola = [], {hito.pk}, deque([hito.pk])
    while cola:
        actual = cola.popleft()
        for siguiente in sorted(dependientes.get(actual, ())):
            otro = candidatos.get(siguiente)
            if siguiente in vistos or otro is None or otro.estado not in ABIERTOS:
                continue
            vistos.add(siguiente)
            cola.append(siguiente)
            antes = otro.fecha
            otro.fecha = antes + timedelta(days=dias)
            if not otro.objetivo.publicado:
                otro.fecha_original = otro.fecha
            otro.save(update_fields=['fecha', 'fecha_original', 'updated_at'])
            if otro.objetivo.publicado:
                explicacion = (
                    f'En cascada: {hito.codigo} se corrió {dias} día{"" if dias == 1 else "s"}'
                    + (f' ({razon})' if razon else '')
                    + '.'
                )
                ReprogramacionHito.objects.create(
                    hito=otro,
                    fecha_anterior=antes,
                    fecha_nueva=otro.fecha,
                    motivo=explicacion,
                    autor=autor,
                    origen=hito,
                )
                registrar(
                    otro.objetivo,
                    AccionRoadmap.HITO_EN_CASCADA,
                    autor,
                    otro,
                    f'{otro.codigo} pasó del {dia(antes)} al {dia(otro.fecha)}. {explicacion}',
                )
            movidos.append(otro)
    return movidos
