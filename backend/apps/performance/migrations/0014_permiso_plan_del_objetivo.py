"""
El permiso que habilita el plan del objetivo, para el piloto.

La administración lo activa colaborador por colaborador (suelto al editar un
usuario, o en un rol para un grupo). Mira al dueño del objetivo: sus objetivos
del mes llevan plan, y su líder lo ve y lo comenta. Los administradores lo
tienen siempre.

Va aparte de la migración de las tablas, como la del permiso de aprobar
ediciones: en PostgreSQL los índices nuevos no se crean en la misma
transacción en que se tocan filas.
"""
from django.db import migrations

CODIGO = 'performance:plan:usar'
NOMBRE = 'Usar el plan del objetivo'
DESCRIPCION = (
    'Sus objetivos del mes llevan plan: hasta cinco focos con responsable, fecha y estado, los '
    'riesgos, las peticiones de apoyo a otras áreas y el cierre con qué funcionó y qué se '
    'ajusta. Su líder lo ve y lo comenta. Es para el piloto: se activa persona por persona.'
)


def adelante(apps, schema_editor):
    Application = apps.get_model('accounts', 'Application')
    Permission = apps.get_model('accounts', 'Permission')

    app = Application.objects.filter(code='objetivos-kpis').first()
    if app is None:
        return  # Base nueva: lo crea `seed_performance_app`.
    Permission.objects.update_or_create(
        code=CODIGO,
        defaults={
            'application': app,
            'name': NOMBRE,
            'group': 'Plan del objetivo',
            'order': 40,
            'description': DESCRIPCION,
        },
    )


def atras(apps, schema_editor):
    apps.get_model('accounts', 'Permission').objects.filter(code=CODIGO).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('accounts', '0018_permisos_de_administracion'),
        ('performance', '0013_plan_del_objetivo'),
    ]

    operations = [
        migrations.RunPython(adelante, atras),
    ]
