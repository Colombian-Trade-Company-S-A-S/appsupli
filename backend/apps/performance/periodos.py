"""
Los cortes de tiempo y el congelamiento del mes.

Dos reglas cerradas por People en el documento de definiciones:

    A8 · Los objetivos se acumulan en cuatro cortes: mes, Q (trimestre, tres
         meses), semestre y año. El «Q de cuatro meses» del framework viejo
         quedó corregido: el Q es trimestral.

    A9 · Los objetivos de un mes se editan hasta el último día del mes
         anterior. Cuando el mes empieza quedan congelados solos, sin que
         nadie oprima nada. Solo People puede reabrir la edición, hasta una
         fecha que puede ampliar, sin pedir autorización al CEO; queda
         registrado quién, cuándo y por qué, y al pasar la fecha se cierra sola.

Y una tercera, de la medición: el cumplimiento de un mes se carga y se
aprueba cuando el mes ya terminó. Los de noviembre, desde el 1 de diciembre:
antes de eso el mes no ha ocurrido completo y no hay resultado que medir.

Los plazos de cada paso también viven acá (lo que hace el sistema cuando
vencen está en `plazos.py`):

    Aceptar · hasta el día antes de que empiece el mes, el mismo en que los
              objetivos dejan de editarse (o hasta el fin de la edición que
              habilitó People).
    Cargar  · del día hábil 1 al 5 del mes siguiente.
    Aprobar · hasta el día hábil 7; lo cargado tarde, al menos dos días
              hábiles después de la carga.

Días hábiles: de lunes a viernes, sin los festivos de Colombia.

Vive aparte de las vistas porque las dos reglas se preguntan desde varios
lados —el serializer al guardar, la vista al borrar, la portada para avisar—
y una regla de negocio repetida en tres lugares se desincroniza sola.
"""
from datetime import date, timedelta

from apps.bi_trade.calendario import festivos

from .models import EstadoPeriodo

#: Hasta qué día hábil del mes siguiente se carga el cumplimiento.
DIA_HABIL_CARGA = 5
#: Hasta qué día hábil del mes siguiente se aprueba.
DIA_HABIL_APROBACION = 7
#: Lo mínimo que tiene quien aprueba desde que se carga o corrige un resultado.
DIAS_HABILES_PARA_APROBAR = 2

#: Meses de cada corte, por tipo.
MESES_POR_CORTE = {'mes': 1, 'trimestre': 3, 'semestre': 6, 'anio': 12}

#: Cómo se nombra cada corte en pantalla.
ETIQUETA_CORTE = {
    'mes': 'Mensual',
    'trimestre': 'Q · trimestral',
    'semestre': 'Semestral',
    'anio': 'Anual',
}

MESES = (
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
)


def primer_dia(fecha: date) -> date:
    """El periodo siempre es el primer día del mes: así lo guarda y lo compara."""
    return fecha.replace(day=1)


def mes_siguiente(momento: date) -> date:
    return date(momento.year + (momento.month == 12), momento.month % 12 + 1, 1)


# ── Congelamiento (A9) ─────────────────────────────────────────────────────


def puede_editarse(periodo: date, registro, hoy: date) -> tuple[bool, str]:
    """
    Si los objetivos de ese mes se pueden tocar, y por qué no cuando no.

    Devuelve `(puede, motivo)`. El motivo es el texto que ve la persona, así
    que dice qué pasó y qué se puede hacer, no solo que está bloqueado.
    """
    if registro is not None and registro.estado == EstadoPeriodo.CERRADO:
        return False, f'{etiqueta_mes(periodo)} está cerrado: sus objetivos ya no se modifican.'

    if excepcion_vigente(registro, hoy):
        return True, ''

    if primer_dia(hoy) >= periodo:
        if registro is not None and registro.edicion_habilitada and registro.edicion_hasta:
            return False, (
                f'Los objetivos de {etiqueta_mes(periodo)} quedaron congelados: la edición que '
                f'habilitó People cerró el {etiqueta_dia(registro.edicion_hasta)}. People puede '
                'ampliarla.'
            )
        return False, (
            f'Los objetivos de {etiqueta_mes(periodo)} quedaron congelados: se editan hasta el '
            'último día del mes anterior. People puede habilitar la edición por unos días.'
        )

    if registro is not None and registro.estado == EstadoPeriodo.EN_MEDICION:
        return False, f'{etiqueta_mes(periodo)} ya está en medición: sus objetivos se congelaron.'

    return True, ''


def excepcion_vigente(registro, hoy: date) -> bool:
    """
    Si la edición que habilitó People sigue abierta hoy.

    Se cierra sola al pasar `edicion_hasta`. Sin fecha —las que se abrieron
    antes de que existiera— sigue abierta hasta que People la cierre.
    """
    if registro is None or not registro.edicion_habilitada:
        return False
    return registro.edicion_hasta is None or hoy <= registro.edicion_hasta


def ultimo_dia_para_editar(periodo: date) -> date:
    """El último día en que se pueden tocar los objetivos de ese mes: el día anterior."""
    return periodo - timedelta(days=1)


# ── Medición: el resultado se carga cuando el mes termina ─────────────────


def mes_terminado(periodo: date, hoy: date) -> bool:
    """Si ya se puede cargar y aprobar el cumplimiento de ese mes: desde el 1 del siguiente."""
    return primer_dia(hoy) > periodo


def motivo_mes_sin_terminar(periodo: date) -> str:
    """Lo que ve quien intenta cargar o aprobar el resultado de un mes que no ha terminado."""
    return (
        f'{etiqueta_mes(periodo)} todavía no termina: su cumplimiento se carga y se aprueba '
        f'desde el {etiqueta_dia(mes_siguiente(periodo))}.'
    )


# ── Plazos: aceptar, cargar y aprobar ─────────────────────────────────────


def mes_anterior(periodo: date) -> date:
    return primer_dia(primer_dia(periodo) - timedelta(days=1))


def es_dia_habil(dia: date) -> bool:
    """De lunes a viernes, sin festivos: el calendario de quien trabaja en oficina."""
    return dia.weekday() < 5 and dia not in festivos(dia.year)


def dia_habil(mes: date, numero: int) -> date:
    """El día hábil `numero` del mes: el 7 de diciembre de 2026 es el jueves 10."""
    dia, contados = primer_dia(mes), 0
    while True:
        if es_dia_habil(dia):
            contados += 1
            if contados == numero:
                return dia
        dia += timedelta(days=1)


def sumar_dias_habiles(dia: date, cuantos: int) -> date:
    """El día hábil que queda `cuantos` días hábiles después de `dia`."""
    while cuantos > 0:
        dia += timedelta(days=1)
        if es_dia_habil(dia):
            cuantos -= 1
    return dia


def plazo_aceptacion(periodo: date, registro) -> date | None:
    """
    Hasta qué día se aceptan o se rechazan los objetivos de ese mes, incluido.

    El día antes de que empiece el mes: los de enero, hasta el 31 de diciembre.
    Es el mismo día en que dejan de editarse, así que si People habilitó la
    edición el plazo se corre hasta el fin de esa edición: el jefe todavía
    puede corregir y quien recibe tiene que poder responder. Una edición sin
    fecha no tiene fin mientras People no la cierre: ahí devuelve `None`.
    """
    plazo = ultimo_dia_para_editar(periodo)
    if registro is None or not registro.edicion_habilitada:
        return plazo
    if registro.edicion_hasta is None:
        return None
    return max(plazo, registro.edicion_hasta)


def plazo_carga(periodo: date) -> date:
    """Hasta qué día se carga el cumplimiento de ese mes: el día hábil 5 del siguiente."""
    return dia_habil(mes_siguiente(periodo), DIA_HABIL_CARGA)


def plazo_aprobacion(periodo: date, cargado: date | None = None) -> date:
    """
    Hasta qué día se aprueba un resultado de ese mes, incluido.

    El día hábil 7 del mes siguiente. Si se cargó o se corrigió tarde, quien
    aprueba tiene al menos dos días hábiles desde la carga: si no, lo que se
    cargue el día 8 quedaría aprobado sin que nadie alcance a mirarlo.
    """
    plazo = dia_habil(mes_siguiente(periodo), DIA_HABIL_APROBACION)
    if cargado is not None:
        plazo = max(plazo, sumar_dias_habiles(cargado, DIAS_HABILES_PARA_APROBAR))
    return plazo


# ── Cortes de tiempo (A8) ──────────────────────────────────────────────────


def rango(tipo: str, anio: int, indice: int = 1) -> tuple[date, date]:
    """
    Los meses que cubre un corte: `(primer mes, último mes)`, ambos incluidos.

    `indice` es el número del corte dentro del año: el trimestre 1 a 4, el
    semestre 1 o 2, el mes 1 a 12. El año lo ignora.
    """
    largo = MESES_POR_CORTE.get(tipo)
    if largo is None:
        raise ValueError(f'Corte desconocido: {tipo}')
    if largo == 12:
        return date(anio, 1, 1), date(anio, 12, 1)
    cortes_en_el_anio = 12 // largo
    numero = min(max(int(indice or 1), 1), cortes_en_el_anio)
    primer_mes = (numero - 1) * largo + 1
    return date(anio, primer_mes, 1), date(anio, primer_mes + largo - 1, 1)


def meses_del_rango(desde: date, hasta: date) -> list[date]:
    meses = [desde]
    while meses[-1] < hasta:
        meses.append(mes_siguiente(meses[-1]))
    return meses


def etiqueta_mes(periodo: date) -> str:
    return f'{MESES[periodo.month - 1]} {periodo.year}'


def etiqueta_dia(dia: date) -> str:
    """`2026-11-05` → `5 de noviembre`."""
    return f'{dia.day} de {MESES[dia.month - 1].lower()}'


def etiqueta_corte(tipo: str, anio: int, indice: int = 1) -> str:
    """`trimestre 3 de 2026` → `3Q · Jul–Sep 2026`, como en el prototipo."""
    desde, hasta = rango(tipo, anio, indice)
    if tipo == 'mes':
        return etiqueta_mes(desde)
    if tipo == 'anio':
        return f'Año {anio}'
    corto = f'{MESES[desde.month - 1][:3]}–{MESES[hasta.month - 1][:3]}'
    numero = (desde.month - 1) // MESES_POR_CORTE[tipo] + 1
    prefijo = f'{numero}Q' if tipo == 'trimestre' else f'{numero}S'
    return f'{prefijo} · {corto} {anio}'


def cortes_del_anio(anio: int) -> list[dict]:
    """Todos los cortes de un año, para el selector de periodo del tablero."""
    opciones = []
    for tipo, largo in MESES_POR_CORTE.items():
        for numero in range(1, 12 // largo + 1):
            desde, hasta = rango(tipo, anio, numero)
            opciones.append(
                {
                    'tipo': tipo,
                    'tipo_label': ETIQUETA_CORTE[tipo],
                    'indice': numero,
                    'anio': anio,
                    'label': etiqueta_corte(tipo, anio, numero),
                    'desde': desde,
                    'hasta': hasta,
                }
            )
    return opciones
