"""
Consultas que traen usuarios sin traer su foto.

La foto de perfil vive en la tabla de usuarios y pesa decenas de KB. Una
consulta de `User.objects` ya la deja afuera (ver `UserManager`), y leer un
usuario por una relación también (`Meta.base_manager_name`). Lo que no cubre
nada de eso es el `select_related`: el JOIN trae todas las columnas del usuario
relacionado, foto incluida. En un listado de participaciones, evaluaciones u
objetivos eso era la foto de cada persona en cada fila, para mostrar su nombre.

`sin_fotos(consulta)` recorre el `select_related` y aplaza la foto de cada
usuario que encuentra, con cualquier profundidad (`evaluatee__manager`).

El `prefetch_related` de una relación hacia un usuario (`historial__autor`)
tampoco pasa por `User.objects`: usa el manager base, que trae todo.
`usuarios_sin_foto('historial__autor')` lo precarga con `User.objects`.
"""
from django.contrib.auth import get_user_model
from django.db.models import Prefetch, QuerySet


def _rutas_a_usuarios(modelo, arbol: dict, prefijo: str = '') -> list[str]:
    usuario = get_user_model()
    rutas = []
    for nombre, hijos in arbol.items():
        relacionado = modelo._meta.get_field(nombre).related_model
        ruta = f'{prefijo}{nombre}'
        if relacionado is not None and issubclass(relacionado, usuario):
            rutas.append(f'{ruta}__foto')
        if relacionado is not None:
            rutas.extend(_rutas_a_usuarios(relacionado, hijos, f'{ruta}__'))
    return rutas


def usuarios_sin_foto(ruta: str) -> Prefetch:
    """Un `prefetch_related` de usuarios (`'historial__autor'`) sin su foto."""
    return Prefetch(ruta, queryset=get_user_model().objects.all())


def sin_fotos(consulta: QuerySet) -> QuerySet:
    """La misma consulta, sin la foto de los usuarios que trae su `select_related`."""
    arbol = consulta.query.select_related
    if not isinstance(arbol, dict) or not arbol:
        return consulta
    rutas = _rutas_a_usuarios(consulta.model, arbol)
    return consulta.defer(*rutas) if rutas else consulta
