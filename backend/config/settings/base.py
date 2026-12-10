"""Configuración común a todos los entornos."""
from datetime import timedelta
from pathlib import Path

from decouple import Csv, config

BASE_DIR = Path(__file__).resolve().parent.parent.parent

SECRET_KEY = config('SECRET_KEY', default='dev-insecure-key')
DEBUG = config('DEBUG', default=False, cast=bool)
ALLOWED_HOSTS = config('ALLOWED_HOSTS', default='localhost,127.0.0.1', cast=Csv())

# ── Aplicaciones ───────────────────────────────────────────────────────────
DJANGO_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
]

THIRD_PARTY_APPS = [
    'rest_framework',
    'rest_framework_simplejwt',
    'corsheaders',
    'django_filters',
    'drf_spectacular',
]

# Una app por área de negocio. Agregar un área = agregar una línea aquí.
LOCAL_APPS = [
    'apps.core',
    'apps.accounts',
    'apps.valoracion',
    'apps.bi_trade',
    'apps.performance',
    'apps.challenge',
    'apps.odoo',
    'apps.planner',
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    # Primero: el health check de Render no pasa por nada más.
    'apps.core.middleware.SaludMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    # Sirve los estáticos (admin, docs de la API) sin un servidor aparte.
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    # Acepta y aprueba lo que venció en Objetivos y KPIs antes de responder.
    'apps.performance.middleware.PlazosMiddleware',
]

AUTH_USER_MODEL = 'accounts.User'

ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

# ── Base de datos ──────────────────────────────────────────────────────────
# Con DB_HOST (y las demás DB_* de `.env`) se usa el Postgres de Render; sin
# él, el SQLite local. Las tablas de Supli viven en el schema DB_SCHEMA de la
# base, no en `public`: se fija en el `search_path` de cada conexión. El
# schema hay que crearlo una vez (`manage.py crear_schema`) antes de migrar.
# `CONN_MAX_AGE` reutiliza la conexión entre peticiones y `CONN_HEALTH_CHECKS`
# la descarta si Postgres la cerró mientras tanto.
DB_HOST = config('DB_HOST', default='')
DB_SCHEMA = config('DB_SCHEMA', default='public')
USA_POSTGRES = bool(DB_HOST)
if USA_POSTGRES:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'HOST': DB_HOST,
            'PORT': config('DB_PORT', default='5432'),
            'NAME': config('DB_NAME'),
            'USER': config('DB_USER'),
            'PASSWORD': config('DB_PASSWORD'),
            'CONN_MAX_AGE': 600,
            'CONN_HEALTH_CHECKS': True,
            'OPTIONS': {
                'sslmode': config('DB_SSLMODE', default='require'),
                'options': f'-c search_path={DB_SCHEMA}',
            },
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'es-co'
TIME_ZONE = 'America/Bogota'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
MEDIA_URL = 'media/'
MEDIA_ROOT = BASE_DIR / 'media'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# ── Django REST Framework ──────────────────────────────────────────────────
# El frontend habla camelCase; aquí se traduce en ambos sentidos.
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': ('rest_framework.permissions.IsAuthenticated',),
    'DEFAULT_RENDERER_CLASSES': (
        'djangorestframework_camel_case.render.CamelCaseJSONRenderer',
        'djangorestframework_camel_case.render.CamelCaseBrowsableAPIRenderer',
    ),
    'DEFAULT_PARSER_CLASSES': (
        'djangorestframework_camel_case.parser.CamelCaseJSONParser',
        'djangorestframework_camel_case.parser.CamelCaseMultiPartParser',
    ),
    'DEFAULT_FILTER_BACKENDS': (
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ),
    'DEFAULT_PAGINATION_CLASS': 'apps.core.pagination.StandardPagination',
    'PAGE_SIZE': 25,
    'EXCEPTION_HANDLER': 'apps.core.exceptions.api_exception_handler',
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    # Solo se limita lo que se nombra aquí: no hay throttling global. El
    # enlace público es la única puerta sin cuenta, y su contraseña es lo
    # que hay que proteger de la fuerza bruta.
    'DEFAULT_THROTTLE_RATES': {
        'enlace_publico': '10/min',
        # Los envíos del formulario público: un promotor carga varios equipos
        # seguidos, así que el tope corta el abuso, no el trabajo normal.
        'formulario_publico': '30/min',
    },
}

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(
        minutes=config('ACCESS_TOKEN_LIFETIME_MINUTES', default=60, cast=int)
    ),
    'REFRESH_TOKEN_LIFETIME': timedelta(
        days=config('REFRESH_TOKEN_LIFETIME_DAYS', default=7, cast=int)
    ),
    'ROTATE_REFRESH_TOKENS': True,
    'AUTH_HEADER_TYPES': ('Bearer',),
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'Supli API',
    'DESCRIPTION': 'Plataforma corporativa multi-módulo (BI, Ventas, Inventario, Admin).',
    'VERSION': '0.1.0',
    'SERVE_INCLUDE_SCHEMA': False,
    'CAMELIZE_NAMES': True,
    'POSTPROCESSING_HOOKS': [
        'drf_spectacular.hooks.postprocess_schema_enums',
        'djangorestframework_camel_case.util.camelize_serializer_fields',
    ],
}

# ── Ingreso con Microsoft (Entra ID) ─────────────────────────────────────────
# No son secretos: el navegador los usa igual. Sin client secret, con PKCE.
MICROSOFT_TENANT_ID = config('MICROSOFT_TENANT_ID', default='2ff22c76-1647-48cc-81ae-36b57a4a192b')
MICROSOFT_CLIENT_ID = config('MICROSOFT_CLIENT_ID', default='06ed2626-9f44-4faf-a85d-89ac03203664')
# Con Microsoft funcionando, la contraseña se apaga (False) para todos menos
# las cuentas de respaldo, por si el SSO falla.
LOGIN_CONTRASENA_ACTIVO = config('LOGIN_CONTRASENA_ACTIVO', default=True, cast=bool)
LOGIN_CONTRASENA_RESPALDO = [
    c.strip().lower() for c in config('LOGIN_CONTRASENA_RESPALDO', default='', cast=Csv()) if c.strip()
]

# Los socios: su ficha en Administración se ve distinta (solo con efectos, sin
# rótulos). Por correo y no por nombre, que en Odoo cambia de forma.
USUARIOS_DESTACADOS = [
    c.strip().lower()
    for c in config(
        'USUARIOS_DESTACADOS',
        default='mejiafabio@supli.tech,ordonezjuan@supli.tech',
        cast=Csv(),
    )
    if c.strip()
]

# ── Odoo ───────────────────────────────────────────────────────────────────
# Solo se lee de Odoo. Sin estas variables, el botón de estado lo dice y la
# sincronización no arranca; el resto de la plataforma no depende de Odoo.
ODOO_URL = config('ODOO_URL', default='')
ODOO_DB = config('ODOO_DB', default='')
ODOO_USER = config('ODOO_USER', default='')
ODOO_SECRET = config('ODOO_SECRET', default='')
ODOO_TIMEOUT = config('ODOO_TIMEOUT', default=30, cast=int)
# Enlace de ingreso que va en el Excel de accesos.
FRONTEND_URL = config('FRONTEND_URL', default='https://appsupli.onrender.com')
# El correo de Odoo solo se copia si es de este dominio: es el de ingreso.
ODOO_DOMINIO_INGRESO = config('ODOO_DOMINIO_INGRESO', default='supli.tech')

# ── Microsoft Planner (Ejecución Planner) ───────────────────────────────────
# La app de Entra «appsupli-planner-sync», distinta de la del login: permisos de
# aplicación de solo lectura (Tasks.Read.All, Group.Read.All). El secreto vence
# el 3 de noviembre de 2028; hay que renovarlo antes.
PLANNER_TENANT_ID = config('PLANNER_TENANT_ID', default='')
PLANNER_CLIENT_ID = config('PLANNER_CLIENT_ID', default='')
PLANNER_CLIENT_SECRET = config('PLANNER_CLIENT_SECRET', default='')
PLANNER_TIMEOUT = config('PLANNER_TIMEOUT', default=30, cast=int)
# «Sincronizar ahora» lee en otro hilo y la pantalla consulta hasta que termina:
# la lectura tarda minutos y la petición no puede esperarla.
PLANNER_LEER_EN_SEGUNDO_PLANO = True

# ── Informe del ERP de Claro por correo ────────────────────────────────────
# Llega a un buzón compartido (una regla de Exchange lo copia ahí) y la misma
# app de Entra de Planner lo lee: Exchange le permite leer SOLO ese buzón. Lo
# usan Claro y Tmk Ecommerce Claro, que reciben el mismo archivo. Se trae el
# último adjunto que se llame como el informe, de cualquier remitente (sirve un
# correo reenviado a mano); con INFORME_CLARO_REMITENTE se exige uno.
INFORME_CLARO_BUZON = config('INFORME_CLARO_BUZON', default='informesclaro@supli.tech')
INFORME_CLARO_REMITENTE = config('INFORME_CLARO_REMITENTE', default='')
INFORME_CLARO_ADJUNTO = config(
    'INFORME_CLARO_ADJUNTO', default='Informe Inventarios Tecnologia Coltrade'
)

CORS_ALLOWED_ORIGINS = config(
    'CORS_ALLOWED_ORIGINS',
    default='http://localhost:5173,http://127.0.0.1:5173',
    cast=Csv(),
)
CORS_ALLOW_CREDENTIALS = True

# Orígenes https desde los que se aceptan formularios con CSRF: el admin de
# Django detrás de Render. La API usa JWT y no depende de esto.
CSRF_TRUSTED_ORIGINS = config('CSRF_TRUSTED_ORIGINS', default='', cast=Csv())

# Las cabeceras que se aceptan de otro origen: las de django-cors-headers más
# la del tablero público, que manda su acceso en `X-Acceso-Publico`. Sin ella,
# si el frontend llama a la API desde otro dominio, el navegador corta la
# consulta en el preflight.
CORS_ALLOW_HEADERS = (
    'accept',
    'authorization',
    'content-type',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
    'x-acceso-publico',
)
