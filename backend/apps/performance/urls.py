from django.urls import path
from rest_framework.routers import DefaultRouter

from . import pendientes, seguimiento, views

app_name = 'performance'

# Sin slash final, como el resto de la API.
router = DefaultRouter(trailing_slash=False)
router.register('objetivos', views.ObjetivoViewSet, basename='objetivos')

urlpatterns = [
    path('opciones', views.opciones, name='opciones'),
    path('resumen', views.resumen, name='resumen'),
    path('mis-objetivos', views.mis_objetivos, name='mis-objetivos'),
    path('acumulado', views.acumulado, name='acumulado'),
    # Quién tiene algo pendiente en el mes: asignar, cargar o aprobar.
    path('pendientes', pendientes.pendientes, name='pendientes'),
    # El mismo alcance, en un Excel con todos los módulos: objetivos, retos,
    # valoración y Planner. Para que People haga seguimiento a los pendientes.
    path('seguimiento/exportar', seguimiento.exportar_seguimiento, name='seguimiento-exportar'),
    # Carga de objetivos por Excel, con la misma plantilla de BI Trade.
    path('objetivos/plantilla', views.plantilla_objetivos, name='objetivos-plantilla'),
    path('objetivos/importar', views.importar_objetivos, name='objetivos-importar'),
    path('periodos/<str:periodo>/resumen', views.resumen_periodo, name='periodo-resumen'),
    path('periodos/<str:periodo>/activar', views.activar_periodo, name='periodo-activar'),
    # La excepción del A9: People reabre un mes ya congelado.
    path('periodos/<str:periodo>/edicion', views.habilitar_edicion, name='periodo-edicion'),
    path('objetivos/<int:pk>/resultado', views.cargar_resultado, name='objetivo-resultado'),
    path('objetivos/<int:pk>/validar', views.validar_resultado, name='objetivo-validar'),
    path('objetivos/<int:pk>/feedback', views.dar_feedback, name='objetivo-feedback'),
    # El colaborador acepta o rechaza (con motivo) el objetivo que le asignaron.
    path('objetivos/<int:pk>/responder', views.responder_objetivo, name='objetivo-responder'),
    # Editar un objetivo con el mes congelado: se pide, lo aprueba quien tiene
    # el permiso y quien lo pidió lo edita una vez.
    path(
        'objetivos/<int:pk>/solicitar-edicion',
        views.solicitar_edicion,
        name='objetivo-solicitar-edicion',
    ),
    path('solicitudes-edicion', views.solicitudes_edicion, name='solicitudes-edicion'),
    path(
        'solicitudes-edicion/<int:pk>/resolver',
        views.resolver_edicion,
        name='solicitud-edicion-resolver',
    ),
    *router.urls,
]
