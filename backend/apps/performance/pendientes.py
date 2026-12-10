"""
Quién tiene algo pendiente en un mes de Objetivos y KPIs, y cómo va todo el equipo.

Son tres listas, una por cada paso del ciclo, y cada fila dice quién tiene
que actuar:

    Por asignar  → la persona no tiene objetivos, no suman 100% o rechazó
                   alguno: le toca a su jefe (al CEO, los suyos).
    Por cargar   → objetivos sin % de cumplimiento, sin evidencia o devueltos:
                   le toca al colaborador (a asesores y promotores, su jefe).
    Por aprobar  → resultados cargados que nadie ha aprobado: le toca a quien
                   aprueba (el jefe; con asesores, el Trade Marketing Manager).

Y una cuarta, `equipo`, con todas las personas, estén al día o no: cuántos
objetivos aceptó, cuántos cumplimientos cargó y cuántos le aprobaron. Es la
que usa un líder para movilizar a su equipo dentro de los plazos.

People y el CEO ven la compañía (o, si lo piden, solo su equipo). Un líder ve
a todo su equipo, a cualquier profundidad: sus directos, los equipos de ellos
y así hacia abajo. No es un permiso que alguien conceda: sale del organigrama
(`User.manager`). Lo que no es de nadie no se muestra: una persona sin
objetivos no aparece en «por cargar», porque no tiene qué cargar.
"""
from decimal import Decimal

from django.db.models import Prefetch
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import User

from .api_permissions import (
    HasPerformanceApp,
    aprobador_de,
    es_asesor_o_promotor,
    es_lider,
    puede_ver_todo,
)
from .models import (
    PONDERACION_COMPLETA,
    EstadoAceptacion,
    EstadoValidacion,
    Objetivo,
    Periodo,
)
from .periodos import (
    etiqueta_mes,
    mes_terminado,
    plazo_aceptacion,
    plazo_aprobacion,
    plazo_carga,
    primer_dia,
    ultimo_dia_para_editar,
)
from .plazos import plazo_del_resultado
from .views import _a_periodo

ALCANCE_COMPANIA = 'compania'
ALCANCE_EQUIPO = 'equipo'

#: En qué paso va cada persona del equipo: el primero que le falta.
POR_ASIGNAR = 'por_asignar'
POR_ACEPTAR = 'por_aceptar'
POR_CARGAR = 'por_cargar'
POR_APROBAR = 'por_aprobar'
AL_DIA = 'al_dia'


def _a_mes(texto: str | None):
    return _a_periodo(texto or primer_dia(timezone.localdate()).isoformat())


def equipo_completo(user) -> set[int]:
    """
    Los ids de todas las personas bajo `user` en el organigrama, a cualquier profundidad.

    Una consulta por nivel. Recorre también a los inactivos, para no perder a
    quien quedó a cargo de alguien que ya se fue; el filtro de activos va después.
    """
    ids: set[int] = set()
    frontera = {user.pk}
    while frontera:
        nuevos = (
            set(User.objects.filter(manager_id__in=frontera).values_list('pk', flat=True))
            - ids
            - {user.pk}
        )
        ids |= nuevos
        frontera = nuevos
    return ids


def puede_elegir_alcance(user) -> bool:
    """Quien ve la compañía y además tiene equipo puede mirar solo el suyo."""
    return puede_ver_todo(user) and user.team.filter(is_active=True).exists()


def _personas_a_revisar(user, alcance: str | None = None):
    """
    `(alcance, queryset)` de las personas que esta persona puede revisar.

    `alcance='equipo'` es para People y el CEO cuando quieren ver solo su equipo.
    """
    if puede_ver_todo(user) and alcance != ALCANCE_EQUIPO:
        return ALCANCE_COMPANIA, User.objects.filter(is_active=True)
    if es_lider(user):
        return ALCANCE_EQUIPO, User.objects.filter(pk__in=equipo_completo(user), is_active=True)
    raise PermissionDenied('Los pendientes los ven los líderes, People y el CEO.')


def _ficha(persona) -> dict:
    return {
        'colaborador': persona.pk,
        'nombre': persona.full_name,
        'cargo': persona.position,
        'area': persona.area.name if persona.area_id else '',
        'jefe': persona.manager.full_name if persona.manager_id else '',
    }


def _sin_evidencia(resultado) -> bool:
    return not any(e.link_soporte for e in resultado.evidencias.all())


@api_view(['GET'])
@permission_classes([IsAuthenticated, HasPerformanceApp])
def pendientes(request):
    """
    `?periodo=2026-11&alcance=equipo`. Las tres listas de pendientes del mes, con
    su responsable; todo el equipo con su avance, y los plazos del mes.
    """
    mes = _a_mes(request.query_params.get('periodo'))
    alcance, consulta = _personas_a_revisar(request.user, request.query_params.get('alcance'))
    personas = list(
        consulta.select_related('area', 'manager__manager')
        # La foto del jefe y la del jefe del jefe viajaban en cada fila: eran
        # megas por consulta para mostrar solo nombres.
        .defer('manager__foto', 'manager__manager__foto')
        .order_by('first_name', 'last_name')
    )
    ids = [p.pk for p in personas]

    objetivos_por_persona: dict[int, list] = {}
    for objetivo in (
        Objetivo.objects.filter(colaborador_id__in=ids, periodo=mes)
        .select_related('resultado')
        .prefetch_related(Prefetch('resultado__evidencias'))
    ):
        objetivos_por_persona.setdefault(objetivo.colaborador_id, []).append(objetivo)

    # El cumplimiento se carga y se aprueba cuando el mes terminó: antes no hay
    # nada por cargar ni por aprobar, solo objetivos por asignar y por aceptar.
    medicion_iniciada = mes_terminado(mes, timezone.localdate())
    por_asignar, por_cargar, por_aprobar, equipo = [], [], [], []

    for persona in personas:
        objetivos = objetivos_por_persona.get(persona.pk, [])
        peso = sum((o.peso for o in objetivos), Decimal('0'))
        aceptacion = [o.estado_aceptacion for o in objetivos]

        incompleto = abs(peso - PONDERACION_COMPLETA) >= Decimal('0.005')
        # Lo que el colaborador rechazó también le toca al jefe: corregirlo.
        rechazados = aceptacion.count(EstadoAceptacion.RECHAZADO)
        por_aceptar = aceptacion.count(EstadoAceptacion.PENDIENTE)
        if incompleto or rechazados:
            responsable = persona.manager or persona
            partes = []
            if incompleto:
                partes.append(
                    'Sin objetivos asignados'
                    if not objetivos
                    else f'{len(objetivos)} objetivo(s) que suman {peso:g}%; deben sumar 100%'
                )
            if rechazados:
                partes.append(f'{rechazados} rechazado(s) por el colaborador: corregirlos')
            por_asignar.append(
                {
                    **_ficha(persona),
                    'responsable': responsable.full_name,
                    'objetivos': len(objetivos),
                    'peso_asignado': float(peso),
                    'rechazados': rechazados,
                    'detalle': ' · '.join(partes),
                }
            )

        # A asesores y promotores les registra el resultado su jefe.
        carga = persona.manager if es_asesor_o_promotor(persona) and persona.manager else persona
        aprobador = aprobador_de(persona)

        sin_resultado = sin_evidencia = devueltos = por_validar = 0
        aprobados = aprobados_por_sistema = 0
        plazos_por_aprobar = []
        for objetivo in objetivos if medicion_iniciada else []:
            resultado = getattr(objetivo, 'resultado', None)
            if resultado is None or resultado.porcentaje_cumplimiento is None:
                sin_resultado += 1
                continue
            if resultado.estado_validacion == EstadoValidacion.RECHAZADO:
                devueltos += 1
                continue
            if _sin_evidencia(resultado):
                sin_evidencia += 1
            if resultado.estado_validacion == EstadoValidacion.PENDIENTE:
                por_validar += 1
                plazos_por_aprobar.append(plazo_del_resultado(resultado, mes))
            elif resultado.estado_validacion == EstadoValidacion.VALIDADO:
                aprobados += 1
                # Sin quien lo aprobara: lo aprobó el sistema al vencer el plazo.
                aprobados_por_sistema += resultado.validado_por_id is None

        if sin_resultado or sin_evidencia or devueltos:
            partes = []
            if sin_resultado:
                partes.append(f'{sin_resultado} sin % de cumplimiento')
            if sin_evidencia:
                partes.append(f'{sin_evidencia} sin evidencia')
            if devueltos:
                partes.append(f'{devueltos} devuelto(s) para corregir')
            por_cargar.append(
                {
                    **_ficha(persona),
                    'responsable': carga.full_name,
                    'objetivos': len(objetivos),
                    'sin_resultado': sin_resultado,
                    'sin_evidencia': sin_evidencia,
                    'devueltos': devueltos,
                    'detalle': ' · '.join(partes),
                }
            )

        if por_validar:
            por_aprobar.append(
                {
                    **_ficha(persona),
                    'responsable': aprobador.full_name if aprobador else 'Sin aprobador',
                    'objetivos': len(objetivos),
                    'por_validar': por_validar,
                    'detalle': f'{por_validar} resultado(s) esperando aprobación',
                    # El más cercano: lo cargado tarde tiene un plazo propio.
                    'plazo': min(plazos_por_aprobar),
                }
            )

        if not objetivos or incompleto or rechazados:
            etapa = POR_ASIGNAR
        elif por_aceptar:
            etapa = POR_ACEPTAR
        elif sin_resultado or sin_evidencia or devueltos:
            etapa = POR_CARGAR
        elif por_validar:
            etapa = POR_APROBAR
        else:
            etapa = AL_DIA
        equipo.append(
            {
                **_ficha(persona),
                'etapa': etapa,
                'objetivos': len(objetivos),
                'peso_asignado': float(peso),
                'completo': not incompleto,
                'aceptados': aceptacion.count(EstadoAceptacion.ACEPTADO),
                'por_aceptar': por_aceptar,
                'rechazados': rechazados,
                # Los de antes de que existiera la aceptación: no se responden.
                'sin_aceptacion': aceptacion.count(None),
                'cargados': len(objetivos) - sin_resultado if medicion_iniciada else 0,
                'sin_evidencia': sin_evidencia,
                'devueltos': devueltos,
                'aprobados': aprobados,
                'aprobados_por_sistema': aprobados_por_sistema,
                'por_aprobar': por_validar,
                'carga': carga.full_name,
                'aprobador': aprobador.full_name if aprobador else '',
            }
        )

    registro = Periodo.objects.filter(periodo=mes).first()
    plazo_para_aceptar = plazo_aceptacion(mes, registro)
    return Response(
        {
            'periodo': mes,
            'periodo_label': etiqueta_mes(mes),
            'alcance': alcance,
            'puede_elegir_alcance': puede_elegir_alcance(request.user),
            'personas': len(personas),
            'medicion_iniciada': medicion_iniciada,
            # Hasta qué día va cada paso, incluido; lo que quede pendiente al
            # vencer lo acepta o lo aprueba el sistema. Cargar no tiene
            # consecuencia: es la fecha pactada para que el jefe alcance a revisar.
            'plazos': {
                'aceptacion': plazo_para_aceptar,
                # Si el plazo para aceptar lo corrió la edición que habilitó People.
                'aceptacion_por_edicion': plazo_para_aceptar != ultimo_dia_para_editar(mes),
                'carga': plazo_carga(mes),
                'aprobacion': plazo_aprobacion(mes),
            },
            'por_asignar': por_asignar,
            'por_cargar': por_cargar,
            'por_aprobar': por_aprobar,
            'equipo': equipo,
        }
    )
