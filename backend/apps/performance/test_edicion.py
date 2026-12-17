"""
Pruebas de la edición con permiso: con el mes congelado, el jefe pide editar un
objetivo, lo aprueba quien tiene «Aprobar ediciones de objetivos» y quien lo
pidió lo edita una sola vez, con el antes y el después guardados.
"""
from datetime import date

import pytest

from apps.accounts.models import Permission, User
from apps.performance.models import (
    AccionObjetivo,
    EstadoAceptacion,
    EstadoPeriodo,
    EstadoSolicitudEdicion,
    HistorialObjetivo,
    Objetivo,
    Periodo,
    SolicitudEdicion,
)
from apps.performance.periodos import primer_dia
from apps.performance.tests import OCTUBRE, RUTA, cliente_de, crear_usuario, objetivo_de

pytestmark = pytest.mark.django_db

APROBAR = 'performance:objetivos:aprobar_edicion'
MANAGE_ALL = 'performance:objetivos:manage_all'
VIEW_ALL = 'performance:objetivos:view_all'

#: El mes en curso ya empezó: sus objetivos están congelados (A9).
CONGELADO = primer_dia(date.today())


@pytest.fixture
def permiso_aprobar(app_performance):
    return Permission.objects.create(
        code=APROBAR, name='Aprobar ediciones de objetivos', application=app_performance
    )


@pytest.fixture
def aprobadora(app_performance, permiso_aprobar):
    """People con el permiso de aprobar ediciones, como Wendy."""
    return crear_usuario(
        'people@supli.tech', app_performance, permisos=[MANAGE_ALL, VIEW_ALL, APROBAR]
    )


def _congelado(colaborador, jefe, peso='30', **extra):
    # Aceptado: su plazo para responder ya venció, así no lo toca el sistema.
    return objetivo_de(
        colaborador,
        jefe,
        peso,
        periodo=CONGELADO,
        estado_aceptacion=EstadoAceptacion.ACEPTADO,
        fuente_datos='SUPLI Tech Hub',
        **extra,
    )


def _solicitar(usuario, objetivo, motivo=''):
    return cliente_de(usuario).post(
        f'{RUTA}/objetivos/{objetivo.pk}/solicitar-edicion', {'motivo': motivo}, format='json'
    )


def _resolver(usuario, solicitud_id, estado, comentario=''):
    return cliente_de(usuario).post(
        f'{RUTA}/solicitudes-edicion/{solicitud_id}/resolver',
        {'estado': estado, 'comentario': comentario},
        format='json',
    )


def _editar(usuario, editado, **cambios):
    datos = {'objetivo': 'Cumplir los hitos del roadmap de enero', **cambios}
    return cliente_de(usuario).patch(f'{RUTA}/objetivos/{editado.pk}', datos, format='json')


def _fila(usuario, objetivo):
    respuesta = cliente_de(usuario).get(
        f'{RUTA}/objetivos',
        {'colaborador': objetivo.colaborador_id, 'periodo': objetivo.periodo.strftime('%Y-%m')},
    )
    assert respuesta.status_code == 200, respuesta.data
    return next(fila for fila in respuesta.json() if fila['id'] == objetivo.pk)


def _pedida_y_aprobada(jefe, aprobadora, objetivo):
    solicitud = _solicitar(jefe, objetivo).json()['solicitudesEdicion'][0]
    respuesta = _resolver(aprobadora, solicitud['id'], 'aprobada')
    assert respuesta.status_code == 200, respuesta.data
    return solicitud['id']


# ── Pedir la edición ───────────────────────────────────────────────────────


def test_el_jefe_pide_editar_un_objetivo_congelado_y_la_fila_lo_dice(equipo):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)

    respuesta = _solicitar(jefe, objetivo, 'Cambió el alcance del roadmap')

    assert respuesta.status_code == 201, respuesta.data
    fila = respuesta.json()
    solicitud = fila['solicitudesEdicion'][0]
    assert solicitud['estado'] == EstadoSolicitudEdicion.PENDIENTE
    assert solicitud['solicitadoPorNombre'] == jefe.full_name
    assert solicitud['motivo'] == 'Cambió el alcance del roadmap'
    assert fila['puedeSolicitarEdicion'] is False  # ya hay una abierta
    assert fila['puedeEditarConPermiso'] is False  # falta que la aprueben
    # Mientras no la aprueben, el mes sigue congelado para él.
    assert _editar(jefe, objetivo).status_code == 400


def test_lo_que_todavia_se_puede_editar_no_pide_permiso(equipo):
    jefe, julian, _daniel = equipo
    abierto = objetivo_de(julian, jefe, '30', periodo=OCTUBRE)

    respuesta = _solicitar(jefe, abierto)

    assert respuesta.status_code == 400
    assert 'todavía se puede editar' in str(respuesta.data)
    assert _fila(jefe, abierto)['puedeSolicitarEdicion'] is False


def test_el_colaborador_y_otro_jefe_no_piden_editar(app_performance, equipo):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    otro_jefe = crear_usuario('otro@supli.tech', app_performance)

    assert _solicitar(julian, objetivo).status_code == 403
    assert _solicitar(otro_jefe, objetivo).status_code == 403
    assert _fila(julian, objetivo)['puedeSolicitarEdicion'] is False
    assert not SolicitudEdicion.objects.exists()


def test_no_hay_dos_solicitudes_abiertas_del_mismo_objetivo(equipo):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    assert _solicitar(jefe, objetivo).status_code == 201

    respuesta = _solicitar(jefe, objetivo)

    assert respuesta.status_code == 400
    assert SolicitudEdicion.objects.count() == 1


def test_un_mes_cerrado_no_se_pide_editar(equipo):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    Periodo.objects.create(periodo=CONGELADO, estado=EstadoPeriodo.CERRADO)

    respuesta = _solicitar(jefe, objetivo)

    assert respuesta.status_code == 400
    assert 'cerrado' in str(respuesta.data)


# ── Aprobarla o rechazarla ─────────────────────────────────────────────────


def test_sin_el_permiso_no_se_aprueba_aunque_sea_people(app_performance, equipo, permiso_aprobar):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud = _solicitar(jefe, objetivo).json()['solicitudesEdicion'][0]
    people_sin_permiso = crear_usuario(
        'people2@supli.tech', app_performance, permisos=[MANAGE_ALL, VIEW_ALL]
    )

    assert _resolver(people_sin_permiso, solicitud['id'], 'aprobada').status_code == 403
    assert _resolver(jefe, solicitud['id'], 'aprobada').status_code == 403
    assert _fila(people_sin_permiso, objetivo)['puedeResolverEdicion'] is False
    assert SolicitudEdicion.objects.get().estado == EstadoSolicitudEdicion.PENDIENTE


def test_quien_tiene_el_permiso_ve_la_solicitud_y_la_aprueba(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud = _solicitar(jefe, objetivo).json()['solicitudesEdicion'][0]
    assert _fila(aprobadora, objetivo)['puedeResolverEdicion'] is True

    respuesta = _resolver(aprobadora, solicitud['id'], 'aprobada', 'Adelante')

    assert respuesta.status_code == 200, respuesta.data
    aprobada = respuesta.json()['solicitudesEdicion'][0]
    assert aprobada['estado'] == EstadoSolicitudEdicion.APROBADA
    assert aprobada['resueltaPorNombre'] == aprobadora.full_name
    assert aprobada['comentarioResolucion'] == 'Adelante'
    assert _fila(jefe, objetivo)['puedeEditarConPermiso'] is True
    # La edición es de quien la pidió, no de quien la aprobó.
    assert _fila(aprobadora, objetivo)['puedeEditarConPermiso'] is False


def test_el_administrador_aprueba_sin_que_le_den_el_permiso(app_performance, equipo):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud = _solicitar(jefe, objetivo).json()['solicitudesEdicion'][0]
    admin = crear_usuario('admin@supli.tech', app_performance)
    User.objects.filter(pk=admin.pk).update(kind=User.Kind.ADMIN)
    admin.refresh_from_db()

    assert _resolver(admin, solicitud['id'], 'aprobada').status_code == 200


def test_nadie_aprueba_lo_que_pidio_el_mismo(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    # People le define a cualquiera, así que también puede pedir editarlo.
    solicitud = _solicitar(aprobadora, objetivo).json()['solicitudesEdicion'][0]

    respuesta = _resolver(aprobadora, solicitud['id'], 'aprobada')

    assert respuesta.status_code == 403
    assert 'tuya' in str(respuesta.data)


def test_una_solicitud_respondida_no_se_vuelve_a_responder(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud_id = _pedida_y_aprobada(jefe, aprobadora, objetivo)

    respuesta = _resolver(aprobadora, solicitud_id, 'rechazada')

    assert respuesta.status_code == 400
    assert SolicitudEdicion.objects.get().estado == EstadoSolicitudEdicion.APROBADA


def test_rechazada_el_lider_lo_ve_y_puede_volver_a_pedirla(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud = _solicitar(jefe, objetivo).json()['solicitudesEdicion'][0]

    respuesta = _resolver(aprobadora, solicitud['id'], 'rechazada', 'Se revisa en enero')

    assert respuesta.status_code == 200, respuesta.data
    fila = _fila(jefe, objetivo)
    rechazada = fila['solicitudesEdicion'][0]
    assert rechazada['estado'] == EstadoSolicitudEdicion.RECHAZADA
    assert rechazada['estadoLabel'] == 'No aceptada'
    assert rechazada['comentarioResolucion'] == 'Se revisa en enero'
    assert fila['puedeEditarConPermiso'] is False
    assert _editar(jefe, objetivo).status_code == 400
    assert fila['puedeSolicitarEdicion'] is True
    assert _solicitar(jefe, objetivo).status_code == 201


# ── Editar con la edición aprobada ─────────────────────────────────────────


def test_aprobada_quien_la_pidio_edita_una_sola_vez_y_queda_el_antes_y_el_despues(
    equipo, aprobadora
):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe, objetivo='Cumplir los hitos del roadmap de diciembre')
    _pedida_y_aprobada(jefe, aprobadora, objetivo)

    respuesta = _editar(jefe, objetivo, peso='25', comentario='Se movió un hito a enero')

    assert respuesta.status_code == 200, respuesta.data
    objetivo.refresh_from_db()
    assert objetivo.objetivo == 'Cumplir los hitos del roadmap de enero'
    solicitud = SolicitudEdicion.objects.get()
    assert solicitud.estado == EstadoSolicitudEdicion.USADA
    assert solicitud.fecha_edicion is not None
    assert solicitud.antes == {
        'objetivo': 'Cumplir los hitos del roadmap de diciembre',
        'kpi': 'Portal en producción',
        'peso': '30',
        'fuente_datos': 'SUPLI Tech Hub',
    }
    assert solicitud.despues == {
        'objetivo': 'Cumplir los hitos del roadmap de enero',
        'kpi': 'Portal en producción',
        'peso': '25',
        'fuente_datos': 'SUPLI Tech Hub',
    }
    paso = HistorialObjetivo.objects.filter(objetivo=objetivo).last()
    assert paso.accion == AccionObjetivo.EDITADO
    assert paso.autor == jefe
    assert paso.comentario == 'Se movió un hito a enero'
    # No reabre la aceptación: el plazo para responder ya pasó.
    assert objetivo.estado_aceptacion == EstadoAceptacion.ACEPTADO
    # Una sola vez: después vuelve a estar congelado y se puede pedir de nuevo.
    assert _editar(jefe, objetivo, objetivo='Otra vez').status_code == 400
    fila = _fila(jefe, objetivo)
    assert fila['puedeEditarConPermiso'] is False
    assert fila['puedeSolicitarEdicion'] is True
    assert fila['solicitudesEdicion'][0]['despues']['fuenteDatos'] == 'SUPLI Tech Hub'


def test_sin_comentario_el_historial_dice_quien_la_aprobo(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    _pedida_y_aprobada(jefe, aprobadora, objetivo)

    assert _editar(jefe, objetivo).status_code == 200

    paso = HistorialObjetivo.objects.filter(objetivo=objetivo).last()
    assert paso.comentario == f'Con la edición que aprobó {aprobadora.full_name}.'


def test_guardar_sin_cambios_no_gasta_el_permiso(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    _pedida_y_aprobada(jefe, aprobadora, objetivo)

    respuesta = _editar(jefe, objetivo, objetivo=objetivo.objetivo, peso='30.00')

    assert respuesta.status_code == 200, respuesta.data
    assert SolicitudEdicion.objects.get().estado == EstadoSolicitudEdicion.APROBADA
    assert not HistorialObjetivo.objects.filter(accion=AccionObjetivo.EDITADO).exists()


def test_con_la_edicion_aprobada_no_se_cambia_la_persona_ni_el_mes(equipo, aprobadora):
    jefe, julian, daniel = equipo
    objetivo = _congelado(julian, jefe)
    _pedida_y_aprobada(jefe, aprobadora, objetivo)

    a_otra_persona = _editar(jefe, objetivo, colaborador=daniel.pk)
    a_otro_mes = _editar(jefe, objetivo, periodo=OCTUBRE.isoformat())

    assert a_otra_persona.status_code == 400
    assert a_otro_mes.status_code == 400
    objetivo.refresh_from_db()
    assert (objetivo.colaborador, objetivo.periodo) == (julian, CONGELADO)
    assert SolicitudEdicion.objects.get().estado == EstadoSolicitudEdicion.APROBADA


def test_solo_quien_la_pidio_usa_la_edicion_aprobada(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    _pedida_y_aprobada(jefe, aprobadora, objetivo)

    # People le define a cualquiera, pero la edición la aprobó para el jefe.
    assert _editar(aprobadora, objetivo).status_code == 400
    assert SolicitudEdicion.objects.get().estado == EstadoSolicitudEdicion.APROBADA


def test_la_edicion_aprobada_respeta_la_ponderacion(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe, peso='30')
    _congelado(julian, jefe, peso='70', objetivo='Otro objetivo')
    _pedida_y_aprobada(jefe, aprobadora, objetivo)

    respuesta = _editar(jefe, objetivo, peso='40')

    assert respuesta.status_code == 400
    assert Objetivo.objects.get(pk=objetivo.pk).peso == 30
    assert SolicitudEdicion.objects.get().estado == EstadoSolicitudEdicion.APROBADA


# ── Dónde se entera cada quien ─────────────────────────────────────────────


def _pendiente_de_la_campana(usuario, clave):
    respuesta = cliente_de(usuario).get('/api/auth/me/dia')
    assert respuesta.status_code == 200, respuesta.data
    return next((p for p in respuesta.json()['pendientes'] if p['clave'] == clave), None)


def test_la_campana_avisa_a_quien_aprueba_y_a_quien_le_aprobaron(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud = _solicitar(jefe, objetivo).json()['solicitudesEdicion'][0]

    por_aprobar = _pendiente_de_la_campana(aprobadora, 'ediciones-por-aprobar')
    assert por_aprobar['cantidad'] == 1
    assert por_aprobar['ruta'] == '/inicio/performance/objetivos/equipo'
    assert _pendiente_de_la_campana(jefe, 'ediciones-por-aprobar') is None

    _resolver(aprobadora, solicitud['id'], 'aprobada')

    assert _pendiente_de_la_campana(aprobadora, 'ediciones-por-aprobar') is None
    assert _pendiente_de_la_campana(jefe, 'ediciones-aprobadas')['cantidad'] == 1
    _editar(jefe, objetivo)
    assert _pendiente_de_la_campana(jefe, 'ediciones-aprobadas') is None


def test_el_listado_trae_lo_que_le_toca_a_cada_quien(equipo, aprobadora):
    jefe, julian, _daniel = equipo
    objetivo = _congelado(julian, jefe)
    solicitud = _solicitar(jefe, objetivo, 'Cambió el alcance').json()['solicitudesEdicion'][0]

    def listado(usuario):
        respuesta = cliente_de(usuario).get(f'{RUTA}/solicitudes-edicion')
        assert respuesta.status_code == 200, respuesta.data
        return respuesta.json()

    para_aprobar = listado(aprobadora)['porAprobar']
    assert [s['id'] for s in para_aprobar] == [solicitud['id']]
    assert para_aprobar[0]['colaboradorNombre'] == julian.full_name
    assert para_aprobar[0]['solicitadoPorNombre'] == jefe.full_name
    assert para_aprobar[0]['periodo'] == CONGELADO.isoformat()
    assert listado(jefe)['porAprobar'] == []
    assert [s['estado'] for s in listado(jefe)['mias']] == ['pendiente']

    _resolver(aprobadora, solicitud['id'], 'rechazada', 'No por ahora')
    assert [s['estado'] for s in listado(jefe)['mias']] == ['rechazada']

    # Si la vuelve a pedir, cuenta la nueva: la no aceptada deja de mostrarse.
    _solicitar(jefe, objetivo)
    assert [s['estado'] for s in listado(jefe)['mias']] == ['pendiente']


def test_las_capacidades_dicen_quien_aprueba_ediciones(equipo, aprobadora):
    jefe, _julian, _daniel = equipo

    def capacidades(usuario):
        return cliente_de(usuario).get(f'{RUTA}/opciones').json()['capacidades']

    assert capacidades(aprobadora)['puedeAprobarEdiciones'] is True
    assert capacidades(jefe)['puedeAprobarEdiciones'] is False
