"""
El permiso de aprobar las ediciones de objetivos con el mes congelado.

Queda en Objetivos y KPIs, en el grupo «Objetivos», para darlo persona por
persona al editar un usuario: no va en el rol de People, porque no todo People
lo tiene. Los administradores lo tienen siempre.

Va aparte de la migración de la tabla: en PostgreSQL los índices nuevos no se
crean en la misma transacción en que se tocan filas.
"""
from django.db import migrations

CODIGO = 'performance:objetivos:aprobar_edicion'
NOMBRE = 'Aprobar ediciones de objetivos'
DESCRIPCION = (
    'Ver quién pidió editar un objetivo de un mes que ya se congeló y aprobarlo o rechazarlo. '
    'Si lo aprueba, quien lo pidió puede editarlo una sola vez; queda en el historial cómo '
    'estaba antes y cómo quedó. Nadie aprueba lo que pidió él mismo.'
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
            'group': 'Objetivos',
            'order': 35,
            'description': DESCRIPCION,
        },
    )


def atras(apps, schema_editor):
    apps.get_model('accounts', 'Permission').objects.filter(code=CODIGO).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('accounts', '0018_permisos_de_administracion'),
        ('performance', '0011_solicitudes_de_edicion'),
    ]

    operations = [
        migrations.RunPython(adelante, atras),
    ]
