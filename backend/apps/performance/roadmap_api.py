"""
API del roadmap. Las reglas viven en `roadmap.py`.

    GET    roadmap                              grandes objetivos e hitos que puede ver
    GET    roadmap/opciones                     personas, direcciones y áreas para los formularios
    POST   roadmap/objetivos                    crear un gran objetivo (nace en borrador)
    PATCH  roadmap/objetivos/<id>               editarlo
    DELETE roadmap/objetivos/<id>               borrarlo, solo en borrador
    POST   roadmap/objetivos/<id>/publicar      publicarlo: lo ve todo el equipo
    POST   roadmap/objetivos/<id>/hitos         agregarle un hito
    GET    roadmap/hitos/<id>                   el hito con comentarios, fechas e historial
    PATCH  roadmap/hitos/<id>                   editarlo (la fecha, solo en borrador)
    DELETE roadmap/hitos/<id>                   quitarlo, solo en borrador
    POST   roadmap/hitos/<id>/avance            estado, % de avance y evidencia (el dueño)
    POST   roadmap/hitos/<id>/reprogramar       nueva fecha con motivo, y la cascada
    POST   roadmap/hitos/<id>/cancelar          cancelarlo con motivo
    POST   roadmap/hitos/<id>/comentarios       comentarlo

Cada cambio responde lo que cambió (el gran objetivo o el hito, completos):
el frontend vuelve a pedir el roadmap para el resto.
"""

from django.db import transaction
from django.db.models import Count, Prefetch
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.consultas import sin_fotos
from apps.accounts.models import Area, User

from . import roadmap as reglas
from .api_permissions import HasPerformanceApp, administra_roadmap, gestiona_roadmap, ve_roadmap
from .models import (
    AccionRoadmap,
    ComentarioHito,
    EstadoGranObjetivo,
    EstadoHito,
    GranObjetivo,
    Hito,
    Horizonte,
    ReprogramacionHito,
    TipoHito,
)

ACCESO = [IsAuthenticated, HasPerformanceApp]


def _nombre(usuario) -> str:
    return usuario.full_name if usuario else ''


def _exigir_roadmap(user):
    if not ve_roadmap(user):
        raise PermissionDenied('No tienes el roadmap habilitado.')


# ── Lectura ────────────────────────────────────────────────────────────────


def _hitos_consulta():
    return sin_fotos(Hito.objects.select_related('dueno__area', 'objetivo')).annotate(
        n_reprogramaciones=Count('reprogramaciones')
    )


def _hito(hito, user, hoy, visibles: set[int], depende, dependientes, bloqueados) -> dict:
    publicado = hito.objetivo.publicado
    reprogramaciones = getattr(hito, 'n_reprogramaciones', None)
    if reprogramaciones is None:
        reprogramaciones = hito.reprogramaciones.count()
    color = reglas.semaforo(hito, hoy, reprogramaciones > 0)
    return {
        'id': hito.pk,
        'codigo': hito.codigo,
        'objetivo': hito.objetivo_id,
        'tipo': hito.tipo,
        'tipo_label': hito.get_tipo_display(),
        'nombre': hito.nombre,
        'descripcion': hito.descripcion,
        'dueno': hito.dueno_id,
        'dueno_nombre': _nombre(hito.dueno),
        'dueno_area': hito.dueno.area.name if hito.dueno.area else '',
        'fecha': hito.fecha,
        'fecha_original': hito.fecha_original,
        'estado': hito.estado,
        'estado_label': hito.get_estado_display(),
        'avance': hito.avance,
        'evidencia': hito.evidencia,
        'motivo_cancelacion': hito.motivo_cancelacion,
        'reprogramaciones': reprogramaciones,
        'semaforo': color,
        'semaforo_label': reglas.ETIQUETA_SEMAFORO[color],
        'dias_para_vencer': (hito.fecha - hoy).days,
        'sin_actualizar': reglas.sin_actualizar(hito, hoy, publicado),
        'actualizado_en': hito.actualizado_en,
        'limite_actualizacion': reglas.limite_actualizacion(hito),
        'depende_de': sorted(p for p in depende.get(hito.pk, ()) if p in visibles),
        'dependientes': sorted(d for d in dependientes.get(hito.pk, ()) if d in visibles),
        'bloqueado_por': [p for p in bloqueados.get(hito.pk, []) if p in visibles],
        'es_dueno': hito.dueno_id == user.pk,
        'puede_actualizar': reglas.puede_actualizar(user, hito),
        'puede_editar': reglas.puede_editar(user, hito.objetivo),
    }


def _objetivo(objetivo, user, hitos: list[dict]) -> dict:
    vigentes = [h for h in hitos if h['estado'] != EstadoHito.CANCELADO]
    return {
        'id': objetivo.pk,
        'nombre': objetivo.nombre,
        'descripcion': objetivo.descripcion,
        'resultado_esperado': objetivo.resultado_esperado,
        'horizonte': objetivo.horizonte,
        'horizonte_label': objetivo.get_horizonte_display(),
        'aporta_a': objetivo.aporta_a_id,
        'aporta_a_nombre': objetivo.aporta_a.nombre if objetivo.aporta_a else '',
        'direccion': objetivo.direccion,
        'area': objetivo.area_id,
        'area_nombre': objetivo.area.name if objetivo.area else '',
        'lider': objetivo.lider_id,
        'lider_nombre': _nombre(objetivo.lider),
        'estado': objetivo.estado,
        'estado_label': objetivo.get_estado_display(),
        'publicado_en': objetivo.publicado_en,
        'publicado_por_nombre': _nombre(objetivo.publicado_por),
        'avance': round(sum(h['avance'] for h in vigentes) / len(vigentes)) if vigentes else 0,
        'puede_editar': reglas.puede_editar(user, objetivo),
        'por_que_no_publica': reglas.por_que_no_publica(objetivo, len(hitos)),
        'por_que_no_borra': reglas.por_que_no_borra(objetivo),
        'hitos': hitos,
    }


def _objetivos_consulta(consulta):
    return sin_fotos(
        consulta.select_related('area', 'lider', 'aporta_a', 'publicado_por')
    ).prefetch_related(
        Prefetch('hitos', queryset=_hitos_consulta()),
        Prefetch('aportes', queryset=GranObjetivo.objects.only('id', 'aporta_a_id')),
    )


def _armar(objetivos: list[GranObjetivo], user, hoy) -> list[dict]:
    """Los grandes objetivos con sus hitos, el semáforo y las dependencias que se ven."""
    depende, dependientes = reglas.grafo()
    todos = [h for o in objetivos for h in o.hitos.all()]
    visibles = {h.pk for h in todos}
    frenados = reglas.bloqueados(todos, hoy, depende)
    return [
        _objetivo(
            objetivo,
            user,
            [
                _hito(h, user, hoy, visibles, depende, dependientes, frenados)
                for h in objetivo.hitos.all()
            ],
        )
        for objetivo in objetivos
    ]


def _objetivo_completo(objetivo_id, user) -> dict:
    """Un gran objetivo como lo trae el roadmap, para responder un cambio."""
    hoy = timezone.localdate()
    objetivo = _objetivos_consulta(GranObjetivo.objects.filter(pk=objetivo_id)).first()
    # Las dependencias se miran contra todo lo que la persona ve, no solo este.
    depende, dependientes = reglas.grafo()
    visibles = set(
        Hito.objects.filter(objetivo__in=reglas.objetivos_visibles(user)).values_list(
            'pk', flat=True
        )
    )
    vistos = list(_hitos_consulta().filter(pk__in=visibles))
    frenados = reglas.bloqueados(vistos, hoy, depende)
    hitos = [
        _hito(h, user, hoy, visibles, depende, dependientes, frenados) for h in objetivo.hitos.all()
    ]
    return _objetivo(objetivo, user, hitos)


@api_view(['GET'])
@permission_classes(ACCESO)
def roadmap(request):
    user = request.user
    _exigir_roadmap(user)
    hoy = timezone.localdate()
    objetivos = list(_objetivos_consulta(reglas.objetivos_visibles(user)))
    return Response(
        {
            'hoy': hoy,
            'yo': user.pk,
            'puede_crear': gestiona_roadmap(user),
            'administra': administra_roadmap(user),
            'dias_en_riesgo': reglas.DIAS_EN_RIESGO,
            'dias_sin_actualizar': reglas.DIAS_SIN_ACTUALIZAR,
            'objetivos': _armar(objetivos, user, hoy),
        }
    )


@api_view(['GET'])
@permission_classes(ACCESO)
def opciones(request):
    user = request.user
    _exigir_roadmap(user)
    gestiona = gestiona_roadmap(user)
    personas = (
        sin_fotos(User.objects.filter(is_active=True).select_related('area')).order_by(
            'first_name', 'last_name'
        )
        if gestiona
        else User.objects.none()
    )
    lideres = set(reglas.lideres_posibles(user).values_list('pk', flat=True)) if gestiona else set()
    return Response(
        {
            'personas': [
                {
                    'id': p.pk,
                    'nombre': p.full_name,
                    'cargo': p.position,
                    'area': p.area.name if p.area else '',
                    'direccion': p.direccion,
                    'puede_liderar': p.pk in lideres,
                }
                for p in personas
            ],
            'direcciones': reglas.direcciones_conocidas(),
            'areas': [
                {'id': a.pk, 'nombre': a.name}
                for a in Area.objects.filter(is_active=True).order_by('name')
            ],
            'horizontes': [{'value': v, 'label': e} for v, e in Horizonte.choices],
            'tipos': [{'value': v, 'label': e} for v, e in TipoHito.choices],
            'aporta_a': {
                str(h): [str(p) for p in permitidos] for h, permitidos in reglas.APORTA_A.items()
            },
            'minimo_nombre': reglas.MINIMO_NOMBRE,
            'minimo_motivo': reglas.MINIMO_MOTIVO,
        }
    )


# ── Grandes objetivos ──────────────────────────────────────────────────────


def _objetivo_para_editar(request, pk) -> GranObjetivo:
    objetivo = (
        GranObjetivo.objects.select_for_update(of=('self',))
        .select_related('lider')
        .defer('lider__foto')
        .filter(pk=pk)
        .first()
    )
    if objetivo is None or not reglas.puede_ver(request.user, objetivo):
        raise NotFound('Ese gran objetivo no existe.')
    if not reglas.puede_editar(request.user, objetivo):
        raise PermissionDenied(
            'Solo su líder, los líderes de arriba, People o el CEO editan este gran objetivo.'
        )
    return objetivo


def _id(valor) -> int | None:
    if valor in (None, '', 0, '0'):
        return None
    try:
        return int(valor)
    except (TypeError, ValueError):
        return -1


def _campos_objetivo(user, datos: dict, objetivo: GranObjetivo | None) -> dict:
    """Lee y valida lo que llega; lo que no llega se queda como estaba."""

    def dato(campo, actual):
        return datos[campo] if campo in datos else actual

    actual = objetivo or GranObjetivo()
    nombre = reglas.nombre({'nombre': dato('nombre', actual.nombre)})
    descripcion = str(dato('descripcion', actual.descripcion) or '').strip()
    resultado = str(dato('resultado_esperado', actual.resultado_esperado) or '').strip()
    for campo, valor in (('descripcion', descripcion), ('resultado_esperado', resultado)):
        if len(valor) > reglas.MAXIMO_TEXTO:
            raise ValidationError({campo: f'Máximo {reglas.MAXIMO_TEXTO} caracteres.'})

    horizonte = dato('horizonte', actual.horizonte)
    if horizonte not in Horizonte.values:
        raise ValidationError({'horizonte': 'Elige si es de corto, mediano o largo plazo.'})

    padre = None
    padre_id = _id(dato('aporta_a', actual.aporta_a_id))
    if padre_id:
        padre = reglas.objetivos_visibles(user).filter(pk=padre_id).first()
        if padre is None:
            raise ValidationError({'aporta_a': 'Ese gran objetivo no existe.'})
    reglas.validar_aporte(horizonte, padre, objetivo)
    if objetivo is not None:
        reglas.validar_horizonte_con_aportes(horizonte, objetivo)

    direccion = str(dato('direccion', actual.direccion) or '').strip()
    if (
        direccion
        and direccion != actual.direccion
        and direccion not in reglas.direcciones_conocidas()
    ):
        raise ValidationError({'direccion': 'Esa dirección no está en el organigrama.'})
    area = None
    area_id = _id(dato('area', actual.area_id))
    if area_id:
        area = Area.objects.filter(pk=area_id).first()
        if area is None:
            raise ValidationError({'area': 'Esa área no existe.'})
    if not direccion and area is None:
        raise ValidationError({'direccion': 'Elige la dirección o el área a la que pertenece.'})

    lider_id = _id(dato('lider', actual.lider_id if objetivo else user.pk))
    if objetivo is None or lider_id != objetivo.lider_id:
        if not lider_id or not reglas.lideres_posibles(user).filter(pk=lider_id).exists():
            raise ValidationError(
                {
                    'lider': 'El líder eres tú o alguien de tu equipo; People y el CEO eligen '
                    'a cualquiera.'
                }
            )
    return {
        'nombre': nombre,
        'descripcion': descripcion,
        'resultado_esperado': resultado,
        'horizonte': horizonte,
        'aporta_a': padre,
        'direccion': direccion,
        'area': area,
        'lider_id': lider_id,
    }


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def crear_objetivo(request):
    user = request.user
    if not gestiona_roadmap(user):
        raise PermissionDenied(
            'Crear grandes objetivos es de los líderes con el roadmap, People o el CEO.'
        )
    objetivo = GranObjetivo.objects.create(
        **_campos_objetivo(user, request.data, None), creado_por=user
    )
    reglas.registrar(objetivo, AccionRoadmap.OBJETIVO_CREADO, user, detalle=objetivo.nombre)
    return Response(_objetivo_completo(objetivo.pk, user), status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
@permission_classes(ACCESO)
@transaction.atomic
def objetivo(request, pk):
    user = request.user
    actual = _objetivo_para_editar(request, pk)
    if request.method == 'DELETE':
        motivo = reglas.por_que_no_borra(actual)
        if motivo:
            raise ValidationError({'objetivo': motivo})
        actual.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    campos = _campos_objetivo(user, request.data, actual)
    cambios = [
        etiqueta
        for campo, etiqueta in (
            ('nombre', 'nombre'),
            ('descripcion', 'descripción'),
            ('resultado_esperado', 'resultado esperado'),
            ('horizonte', 'horizonte'),
            ('aporta_a', 'a qué aporta'),
            ('direccion', 'dirección'),
            ('area', 'área'),
            ('lider_id', 'líder'),
        )
        if getattr(actual, campo) != campos[campo]
    ]
    for campo, valor in campos.items():
        setattr(actual, campo, valor)
    actual.save()
    if cambios:
        reglas.registrar(
            actual, AccionRoadmap.OBJETIVO_EDITADO, user, detalle=f'Cambió {", ".join(cambios)}.'
        )
    return Response(_objetivo_completo(actual.pk, user))


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def publicar(request, pk):
    user = request.user
    actual = _objetivo_para_editar(request, pk)
    motivo = reglas.por_que_no_publica(actual, actual.hitos.count())
    if motivo:
        raise ValidationError({'objetivo': motivo})
    ahora = timezone.now()
    actual.estado = EstadoGranObjetivo.PUBLICADO
    actual.publicado_en = ahora
    actual.publicado_por = user
    actual.save(update_fields=['estado', 'publicado_en', 'publicado_por', 'updated_at'])
    # Desde aquí corre la trazabilidad: la fecha de hoy es la original, y los
    # 14 días para actualizar cuentan desde la publicación.
    for hito in actual.hitos.all():
        hito.fecha_original = hito.fecha
        hito.actualizado_en = ahora
        hito.save(update_fields=['fecha_original', 'actualizado_en', 'updated_at'])
    reglas.registrar(
        actual, AccionRoadmap.PUBLICADO, user, detalle=f'Con {actual.hitos.count()} hitos.'
    )
    return Response(_objetivo_completo(actual.pk, user))


# ── Hitos ──────────────────────────────────────────────────────────────────


def _hito_visible(request, pk, *, para_editar=False) -> Hito:
    consulta = Hito.objects.select_related('objetivo', 'dueno').defer('dueno__foto')
    if para_editar:
        consulta = consulta.select_for_update(of=('self',))
    hito = consulta.filter(pk=pk).first()
    if hito is None or not reglas.puede_ver(request.user, hito.objetivo):
        raise NotFound('Ese hito no existe.')
    return hito


def _hito_para_editar(request, pk) -> Hito:
    hito = _hito_visible(request, pk, para_editar=True)
    if not reglas.puede_editar(request.user, hito.objetivo):
        raise PermissionDenied(
            'Solo el líder del gran objetivo, los líderes de arriba, People o el CEO cambian '
            'este hito. Si necesitas un cambio, pídeselo en un comentario.'
        )
    return hito


def _previos(user, valores, hito: Hito | None) -> list[Hito]:
    if valores in (None, ''):
        return []
    if not isinstance(valores, list):
        raise ValidationError({'depende_de': 'Envía la lista de hitos de los que depende.'})
    ids = {_id(v) for v in valores} - {None}
    previos = list(Hito.objects.filter(pk__in=ids, objetivo__in=reglas.objetivos_visibles(user)))
    if len(previos) != len(ids):
        raise ValidationError({'depende_de': 'Alguno de esos hitos no existe.'})
    reglas.validar_dependencias(hito, previos)
    return previos


def _dueno(valor) -> User:
    dueno_id = _id(valor)
    dueno = User.objects.filter(pk=dueno_id, is_active=True).first() if dueno_id else None
    if dueno is None:
        raise ValidationError(
            {'dueno': 'Elige al dueño del hito: una sola persona responde por él.'}
        )
    return dueno


def _tipo(valor) -> str:
    if valor not in TipoHito.values:
        raise ValidationError(
            {'tipo': 'Elige si es un hito, un lanzamiento o una fecha de entrega.'}
        )
    return valor


def _descripcion(valor) -> str:
    valor = str(valor or '').strip()
    if len(valor) > reglas.MAXIMO_TEXTO:
        raise ValidationError({'descripcion': f'Máximo {reglas.MAXIMO_TEXTO} caracteres.'})
    return valor


def _detalle_hito(hito_id, user) -> dict:
    """El hito con sus dependencias, comentarios, cambios de fecha e historial."""
    hoy = timezone.localdate()
    depende, dependientes = reglas.grafo()
    visibles = set(
        Hito.objects.filter(objetivo__in=reglas.objetivos_visibles(user)).values_list(
            'pk', flat=True
        )
    )
    vistos = {h.pk: h for h in _hitos_consulta().filter(pk__in=visibles)}
    frenados = reglas.bloqueados(list(vistos.values()), hoy, depende)
    hito = vistos.get(hito_id) or _hitos_consulta().get(pk=hito_id)

    def resumen(otro) -> dict:
        datos = _hito(otro, user, hoy, visibles, depende, dependientes, frenados)
        return {
            campo: datos[campo]
            for campo in ('id', 'codigo', 'nombre', 'fecha', 'estado', 'semaforo', 'dueno_nombre')
        }

    datos = _hito(hito, user, hoy, visibles, depende, dependientes, frenados)
    antes = reglas.alcanzables(hito.pk, depende) & visibles
    despues = reglas.alcanzables(hito.pk, dependientes) & visibles
    objetivo = hito.objetivo
    reprogramaciones = sin_fotos(
        ReprogramacionHito.objects.filter(hito=hito).select_related('autor', 'origen')
    )
    comentarios = sin_fotos(ComentarioHito.objects.filter(hito=hito).select_related('autor'))
    cambios = sin_fotos(hito.historial.select_related('autor'))
    return {
        **datos,
        'objetivo_nombre': objetivo.nombre,
        'objetivo_horizonte_label': objetivo.get_horizonte_display(),
        'objetivo_publicado': objetivo.publicado,
        'antes': [resumen(vistos[p]) for p in sorted(antes, key=lambda p: vistos[p].fecha)],
        'despues': [resumen(vistos[d]) for d in sorted(despues, key=lambda d: vistos[d].fecha)],
        'bloqueado_por_detalle': [resumen(vistos[p]) for p in datos['bloqueado_por']],
        'por_que_no_reprograma': reglas.por_que_no_reprograma(hito),
        'reprogramaciones_detalle': [
            {
                'id': r.pk,
                'fecha_anterior': r.fecha_anterior,
                'fecha_nueva': r.fecha_nueva,
                'motivo': r.motivo,
                'autor_nombre': _nombre(r.autor),
                'origen_codigo': r.origen.codigo if r.origen else '',
                'creado': r.created_at,
            }
            for r in reprogramaciones
        ],
        'comentarios': [
            {
                'id': c.pk,
                'autor': c.autor_id,
                'autor_nombre': _nombre(c.autor),
                'texto': c.texto,
                'creado': c.created_at,
            }
            for c in comentarios
        ],
        'historial': [
            {
                'id': h.pk,
                'accion': h.accion,
                'accion_label': h.get_accion_display(),
                'autor_nombre': _nombre(h.autor) or 'El sistema',
                'detalle': h.detalle,
                'creado': h.created_at,
            }
            for h in cambios
        ],
    }


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def agregar_hito(request, pk):
    user = request.user
    actual = _objetivo_para_editar(request, pk)
    datos = request.data
    fecha = reglas.fecha(datos)
    hito = Hito.objects.create(
        objetivo=actual,
        tipo=_tipo(datos.get('tipo') or TipoHito.HITO),
        nombre=reglas.nombre(datos),
        descripcion=_descripcion(datos.get('descripcion')),
        dueno=_dueno(datos.get('dueno')),
        fecha=fecha,
        fecha_original=fecha,
    )
    previos = _previos(user, datos.get('depende_de'), hito)
    hito.depende_de.set(previos)
    reglas.registrar(
        actual,
        AccionRoadmap.HITO_CREADO,
        user,
        hito,
        f'{hito.codigo} · {hito.nombre}, para el {reglas.dia(fecha)}, '
        f'a cargo de {_nombre(hito.dueno)}.',
    )
    return Response(_detalle_hito(hito.pk, user), status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes(ACCESO)
@transaction.atomic
def hito(request, pk):
    user = request.user
    if request.method == 'GET':
        return Response(_detalle_hito(_hito_visible(request, pk).pk, user))

    actual = _hito_para_editar(request, pk)
    objetivo = actual.objetivo
    if request.method == 'DELETE':
        if objetivo.publicado:
            raise ValidationError(
                {'hito': 'Un hito publicado no se borra: cancélalo con el motivo.'}
            )
        reglas.registrar(
            objetivo, AccionRoadmap.HITO_QUITADO, user, detalle=f'{actual.codigo} · {actual.nombre}'
        )
        actual.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    datos = request.data
    cambios = []
    if 'nombre' in datos:
        nombre = reglas.nombre(datos)
        if nombre != actual.nombre:
            cambios.append(
                f'el nombre («{reglas.corto(actual.nombre, 60)}» → «{reglas.corto(nombre, 60)}»)'
            )
            actual.nombre = nombre
    if 'tipo' in datos:
        tipo = _tipo(datos['tipo'])
        if tipo != actual.tipo:
            cambios.append(f'el tipo a {TipoHito(tipo).label.lower()}')
            actual.tipo = tipo
    if 'descripcion' in datos:
        descripcion = _descripcion(datos['descripcion'])
        if descripcion != actual.descripcion:
            cambios.append('la descripción')
            actual.descripcion = descripcion
    if 'dueno' in datos:
        dueno = _dueno(datos['dueno'])
        if dueno.pk != actual.dueno_id:
            cambios.append(f'el dueño ({_nombre(actual.dueno)} → {_nombre(dueno)})')
            actual.dueno = dueno
            # El dueño nuevo arranca con sus 14 días para contar cómo va.
            actual.actualizado_en = timezone.now()
    actual.save()
    if 'depende_de' in datos:
        previos = _previos(user, datos['depende_de'], actual)
        antes = set(actual.depende_de.values_list('pk', flat=True))
        if {p.pk for p in previos} != antes:
            actual.depende_de.set(previos)
            codigos = ', '.join(p.codigo for p in sorted(previos, key=lambda p: p.pk)) or 'ninguno'
            cambios.append(f'de qué depende ({codigos})')
    if cambios:
        reglas.registrar(
            objetivo, AccionRoadmap.HITO_EDITADO, user, actual, f'Cambió {"; ".join(cambios)}.'
        )
    if 'fecha' in datos and reglas.fecha(datos) != actual.fecha:
        if objetivo.publicado:
            raise ValidationError(
                {'fecha': 'El gran objetivo ya está publicado: reprograma el hito con su motivo.'}
            )
        motivo = reglas.por_que_no_reprograma(actual)
        if motivo:
            raise ValidationError({'fecha': motivo})
        reglas.reprogramar(actual, reglas.fecha(datos), '', user)
    return Response(_detalle_hito(actual.pk, user))


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def avance(request, pk):
    """El dueño cuenta cómo va: estado, % de avance, evidencia y, si quiere, un comentario."""
    user = request.user
    actual = _hito_visible(request, pk, para_editar=True)
    if not reglas.puede_actualizar(user, actual):
        if actual.estado == EstadoHito.CANCELADO:
            raise ValidationError({'estado': 'El hito está cancelado: ya no se actualiza.'})
        raise PermissionDenied('El avance lo actualiza el dueño del hito o su líder.')
    datos = request.data

    estado = datos.get('estado', actual.estado)
    if estado not in (EstadoHito.NO_INICIADO, EstadoHito.EN_CURSO, EstadoHito.COMPLETADO):
        raise ValidationError({'estado': 'Elige no iniciado, en curso o completado.'})
    try:
        porcentaje = int(datos.get('avance', actual.avance))
    except (TypeError, ValueError):
        porcentaje = -1
    if not 0 <= porcentaje <= 100:
        raise ValidationError({'avance': 'El avance va de 0 a 100 %.'})
    soporte = reglas.evidencia(datos.get('evidencia', actual.evidencia))
    comentario = str(datos.get('comentario') or '').strip()
    if len(comentario) > reglas.MAXIMO_TEXTO:
        raise ValidationError({'comentario': f'Máximo {reglas.MAXIMO_TEXTO} caracteres.'})

    if estado == EstadoHito.COMPLETADO:
        if not soporte:
            raise ValidationError(
                {
                    'evidencia': 'Para completarlo, enlaza la evidencia: el acta, el informe o '
                    'el soporte.'
                }
            )
        porcentaje = 100
    elif estado == EstadoHito.NO_INICIADO and porcentaje > 0:
        raise ValidationError({'estado': 'Si ya tiene avance, está en curso.'})

    antes = (actual.estado, actual.avance)
    completo = estado == EstadoHito.COMPLETADO and actual.estado != EstadoHito.COMPLETADO
    actual.estado = estado
    actual.avance = porcentaje
    actual.evidencia = soporte
    actual.completado_en = (
        (actual.completado_en or timezone.now()) if estado == EstadoHito.COMPLETADO else None
    )
    actual.actualizado_en = timezone.now()
    actual.save()
    if comentario:
        ComentarioHito.objects.create(hito=actual, autor=user, texto=comentario)
    if completo:
        reglas.registrar(
            actual.objetivo, AccionRoadmap.HITO_COMPLETADO, user, actual, f'Evidencia: {soporte}'
        )
    elif antes != (estado, porcentaje) or comentario:
        reglas.registrar(
            actual.objetivo,
            AccionRoadmap.HITO_AVANCE,
            user,
            actual,
            f'{actual.get_estado_display()} · {porcentaje} %'
            + (f'. «{reglas.corto(comentario)}»' if comentario else ''),
        )
    return Response(_detalle_hito(actual.pk, user))


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def reprogramar(request, pk):
    user = request.user
    actual = _hito_para_editar(request, pk)
    motivo = reglas.por_que_no_reprograma(actual)
    if motivo:
        raise ValidationError({'fecha': motivo})
    nueva = reglas.fecha(request.data)
    if nueva == actual.fecha:
        raise ValidationError({'fecha': 'Elige una fecha distinta a la que tiene.'})
    razon = reglas.motivo(request.data) if actual.objetivo.publicado else ''
    movidos = reglas.reprogramar(actual, nueva, razon, user)
    return Response(
        {
            **_detalle_hito(actual.pk, user),
            'movidos': [
                {'id': h.pk, 'codigo': h.codigo, 'nombre': h.nombre, 'fecha': h.fecha}
                for h in movidos
            ],
        }
    )


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def cancelar(request, pk):
    user = request.user
    actual = _hito_para_editar(request, pk)
    if not actual.objetivo.publicado:
        raise ValidationError(
            {'hito': 'El gran objetivo sigue en borrador: si el hito no va, quítalo.'}
        )
    if actual.estado not in reglas.ABIERTOS:
        raise ValidationError(
            {'hito': f'El hito está {actual.get_estado_display().lower()}: ya no se cancela.'}
        )
    razon = reglas.motivo(request.data)
    actual.estado = EstadoHito.CANCELADO
    actual.motivo_cancelacion = razon
    actual.save(update_fields=['estado', 'motivo_cancelacion', 'updated_at'])
    reglas.registrar(actual.objetivo, AccionRoadmap.HITO_CANCELADO, user, actual, razon)
    return Response(_detalle_hito(actual.pk, user))


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def comentar(request, pk):
    user = request.user
    actual = _hito_visible(request, pk, para_editar=True)
    texto = reglas.texto(request.data, 'texto', 2, 'Escribe el comentario.')
    ComentarioHito.objects.create(hito=actual, autor=user, texto=texto)
    # Cuenta como noticia del hito si lo cuenta quien responde por él.
    if actual.dueno_id == user.pk or reglas.puede_editar(user, actual.objetivo):
        actual.actualizado_en = timezone.now()
        actual.save(update_fields=['actualizado_en', 'updated_at'])
    reglas.registrar(
        actual.objetivo, AccionRoadmap.COMENTARIO, user, actual, f'«{reglas.corto(texto)}»'
    )
    return Response(_detalle_hito(actual.pk, user), status=status.HTTP_201_CREATED)
