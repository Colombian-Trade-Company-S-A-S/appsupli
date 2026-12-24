/**
 * Lo que explica la tarjeta de ayuda (el «?») junto a cada app, rol y permiso
 * en Administración. Escrito para quien reparte accesos sin saber de código:
 * qué puede hacer la persona y qué cuidar.
 *
 * Va por código porque los nombres los puede cambiar cualquiera desde la
 * pestaña de aplicaciones. Si un código no está aquí, la tarjeta usa la
 * descripción guardada en la base.
 */
export interface Ayuda {
  /** Qué puede hacer la persona con esto. */
  texto: string;
  /** Algo que conviene saber antes de marcarlo. */
  ojo?: string;
}

export const AYUDA_APPS: Record<string, Ayuda> = {
  admin: {
    texto:
      'Es este panel: aquí se crean usuarios, áreas y roles, y se decide a qué entra cada persona.',
    ojo: 'Sin ser Administrador, la persona entra con los permisos que marques adentro y ve solo esas secciones. Volver administrador a alguien y dar accesos (apps, roles y permisos) es siempre de las cuentas de tipo Administrador.',
  },
  'bi-trade': {
    texto:
      'Los tableros de ventas de los canales (Claro, Homecenter, Falabella y Tmk) y de los planes Partners y Belkin: cuánto se ha vendido contra la meta del mes, por regional y por punto de venta.',
    ojo: 'Dentro, marca cada informe que ve y, en cada uno, qué puede cargar, editar o compartir en ese informe y en ningún otro. «Administrador de BI Trade» da todo. Sin ningún informe, entra pero no ve nada.',
  },
  'supli-performance': {
    texto:
      'Es la puerta de entrada que agrupa Objetivos y KPIs y Valoración. Por sí sola no muestra nada.',
    ojo: 'No hace falta marcarla: al darle Objetivos y KPIs o Valoración, aparece sola. Si marcas solo esta, la persona encontrará la sección vacía.',
  },
  'objetivos-kpis': {
    texto:
      'Cada persona ve sus objetivos del mes: qué tiene que lograr, su meta y cómo va. Si tiene personas a cargo, también les pone objetivos y revisa sus resultados.',
    ojo: 'Para ver los objetivos de toda la compañía o abrir el mes de medición necesita un rol de Supli Performance.',
  },
  valoracion: {
    texto:
      'La evaluación de desempeño: la persona responde las evaluaciones que le asignen y ve su resultado cuando se publique. Los líderes ven también los de su equipo.',
    ojo: 'Configurar la evaluación o ver los resultados de todos necesita un rol de valoración.',
  },
  'supli-challenge': {
    texto:
      'Los retos de cultura: la persona ve los retos abiertos, participa con su entrega y sigue el ranking.',
    ojo: 'Crear retos o calificar participaciones necesita un rol de Supli Challenge.',
  },
};

export const AYUDA_ROLES: Record<string, Ayuda> = {
  'performance-people': {
    texto:
      'Para People. Puede poner objetivos a cualquier persona, ver los de toda la compañía y abrir, iniciar y cerrar el mes de medición.',
    ojo: 'Con este rol entra a Objetivos y KPIs aunque no marques la app.',
  },
  'performance-direccion': {
    texto:
      'Para la dirección. Ve los objetivos y resultados de todas las personas, sin poder cambiarlos.',
    ojo: 'Con este rol entra a Objetivos y KPIs aunque no marques la app.',
  },
  'valoracion-people': {
    texto:
      'Para People. Maneja la evaluación de principio a fin: arma las preguntas, lanza los ciclos, ve todos los resultados y decide cuándo se publican.',
    ojo: 'Con este rol entra a Valoración aunque no marques la app.',
  },
  'valoracion-bi-tech': {
    texto:
      'Para quien ajusta cómo se evalúa: cambia las competencias y las preguntas, ve los informes y puede publicar o bloquear los resultados.',
    ojo: 'Con este rol entra a Valoración aunque no marques la app.',
  },
  'valoracion-ceo': {
    texto:
      'Para la dirección. Ve los resultados de todas las personas y los informes, sin poder cambiar nada.',
    ojo: 'Con este rol entra a Valoración aunque no marques la app.',
  },
  'challenge-people': {
    texto:
      'Para People. Crea los retos, los publica, los califica, los cierra y responde cuando alguien pide revisar su calificación.',
    ojo: 'Con este rol entra a Supli Challenge aunque no marques la app.',
  },
  'challenge-evaluador': {
    texto: 'Ya no da acceso a calificar: en Supli Challenge califica solo People.',
    ojo: 'Para que alguien califique, dale el rol «Supli Challenge · People». Este rol se puede quitar.',
  },
};

// Administración: el texto lo trae cada permiso de la base; aquí, lo que cuidar.
export const AYUDA_PERMISOS: Record<string, Ayuda> = {
  'admin:users:view': {
    texto: 'Ver la lista de personas y el detalle de cada una.',
    ojo: 'Ve datos de contacto y los accesos de todos, aunque no pueda cambiarlos.',
  },
  'admin:users:manage': {
    texto: 'Editar la cuenta de las personas e inactivarlas.',
    ojo: 'No cambia contraseñas, no da accesos, no vuelve administrador a nadie ni toca la cuenta de un administrador: eso es solo de los administradores.',
  },
  'admin:areas:view': { texto: 'Ver las áreas que llegan de Odoo.' },
  'admin:applications:view': { texto: 'Ver las aplicaciones de la plataforma.' },
  'admin:applications:manage': {
    texto: 'Crear aplicaciones y cambiar su nombre, ruta, orden o si están activas.',
    ojo: 'Apagar una app la quita del menú de todos. Eliminarla es del administrador.',
  },
  'admin:roles:view': { texto: 'Ver los roles y qué permisos da cada uno.' },
  'admin:roles:manage': {
    texto: 'Crear roles y cambiar su nombre o sus permisos.',
    ojo: 'Cambiar un rol cambia lo que pueden hacer todos los que lo tienen. No puede tocar los roles que él mismo tiene, ni asignarlos ni eliminarlos.',
  },
  'admin:odoo:manage': {
    texto:
      'Probar la conexión, sincronizar con Odoo y generar los accesos de quien no tiene clave.',
    ojo: 'Sincronizar crea, actualiza e inactiva personas según Odoo, aunque no tenga «Editar usuarios».',
  },

  'performance:objetivos:manage_all': {
    texto:
      'Poner o cambiar objetivos a cualquier persona, no solo a su equipo. También puede cargar y aprobar resultados de cualquiera.',
  },
  'performance:objetivos:view_all': {
    texto: 'Ver los objetivos y resultados de toda la compañía, sin poder cambiarlos.',
  },
  'performance:periodos:manage': {
    texto: 'Abrir el mes de medición, iniciarlo y cerrarlo.',
    ojo: 'Al iniciar el mes, los objetivos quedan congelados: ya no se pueden cambiar.',
  },
  'performance:objetivos:aprobar_edicion': {
    texto:
      'Ver quién pidió editar un objetivo de un mes ya congelado y aprobarlo o rechazarlo. Si lo aprueba, quien lo pidió puede editarlo una sola vez y queda en el historial cómo estaba y cómo quedó.',
    ojo: 'No viene con el rol de People: se da persona por persona. Nadie aprueba lo que pidió él mismo, y los administradores lo tienen siempre.',
  },
  'performance:plan:usar': {
    texto:
      'Sus objetivos del mes llevan plan: hasta 5 focos con responsable, fecha y estado, los riesgos, las peticiones de apoyo a otras áreas y el cierre con qué funcionó y qué ajustamos. Su líder lo ve en «Planes del equipo» y lo comenta.',
    ojo: 'Es para el piloto: se activa persona por persona (o con un rol para un grupo). Mira al dueño del objetivo, no a quien lo consulta; a los asesores y promotores el plan se lo registra su jefe.',
  },
  'performance:roadmap:ver': {
    texto:
      'Ve la pestaña Roadmap: los grandes objetivos publicados de toda la compañía y sus hitos, en lista y en la línea de tiempo, con el semáforo de hitos. No cambia nada.',
    ojo: 'Quien es dueño de un hito publicado entra aunque no tenga este permiso, para actualizar el suyo.',
  },
  'performance:roadmap:gestionar': {
    texto:
      'Para líderes: crea grandes objetivos, les agrega hitos con dueño y fecha, los publica y después reprograma (con motivo) o cancela sus hitos. Edita los que lidera él o alguien de su equipo hacia abajo; los demás solo los ve.',
  },
  'performance:roadmap:administrar': {
    texto:
      'Para People y el CEO: ve y edita todo el roadmap, también lo que sigue en borrador, y pone a cualquiera de líder de un gran objetivo.',
    ojo: 'Los administradores lo tienen siempre.',
  },

  'valoracion:config:manage': {
    texto: 'Cambiar qué se evalúa: las competencias y las preguntas de las evaluaciones.',
  },
  'valoracion:cycles:manage': {
    texto:
      'Lanzar un ciclo de evaluación: decidir quién evalúa a quién y, al final, consolidar las respuestas.',
  },
  'valoracion:results:view_all': {
    texto:
      'Ver el resultado de cualquier persona de la compañía, no solo el propio o el de su equipo.',
  },
  'valoracion:results:publish': {
    texto: 'Decidir cuándo las personas pueden ver sus resultados: los habilita o los bloquea.',
  },
  'valoracion:dashboard:view': {
    texto: 'Ver el dashboard con los gráficos e informes de toda la evaluación.',
  },
  'valoracion:plans:manage': {
    texto: 'Crear y hacer seguimiento a los planes de acción que salen de los resultados.',
  },
  'valoracion:hierarchy:manage': {
    texto: 'Cambiar el cargo y el jefe directo de las personas.',
    ojo: 'De esto depende qué equipo ve cada líder, así que conviene tocarlo con cuidado.',
  },

  'challenge:retos:manage': {
    texto: 'Crear retos, publicarlos, cerrarlos y darlos por terminados.',
  },
  'challenge:valoraciones:crear': {
    texto: 'Ya no da acceso a calificar: califica solo quien tiene «Administrar retos» (People).',
  },
};

/** La ayuda escrita aquí o, si no hay, la descripción que viene de la base. */
export function ayudaDe(
  mapa: Record<string, Ayuda>,
  code: string,
  descripcion?: string,
): Ayuda | undefined {
  return mapa[code] ?? (descripcion ? { texto: descripcion } : undefined);
}
