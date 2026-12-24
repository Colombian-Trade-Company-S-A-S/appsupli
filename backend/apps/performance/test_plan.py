"""
Pruebas del plan del objetivo: focos, reprogramación, cierre, peticiones de
apoyo con su escalamiento, el tablero del líder y los avisos de la campana.

Los objetivos son del mes entrante (`OCTUBRE` en `tests.py`): así las fechas de
los focos caen siempre dentro de un mes válido, sin depender del calendario.
"""
from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.accounts.mi_dia import mi_dia
from apps.accounts.models import Area, Permission
from apps.performance.models import (
    AccionPlan,
    ComentarioPlan,
    EstadoAceptacion,
    EstadoApoyo,
    EstadoFoco,
    FocoPlan,
    HistorialPlan,
    PeticionApoyo,
    PlanObjetivo,
)
from apps.performance.periodos import mes_siguiente
from apps.performance.plan import escalar_apoyos, plazo_respuesta_apoyo
from apps.performance.tests import OCTUBRE, RUTA, cliente_de, crear_usuario, objetivo_de

pytestmark = pytest.mark.django_db

PLAN = 'performance:plan:usar'
VIEW_ALL = 'performance:objetivos:view_all'
NOVIEMBRE = mes_siguiente(OCTUBRE)

DESCRIPCION = 'Cerrar 3 activaciones en PDV con inventario confirmado'


@pytest.fixture
def permiso_plan(app_performance):
    return Permission.objects.create(code=PLAN, name='Usar el plan', application=app_performance)


@pytest.fixture
def piloto(app_performance, permiso_plan):
    """Directora → jefe → dos personas, todos con el plan habilitado salvo Daniel."""
    directora = crear_usuario('directora@supli.tech', app_performance, permisos=[PLAN])
    jefe = crear_usuario('jefe@supli.tech', app_performance, permisos=[PLAN], jefe=directora)
    julian = crear_usuario('julian@supli.tech', app_performance, permisos=[PLAN], jefe=jefe)
    daniel = crear_usuario('daniel@supli.tech', app_performance, jefe=jefe)
    return directora, jefe, julian, daniel


@pytest.fixture
def area():
    return Area.objects.create(name='Logística')


def _aceptado(colaborador, jefe, peso='50', periodo=OCTUBRE, **extra):
    return objetivo_de(
        colaborador,
        jefe,
        peso,
        periodo=periodo,
        estado_aceptacion=EstadoAceptacion.ACEPTADO,
        **extra,
    )


def _errores(respuesta) -> dict:
    """Los errores por campo de una respuesta 400 (el formato del manejador del proyecto)."""
    assert respuesta.status_code == 400, respuesta.data
    return respuesta.data.get('errors') or {}


def _plan(usuario, objetivo):
    return cliente_de(usuario).get(f'{RUTA}/objetivos/{objetivo.pk}/plan')


def _foco(usuario, objetivo, **cambios):
    datos = {
        'descripcion': DESCRIPCION,
        'responsable': objetivo.colaborador_id,
        'fecha': OCTUBRE.replace(day=10).isoformat(),
        **cambios,
    }
    return cliente_de(usuario).post(
        f'{RUTA}/objetivos/{objetivo.pk}/plan/focos', datos, format='json'
    )


def _editar_foco(usuario, foco_id, **cambios):
    return cliente_de(usuario).patch(f'{RUTA}/planes/focos/{foco_id}', cambios, format='json')


def _cerrar(usuario, objetivo, **cambios):
    datos = {
        'funciono': 'Las activaciones con inventario confirmado',
        'ajustes': 'Confirmar el inventario dos días antes',
        **cambios,
    }
    return cliente_de(usuario).post(
        f'{RUTA}/objetivos/{objetivo.pk}/plan/cerrar', datos, format='json'
    )


# ── Quién lo tiene y quién lo edita ────────────────────────────────────────


def test_sin_el_permiso_el_objetivo_no_lleva_plan(piloto):
    _directora, jefe, _julian, daniel = piloto
    objetivo = _aceptado(daniel, jefe)

    fila = cliente_de(daniel).get(f'{RUTA}/mis-objetivos').json()[0]
    assert fila['plan'] is None
    datos = _plan(daniel, objetivo).json()
    assert datos['disponible'] is False
    assert 'no está habilitado' in datos['motivoNoDisponible']
    assert _foco(daniel, objetivo).status_code == 400


def test_el_dueno_registra_su_plan_y_el_lider_no(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)

    assert _foco(jefe, objetivo).status_code == 403
    respuesta = _foco(julian, objetivo)
    assert respuesta.status_code == 200, respuesta.data
    datos = respuesta.json()
    assert datos['estado'] == 'registrado'
    assert datos['focos'][0]['fechaOriginal'] == OCTUBRE.replace(day=10).isoformat()
    assert datos['historial'][0]['accion'] == AccionPlan.FOCO_AGREGADO
    # La fila del objetivo trae el resumen.
    fila = cliente_de(julian).get(f'{RUTA}/mis-objetivos').json()[0]
    assert fila['plan']['estado'] == 'registrado'
    assert fila['plan']['focos'] == 1


def test_el_plan_es_solo_para_objetivos_aceptados(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = objetivo_de(julian, jefe, '50', estado_aceptacion=EstadoAceptacion.PENDIENTE)
    respuesta = _foco(julian, objetivo)
    assert respuesta.status_code == 400
    assert 'aceptado' in str(respuesta.data)


def test_el_foco_pide_descripcion_fecha_del_mes_y_alguien_del_equipo(app_performance, piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    ajeno = crear_usuario('ajeno@supli.tech', app_performance)

    assert 'descripcion' in _errores(_foco(julian, objetivo, descripcion='Mejorar ventas'))
    fuera = _foco(julian, objetivo, fecha=NOVIEMBRE.replace(day=2).isoformat())
    assert 'fecha' in _errores(fuera)
    assert 'responsable' in _errores(_foco(julian, objetivo, responsable=ajeno.pk))
    # Su jefe y sus compañeros sí pueden ser responsables.
    assert _foco(julian, objetivo, responsable=jefe.pk).status_code == 200


def test_un_plan_tiene_maximo_cinco_focos(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    for _ in range(5):
        assert _foco(julian, objetivo).status_code == 200
    respuesta = _foco(julian, objetivo)
    assert respuesta.status_code == 400
    assert 'máximo 5' in str(respuesta.data)


# ── Estados, reprogramación y cierre ──────────────────────────────────────


def test_ejecutado_cuando_todos_los_focos_estan_completados(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    _foco(julian, objetivo)
    _foco(julian, objetivo)
    uno, dos = FocoPlan.objects.order_by('id')

    _editar_foco(julian, uno.pk, estado=EstadoFoco.COMPLETADO)
    respuesta = _editar_foco(julian, dos.pk, estado=EstadoFoco.EN_CURSO)
    assert respuesta.json()['estado'] == 'registrado'
    respuesta = _editar_foco(julian, dos.pk, estado=EstadoFoco.COMPLETADO)
    assert respuesta.json()['estado'] == 'ejecutado'
    pasos = HistorialPlan.objects.filter(accion=AccionPlan.FOCO_ESTADO)
    assert pasos.count() == 3


def test_no_realizado_pide_motivo(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    foco = FocoPlan.objects.get(pk=_foco(julian, objetivo).json()['focos'][0]['id'])

    sin_motivo = _editar_foco(julian, foco.pk, estado='no_realizado')
    assert 'motivo_no_realizado' in _errores(sin_motivo)
    respuesta = _editar_foco(
        julian, foco.pk, estado='no_realizado', motivo_no_realizado='El cliente canceló la feria'
    )
    assert respuesta.status_code == 200
    assert respuesta.json()['focos'][0]['motivoNoRealizado'] == 'El cliente canceló la feria'


def test_la_fecha_se_cambia_reprogramando_y_conserva_la_original(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    foco_id = _foco(julian, objetivo).json()['focos'][0]['id']

    nueva = OCTUBRE.replace(day=20).isoformat()
    assert 'fecha' in _errores(_editar_foco(julian, foco_id, fecha=nueva))
    cliente = cliente_de(julian)
    ruta = f'{RUTA}/planes/focos/{foco_id}/reprogramar'
    corto = cliente.post(ruta, {'fecha': nueva, 'motivo': 'corto'}, format='json')
    assert 'motivo' in _errores(corto)
    respuesta = cliente.post(
        ruta, {'fecha': nueva, 'motivo': 'El proveedor movió la entrega'}, format='json'
    )
    assert respuesta.status_code == 200, respuesta.data
    foco = respuesta.json()['focos'][0]
    assert foco['fecha'] == nueva
    assert foco['fechaOriginal'] == OCTUBRE.replace(day=10).isoformat()
    assert foco['reprogramaciones'][0]['motivo'] == 'El proveedor movió la entrega'


def test_reprogramado_al_mes_siguiente_pasa_al_plan_de_ese_mes(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    siguiente = _aceptado(julian, jefe, periodo=NOVIEMBRE)
    _foco(julian, objetivo)
    foco_id = _foco(julian, objetivo).json()['focos'][1]['id']
    ruta = f'{RUTA}/planes/focos/{foco_id}/reprogramar'
    datos = {'fecha': NOVIEMBRE.replace(day=4).isoformat(), 'motivo': 'Se movió la feria'}

    # Sin decir a qué objetivo del mes siguiente, no pasa.
    sin_destino = cliente_de(julian).post(ruta, datos, format='json')
    assert 'objetivo_destino' in _errores(sin_destino)
    respuesta = cliente_de(julian).post(
        ruta, {**datos, 'objetivo_destino': siguiente.pk}, format='json'
    )
    assert respuesta.status_code == 200, respuesta.data
    assert len(respuesta.json()['focos']) == 1
    destino = _plan(julian, siguiente).json()
    assert destino['focos'][0]['fechaOriginal'] == OCTUBRE.replace(day=10).isoformat()
    assert destino['focos'][0]['reprogramaciones'][0]['desde']
    assert destino['historial'][0]['accion'] == AccionPlan.FOCO_RECIBIDO


def test_cerrar_pide_focos_terminados_y_lo_que_funciono(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    foco_id = _foco(julian, objetivo).json()['focos'][0]['id']

    assert 'Completado' in str(_cerrar(julian, objetivo).data)
    _editar_foco(julian, foco_id, estado=EstadoFoco.COMPLETADO)
    assert 'funciono' in _errores(_cerrar(julian, objetivo, funciono='Bien'))
    respuesta = _cerrar(julian, objetivo)
    assert respuesta.status_code == 200, respuesta.data
    assert respuesta.json()['estado'] == 'cerrado'
    # Cerrado ya no se edita.
    assert _foco(julian, objetivo).status_code == 400


def test_solo_el_lider_reabre_y_con_motivo(piloto):
    directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    foco_id = _foco(julian, objetivo).json()['focos'][0]['id']
    _editar_foco(julian, foco_id, estado=EstadoFoco.COMPLETADO)
    _cerrar(julian, objetivo)
    ruta = f'{RUTA}/objetivos/{objetivo.pk}/plan/reabrir'
    motivo = {'motivo': 'Falta un foco de cobertura'}

    assert cliente_de(julian).post(ruta, motivo, format='json').status_code == 403
    assert cliente_de(directora).post(ruta, motivo, format='json').status_code == 403
    assert 'motivo' in _errores(cliente_de(jefe).post(ruta, {'motivo': 'no'}, format='json'))
    respuesta = cliente_de(jefe).post(ruta, motivo, format='json')
    assert respuesta.status_code == 200
    assert respuesta.json()['estado'] == 'ejecutado'


def test_copia_los_focos_del_mes_anterior_sin_fecha(piloto):
    _directora, jefe, julian, _daniel = piloto
    anterior = _aceptado(julian, jefe)
    _foco(julian, anterior)
    nuevo = _aceptado(julian, jefe, periodo=NOVIEMBRE)

    para_copiar = _plan(julian, nuevo).json()['paraCopiar']
    assert para_copiar[0]['objetivo'] == anterior.pk
    respuesta = cliente_de(julian).post(
        f'{RUTA}/objetivos/{nuevo.pk}/plan/copiar', {'desde': anterior.pk}, format='json'
    )
    assert respuesta.status_code == 200, respuesta.data
    foco = respuesta.json()['focos'][0]
    assert foco['estado'] == EstadoFoco.NO_INICIADO
    assert foco['fecha'] is None
    # La primera fecha de un foco copiado no es una reprogramación.
    respuesta = _editar_foco(julian, foco['id'], fecha=NOVIEMBRE.replace(day=6).isoformat())
    assert respuesta.status_code == 200, respuesta.data
    assert respuesta.json()['focos'][0]['reprogramaciones'] == []


# ── El líder: lo ve, lo comenta y lo revisa en su tablero ─────────────────


def test_lo_ven_el_dueno_y_sus_lideres_hacia_arriba(app_performance, piloto):
    directora, jefe, julian, daniel = piloto
    objetivo = _aceptado(julian, jefe)
    _foco(julian, objetivo)
    otro = crear_usuario('otro@supli.tech', app_performance)

    assert _plan(directora, objetivo).status_code == 200
    assert _plan(jefe, objetivo).status_code == 200
    assert _plan(daniel, objetivo).status_code == 404
    assert _plan(otro, objetivo).status_code == 404


def test_el_lider_comenta_el_plan_y_un_foco(piloto):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    foco_id = _foco(julian, objetivo).json()['focos'][0]['id']
    ruta = f'{RUTA}/objetivos/{objetivo.pk}/plan/comentarios'

    cliente_de(jefe).post(ruta, {'texto': 'Bien planteado'}, format='json')
    respuesta = cliente_de(jefe).post(
        ruta, {'texto': 'Confirma el inventario', 'foco': foco_id}, format='json'
    )
    datos = respuesta.json()
    assert datos['comentarios'][0]['texto'] == 'Bien planteado'
    assert datos['focos'][0]['comentarios'][0]['autorNombre'] == jefe.full_name
    assert ComentarioPlan.objects.count() == 2


def test_el_tablero_muestra_el_equipo_hacia_abajo(piloto):
    directora, jefe, julian, daniel = piloto
    _foco(julian, _aceptado(julian, jefe))
    _aceptado(julian, jefe, peso='30')
    _aceptado(daniel, jefe)

    datos = cliente_de(directora).get(f'{RUTA}/planes/equipo', {'periodo': OCTUBRE}).json()
    # Daniel no tiene el plan habilitado: no cuenta, pero se avisa.
    assert {f['colaborador'] for f in datos['filas']} == {julian.pk}
    assert datos['sinHabilitar'] == 1
    assert datos['totales']['objetivos'] == 2
    assert datos['totales']['sinPlan'] == 1
    assert cliente_de(julian).get(f'{RUTA}/planes/equipo').status_code == 403


# ── Peticiones de apoyo ────────────────────────────────────────────────────


def _pedir(usuario, objetivo, area, **cambios):
    datos = {
        'area': area.pk,
        'necesito': 'Confirmar inventario en las bodegas de Cali',
        'fecha_limite': (timezone.localdate() + timedelta(days=5)).isoformat(),
        **cambios,
    }
    return cliente_de(usuario).post(
        f'{RUTA}/objetivos/{objetivo.pk}/plan/apoyos', datos, format='json'
    )


def test_la_peticion_la_recibe_el_lider_y_la_resuelve(piloto, area):
    _directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    _foco(julian, objetivo)

    respuesta = _pedir(julian, objetivo, area)
    assert respuesta.status_code == 200, respuesta.data
    apoyo = PeticionApoyo.objects.get()
    assert apoyo.destinatario == jefe
    bandeja = cliente_de(jefe).get(f'{RUTA}/planes/apoyos').json()
    assert [a['id'] for a in bandeja['porAtender']] == [apoyo.pk]

    ruta = f'{RUTA}/planes/apoyos/{apoyo.pk}/atender'
    assert cliente_de(julian).post(ruta, {'estado': 'resuelto'}, format='json').status_code == 403
    assert cliente_de(jefe).post(ruta, {'estado': 'en_revision'}, format='json').status_code == 200
    sin_respuesta = cliente_de(jefe).post(ruta, {'estado': 'resuelto'}, format='json')
    assert 'respuesta' in _errores(sin_respuesta)
    respuesta = cliente_de(jefe).post(
        ruta,
        {'estado': 'resuelto', 'respuesta': 'Logística confirmó las tres bodegas'},
        format='json',
    )
    assert respuesta.status_code == 200
    apoyo.refresh_from_db()
    assert apoyo.estado == EstadoApoyo.RESUELTO
    assert apoyo.atendido_por == jefe


def test_sin_atender_en_dos_dias_habiles_escala_al_jefe_del_lider(piloto, area):
    directora, jefe, julian, _daniel = piloto
    objetivo = _aceptado(julian, jefe)
    _foco(julian, objetivo)
    _pedir(julian, objetivo, area)
    apoyo = PeticionApoyo.objects.get()
    lunes = timezone.make_aware(timezone.datetime(2026, 12, 14, 9))
    PeticionApoyo.objects.filter(pk=apoyo.pk).update(created_at=lunes)
    apoyo.refresh_from_db()
    assert plazo_respuesta_apoyo(apoyo) == date(2026, 12, 16)

    assert escalar_apoyos(date(2026, 12, 16)) == []
    escaladas = escalar_apoyos(date(2026, 12, 17))
    assert [a.pk for a, _plazo in escaladas] == [apoyo.pk]
    apoyo.refresh_from_db()
    assert apoyo.escalado_a == directora
    assert HistorialPlan.objects.filter(accion=AccionPlan.APOYO_ESCALADO, autor=None).exists()
    # Ya escalada, no se vuelve a escalar; y la directora la puede atender.
    assert escalar_apoyos(date(2026, 12, 18)) == []
    bandeja = cliente_de(directora).get(f'{RUTA}/planes/apoyos').json()
    assert bandeja['porAtender'][0]['puedeAtender'] is True


# ── Asesores y promotores ──────────────────────────────────────────────────


def test_el_plan_del_asesor_lo_registra_su_jefe_y_lo_reabre_el_tmm(punto_de_venta, permiso_plan):
    tmm, lider, asesor, _promotora = punto_de_venta
    asesor.extra_permissions.add(permiso_plan)
    objetivo = _aceptado(asesor, lider)

    assert _foco(asesor, objetivo).status_code == 403
    foco_id = _foco(lider, objetivo).json()['focos'][0]['id']
    _editar_foco(lider, foco_id, estado=EstadoFoco.COMPLETADO)
    assert _cerrar(lider, objetivo).status_code == 200
    ruta = f'{RUTA}/objetivos/{objetivo.pk}/plan/reabrir'
    motivo = {'motivo': 'Revisar la cobertura del punto'}
    assert cliente_de(lider).post(ruta, motivo, format='json').status_code == 403
    assert cliente_de(tmm).post(ruta, motivo, format='json').status_code == 200


# ── La campana ─────────────────────────────────────────────────────────────


def _claves(usuario) -> dict:
    return {p['clave']: p for p in mi_dia(usuario)['pendientes']}


def test_la_campana_pide_registrar_el_plan_y_atender_apoyos(piloto, area):
    _directora, jefe, julian, _daniel = piloto
    hoy = timezone.localdate()
    este_mes = hoy.replace(day=1)
    objetivo = _aceptado(julian, jefe, periodo=este_mes)

    aviso = _claves(julian)['planes-por-registrar']
    assert aviso['cantidad'] == 1
    assert aviso['vence'] == este_mes.replace(day=3)

    plan = PlanObjetivo.objects.create(objetivo=objetivo)
    FocoPlan.objects.create(plan=plan, descripcion=DESCRIPCION, fecha=hoy, responsable=julian)
    PeticionApoyo.objects.create(
        plan=plan,
        solicitado_por=julian,
        area=area,
        necesito='Confirmar inventario en las bodegas',
        fecha_limite=hoy,
        destinatario=jefe,
    )
    assert 'planes-por-registrar' not in _claves(julian)
    assert _claves(jefe)['apoyos-por-atender']['cantidad'] == 1


def test_la_pestana_de_planes_sale_al_lider_con_alguien_en_el_piloto(app_performance, piloto):
    directora, jefe, julian, _daniel = piloto
    otro_lider = crear_usuario('otro-lider@supli.tech', app_performance)
    crear_usuario('su-equipo@supli.tech', app_performance, jefe=otro_lider)

    def ve(usuario):
        return cliente_de(usuario).get(f'{RUTA}/opciones').json()['capacidades']['vePlanes']

    assert ve(directora) is True  # Julian, dos niveles abajo, está en el piloto.
    assert ve(jefe) is True
    assert ve(otro_lider) is False
    assert ve(julian) is False
    fila = cliente_de(jefe).get(f'{RUTA}/objetivos', {'colaborador': julian.pk}).json()
    assert fila == []
    _aceptado(julian, jefe)
    fila = cliente_de(jefe).get(f'{RUTA}/objetivos', {'colaborador': julian.pk}).json()[0]
    assert fila['plan']['esEditor'] is False
    assert cliente_de(julian).get(f'{RUTA}/mis-objetivos').json()[0]['plan']['esEditor'] is True
