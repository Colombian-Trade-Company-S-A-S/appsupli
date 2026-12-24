from django.urls import path
from rest_framework.routers import DefaultRouter

from . import pendientes, planes, roadmap_api, seguimiento, views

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
    # El plan del objetivo: focos, riesgos, apoyos, comentarios y cierre.
    path('objetivos/<int:pk>/plan', planes.plan_del_objetivo, name='objetivo-plan'),
    path('objetivos/<int:pk>/plan/focos', planes.agregar_foco, name='objetivo-plan-focos'),
    path('objetivos/<int:pk>/plan/copiar', planes.copiar_plan, name='objetivo-plan-copiar'),
    path(
        'objetivos/<int:pk>/plan/comentarios',
        planes.comentar_plan,
        name='objetivo-plan-comentarios',
    ),
    path('objetivos/<int:pk>/plan/cerrar', planes.cerrar_plan, name='objetivo-plan-cerrar'),
    path('objetivos/<int:pk>/plan/reabrir', planes.reabrir_plan, name='objetivo-plan-reabrir'),
    path('objetivos/<int:pk>/plan/apoyos', planes.pedir_apoyo, name='objetivo-plan-apoyos'),
    path('planes/focos/<int:pk>', planes.foco, name='plan-foco'),
    path(
        'planes/focos/<int:pk>/reprogramar',
        planes.reprogramar_foco,
        name='plan-foco-reprogramar',
    ),
    path('planes/apoyos', planes.apoyos, name='plan-apoyos'),
    path('planes/apoyos/<int:pk>/atender', planes.atender_apoyo, name='plan-apoyo-atender'),
    path('planes/equipo', planes.planes_equipo, name='planes-equipo'),
    # Roadmap: grandes objetivos de corto, mediano y largo plazo y sus hitos.
    path('roadmap', roadmap_api.roadmap, name='roadmap'),
    path('roadmap/opciones', roadmap_api.opciones, name='roadmap-opciones'),
    path('roadmap/objetivos', roadmap_api.crear_objetivo, name='roadmap-objetivos'),
    path('roadmap/objetivos/<int:pk>', roadmap_api.objetivo, name='roadmap-objetivo'),
    path(
        'roadmap/objetivos/<int:pk>/publicar',
        roadmap_api.publicar,
        name='roadmap-objetivo-publicar',
    ),
    path(
        'roadmap/objetivos/<int:pk>/hitos', roadmap_api.agregar_hito, name='roadmap-objetivo-hitos'
    ),
    path('roadmap/hitos/<int:pk>', roadmap_api.hito, name='roadmap-hito'),
    path('roadmap/hitos/<int:pk>/avance', roadmap_api.avance, name='roadmap-hito-avance'),
    path(
        'roadmap/hitos/<int:pk>/reprogramar',
        roadmap_api.reprogramar,
        name='roadmap-hito-reprogramar',
    ),
    path('roadmap/hitos/<int:pk>/cancelar', roadmap_api.cancelar, name='roadmap-hito-cancelar'),
    path(
        'roadmap/hitos/<int:pk>/comentarios', roadmap_api.comentar, name='roadmap-hito-comentarios'
    ),
    *router.urls,
]
