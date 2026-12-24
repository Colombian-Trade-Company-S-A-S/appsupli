"""
Acepta los objetivos y aprueba los resultados cuyo plazo venció, y escala las
peticiones de apoyo de los planes que el líder no atendió a tiempo.

Lo mismo que hace `PlazosMiddleware` cada vez que alguien entra a Objetivos y
KPIs, a mano: para ver qué cambiaría antes de un deploy (`--simular`) o con
otra fecha (`--fecha 2027-01-12`).
"""
from collections import Counter
from datetime import date

from django.core.management.base import BaseCommand, CommandError

from apps.performance.periodos import etiqueta_dia, etiqueta_mes
from apps.performance.plan import escalar_apoyos
from apps.performance.plazos import aplicar_plazos


class Command(BaseCommand):
    help = 'Acepta los objetivos y aprueba los resultados de Objetivos y KPIs cuyo plazo venció.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--simular', action='store_true', help='Solo muestra qué cambiaría, sin tocar nada.'
        )
        parser.add_argument('--fecha', help='El día que se toma como hoy, AAAA-MM-DD.')

    def handle(self, *args, simular=False, fecha=None, **opciones):
        try:
            hoy = date.fromisoformat(fecha) if fecha else None
        except ValueError as exc:
            raise CommandError('Usa el formato AAAA-MM-DD en --fecha.') from exc

        cambios = aplicar_plazos(hoy, simular=simular)
        verbo = 'Se aceptarían' if simular else 'Aceptados'
        self._resumir(verbo, 'objetivos', [(o.periodo, p) for o, p in cambios['aceptados']])
        verbo = 'Se aprobarían' if simular else 'Aprobados'
        self._resumir(
            verbo, 'resultados', [(r.objetivo.periodo, p) for r, p in cambios['aprobados']]
        )
        escalados = escalar_apoyos(hoy, simular=simular)
        verbo = 'Se escalarían' if simular else 'Escaladas'
        self.stdout.write(f'{verbo}: {len(escalados)} peticiones de apoyo')
        for apoyo, plazo in escalados:
            self.stdout.write(f'  #{apoyo.pk} · plazo {etiqueta_dia(plazo)} de {plazo.year}')

    def _resumir(self, verbo: str, que: str, filas: list[tuple[date, date]]) -> None:
        self.stdout.write(f'{verbo}: {len(filas)} {que}')
        for (periodo, plazo), cantidad in sorted(Counter(filas).items()):
            dia = f'{etiqueta_dia(plazo)} de {plazo.year}'
            self.stdout.write(f'  {etiqueta_mes(periodo)} · plazo {dia}: {cantidad}')
