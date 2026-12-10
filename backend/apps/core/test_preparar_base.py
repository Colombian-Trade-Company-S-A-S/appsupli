"""`preparar_base`: el arranque del contenedor solo migra si hace falta."""
from io import StringIO
from unittest import mock

import pytest
from django.core.management import call_command

pytestmark = pytest.mark.django_db


def test_sin_migraciones_pendientes_no_llama_a_migrate():
    salida = StringIO()
    with mock.patch('apps.core.management.commands.preparar_base.call_command') as llamar:
        call_command('preparar_base', stdout=salida)
    # En SQLite no hay schema que crear, y la base de pruebas ya está migrada.
    llamar.assert_not_called()
    assert 'Sin migraciones pendientes' in salida.getvalue()


def test_con_migraciones_pendientes_migra():
    salida = StringIO()
    falsa = mock.Mock(app_label='bi_trade', name='0099_nueva')
    falsa.name = '0099_nueva'
    with (
        mock.patch(
            'apps.core.management.commands.preparar_base.MigrationExecutor.migration_plan',
            return_value=[(falsa, False)],
        ),
        mock.patch('apps.core.management.commands.preparar_base.call_command') as llamar,
    ):
        call_command('preparar_base', stdout=salida)
    llamar.assert_called_once()
    assert llamar.call_args.args == ('migrate',)
    assert 'bi_trade.0099_nueva' in salida.getvalue()
