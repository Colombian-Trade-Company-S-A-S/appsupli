"""Pone al día los plazos de Objetivos y KPIs antes de atender cada petición del módulo."""
import logging

from .plan import escalar_apoyos
from .plazos import aplicar_plazos

logger = logging.getLogger(__name__)

PREFIJO = '/api/performance/'
#: Planner vive bajo la misma ruta, pero no mira objetivos ni resultados.
EXCLUIDOS = ('/api/performance/planner/',)


class PlazosMiddleware:
    """
    Acepta y aprueba lo vencido (ver `plazos.py`) antes de que el módulo responda,
    y escala al jefe del líder las peticiones de apoyo que no atendió a tiempo
    (ver `plan.py`).

    Así lo que vence a medianoche ya se ve aplicado en la primera consulta del
    día, sin una tarea programada que haya que mantener. Cuesta tres consultas
    pequeñas por petición, que casi siempre no traen filas. Si algo falla, se
    registra y la petición sigue: lo que no se aplicó se aplica en la siguiente.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        ruta = request.path
        if ruta.startswith(PREFIJO) and not ruta.startswith(EXCLUIDOS):
            try:
                aplicar_plazos()
            except Exception:
                logger.exception('No se pudieron aplicar los plazos de Objetivos y KPIs')
            try:
                escalar_apoyos()
            except Exception:
                logger.exception('No se pudieron escalar las peticiones de apoyo de los planes')
        return self.get_response(request)
