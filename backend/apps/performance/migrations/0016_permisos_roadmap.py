"""
Los permisos del roadmap, para el piloto: se dan persona por persona.

    Ver el roadmap          consulta lo publicado
    Gestionar el roadmap    el líder: crea, publica y edita lo suyo y lo de su equipo
    Administrar el roadmap  People y el CEO: todo, también los borradores

Ser dueño de un hito publicado basta para entrar y actualizarlo. Los
administradores los tienen siempre.

Va aparte de la migración de las tablas, como la del plan del objetivo: en
PostgreSQL los índices nuevos no se crean en la misma transacción en que se
tocan filas.
"""

from django.db import migrations

GRUPO = 'Roadmap'

PERMISOS = [
    (
        'performance:roadmap:ver',
        'Ver el roadmap',
        50,
        'Consulta los grandes objetivos de corto, mediano y largo plazo y sus hitos publicados, '
        'en lista y en la línea de tiempo, con el semáforo de hitos. No cambia nada. Ser dueño de '
        'un hito publicado ya da acceso, para actualizarlo.',
    ),
    (
        'performance:roadmap:gestionar',
        'Gestionar el roadmap de su equipo',
        51,
        'Para líderes: crea grandes objetivos, les agrega hitos con dueño y fecha, los publica y '
        'después reprograma (con motivo) o cancela sus hitos. Edita los que lidera él o alguien de '
        'su equipo hacia abajo; los demás los ve.',
    ),
    (
        'performance:roadmap:administrar',
        'Administrar todo el roadmap',
        52,
        'Para People y el CEO: ve y edita todos los grandes objetivos y sus hitos, también los que '
        'siguen en borrador, y elige a cualquiera como líder.',
    ),
]


def adelante(apps, schema_editor):
    Application = apps.get_model('accounts', 'Application')
    Permission = apps.get_model('accounts', 'Permission')

    app = Application.objects.filter(code='objetivos-kpis').first()
    if app is None:
        return  # Base nueva: los crea `seed_performance_app`.
    for codigo, nombre, orden, descripcion in PERMISOS:
        Permission.objects.update_or_create(
            code=codigo,
            defaults={
                'application': app,
                'name': nombre,
                'group': GRUPO,
                'order': orden,
                'description': descripcion,
            },
        )


def atras(apps, schema_editor):
    apps.get_model('accounts', 'Permission').objects.filter(
        code__in=[codigo for codigo, *_ in PERMISOS]
    ).delete()


class Migration(migrations.Migration):
    dependencies = [
        ('accounts', '0018_permisos_de_administracion'),
        ('performance', '0015_roadmap'),
    ]

    operations = [
        migrations.RunPython(adelante, atras),
    ]
