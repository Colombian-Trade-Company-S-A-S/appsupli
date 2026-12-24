"""
API del plan del objetivo.

Cada cambio responde el plan completo, como lo pinta la pantalla: así el
frontend no arma nada por su cuenta. Las reglas viven en `plan.py`.

    GET    objetivos/<pk>/plan                el plan, con lo que cada quien puede hacer
    PATCH  objetivos/<pk>/plan                los riesgos
    POST   objetivos/<pk>/plan/focos          agregar un foco
    PATCH  planes/focos/<id>                  editar un foco (texto, responsable, estado)
    DELETE planes/focos/<id>                  quitarlo
    POST   planes/focos/<id>/reprogramar      cambiar su fecha, con motivo
    POST   objetivos/<pk>/plan/copiar         copiar los focos de un plan del mes anterior
    POST   objetivos/<pk>/plan/comentarios    comentar el plan o un foco
    POST   objetivos/<pk>/plan/cerrar         el cierre del mes
    POST   objetivos/<pk>/plan/reabrir        el líder lo reabre, con motivo
    POST   objetivos/<pk>/plan/apoyos         pedir apoyo a otra área
    GET    planes/apoyos                      las peticiones por atender y las propias
    POST   planes/apoyos/<id>/atender         tomarla, derivarla o resolverla
    GET    planes/equipo                      el tablero de planes del equipo
"""

from datetime import timedelta

from django.db import transaction
from django.db.models import Max, Prefetch, Q
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.consultas import sin_fotos, usuarios_sin_foto
from apps.accounts.models import Area, User

from . import plan as reglas
from .api_permissions import HasPerformanceApp, con_plan_habilitado, puede_definir_a_cualquiera
from .models import (
    MAXIMO_FOCOS,
    AccionPlan,
    ComentarioPlan,
    EstadoAceptacion,
    EstadoApoyo,
    EstadoFoco,
    FocoPlan,
    Objetivo,
    Periodo,
    PeticionApoyo,
    PlanObjetivo,
    ReprogramacionFoco,
)
from .pendientes import _personas_a_revisar, puede_elegir_alcance
from .periodos import etiqueta_dia, etiqueta_mes, mes_anterior, mes_siguiente, primer_dia
from .views import _a_periodo

ACCESO = [IsAuthenticated, HasPerformanceApp]

#: Cuántos días se siguen mostrando las peticiones propias ya resueltas.
DIAS_APOYOS_RESUELTOS = 30


def _nombre(usuario) -> str:
    return usuario.full_name if usuario else ''


# ── Lectura ────────────────────────────────────────────────────────────────


def _objetivo(pk) -> Objetivo:
    """El objetivo con su dueño, el jefe y el jefe del jefe (quien aprueba a asesores)."""
    objetivo = (
        sin_fotos(Objetivo.objects.select_related('colaborador__manager__manager'))
        .filter(pk=pk)
        .first()
    )
    if objetivo is None:
        raise NotFound('Ese objetivo no existe.')
    return objetivo


def _objetivo_visible(request, pk) -> Objetivo:
    objetivo = _objetivo(pk)
    if not reglas.puede_ver_plan(request.user, objetivo):
        # Lo mismo que si no existiera: no se confirma qué objetivos hay.
        raise NotFound('Ese objetivo no existe.')
    return objetivo


def _plan_completo(objetivo):
    """El plan con focos, reprogramaciones, comentarios, apoyos e historial, en pocas consultas."""
    return (
        PlanObjetivo.objects.filter(objetivo=objetivo)
        .select_related('cerrado_por')
        .defer('cerrado_por__foto')
        .prefetch_related(
            Prefetch(
                'focos',
                queryset=sin_fotos(FocoPlan.objects.select_related('responsable')).prefetch_related(
                    Prefetch(
                        'reprogramaciones',
                        queryset=sin_fotos(
                            ReprogramacionFoco.objects.select_related(
                                'autor', 'plan_anterior__objetivo'
                            )
                        ),
                    )
                ),
            ),
            Prefetch(
                'comentarios',
                queryset=sin_fotos(ComentarioPlan.objects.select_related('autor')),
            ),
            Prefetch(
                'apoyos',
                queryset=sin_fotos(
                    PeticionApoyo.objects.select_related(
                        'solicitado_por',
                        'destinatario',
                        'escalado_a',
                        'atendido_por',
                        'area',
                        'foco',
                    )
                ),
            ),
            usuarios_sin_foto('historial__autor'),
        )
        .first()
    )


def _foco(foco, hoy, comentarios) -> dict:
    return {
        'id': foco.pk,
        'descripcion': foco.descripcion,
        'responsable': foco.responsable_id,
        'responsable_nombre': _nombre(foco.responsable),
        'fecha': foco.fecha,
        'fecha_original': foco.fecha_original,
        'estado': foco.estado,
        'estado_label': foco.get_estado_display(),
        'motivo_no_realizado': foco.motivo_no_realizado,
        'vencido': reglas.foco_vencido(foco, hoy),
        'reprogramaciones': [
            {
                'fecha_anterior': r.fecha_anterior,
                'fecha_nueva': r.fecha_nueva,
                'motivo': r.motivo,
                'autor_nombre': _nombre(r.autor),
                'fecha': r.created_at,
                # Si con este cambio llegó desde el plan de otro mes.
                'desde': (
                    f'{r.plan_anterior.objetivo.objetivo} · '
                    f'{etiqueta_mes(r.plan_anterior.objetivo.periodo)}'
                    if r.plan_anterior_id
                    else ''
                ),
            }
            for r in foco.reprogramaciones.all()
        ],
        'comentarios': [_comentario(c) for c in comentarios.get(foco.pk, [])],
    }


def _comentario(comentario) -> dict:
    return {
        'id': comentario.pk,
        'texto': comentario.texto,
        'autor': comentario.autor_id,
        'autor_nombre': _nombre(comentario.autor),
        'fecha': comentario.created_at,
    }


def _apoyo(apoyo, user, hoy, con_objetivo=False) -> dict:
    plazo = reglas.plazo_respuesta_apoyo(apoyo)
    datos = {
        'id': apoyo.pk,
        'necesito': apoyo.necesito,
        'area': apoyo.area_id,
        'area_nombre': apoyo.area.name if apoyo.area_id else '',
        'fecha_limite': apoyo.fecha_limite,
        'foco': apoyo.foco_id,
        'foco_descripcion': apoyo.foco.descripcion if apoyo.foco_id else '',
        'estado': apoyo.estado,
        'estado_label': apoyo.get_estado_display(),
        'solicitado_por_nombre': _nombre(apoyo.solicitado_por),
        'destinatario_nombre': _nombre(apoyo.destinatario),
        'escalado_a_nombre': _nombre(apoyo.escalado_a),
        'fecha_escalamiento': apoyo.fecha_escalamiento,
        'atendido_por_nombre': _nombre(apoyo.atendido_por),
        'respuesta': apoyo.respuesta,
        'fecha_respuesta': apoyo.fecha_respuesta,
        'fecha': apoyo.created_at,
        'plazo_respuesta': plazo,
        'sin_atender_a_tiempo': apoyo.estado == EstadoApoyo.RECIBIDO and plazo < hoy,
        'vencida': apoyo.estado != EstadoApoyo.RESUELTO and apoyo.fecha_limite < hoy,
        'puede_atender': apoyo.estado != EstadoApoyo.RESUELTO
        and reglas.puede_atender_apoyo(user, apoyo),
        'siguientes': list(reglas.TRANSICIONES_APOYO[apoyo.estado]),
    }
    if con_objetivo:
        objetivo = apoyo.plan.objetivo
        datos.update(
            {
                'objetivo': objetivo.pk,
                'objetivo_texto': objetivo.objetivo,
                'periodo': objetivo.periodo,
                'colaborador_nombre': _nombre(objetivo.colaborador),
            }
        )
    return datos


def _para_copiar(objetivo) -> list[dict]:
    """Los planes del mes anterior del mismo dueño que tienen focos."""
    planes = (
        PlanObjetivo.objects.filter(
            objetivo__colaborador_id=objetivo.colaborador_id,
            objetivo__periodo=mes_anterior(objetivo.periodo),
        )
        .select_related('objetivo')
        .prefetch_related('focos')
    )
    return [
        {
            'objetivo': p.objetivo_id,
            'objetivo_texto': p.objetivo.objetivo,
            'focos': [f.descripcion for f in p.focos.all()][:MAXIMO_FOCOS],
        }
        for p in planes
        if p.focos.all()
    ]


def _destinos(objetivo) -> list[dict]:
    """Los objetivos del mes siguiente a los que puede pasar un foco reprogramado."""
    candidatos = (
        Objetivo.objects.filter(
            colaborador_id=objetivo.colaborador_id, periodo=mes_siguiente(objetivo.periodo)
        )
        .exclude(estado_aceptacion__in=reglas.SIN_ACEPTAR)
        .select_related('plan')
        .prefetch_related('plan__focos')
    )
    destinos = []
    for candidato in candidatos:
        plan = reglas.plan_de(candidato)
        focos = len(plan.focos.all()) if plan else 0
        destinos.append(
            {
                'id': candidato.pk,
                'objetivo': candidato.objetivo,
                'focos': focos,
                'disponible': not (plan and plan.cerrado) and focos < MAXIMO_FOCOS,
            }
        )
    return destinos


def detalle(request, objetivo) -> dict:
    """El plan del objetivo tal como lo pinta la pantalla, con lo que esta persona puede hacer."""
    user, hoy = request.user, timezone.localdate()
    registro = Periodo.objects.filter(periodo=objetivo.periodo).first()
    plan = _plan_completo(objetivo)
    focos = list(plan.focos.all()) if plan else []
    comentarios = list(plan.comentarios.all()) if plan else []
    por_foco: dict[int, list] = {}
    for comentario in comentarios:
        if comentario.foco_id:
            por_foco.setdefault(comentario.foco_id, []).append(comentario)

    no_disponible = reglas.por_que_no_disponible(objetivo, registro)
    no_edita = reglas.por_que_no_edita(user, objetivo, plan, registro)
    no_cierra = reglas.por_que_no_cierra(user, objetivo, plan, focos, registro)
    no_reabre = reglas.por_que_no_reabre(user, objetivo, plan, registro)
    edita = not no_edita
    estado = reglas.estado_del_plan(plan, focos)
    editor = reglas.editor_de(objetivo)
    periodo = objetivo.periodo
    return {
        'objetivo': {
            'id': objetivo.pk,
            'objetivo': objetivo.objetivo,
            'kpi': objetivo.kpi,
            'peso': objetivo.peso,
            'fuente_datos': objetivo.fuente_datos,
            'periodo': periodo,
            'colaborador': objetivo.colaborador_id,
            'colaborador_nombre': objetivo.colaborador.full_name,
            'estado_aceptacion': objetivo.estado_aceptacion,
        },
        'editor_nombre': _nombre(editor),
        'disponible': not no_disponible,
        'motivo_no_disponible': no_disponible,
        'estado': estado,
        'estado_label': reglas.ETIQUETA_ESTADO[estado],
        'riesgos': plan.riesgos if plan else '',
        'cerrado': bool(plan and plan.cerrado),
        'funciono': plan.funciono if plan else '',
        'ajustes': plan.ajustes if plan else '',
        'cerrado_por_nombre': _nombre(plan.cerrado_por) if plan else '',
        'fecha_cierre': plan.fecha_cierre if plan else None,
        'focos': [_foco(foco, hoy, por_foco) for foco in focos],
        'comentarios': [_comentario(c) for c in comentarios if not c.foco_id],
        'apoyos': [_apoyo(a, user, hoy) for a in plan.apoyos.all()] if plan else [],
        'historial': [
            {
                'id': paso.pk,
                'accion': paso.accion,
                'accion_label': paso.get_accion_display(),
                'detalle': paso.detalle,
                'autor_nombre': _nombre(paso.autor) or 'Sistema',
                'fecha': paso.created_at,
            }
            for paso in (plan.historial.all() if plan else [])
        ],
        'ciclo': {
            **reglas.ciclo(periodo, hoy),
            'registro_vencido': not focos and hoy > reglas.plazo_registro(periodo),
            'cierre_vencido': not (plan and plan.cerrado) and hoy > reglas.plazo_cierre(periodo),
        },
        'permisos': {
            'editar': edita,
            'motivo_no_editar': no_edita,
            'cerrar': not no_cierra,
            'motivo_no_cerrar': no_cierra,
            'reabrir': not no_reabre,
            'comentar': not reglas.por_que_sin_plan(objetivo),
            'pedir_apoyo': edita,
        },
        'maximo_focos': MAXIMO_FOCOS,
        'mes_inicio': primer_dia(periodo),
        'mes_fin': reglas.fin_de_mes(periodo),
        'siguiente_inicio': mes_siguiente(periodo),
        'siguiente_fin': reglas.fin_de_mes(mes_siguiente(periodo)),
        # Solo lo que necesita quien edita: con quién llenar cada desplegable.
        'responsables': (
            [
                {'id': p.pk, 'nombre': p.full_name, 'cargo': p.position}
                for p in reglas.responsables_posibles(objetivo)
            ]
            if edita
            else []
        ),
        'areas': (
            [
                {'id': a.pk, 'nombre': a.name}
                for a in Area.objects.filter(is_active=True).order_by('name')
            ]
            if edita
            else []
        ),
        'para_copiar': _para_copiar(objetivo) if edita and not focos else [],
        'destinos_siguiente_mes': _destinos(objetivo) if edita else [],
    }


def _respuesta(request, objetivo) -> Response:
    return Response(detalle(request, objetivo))


@api_view(['GET', 'PATCH'])
@permission_classes(ACCESO)
def plan_del_objetivo(request, pk):
    """El plan de un objetivo; con PATCH, sus riesgos."""
    objetivo = _objetivo_visible(request, pk)
    if request.method == 'GET':
        return _respuesta(request, objetivo)
    with transaction.atomic():
        plan = _para_editar(request, objetivo)
        riesgos = str(request.data.get('riesgos') or '').strip()
        if len(riesgos) > reglas.MAXIMO_TEXTO:
            raise ValidationError({'riesgos': f'Máximo {reglas.MAXIMO_TEXTO} caracteres.'})
        if riesgos != plan.riesgos:
            plan.riesgos = riesgos
            plan.save(update_fields=['riesgos', 'updated_at'])
            reglas.registrar(
                plan, AccionPlan.RIESGOS, request.user, reglas.corto(riesgos) or 'Sin riesgos.'
            )
    return _respuesta(request, objetivo)


# ── Cambios del dueño ──────────────────────────────────────────────────────


def _registro(objetivo):
    return Periodo.objects.filter(periodo=objetivo.periodo).first()


def _exigir(motivo: str, user, objetivo) -> None:
    """403 si no es quien edita; 400 por lo demás (el mes, el estado, el cierre)."""
    if not motivo:
        return
    if user.pk != reglas.editor_id(objetivo) and not reglas.por_que_no_disponible(
        objetivo, _registro(objetivo)
    ):
        raise PermissionDenied(motivo)
    raise ValidationError(motivo)


def _para_editar(request, objetivo) -> PlanObjetivo:
    """
    El plan, creado si no existía y bloqueado hasta que termine la transacción.

    El bloqueo es lo que cuida el tope de cinco focos con dos pestañas abiertas.
    """
    plan = PlanObjetivo.objects.filter(objetivo=objetivo).first()
    _exigir(
        reglas.por_que_no_edita(request.user, objetivo, plan, _registro(objetivo)),
        request.user,
        objetivo,
    )
    if plan is None:
        plan, _ = PlanObjetivo.objects.get_or_create(objetivo=objetivo)
    plan = PlanObjetivo.objects.select_for_update().get(pk=plan.pk)
    # Pudo cerrarse en otra pestaña mientras tanto.
    if plan.cerrado:
        raise ValidationError(
            'El plan ya está cerrado. Si hay que ajustarlo, tu líder puede reabrirlo.'
        )
    return plan


def _responsable(datos, objetivo, actual=None):
    valor = datos.get('responsable', actual)
    if valor in (None, ''):
        raise ValidationError({'responsable': 'Elige quién responde por este foco.'})
    try:
        pk = int(valor)
    except (TypeError, ValueError) as exc:
        raise ValidationError({'responsable': 'Elige quién responde por este foco.'}) from exc
    persona = reglas.responsables_posibles(objetivo).filter(pk=pk).first()
    if persona is None:
        raise ValidationError(
            {'responsable': 'El responsable de un foco tiene que ser alguien de su equipo.'}
        )
    return persona


def _estado_foco(datos, actual=None) -> tuple[str, str]:
    """El estado pedido y, si es «no realizado», su motivo."""
    estado = str(datos.get('estado') or actual or EstadoFoco.NO_INICIADO)
    if estado not in EstadoFoco.values:
        raise ValidationError({'estado': 'Ese estado no existe.'})
    motivo = ''
    if estado == EstadoFoco.NO_REALIZADO:
        motivo = reglas.texto(
            datos,
            'motivo_no_realizado',
            reglas.MINIMO_MOTIVO,
            f'Escribe por qué no se realizó (mínimo {reglas.MINIMO_MOTIVO} caracteres).',
        )
    return estado, motivo


def _descripcion(datos) -> str:
    return reglas.texto(
        datos,
        'descripcion',
        reglas.MINIMO_DESCRIPCION,
        f'Describe qué se logra y cómo (mínimo {reglas.MINIMO_DESCRIPCION} caracteres). '
        'Evita algo como «mejorar ventas».',
    )


def _fecha_del_mes(datos, objetivo):
    dia = reglas.fecha(datos, 'fecha', 'Pon la fecha compromiso.')
    if not reglas.en_el_mes(dia, objetivo.periodo):
        raise ValidationError({'fecha': reglas.motivo_fuera_del_mes(objetivo.periodo)})
    return dia


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def agregar_foco(request, pk):
    objetivo = _objetivo_visible(request, pk)
    plan = _para_editar(request, objetivo)
    if plan.focos.count() >= MAXIMO_FOCOS:
        raise ValidationError(f'Un plan tiene máximo {MAXIMO_FOCOS} focos.')
    descripcion = _descripcion(request.data)
    responsable = _responsable(request.data, objetivo)
    dia = _fecha_del_mes(request.data, objetivo)
    estado, motivo = _estado_foco(request.data)
    orden = (plan.focos.aggregate(mayor=Max('orden'))['mayor'] or 0) + 1
    FocoPlan.objects.create(
        plan=plan,
        descripcion=descripcion,
        responsable=responsable,
        fecha=dia,
        fecha_original=dia,
        estado=estado,
        motivo_no_realizado=motivo,
        orden=orden,
    )
    reglas.registrar(
        plan,
        AccionPlan.FOCO_AGREGADO,
        request.user,
        f'«{reglas.corto(descripcion)}» · {responsable.full_name} · {etiqueta_dia(dia)}.',
    )
    return _respuesta(request, objetivo)


def _foco_para_editar(request, pk) -> tuple[FocoPlan, Objetivo, PlanObjetivo]:
    foco = FocoPlan.objects.select_related('plan').filter(pk=pk).first()
    if foco is None:
        raise NotFound('Ese foco no existe.')
    objetivo = _objetivo_visible(request, foco.plan.objetivo_id)
    plan = _para_editar(request, objetivo)
    foco = FocoPlan.objects.select_related('responsable').get(pk=foco.pk)
    if foco.plan_id != plan.pk:  # Pasó a otro mes mientras tanto.
        raise NotFound('Ese foco ya no está en este plan.')
    return foco, objetivo, plan


@api_view(['PATCH', 'DELETE'])
@permission_classes(ACCESO)
@transaction.atomic
def foco(request, pk):
    """Editar o quitar un foco. La fecha se cambia con «Reprogramar», no acá."""
    foco, objetivo, plan = _foco_para_editar(request, pk)
    if request.method == 'DELETE':
        if plan.focos.count() <= 1:
            raise ValidationError('No puedes quitar el único foco del plan: edítalo.')
        descripcion = foco.descripcion
        foco.delete()
        reglas.registrar(
            plan, AccionPlan.FOCO_QUITADO, request.user, f'«{reglas.corto(descripcion)}».'
        )
        return _respuesta(request, objetivo)

    datos = request.data
    cambios, campos = [], ['updated_at']
    if 'descripcion' in datos:
        descripcion = _descripcion(datos)
        if descripcion != foco.descripcion:
            foco.descripcion = descripcion
            campos.append('descripcion')
            cambios.append(f'descripción: «{reglas.corto(descripcion)}»')
    if 'responsable' in datos:
        responsable = _responsable(datos, objetivo)
        if responsable.pk != foco.responsable_id:
            foco.responsable = responsable
            campos.append('responsable')
            cambios.append(f'responsable: {responsable.full_name}')
    if 'fecha' in datos and datos.get('fecha') not in (None, ''):
        dia = _fecha_del_mes(datos, objetivo)
        if foco.fecha is None:
            # Los copiados del mes anterior llegan sin fecha: la primera no es
            # una reprogramación.
            foco.fecha = foco.fecha_original = dia
            campos += ['fecha', 'fecha_original']
            cambios.append(f'fecha: {etiqueta_dia(dia)}')
        elif dia != foco.fecha:
            raise ValidationError(
                {'fecha': 'Para cambiar la fecha usa «Reprogramar»: pide el motivo.'}
            )
    estado_anterior = foco.estado
    if 'estado' in datos:
        estado, motivo = _estado_foco(datos, foco.estado)
        if estado != foco.estado or motivo != foco.motivo_no_realizado:
            foco.estado, foco.motivo_no_realizado = estado, motivo
            campos += ['estado', 'motivo_no_realizado']
    if len(campos) == 1:
        return _respuesta(request, objetivo)
    foco.save(update_fields=campos)
    numero = list(plan.focos.values_list('pk', flat=True)).index(foco.pk) + 1
    if foco.estado != estado_anterior:
        detalle_estado = (
            f'Foco {numero}: {EstadoFoco(estado_anterior).label} → {foco.get_estado_display()}'
        )
        if foco.motivo_no_realizado:
            detalle_estado += f'. Motivo: {reglas.corto(foco.motivo_no_realizado, 160)}'
        reglas.registrar(plan, AccionPlan.FOCO_ESTADO, request.user, f'{detalle_estado}.')
    if cambios:
        reglas.registrar(
            plan, AccionPlan.FOCO_EDITADO, request.user, f'Foco {numero}: {"; ".join(cambios)}.'
        )
    return _respuesta(request, objetivo)


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def reprogramar_foco(request, pk):
    """
    Una fecha nueva con su motivo; la original se conserva.

    Si cae en el mes siguiente, el foco pasa al plan del objetivo de ese mes
    que se elija (`objetivo_destino`).
    """
    foco, objetivo, plan = _foco_para_editar(request, pk)
    if foco.estado in reglas.FINALES:
        raise ValidationError('Este foco ya está cerrado: no se reprograma.')
    dia = reglas.fecha(request.data, 'fecha', 'Elige la fecha nueva.')
    motivo = reglas.texto(
        request.data,
        'motivo',
        reglas.MINIMO_MOTIVO,
        f'Escribe el motivo del cambio (mínimo {reglas.MINIMO_MOTIVO} caracteres).',
    )
    if foco.fecha == dia:
        raise ValidationError({'fecha': 'La fecha nueva es la misma que ya tiene.'})
    siguiente = mes_siguiente(objetivo.periodo)
    if reglas.en_el_mes(dia, objetivo.periodo):
        ReprogramacionFoco.objects.create(
            foco=foco, fecha_anterior=foco.fecha, fecha_nueva=dia, motivo=motivo, autor=request.user
        )
        anterior = foco.fecha
        foco.fecha = dia
        foco.fecha_original = foco.fecha_original or anterior or dia
        foco.save(update_fields=['fecha', 'fecha_original', 'updated_at'])
        reglas.registrar(
            plan,
            AccionPlan.FOCO_REPROGRAMADO,
            request.user,
            f'«{reglas.corto(foco.descripcion)}»: '
            f'{etiqueta_dia(anterior) if anterior else "sin fecha"} → {etiqueta_dia(dia)}. '
            f'Motivo: {reglas.corto(motivo, 160)}',
        )
        return _respuesta(request, objetivo)

    if not reglas.en_el_mes(dia, siguiente):
        raise ValidationError(
            {
                'fecha': f'La fecha nueva debe estar en {etiqueta_mes(objetivo.periodo).lower()} '
                f'o en {etiqueta_mes(siguiente).lower()}: en ese caso el foco pasa al plan '
                'de un objetivo de ese mes.'
            }
        )
    destino = _destino(request, objetivo, siguiente)
    ReprogramacionFoco.objects.create(
        foco=foco,
        fecha_anterior=foco.fecha,
        fecha_nueva=dia,
        motivo=motivo,
        autor=request.user,
        plan_anterior=plan,
    )
    anterior = foco.fecha
    foco.plan = destino
    foco.fecha = dia
    foco.fecha_original = foco.fecha_original or anterior or dia
    foco.orden = (destino.focos.aggregate(mayor=Max('orden'))['mayor'] or 0) + 1
    foco.save(update_fields=['plan', 'fecha', 'fecha_original', 'orden', 'updated_at'])
    # Sus comentarios viajan con él.
    ComentarioPlan.objects.filter(foco=foco).update(plan=destino)
    texto_foco = reglas.corto(foco.descripcion)
    reglas.registrar(
        plan,
        AccionPlan.FOCO_TRASLADADO,
        request.user,
        f'«{texto_foco}» pasó a «{reglas.corto(destino.objetivo.objetivo, 60)}» de '
        f'{etiqueta_mes(siguiente)} ({etiqueta_dia(dia)}). Motivo: {reglas.corto(motivo, 160)}',
    )
    reglas.registrar(
        destino,
        AccionPlan.FOCO_RECIBIDO,
        request.user,
        f'«{texto_foco}» llegó de «{reglas.corto(objetivo.objetivo, 60)}» de '
        f'{etiqueta_mes(objetivo.periodo)}, con fecha original '
        f'{etiqueta_dia(foco.fecha_original)}. Motivo: {reglas.corto(motivo, 160)}',
    )
    return _respuesta(request, objetivo)


def _destino(request, objetivo, siguiente) -> PlanObjetivo:
    """El plan del objetivo del mes siguiente que va a recibir el foco, bloqueado."""
    valor = request.data.get('objetivo_destino')
    candidato = None
    if valor not in (None, ''):
        candidato = (
            sin_fotos(Objetivo.objects.select_related('colaborador__manager__manager'))
            .filter(pk=valor, colaborador_id=objetivo.colaborador_id, periodo=siguiente)
            .first()
        )
    if candidato is None:
        raise ValidationError(
            {
                'objetivo_destino': f'La fecha cae en {etiqueta_mes(siguiente).lower()}: elige a '
                'qué objetivo de ese mes pasa el foco.'
            }
        )
    plan = PlanObjetivo.objects.filter(objetivo=candidato).first()
    motivo = reglas.por_que_no_edita(request.user, candidato, plan, _registro(candidato))
    if motivo:
        raise ValidationError({'objetivo_destino': motivo})
    if plan is None:
        plan, _ = PlanObjetivo.objects.get_or_create(objetivo=candidato)
    plan = PlanObjetivo.objects.select_for_update().select_related('objetivo').get(pk=plan.pk)
    if plan.cerrado:
        raise ValidationError({'objetivo_destino': 'El plan de ese objetivo ya está cerrado.'})
    if plan.focos.count() >= MAXIMO_FOCOS:
        raise ValidationError(
            {'objetivo_destino': f'El plan de ese objetivo ya tiene {MAXIMO_FOCOS} focos.'}
        )
    return plan


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def copiar_plan(request, pk):
    """Los focos de un plan del mes anterior, como «No iniciado» y sin fecha."""
    objetivo = _objetivo_visible(request, pk)
    plan = _para_editar(request, objetivo)
    if plan.focos.exists():
        raise ValidationError('Solo se copia a un plan sin focos.')
    origen = (
        PlanObjetivo.objects.filter(
            objetivo_id=request.data.get('desde'),
            objetivo__colaborador_id=objetivo.colaborador_id,
            objetivo__periodo=mes_anterior(objetivo.periodo),
        )
        .select_related('objetivo')
        .first()
    )
    if origen is None:
        raise ValidationError({'desde': 'Elige un plan de tu mes anterior.'})
    focos = list(origen.focos.select_related('responsable')[:MAXIMO_FOCOS])
    if not focos:
        raise ValidationError({'desde': 'Ese plan no tiene focos.'})
    validos = set(reglas.responsables_posibles(objetivo).values_list('pk', flat=True))
    FocoPlan.objects.bulk_create(
        [
            FocoPlan(
                plan=plan,
                descripcion=f.descripcion,
                responsable_id=f.responsable_id if f.responsable_id in validos else None,
                estado=EstadoFoco.NO_INICIADO,
                orden=numero,
            )
            for numero, f in enumerate(focos, start=1)
        ]
    )
    reglas.registrar(
        plan,
        AccionPlan.COPIADO,
        request.user,
        f'{len(focos)} foco{"" if len(focos) == 1 else "s"} de «'
        f'{reglas.corto(origen.objetivo.objetivo, 60)}» de '
        f'{etiqueta_mes(origen.objetivo.periodo)}. Falta ponerles fecha.',
    )
    return _respuesta(request, objetivo)


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def cerrar_plan(request, pk):
    objetivo = _objetivo_visible(request, pk)
    plan = _para_editar(request, objetivo)
    focos = list(plan.focos.all())
    _exigir(
        reglas.por_que_no_cierra(request.user, objetivo, plan, focos, _registro(objetivo)),
        request.user,
        objetivo,
    )
    plan.funciono = reglas.texto(
        request.data,
        'funciono',
        reglas.MINIMO_CIERRE,
        f'Escribe qué funcionó (mínimo {reglas.MINIMO_CIERRE} caracteres).',
    )
    plan.ajustes = reglas.texto(
        request.data,
        'ajustes',
        reglas.MINIMO_CIERRE,
        f'Escribe qué ajustamos (mínimo {reglas.MINIMO_CIERRE} caracteres).',
    )
    plan.cerrado, plan.cerrado_por, plan.fecha_cierre = True, request.user, timezone.now()
    plan.save(
        update_fields=[
            'funciono',
            'ajustes',
            'cerrado',
            'cerrado_por',
            'fecha_cierre',
            'updated_at',
        ]
    )
    completados = sum(f.estado == EstadoFoco.COMPLETADO for f in focos)
    tarde = timezone.localdate() > reglas.plazo_cierre(objetivo.periodo)
    reglas.registrar(
        plan,
        AccionPlan.CERRADO,
        request.user,
        f'{completados} de {len(focos)} focos completados.'
        + (
            f' Fuera del plazo ({etiqueta_dia(reglas.plazo_cierre(objetivo.periodo))}).'
            if tarde
            else ''
        ),
    )
    return _respuesta(request, objetivo)


# ── Lo del líder ───────────────────────────────────────────────────────────


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def reabrir_plan(request, pk):
    objetivo = _objetivo_visible(request, pk)
    plan = PlanObjetivo.objects.select_for_update().filter(objetivo=objetivo).first()
    motivo_no = reglas.por_que_no_reabre(request.user, objetivo, plan, _registro(objetivo))
    if motivo_no:
        if (
            plan is not None
            and plan.cerrado
            and not reglas.es_lider_del_plan(request.user, objetivo)
        ):
            raise PermissionDenied(motivo_no)
        raise ValidationError(motivo_no)
    motivo = reglas.texto(
        request.data,
        'motivo',
        reglas.MINIMO_MOTIVO,
        f'Escribe por qué lo reabres (mínimo {reglas.MINIMO_MOTIVO} caracteres).',
    )
    plan.cerrado, plan.cerrado_por, plan.fecha_cierre = False, None, None
    plan.save(update_fields=['cerrado', 'cerrado_por', 'fecha_cierre', 'updated_at'])
    reglas.registrar(plan, AccionPlan.REABIERTO, request.user, f'Motivo: {motivo}')
    return _respuesta(request, objetivo)


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def comentar_plan(request, pk):
    """El líder (o el dueño, o People) comenta el plan o uno de sus focos."""
    objetivo = _objetivo_visible(request, pk)
    motivo = reglas.por_que_sin_plan(objetivo)
    if motivo:
        raise ValidationError(motivo)
    plan = PlanObjetivo.objects.filter(objetivo=objetivo).first()
    texto = reglas.texto(request.data, 'texto', 1, 'Escribe el comentario.')
    if plan is None:
        plan, _ = PlanObjetivo.objects.get_or_create(objetivo=objetivo)
    foco_id = request.data.get('foco')
    foco = None
    if foco_id not in (None, ''):
        foco = FocoPlan.objects.filter(pk=foco_id, plan=plan).first()
        if foco is None:
            raise ValidationError({'foco': 'Ese foco no está en este plan.'})
    ComentarioPlan.objects.create(plan=plan, foco=foco, autor=request.user, texto=texto)
    return _respuesta(request, objetivo)


# ── Peticiones de apoyo ────────────────────────────────────────────────────


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def pedir_apoyo(request, pk):
    """La recibe el líder de quien la pide. Si no la atiende en dos días hábiles, escala."""
    objetivo = _objetivo_visible(request, pk)
    plan = _para_editar(request, objetivo)
    necesito = reglas.texto(
        request.data,
        'necesito',
        reglas.MINIMO_NECESITO,
        f'Cuenta qué necesitas y para qué (mínimo {reglas.MINIMO_NECESITO} caracteres).',
    )
    area = Area.objects.filter(pk=request.data.get('area') or None, is_active=True).first()
    if area is None:
        raise ValidationError({'area': 'Elige el área a la que le pides apoyo.'})
    limite = reglas.fecha(request.data, 'fecha_limite', 'Elige para cuándo lo necesitas.')
    if limite < timezone.localdate():
        raise ValidationError({'fecha_limite': 'La fecha no puede ser anterior a hoy.'})
    foco = None
    if request.data.get('foco') not in (None, ''):
        foco = FocoPlan.objects.filter(pk=request.data.get('foco'), plan=plan).first()
        if foco is None:
            raise ValidationError({'foco': 'Ese foco no está en este plan.'})
    lider = User.objects.filter(pk=request.user.manager_id, is_active=True).first()
    PeticionApoyo.objects.create(
        plan=plan,
        foco=foco,
        solicitado_por=request.user,
        area=area,
        necesito=necesito,
        fecha_limite=limite,
        destinatario=lider,
    )
    reglas.registrar(
        plan,
        AccionPlan.APOYO_PEDIDO,
        request.user,
        f'A {area.name}: «{reglas.corto(necesito)}», para el {etiqueta_dia(limite)}. '
        + (f'La recibe {lider.full_name}.' if lider else 'La recibe People.'),
    )
    return _respuesta(request, objetivo)


def _apoyos():
    return sin_fotos(
        PeticionApoyo.objects.select_related(
            'plan__objetivo__colaborador',
            'solicitado_por',
            'destinatario',
            'escalado_a',
            'atendido_por',
            'area',
            'foco',
        )
    )


@api_view(['POST'])
@permission_classes(ACCESO)
@transaction.atomic
def atender_apoyo(request, pk):
    """Tomarla (en revisión), derivarla al área o resolverla, con la respuesta."""
    apoyo = _apoyos().select_for_update(of=('self',)).filter(pk=pk).first()
    if apoyo is None or not (
        reglas.puede_atender_apoyo(request.user, apoyo)
        or reglas.puede_ver_plan(request.user, apoyo.plan.objetivo)
    ):
        raise NotFound('Esa petición no existe.')
    if not reglas.puede_atender_apoyo(request.user, apoyo):
        raise PermissionDenied('La atiende el líder que la recibió, a quien se escaló, o People.')
    estado = str(request.data.get('estado') or '')
    if estado not in reglas.TRANSICIONES_APOYO.get(apoyo.estado, ()):
        if apoyo.estado == EstadoApoyo.RESUELTO:
            raise ValidationError('Esta petición ya está resuelta.')
        raise ValidationError({'estado': 'Desde aquí solo se puede tomar, derivar o resolver.'})
    respuesta = ''
    if estado == EstadoApoyo.RESUELTO:
        respuesta = reglas.texto(
            request.data,
            'respuesta',
            reglas.MINIMO_RESPUESTA,
            f'Cuenta cómo se resolvió (mínimo {reglas.MINIMO_RESPUESTA} caracteres).',
        )
    elif estado == EstadoApoyo.DERIVADO:
        respuesta = reglas.texto(
            request.data,
            'respuesta',
            reglas.MINIMO_MOTIVO,
            f'Cuenta a quién del área se la pasaste (mínimo {reglas.MINIMO_MOTIVO} caracteres).',
        )
    apoyo.estado = estado
    apoyo.atendido_por = request.user
    apoyo.fecha_respuesta = timezone.now()
    campos = ['estado', 'atendido_por', 'fecha_respuesta', 'updated_at']
    if respuesta:
        apoyo.respuesta = respuesta
        campos.append('respuesta')
    apoyo.save(update_fields=campos)
    reglas.registrar(
        apoyo.plan,
        AccionPlan.APOYO_ATENDIDO,
        request.user,
        f'«{reglas.corto(apoyo.necesito)}»: {apoyo.get_estado_display()}.'
        + (f' {reglas.corto(respuesta, 200)}' if respuesta else ''),
    )
    return Response(_apoyo(apoyo, request.user, timezone.localdate(), con_objetivo=True))


@api_view(['GET'])
@permission_classes(ACCESO)
def apoyos(request):
    """
    `por_atender`: las abiertas que me llegaron o me escalaron (a People, además,
    las que no tienen líder). `mias`: las que pedí, abiertas o resueltas hace poco.
    """
    user, hoy = request.user, timezone.localdate()
    filtro = Q(destinatario=user) | Q(escalado_a=user)
    if puede_definir_a_cualquiera(user):
        filtro |= Q(destinatario__isnull=True)
    por_atender = (
        _apoyos()
        .filter(filtro, estado__in=reglas.APOYOS_ABIERTOS)
        .exclude(solicitado_por=user)
        .order_by('fecha_limite', 'created_at')
    )
    desde = timezone.now() - timedelta(days=DIAS_APOYOS_RESUELTOS)
    mias = (
        _apoyos()
        .filter(solicitado_por=user)
        .filter(Q(estado__in=reglas.APOYOS_ABIERTOS) | Q(fecha_respuesta__gte=desde))
        .order_by('-created_at')
    )
    return Response(
        {
            'por_atender': [_apoyo(a, user, hoy, con_objetivo=True) for a in por_atender],
            'mias': [_apoyo(a, user, hoy, con_objetivo=True) for a in mias],
        }
    )


# ── Tablero del líder ──────────────────────────────────────────────────────


@api_view(['GET'])
@permission_classes(ACCESO)
def planes_equipo(request):
    """
    El estado de los planes del equipo en un mes, sin abrir cada uno.

    El líder ve a todos los que están por debajo de él; CEO y People, a toda
    la compañía (o solo a su equipo, con `alcance=equipo`). Solo cuentan las
    personas con el plan habilitado.
    """
    user, hoy = request.user, timezone.localdate()
    mes = _a_periodo(request.query_params.get('periodo') or primer_dia(hoy).isoformat())
    alcance, personas = _personas_a_revisar(user, request.query_params.get('alcance'))
    ids = set(personas.values_list('pk', flat=True))
    habilitados = con_plan_habilitado(ids)
    objetivos = (
        sin_fotos(
            Objetivo.objects.select_related('colaborador__area', 'colaborador__manager', 'plan')
        )
        .filter(colaborador_id__in=habilitados, periodo=mes)
        .prefetch_related('plan__focos', 'plan__apoyos')
        .order_by('colaborador__first_name', 'colaborador__last_name', '-peso', 'id')
    )
    filas = []
    for objetivo in objetivos:
        colaborador = objetivo.colaborador
        filas.append(
            {
                'objetivo': objetivo.pk,
                'objetivo_texto': objetivo.objetivo,
                'kpi': objetivo.kpi,
                'peso': objetivo.peso,
                'estado_aceptacion': objetivo.estado_aceptacion,
                'colaborador': colaborador.pk,
                'colaborador_nombre': colaborador.full_name,
                'cargo': colaborador.position,
                'area': colaborador.area.name if colaborador.area_id else '',
                'jefe': colaborador.manager.full_name if colaborador.manager_id else '',
                'plan': {
                    **reglas.resumen(objetivo, hoy),
                    'es_editor': user.pk == reglas.editor_id(objetivo),
                },
            }
        )
    con_plan = [f for f in filas if f['plan']['disponible']]
    return Response(
        {
            'periodo': mes,
            'alcance': alcance,
            'puede_elegir_alcance': puede_elegir_alcance(user),
            'ciclo': reglas.ciclo(mes, hoy),
            'personas': len(habilitados),
            'sin_habilitar': len(ids - habilitados),
            'totales': {
                'objetivos': len(con_plan),
                'sin_plan': sum(f['plan']['estado'] == reglas.SIN_PLAN for f in con_plan),
                'con_vencidos': sum(f['plan']['vencidos'] > 0 for f in con_plan),
                'apoyos_abiertos': sum(f['plan']['apoyos_abiertos'] for f in con_plan),
                'cerrados': sum(f['plan']['estado'] == reglas.CERRADO for f in con_plan),
                'por_aceptar': sum(
                    f['estado_aceptacion']
                    in (EstadoAceptacion.PENDIENTE, EstadoAceptacion.RECHAZADO)
                    for f in filas
                ),
            },
            'filas': filas,
        }
    )
