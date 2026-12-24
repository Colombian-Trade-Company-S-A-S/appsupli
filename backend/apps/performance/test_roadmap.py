"""
Pruebas del roadmap: quién ve y quién edita, la jerarquía de grandes objetivos,
la publicación, el avance del dueño, la reprogramación con su cascada, la
cancelación, el semáforo de hitos y los avisos de la campana.

Las fechas se cuentan desde hoy, para que el semáforo no dependa del calendario.
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.accounts.mi_dia import mi_dia
from apps.accounts.models import Area, Permission
from apps.performance.api_permissions import capacidades
from apps.performance.models import (
    AccionRoadmap,
    EstadoGranObjetivo,
    EstadoHito,
    GranObjetivo,
    HistorialRoadmap,
    Hito,
    ReprogramacionHito,
)
from apps.performance.tests import RUTA, cliente_de, crear_usuario

pytestmark = pytest.mark.django_db

VER = 'performance:roadmap:ver'
GESTIONAR = 'performance:roadmap:gestionar'
ADMINISTRAR = 'performance:roadmap:administrar'

EVIDENCIA = 'https://supli.sharepoint.com/acta-del-piloto'


def _hoy():
    return timezone.localdate()


def _dia(dias: int) -> str:
    return (_hoy() + timedelta(days=dias)).isoformat()


@pytest.fixture
def permisos_roadmap(app_performance):
    for codigo in (VER, GESTIONAR, ADMINISTRAR):
        Permission.objects.create(code=codigo, name=codigo, application=app_performance)


@pytest.fixture
def area():
    return Area.objects.create(name='Tech')


@pytest.fixture
def org(app_performance, permisos_roadmap):
    """
    People administra; la directora y el líder gestionan; Andrea es del equipo
    del líder y solo ve; otro líder gestiona lo suyo; Daniel no tiene nada.
    """
    people = crear_usuario('people@supli.tech', app_performance, permisos=[ADMINISTRAR])
    directora = crear_usuario('directora@supli.tech', app_performance, permisos=[GESTIONAR])
    lider = crear_usuario('lider@supli.tech', app_performance, permisos=[GESTIONAR], jefe=directora)
    andrea = crear_usuario('andrea@supli.tech', app_performance, permisos=[VER], jefe=lider)
    otro = crear_usuario('otro@supli.tech', app_performance, permisos=[GESTIONAR])
    daniel = crear_usuario('daniel@supli.tech', app_performance)
    return {
        'people': people,
        'directora': directora,
        'lider': lider,
        'andrea': andrea,
        'otro': otro,
        'daniel': daniel,
    }


def _errores(respuesta) -> dict:
    assert respuesta.status_code == 400, respuesta.data
    return respuesta.data.get('errors') or {}


def _crear_objetivo(usuario, del_area, **cambios):
    datos = {
        'nombre': 'Supli OS: operación digital en cuatro países',
        'horizonte': 'largo',
        'area': del_area.pk,
        **cambios,
    }
    return cliente_de(usuario).post(f'{RUTA}/roadmap/objetivos', datos, format='json')


def _crear_hito(usuario, objetivo_id, dueno, dias=30, **cambios):
    datos = {
        'nombre': 'Piloto de objetivos con cinco personas',
        'tipo': 'hito',
        'dueno': dueno.pk,
        'fecha': _dia(dias),
        **cambios,
    }
    return cliente_de(usuario).post(
        f'{RUTA}/roadmap/objetivos/{objetivo_id}/hitos', datos, format='json'
    )


def _publicado(usuario, area, dueno, dias=30):
    """Un gran objetivo publicado con un hito. Devuelve (id del objetivo, id del hito)."""
    objetivo = _crear_objetivo(usuario, area).data['id']
    hito = _crear_hito(usuario, objetivo, dueno, dias).data['id']
    respuesta = cliente_de(usuario).post(f'{RUTA}/roadmap/objetivos/{objetivo}/publicar')
    assert respuesta.status_code == 200, respuesta.data
    return objetivo, hito


def _roadmap(usuario):
    return cliente_de(usuario).get(f'{RUTA}/roadmap')


def _hitos(respuesta) -> dict[int, dict]:
    return {h['id']: h for o in respuesta.data['objetivos'] for h in o['hitos']}


# ── Quién entra y quién ve ─────────────────────────────────────────────────


def test_sin_permiso_ni_hitos_no_se_entra(org):
    assert _roadmap(org['daniel']).status_code == 403
    assert cliente_de(org['daniel']).get(f'{RUTA}/roadmap/opciones').status_code == 403
    assert capacidades(org['daniel'])['ve_roadmap'] is False
    assert capacidades(org['andrea'])['ve_roadmap'] is True


def test_el_borrador_solo_lo_ve_quien_lo_edita(org, area):
    objetivo = _crear_objetivo(org['lider'], area)
    assert objetivo.status_code == 201, objetivo.data
    assert objetivo.data['estado'] == EstadoGranObjetivo.BORRADOR
    assert objetivo.data['lider'] == org['lider'].pk

    def ve(usuario):
        return [o['id'] for o in _roadmap(usuario).data['objetivos']]

    assert ve(org['lider']) == [objetivo.data['id']]
    # Su jefa la ve porque lo puede editar; People, porque administra.
    assert ve(org['directora']) == [objetivo.data['id']]
    assert ve(org['people']) == [objetivo.data['id']]
    # Quien solo ve, y el líder de otra área, todavía no.
    assert ve(org['andrea']) == []
    assert ve(org['otro']) == []


def test_publicado_lo_ve_todo_el_que_tiene_el_roadmap(org, area):
    objetivo = _crear_objetivo(org['lider'], area).data['id']
    publicar = cliente_de(org['lider']).post(f'{RUTA}/roadmap/objetivos/{objetivo}/publicar')
    assert 'al menos un hito' in _errores(publicar)['objetivo'][0]

    _crear_hito(org['lider'], objetivo, org['andrea'])
    publicar = cliente_de(org['lider']).post(f'{RUTA}/roadmap/objetivos/{objetivo}/publicar')
    assert publicar.status_code == 200, publicar.data
    assert publicar.data['estado'] == EstadoGranObjetivo.PUBLICADO

    for usuario in (org['andrea'], org['otro']):
        objetivos = _roadmap(usuario).data['objetivos']
        assert [o['id'] for o in objetivos] == [objetivo]
    # El otro líder lo ve, pero no lo edita.
    assert _roadmap(org['otro']).data['objetivos'][0]['puede_editar'] is False


def test_ser_dueno_de_un_hito_publicado_da_acceso(org, area):
    assert capacidades(org['daniel'])['ve_roadmap'] is False
    _publicado(org['lider'], area, org['daniel'])
    daniel = org['daniel'].__class__.objects.get(pk=org['daniel'].pk)
    assert capacidades(daniel)['ve_roadmap'] is True
    hitos = _hitos(_roadmap(daniel))
    (hito,) = hitos.values()
    assert hito['es_dueno'] and hito['puede_actualizar'] and not hito['puede_editar']


# ── Grandes objetivos ──────────────────────────────────────────────────────


def test_el_de_corto_plazo_aporta_a_uno_de_mediano_o_largo(org, area):
    lider = org['lider']
    sin_padre = _crear_objetivo(
        lider, area, nombre='Plan del objetivo en producción', horizonte='corto'
    )
    assert 'mediano o largo' in _errores(sin_padre)['aporta_a'][0]

    largo = _crear_objetivo(lider, area).data['id']
    corto = _crear_objetivo(
        lider, area, nombre='Plan del objetivo en producción', horizonte='corto', aporta_a=largo
    )
    assert corto.status_code == 201, corto.data
    assert corto.data['aporta_a_nombre'].startswith('Supli OS')

    # Un mediano no aporta a un corto, y uno de largo no aporta a nadie.
    mediano = _crear_objetivo(
        lider, area, nombre='Gestión del desempeño', horizonte='mediano', aporta_a=corto.data['id']
    )
    assert 'largo plazo' in _errores(mediano)['aporta_a'][0]
    otro_largo = _crear_objetivo(lider, area, nombre='Otro de largo plazo', aporta_a=largo)
    assert 'no aporta a otro' in _errores(otro_largo)['aporta_a'][0]

    # Si alguien aporta a este, no puede volverse de corto plazo.
    cambio = cliente_de(lider).patch(
        f'{RUTA}/roadmap/objetivos/{largo}', {'horizonte': 'corto'}, format='json'
    )
    assert 'horizonte' in _errores(cambio) or 'aporta_a' in _errores(cambio)


def test_pide_la_direccion_o_el_area(org, area):
    sin_nada = _crear_objetivo(org['lider'], area, area=None)
    assert 'dirección o el área' in _errores(sin_nada)['direccion'][0]
    inventada = _crear_objetivo(org['lider'], area, area=None, direccion='Dirección Lunar')
    assert 'organigrama' in _errores(inventada)['direccion'][0]

    org['andrea'].direccion = 'Dirección Comercial'
    org['andrea'].save(update_fields=['direccion'])
    conocida = _crear_objetivo(org['lider'], area, area=None, direccion='Dirección Comercial')
    assert conocida.status_code == 201, conocida.data


def test_el_lider_edita_lo_suyo_y_lo_de_su_equipo_no_lo_de_otro(org, area):
    objetivo = _crear_objetivo(org['lider'], area).data['id']
    ruta = f'{RUTA}/roadmap/objetivos/{objetivo}'
    cambio = {'nombre': 'Supli OS en Colombia, México, Perú y EE. UU.'}

    assert cliente_de(org['otro']).patch(ruta, cambio, format='json').status_code == 404
    assert cliente_de(org['andrea']).patch(ruta, cambio, format='json').status_code == 404
    assert cliente_de(org['directora']).patch(ruta, cambio, format='json').status_code == 200
    assert cliente_de(org['people']).patch(ruta, cambio, format='json').status_code == 200
    assert HistorialRoadmap.objects.filter(
        objetivo_id=objetivo, accion=AccionRoadmap.OBJETIVO_EDITADO
    ).exists()

    # El líder solo se pone a él o a su equipo como líder; People, a cualquiera.
    ajeno = cliente_de(org['lider']).patch(ruta, {'lider': org['otro'].pk}, format='json')
    assert 'lider' in _errores(ajeno)
    assert (
        cliente_de(org['people']).patch(ruta, {'lider': org['otro'].pk}, format='json').status_code
        == 200
    )


def test_publicado_no_se_borra(org, area):
    borrador = _crear_objetivo(org['lider'], area).data['id']
    assert (
        cliente_de(org['lider']).delete(f'{RUTA}/roadmap/objetivos/{borrador}').status_code == 204
    )

    objetivo, _ = _publicado(org['lider'], area, org['andrea'])
    borrar = cliente_de(org['lider']).delete(f'{RUTA}/roadmap/objetivos/{objetivo}')
    assert 'no se borra' in _errores(borrar)['objetivo'][0]


# ── Hitos: avance del dueño ────────────────────────────────────────────────


def test_el_dueno_actualiza_el_avance_y_completar_pide_evidencia(org, area):
    _, hito = _publicado(org['lider'], area, org['andrea'])
    ruta = f'{RUTA}/roadmap/hitos/{hito}'
    andrea = cliente_de(org['andrea'])

    avance = andrea.post(f'{ruta}/avance', {'estado': 'en_curso', 'avance': 40}, format='json')
    assert avance.status_code == 200, avance.data
    assert avance.data['avance'] == 40

    sin_evidencia = andrea.post(f'{ruta}/avance', {'estado': 'completado'}, format='json')
    assert 'evidencia' in _errores(sin_evidencia)
    mal_enlace = andrea.post(
        f'{ruta}/avance', {'estado': 'completado', 'evidencia': 'acta.pdf'}, format='json'
    )
    assert 'https://' in _errores(mal_enlace)['evidencia'][0]

    completo = andrea.post(
        f'{ruta}/avance',
        {
            'estado': 'completado',
            'avance': 70,
            'evidencia': EVIDENCIA,
            'comentario': 'Acta firmada',
        },
        format='json',
    )
    assert completo.status_code == 200, completo.data
    assert completo.data['avance'] == 100
    assert completo.data['semaforo'] == 'morado'
    assert completo.data['comentarios'][0]['texto'] == 'Acta firmada'

    # El dueño no edita, no reprograma ni cancela: eso es del líder.
    assert andrea.patch(ruta, {'nombre': 'Otro nombre de hito'}, format='json').status_code == 403
    assert (
        andrea.post(
            f'{ruta}/reprogramar', {'fecha': _dia(60), 'motivo': 'x' * 12}, format='json'
        ).status_code
        == 403
    )


def test_sin_avance_no_esta_en_curso_y_quien_solo_ve_no_actualiza(org, area):
    _, hito = _publicado(org['lider'], area, org['andrea'])
    ruta = f'{RUTA}/roadmap/hitos/{hito}/avance'
    contradiccion = cliente_de(org['andrea']).post(
        ruta, {'estado': 'no_iniciado', 'avance': 30}, format='json'
    )
    assert 'en curso' in _errores(contradiccion)['estado'][0]
    ajeno = cliente_de(org['otro']).post(ruta, {'estado': 'en_curso', 'avance': 10}, format='json')
    assert ajeno.status_code == 403


# ── Reprogramar y la cascada ───────────────────────────────────────────────


def test_reprogramar_pide_motivo_y_conserva_la_fecha_original(org, area):
    _, hito = _publicado(org['lider'], area, org['andrea'], dias=30)
    ruta = f'{RUTA}/roadmap/hitos/{hito}/reprogramar'
    lider = cliente_de(org['lider'])

    assert 'motivo' in _errores(lider.post(ruta, {'fecha': _dia(45)}, format='json'))
    respuesta = lider.post(
        ruta, {'fecha': _dia(45), 'motivo': 'Espera la validación de People'}, format='json'
    )
    assert respuesta.status_code == 200, respuesta.data
    assert respuesta.data['fecha'] == _hoy() + timedelta(days=45)
    assert respuesta.data['fecha_original'] == _hoy() + timedelta(days=30)
    assert respuesta.data['reprogramaciones'] == 1
    # Reprogramado queda en riesgo aunque falte mucho.
    assert respuesta.data['semaforo'] == 'amarillo'
    (cambio,) = respuesta.data['reprogramaciones_detalle']
    assert cambio['motivo'] == 'Espera la validación de People'


def test_correrlo_mueve_en_cascada_a_los_que_dependen(org, area):
    objetivo, h1 = _publicado(org['lider'], area, org['andrea'], dias=10)
    lider = cliente_de(org['lider'])
    h2 = _crear_hito(lider_usuario := org['lider'], objetivo, org['andrea'], 20, depende_de=[h1])
    assert h2.status_code == 201, h2.data
    h2 = h2.data['id']
    h3 = _crear_hito(lider_usuario, objetivo, org['daniel'], 40, depende_de=[h2]).data['id']
    # Uno ya completado no se mueve, y tampoco empuja a los que dependen de él.
    h4 = _crear_hito(lider_usuario, objetivo, org['andrea'], 25, depende_de=[h1]).data['id']
    h5 = _crear_hito(lider_usuario, objetivo, org['andrea'], 50, depende_de=[h4]).data['id']
    Hito.objects.filter(pk=h4).update(estado=EstadoHito.COMPLETADO, avance=100, evidencia=EVIDENCIA)

    respuesta = lider.post(
        f'{RUTA}/roadmap/hitos/{h1}/reprogramar',
        {'fecha': _dia(17), 'motivo': 'Cambio de formato del archivo'},
        format='json',
    )
    assert respuesta.status_code == 200, respuesta.data
    assert sorted(m['id'] for m in respuesta.data['movidos']) == [h2, h3]

    fechas = dict(Hito.objects.values_list('pk', 'fecha'))
    assert fechas[h2] == _hoy() + timedelta(days=27)
    assert fechas[h3] == _hoy() + timedelta(days=47)
    assert fechas[h4] == _hoy() + timedelta(days=25)
    assert fechas[h5] == _hoy() + timedelta(days=50)
    en_cascada = ReprogramacionHito.objects.get(hito_id=h3)
    assert en_cascada.origen_id == h1
    assert 'En cascada' in en_cascada.motivo

    # Adelantarlo no obliga a nadie a moverse.
    lider.post(
        f'{RUTA}/roadmap/hitos/{h1}/reprogramar',
        {'fecha': _dia(5), 'motivo': 'Se liberó el equipo antes'},
        format='json',
    )
    assert Hito.objects.get(pk=h2).fecha == _hoy() + timedelta(days=27)


def test_las_dependencias_no_hacen_circulo(org, area):
    objetivo, h1 = _publicado(org['lider'], area, org['andrea'])
    h2 = _crear_hito(org['lider'], objetivo, org['andrea'], 40, depende_de=[h1]).data['id']
    circulo = cliente_de(org['lider']).patch(
        f'{RUTA}/roadmap/hitos/{h1}', {'depende_de': [h2]}, format='json'
    )
    assert 'al revés' in _errores(circulo)['depende_de'][0]
    a_si_mismo = cliente_de(org['lider']).patch(
        f'{RUTA}/roadmap/hitos/{h1}', {'depende_de': [h1]}, format='json'
    )
    assert 'sí mismo' in _errores(a_si_mismo)['depende_de'][0]


def test_en_borrador_la_fecha_cambia_sin_trazabilidad(org, area):
    objetivo = _crear_objetivo(org['lider'], area).data['id']
    hito = _crear_hito(org['lider'], objetivo, org['andrea'], 30).data['id']
    respuesta = cliente_de(org['lider']).patch(
        f'{RUTA}/roadmap/hitos/{hito}', {'fecha': _dia(40)}, format='json'
    )
    assert respuesta.status_code == 200, respuesta.data
    assert respuesta.data['fecha_original'] == _hoy() + timedelta(days=40)
    assert respuesta.data['reprogramaciones'] == 0

    cliente_de(org['lider']).post(f'{RUTA}/roadmap/objetivos/{objetivo}/publicar')
    publicado = cliente_de(org['lider']).patch(
        f'{RUTA}/roadmap/hitos/{hito}', {'fecha': _dia(50)}, format='json'
    )
    assert 'reprograma' in _errores(publicado)['fecha'][0]


def test_publicado_no_se_borra_se_cancela_con_motivo(org, area):
    _, hito = _publicado(org['lider'], area, org['andrea'])
    ruta = f'{RUTA}/roadmap/hitos/{hito}'
    lider = cliente_de(org['lider'])
    assert 'cancélalo' in _errores(lider.delete(ruta))['hito'][0]
    assert 'motivo' in _errores(lider.post(f'{ruta}/cancelar', {}, format='json'))

    cancelado = lider.post(
        f'{ruta}/cancelar', {'motivo': 'Cambió la prioridad del trimestre'}, format='json'
    )
    assert cancelado.status_code == 200, cancelado.data
    assert cancelado.data['semaforo'] == 'gris'
    assert cancelado.data['puede_actualizar'] is False


# ── Semáforo ───────────────────────────────────────────────────────────────


def test_semaforo_vencido_en_riesgo_bloqueado_y_sin_actualizar(org, area):
    objetivo, vencido = _publicado(org['lider'], area, org['andrea'], dias=20)
    Hito.objects.filter(pk=vencido).update(fecha=_hoy() - timedelta(days=2))
    pronto = _crear_hito(org['lider'], objetivo, org['andrea'], 5).data['id']
    lejos = _crear_hito(org['lider'], objetivo, org['andrea'], 60, depende_de=[vencido]).data['id']
    despues = _crear_hito(org['lider'], objetivo, org['andrea'], 90, depende_de=[lejos]).data['id']
    Hito.objects.filter(pk=lejos).update(actualizado_en=timezone.now() - timedelta(days=15))

    hitos = _hitos(_roadmap(org['andrea']))
    assert hitos[vencido]['semaforo'] == 'rojo'
    assert hitos[pronto]['semaforo'] == 'amarillo'
    assert hitos[lejos]['semaforo'] == 'verde'
    # La cadena entera se frena por el vencido.
    assert hitos[lejos]['bloqueado_por'] == [vencido]
    assert hitos[despues]['bloqueado_por'] == [vencido]
    assert hitos[lejos]['sin_actualizar'] is True
    assert hitos[pronto]['sin_actualizar'] is False


# ── Campana ────────────────────────────────────────────────────────────────


def test_la_campana_avisa_al_dueno_y_al_lider(org, area):
    objetivo, vencido = _publicado(org['lider'], area, org['andrea'], dias=20)
    Hito.objects.filter(pk=vencido).update(fecha=_hoy() - timedelta(days=1))
    _crear_hito(org['lider'], objetivo, org['andrea'], 3)
    viejo = _crear_hito(org['lider'], objetivo, org['andrea'], 60).data['id']
    Hito.objects.filter(pk=viejo).update(actualizado_en=timezone.now() - timedelta(days=20))
    _crear_objetivo(org['lider'], area, nombre='Otro gran objetivo en borrador')

    claves = {p['clave']: p for p in mi_dia(org['andrea'])['pendientes']}
    assert claves['hitos-vencidos']['cantidad'] == 1
    assert claves['hitos-por-vencer']['cantidad'] == 1
    assert claves['hitos-sin-actualizar']['cantidad'] == 1
    assert claves['hitos-vencidos']['ruta'].endswith('roadmap?mios=1')

    lider = {p['clave'] for p in mi_dia(org['lider'])['pendientes']}
    assert 'roadmap-sin-publicar' in lider


def test_la_campana_avisa_lo_que_se_movio_en_cascada(org, area):
    objetivo, h1 = _publicado(org['lider'], area, org['andrea'], dias=10)
    _crear_hito(org['lider'], objetivo, org['daniel'], 30, depende_de=[h1])
    cliente_de(org['lider']).post(
        f'{RUTA}/roadmap/hitos/{h1}/reprogramar',
        {'fecha': _dia(15), 'motivo': 'Espera la jerarquía de Odoo'},
        format='json',
    )
    claves = {p['clave'] for p in mi_dia(org['daniel'])['pendientes']}
    assert 'hitos-en-cascada' in claves
    assert GranObjetivo.objects.get(pk=objetivo).publicado


# ── El contrato con el frontend ────────────────────────────────────────────


def test_la_api_habla_camel_case_de_ida_y_vuelta(org, area):
    """Los nombres que lee `roadmap.ts`, tal como salen y entran por la red."""
    cliente = cliente_de(org['lider'])
    largo = _crear_objetivo(org['lider'], area).data['id']
    # El cuerpo llega en camelCase, como lo manda el frontend.
    creado = cliente.post(
        f'{RUTA}/roadmap/objetivos',
        {
            'nombre': 'Plan del objetivo en producción',
            'horizonte': 'corto',
            'aportaA': largo,
            'area': area.pk,
            'resultadoEsperado': 'Toda la compañía con plan',
        },
        format='json',
    )
    assert creado.status_code == 201, creado.data
    objetivo = creado.json()
    assert objetivo['aportaANombre'].startswith('Supli OS')
    assert objetivo['resultadoEsperado'] == 'Toda la compañía con plan'
    for clave in ('porQueNoPublica', 'porQueNoBorra', 'puedeEditar', 'liderNombre', 'areaNombre'):
        assert clave in objetivo

    previo = _crear_hito(org['lider'], largo, org['andrea'], 10).data['id']
    hito = cliente.post(
        f'{RUTA}/roadmap/objetivos/{objetivo["id"]}/hitos',
        {
            'nombre': 'Plan en producción para el piloto',
            'tipo': 'lanzamiento',
            'dueno': org['andrea'].pk,
            'fecha': _dia(20),
            'dependeDe': [previo],
        },
        format='json',
    ).json()
    assert hito['dependeDe'] == [previo]
    for clave in (
        'duenoNombre',
        'fechaOriginal',
        'semaforoLabel',
        'diasParaVencer',
        'sinActualizar',
        'limiteActualizacion',
        'bloqueadoPor',
        'puedeActualizar',
        'reprogramacionesDetalle',
        'bloqueadoPorDetalle',
        'porQueNoReprograma',
        'objetivoPublicado',
    ):
        assert clave in hito, clave
    assert [h['id'] for h in hito['antes']] == [previo]

    mapa = cliente.get(f'{RUTA}/roadmap').json()
    for clave in ('puedeCrear', 'diasEnRiesgo', 'diasSinActualizar', 'objetivos', 'yo'):
        assert clave in mapa
    opciones = cliente.get(f'{RUTA}/roadmap/opciones').json()
    assert opciones['aportaA'] == {'corto': ['mediano', 'largo'], 'mediano': ['largo'], 'largo': []}
    assert {'minimoNombre', 'minimoMotivo', 'personas', 'direcciones', 'areas'} <= set(opciones)
    assert 'puedeLiderar' in opciones['personas'][0]
