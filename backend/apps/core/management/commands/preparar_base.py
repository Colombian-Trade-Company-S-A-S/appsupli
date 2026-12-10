"""
Deja la base lista antes de levantar el servidor: el schema y las migraciones.

Lo corre el contenedor en cada arranque (ver el `Dockerfile`), y en el plan
gratis de Render eso no es solo al desplegar: también cada vez que el servicio
despierta. Por eso:

- Va en un solo proceso. Antes eran dos (`crear_schema` y `migrate`) y cada
  uno cargaba Django completo, que con la décima de CPU del plan gratis es lo
  que más tarda.
- Solo llama a `migrate` si hay migraciones pendientes. Sin pendientes,
  `migrate` igual reconstruye todos los modelos desde las migraciones para sus
  señales y compara los modelos contra ellas: trabajo que no cambia nada.
"""
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import DEFAULT_DB_ALIAS, connections
from django.db.migrations.executor import MigrationExecutor


class Command(BaseCommand):
    help = 'Crea el schema si falta y aplica las migraciones solo si hay pendientes.'

    def handle(self, *args, **options):
        conexion = connections[DEFAULT_DB_ALIAS]
        # El schema propio solo existe en Postgres; en SQLite no hay nada que crear.
        if conexion.vendor == 'postgresql':
            call_command('crear_schema', stdout=self.stdout, stderr=self.stderr)

        ejecutor = MigrationExecutor(conexion)
        pendientes = ejecutor.migration_plan(ejecutor.loader.graph.leaf_nodes())
        if not pendientes:
            self.stdout.write('Sin migraciones pendientes: la base ya está al día.')
            return

        nombres = ', '.join(f'{m.app_label}.{m.name}' for m, _ in pendientes)
        self.stdout.write(f'{len(pendientes)} migración(es) pendiente(s): {nombres}')
        call_command('migrate', interactive=False, stdout=self.stdout, stderr=self.stderr)
