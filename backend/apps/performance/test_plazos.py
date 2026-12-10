"""
Pruebas de los plazos del ciclo y de lo que hace el sistema cuando vencen.

    · Los objetivos se aceptan hasta el día antes del mes; después los acepta
      el sistema (o al cerrar la edición que habilitó People).
    · El cumplimiento se carga hasta el día hábil 5 y se aprueba hasta el 7;
      lo que siga por aprobar después lo aprueba el sistema. Lo cargado tarde
      tiene dos días hábiles.
    · Un líder ve a todo su equipo, a cualquier profundidad, sin permisos.

Las que aplican plazos le pasan el día a `aplicar_plazos`: no dependen de la
fecha en que corra la suite.
"""
from datetime import date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from django.utils import timezone

from apps.performance.models import (
    EstadoAceptacion,
    EstadoPeriodo,
    EstadoValidacion,
    HistorialObjetivo,
    HistorialResultado,
    Objetivo,
    Periodo,
    Resultado,
)
from apps.performance.periodos import (
    dia_habil,
    mes_anterior,
    plazo_aceptacion,
    plazo_aprobacion,
    plazo_carga,
    primer_dia,
)
from apps.performance.plazos import aplicar_plazos
from apps.performance.test_seguimiento import _hoja
from apps.performance.tests import (
    MES,
    OCTUBRE,
    RUTA,
    _mes_pasado,
    _pendientes,
    cliente_de,
    crear_usuario,
    objetivo_de,
)

ENERO_2027 = date(2027, 1, 1)
NOVIEMBRE_2026 = date(2026, 11, 1)


def _el(dia: date):
    """Un momento del día, para `fecha_carga`."""
    return timezone.make_aware(datetime.combine(dia, datetime.min.time().replace(hour=10)))


# ── Las fechas ─────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ('mes', 'numero', 'dia'),
    [
        # El 8 de diciembre es festivo: el día hábil 7 cae el jueves 10.
        (date(2026, 12, 1), 7, date(2026, 12, 10)),
        # El 2 de noviembre (Todos los Santos, corrido al lunes) no cuenta.
        (date(2026, 11, 1), 7, date(2026, 11, 11)),
        # El 1 de enero es festivo; Reyes se corre al lunes 11.
        (ENERO_2027, 5, date(2027, 1, 8)),
        (ENERO_2027, 7, date(2027, 1, 13)),
    ],
)
def test_los_dias_habiles_son_de_lunes_a_viernes_sin_festivos(mes, numero, dia):
    assert dia_habil(mes, numero) == dia


def test_los_objetivos_se_aceptan_hasta_el_dia_antes_del_mes():
    assert plazo_aceptacion(ENERO_2027, None) == date(2026, 12, 31)
    # People reabrió la edición hasta el 5: hasta ahí se responde.
    reabierto = SimpleNamespace(edicion_habilitada=True, edicion_hasta=date(2027, 1, 5))
    assert plazo_aceptacion(ENERO_2027, reabierto) == date(2027, 1, 5)
    # Cerrada a mano, vuelve al plazo de siempre; abierta sin fecha, no tiene fin.
    cerrado = SimpleNamespace(edicion_habilitada=False, edicion_hasta=date(2027, 1, 5))
    assert plazo_aceptacion(ENERO_2027, cerrado) == date(2026, 12, 31)
    sin_fecha = SimpleNamespace(edicion_habilitada=True, edicion_hasta=None)
    assert plazo_aceptacion(ENERO_2027, sin_fecha) is None


def test_se_carga_hasta_el_dia_habil_5_y_se_aprueba_hasta_el_7():
    assert plazo_carga(NOVIEMBRE_2026) == date(2026, 12, 7)
    assert plazo_aprobacion(NOVIEMBRE_2026) == date(2026, 12, 10)
    # Cargado a tiempo, el plazo es el día 7.
    assert plazo_aprobacion(NOVIEMBRE_2026, date(2026, 12, 3)) == date(2026, 12, 10)
    # Cargado el día 6 o después, quien aprueba tiene dos días hábiles.
    assert plazo_aprobacion(NOVIEMBRE_2026, date(2026, 12, 9)) == date(2026, 12, 11)
    assert plazo_aprobacion(NOVIEMBRE_2026, date(2026, 12, 10)) == date(2026, 12, 14)


# ── El sistema acepta lo que no se respondió ───────────────────────────────


@pytest.mark.django_db
def test_vencido_el_plazo_el_sistema_acepta_lo_que_sigue_por_aceptar(equipo):
    jefe, julian, daniel = equipo
    pendiente = objetivo_de(julian, jefe, '50', periodo=ENERO_2027)
    rechazado = objetivo_de(
        julian, jefe, '50', periodo=ENERO_2027, estado_aceptacion=EstadoAceptacion.RECHAZADO
    )
    de_antes = objetivo_de(daniel, jefe, '100', periodo=ENERO_2027, estado_aceptacion=None)

    assert aplicar_plazos(date(2026, 12, 31))['aceptados'] == []
    pendiente.refresh_from_db()
    assert pendiente.estado_aceptacion == EstadoAceptacion.PENDIENTE

    cambios = aplicar_plazos(date(2027, 1, 1))

    assert [o.pk for o, _plazo in cambios['aceptados']] == [pendiente.pk]
    pendiente.refresh_from_db()
    assert pendiente.estado_aceptacion == EstadoAceptacion.ACEPTADO
    paso = HistorialObjetivo.objects.get(objetivo=pendiente)
    assert (paso.accion, paso.autor) == ('aceptado', None)
    assert 'venció el 31 de diciembre' in paso.comentario
    # Lo rechazado espera la corrección del jefe; lo de antes de la aceptación no aplica.
    rechazado.refresh_from_db()
    de_antes.refresh_from_db()
    assert rechazado.estado_aceptacion == EstadoAceptacion.RECHAZADO
    assert de_antes.estado_aceptacion is None

    # Volver a pasar no deja un segundo paso.
    assert aplicar_plazos(date(2027, 1, 2))['aceptados'] == []
    assert HistorialObjetivo.objects.filter(objetivo=pendiente).count() == 1


@pytest.mark.django_db
def test_la_edicion_que_habilita_people_corre_el_plazo_para_responder(equipo):
    jefe, julian, _daniel = equipo
    objetivo = objetivo_de(julian, jefe, '100', periodo=ENERO_2027)
    Periodo.objects.create(
        periodo=ENERO_2027, edicion_habilitada=True, edicion_hasta=date(2027, 1, 5)
    )

    assert aplicar_plazos(date(2027, 1, 5))['aceptados'] == []

    cambios = aplicar_plazos(date(2027, 1, 6))
    assert [(o.pk, plazo) for o, plazo in cambios['aceptados']] == [
        (objetivo.pk, date(2027, 1, 5))
    ]


@pytest.mark.django_db
def test_con_la_edicion_abierta_se_responde_aunque_el_mes_ya_empezo(equipo):
    """Al entrar, el sistema no acepta lo que todavía está dentro de la edición de People."""
    jefe, julian, _daniel = equipo
    en_curso = primer_dia(date.today())
    objetivo = objetivo_de(julian, jefe, '100', periodo=en_curso)
    Periodo.objects.create(
        periodo=en_curso,
        edicion_habilitada=True,
        edicion_hasta=date.today() + timedelta(days=3),
    )

    propio = cliente_de(julian).get(f'{RUTA}/mis-objetivos?periodo={en_curso:%Y-%m}').json()[0]
    assert propio['puedeResponder'] is True
    assert propio['plazoRespuesta'] == (date.today() + timedelta(days=3)).isoformat()

    respuesta = cliente_de(julian).post(
        f'{RUTA}/objetivos/{objetivo.pk}/responder', {'estado': 'aceptado'}, format='json'
    )
    assert respuesta.status_code == 200, respuesta.data


@pytest.mark.django_db
def test_al_entrar_al_modulo_se_aplica_lo_vencido(equipo):
    """No hace falta una tarea programada: la primera consulta del día lo pone al día."""
    jefe, julian, _daniel = equipo
    # Del mes en curso: su plazo fue el último día del mes pasado.
    objetivo = objetivo_de(julian, jefe, '100', periodo=primer_dia(date.today()))

    respuesta = cliente_de(jefe).get(f'{RUTA}/resumen')

    assert respuesta.status_code == 200
    objetivo.refresh_from_db()
    assert objetivo.estado_aceptacion == EstadoAceptacion.ACEPTADO


@pytest.mark.django_db
def test_el_objetivo_dice_hasta_cuando_se_responde(equipo):
    jefe, julian, _daniel = equipo
    objetivo_de(julian, jefe, '100')

    propio = cliente_de(julian).get(f'{RUTA}/mis-objetivos?periodo={MES}').json()[0]

    assert propio['puedeResponder'] is True
    assert propio['plazoRespuesta'] == (OCTUBRE - timedelta(days=1)).isoformat()


# ── El sistema aprueba lo que no se revisó ─────────────────────────────────


def _resultado(objetivo, cargado: date, **extra) -> Resultado:
    datos = {
        'porcentaje_cumplimiento': Decimal('90'),
        'cargado_por': objetivo.colaborador,
        'fecha_carga': _el(cargado),
    }
    datos.update(extra)
    return Resultado.objects.create(objetivo=objetivo, **datos)


@pytest.mark.django_db
def test_vencido_el_dia_habil_7_el_sistema_aprueba_lo_pendiente(equipo):
    jefe, julian, daniel = equipo
    a_tiempo = _resultado(
        objetivo_de(julian, jefe, '100', periodo=NOVIEMBRE_2026), date(2026, 12, 3)
    )
    devuelto = _resultado(
        objetivo_de(daniel, jefe, '50', periodo=NOVIEMBRE_2026),
        date(2026, 12, 3),
        estado_validacion=EstadoValidacion.RECHAZADO,
    )
    sin_porcentaje = _resultado(
        objetivo_de(daniel, jefe, '50', periodo=NOVIEMBRE_2026),
        date(2026, 12, 3),
        porcentaje_cumplimiento=None,
    )

    assert aplicar_plazos(date(2026, 12, 10))['aprobados'] == []

    cambios = aplicar_plazos(date(2026, 12, 11))

    assert [r.pk for r, _plazo in cambios['aprobados']] == [a_tiempo.pk]
    a_tiempo.refresh_from_db()
    assert a_tiempo.estado_validacion == EstadoValidacion.VALIDADO
    assert a_tiempo.validado_por is None and a_tiempo.fecha_validacion is not None
    paso = HistorialResultado.objects.get(resultado=a_tiempo)
    assert (paso.accion, paso.autor) == ('validado', None)
    assert 'venció el 10 de diciembre' in paso.comentario
    assert paso.porcentaje_cumplimiento == Decimal('90')
    # Lo devuelto espera la corrección; sin % no hay nada que aprobar.
    devuelto.refresh_from_db()
    sin_porcentaje.refresh_from_db()
    assert devuelto.estado_validacion == EstadoValidacion.RECHAZADO
    assert sin_porcentaje.estado_validacion == EstadoValidacion.PENDIENTE

    assert aplicar_plazos(date(2026, 12, 12))['aprobados'] == []
    assert HistorialResultado.objects.filter(resultado=a_tiempo).count() == 1


@pytest.mark.django_db
def test_lo_cargado_tarde_le_da_dos_dias_habiles_a_quien_aprueba(equipo):
    jefe, julian, _daniel = equipo
    tarde = _resultado(
        objetivo_de(julian, jefe, '100', periodo=NOVIEMBRE_2026), date(2026, 12, 10)
    )

    # Viernes 11 y lunes 14: los dos días hábiles después de la carga.
    assert aplicar_plazos(date(2026, 12, 14))['aprobados'] == []
    cambios = aplicar_plazos(date(2026, 12, 15))
    assert [(r.pk, plazo) for r, plazo in cambios['aprobados']] == [
        (tarde.pk, date(2026, 12, 14))
    ]


@pytest.mark.django_db
def test_ni_un_mes_cerrado_ni_una_simulacion_cambian_nada(equipo):
    jefe, julian, daniel = equipo
    Periodo.objects.create(periodo=NOVIEMBRE_2026, estado=EstadoPeriodo.CERRADO)
    del_mes_cerrado = _resultado(
        objetivo_de(julian, jefe, '100', periodo=NOVIEMBRE_2026), date(2026, 12, 3)
    )
    octubre = _resultado(
        objetivo_de(daniel, jefe, '100', periodo=date(2026, 10, 1)), date(2026, 11, 3)
    )

    simulado = aplicar_plazos(date(2026, 12, 11), simular=True)

    assert [r.pk for r, _plazo in simulado['aprobados']] == [octubre.pk]
    for resultado in (del_mes_cerrado, octubre):
        resultado.refresh_from_db()
        assert resultado.estado_validacion == EstadoValidacion.PENDIENTE
    assert not HistorialResultado.objects.exists()


@pytest.mark.django_db
def test_lo_que_aprueba_el_sistema_se_ve_como_del_sistema(equipo):
    jefe, julian, _daniel = equipo
    # De hace dos meses y cargado hace cuarenta días: su plazo ya pasó, corra
    # la suite el día que corra.
    objetivo = objetivo_de(julian, jefe, '100', periodo=mes_anterior(_mes_pasado()))
    _resultado(objetivo, date.today() - timedelta(days=40))

    fila = cliente_de(jefe).get(f'{RUTA}/objetivos?colaborador={julian.pk}').json()
    resultado = next(o for o in fila if o['id'] == objetivo.pk)['resultado']

    assert resultado['estadoValidacion'] == 'validado'
    assert resultado['validadoPorNombre'] == 'Sistema'
    assert resultado['historial'][-1]['autorNombre'] == 'Sistema'
    assert resultado['plazoAprobacion'] is None


@pytest.mark.django_db
def test_el_resultado_por_aprobar_dice_hasta_cuando(equipo):
    jefe, julian, _daniel = equipo
    objetivo = objetivo_de(julian, jefe, '100', periodo=_mes_pasado())
    hoy = date.today()
    _resultado(objetivo, hoy)

    fila = cliente_de(jefe).get(f'{RUTA}/objetivos?colaborador={julian.pk}').json()
    resultado = next(o for o in fila if o['id'] == objetivo.pk)['resultado']

    assert resultado['estadoValidacion'] == 'pendiente'
    assert resultado['plazoAprobacion'] == plazo_aprobacion(_mes_pasado(), hoy).isoformat()


# ── El líder ve a todo su equipo ───────────────────────────────────────────


@pytest.fixture
def linea(app_performance, equipo):
    """Daniel lidera a Nieta, y Nieta a Bisnieto: el equipo del jefe tiene tres niveles."""
    jefe, julian, daniel = equipo
    nieta = crear_usuario('nieta@supli.tech', app_performance, jefe=daniel, cargo='Analista')
    bisnieto = crear_usuario('bisnieto@supli.tech', app_performance, jefe=nieta, cargo='Auxiliar')
    return jefe, julian, daniel, nieta, bisnieto


@pytest.mark.django_db
def test_el_lider_ve_a_todo_su_equipo_sin_que_le_den_permiso(linea, app_performance):
    jefe, julian, daniel, nieta, bisnieto = linea
    ajeno = crear_usuario('ajeno@supli.tech', app_performance)

    datos = _pendientes(jefe, OCTUBRE)

    assert datos['alcance'] == 'equipo'
    assert datos['puedeElegirAlcance'] is False
    nombres = {fila['nombre'] for fila in datos['equipo']}
    assert nombres == {julian.full_name, daniel.full_name, nieta.full_name, bisnieto.full_name}
    assert ajeno.full_name not in {fila['nombre'] for fila in datos['porAsignar']}
    # Y el de la mitad ve a los suyos: Nieta y Bisnieto.
    assert {f['nombre'] for f in _pendientes(daniel, OCTUBRE)['equipo']} == {
        nieta.full_name,
        bisnieto.full_name,
    }


@pytest.mark.django_db
def test_todo_el_equipo_dice_en_que_paso_va_cada_persona(linea):
    jefe, julian, daniel, nieta, bisnieto = linea
    objetivo_de(julian, jefe, '100', estado_aceptacion=EstadoAceptacion.ACEPTADO)
    objetivo_de(nieta, daniel, '100')
    objetivo_de(bisnieto, nieta, '60', estado_aceptacion=EstadoAceptacion.ACEPTADO)

    datos = _pendientes(jefe, OCTUBRE)

    filas = {fila['nombre']: fila for fila in datos['equipo']}
    assert filas[julian.full_name]['etapa'] == 'al_dia'
    assert filas[julian.full_name]['aceptados'] == 1
    assert filas[daniel.full_name]['etapa'] == 'por_asignar'
    assert filas[nieta.full_name]['etapa'] == 'por_aceptar'
    assert filas[nieta.full_name]['jefe'] == daniel.full_name
    assert filas[bisnieto.full_name]['etapa'] == 'por_asignar'
    assert filas[bisnieto.full_name]['completo'] is False
    assert datos['plazos'] == {
        'aceptacion': (OCTUBRE - timedelta(days=1)).isoformat(),
        'aceptacionPorEdicion': False,
        'carga': plazo_carga(OCTUBRE).isoformat(),
        'aprobacion': plazo_aprobacion(OCTUBRE).isoformat(),
    }


@pytest.mark.django_db
def test_en_la_medicion_se_ve_quien_cargo_y_a_quien_le_aprobaron(linea):
    jefe, julian, daniel, nieta, _bisnieto = linea
    mes = _mes_pasado()
    hoy = date.today()
    sin_cargar = objetivo_de(julian, jefe, '100', periodo=mes)
    por_aprobar = objetivo_de(nieta, daniel, '100', periodo=mes)
    aprobado = objetivo_de(daniel, jefe, '100', periodo=mes)
    for objetivo in (sin_cargar, por_aprobar, aprobado):
        Objetivo.objects.filter(pk=objetivo.pk).update(
            estado_aceptacion=EstadoAceptacion.ACEPTADO
        )
    _resultado(por_aprobar, hoy).evidencias.create(link_soporte='https://supli.tech/a')
    _resultado(
        aprobado, hoy, estado_validacion=EstadoValidacion.VALIDADO, validado_por=None
    ).evidencias.create(link_soporte='https://supli.tech/b')

    datos = _pendientes(jefe, mes)

    filas = {fila['nombre']: fila for fila in datos['equipo']}
    assert filas[julian.full_name]['etapa'] == 'por_cargar'
    assert filas[julian.full_name]['cargados'] == 0
    assert filas[nieta.full_name]['etapa'] == 'por_aprobar'
    assert filas[nieta.full_name]['aprobador'] == daniel.full_name
    assert filas[daniel.full_name]['etapa'] == 'al_dia'
    assert filas[daniel.full_name]['aprobadosPorSistema'] == 1
    fila = next(f for f in datos['porAprobar'] if f['nombre'] == nieta.full_name)
    assert fila['plazo'] == plazo_aprobacion(mes, hoy).isoformat()


@pytest.mark.django_db
def test_quien_ve_la_compania_puede_mirar_solo_su_equipo(linea, app_performance):
    jefe, julian, daniel, nieta, bisnieto = linea
    direccion = crear_usuario(
        'direccion@supli.tech', app_performance, ['performance:objetivos:view_all']
    )
    jefe.manager = direccion
    jefe.save(update_fields=['manager'])
    crear_usuario('ajeno@supli.tech', app_performance)

    compania = _pendientes(direccion, OCTUBRE)
    assert compania['alcance'] == 'compania' and compania['puedeElegirAlcance'] is True

    respuesta = cliente_de(direccion).get(
        f'{RUTA}/pendientes', {'periodo': MES, 'alcance': 'equipo'}
    )
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos['alcance'] == 'equipo'
    assert {f['nombre'] for f in datos['equipo']} == {
        jefe.full_name,
        julian.full_name,
        daniel.full_name,
        nieta.full_name,
        bisnieto.full_name,
    }


@pytest.mark.django_db
def test_el_seguimiento_en_excel_tambien_trae_a_todo_el_equipo(linea):
    jefe, julian, daniel, nieta, bisnieto = linea

    respuesta = cliente_de(jefe).get(f'{RUTA}/seguimiento/exportar', {'periodo': MES})

    assert respuesta.status_code == 200
    nombres = {fila['Nombre'] for fila in _hoja(respuesta, 'Resumen')}
    assert nombres == {julian.full_name, daniel.full_name, nieta.full_name, bisnieto.full_name}
