"""
Pruebas del Excel de seguimiento: en un solo archivo, lo pendiente de cada
persona en Objetivos y KPIs, Challenge, Valoración y Ejecución Planner.
"""
from datetime import date, timedelta
from io import BytesIO

import openpyxl
import pytest
from django.utils import timezone

from apps.accounts.models import Application
from apps.challenge.models import Alcance, EstadoReto, Participacion, Reto
from apps.performance.models import EstadoAceptacion
from apps.performance.periodos import mes_siguiente, primer_dia
from apps.performance.seguimiento import retos_del_mes
from apps.performance.tests import RUTA, cliente_de, crear_usuario, objetivo_de
from apps.valoracion.models import Assignment, AssignmentStatus, Cycle, CycleStatus

pytestmark = pytest.mark.django_db

EN_CURSO = primer_dia(date.today())


def _descargar(usuario, periodo=EN_CURSO):
    return cliente_de(usuario).get(
        f'{RUTA}/seguimiento/exportar', {'periodo': periodo.strftime('%Y-%m')}
    )


def _hoja(respuesta, nombre) -> list[dict]:
    """Las filas de una hoja como diccionarios encabezado → valor."""
    libro = openpyxl.load_workbook(BytesIO(respuesta.content))
    filas = list(libro[nombre].iter_rows(values_only=True))
    return [dict(zip(filas[0], fila, strict=False)) for fila in filas[1:]]


def _reto(
    creado_por, titulo='Make it Simple', publicado=None, cierra=None,
    estado=EstadoReto.PUBLICADO,
) -> Reto:
    return Reto.objects.create(
        titulo=titulo,
        descripcion='Responde las preguntas y comparte el enlace.',
        categoria='cultura',
        estado=estado,
        alcance=Alcance.TODOS,
        cierra_el=cierra or date.today() + timedelta(days=10),
        formatos_evidencia=['texto_enlace'],
        creado_por=creado_por,
        publicado_en=publicado or timezone.now(),
    )


@pytest.fixture
def people(app_performance):
    return crear_usuario(
        'people@supli.tech', app_performance, ['performance:objetivos:manage_all']
    )


def test_el_seguimiento_junta_lo_pendiente_de_todos_los_modulos(equipo, people):
    jefe, julian, daniel = equipo
    challenge = Application.objects.create(
        code='supli-challenge', name='Supli Challenge', base_path='/inicio/challenge', order=320
    )
    for persona in (jefe, julian, daniel):
        persona.applications.add(challenge)
    # Julian: objetivos completos y aceptados, y ya participó en el reto.
    objetivo_de(julian, jefe, '100', periodo=EN_CURSO, estado_aceptacion=EstadoAceptacion.ACEPTADO)
    reto = _reto(people)
    Participacion.objects.create(
        reto=reto, participante=julian, formato='texto_enlace',
        entrega_texto='Respuestas', entrega_link='https://forms.office.com/r/x',
    )
    # Daniel: sin objetivos, sin participar, con una evaluación por responder y
    # medido en Planner sin la URL de su plan.
    ciclo = Cycle.objects.create(
        name='Valoración 2026',
        start_date=timezone.now() - timedelta(days=5),
        end_date=timezone.now() + timedelta(days=5),
        status=CycleStatus.ACTIVE,
    )
    Assignment.objects.create(
        cycle=ciclo, evaluator=daniel, evaluatee=julian, evaluator_role='equipo',
        evaluation_type='operativo', status=AssignmentStatus.PENDING,
    )
    daniel.medir_planner = True
    daniel.save(update_fields=['medir_planner'])

    respuesta = _descargar(people)

    assert respuesta.status_code == 200
    assert respuesta['Content-Disposition'] == (
        f'attachment; filename="seguimiento-{EN_CURSO:%Y-%m}.xlsx"'
    )
    libro = openpyxl.load_workbook(BytesIO(respuesta.content))
    assert libro.sheetnames == ['Resumen', 'Objetivos', 'Challenge', 'Valoración', 'Planner']

    resumen = {fila['Nombre']: fila for fila in _hoja(respuesta, 'Resumen')}
    de_julian, de_daniel = resumen[julian.full_name], resumen[daniel.full_name]
    assert de_julian['¿Tiene pendientes?'] == 'No'
    assert de_julian['Aceptación'] == 'Todos aceptados'
    assert de_julian['Reto: Make it Simple'] == 'Participó'
    assert de_julian['Cumplimiento'] == 'Se carga cuando termine el mes'

    assert de_daniel['¿Tiene pendientes?'] == 'Sí'
    assert de_daniel['Asignación'] == 'Sin objetivos'
    assert de_daniel['Reto: Make it Simple'] == 'No ha participado'
    for pendiente in (
        'no tiene objetivos asignados',
        'no ha participado en «Make it Simple»',
        '1 evaluación(es) por responder',
        'falta la URL de su plan',
    ):
        assert pendiente in de_daniel['Pendientes'], pendiente

    challenge_filas = {fila['Nombre']: fila for fila in _hoja(respuesta, 'Challenge')}
    assert challenge_filas[julian.full_name]['Participó'] == 'Sí'
    assert challenge_filas[julian.full_name]['Formato'] == 'Texto y enlace (los dos)'
    assert challenge_filas[daniel.full_name]['Participó'] == 'No'
    valoracion = _hoja(respuesta, 'Valoración')
    assert [(f['Nombre'], f['Evalúa a'], f['Estado']) for f in valoracion] == [
        (daniel.full_name, julian.full_name, 'Pendiente')
    ]
    assert [f['URL del plan'] for f in _hoja(respuesta, 'Planner')] == ['Falta']


def test_objetivos_por_aceptar_y_rechazados_salen_como_pendientes(equipo, people):
    # Del mes entrante: los del mes en curso ya los aceptó el sistema (venció el plazo).
    entrante = mes_siguiente(EN_CURSO)
    jefe, julian, daniel = equipo
    objetivo_de(julian, jefe, '100', periodo=entrante, estado_aceptacion=EstadoAceptacion.PENDIENTE)
    objetivo_de(daniel, jefe, '60', periodo=entrante, estado_aceptacion=EstadoAceptacion.RECHAZADO)

    resumen = {fila['Nombre']: fila for fila in _hoja(_descargar(people, entrante), 'Resumen')}

    assert resumen[julian.full_name]['Aceptación'] == 'Faltan 1 por aceptar'
    assert 'Objetivos: 1 por aceptar' in resumen[julian.full_name]['Pendientes']
    assert resumen[daniel.full_name]['Asignación'] == 'Incompletos: suman 60%'
    assert 'el jefe debe corregirlos' in resumen[daniel.full_name]['Pendientes']
    objetivos = _hoja(_descargar(people, entrante), 'Objetivos')
    assert {f['Aceptación'] for f in objetivos} == {'Por aceptar', 'Rechazado'}


def test_el_lider_baja_solo_su_equipo_y_el_colaborador_no_baja_nada(app_performance, equipo):
    jefe, julian, _daniel = equipo
    otro = crear_usuario('otro@supli.tech', app_performance)
    crear_usuario('ajeno@supli.tech', app_performance, jefe=otro)

    nombres = {fila['Nombre'] for fila in _hoja(_descargar(jefe), 'Resumen')}

    assert nombres == {'Julian', 'Daniel'}
    assert _descargar(julian).status_code == 403


def test_los_retos_del_mes_son_los_abiertos_en_algun_momento_del_mes(people):
    """El reto de un mes que cierra el día 1 del siguiente cuenta en los dos meses."""
    mes_pasado = primer_dia(EN_CURSO - timedelta(days=1))
    de_antes = _reto(
        people, titulo='De antes',
        publicado=timezone.now() - timedelta(days=40), cierra=EN_CURSO,
    )
    de_este_mes = _reto(people, titulo='De este mes')
    # Un borrador no lo ve nadie: no cuenta.
    borrador = _reto(people, titulo='Borrador', estado=EstadoReto.BORRADOR)

    assert de_antes in retos_del_mes(EN_CURSO) and de_este_mes in retos_del_mes(EN_CURSO)
    assert borrador not in retos_del_mes(EN_CURSO)
    assert de_antes in retos_del_mes(mes_pasado)
    assert de_este_mes not in retos_del_mes(mes_pasado)
