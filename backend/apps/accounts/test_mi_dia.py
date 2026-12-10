"""«Tu día» (`/api/auth/me/dia`) y el jefe en `/auth/me`."""
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.accounts.mi_dia import dia_habil_del_mes
from apps.performance.models import Resultado
from apps.performance.periodos import mes_anterior, mes_siguiente, primer_dia
from apps.performance.tests import (  # noqa: F401 — fixtures
    app_performance,
    cliente_de,
    crear_usuario,
    equipo,
    objetivo_de,
)

pytestmark = pytest.mark.django_db


def _pendientes(usuario) -> dict:
    respuesta = cliente_de(usuario).get('/api/auth/me/dia')
    assert respuesta.status_code == 200, respuesta.content
    return {p['clave']: p for p in respuesta.json()['pendientes']}


def test_el_mes_se_cuenta_en_dias_habiles_de_oficina():
    """Diciembre de 2026: 21 días hábiles (sin el 8 ni el 25); el jueves 10 es el séptimo."""
    mes = dia_habil_del_mes(date(2026, 12, 10))
    assert (mes['dia_habil'], mes['dias_habiles'], mes['es_habil']) == (7, 21, True)
    assert dia_habil_del_mes(date(2026, 12, 8))['es_habil'] is False


def test_los_objetivos_por_aceptar_aparecen_con_su_plazo(equipo):  # noqa: F811 — fixture
    jefe, julian, _daniel = equipo
    hoy = timezone.localdate()
    objetivo_de(julian, jefe, 100, periodo=mes_siguiente(hoy))

    pendiente = _pendientes(julian)['objetivos-por-aceptar']
    assert pendiente['cantidad'] == 1
    assert pendiente['ruta'] == '/inicio/performance/objetivos/mis-objetivos'
    # El plazo es el día antes de que empiece el mes.
    assert pendiente['vence'] == (mes_siguiente(hoy) - timedelta(days=1)).isoformat()
    # Al jefe no le toca aceptarlo.
    assert 'objetivos-por-aceptar' not in _pendientes(jefe)


def test_los_resultados_por_aprobar_le_salen_a_quien_aprueba(equipo):  # noqa: F811 — fixture
    jefe, julian, _daniel = equipo
    mes = mes_anterior(primer_dia(timezone.localdate()))
    objetivo = objetivo_de(julian, jefe, 100, periodo=mes)
    Resultado.objects.create(
        objetivo=objetivo, porcentaje_cumplimiento=Decimal('80'), fecha_carga=timezone.now()
    )

    pendiente = _pendientes(jefe)['resultados-por-aprobar']
    assert pendiente['cantidad'] == 1
    assert pendiente['vence'] >= timezone.localdate().isoformat()
    assert 'resultados-por-aprobar' not in _pendientes(julian)


def test_sin_la_app_no_hay_pendientes_de_la_app(app_performance):  # noqa: F811 — fixture
    jefe = crear_usuario('otro-jefe@supli.tech')
    colaborador = crear_usuario('sin-app@supli.tech', jefe=jefe)
    objetivo_de(colaborador, jefe, 100, periodo=mes_siguiente(timezone.localdate()))
    assert _pendientes(colaborador) == {}


def test_me_trae_al_jefe_con_su_cargo(equipo):  # noqa: F811 — fixture
    jefe, julian, _daniel = equipo
    datos = cliente_de(julian).get('/api/auth/me').json()
    assert datos['manager'] == {
        'id': jefe.pk,
        'fullName': jefe.full_name,
        'firstName': jefe.first_name,
        'position': 'Tech Manager',
        'foto': None,
    }
    assert cliente_de(jefe).get('/api/auth/me').json()['manager'] is None

